import {
  Injectable,
  NotFoundException,
  ConflictException,
  ForbiddenException,
  BadRequestException,
} from "@nestjs/common";
import { PrismaService } from "../../prisma/prisma.service";
import { AuditService } from "../audit/audit.service";
import { AuthService } from "../auth/auth.service";
import { NumberingService } from "../numbering/numbering.service";
import { evaluateAccess, type AccessSubscription, isOverdue } from "@gym/domain";
import { decimalToPiasters } from "@gym/db";
import type {
  CreateMemberDto,
  UpdateMemberDto,
  BlockMemberDto,
  SetMemberPasswordDto,
} from "@gym/contracts";

export interface MemberListQuery {
  gymId: string;
  userRole?: string;
  userId?: string;
  search?: string;
  status?: string;
  planKind?: string;
  coachId?: string;
  expiringInDays?: number;
  overdue?: boolean;
  blocked?: boolean;
  expiredUnrenewed?: boolean;
  page?: number;
  limit?: number;
  compact?: boolean;
}

export function extractMemberPhoto(notes: string | null | undefined): { photoUrl: string | null; cleanNotes: string | null } {
  if (!notes) return { photoUrl: null, cleanNotes: null };
  const match = notes.match(/\[MEMBER_PHOTO:([^\]]+)\]/);
  if (match) {
    const photoUrl = match[1] || null;
    const cleanNotes = notes.replace(/\[MEMBER_PHOTO:[^\]]+\]\s*/g, "").trim() || null;
    return { photoUrl, cleanNotes };
  }
  return { photoUrl: null, cleanNotes: notes };
}

export function packMemberPhoto(notes: string | null | undefined, photoUrl: string | null | undefined): string | null {
  const { cleanNotes } = extractMemberPhoto(notes);
  const base = cleanNotes ? cleanNotes.trim() : "";
  if (!photoUrl) return base || null;
  return `[MEMBER_PHOTO:${photoUrl}] ${base}`.trim();
}

@Injectable()
export class MembersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
    private readonly authService: AuthService,
    private readonly numberingService: NumberingService
  ) {}

  async list(params: MemberListQuery) {
    const now = new Date();
    const page = Math.max(1, params.page || 1);
    const limit = Math.min(100, Math.max(1, params.limit || 20));
    const skip = (page - 1) * limit;

    const where: any = {
      gymId: params.gymId,
    };

    const andFilters: any[] = [];

    // If COACH, limit to assigned trainees
    if (params.userRole === "COACH" && params.userId) {
      andFilters.push({
        OR: [
          { coachTrainees: { some: { coachId: params.userId } } },
          { subscriptions: { some: { assignments: { some: { coachId: params.userId, toDate: null } } } } },
        ],
      });
    }

    if (params.blocked !== undefined) {
      where.isBlocked = params.blocked;
    }

    if (params.search) {
      const q = params.search.trim();
      if (q) {
        andFilters.push({
          OR: [
            { name: { contains: q, mode: "insensitive" } },
            { phone: { contains: q } },
            { code: { contains: q, mode: "insensitive" } },
          ],
        });
      }
    }

    if (params.coachId) {
      andFilters.push({
        subscriptions: {
          some: {
            assignments: {
              some: { coachId: params.coachId, toDate: null },
            },
          },
        },
      });
    }

    if (params.planKind) {
      andFilters.push({
        subscriptions: {
          some: {
            plan: { kind: params.planKind as any },
            status: { in: ["ACTIVE", "PENDING_PAYMENT", "FROZEN"] },
          },
        },
      });
    }

    // Filter members whose subscriptions have ended and who have not renewed
    if (params.expiredUnrenewed || params.status === "EXPIRED") {
      andFilters.push(
        {
          subscriptions: {
            some: {
              OR: [
                { endDate: { lt: now } },
                { status: "EXPIRED" },
              ],
            },
          },
        },
        {
          subscriptions: {
            none: {
              endDate: { gte: now },
              status: { in: ["ACTIVE", "FROZEN", "PENDING_PAYMENT"] },
            },
          },
        }
      );
    }

    // Push status / overdue / expiringInDays filters to SQL BEFORE skip/take so pagination works accurately for 7,000+ members
    if (params.status === "BLOCKED") {
      where.isBlocked = true;
    } else if (params.status === "ACTIVE") {
      where.isBlocked = false;
      andFilters.push({
        subscriptions: {
          some: {
            status: "ACTIVE",
            endDate: { gte: now },
            freezes: { none: { endedAt: null } },
          },
        },
      });
    } else if (params.status === "FROZEN") {
      andFilters.push({
        subscriptions: {
          some: {
            OR: [
              { status: "FROZEN" },
              { freezes: { some: { endedAt: null } } },
            ],
          },
        },
      });
    } else if (params.status === "PAYMENT_OVERDUE") {
      andFilters.push({
        OR: [
          { subscriptions: { some: { status: "SUSPENDED_UNPAID" } } },
          { invoices: { some: { status: "OPEN", voidedAt: null } } },
        ],
      });
    }

    if (params.overdue) {
      andFilters.push({
        OR: [
          { subscriptions: { some: { status: "SUSPENDED_UNPAID" } } },
          { invoices: { some: { status: "OPEN", voidedAt: null } } },
        ],
      });
    }

    if (params.expiringInDays !== undefined && params.expiringInDays > 0) {
      const cutoff = new Date(now.getTime() + params.expiringInDays * 86400000);
      andFilters.push({
        subscriptions: {
          some: {
            status: "ACTIVE",
            endDate: { gte: now, lte: cutoff },
          },
        },
      });
    }

    if (andFilters.length > 0) {
      where.AND = andFilters;
    }

    // Fast compact mode for paginated autocomplete dropdowns (POS & Check-in Scan):
    // skips heavy wallet/subscription/allocation joins for low-latency lookup.
    if (params.compact && !params.status && !params.expiredUnrenewed && !params.overdue && !params.expiringInDays) {
      const [compactMembers, total] = await Promise.all([
        this.prisma.member.findMany({
          where,
          orderBy: { createdAt: "desc" },
          skip,
          take: limit,
          select: {
            id: true,
            gymId: true,
            code: true,
            name: true,
            phone: true,
            notes: true,
            isBlocked: true,
            createdAt: true,
          },
        }),
        this.prisma.member.count({ where }),
      ]);

      return {
        items: compactMembers.map((member) => {
          const photoMeta = extractMemberPhoto(member.notes);
          return {
            id: member.id,
            gymId: member.gymId,
            code: member.code,
            name: member.name,
            phone: member.phone,
            photoUrl: photoMeta.photoUrl,
            isBlocked: member.isBlocked,
            createdAt: member.createdAt.toISOString(),
          };
        }),
        total,
        page,
        limit,
      };
    }

    const [members, total] = await Promise.all([
      this.prisma.member.findMany({
        where,
        orderBy: { createdAt: "desc" },
        skip,
        take: limit,
        include: {
          wallet: true,
        },
      }),
      this.prisma.member.count({ where }),
    ]);

    const memberIds = members.map((m) => m.id);

    // Batch load subscriptions for these members (No N+1)
    const subscriptions =
      memberIds.length > 0
        ? await this.prisma.subscription.findMany({
            where: {
              memberId: { in: memberIds },
              gymId: params.gymId,
            },
            include: {
              plan: true,
              freezes: { where: { endedAt: null } },
              assignments: {
                where: { toDate: null },
                include: { coach: { select: { id: true, name: true } } },
              },
              classSlots: {
                include: {
                  classSchedule: {
                    select: {
                      id: true,
                      name: true,
                      coach: { select: { id: true, name: true } },
                    },
                  },
                },
              },
              invoiceItem: {
                include: {
                  allocations: true,
                },
              },
            },
          })
        : [];

    const subsByMember = new Map<string, typeof subscriptions>();
    for (const sub of subscriptions) {
      const list = subsByMember.get(sub.memberId) || [];
      list.push(sub);
      subsByMember.set(sub.memberId, list);
    }

    const items = members.map((member) => {
      const memberSubs = subsByMember.get(member.id) || [];

      const accessSubs: AccessSubscription[] = memberSubs.map((s) => {
        const totalAmount = decimalToPiasters(s.price);
        const collected = (s.invoiceItem?.allocations || []).reduce(
          (sum: number, alloc) => sum + decimalToPiasters(alloc.amount),
          0
        );

        const isSubOverdue = isOverdue({
          total: totalAmount,
          collected,
          startDate: s.startDate,
          durationDays: s.plan.durationDays,
          now,
          dueAfterDays: s.dueAfterDays !== null ? s.dueAfterDays : s.plan.dueAfterDays,
          dueAfterPercent:
            s.dueAfterPercent !== null
              ? Number(s.dueAfterPercent)
              : s.plan.dueAfterPercent
              ? Number(s.plan.dueAfterPercent)
              : undefined,
        });

        const activeFreeze = s.freezes.length > 0;
        const sessionsLeft =
          s.totalSessions !== null ? Math.max(0, s.totalSessions - s.usedSessions) : null;

        return {
          id: s.id,
          kind: s.plan.kind as any,
          grantsFloorAccess: s.plan.grantsFloorAccess,
          startDate: s.startDate,
          endDate: s.endDate,
          cancelled: s.status === "CANCELLED",
          activated: s.status !== "PENDING_PAYMENT",
          frozen: activeFreeze || s.status === "FROZEN",
          overdue: isSubOverdue || s.status === "SUSPENDED_UNPAID",
          sessionsLeft,
        };
      });

      const decision = evaluateAccess(
        { isBlocked: member.isBlocked, subscriptions: accessSubs },
        now
      );

      const activeSubs = memberSubs.filter(
        (s) =>
          (s.status === "ACTIVE" || s.status === "FROZEN" || s.status === "PENDING_PAYMENT") &&
          s.endDate >= now
      );

      const activeSubscriptions = activeSubs.map((s) => ({
        id: s.id,
        planName: s.plan.name,
        kind: s.plan.kind,
        status: s.status,
        coachName:
          (s as any).assignments?.[0]?.coach?.name ||
          (s as any).classSlots?.[0]?.classSchedule?.coach?.name ||
          null,
        classNames: ((s as any).classSlots || [])
          .map((cs: any) => cs.classSchedule?.name)
          .filter(Boolean),
        daysLeft: Math.max(0, Math.ceil((s.endDate.getTime() - now.getTime()) / 86400000)),
      }));

      const activeSub = activeSubs[0];

      // Expired & Unrenewed logic:
      // Has past/ended subscription AND has no currently active/frozen subscription
      const hasEndedSub = memberSubs.some((s) => s.endDate < now || s.status === "EXPIRED");
      const hasActiveSub = activeSubs.length > 0;
      const isExpiredUnrenewed = hasEndedSub && !hasActiveSub;

      // Find the most recent ended subscription for reference
      const endedSubs = memberSubs.filter((s) => s.endDate < now || s.status === "EXPIRED");
      endedSubs.sort((a, b) => b.endDate.getTime() - a.endDate.getTime());
      const lastEndedSub = endedSubs[0];

      // Calculate total remaining debt across this member's subscriptions
      let totalRemainingDebt = 0;
      for (const s of memberSubs) {
        if (s.status === "CANCELLED") continue;
        const subTotal = decimalToPiasters(s.price);
        const subCollected = (s.invoiceItem?.allocations || []).reduce(
          (sum: number, alloc) => sum + decimalToPiasters(alloc.amount),
          0
        );
        totalRemainingDebt += Math.max(0, subTotal - subCollected);
      }

      const photoMeta = extractMemberPhoto(member.notes);

      return {
        id: member.id,
        gymId: member.gymId,
        code: member.code,
        name: member.name,
        phone: member.phone,
        email: member.email,
        gender: member.gender,
        birthDate: member.birthDate ? member.birthDate.toISOString().split("T")[0] : null,
        notes: photoMeta.cleanNotes,
        photoUrl: photoMeta.photoUrl,
        isBlocked: member.isBlocked,
        blockedReason: member.blockedReason,
        status: decision.reason,
        isExpiredUnrenewed,
        totalRemainingDebt,
        activePlanName: activeSub?.plan?.name || null,
        activePlanKind: activeSub?.plan?.kind || null,
        lastPlanName: lastEndedSub?.plan?.name || null,
        lastPlanKind: lastEndedSub?.plan?.kind || null,
        lastEndedAt: lastEndedSub?.endDate?.toISOString() || null,
        currentCoachName:
          (activeSub as any)?.assignments?.[0]?.coach?.name ||
          (activeSub as any)?.classSlots?.[0]?.classSchedule?.coach?.name ||
          null,
        activeSubscriptions,
        daysLeft: decision.daysLeft ?? null,
        walletBalance: member.wallet ? decimalToPiasters(member.wallet.balance) : 0,
        createdAt: member.createdAt.toISOString(),
      };
    });

    return {
      items,
      total,
      page,
      limit,
    };
  }

  async getStats(gymId: string, userRole?: string, userId?: string) {
    const now = new Date();
    const baseWhere: any = { gymId };

    if (userRole === "COACH" && userId) {
      baseWhere.OR = [
        { coachTrainees: { some: { coachId: userId } } },
        { subscriptions: { some: { assignments: { some: { coachId: userId, toDate: null } } } } },
      ];
    }

    const [total, active, frozen, expired, overdue, blocked] = await Promise.all([
      this.prisma.member.count({ where: baseWhere }),
      this.prisma.member.count({
        where: {
          ...baseWhere,
          isBlocked: false,
          subscriptions: {
            some: {
              status: "ACTIVE",
              endDate: { gte: now },
              freezes: { none: { endedAt: null } },
            },
          },
        },
      }),
      this.prisma.member.count({
        where: {
          ...baseWhere,
          subscriptions: {
            some: {
              OR: [
                { status: "FROZEN" },
                { freezes: { some: { endedAt: null } } },
              ],
            },
          },
        },
      }),
      this.prisma.member.count({
        where: {
          ...baseWhere,
          AND: [
            {
              subscriptions: {
                some: {
                  OR: [{ endDate: { lt: now } }, { status: "EXPIRED" }],
                },
              },
            },
            {
              subscriptions: {
                none: {
                  endDate: { gte: now },
                  status: { in: ["ACTIVE", "FROZEN", "PENDING_PAYMENT"] },
                },
              },
            },
          ],
        },
      }),
      this.prisma.member.count({
        where: {
          ...baseWhere,
          OR: [
            { subscriptions: { some: { status: "SUSPENDED_UNPAID" } } },
            { invoices: { some: { status: "OPEN", voidedAt: null } } },
          ],
        },
      }),
      this.prisma.member.count({
        where: {
          ...baseWhere,
          isBlocked: true,
        },
      }),
    ]);

    return { total, active, expired, overdue, frozen, blocked };
  }

  async getById(gymId: string, memberId: string, requester: { id: string; role: string }) {
    const member = await this.prisma.member.findUnique({
      where: { id: memberId },
      include: {
        wallet: true,
        coachTrainees: {
          select: { coachId: true },
        },
        subscriptions: {
          include: {
            plan: true,
            freezes: true,
            assignments: {
              include: { coach: { select: { id: true, name: true } } },
            },
            classSlots: {
              include: {
                classSchedule: {
                  select: {
                    id: true,
                    name: true,
                    dayOfWeek: true,
                    startTime: true,
                    endTime: true,
                    coach: { select: { id: true, name: true } },
                  },
                },
              },
            },
            invoiceItem: {
              include: {
                allocations: true,
              },
            },
          },
          orderBy: { createdAt: "desc" },
        },
      },
    });

    // Cross-tenant: must return 404 (not 403)
    if (!member || member.gymId !== gymId) {
      throw new NotFoundException({
        statusCode: 404,
        code: "NOT_FOUND",
        message: "Member not found",
      });
    }

    // Role-based access enforcement
    if (requester.role === "MEMBER" && requester.id !== member.id) {
      throw new ForbiddenException({
        statusCode: 403,
        code: "FORBIDDEN",
        message: "Members can only view their own profile",
      });
    }

    if (requester.role === "COACH") {
      const isDirectTrainee = member.coachTrainees.some((t) => t.coachId === requester.id);
      const isAssignedCoach = member.subscriptions.some((s) =>
        s.assignments.some((ca) => ca.coachId === requester.id && ca.toDate === null)
      );
      if (!isDirectTrainee && !isAssignedCoach) {
        throw new ForbiddenException({
          statusCode: 403,
          code: "FORBIDDEN",
          message: "Coaches may only view their assigned trainees",
        });
      }
    }

    const now = new Date();
    const accessSubs: AccessSubscription[] = member.subscriptions.map((s) => {
      const totalAmount = decimalToPiasters(s.price);
      const collected = (s.invoiceItem?.allocations || []).reduce(
        (sum: number, alloc) => sum + decimalToPiasters(alloc.amount),
        0
      );

      const isSubOverdue = isOverdue({
        total: totalAmount,
        collected,
        startDate: s.startDate,
        durationDays: s.plan.durationDays,
        now,
        dueAfterDays: s.dueAfterDays !== null ? s.dueAfterDays : s.plan.dueAfterDays,
        dueAfterPercent:
          s.dueAfterPercent !== null
            ? Number(s.dueAfterPercent)
            : s.plan.dueAfterPercent
            ? Number(s.plan.dueAfterPercent)
            : undefined,
      });

      const sessionsLeft =
        s.totalSessions !== null ? Math.max(0, s.totalSessions - s.usedSessions) : null;

      return {
        id: s.id,
        kind: s.plan.kind as any,
        grantsFloorAccess: s.plan.grantsFloorAccess,
        startDate: s.startDate,
        endDate: s.endDate,
        cancelled: s.status === "CANCELLED",
        activated: s.status !== "PENDING_PAYMENT",
        frozen: s.freezes.some((f) => f.endedAt === null) || s.status === "FROZEN",
        overdue: isSubOverdue || s.status === "SUSPENDED_UNPAID",
        sessionsLeft,
      };
    });

    const accessDecision = evaluateAccess(
      { isBlocked: member.isBlocked, subscriptions: accessSubs },
      now
    );

    // Calculate total remaining balance
    let remainingBalance = 0;
    for (const sub of member.subscriptions) {
      if (sub.status === "CANCELLED") continue;
      const total = decimalToPiasters(sub.price);
      const collected = (sub.invoiceItem?.allocations || []).reduce(
        (sum: number, alloc) => sum + decimalToPiasters(alloc.amount),
        0
      );
      const diff = Math.max(0, total - collected);
      remainingBalance += diff;
    }

    const photoMeta = extractMemberPhoto(member.notes);

    return {
      id: member.id,
      gymId: member.gymId,
      code: member.code,
      name: member.name,
      phone: member.phone,
      email: member.email,
      gender: member.gender,
      birthDate: member.birthDate ? member.birthDate.toISOString().split("T")[0] : null,
      notes: photoMeta.cleanNotes,
      photoUrl: photoMeta.photoUrl,
      isBlocked: member.isBlocked,
      blockedReason: member.blockedReason,
      status: accessDecision.reason,
      walletBalance: member.wallet ? decimalToPiasters(member.wallet.balance) : 0,
      remainingBalance,
      subscriptions: member.subscriptions.map((s) => ({
        id: s.id,
        planId: s.planId,
        planName: s.plan.name,
        kind: s.plan.kind,
        status: s.status,
        startDate: s.startDate.toISOString(),
        endDate: s.endDate.toISOString(),
        price: decimalToPiasters(s.price),
        sessionsLeft: s.totalSessions !== null ? Math.max(0, s.totalSessions - s.usedSessions) : null,
        totalSessions: s.totalSessions,
        activeCoach:
          s.assignments.find((ca) => ca.toDate === null)?.coach ||
          [...s.assignments].sort(
            (a, b) => new Date(b.fromDate).getTime() - new Date(a.fromDate).getTime()
          )[0]?.coach ||
          (s as any).classSlots?.[0]?.classSchedule?.coach ||
          null,
        classSlots: ((s as any).classSlots || []).map((cs: any) => ({
          classScheduleId: cs.classScheduleId,
          name: cs.classSchedule.name,
          dayOfWeek: cs.classSchedule.dayOfWeek,
          startTime: cs.classSchedule.startTime,
          endTime: cs.classSchedule.endTime,
          coach: cs.classSchedule.coach,
        })),
        freezes: s.freezes,
      })),
      createdAt: member.createdAt.toISOString(),
      updatedAt: member.updatedAt.toISOString(),
    };
  }

  async create(gymId: string, actorId: string, dto: CreateMemberDto) {
    const phone = dto.phone.trim();

    // Check duplicate phone in gym
    const existing = await this.prisma.member.findUnique({
      where: {
        gymId_phone: {
          gymId,
          phone,
        },
      },
    });

    if (existing) {
      throw new ConflictException({
        statusCode: 409,
        code: "PHONE_EXISTS",
        message: "A member with this phone number already exists in this gym",
      });
    }

    const manualCode = dto.code?.trim();
    let code: string;
    if (manualCode) {
      const existingCode = await this.prisma.member.findFirst({
        where: {
          gymId,
          code: { equals: manualCode, mode: "insensitive" },
        },
      });
      if (existingCode) {
        throw new ConflictException({
          statusCode: 409,
          code: "CODE_EXISTS",
          message: "كود العضو / الباركود مستخدم بالفعل لعضو آخر في هذا الجيم",
        });
      }
      code = manualCode;
    } else {
      code = await this.numberingService.generateMemberCode(gymId);
    }
    const initialPasswordHash = await this.authService.hashPassword(code);
    const packedNotes = packMemberPhoto(dto.notes, dto.photoUrl);

    const result = await this.prisma.runInTransaction(async (tx) => {
      const member = await tx.member.create({
        data: {
          gymId,
          code,
          passwordHash: initialPasswordHash,
          name: dto.name,
          phone,
          email: dto.email || null,
          gender: dto.gender || null,
          birthDate: dto.birthDate ? new Date(dto.birthDate) : null,
          notes: packedNotes,
        },
      });

      await tx.wallet.create({
        data: {
          gymId,
          memberId: member.id,
          balance: 0,
        },
      });

      return member;
    });

    await this.auditService.log({
      gymId,
      actorId,
      action: "MEMBER_CREATE",
      entityType: "Member",
      entityId: result.id,
      after: {
        code: result.code,
        name: result.name,
        phone: result.phone,
      },
    });

    const photoMeta = extractMemberPhoto(result.notes);

    return {
      id: result.id,
      gymId: result.gymId,
      code: result.code,
      name: result.name,
      phone: result.phone,
      email: result.email,
      gender: result.gender,
      birthDate: result.birthDate ? result.birthDate.toISOString().split("T")[0] : null,
      notes: photoMeta.cleanNotes,
      photoUrl: photoMeta.photoUrl,
      status: "NO_SUBSCRIPTION",
      walletBalance: 0,
      createdAt: result.createdAt.toISOString(),
    };
  }

  async update(gymId: string, actorId: string, memberId: string, dto: UpdateMemberDto) {
    const member = await this.prisma.member.findFirst({
      where: { id: memberId, gymId },
    });

    if (!member) {
      throw new NotFoundException({
        statusCode: 404,
        code: "NOT_FOUND",
        message: "Member not found",
      });
    }

    if (dto.phone && dto.phone.trim() !== member.phone) {
      const existing = await this.prisma.member.findUnique({
        where: {
          gymId_phone: {
            gymId,
            phone: dto.phone.trim(),
          },
        },
      });
      if (existing) {
        throw new ConflictException({
          statusCode: 409,
          code: "PHONE_EXISTS",
          message: "A member with this phone number already exists in this gym",
        });
      }
    }

    const data: any = {};
    if (dto.code !== undefined) {
      const trimmedCode = dto.code.trim();
      if (!trimmedCode) {
        throw new BadRequestException({
          statusCode: 400,
          code: "CODE_REQUIRED",
          message: "كود العضو / الباركود مطلوب",
        });
      }
      if (trimmedCode.toLowerCase() !== member.code.toLowerCase()) {
        const existingCode = await this.prisma.member.findFirst({
          where: {
            gymId,
            id: { not: memberId },
            code: { equals: trimmedCode, mode: "insensitive" },
          },
        });
        if (existingCode) {
          throw new ConflictException({
            statusCode: 409,
            code: "CODE_EXISTS",
            message: "كود العضو / الباركود مستخدم بالفعل لعضو آخر في هذا الجيم",
          });
        }
      }
      data.code = trimmedCode;
    }
    if (dto.name !== undefined) data.name = dto.name;
    if (dto.phone !== undefined) data.phone = dto.phone.trim();
    if (dto.email !== undefined) data.email = dto.email;
    if (dto.gender !== undefined) data.gender = dto.gender;
    if (dto.birthDate !== undefined) {
      data.birthDate = dto.birthDate ? new Date(dto.birthDate) : null;
    }
    if (dto.notes !== undefined || dto.photoUrl !== undefined) {
      const currentPhotoMeta = extractMemberPhoto(member.notes);
      const targetPhoto = dto.photoUrl !== undefined ? dto.photoUrl : currentPhotoMeta.photoUrl;
      const targetNotes = dto.notes !== undefined ? dto.notes : currentPhotoMeta.cleanNotes;
      data.notes = packMemberPhoto(targetNotes, targetPhoto);
    }

    const updated = await this.prisma.member.update({
      where: { id: memberId },
      data,
    });

    await this.auditService.log({
      gymId,
      actorId,
      action: "MEMBER_UPDATE",
      entityType: "Member",
      entityId: updated.id,
      before: member,
      after: updated,
    });

    const updatedPhotoMeta = extractMemberPhoto(updated.notes);

    return {
      ...updated,
      notes: updatedPhotoMeta.cleanNotes,
      photoUrl: updatedPhotoMeta.photoUrl,
    };
  }

  async block(gymId: string, actorId: string, memberId: string, dto: BlockMemberDto) {
    if (!dto.reason || !dto.reason.trim()) {
      throw new BadRequestException({
        statusCode: 400,
        code: "REASON_REQUIRED",
        message: "Block reason is required",
      });
    }

    const member = await this.prisma.member.findFirst({
      where: { id: memberId, gymId },
    });

    if (!member) {
      throw new NotFoundException({
        statusCode: 404,
        code: "NOT_FOUND",
        message: "Member not found",
      });
    }

    const updated = await this.prisma.member.update({
      where: { id: memberId },
      data: {
        isBlocked: true,
        blockedReason: dto.reason.trim(),
      },
    });

    await this.auditService.log({
      gymId,
      actorId,
      action: "MEMBER_BLOCK",
      entityType: "Member",
      entityId: updated.id,
      before: { isBlocked: member.isBlocked, blockedReason: member.blockedReason },
      after: { isBlocked: updated.isBlocked, blockedReason: updated.blockedReason },
    });

    return updated;
  }

  async unblock(gymId: string, actorId: string, memberId: string) {
    const member = await this.prisma.member.findFirst({
      where: { id: memberId, gymId },
    });

    if (!member) {
      throw new NotFoundException({
        statusCode: 404,
        code: "NOT_FOUND",
        message: "Member not found",
      });
    }

    const updated = await this.prisma.member.update({
      where: { id: memberId },
      data: {
        isBlocked: false,
        blockedReason: null,
      },
    });

    await this.auditService.log({
      gymId,
      actorId,
      action: "MEMBER_UNBLOCK",
      entityType: "Member",
      entityId: updated.id,
      before: { isBlocked: member.isBlocked, blockedReason: member.blockedReason },
      after: { isBlocked: updated.isBlocked, blockedReason: null },
    });

    return updated;
  }

  async setPassword(gymId: string, actorId: string, memberId: string, dto: SetMemberPasswordDto) {
    const member = await this.prisma.member.findFirst({
      where: { id: memberId, gymId },
    });

    if (!member) {
      throw new NotFoundException({
        statusCode: 404,
        code: "NOT_FOUND",
        message: "Member not found",
      });
    }

    const passwordHash = await this.authService.hashPassword(dto.password);

    await this.prisma.member.update({
      where: { id: memberId },
      data: { passwordHash },
    });

    await this.auditService.log({
      gymId,
      actorId,
      action: "MEMBER_SET_PASSWORD",
      entityType: "Member",
      entityId: memberId,
    });

    return { success: true };
  }

  async getWallet(gymId: string, memberId: string, requester: { id: string; role: string }) {
    const member = await this.prisma.member.findFirst({
      where: { id: memberId, gymId },
      include: {
        wallet: {
          include: {
            transactions: {
              orderBy: { createdAt: "desc" },
            },
          },
        },
      },
    });

    if (!member) {
      throw new NotFoundException({
        statusCode: 404,
        code: "NOT_FOUND",
        message: "Member not found",
      });
    }

    if (requester.role === "MEMBER" && requester.id !== member.id) {
      throw new ForbiddenException({
        statusCode: 403,
        code: "FORBIDDEN",
        message: "Members can only view their own wallet",
      });
    }

    const wallet = member.wallet;
    if (!wallet) {
      return {
        balance: 0,
        transactions: [],
      };
    }

    return {
      balance: decimalToPiasters(wallet.balance),
      transactions: wallet.transactions.map((t) => ({
        id: t.id,
        type: t.type,
        amount: decimalToPiasters(t.amount),
        balanceAfter: decimalToPiasters(t.balanceAfter),
        note: t.note,
        createdAt: t.createdAt.toISOString(),
      })),
    };
  }
}
