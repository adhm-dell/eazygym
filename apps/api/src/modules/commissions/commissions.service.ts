import {
  Injectable,
  BadRequestException,
  NotFoundException,
} from "@nestjs/common";
import { PrismaService } from "../../prisma/prisma.service";
import {
  toMinor,
  fromMinor,
  buildMilestones,
  allocateCollected,
  shiftPendingMilestones as domainShiftPending,
  validateTiers,
  pickTier,
  monthlyCommission,
  splitOnTransfer,
  percentOf,
  bpsOf,
  TierConfigError,
  type Tier,
  type HeldMilestone,
} from "@gym/domain";
import { CommissionEntryStatus, PayrollLineKind } from "@gym/db";
import type { CommissionTierItem } from "@gym/contracts";

@Injectable()
export class CommissionsService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Get configured commission tiers for a coach or gym default (coachId: null).
   */
  async getTiers(gymId: string, coachId?: string | null) {
    if (coachId) {
      const coachTiers = await this.prisma.commissionTier.findMany({
        where: { gymId, coachId },
        orderBy: { minRevenue: "asc" },
      });
      if (coachTiers.length > 0) {
        return coachTiers.map((t) => ({
          id: t.id,
          minRevenue: Number(t.minRevenue),
          percent: Number(t.percent),
          coachId: t.coachId,
        }));
      }
    }

    const defaultTiers = await this.prisma.commissionTier.findMany({
      where: { gymId, coachId: null },
      orderBy: { minRevenue: "asc" },
    });

    return defaultTiers.map((t) => ({
      id: t.id,
      minRevenue: Number(t.minRevenue),
      percent: Number(t.percent),
      coachId: null,
    }));
  }

  /**
   * Atomically set tiers for a coach or gym default.
   */
  async setTiers(
    gymId: string,
    coachId: string | null | undefined,
    tiers: CommissionTierItem[]
  ) {
    const domainTiers: Tier[] = tiers.map((t) => ({
      minRevenue: toMinor(t.minRevenue),
      percent: t.percent,
    }));

    try {
      validateTiers(domainTiers);
    } catch (err: any) {
      if (err instanceof TierConfigError) {
        throw new BadRequestException({
          statusCode: 400,
          code: err.message,
          message: `Tier validation error: ${err.message}`,
        });
      }
      throw err;
    }

    const targetCoachId = coachId || null;

    return this.prisma.$transaction(async (tx) => {
      await tx.commissionTier.deleteMany({
        where: { gymId, coachId: targetCoachId },
      });

      await tx.commissionTier.createMany({
        data: tiers.map((t) => ({
          gymId,
          coachId: targetCoachId,
          minRevenue: t.minRevenue,
          percent: t.percent,
        })),
      });

      const updated = await tx.commissionTier.findMany({
        where: { gymId, coachId: targetCoachId },
        orderBy: { minRevenue: "asc" },
      });

      return updated.map((t) => ({
        id: t.id,
        minRevenue: Number(t.minRevenue),
        percent: Number(t.percent),
        coachId: t.coachId,
      }));
    });
  }

  /**
   * Generates commission milestones AT SALE for a commissionable PT subscription.
   */
  async generateMilestones(
    tx: any,
    gymId: string,
    subscription: {
      id: string;
      price: any;
      commissionMilestones: number;
      startDate: Date;
      durationDays: number;
    },
    initialCoachId: string
  ) {
    const priceMinor = toMinor(Number(subscription.price));
    const count = subscription.commissionMilestones || 1;

    const milestones = buildMilestones({
      price: priceMinor,
      milestones: count,
      startDate: new Date(subscription.startDate),
      durationDays: subscription.durationDays,
    });

    for (const m of milestones) {
      await tx.commissionEntry.upsert({
        where: {
          subscriptionId_milestoneIndex_coachId: {
            subscriptionId: subscription.id,
            milestoneIndex: m.index,
            coachId: initialCoachId,
          },
        },
        update: {
          periodStart: m.periodStart,
          dueDate: m.dueDate,
          baseAmount: fromMinor(m.base),
        },
        create: {
          gymId,
          subscriptionId: subscription.id,
          coachId: initialCoachId,
          milestoneIndex: m.index,
          periodStart: m.periodStart,
          dueDate: m.dueDate,
          baseAmount: fromMinor(m.base),
          shareBps: 10000,
          allocatedBase: 0,
          status: CommissionEntryStatus.PENDING,
        },
      });
    }
  }

  /**
   * Compute proportional shareBps per coach from class schedules (sums to 10_000).
   */
  computeClassCoachShares(
    schedules: Array<{ coachId: string }>
  ): Array<{ coachId: string; shareBps: number }> {
    if (!schedules.length) return [];
    const counts = new Map<string, number>();
    for (const s of schedules) {
      if (!s.coachId) continue;
      counts.set(s.coachId, (counts.get(s.coachId) || 0) + 1);
    }
    const entries = Array.from(counts.entries()).sort((a, b) => b[1] - a[1]);
    if (entries.length === 0) return [];
    if (entries.length === 1) {
      return [{ coachId: entries[0]![0], shareBps: 10000 }];
    }

    const totalSlots = entries.reduce((sum, [, count]) => sum + count, 0);
    const shares = entries.map(([coachId, count]) => ({
      coachId,
      shareBps: Math.floor((count * 10000) / totalSlots),
    }));
    const used = shares.reduce((sum, s) => sum + s.shareBps, 0);
    if (shares[0]) {
      shares[0].shareBps += 10000 - used;
    }
    return shares;
  }

  /**
   * Generates commission milestones AT SALE for a CLASS subscription,
   * attributing revenue to the class schedule's instructor(s).
   */
  async generateClassMilestones(
    tx: any,
    gymId: string,
    subscription: {
      id: string;
      price: any;
      commissionMilestones: number;
      startDate: Date;
      durationDays: number;
    },
    coachShares: Array<{ coachId: string; shareBps: number }>
  ) {
    if (!coachShares.length) return;
    const priceMinor = toMinor(Number(subscription.price));
    if (priceMinor <= 0) return;

    const count = subscription.commissionMilestones || 1;
    const milestones = buildMilestones({
      price: priceMinor,
      milestones: count,
      startDate: new Date(subscription.startDate),
      durationDays: subscription.durationDays,
    });

    for (const m of milestones) {
      for (const share of coachShares) {
        if (share.shareBps <= 0) continue;
        await tx.commissionEntry.upsert({
          where: {
            subscriptionId_milestoneIndex_coachId: {
              subscriptionId: subscription.id,
              milestoneIndex: m.index,
              coachId: share.coachId,
            },
          },
          update: {
            periodStart: m.periodStart,
            dueDate: m.dueDate,
            baseAmount: fromMinor(m.base),
            shareBps: share.shareBps,
          },
          create: {
            gymId,
            subscriptionId: subscription.id,
            coachId: share.coachId,
            milestoneIndex: m.index,
            periodStart: m.periodStart,
            dueDate: m.dueDate,
            baseAmount: fromMinor(m.base),
            shareBps: share.shareBps,
            allocatedBase: 0,
            status: CommissionEntryStatus.PENDING,
          },
        });
      }
    }
  }

  /**
   * Sync unpaid commission entries when a CLASS subscription's slots change.
   * Preserves already-paid entries in closed payroll runs.
   */
  async syncClassSubscriptionEntries(
    tx: any,
    gymId: string,
    subscription: {
      id: string;
      price: any;
      commissionMilestones: number;
      startDate: Date;
      durationDays: number;
    },
    coachShares: Array<{ coachId: string; shareBps: number }>
  ) {
    const paidEntries = await tx.commissionEntry.findMany({
      where: {
        subscriptionId: subscription.id,
        payrollRunId: { not: null },
      },
      select: { milestoneIndex: true },
    });
    const paidIndices = new Set<number>(paidEntries.map((e: any) => Number(e.milestoneIndex)));

    await tx.commissionEntry.deleteMany({
      where: {
        subscriptionId: subscription.id,
        payrollRunId: null,
      },
    });

    if (!coachShares.length) return;
    const priceMinor = toMinor(Number(subscription.price));
    if (priceMinor <= 0) return;

    const count = subscription.commissionMilestones || 1;
    const milestones = buildMilestones({
      price: priceMinor,
      milestones: count,
      startDate: new Date(subscription.startDate),
      durationDays: subscription.durationDays,
    });

    for (const m of milestones) {
      if (paidIndices.has(m.index)) continue;
      for (const share of coachShares) {
        if (share.shareBps <= 0) continue;
        await tx.commissionEntry.create({
          data: {
            gymId,
            subscriptionId: subscription.id,
            coachId: share.coachId,
            milestoneIndex: m.index,
            periodStart: m.periodStart,
            dueDate: m.dueDate,
            baseAmount: fromMinor(m.base),
            shareBps: share.shareBps,
            allocatedBase: 0,
            status: CommissionEntryStatus.PENDING,
          },
        });
      }
    }

    await this.recomputeAllocation(tx, gymId, subscription.id);
  }

  /**
   * Recompute allocation of collected money across milestones (waterfall).
   * Called after every payment, refund, or void.
   */
  async recomputeAllocation(tx: any, gymId: string, subscriptionId: string) {
    const sub = await tx.subscription.findUnique({
      where: { id: subscriptionId },
      include: { invoiceItem: true },
    });

    if (!sub || !sub.invoiceItemId) return;

    // Sum payment allocations of this subscription's invoice item.
    // For Bundle/Premium plans with commissionBasePrice, only coach-attributed allocations count
    // toward the PT commission waterfall (excluding the non-commissionable Gym floor slice).
    const allocations = await tx.paymentAllocation.findMany({
      where: {
        invoiceItemId: sub.invoiceItemId,
        ...(sub.commissionBasePrice !== null && sub.commissionBasePrice !== undefined
          ? { coachId: { not: null } }
          : {}),
      },
    });

    const collectedMinor = allocations.reduce(
      (sum: number, a: any) => sum + toMinor(Number(a.amount)),
      0
    );

    // Fetch entries
    const entries = await tx.commissionEntry.findMany({
      where: { subscriptionId },
      orderBy: { milestoneIndex: "asc" },
    });

    if (entries.length === 0) return;

    // Deduplicate milestone indices
    const uniqueIndices: number[] = Array.from(new Set<number>(entries.map((e: any) => Number(e.milestoneIndex)))).sort(
      (a, b) => a - b
    );

    const milestoneBases = uniqueIndices.map((idx) => {
      const match = entries.find((e: any) => e.milestoneIndex === idx);
      return { base: toMinor(Number(match.baseAmount)) };
    });

    const allocatedSlices = allocateCollected(collectedMinor, milestoneBases);

    const now = new Date();

    for (let i = 0; i < uniqueIndices.length; i++) {
      const idx = uniqueIndices[i];
      const sliceMinor = allocatedSlices[i] || 0;
      const sliceDecimal = fromMinor(sliceMinor);

      const matchingRows = entries.filter((e: any) => e.milestoneIndex === idx);
      for (const row of matchingRows) {
        let newStatus = row.status;
        if (row.status === CommissionEntryStatus.PENDING && new Date(row.dueDate) <= now) {
          newStatus = CommissionEntryStatus.EARNED;
        }

        await tx.commissionEntry.update({
          where: { id: row.id },
          data: {
            allocatedBase: sliceDecimal,
            status: newStatus,
          },
        });
      }
    }
  }

  /**
   * Shift pending milestones forward on freeze.
   */
  async shiftPendingMilestones(
    tx: any,
    subscriptionId: string,
    freezeDays: number,
    now: Date
  ) {
    const entries = await tx.commissionEntry.findMany({
      where: {
        subscriptionId,
        payrollRunId: null,
        status: { in: [CommissionEntryStatus.PENDING, CommissionEntryStatus.EARNED] },
      },
    });

    const domainInput: Array<{ id: string; dueDate: Date; periodStart: Date }> = entries.map((e: any) => ({
      id: e.id,
      dueDate: new Date(e.dueDate),
      periodStart: new Date(e.periodStart),
    }));

    const shifted = domainShiftPending(domainInput, now, freezeDays);

    for (const s of shifted) {
      await tx.commissionEntry.update({
        where: { id: s.id },
        data: {
          periodStart: s.periodStart,
          dueDate: s.dueDate,
        },
      });
    }
  }

  /**
   * Void unearned entries when subscription is cancelled or voided.
   */
  async voidUnearned(tx: any, subscriptionId: string) {
    await tx.commissionEntry.updateMany({
      where: {
        subscriptionId,
        payrollRunId: null,
      },
      data: {
        status: CommissionEntryStatus.VOID,
      },
    });
  }

  /**
   * Split milestones on coach transfer.
   */
  async handleCoachTransfer(
    tx: any,
    subscriptionId: string,
    oldCoachId: string,
    newCoachId: string,
    transferAt: Date
  ) {
    let entries = await tx.commissionEntry.findMany({
      where: {
        subscriptionId,
        coachId: oldCoachId,
        payrollRunId: null,
        status: { not: CommissionEntryStatus.VOID },
      },
    });

    // Fallback: If subscription had no generated commission entries yet, generate them now for the old coach
    if (entries.length === 0) {
      const sub = await tx.subscription.findUnique({
        where: { id: subscriptionId },
      });
      if (sub && sub.kind === "PT") {
        await this.generateMilestones(
          tx,
          sub.gymId,
          {
            id: sub.id,
            price: sub.price,
            commissionMilestones: sub.commissionMilestones || 1,
            startDate: sub.startDate,
            durationDays: sub.durationDays,
          },
          oldCoachId
        );
        entries = await tx.commissionEntry.findMany({
          where: {
            subscriptionId,
            coachId: oldCoachId,
            payrollRunId: null,
            status: { not: CommissionEntryStatus.VOID },
          },
        });
      }
    }

    const heldMilestones: HeldMilestone[] = entries.map((e: any) => ({
      index: e.milestoneIndex,
      periodStart: new Date(e.periodStart),
      dueDate: new Date(e.dueDate),
      heldBps: e.shareBps,
    }));

    const splits = splitOnTransfer(heldMilestones, transferAt);

    for (const split of splits) {
      const oldEntry = entries.find((e: any) => e.milestoneIndex === split.index);
      if (!oldEntry) continue;

      if (split.oldKeepsBps === 0 && split.newGetsBps > 0) {
        // Full transfer to new coach
        await tx.commissionEntry.update({
          where: { id: oldEntry.id },
          data: {
            coachId: newCoachId,
            shareBps: split.newGetsBps,
          },
        });
      } else if (split.oldKeepsBps > 0 && split.newGetsBps > 0) {
        // Split between old and new
        await tx.commissionEntry.update({
          where: { id: oldEntry.id },
          data: {
            shareBps: split.oldKeepsBps,
          },
        });

        await tx.commissionEntry.create({
          data: {
            gymId: oldEntry.gymId,
            subscriptionId: oldEntry.subscriptionId,
            coachId: newCoachId,
            milestoneIndex: oldEntry.milestoneIndex,
            periodStart: oldEntry.periodStart,
            dueDate: oldEntry.dueDate,
            baseAmount: oldEntry.baseAmount,
            shareBps: split.newGetsBps,
            allocatedBase: oldEntry.allocatedBase,
            status: oldEntry.status,
          },
        });
      }
    }
  }

  /**
   * Get coach's performance numbers, revenue, and commission for a month.
   */
  async getCoachMonthlyCommission(
    gymId: string,
    coachId: string,
    year: number,
    month: number
  ) {
    const coach = await this.prisma.staff.findFirst({
      where: { id: coachId, gymId },
    });

    if (!coach) {
      throw new NotFoundException({
        statusCode: 404,
        code: "COACH_NOT_FOUND",
        message: `Coach ${coachId} not found`,
      });
    }

    const gym = await this.prisma.gym.findUnique({
      where: { id: gymId },
      select: { classCommissionPercent: true },
    });
    const classCommissionPercent = Number((gym as any)?.classCommissionPercent ?? 50);

    const monthStart = new Date(Date.UTC(year, month - 1, 1, 0, 0, 0));
    const monthEnd = new Date(Date.UTC(year, month, 0, 23, 59, 59, 999));

    // 1. Collected revenue of coach in this month (split PT vs CLASS so PT tiers stay purely PT-driven)
    const allocations = await this.prisma.paymentAllocation.findMany({
      where: {
        gymId,
        coachId,
        createdAt: { gte: monthStart, lte: monthEnd },
      },
      include: {
        invoiceItem: {
          select: {
            subscription: {
              select: { kind: true },
            },
          },
        },
      },
    });

    const ptCollectedMinor = allocations
      .filter((a) => a.invoiceItem?.subscription?.kind !== "CLASS")
      .reduce((sum, a) => sum + toMinor(Number(a.amount)), 0);

    const classCollectedMinor = allocations
      .filter((a) => a.invoiceItem?.subscription?.kind === "CLASS")
      .reduce((sum, a) => sum + toMinor(Number(a.amount)), 0);

    // 2. PT Tiers
    const rawTiers = await this.getTiers(gymId, coachId);
    const domainTiers: Tier[] = rawTiers.map((t) => ({
      minRevenue: toMinor(t.minRevenue),
      percent: t.percent,
    }));

    let currentTier: Tier = { minRevenue: 0, percent: 0 };
    if (domainTiers.length > 0) {
      try {
        currentTier = pickTier(domainTiers, ptCollectedMinor);
      } catch {
        currentTier = { minRevenue: 0, percent: 0 };
      }
    }

    // 3. Eligible entries for this month (both PT and CLASS)
    // Scope to dueDate within [monthStart, monthEnd] so settled historical months
    // never bleed into the current month, while still allowing browsing past months.
    const entries = await this.prisma.commissionEntry.findMany({
      where: {
        gymId,
        coachId,
        status: { not: CommissionEntryStatus.VOID },
        dueDate: { gte: monthStart, lte: monthEnd },
      },
      include: {
        subscription: {
          include: {
            member: { select: { id: true, name: true, code: true } },
            plan: { select: { id: true, name: true, kind: true } },
            classSlots: {
              include: {
                classSchedule: { select: { id: true, name: true } },
              },
            },
          },
        },
        invoiceItem: {
          include: {
            invoice: {
              include: {
                member: { select: { id: true, name: true, code: true } },
                visitor: { select: { id: true, name: true, phone: true } },
              },
            },
          },
        },
      },
      orderBy: { dueDate: "asc" },
    });

    const ptEntries = entries.filter((e) => e.subscription?.kind !== "CLASS");
    const classEntries = entries.filter((e) => e.subscription?.kind === "CLASS");

    const ptResult = monthlyCommission({
      entries: ptEntries.map((e) => ({
        allocatedBase: toMinor(Number(e.allocatedBase)),
        shareBps: e.shareBps,
      })),
      tier: currentTier,
    });

    const classResult = monthlyCommission({
      entries: classEntries.map((e) => ({
        allocatedBase: toMinor(Number(e.allocatedBase)),
        shareBps: e.shareBps,
      })),
      tier: { minRevenue: 0, percent: classCommissionPercent },
    });

    const classSubscribersCount = new Set(
      classEntries.map((e) => e.subscription?.memberId || e.subscriptionId || e.id)
    ).size;

    const totalCommissionableBaseMinor =
      ptResult.commissionableBase + classResult.commissionableBase;
    const totalCommissionMinor = ptResult.commission + classResult.commission;

    // Next tier progress (PT)
    const sortedTiers = [...domainTiers].sort((a, b) => a.minRevenue - b.minRevenue);
    const nextTier = sortedTiers.find((t) => t.minRevenue > ptCollectedMinor);

    // 4. Fetch monthly PayrollRun manual lines (BONUS / DEDUCTION / ADJUSTMENT) for this coach
    const payrollRun = await this.prisma.payrollRun.findUnique({
      where: { gymId_year_month: { gymId, year, month } },
      include: {
        lines: {
          where: {
            staffId: coachId,
            kind: {
              in: [
                PayrollLineKind.BONUS,
                PayrollLineKind.DEDUCTION,
                PayrollLineKind.ADJUSTMENT,
              ],
            },
          },
          orderBy: { id: "asc" },
        },
      },
    });

    let bonusesMinor = 0;
    let deductionsMinor = 0;
    let adjustmentsMinor = 0;

    const payrollAdjustments = (payrollRun?.lines || []).map((line) => {
      const val = Number(line.amount);
      const minor = toMinor(val);
      if (line.kind === PayrollLineKind.BONUS) {
        bonusesMinor += Math.abs(minor);
      } else if (line.kind === PayrollLineKind.DEDUCTION) {
        deductionsMinor += Math.abs(minor);
      } else if (line.kind === PayrollLineKind.ADJUSTMENT) {
        adjustmentsMinor += minor;
      }
      return {
        id: line.id,
        kind: line.kind as "BONUS" | "DEDUCTION" | "ADJUSTMENT",
        amount:
          line.kind === PayrollLineKind.DEDUCTION
            ? -Math.abs(val)
            : line.kind === PayrollLineKind.BONUS
            ? Math.abs(val)
            : val,
        description: line.description || null,
      };
    });

    const baseSalaryMinor = toMinor(Number(coach.baseSalary || 0));
    const netExpectedIncomeMinor =
      baseSalaryMinor +
      totalCommissionMinor +
      bonusesMinor -
      deductionsMinor +
      adjustmentsMinor;

    return {
      coachId: coach.id,
      coach: {
        id: coach.id,
        name: coach.name,
        email: coach.email,
        baseSalary: fromMinor(baseSalaryMinor),
      },
      year,
      month,
      payrollStatus: payrollRun?.status || null,
      collectedRevenue: fromMinor(ptCollectedMinor),
      tier: {
        minRevenue: fromMinor(currentTier.minRevenue),
        percent: currentTier.percent,
      },
      currentTier: {
        minRevenue: fromMinor(currentTier.minRevenue),
        percent: currentTier.percent,
      },
      nextTier: nextTier
        ? {
            minRevenue: fromMinor(nextTier.minRevenue),
            percent: nextTier.percent,
            neededRevenue: fromMinor(nextTier.minRevenue - ptCollectedMinor),
          }
        : null,
      ptCommissionableBase: fromMinor(ptResult.commissionableBase),
      ptCommissionAmount: fromMinor(ptResult.commission),
      classCommissionPercent,
      classCollectedRevenue: fromMinor(classCollectedMinor),
      classCommissionableBase: fromMinor(classResult.commissionableBase),
      classCommissionAmount: fromMinor(classResult.commission),
      classSubscribersCount,
      commissionableBase: fromMinor(totalCommissionableBaseMinor),
      commissionAmount: fromMinor(totalCommissionMinor),
      bonusesTotal: fromMinor(bonusesMinor),
      deductionsTotal: fromMinor(deductionsMinor),
      adjustmentsTotal: fromMinor(adjustmentsMinor),
      netExpectedIncome: fromMinor(netExpectedIncomeMinor),
      payrollAdjustments,
      entries: entries.map((e) => {
        const isClass = e.subscription?.kind === "CLASS";
        const appliedPercent =
          e.status === CommissionEntryStatus.PAID && e.tierPercent !== null
            ? Number(e.tierPercent)
            : isClass
            ? classCommissionPercent
            : currentTier.percent;
        const estimatedCommissionMinor =
          e.status === CommissionEntryStatus.PAID && e.amount !== null
            ? toMinor(Number(e.amount))
            : percentOf(bpsOf(toMinor(Number(e.allocatedBase)), e.shareBps), appliedPercent);

        const invMember = e.invoiceItem?.invoice?.member;
        const invVisitor = e.invoiceItem?.invoice?.visitor;
        const resolvedMember =
          e.subscription?.member ||
          invMember ||
          (invVisitor
            ? { id: invVisitor.id, name: `${invVisitor.name} (زائر)`, code: invVisitor.phone }
            : null);
        const resolvedPlan =
          e.subscription?.plan ||
          (e.invoiceItem
            ? { id: e.invoiceItem.serviceId || e.invoiceItem.id, name: e.invoiceItem.description }
            : null);
        const classNames = (e.subscription?.classSlots || [])
          .map((cs) => cs.classSchedule?.name)
          .filter(Boolean);

        return {
          id: e.id,
          entryKind: isClass ? ("CLASS" as const) : ("PT" as const),
          className: classNames.length > 0 ? classNames.join("، ") : null,
          appliedPercent,
          estimatedCommission: fromMinor(estimatedCommissionMinor),
          subscriptionId: e.subscriptionId,
          invoiceItemId: e.invoiceItemId,
          milestoneIndex: e.milestoneIndex,
          periodStart: e.periodStart,
          dueDate: e.dueDate,
          baseAmount: Number(e.baseAmount),
          allocatedBase: Number(e.allocatedBase),
          shareBps: e.shareBps,
          status: e.status,
          member: resolvedMember,
          plan: resolvedPlan,
        };
      }),
    };
  }
}
