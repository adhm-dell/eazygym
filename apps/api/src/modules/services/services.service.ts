import {
  Injectable,
  NotFoundException,
  ConflictException,
  UnprocessableEntityException,
} from "@nestjs/common";
import { PrismaService } from "../../prisma/prisma.service";
import { AuditService } from "../audit/audit.service";
import { decimalToPiasters, piastersToDecimal } from "@gym/db";
import type {
  CreateServiceDto,
  UpdateServiceDto,
  RecordServiceUsageDto,
} from "@gym/contracts";

@Injectable()
export class ServicesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService
  ) {}

  async list(gymId: string, active?: boolean) {
    const where: any = { gymId };
    if (active !== undefined) where.isActive = active;

    const items = await this.prisma.service.findMany({
      where,
      orderBy: { name: "asc" },
    });

    return items.map((s) => ({
      id: s.id,
      gymId: s.gymId,
      name: s.name,
      price: decimalToPiasters(s.price),
      sellableAtPos: s.sellableAtPos,
      isActive: s.isActive,
      createdAt: s.createdAt.toISOString(),
    }));
  }

  async create(gymId: string, actorId: string, dto: CreateServiceDto) {
    const existing = await this.prisma.service.findUnique({
      where: {
        gymId_name: {
          gymId,
          name: dto.name.trim(),
        },
      },
    });

    if (existing) {
      throw new ConflictException({
        statusCode: 409,
        code: "SERVICE_EXISTS",
        message: "A service with this name already exists in this gym",
      });
    }

    const created = await this.prisma.service.create({
      data: {
        gymId,
        name: dto.name.trim(),
        price: piastersToDecimal(dto.price),
        sellableAtPos: dto.sellableAtPos,
        isActive: true,
      },
    });

    await this.auditService.log({
      gymId,
      actorId,
      action: "SERVICE_CREATE",
      entityType: "Service",
      entityId: created.id,
      after: { name: created.name, price: dto.price },
    });

    return {
      id: created.id,
      gymId: created.gymId,
      name: created.name,
      price: decimalToPiasters(created.price),
      sellableAtPos: created.sellableAtPos,
      isActive: created.isActive,
      createdAt: created.createdAt.toISOString(),
    };
  }

  async update(gymId: string, actorId: string, id: string, dto: UpdateServiceDto) {
    const existing = await this.prisma.service.findFirst({
      where: { id, gymId },
    });

    if (!existing) {
      throw new NotFoundException({
        statusCode: 404,
        code: "NOT_FOUND",
        message: "Service not found",
      });
    }

    if (dto.name && dto.name.trim() !== existing.name) {
      const duplicate = await this.prisma.service.findUnique({
        where: {
          gymId_name: {
            gymId,
            name: dto.name.trim(),
          },
        },
      });
      if (duplicate) {
        throw new ConflictException({
          statusCode: 409,
          code: "SERVICE_EXISTS",
          message: "A service with this name already exists in this gym",
        });
      }
    }

    const data: any = {};
    if (dto.name !== undefined) data.name = dto.name.trim();
    if (dto.price !== undefined) data.price = piastersToDecimal(dto.price);
    if (dto.sellableAtPos !== undefined) data.sellableAtPos = dto.sellableAtPos;
    if (dto.isActive !== undefined) data.isActive = dto.isActive;

    const updated = await this.prisma.service.update({
      where: { id },
      data,
    });

    await this.auditService.log({
      gymId,
      actorId,
      action: "SERVICE_UPDATE",
      entityType: "Service",
      entityId: updated.id,
      before: existing,
      after: updated,
    });

    return {
      id: updated.id,
      gymId: updated.gymId,
      name: updated.name,
      price: decimalToPiasters(updated.price),
      sellableAtPos: updated.sellableAtPos,
      isActive: updated.isActive,
    };
  }

  /**
   * Retrieve member active subscriptions, their included services quotas, and all available services
   */
  async getMemberAllowances(gymId: string, memberId: string) {
    const member = await this.prisma.member.findFirst({
      where: { id: memberId, gymId },
      select: { id: true, name: true, code: true, phone: true },
    });

    if (!member) {
      throw new NotFoundException({
        statusCode: 404,
        code: "MEMBER_NOT_FOUND",
        message: "العضو غير موجود",
      });
    }

    // Active or pending payment subscriptions
    const subscriptions = await this.prisma.subscription.findMany({
      where: {
        gymId,
        memberId,
        status: { in: ["ACTIVE", "PENDING_PAYMENT"] },
      },
      include: {
        plan: {
          include: {
            includedServices: {
              include: {
                service: true,
              },
            },
          },
        },
      },
      orderBy: { endDate: "desc" },
    });

    const activeSubscriptions = await Promise.all(
      subscriptions.map(async (sub) => {
        const services = await Promise.all(
          sub.plan.includedServices.map(async (ps) => {
            const usedCount = await this.prisma.serviceUsage.count({
              where: {
                gymId,
                subscriptionId: sub.id,
                serviceId: ps.serviceId,
              },
            });
            const totalAllowed = ps.quantity; // null = unlimited
            const remaining = totalAllowed !== null ? Math.max(0, totalAllowed - usedCount) : null;

            return {
              serviceId: ps.serviceId,
              serviceName: ps.service.name,
              totalAllowed,
              usedCount,
              remaining,
              isActive: ps.service.isActive,
            };
          })
        );

        const remainingInvitations = Math.max(0, sub.maxInvitations - sub.usedInvitations);

        return {
          subscriptionId: sub.id,
          planId: sub.planId,
          planName: sub.plan.name,
          planKind: sub.plan.kind,
          status: sub.status,
          startDate: sub.startDate.toISOString(),
          endDate: sub.endDate.toISOString(),
          maxInvitations: sub.maxInvitations,
          usedInvitations: sub.usedInvitations,
          remainingInvitations,
          freePtSessions: sub.plan.freePtSessions ?? 0,
          includedServices: services,
        };
      })
    );

    const allServices = await this.prisma.service.findMany({
      where: { gymId, isActive: true },
      orderBy: { name: "asc" },
    });

    return {
      member,
      activeSubscriptions,
      allServices: allServices.map((s) => ({
        id: s.id,
        name: s.name,
        price: decimalToPiasters(s.price),
        sellableAtPos: s.sellableAtPos,
      })),
    };
  }

  /**
   * Record service attendance/usage (e.g. InBody)
   */
  async recordUsage(gymId: string, actorId: string, dto: RecordServiceUsageDto) {
    const member = await this.prisma.member.findFirst({
      where: { id: dto.memberId, gymId },
    });

    if (!member) {
      throw new NotFoundException({
        statusCode: 404,
        code: "MEMBER_NOT_FOUND",
        message: "العضو غير موجود",
      });
    }

    const service = await this.prisma.service.findFirst({
      where: { id: dto.serviceId, gymId },
    });

    if (!service) {
      throw new NotFoundException({
        statusCode: 404,
        code: "SERVICE_NOT_FOUND",
        message: "الخدمة غير موجودة",
      });
    }

    let subId = dto.subscriptionId;
    let sub: any = null;

    if (subId) {
      sub = await this.prisma.subscription.findFirst({
        where: { id: subId, memberId: dto.memberId, gymId },
        include: {
          plan: {
            include: {
              includedServices: true,
            },
          },
        },
      });
      if (!sub) {
        throw new NotFoundException({
          statusCode: 404,
          code: "SUBSCRIPTION_NOT_FOUND",
          message: "الاشتراك غير موجود",
        });
      }
    } else {
      // Auto-detect an active subscription with remaining allowance for this service
      const activeSubs = await this.prisma.subscription.findMany({
        where: {
          gymId,
          memberId: dto.memberId,
          status: "ACTIVE",
        },
        include: {
          plan: {
            include: {
              includedServices: true,
            },
          },
        },
        orderBy: { endDate: "desc" },
      });

      for (const s of activeSubs) {
        const planService = s.plan.includedServices.find((ps) => ps.serviceId === dto.serviceId);
        if (planService) {
          if (planService.quantity === null) {
            subId = s.id;
            sub = s;
            break;
          }
          const used = await this.prisma.serviceUsage.count({
            where: { gymId, subscriptionId: s.id, serviceId: dto.serviceId },
          });
          if (used < planService.quantity) {
            subId = s.id;
            sub = s;
            break;
          }
        }
      }
    }

    // Check quota if subscription includes this service
    if (sub) {
      const planService = sub.plan.includedServices.find((ps: any) => ps.serviceId === dto.serviceId);
      if (planService && planService.quantity !== null) {
        const used = await this.prisma.serviceUsage.count({
          where: { gymId, subscriptionId: sub.id, serviceId: dto.serviceId },
        });
        if (used >= planService.quantity) {
          throw new UnprocessableEntityException({
            statusCode: 422,
            code: "SERVICE_ALLOWANCE_EXHAUSTED",
            message: `تم استهلاك كامل رصيد الخدمة (${service.name}) المشمول في اشتراك ${sub.plan.name} (${used}/${planService.quantity})`,
          });
        }
      }
    }

    // Resolve shift
    let shift = await this.prisma.shift.findFirst({
      where: { gymId, status: "OPEN" },
      orderBy: { openedAt: "desc" },
    });
    if (!shift) {
      shift = await this.prisma.shift.findFirst({
        where: { gymId },
        orderBy: { openedAt: "desc" },
      });
    }
    if (!shift) {
      shift = await this.prisma.shift.create({
        data: {
          gymId,
          staffId: actorId,
          status: "OPEN",
          openingCash: 0,
        },
      });
    }

    const usedAt = dto.usedAt ? new Date(dto.usedAt) : new Date();

    const usage = await this.prisma.serviceUsage.create({
      data: {
        gymId,
        memberId: dto.memberId,
        serviceId: dto.serviceId,
        subscriptionId: subId || null,
        shiftId: shift.id,
        usedAt,
      },
      include: {
        member: { select: { id: true, name: true, code: true, phone: true } },
        service: { select: { id: true, name: true, price: true } },
        subscription: {
          select: {
            id: true,
            plan: { select: { id: true, name: true, kind: true } },
          },
        },
      },
    });

    await this.auditService.log({
      gymId,
      actorId,
      action: "SERVICE_USAGE_RECORD",
      entityType: "ServiceUsage",
      entityId: usage.id,
      after: {
        memberId: dto.memberId,
        serviceId: dto.serviceId,
        subscriptionId: subId,
        usedAt: usedAt.toISOString(),
      },
    });

    return {
      id: usage.id,
      gymId: usage.gymId,
      memberId: usage.memberId,
      serviceId: usage.serviceId,
      subscriptionId: usage.subscriptionId,
      shiftId: usage.shiftId,
      usedAt: usage.usedAt.toISOString(),
      member: usage.member,
      service: {
        id: usage.service.id,
        name: usage.service.name,
        price: decimalToPiasters(usage.service.price),
      },
      subscription: usage.subscription
        ? {
            id: usage.subscription.id,
            planName: usage.subscription.plan.name,
            planKind: usage.subscription.plan.kind,
          }
        : null,
    };
  }

  /**
   * List service usage / attendance history filtered by date, member, or service
   */
  async listUsages(
    gymId: string,
    query: { date?: string; memberId?: string; serviceId?: string }
  ) {
    const where: any = { gymId };
    if (query.memberId) where.memberId = query.memberId;
    if (query.serviceId) where.serviceId = query.serviceId;

    if (query.date) {
      const start = new Date(query.date);
      start.setHours(0, 0, 0, 0);
      const end = new Date(query.date);
      end.setHours(23, 59, 59, 999);
      where.usedAt = { gte: start, lte: end };
    }

    const usages = await this.prisma.serviceUsage.findMany({
      where,
      orderBy: { usedAt: "desc" },
      include: {
        member: { select: { id: true, name: true, code: true, phone: true } },
        service: { select: { id: true, name: true, price: true } },
        subscription: {
          select: {
            id: true,
            plan: { select: { id: true, name: true, kind: true } },
          },
        },
      },
    });

    return usages.map((u) => ({
      id: u.id,
      gymId: u.gymId,
      memberId: u.memberId,
      serviceId: u.serviceId,
      subscriptionId: u.subscriptionId,
      shiftId: u.shiftId,
      usedAt: u.usedAt.toISOString(),
      member: u.member,
      service: {
        id: u.service.id,
        name: u.service.name,
        price: decimalToPiasters(u.service.price),
      },
      subscription: u.subscription
        ? {
            id: u.subscription.id,
            planName: u.subscription.plan.name,
            planKind: u.subscription.plan.kind,
          }
        : null,
    }));
  }

  /**
   * Delete / cancel service attendance record and restore allowance
   */
  async deleteUsage(gymId: string, actorId: string, id: string) {
    const existing = await this.prisma.serviceUsage.findFirst({
      where: { id, gymId },
      include: {
        member: { select: { id: true, name: true } },
        service: { select: { id: true, name: true } },
      },
    });

    if (!existing) {
      throw new NotFoundException({
        statusCode: 404,
        code: "NOT_FOUND",
        message: "سجل حضور الخدمة غير موجود",
      });
    }

    await this.prisma.serviceUsage.delete({
      where: { id },
    });

    await this.auditService.log({
      gymId,
      actorId,
      action: "SERVICE_USAGE_DELETE",
      entityType: "ServiceUsage",
      entityId: id,
      before: existing,
    });

    return { success: true, message: "تم إلغاء تسجيل حضور الخدمة بنجاح واستعادة الرصيد" };
  }
}
