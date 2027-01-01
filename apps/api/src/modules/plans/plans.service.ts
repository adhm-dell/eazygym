import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ConflictException,
} from "@nestjs/common";
import { PrismaService } from "../../prisma/prisma.service";
import { AuditService } from "../audit/audit.service";
import { decimalToPiasters, piastersToDecimal } from "@gym/db";
import type { CreatePlanDto, UpdatePlanDto } from "@gym/contracts";

@Injectable()
export class PlansService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService
  ) {}

  validatePlan(dto: CreatePlanDto | UpdatePlanDto, existingKind?: string) {
    const kind = dto.kind || existingKind;
    const errors: string[] = [];

    if (dto.durationDays !== undefined && dto.durationDays <= 0) {
      errors.push("durationDays");
    }
    if (dto.price !== undefined && dto.price < 0) {
      errors.push("price");
    }
    if (
      dto.commissionBasePrice !== undefined &&
      dto.commissionBasePrice !== null
    ) {
      if (dto.commissionBasePrice < 0) {
        errors.push("commissionBasePrice");
      } else if (dto.price !== undefined && dto.commissionBasePrice > dto.price) {
        errors.push("commissionBasePrice");
      }
    }

    if (kind === "PT") {
      const duration = dto.durationDays || 30;
      const maxMilestones = Math.max(1, Math.ceil(duration / 30));
      if (
        dto.commissionMilestones !== undefined &&
        (dto.commissionMilestones < 1 || dto.commissionMilestones > maxMilestones)
      ) {
        errors.push("commissionMilestones");
      }
    }

    if (kind === "CLASS") {
      if (dto.sessionsPerWeek !== undefined && dto.sessionsPerWeek !== null && dto.sessionsPerWeek < 1) {
        errors.push("sessionsPerWeek");
      }
    }

    // Freeze consistency
    if (dto.freezeMaxCount !== undefined && dto.freezeMaxTotalDays !== undefined) {
      if ((dto.freezeMaxCount === 0 && dto.freezeMaxTotalDays > 0) || (dto.freezeMaxCount > 0 && dto.freezeMaxTotalDays === 0)) {
        errors.push("freezePolicy");
      }
    }

    if (dto.minUpfrontPercent !== undefined && dto.minUpfrontPercent !== null) {
      if (dto.minUpfrontPercent < 0 || dto.minUpfrontPercent > 100) {
        errors.push("minUpfrontPercent");
      }
    }

    if (dto.dueAfterDays !== undefined && dto.dueAfterDays !== null) {
      if (dto.dueAfterDays < 0) {
        errors.push("dueAfterDays");
      }
    }

    if (dto.dueAfterPercent !== undefined && dto.dueAfterPercent !== null) {
      if (dto.dueAfterPercent < 0 || dto.dueAfterPercent > 100) {
        errors.push("dueAfterPercent");
      }
    }

    if (errors.length > 0) {
      throw new BadRequestException({
        statusCode: 400,
        code: "INVALID_PLAN",
        message: "Plan validation failed",
        details: { fields: errors },
      });
    }
  }

  async list(
    gymId: string,
    kind?: string,
    active?: boolean,
    category?: string,
    usage?: string
  ) {
    const where: any = { gymId };
    if (kind) where.kind = kind;
    if (active !== undefined) where.isActive = active;
    if (category) where.category = category;

    const [plans, activeCounts, totalCounts] = await Promise.all([
      this.prisma.plan.findMany({
        where,
        orderBy: { createdAt: "asc" },
        include: {
          includedServices: {
            include: { service: true },
          },
          classSchedule: {
            select: { id: true, name: true },
          },
        },
      }),
      this.prisma.subscription.groupBy({
        by: ["planId"],
        where: { gymId, status: { in: ["ACTIVE", "FROZEN"] } },
        _count: { _all: true },
      }),
      this.prisma.subscription.groupBy({
        by: ["planId"],
        where: { gymId },
        _count: { _all: true },
      }),
    ]);

    const activeByPlan = new Map<string, number>();
    for (const row of activeCounts) {
      activeByPlan.set(row.planId, row._count._all);
    }
    const totalByPlan = new Map<string, number>();
    for (const row of totalCounts) {
      totalByPlan.set(row.planId, row._count._all);
    }

    const mapped = plans.map((p) => ({
      id: p.id,
      gymId: p.gymId,
      name: p.name,
      kind: p.kind,
      category: (p as any).category ?? null,
      price: decimalToPiasters(p.price),
      durationDays: p.durationDays,
      grantsFloorAccess: p.grantsFloorAccess,
      totalSessions: p.totalSessions,
      sessionsPerWeek: p.sessionsPerWeek,
      classScheduleId: (p as any).classScheduleId ?? null,
      classScheduleName: (p as any).classSchedule?.name ?? null,
      freezeMaxCount: p.freezeMaxCount,
      freezeMaxTotalDays: p.freezeMaxTotalDays,
      minUpfrontPercent: p.minUpfrontPercent ? Number(p.minUpfrontPercent) : null,
      dueAfterDays: p.dueAfterDays,
      dueAfterPercent: p.dueAfterPercent ? Number(p.dueAfterPercent) : null,
      maxInvitations: p.maxInvitations,
      freePtSessions: p.freePtSessions,
      commissionable: p.commissionable,
      commissionBasePrice:
        p.commissionBasePrice !== null && p.commissionBasePrice !== undefined
          ? decimalToPiasters(p.commissionBasePrice)
          : null,
      commissionMilestones: p.commissionMilestones,
      isActive: p.isActive,
      activeSubscribersCount: activeByPlan.get(p.id) ?? 0,
      totalSubscribersCount: totalByPlan.get(p.id) ?? 0,
      includedServices: p.includedServices.map((is) => ({
        serviceId: is.serviceId,
        serviceName: is.service.name,
        quantity: is.quantity,
      })),
      createdAt: p.createdAt.toISOString(),
      updatedAt: p.updatedAt.toISOString(),
    }));

    const normalizedUsage = (usage || "").toUpperCase();
    if (normalizedUsage === "USED") {
      return mapped.filter((p) => p.activeSubscribersCount > 0);
    }
    if (normalizedUsage === "UNUSED") {
      return mapped.filter((p) => p.activeSubscribersCount === 0);
    }
    return mapped;
  }

  async getById(gymId: string, id: string) {
    const plan = await this.prisma.plan.findFirst({
      where: { id, gymId },
      include: {
        includedServices: {
          include: { service: true },
        },
        classSchedule: {
          select: { id: true, name: true },
        },
      },
    });

    if (!plan) {
      throw new NotFoundException({
        statusCode: 404,
        code: "NOT_FOUND",
        message: "Plan not found",
      });
    }

    return {
      id: plan.id,
      gymId: plan.gymId,
      name: plan.name,
      kind: plan.kind,
      category: (plan as any).category ?? null,
      price: decimalToPiasters(plan.price),
      durationDays: plan.durationDays,
      grantsFloorAccess: plan.grantsFloorAccess,
      totalSessions: plan.totalSessions,
      sessionsPerWeek: plan.sessionsPerWeek,
      classScheduleId: (plan as any).classScheduleId ?? null,
      classScheduleName: (plan as any).classSchedule?.name ?? null,
      freezeMaxCount: plan.freezeMaxCount,
      freezeMaxTotalDays: plan.freezeMaxTotalDays,
      minUpfrontPercent: plan.minUpfrontPercent ? Number(plan.minUpfrontPercent) : null,
      dueAfterDays: plan.dueAfterDays,
      dueAfterPercent: plan.dueAfterPercent ? Number(plan.dueAfterPercent) : null,
      maxInvitations: plan.maxInvitations,
      freePtSessions: plan.freePtSessions,
      commissionable: plan.commissionable,
      commissionBasePrice:
        plan.commissionBasePrice !== null && plan.commissionBasePrice !== undefined
          ? decimalToPiasters(plan.commissionBasePrice)
          : null,
      commissionMilestones: plan.commissionMilestones,
      isActive: plan.isActive,
      includedServices: plan.includedServices.map((is) => ({
        serviceId: is.serviceId,
        serviceName: is.service.name,
        quantity: is.quantity,
      })),
      createdAt: plan.createdAt.toISOString(),
      updatedAt: plan.updatedAt.toISOString(),
    };
  }

  async create(gymId: string, actorId: string, dto: CreatePlanDto) {
    this.validatePlan(dto);

    const grantsFloorAccess =
      dto.grantsFloorAccess !== undefined
        ? dto.grantsFloorAccess
        : dto.kind === "PT"
        ? false
        : true;

    const commissionable =
      dto.commissionable !== undefined ? dto.commissionable : dto.kind === "PT";

    const created = await this.prisma.plan.create({
      data: {
        gymId,
        name: dto.name,
        kind: dto.kind as any,
        category: dto.category?.trim() || null,
        price: piastersToDecimal(dto.price),
        durationDays: dto.durationDays,
        grantsFloorAccess,
        totalSessions: dto.totalSessions || null,
        sessionsPerWeek: dto.sessionsPerWeek || null,
        classScheduleId: dto.classScheduleId || null,
        freezeMaxCount: dto.freezeMaxCount ?? 0,
        freezeMaxTotalDays: dto.freezeMaxTotalDays ?? 0,
        minUpfrontPercent: dto.minUpfrontPercent ?? null,
        dueAfterDays: dto.dueAfterDays ?? null,
        dueAfterPercent: dto.dueAfterPercent ?? null,
        maxInvitations: dto.maxInvitations ?? 0,
        freePtSessions: dto.freePtSessions ?? 0,
        commissionable,
        commissionBasePrice:
          dto.commissionBasePrice !== undefined && dto.commissionBasePrice !== null
            ? piastersToDecimal(dto.commissionBasePrice)
            : null,
        commissionMilestones: dto.commissionMilestones ?? 1,
        isActive: dto.isActive !== undefined ? dto.isActive : true,
        includedServices:
          dto.includedServices && dto.includedServices.length > 0
            ? {
                create: dto.includedServices.map((is) => ({
                  serviceId: is.serviceId,
                  quantity: is.quantity ?? null,
                })),
              }
            : undefined,
      },
    });

    await this.auditService.log({
      gymId,
      actorId,
      action: "PLAN_CREATE",
      entityType: "Plan",
      entityId: created.id,
      after: { name: created.name, price: dto.price, kind: created.kind },
    });

    return this.getById(gymId, created.id);
  }

  async update(gymId: string, actorId: string, id: string, dto: UpdatePlanDto) {
    const existing = await this.prisma.plan.findFirst({
      where: { id, gymId },
    });

    if (!existing) {
      throw new NotFoundException({
        statusCode: 404,
        code: "NOT_FOUND",
        message: "Plan not found",
      });
    }

    this.validatePlan(dto, existing.kind);

    const data: any = {};
    if (dto.name !== undefined) data.name = dto.name;
    if (dto.category !== undefined) data.category = dto.category?.trim() || null;
    if (dto.price !== undefined) data.price = piastersToDecimal(dto.price);
    if (dto.durationDays !== undefined) data.durationDays = dto.durationDays;
    if (dto.grantsFloorAccess !== undefined) data.grantsFloorAccess = dto.grantsFloorAccess;
    if (dto.totalSessions !== undefined) data.totalSessions = dto.totalSessions;
    if (dto.sessionsPerWeek !== undefined) data.sessionsPerWeek = dto.sessionsPerWeek;
    if (dto.classScheduleId !== undefined) data.classScheduleId = dto.classScheduleId;
    if (dto.freezeMaxCount !== undefined) data.freezeMaxCount = dto.freezeMaxCount;
    if (dto.freezeMaxTotalDays !== undefined) data.freezeMaxTotalDays = dto.freezeMaxTotalDays;
    if (dto.minUpfrontPercent !== undefined) data.minUpfrontPercent = dto.minUpfrontPercent;
    if (dto.dueAfterDays !== undefined) data.dueAfterDays = dto.dueAfterDays;
    if (dto.dueAfterPercent !== undefined) data.dueAfterPercent = dto.dueAfterPercent;
    if (dto.maxInvitations !== undefined) data.maxInvitations = dto.maxInvitations;
    if (dto.freePtSessions !== undefined) data.freePtSessions = dto.freePtSessions;
    if (dto.commissionable !== undefined) data.commissionable = dto.commissionable;
    if (dto.commissionBasePrice !== undefined) {
      data.commissionBasePrice =
        dto.commissionBasePrice !== null
          ? piastersToDecimal(dto.commissionBasePrice)
          : null;
    }
    if (dto.commissionMilestones !== undefined) data.commissionMilestones = dto.commissionMilestones;
    if (dto.isActive !== undefined) data.isActive = dto.isActive;

    const updated = await this.prisma.plan.update({
      where: { id },
      data,
    });

    if (dto.includedServices !== undefined) {
      await this.prisma.planService.deleteMany({ where: { planId: id } });
      if (dto.includedServices.length > 0) {
        await this.prisma.planService.createMany({
          data: dto.includedServices.map((is) => ({
            planId: id,
            serviceId: is.serviceId,
            quantity: is.quantity ?? null,
          })),
        });
      }
    }

    await this.auditService.log({
      gymId,
      actorId,
      action: "PLAN_UPDATE",
      entityType: "Plan",
      entityId: updated.id,
      before: existing,
      after: updated,
    });

    return this.getById(gymId, updated.id);
  }

  async archive(gymId: string, actorId: string, id: string) {
    const existing = await this.prisma.plan.findFirst({
      where: { id, gymId },
    });

    if (!existing) {
      throw new NotFoundException({
        statusCode: 404,
        code: "NOT_FOUND",
        message: "Plan not found",
      });
    }

    const updated = await this.prisma.plan.update({
      where: { id },
      data: { isActive: false },
    });

    await this.auditService.log({
      gymId,
      actorId,
      action: "PLAN_ARCHIVE",
      entityType: "Plan",
      entityId: updated.id,
    });

    return { success: true };
  }

  async restore(gymId: string, actorId: string, id: string) {
    const existing = await this.prisma.plan.findFirst({
      where: { id, gymId },
    });

    if (!existing) {
      throw new NotFoundException({
        statusCode: 404,
        code: "NOT_FOUND",
        message: "Plan not found",
      });
    }

    const updated = await this.prisma.plan.update({
      where: { id },
      data: { isActive: true },
    });

    await this.auditService.log({
      gymId,
      actorId,
      action: "PLAN_RESTORE",
      entityType: "Plan",
      entityId: updated.id,
    });

    return { success: true };
  }

  async deletePlan(gymId: string, actorId: string, id: string) {
    const existing = await this.prisma.plan.findFirst({
      where: { id, gymId },
      select: { id: true, name: true, isActive: true },
    });

    if (!existing) {
      throw new NotFoundException({
        statusCode: 404,
        code: "NOT_FOUND",
        message: "الباقة غير موجودة",
      });
    }

    const [activeCount, totalCount] = await Promise.all([
      this.prisma.subscription.count({
        where: { gymId, planId: id, status: { in: ["ACTIVE", "FROZEN"] } },
      }),
      this.prisma.subscription.count({
        where: { gymId, planId: id },
      }),
    ]);

    if (activeCount > 0) {
      throw new ConflictException({
        statusCode: 409,
        code: "PLAN_IN_USE",
        message: `لا يمكن حذف الباقة لوجود ${activeCount} مشترك نشط أو مجمد عليها حالياً`,
      });
    }

    if (totalCount === 0) {
      await this.prisma.$transaction(async (tx) => {
        await tx.promotionPlan.deleteMany({ where: { planId: id } });
        await tx.plan.delete({ where: { id } });
      });

      await this.auditService.log({
        gymId,
        actorId,
        action: "PLAN_DELETE",
        entityType: "Plan",
        entityId: id,
        before: { name: existing.name },
      });

      return { success: true, mode: "HARD_DELETED" as const, historicalCount: 0 };
    }

    await this.prisma.plan.update({
      where: { id },
      data: { isActive: false },
    });

    await this.auditService.log({
      gymId,
      actorId,
      action: "PLAN_ARCHIVE_UNUSED",
      entityType: "Plan",
      entityId: id,
      after: { isActive: false, historicalSubscriptions: totalCount },
    });

    return {
      success: true,
      mode: "ARCHIVED" as const,
      historicalCount: totalCount,
    };
  }

  async cleanupUnused(gymId: string, actorId: string) {
    const [plans, activeCounts, totalCounts] = await Promise.all([
      this.prisma.plan.findMany({
        where: { gymId },
        select: { id: true, name: true, isActive: true },
      }),
      this.prisma.subscription.groupBy({
        by: ["planId"],
        where: { gymId, status: { in: ["ACTIVE", "FROZEN"] } },
        _count: { _all: true },
      }),
      this.prisma.subscription.groupBy({
        by: ["planId"],
        where: { gymId },
        _count: { _all: true },
      }),
    ]);

    const activeByPlan = new Map<string, number>();
    for (const row of activeCounts) activeByPlan.set(row.planId, row._count._all);

    const totalByPlan = new Map<string, number>();
    for (const row of totalCounts) totalByPlan.set(row.planId, row._count._all);

    const hardDeleteIds: string[] = [];
    const archiveIds: string[] = [];

    for (const plan of plans) {
      const active = activeByPlan.get(plan.id) ?? 0;
      if (active > 0) continue;
      const total = totalByPlan.get(plan.id) ?? 0;
      if (total === 0) {
        hardDeleteIds.push(plan.id);
      } else if (plan.isActive) {
        archiveIds.push(plan.id);
      }
    }

    if (hardDeleteIds.length > 0 || archiveIds.length > 0) {
      await this.prisma.$transaction(async (tx) => {
        if (hardDeleteIds.length > 0) {
          await tx.promotionPlan.deleteMany({
            where: { planId: { in: hardDeleteIds } },
          });
          await tx.plan.deleteMany({
            where: { gymId, id: { in: hardDeleteIds } },
          });
        }
        if (archiveIds.length > 0) {
          await tx.plan.updateMany({
            where: { gymId, id: { in: archiveIds } },
            data: { isActive: false },
          });
        }
      });

      await this.auditService.log({
        gymId,
        actorId,
        action: "PLANS_CLEANUP_UNUSED",
        entityType: "Plan",
        entityId: gymId,
        after: {
          hardDeletedCount: hardDeleteIds.length,
          archivedCount: archiveIds.length,
        },
      });
    }

    return {
      hardDeletedCount: hardDeleteIds.length,
      archivedCount: archiveIds.length,
      totalProcessed: hardDeleteIds.length + archiveIds.length,
    };
  }
}
