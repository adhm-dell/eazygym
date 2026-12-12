import {
  Injectable,
  NotFoundException,
  ConflictException,
  UnprocessableEntityException,
} from "@nestjs/common";
import { PrismaService } from "../../prisma/prisma.service";
import { AuditService } from "../audit/audit.service";
import { canInviteVisitor } from "@gym/domain";
import type {
  CreateVisitorDto,
  CheckInVisitorDto,
} from "@gym/contracts";

@Injectable()
export class VisitorsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService
  ) {}

  async searchVisitors(gymId: string, query?: string) {
    const q = query?.trim();
    return this.prisma.visitor.findMany({
      where: {
        gymId,
        ...(q
          ? {
              OR: [
                { name: { contains: q, mode: "insensitive" } },
                { phone: { contains: q } },
                { nationalId: { contains: q } },
              ],
            }
          : {}),
      },
      include: {
        _count: {
          select: { attendances: true },
        },
      },
      orderBy: { createdAt: "desc" },
      take: 30,
    });
  }

  async createVisitor(gymId: string, actorId: string, dto: CreateVisitorDto) {
    const phone = dto.phone.trim();
    const existing = await this.prisma.visitor.findFirst({
      where: { gymId, phone },
    });

    if (existing) {
      throw new ConflictException({
        statusCode: 409,
        code: "PHONE_ALREADY_EXISTS",
        message: `Visitor with phone ${phone} already exists`,
      });
    }

    const visitor = await this.prisma.visitor.create({
      data: {
        gymId,
        name: dto.name.trim(),
        phone,
        nationalId: dto.nationalId?.trim() || null,
        notes: dto.notes || null,
      },
    });

    await this.auditService.log({
      gymId,
      actorId,
      action: "VISITOR_CREATE",
      entityType: "Visitor",
      entityId: visitor.id,
      after: visitor,
    });

    return visitor;
  }

  async checkInVisitor(gymId: string, actorId: string, dto: CheckInVisitorDto) {
    let resolvedVisitorId = dto.visitorId;

    if (!resolvedVisitorId) {
      if (dto.guestMemberId) {
        // Inviting a member from the gym's database (former or current member)
        const guestMember = await this.prisma.member.findFirst({
          where: { id: dto.guestMemberId, gymId },
        });
        if (!guestMember) {
          throw new NotFoundException({
            statusCode: 404,
            code: "GUEST_MEMBER_NOT_FOUND",
            message: "العضو المدعو غير موجود في قائمة أعضاء الجيم",
          });
        }

        let v = await this.prisma.visitor.findFirst({
          where: { gymId, phone: guestMember.phone },
        });
        if (!v) {
          v = await this.prisma.visitor.create({
            data: {
              gymId,
              name: guestMember.name,
              phone: guestMember.phone,
              notes: `عضو مسجل بالنادي (كود: ${guestMember.code})`,
            },
          });
        }
        resolvedVisitorId = v.id;
      } else if (dto.newVisitor && dto.newVisitor.name && dto.newVisitor.phone) {
        // Registering a new visitor inline
        const trimmedPhone = dto.newVisitor.phone.trim();
        let v = await this.prisma.visitor.findFirst({
          where: { gymId, phone: trimmedPhone },
        });
        if (!v) {
          v = await this.prisma.visitor.create({
            data: {
              gymId,
              name: dto.newVisitor.name.trim(),
              phone: trimmedPhone,
              nationalId: dto.newVisitor.nationalId?.trim() || null,
              notes: dto.newVisitor.notes?.trim() || null,
            },
          });
        } else {
          v = await this.prisma.visitor.update({
            where: { id: v.id },
            data: {
              name: dto.newVisitor.name.trim() || v.name,
              nationalId: dto.newVisitor.nationalId?.trim() || v.nationalId,
              notes: dto.newVisitor.notes?.trim() || v.notes,
            },
          });
        }
        resolvedVisitorId = v.id;
      } else {
        throw new UnprocessableEntityException({
          statusCode: 422,
          code: "VISITOR_INFO_REQUIRED",
          message: "يرجى تحديد الزائر أو إدخال بيانات زائر جديد أو اختيار عضو من القائمة",
        });
      }
    }

    const visitor = await this.prisma.visitor.findFirst({
      where: { id: resolvedVisitorId, gymId },
    });
    if (!visitor) {
      throw new NotFoundException({
        statusCode: 404,
        code: "VISITOR_NOT_FOUND",
        message: `الزائر غير موجود`,
      });
    }

    const member = await this.prisma.member.findFirst({
      where: { id: dto.invitedByMemberId, gymId },
      include: {
        subscriptions: {
          where: { status: "ACTIVE" },
          include: {
            plan: true,
          },
          orderBy: { endDate: "desc" },
        },
      },
    });

    if (!member) {
      throw new NotFoundException({
        statusCode: 404,
        code: "MEMBER_NOT_FOUND",
        message: `العضو الداعي غير موجود`,
      });
    }

    // Select the specified subscription or active subscription with remaining invitations
    let subscription = dto.subscriptionId
      ? member.subscriptions.find((s) => s.id === dto.subscriptionId)
      : member.subscriptions.find((s) => s.usedInvitations < s.maxInvitations);

    if (!subscription && member.subscriptions.length > 0) {
      subscription = member.subscriptions[0];
    }

    if (!subscription) {
      throw new UnprocessableEntityException({
        statusCode: 422,
        code: "NO_ACTIVE_SUBSCRIPTION",
        message: "العضو الداعي ليس لديه أي اشتراك نشط حالياً",
      });
    }

    // Evaluate usability
    const subscriptionUsable = subscription.status === "ACTIVE";

    const check = canInviteVisitor({
      subscriptionUsable,
      maxInvitations: subscription.maxInvitations,
      usedInvitations: subscription.usedInvitations,
    });

    if (check !== "OK") {
      throw new UnprocessableEntityException({
        statusCode: 422,
        code: check,
        message: `تعذر تسجيل حضور الدعوة: استهلك العضو جميع الدعوات المتاحة (${subscription.usedInvitations}/${subscription.maxInvitations})`,
      });
    }

    const attendance = await this.prisma.runInTransaction(async (tx) => {
      await tx.subscription.update({
        where: { id: subscription.id },
        data: {
          usedInvitations: subscription.usedInvitations + 1,
        },
      });

      return tx.visitorAttendance.create({
        data: {
          gymId,
          visitorId: visitor.id,
          invitedByMemberId: member.id,
          subscriptionId: subscription.id,
        },
        include: {
          visitor: true,
          invitedBy: { select: { id: true, code: true, name: true, phone: true } },
          subscription: {
            select: {
              id: true,
              plan: { select: { id: true, name: true, kind: true } },
              maxInvitations: true,
              usedInvitations: true,
            },
          },
        },
      });
    });

    await this.auditService.log({
      gymId,
      actorId,
      action: "VISITOR_CHECK_IN",
      entityType: "VisitorAttendance",
      entityId: attendance.id,
      after: {
        visitorId: visitor.id,
        memberId: member.id,
        subscriptionId: subscription.id,
      },
    });

    return attendance;
  }

  async listAttendances(
    gymId: string,
    query: { date?: string; memberId?: string; visitorId?: string }
  ) {
    const where: any = { gymId };
    if (query.memberId) where.invitedByMemberId = query.memberId;
    if (query.visitorId) where.visitorId = query.visitorId;

    if (query.date) {
      const start = new Date(query.date);
      start.setHours(0, 0, 0, 0);
      const end = new Date(query.date);
      end.setHours(23, 59, 59, 999);
      where.checkInAt = { gte: start, lte: end };
    }

    return this.prisma.visitorAttendance.findMany({
      where,
      orderBy: { checkInAt: "desc" },
      include: {
        visitor: true,
        invitedBy: { select: { id: true, code: true, name: true, phone: true } },
        subscription: {
          select: {
            id: true,
            plan: { select: { id: true, name: true, kind: true } },
            maxInvitations: true,
            usedInvitations: true,
          },
        },
      },
    });
  }

  async deleteAttendance(gymId: string, actorId: string, id: string) {
    const existing = await this.prisma.visitorAttendance.findFirst({
      where: { id, gymId },
      include: {
        subscription: true,
      },
    });

    if (!existing) {
      throw new NotFoundException({
        statusCode: 404,
        code: "NOT_FOUND",
        message: "سجل تسجيل الزائر غير موجود",
      });
    }

    await this.prisma.runInTransaction(async (tx) => {
      await tx.visitorAttendance.delete({
        where: { id },
      });

      if (existing.subscriptionId && existing.subscription) {
        await tx.subscription.update({
          where: { id: existing.subscriptionId },
          data: {
            usedInvitations: Math.max(0, existing.subscription.usedInvitations - 1),
          },
        });
      }
    });

    await this.auditService.log({
      gymId,
      actorId,
      action: "VISITOR_ATTENDANCE_DELETE",
      entityType: "VisitorAttendance",
      entityId: id,
      before: existing,
    });

    return { success: true, message: "تم إلغاء تسجيل الزائر بنجاح واستعادة رصيد الدعوة" };
  }

  async getVisitorById(gymId: string, id: string) {
    const visitor = await this.prisma.visitor.findFirst({
      where: { id, gymId },
      include: {
        attendances: {
          include: {
            invitedBy: {
              select: { id: true, code: true, name: true, phone: true },
            },
            subscription: {
              select: { id: true, kind: true },
            },
          },
          orderBy: { checkInAt: "desc" },
        },
      },
    });

    if (!visitor) {
      throw new NotFoundException({
        statusCode: 404,
        code: "VISITOR_NOT_FOUND",
        message: `Visitor ${id} not found`,
      });
    }

    return visitor;
  }
}
