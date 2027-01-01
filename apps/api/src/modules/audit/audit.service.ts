import { Injectable, Logger } from "@nestjs/common";
import { PrismaService } from "../../prisma/prisma.service";
import type { Prisma } from "@gym/db";
import type { AuditLogActorInfo, AuditLogListResponse } from "@gym/contracts";

export interface CreateAuditLogParams {
  gymId?: string | null;
  actorId?: string | null;
  action: string;
  entityType: string;
  entityId: string;
  before?: unknown;
  after?: unknown;
}

export interface QueryAuditLogsParams {
  gymId: string;
  category?: string;
  action?: string;
  entityType?: string;
  actorId?: string;
  fromDate?: string;
  toDate?: string;
  q?: string;
  page?: number;
  limit?: number;
}

const ROTATION_ACTIONS = [
  "ROTATION_OVERRIDE_FITNESS",
  "ROTATION_OVERRIDE_PT",
  "MANUAL_COACH_ASSIGNED_FITNESS",
  "MANUAL_COACH_ASSIGNED_PT",
  "ROTATION_QUEUE_UPDATED",
];

const AUTH_ACTIONS = [
  "ADMIN_LOGIN",
  "STAFF_LOGIN",
  "ADMIN_DASHBOARD_OPENED",
];

const SUBSCRIPTION_ACTIONS = [
  "SUBSCRIPTION_FREEZE",
  "SUBSCRIPTION_UNFREEZE",
  "SUBSCRIPTION_CANCEL",
  "SUBSCRIPTION_CHANGE_COACH",
  "SUBSCRIPTION_CHANGE_CLASS_SLOTS",
];

const EXCLUDED_ROUTINE_ACTIONS = ["SUBSCRIPTION_CREATED"];

const FINANCE_ACTIONS = [
  "INVOICE_VOID",
  "MANUAL_DISCOUNT_APPLIED",
  "DISCOUNT_APPROVE",
  "DISCOUNT_APPROVED",
  "SHIFT_BATCH_CLOSE",
  "ADMIN_CLOSE_ALL_SHIFTS",
  "EXPENSE_VOID",
];

const SETTINGS_ACTIONS = [
  "GYM_SETTINGS_UPDATE",
  "BACKUP_CREATED",
  "BACKUP_CONFIG_UPDATED",
  "STAFF_CREATED",
  "STAFF_UPDATED",
];

@Injectable()
export class AuditService {
  private readonly logger = new Logger(AuditService.name);
  private readonly recentAdminOpen = new Map<string, number>();

  constructor(private readonly prisma: PrismaService) {}

  async log(params: CreateAuditLogParams) {
    return this.prisma.auditLog.create({
      data: {
        gymId: params.gymId || null,
        actorId: params.actorId || null,
        action: params.action,
        entityType: params.entityType,
        entityId: params.entityId,
        before:
          params.before !== undefined
            ? (params.before as Prisma.InputJsonValue)
            : undefined,
        after:
          params.after !== undefined
            ? (params.after as Prisma.InputJsonValue)
            : undefined,
      },
    });
  }

  async logSafe(params: CreateAuditLogParams): Promise<void> {
    try {
      await this.log(params);
    } catch (err: unknown) {
      this.logger.warn(
        `Audit log write failed (${params.action}): ${err instanceof Error ? err.message : String(err)}`
      );
    }
  }

  /**
   * Deduplicated admin dashboard open audit (logs at most once per 15 min per actor+gym).
   */
  async logAdminPanelOpened(params: {
    gymId: string;
    actorId: string;
    actorName?: string;
    actorRole?: string;
  }): Promise<void> {
    const key = `${params.gymId}:${params.actorId}`;
    const now = Date.now();
    const last = this.recentAdminOpen.get(key) ?? 0;
    if (now - last < 15 * 60 * 1000) return;
    this.recentAdminOpen.set(key, now);

    await this.logSafe({
      gymId: params.gymId,
      actorId: params.actorId,
      action: "ADMIN_DASHBOARD_OPENED",
      entityType: "AdminPanel",
      entityId: params.gymId,
      after: {
        actorName: params.actorName || null,
        actorRole: params.actorRole || null,
        openedAt: new Date(now).toISOString(),
      },
    });
  }

  private getCategoryActions(category?: string): string[] | null {
    switch ((category || "").toUpperCase()) {
      case "ROTATION":
        return ROTATION_ACTIONS;
      case "AUTH":
        return AUTH_ACTIONS;
      case "SUBSCRIPTION":
        return SUBSCRIPTION_ACTIONS;
      case "FINANCE":
        return FINANCE_ACTIONS;
      case "SETTINGS":
        return SETTINGS_ACTIONS;
      default:
        return null;
    }
  }

  async list(params: QueryAuditLogsParams): Promise<AuditLogListResponse> {
    const page = Math.max(1, params.page || 1);
    const limit = Math.min(100, Math.max(1, params.limit || 25));
    const skip = (page - 1) * limit;

    const where: Prisma.AuditLogWhereInput = {
      gymId: params.gymId,
    };

    const categoryActions = this.getCategoryActions(params.category);
    if (params.action) {
      where.action = params.action;
    } else if (categoryActions) {
      where.action = { in: categoryActions };
    } else {
      where.action = { notIn: EXCLUDED_ROUTINE_ACTIONS };
    }

    if (params.entityType) {
      where.entityType = params.entityType;
    }
    if (params.actorId) {
      where.actorId = params.actorId;
    }
    if (params.fromDate || params.toDate) {
      const createdAt: Prisma.DateTimeFilter = {};
      if (params.fromDate) {
        createdAt.gte = new Date(params.fromDate);
      }
      if (params.toDate) {
        const end = new Date(params.toDate);
        if (params.toDate.length === 10) {
          end.setHours(23, 59, 59, 999);
        }
        createdAt.lte = end;
      }
      where.createdAt = createdAt;
    }

    const q = (params.q || "").trim();
    if (q) {
      const matchingStaff = await this.prisma.staff.findMany({
        where: {
          gymId: params.gymId,
          OR: [
            { name: { contains: q, mode: "insensitive" } },
            { email: { contains: q, mode: "insensitive" } },
          ],
        },
        select: { id: true },
      });
      const matchingActorIds = matchingStaff.map((s) => s.id);
      where.OR = [
        { action: { contains: q, mode: "insensitive" } },
        { entityType: { contains: q, mode: "insensitive" } },
        { entityId: { contains: q, mode: "insensitive" } },
        ...(matchingActorIds.length > 0
          ? [{ actorId: { in: matchingActorIds } }]
          : []),
      ];
    }

    const startOfToday = new Date();
    startOfToday.setHours(0, 0, 0, 0);

    const [
      rows,
      total,
      totalToday,
      rotationOverridesToday,
      subscriptionEditsToday,
      adminAccessToday,
    ] = await Promise.all([
      this.prisma.auditLog.findMany({
        where,
        orderBy: { createdAt: "desc" },
        skip,
        take: limit,
      }),
      this.prisma.auditLog.count({ where }),
      this.prisma.auditLog.count({
        where: {
          gymId: params.gymId,
          action: { notIn: EXCLUDED_ROUTINE_ACTIONS },
          createdAt: { gte: startOfToday },
        },
      }),
      this.prisma.auditLog.count({
        where: {
          gymId: params.gymId,
          action: {
            in: [
              "ROTATION_OVERRIDE_FITNESS",
              "ROTATION_OVERRIDE_PT",
              "ROTATION_QUEUE_UPDATED",
            ],
          },
          createdAt: { gte: startOfToday },
        },
      }),
      this.prisma.auditLog.count({
        where: {
          gymId: params.gymId,
          action: { in: SUBSCRIPTION_ACTIONS },
          createdAt: { gte: startOfToday },
        },
      }),
      this.prisma.auditLog.count({
        where: {
          gymId: params.gymId,
          action: { in: AUTH_ACTIONS },
          createdAt: { gte: startOfToday },
        },
      }),
    ]);

    const actorIds = Array.from(
      new Set(
        rows
          .map((r) => r.actorId)
          .filter((id): id is string => typeof id === "string" && id.length > 0)
      )
    );

    const staffRows =
      actorIds.length > 0
        ? await this.prisma.staff.findMany({
            where: { id: { in: actorIds } },
            select: { id: true, name: true, email: true, role: true },
          })
        : [];
    const actorMap = new Map<string, AuditLogActorInfo>(
      staffRows.map((s) => [
        s.id,
        { id: s.id, name: s.name, email: s.email, role: s.role },
      ])
    );

    return {
      items: rows.map((r) => ({
        id: r.id,
        gymId: r.gymId,
        actorId: r.actorId,
        actor: r.actorId ? actorMap.get(r.actorId) || null : null,
        action: r.action,
        entityType: r.entityType,
        entityId: r.entityId,
        before:
          r.before && typeof r.before === "object" && !Array.isArray(r.before)
            ? (r.before as Record<string, unknown>)
            : null,
        after:
          r.after && typeof r.after === "object" && !Array.isArray(r.after)
            ? (r.after as Record<string, unknown>)
            : null,
        createdAt: r.createdAt.toISOString(),
      })),
      total,
      page,
      limit,
      stats: {
        totalToday,
        rotationOverridesToday,
        subscriptionEditsToday,
        adminAccessToday,
      },
    };
  }
}
