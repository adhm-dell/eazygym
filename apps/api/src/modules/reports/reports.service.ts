import { Injectable } from "@nestjs/common";
import { PrismaService } from "../../prisma/prisma.service";
import { decimalToPiasters, piastersToDecimal } from "@gym/db";

@Injectable()
export class ReportsService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Daily revenue grouped by payment method
   */
  async getDailyRevenue(gymId: string, dateStr?: string) {
    const targetDate = dateStr ? new Date(dateStr) : new Date();
    const startOfDay = new Date(Date.UTC(targetDate.getFullYear(), targetDate.getMonth(), targetDate.getDate(), 0, 0, 0));
    const endOfDay = new Date(Date.UTC(targetDate.getFullYear(), targetDate.getMonth(), targetDate.getDate(), 23, 59, 59, 999));

    const payments = await this.prisma.payment.findMany({
      where: {
        gymId,
        createdAt: { gte: startOfDay, lte: endOfDay },
      },
    });

    const byMethod: Record<string, number> = {
      CASH: 0,
      INSTAPAY: 0,
      CARD: 0,
      WALLET: 0,
      BANK_TRANSFER: 0,
    };

    let totalPiasters = 0;
    for (const p of payments) {
      const piasters = decimalToPiasters(p.amount);
      byMethod[p.method] = (byMethod[p.method] || 0) + piasters;
      totalPiasters += piasters;
    }

    return {
      date: startOfDay.toISOString().slice(0, 10),
      total: totalPiasters / 100,
      totalPiasters,
      byMethod: {
        cash: (byMethod.CASH || 0) / 100,
        instapay: (byMethod.INSTAPAY || 0) / 100,
        card: (byMethod.CARD || 0) / 100,
        wallet: (byMethod.WALLET || 0) / 100,
        bankTransfer: (byMethod.BANK_TRANSFER || 0) / 100,
      },
      paymentCount: payments.length,
    };
  }

  /**
   * Subscriptions expiring within next N days
   */
  async getExpiringSubscriptions(gymId: string, days = 7) {
    const now = new Date();
    const horizon = new Date(now.getTime() + days * 24 * 3600 * 1000);

    const subscriptions = await this.prisma.subscription.findMany({
      where: {
        gymId,
        status: "ACTIVE",
        endDate: { gte: now, lte: horizon },
      },
      include: {
        member: { select: { id: true, name: true, phone: true, code: true } },
        plan: { select: { id: true, name: true, kind: true } },
      },
      orderBy: { endDate: "asc" },
    });

    return subscriptions.map((s) => ({
      id: s.id,
      member: s.member,
      plan: s.plan,
      endDate: s.endDate.toISOString(),
      daysRemaining: Math.max(0, Math.ceil((s.endDate.getTime() - now.getTime()) / (24 * 3600 * 1000))),
    }));
  }

  /**
   * Overdue subscription balances
   */
  async getOverdueBalances(gymId: string) {
    const overdueSubs = await this.prisma.subscription.findMany({
      where: {
        gymId,
        status: { not: "CANCELLED" },
      },
      include: {
        member: { select: { id: true, name: true, phone: true, code: true } },
        plan: { select: { id: true, name: true, price: true } },
        invoiceItem: {
          include: {
            allocations: true,
            invoice: {
              include: {
                payments: true,
                items: true,
              },
            },
          },
        },
      },
    });

    const overdueList: any[] = [];

    for (const sub of overdueSubs) {
      if (sub.invoiceItem?.invoice?.status === "VOID") continue;
      const total = sub.invoiceItem
        ? decimalToPiasters(sub.invoiceItem.total)
        : decimalToPiasters(sub.price);
      let collected = (sub.invoiceItem?.allocations || []).reduce(
        (sum, a) => sum + decimalToPiasters(a.amount),
        0
      );
      if (collected === 0 && sub.invoiceItem?.invoice?.payments?.length) {
        const invPayments = sub.invoiceItem.invoice.payments.reduce(
          (sum, p) => sum + decimalToPiasters(p.amount),
          0
        );
        const invItems = sub.invoiceItem.invoice.items || [];
        if (invItems.length <= 1) {
          collected = Math.min(total, invPayments);
        } else {
          const invTotal = sub.invoiceItem.invoice.total
            ? decimalToPiasters(sub.invoiceItem.invoice.total)
            : 1;
          collected = Math.min(total, Math.round((total / invTotal) * invPayments));
        }
      }
      const remaining = Math.max(0, total - collected);

      if (remaining > 0) {
        overdueList.push({
          id: sub.id,
          member: sub.member,
          plan: sub.plan,
          total: total / 100,
          collected: collected / 100,
          remainingDue: remaining / 100,
          startDate: sub.startDate.toISOString(),
          status: sub.status,
        });
      }
    }

    return overdueList;
  }

  /**
   * Promotion redemptions summary
   */
  async getPromotionUsage(gymId: string) {
    const redemptions = await this.prisma.promotionRedemption.findMany({
      where: { gymId },
      include: {
        promotion: { select: { id: true, name: true, code: true, type: true, value: true } },
        member: { select: { id: true, name: true, code: true } },
      },
      orderBy: { createdAt: "desc" },
    });

    return redemptions.map((r) => ({
      id: r.id,
      promotion: r.promotion,
      member: r.member,
      discountAmount: Number(r.amount),
      createdAt: r.createdAt.toISOString(),
    }));
  }

  /**
   * Coach performance matrix
   */
  async getCoachPerformance(gymId: string, monthStr?: string) {
    const now = new Date();
    let year = now.getFullYear();
    let month = now.getMonth() + 1;

    if (monthStr && monthStr.includes("-")) {
      const parts = monthStr.split("-").map((p) => parseInt(p, 10));
      year = parts[0] || year;
      month = parts[1] || month;
    }

    const monthStart = new Date(Date.UTC(year, month - 1, 1, 0, 0, 0));
    const monthEnd = new Date(Date.UTC(year, month, 0, 23, 59, 59, 999));

    const coaches = await this.prisma.staff.findMany({
      where: { gymId, role: "COACH", isActive: true },
      select: { id: true, name: true, email: true, baseSalary: true },
    });

    const performance = [];

    for (const c of coaches) {
      // Active trainees
      const traineesCount = await this.prisma.coachTrainee.count({
        where: { gymId, coachId: c.id, isActive: true },
      });

      // Sessions in this month
      const sessions = await this.prisma.coachSession.findMany({
        where: {
          gymId,
          coachId: c.id,
          startTime: { gte: monthStart, lte: monthEnd },
        },
      });

      const completedSessions = sessions.filter((s) => s.status === "COMPLETED").length;

      // Collected revenue in this month
      const allocations = await this.prisma.paymentAllocation.findMany({
        where: {
          gymId,
          coachId: c.id,
          createdAt: { gte: monthStart, lte: monthEnd },
        },
      });

      const collectedPiasters = allocations.reduce(
        (sum, a) => sum + decimalToPiasters(a.amount),
        0
      );

      performance.push({
        coachId: c.id,
        name: c.name,
        email: c.email,
        baseSalary: Number(c.baseSalary || 0),
        activeTrainees: traineesCount,
        totalSessions: sessions.length,
        completedSessions,
        collectedRevenue: collectedPiasters / 100,
      });
    }

    return performance;
  }

  /**
   * Comprehensive financial statement with state cards, itemized subscriptions, and expenses
   */
  async getComprehensiveStatement(
    gymId: string,
    query: { period?: string; from?: string; to?: string; date?: string }
  ) {
    const now = new Date();
    let startDate: Date;
    let endDate: Date;

    const period = query.period || (query.from && query.to ? "custom" : "daily");

    if (period === "custom" && query.from && query.to) {
      const [fy, fm, fd] = query.from.split("-").map(Number);
      const [ty, tm, td] = query.to.split("-").map(Number);
      startDate = new Date(fy || now.getFullYear(), (fm ? fm - 1 : now.getMonth()), fd || 1, 0, 0, 0, 0);
      endDate = new Date(ty || now.getFullYear(), (tm ? tm - 1 : now.getMonth()), td || 1, 23, 59, 59, 999);
    } else if (period === "weekly") {
      endDate = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999);
      startDate = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 6, 0, 0, 0, 0);
    } else if (period === "monthly") {
      endDate = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999);
      startDate = new Date(now.getFullYear(), now.getMonth(), 1, 0, 0, 0, 0);
    } else {
      // daily
      const target = query.date ? new Date(query.date) : now;
      startDate = new Date(target.getFullYear(), target.getMonth(), target.getDate(), 0, 0, 0, 0);
      endDate = new Date(target.getFullYear(), target.getMonth(), target.getDate(), 23, 59, 59, 999);
    }

    if (isNaN(startDate.getTime())) {
      startDate = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0, 0);
    }
    if (isNaN(endDate.getTime())) {
      endDate = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999);
    }

    // 1. Payments
    const payments = await this.prisma.payment.findMany({
      where: {
        gymId,
        createdAt: { gte: startDate, lte: endDate },
      },
      include: {
        receivedBy: { select: { id: true, name: true } },
      },
    });

    let cashPayments = 0;
    let cardPayments = 0;
    let instapayPayments = 0;
    let walletPayments = 0;
    let bankTransferPayments = 0;

    for (const p of payments) {
      const piasters = decimalToPiasters(p.amount);
      if (p.method === "CASH") cashPayments += piasters;
      else if (p.method === "CARD") cardPayments += piasters;
      else if (p.method === "INSTAPAY") instapayPayments += piasters;
      else if (p.method === "WALLET") walletPayments += piasters;
      else if (p.method === "BANK_TRANSFER") bankTransferPayments += piasters;
    }

    // 2. Vouchers
    const vouchers = await this.prisma.cashVoucher.findMany({
      where: {
        gymId,
        createdAt: { gte: startDate, lte: endDate },
      },
    });

    let cashReceiptVouchers = 0;
    let cashDisbursementVouchers = 0;

    for (const v of vouchers) {
      const piasters = decimalToPiasters(v.amount);
      if (v.type === "RECEIPT") {
        cashReceiptVouchers += piasters;
      } else if (v.type === "DISBURSEMENT") {
        cashDisbursementVouchers += piasters;
      }
    }

    const totalInflow =
      cashPayments +
      cashReceiptVouchers +
      cardPayments +
      instapayPayments +
      walletPayments +
      bankTransferPayments;

    // 3. Expenses
    const expenses = await this.prisma.expense.findMany({
      where: {
        gymId,
        createdAt: { gte: startDate, lte: endDate },
        voidedAt: null,
      },
      include: {
        createdBy: { select: { id: true, name: true, role: true } },
        shift: {
          include: {
            staff: { select: { id: true, name: true } },
          },
        },
      },
      orderBy: { createdAt: "desc" },
    });

    let totalDrawerExpenses = 0;
    let totalNonDrawerExpenses = 0;

    for (const exp of expenses) {
      const piasters = decimalToPiasters(exp.amount);
      if (exp.paidFromDrawer) {
        totalDrawerExpenses += piasters;
      } else {
        totalNonDrawerExpenses += piasters;
      }
    }

    const totalExpenses = totalDrawerExpenses + totalNonDrawerExpenses + cashDisbursementVouchers;
    const netIncome = totalInflow - totalExpenses;

    // 4. Subscriptions & Staff Map
    const staffMembers = await this.prisma.staff.findMany({
      where: { gymId },
      select: { id: true, name: true, role: true },
    });
    const staffMap = new Map<string, string>(staffMembers.map((st) => [st.id, st.name]));

    const subscriptions = await this.prisma.subscription.findMany({
      where: {
        gymId,
        createdAt: { gte: startDate, lte: endDate },
      },
      include: {
        member: { select: { id: true, name: true, phone: true, code: true } },
        plan: { select: { id: true, name: true, kind: true, durationDays: true, price: true } },
        assignments: {
          include: {
            coach: { select: { id: true, name: true } },
          },
        },
        invoiceItem: {
          include: {
            allocations: true,
            invoice: {
              include: {
                payments: true,
                items: true,
              },
            },
          },
        },
      },
      orderBy: { createdAt: "desc" },
    });

    const mappedSubscriptions = subscriptions.map((s) => {
      const subPrice = decimalToPiasters(s.price);
      let collected = (s.invoiceItem?.allocations || []).reduce(
        (sum: number, a: any) => sum + decimalToPiasters(a.amount),
        0
      );

      if (collected === 0 && s.invoiceItem?.invoice?.payments?.length) {
        const invPayments = s.invoiceItem.invoice.payments.reduce(
          (sum: number, p: any) => sum + decimalToPiasters(p.amount),
          0
        );
        const invItems = s.invoiceItem.invoice.items || [];
        if (invItems.length <= 1) {
          collected = Math.min(subPrice, invPayments);
        } else {
          const invTotal = s.invoiceItem.invoice.total ? decimalToPiasters(s.invoiceItem.invoice.total) : 1;
          collected = Math.min(subPrice, Math.round((subPrice / invTotal) * invPayments));
        }
      }

      const remaining = Math.max(0, subPrice - collected);
      const paymentMethods = Array.from(
        new Set((s.invoiceItem?.invoice?.payments || []).map((p: any) => p.method))
      );

      const coachName = s.assignments && s.assignments.length > 0 ? s.assignments[0]?.coach?.name || null : null;

      return {
        id: s.id,
        createdAt: s.createdAt.toISOString(),
        memberId: s.memberId,
        memberName: s.member.name,
        memberPhone: s.member.phone,
        memberCode: s.member.code,
        planId: s.planId,
        planName: s.plan.name,
        planKind: s.plan.kind,
        durationDays: s.durationDays,
        startDate: s.startDate.toISOString(),
        endDate: s.endDate.toISOString(),
        price: subPrice,
        collected,
        remaining,
        paymentMethods,
        coachName,
        status: s.status,
        createdByName: staffMap.get(s.createdById) || "الموظف",
      };
    });

    const mappedExpenses = expenses.map((exp) => ({
      id: exp.id,
      createdAt: exp.createdAt.toISOString(),
      category: exp.category,
      description: exp.description || "",
      amount: decimalToPiasters(exp.amount),
      paidFromDrawer: exp.paidFromDrawer,
      shiftId: exp.shiftId,
      createdByName: exp.createdBy?.name || exp.shift?.staff?.name || "الموظف",
    }));

    const subscriptionsTotalValue = mappedSubscriptions.reduce((sum, s) => sum + s.price, 0);
    const subscriptionsTotalCollected = mappedSubscriptions.reduce((sum, s) => sum + s.collected, 0);

    // 4b. Revenue breakdown by subscription / revenue category (GYM_ADMIN analytics)
    const allocations = await this.prisma.paymentAllocation.findMany({
      where: {
        gymId,
        createdAt: { gte: startDate, lte: endDate },
      },
      include: {
        invoiceItem: {
          include: {
            subscription: {
              select: {
                id: true,
                kind: true,
                plan: {
                  select: {
                    kind: true,
                    grantsFloorAccess: true,
                    commissionBasePrice: true,
                  },
                },
              },
            },
          },
        },
      },
    });

    type RevenueCategoryKey =
      | "GYM"
      | "PT"
      | "CLASS"
      | "AI_PLAN"
      | "PRODUCT"
      | "SERVICE"
      | "OTHER";

    const categoryMeta: Record<RevenueCategoryKey, string> = {
      GYM: "اشتراكات الجيم (الصالة)",
      PT: "التدريب الخاص (PT وبرايفت)",
      CLASS: "الحصص الجماعية (Classes)",
      AI_PLAN: "خطط الذكاء الاصطناعي (AI Plans)",
      PRODUCT: "البار والمنتجات",
      SERVICE: "خدمات وجلسات فردية (Day Pass)",
      OTHER: "سندات قبض وشحن محفظة",
    };

    const categoryBuckets = new Map<
      RevenueCategoryKey,
      { amount: number; itemIds: Set<string>; allocationsCount: number }
    >();
    const coreKeys: RevenueCategoryKey[] = [
      "GYM",
      "PT",
      "CLASS",
      "AI_PLAN",
      "PRODUCT",
      "SERVICE",
    ];
    for (const k of coreKeys) {
      categoryBuckets.set(k, {
        amount: 0,
        itemIds: new Set<string>(),
        allocationsCount: 0,
      });
    }

    let allocatedTotalPiasters = 0;

    for (const alloc of allocations) {
      const amt = decimalToPiasters(alloc.amount);
      allocatedTotalPiasters += amt;
      const item = alloc.invoiceItem;
      let key: RevenueCategoryKey = "OTHER";

      if (item) {
        if (item.kind === "PRODUCT") {
          key = "PRODUCT";
        } else if (item.kind === "SUBSCRIPTION") {
          const planObj = item.subscription?.plan || null;
          const planKind = planObj?.kind || item.subscription?.kind || "GYM";
          const isBundleWithFloor =
            planKind === "PT" && Boolean(planObj?.grantsFloorAccess);

          if (planKind === "CLASS") {
            key = "CLASS";
          } else if (planKind === "PT") {
            // Respect bundle split: non-commissionable Gym slice has coachId = null
            if (
              isBundleWithFloor &&
              planObj?.commissionBasePrice !== null &&
              planObj?.commissionBasePrice !== undefined &&
              !alloc.coachId
            ) {
              key = "GYM";
            } else {
              key = "PT";
            }
          } else {
            key = "GYM";
          }
        } else if (item.kind === "SERVICE") {
          const desc = (item.description || "").toLowerCase();
          if (
            desc.includes("الذكاء الاصطناعي") ||
            desc.includes("ai plan") ||
            desc.includes("ai plans")
          ) {
            key = "AI_PLAN";
          } else if (item.coachId || alloc.coachId) {
            // Single PT sessions attributed to a coach
            key = "PT";
          } else {
            key = "SERVICE";
          }
        }
      }

      const bucket = categoryBuckets.get(key) || {
        amount: 0,
        itemIds: new Set<string>(),
        allocationsCount: 0,
      };
      bucket.amount += amt;
      if (item?.id) bucket.itemIds.add(item.id);
      bucket.allocationsCount += 1;
      categoryBuckets.set(key, bucket);
    }

    const unallocatedInflow = Math.max(0, totalInflow - allocatedTotalPiasters);
    if (unallocatedInflow > 0) {
      const otherBucket = categoryBuckets.get("OTHER") || {
        amount: 0,
        itemIds: new Set<string>(),
        allocationsCount: 0,
      };
      otherBucket.amount += unallocatedInflow;
      categoryBuckets.set("OTHER", otherBucket);
    }

    const breakdownDenominator = Math.max(1, totalInflow);
    const revenueByCategory = Array.from(categoryBuckets.entries())
      .filter(([key, val]) => coreKeys.includes(key) || val.amount > 0)
      .map(([key, val]) => ({
        key,
        labelAr: categoryMeta[key],
        amount: val.amount,
        percent:
          totalInflow > 0
            ? Math.round((val.amount / breakdownDenominator) * 1000) / 10
            : 0,
        itemsCount: val.itemIds.size || val.allocationsCount,
      }))
      .sort((a, b) => b.amount - a.amount);

    return {
      period,
      startDate: startDate.toISOString(),
      endDate: endDate.toISOString(),
      totals: {
        totalInflow,
        cash: cashPayments + cashReceiptVouchers,
        instapay: instapayPayments,
        card: cardPayments,
        wallet: walletPayments,
        bankTransfer: bankTransferPayments,
        cashReceiptVouchers,
        cashDisbursementVouchers,
        totalExpenses,
        drawerExpenses: totalDrawerExpenses,
        nonDrawerExpenses: totalNonDrawerExpenses,
        netIncome,
        subscriptionsCount: mappedSubscriptions.length,
        subscriptionsTotalValue,
        subscriptionsTotalCollected,
        expensesCount: mappedExpenses.length,
        paymentsCount: payments.length,
      },
      revenueByCategory,
      subscriptions: mappedSubscriptions,
      expenses: mappedExpenses,
    };
  }
}
