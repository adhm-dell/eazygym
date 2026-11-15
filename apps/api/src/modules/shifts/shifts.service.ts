import {
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
  ForbiddenException,
  BadRequestException,
} from "@nestjs/common";
import { PrismaService } from "../../prisma/prisma.service";
import { AuditService } from "../audit/audit.service";
import {
  expectedCash,
  shiftVariance,
  canCloseShift,
  type ShiftCashTotals,
} from "@gym/domain";
import { decimalToPiasters, piastersToDecimal } from "@gym/db";
import type {
  OpenShiftDto,
  CloseShiftDto,
  CloseAllShiftsDto,
  AdminSettleShiftsDto,
} from "@gym/contracts";

function parseShiftSettlement(note: string | null) {
  if (!note) {
    return {
      isSettled: false,
      settledAt: null,
      settledById: null,
      settledByName: null,
      settlementId: null,
      settledNote: null,
    };
  }

  // Match [ADMIN_SETTLED|adminId|isoDate|adminName|settlementId] or legacy [ADMIN_SETTLED:adminId:isoDate...]
  let match = note.match(/\[ADMIN_SETTLED\|([^|]+)\|([^|]+)(?:\|([^|\]]+))?(?:\|([^|\]]+))?\]/);
  if (!match) {
    match = note.match(/\[ADMIN_SETTLED:([^:]+):(\d{4}-\d{2}-\d{2}T[^:]+:[^:]+:[^:]+Z?)(?::([^\]]+))?\]/);
  }

  if (!match) {
    return {
      isSettled: false,
      settledAt: null,
      settledById: null,
      settledByName: null,
      settlementId: null,
      settledNote: null,
    };
  }

  const cleanNote = note.replace(/\[ADMIN_SETTLED[|:][^\]]+\]\s*/g, "").trim();

  return {
    isSettled: true,
    settledById: match[1],
    settledAt: match[2],
    settledByName: match[3] || null,
    settlementId: match[4] || null,
    settledNote: cleanNote || null,
  };
}

@Injectable()
export class ShiftsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService
  ) {}

  async openShift(gymId: string, staffId: string, dto: OpenShiftDto) {
    const existing = await this.prisma.shift.findFirst({
      where: { gymId, staffId, status: "OPEN" },
    });

    if (existing) {
      throw new UnprocessableEntityException({
        statusCode: 422,
        code: "SHIFT_ALREADY_OPEN",
        message: "Staff member already has an open shift",
      });
    }

    const shift = await this.prisma.shift.create({
      data: {
        gymId,
        staffId,
        status: "OPEN",
        openingCash: piastersToDecimal(dto.openingCash),
      },
      include: {
        staff: { select: { id: true, name: true, role: true } },
      },
    });

    await this.auditService.log({
      gymId,
      actorId: staffId,
      action: "SHIFT_OPEN",
      entityType: "Shift",
      entityId: shift.id,
      after: {
        openingCash: dto.openingCash,
      },
    });

    return {
      ...shift,
      openingCash: dto.openingCash,
      expectedCash: dto.openingCash,
      countedCash: null,
      variance: null,
    };
  }

  async getCurrentShift(gymId: string, staffId: string) {
    const shift = await this.prisma.shift.findFirst({
      where: { gymId, staffId, status: "OPEN" },
      include: {
        staff: { select: { id: true, name: true, role: true } },
      },
    });

    if (!shift) return null;

    const summary = await this.calculateShiftSummary(shift);
    return {
      id: shift.id,
      gymId: shift.gymId,
      staffId: shift.staffId,
      status: shift.status,
      openedAt: shift.openedAt,
      closedAt: shift.closedAt,
      staff: shift.staff,
      ...summary,
    };
  }

  async calculateShiftSummary(shift: any) {
    // 1. Payments attached to shift
    const payments = await this.prisma.payment.findMany({
      where: { shiftId: shift.id },
    });

    let cashPayments = 0;
    let cardPayments = 0;
    let instapayPayments = 0;
    let walletPayments = 0;

    for (const p of payments) {
      const amt = decimalToPiasters(p.amount);
      switch (p.method) {
        case "CASH":
          cashPayments += amt;
          break;
        case "CARD":
          cardPayments += amt;
          break;
        case "INSTAPAY":
          instapayPayments += amt;
          break;
        case "WALLET":
          walletPayments += amt;
          break;
      }
    }

    // 2. Cash vouchers
    const vouchers = await this.prisma.cashVoucher.findMany({
      where: { shiftId: shift.id },
    });

    let cashReceiptVouchers = 0;
    let cashDisbursementVouchers = 0;

    for (const v of vouchers) {
      if (v.method && v.method !== "CASH") continue;
      const amt = decimalToPiasters(v.amount);
      if (v.type === "RECEIPT") {
        cashReceiptVouchers += amt;
      } else if (v.type === "DISBURSEMENT") {
        cashDisbursementVouchers += amt;
      }
    }

    // 3. Operational Expenses from drawer (not voided)
    const expenses = await this.prisma.expense.findMany({
      where: {
        shiftId: shift.id,
        paidFromDrawer: true,
        voidedAt: null,
      },
    });

    const expensesFromDrawer = expenses.reduce(
      (sum, e) => sum + decimalToPiasters(e.amount),
      0
    );

    // 4. Invoices and sales breakdown by kind
    const invoices = await this.prisma.invoice.findMany({
      where: {
        shiftId: shift.id,
        voidedAt: null,
      },
      include: {
        items: true,
      },
    });

    const invoicesCount = invoices.length;
    let invoicesTotal = 0;
    let discountsTotal = 0;
    const salesByKind = {
      subscriptions: 0,
      services: 0,
      products: 0,
    };

    for (const inv of invoices) {
      invoicesTotal += decimalToPiasters(inv.total);
      discountsTotal += decimalToPiasters(inv.discount);
      for (const item of inv.items) {
        const itemAmt = decimalToPiasters(item.total);
        if (item.kind === "SUBSCRIPTION") {
          salesByKind.subscriptions += itemAmt;
        } else if (item.kind === "SERVICE") {
          salesByKind.services += itemAmt;
        } else if (item.kind === "PRODUCT") {
          salesByKind.products += itemAmt;
        }
      }
    }

    let walletCreditsCreated = 0;
    for (const v of vouchers) {
      if ((v as any).creditToWallet) {
        walletCreditsCreated += decimalToPiasters(v.amount);
      }
    }

    const openingCash = decimalToPiasters(shift.openingCash);

    const totals: ShiftCashTotals = {
      openingCash,
      cashPayments,
      cashReceiptVouchers,
      expensesFromDrawer,
      cashDisbursementVouchers,
    };

    const expected = expectedCash(totals);

    return {
      totals,
      openingCash,
      expectedCash: expected,
      cashPayments,
      cardPayments,
      instapayPayments,
      walletPayments,
      walletCreditsCreated,
      cashReceiptVouchers,
      cashDisbursementVouchers,
      expensesFromDrawer,
      invoicesCount,
      invoicesTotal,
      discountsTotal,
      salesByKind,
    };
  }

  async closeShift(
    gymId: string,
    actorId: string,
    actorRole: string,
    id: string,
    dto: CloseShiftDto
  ) {
    const shift = await this.prisma.shift.findFirst({
      where: { id, gymId },
    });

    if (!shift) {
      throw new NotFoundException({
        statusCode: 404,
        code: "SHIFT_NOT_FOUND",
        message: `Shift ${id} not found`,
      });
    }

    const isAdmin = actorRole === "GYM_ADMIN" || actorRole === "SUPER_ADMIN";
    const check = canCloseShift({
      shiftStatus: shift.status as any,
      shiftOwnerId: shift.staffId,
      actorId,
      actorIsAdmin: isAdmin,
    });

    if (check === "ALREADY_CLOSED") {
      throw new UnprocessableEntityException({
        statusCode: 422,
        code: "ALREADY_CLOSED",
        message: "Shift is already closed",
      });
    }

    if (check === "NOT_OWNER") {
      throw new ForbiddenException({
        statusCode: 403,
        code: "NOT_OWNER",
        message: "Only the shift owner or an admin can close this shift",
      });
    }

    const summary = await this.calculateShiftSummary(shift);
    const expected = summary.expectedCash;
    const counted = dto.countedCash;
    const variance = shiftVariance(expected, counted);

    const updated = await this.prisma.shift.update({
      where: { id },
      data: {
        status: "CLOSED",
        closedAt: new Date(),
        closedById: actorId,
        expectedCash: piastersToDecimal(expected),
        countedCash: piastersToDecimal(counted),
        variance: piastersToDecimal(variance),
        note: dto.note || null,
      },
    });

    await this.auditService.log({
      gymId,
      actorId,
      action: "SHIFT_CLOSE",
      entityType: "Shift",
      entityId: id,
      after: {
        expectedCash: expected,
        countedCash: counted,
        variance,
        closedById: actorId,
        note: dto.note,
      },
    });

    return {
      ...updated,
      openingCash: decimalToPiasters(updated.openingCash),
      expectedCash: expected,
      countedCash: counted,
      variance,
    };
  }

  async closeAllShifts(gymId: string, actorId: string, dto: CloseAllShiftsDto) {
    const openShifts = await this.prisma.shift.findMany({
      where: { gymId, status: "OPEN" },
    });

    const closed = [];
    for (const s of openShifts) {
      const summary = await this.calculateShiftSummary(s);
      const updated = await this.prisma.shift.update({
        where: { id: s.id },
        data: {
          status: "CLOSED",
          closedAt: new Date(),
          closedById: actorId,
          expectedCash: piastersToDecimal(summary.expectedCash),
          countedCash: null,
          variance: null,
          note: `إغلاق إداري شامل: ${dto.note}`,
        },
      });

      await this.auditService.log({
        gymId,
        actorId,
        action: "SHIFT_CLOSE_ADMIN_ALL",
        entityType: "Shift",
        entityId: s.id,
        after: {
          note: dto.note,
        },
      });

      closed.push({
        ...updated,
        openingCash: decimalToPiasters(updated.openingCash),
        expectedCash: summary.expectedCash,
        countedCash: null,
        variance: null,
      });
    }

    return closed;
  }

  async listShifts(
    gymId: string,
    query: {
      staffId?: string;
      status?: string;
      hasVariance?: string;
      settled?: string;
    }
  ) {
    const shifts = await this.prisma.shift.findMany({
      where: {
        gymId,
        ...(query.staffId ? { staffId: query.staffId } : {}),
        ...(query.status ? { status: query.status as any } : {}),
        ...(query.hasVariance === "true" ? { NOT: { variance: 0 } } : {}),
      },
      include: {
        staff: { select: { id: true, name: true, role: true } },
        closedBy: { select: { id: true, name: true, role: true } },
      },
      orderBy: { openedAt: "desc" },
    });

    let mapped = shifts.map((s) => {
      const settlement = parseShiftSettlement(s.note);
      return {
        ...s,
        openingCash: decimalToPiasters(s.openingCash),
        expectedCash: s.expectedCash !== null ? decimalToPiasters(s.expectedCash) : null,
        countedCash: s.countedCash !== null ? decimalToPiasters(s.countedCash) : null,
        variance: s.variance !== null ? decimalToPiasters(s.variance) : null,
        ...settlement,
      };
    });

    if (query.settled === "false") {
      mapped = mapped.filter((s) => !s.isSettled);
    } else if (query.settled === "true") {
      mapped = mapped.filter((s) => s.isSettled);
    }

    return mapped;
  }

  async adminPreviewSettlement(gymId: string, shiftIds: string[]) {
    if (!shiftIds || shiftIds.length === 0) {
      return {
        shifts: [],
        totals: {
          shiftsCount: 0,
          totalOpeningCash: 0,
          totalCashPayments: 0,
          totalCashReceiptVouchers: 0,
          totalExpensesFromDrawer: 0,
          totalCashDisbursementVouchers: 0,
          totalExpectedCash: 0,
          totalCountedCash: 0,
          totalVariance: 0,
          totalInstapay: 0,
          totalCard: 0,
          totalWallet: 0,
          totalElectronic: 0,
          invoicesCount: 0,
        },
        expenses: [],
        vouchers: [],
      };
    }

    const shifts = await this.prisma.shift.findMany({
      where: { id: { in: shiftIds }, gymId },
      include: {
        staff: { select: { id: true, name: true, role: true } },
        closedBy: { select: { id: true, name: true, role: true } },
      },
      orderBy: { openedAt: "asc" },
    });

    const shiftDetails = [];
    let totalOpeningCash = 0;
    let totalCashPayments = 0;
    let totalCashReceiptVouchers = 0;
    let totalExpensesFromDrawer = 0;
    let totalCashDisbursementVouchers = 0;
    let totalExpectedCash = 0;
    let totalCountedCash = 0;
    let totalInstapay = 0;
    let totalCard = 0;
    let totalWallet = 0;
    let invoicesCount = 0;

    for (const shift of shifts) {
      const summary = await this.calculateShiftSummary(shift);
      const expected = summary.expectedCash;
      const counted = shift.countedCash !== null ? decimalToPiasters(shift.countedCash) : expected;
      const variance = shiftVariance(expected, counted);

      totalOpeningCash += summary.openingCash;
      totalCashPayments += summary.cashPayments;
      totalCashReceiptVouchers += summary.cashReceiptVouchers;
      totalExpensesFromDrawer += summary.expensesFromDrawer;
      totalCashDisbursementVouchers += summary.cashDisbursementVouchers;
      totalExpectedCash += expected;
      totalCountedCash += counted;
      totalInstapay += summary.instapayPayments;
      totalCard += summary.cardPayments;
      totalWallet += summary.walletPayments;
      invoicesCount += summary.invoicesCount;

      const settlement = parseShiftSettlement(shift.note);

      shiftDetails.push({
        id: shift.id,
        staff: shift.staff,
        status: shift.status,
        openedAt: shift.openedAt,
        closedAt: shift.closedAt,
        openingCash: summary.openingCash,
        cashPayments: summary.cashPayments,
        cashReceiptVouchers: summary.cashReceiptVouchers,
        expensesFromDrawer: summary.expensesFromDrawer,
        cashDisbursementVouchers: summary.cashDisbursementVouchers,
        expectedCash: expected,
        countedCash: counted,
        variance,
        instapayPayments: summary.instapayPayments,
        cardPayments: summary.cardPayments,
        walletPayments: summary.walletPayments,
        invoicesCount: summary.invoicesCount,
        note: shift.note,
        ...settlement,
      });
    }

    const expenses = await this.prisma.expense.findMany({
      where: {
        shiftId: { in: shiftIds },
        gymId,
        voidedAt: null,
      },
      include: {
        createdBy: { select: { id: true, name: true, role: true } },
        shift: {
          select: {
            id: true,
            staff: { select: { id: true, name: true } },
          },
        },
      },
      orderBy: { createdAt: "desc" },
    });

    const vouchers = await this.prisma.cashVoucher.findMany({
      where: {
        shiftId: { in: shiftIds },
        gymId,
      },
      include: {
        createdBy: { select: { id: true, name: true, role: true } },
        member: { select: { id: true, name: true, phone: true } },
        shift: {
          select: {
            id: true,
            staff: { select: { id: true, name: true } },
          },
        },
      },
      orderBy: { createdAt: "desc" },
    });

    return {
      shifts: shiftDetails,
      totals: {
        shiftsCount: shiftDetails.length,
        totalOpeningCash,
        totalCashPayments,
        totalCashReceiptVouchers,
        totalExpensesFromDrawer,
        totalCashDisbursementVouchers,
        totalExpectedCash,
        totalCountedCash,
        totalVariance: totalCountedCash - totalExpectedCash,
        totalInstapay,
        totalCard,
        totalWallet,
        totalElectronic: totalInstapay + totalCard + totalWallet,
        invoicesCount,
      },
      expenses: expenses.map((e) => ({
        id: e.id,
        shiftId: e.shiftId,
        staffName: e.createdBy?.name || e.shift?.staff?.name || "غير محدد",
        category: e.category,
        amount: decimalToPiasters(e.amount),
        description: e.description,
        paidFromDrawer: e.paidFromDrawer,
        createdAt: e.createdAt,
        createdBy: e.createdBy,
        shift: e.shift,
      })),
      vouchers: vouchers.map((v) => ({
        id: v.id,
        shiftId: v.shiftId,
        type: v.type,
        method: v.method,
        amount: decimalToPiasters(v.amount),
        reason: v.reason,
        createdAt: v.createdAt,
        createdBy: v.createdBy,
        member: v.member,
        staffName: v.createdBy?.name || v.shift?.staff?.name || "غير محدد",
      })),
    };
  }

  async adminSettleShifts(gymId: string, actorId: string, dto: AdminSettleShiftsDto) {
    if (!dto.shiftIds || dto.shiftIds.length === 0) {
      throw new BadRequestException("يرجى اختيار وردية واحدة على الأقل للاستلام والتسوية");
    }

    const actor = await this.prisma.staff.findUnique({
      where: { id: actorId },
      select: { id: true, name: true, role: true },
    });
    const actorName = actor?.name || "الإدارة";
    const now = new Date();
    const nowIso = now.toISOString();

    const shifts = await this.prisma.shift.findMany({
      where: { id: { in: dto.shiftIds }, gymId },
      include: {
        staff: { select: { id: true, name: true } },
      },
    });

    if (shifts.length === 0) {
      throw new BadRequestException("لم يتم العثور على أي من الورديات المحددة");
    }

    const preview = await this.adminPreviewSettlement(gymId, dto.shiftIds);
    const dateStr = now.toISOString().slice(0, 10).replace(/-/g, "");
    const randomSuffix = Math.floor(1000 + Math.random() * 9000);
    const settlementId = `SETTLE-${dateStr}-${randomSuffix}`;

    const settledShifts = [];
    let totalExpected = 0;
    let totalCounted = 0;

    for (const shift of shifts) {
      const summary = await this.calculateShiftSummary(shift);
      const expected = summary.expectedCash;
      totalExpected += expected;

      // If shift has a counted cash, respect it; otherwise expected
      const counted = shift.countedCash !== null ? decimalToPiasters(shift.countedCash) : expected;
      totalCounted += counted;
      const variance = shiftVariance(expected, counted);

      const settlementTag = `[ADMIN_SETTLED|${actorId}|${nowIso}|${actorName}|${settlementId}]`;
      const baseNote = shift.note ? shift.note.replace(/\[ADMIN_SETTLED[|:][^\]]+\]\s*/g, "").trim() : "";
      const updatedNote = `${settlementTag} ${dto.note ? dto.note + " | " : ""}${baseNote ? "ملاحظة سابقة: " + baseNote : "تم الاستلام وتصفير الدرج بواسطة الإدارة"}`;

      const updated = await this.prisma.shift.update({
        where: { id: shift.id },
        data: {
          status: "CLOSED",
          closedAt: shift.closedAt || now,
          closedById: shift.closedById || actorId,
          expectedCash: piastersToDecimal(expected),
          countedCash: piastersToDecimal(counted),
          variance: piastersToDecimal(variance),
          note: updatedNote,
        },
      });

      await this.auditService.log({
        gymId,
        actorId,
        action: "SHIFT_ADMIN_SETTLEMENT",
        entityType: "Shift",
        entityId: shift.id,
        after: {
          settlementId,
          settledAt: nowIso,
          settledById: actorId,
          settledByName: actorName,
          note: dto.note,
          expectedCash: expected,
          countedCash: counted,
          variance,
        },
      });

      settledShifts.push({
        id: updated.id,
        staffName: shift.staff?.name,
        expectedCash: expected,
        countedCash: counted,
        variance,
        settledAt: nowIso,
        settledById: actorId,
        settledByName: actorName,
      });
    }

    const masterSettlement = {
      settlementId,
      settledAt: nowIso,
      settledById: actorId,
      settledByName: actorName,
      shiftsCount: settledShifts.length,
      shiftIds: dto.shiftIds,
      staffNames: Array.from(new Set(shifts.map((s) => s.staff?.name).filter(Boolean))),
      shifts: settledShifts,
      totals: {
        ...preview.totals,
        totalExpectedCash: totalExpected,
        totalCountedCash: totalCounted,
        totalVariance: totalCounted - totalExpected,
        collectedCash: dto.collectedCash ?? totalCounted,
      },
      expenses: preview.expenses,
      vouchers: preview.vouchers,
      totalExpected,
      totalCounted,
      totalVariance: totalCounted - totalExpected,
      collectedCash: dto.collectedCash ?? totalCounted,
      note: dto.note || "تم استلام الكاش وتصفير الدرج",
    };

    await this.prisma.auditLog.create({
      data: {
        gymId,
        actorId,
        action: "ADMIN_SETTLEMENT_BATCH",
        entityType: "SettlementBatch",
        entityId: settlementId,
        after: masterSettlement,
      },
    });

    return {
      success: true,
      message: `تم استلام عهدة ${settledShifts.length} وردية وتصفير الدرج بنجاح`,
      settlement: masterSettlement,
    };
  }

  async listAdminSettlements(gymId: string) {
    // 1. Fetch batches from auditLog
    const logs = await this.prisma.auditLog.findMany({
      where: {
        gymId,
        action: "ADMIN_SETTLEMENT_BATCH",
      },
      orderBy: { createdAt: "desc" },
    });

    const results: any[] = [];
    const seenIds = new Set<string>();

    for (const log of logs) {
      if (log.after && typeof log.after === "object") {
        const data = log.after as any;
        results.push({
          ...data,
          id: log.id,
          batchId: log.entityId,
          createdAt: log.createdAt,
        });
        seenIds.add(log.entityId);
        if (data.settlementId) seenIds.add(data.settlementId);
      }
    }

    // 2. Also check for historical settled shifts that were settled before this feature
    const legacySettledShifts = await this.prisma.shift.findMany({
      where: {
        gymId,
        status: "CLOSED",
        note: { contains: "ADMIN_SETTLED" },
      },
      include: {
        staff: { select: { id: true, name: true, role: true } },
      },
      orderBy: { closedAt: "desc" },
    });

    const legacyGroups = new Map<string, typeof legacySettledShifts>();
    for (const s of legacySettledShifts) {
      const parsed = parseShiftSettlement(s.note);
      if (parsed.isSettled) {
        const batchKey =
          parsed.settlementId ||
          `legacy_${parsed.settledAt || s.closedAt?.toISOString() || s.id}`;
        if (!seenIds.has(batchKey) && !seenIds.has(parsed.settlementId || "")) {
          const list = legacyGroups.get(batchKey) || [];
          list.push(s);
          legacyGroups.set(batchKey, list);
        }
      }
    }

    for (const [key, shifts] of legacyGroups.entries()) {
      if (!shifts || shifts.length === 0 || !shifts[0]) continue;
      const first = shifts[0];
      const parsed = parseShiftSettlement(first.note);
      const totalExpected = shifts.reduce(
        (acc, s) => acc + (s.expectedCash ? decimalToPiasters(s.expectedCash) : 0),
        0
      );
      const totalCounted = shifts.reduce(
        (acc, s) => acc + (s.countedCash ? decimalToPiasters(s.countedCash) : 0),
        0
      );

      results.push({
        settlementId: key.startsWith("SETTLE-") ? key : `SETTLE-PREV-${first.id.slice(0, 8)}`,
        batchId: key,
        settledAt: parsed.settledAt || first.closedAt?.toISOString() || first.openedAt.toISOString(),
        settledById: parsed.settledById || first.closedById || "ADMIN",
        settledByName: parsed.settledByName || "الإدارة",
        note: parsed.settledNote || first.note || "تسوية وتصفير سابق",
        shiftsCount: shifts.length,
        shiftIds: shifts.map((s) => s.id),
        staffNames: Array.from(new Set(shifts.map((s) => s.staff?.name).filter(Boolean))),
        totals: {
          totalOpeningCash: shifts.reduce((acc, s) => acc + decimalToPiasters(s.openingCash), 0),
          totalExpectedCash: totalExpected,
          totalCountedCash: totalCounted,
          totalVariance: totalCounted - totalExpected,
          collectedCash: totalCounted,
        },
        shifts: shifts.map((s) => ({
          id: s.id,
          staffName: s.staff?.name,
          expectedCash: s.expectedCash ? decimalToPiasters(s.expectedCash) : 0,
          countedCash: s.countedCash ? decimalToPiasters(s.countedCash) : 0,
          variance: s.variance ? decimalToPiasters(s.variance) : 0,
        })),
        expenses: [],
        vouchers: [],
        createdAt: first.closedAt || first.openedAt,
      });
    }

    // Sort all by settledAt / createdAt desc
    results.sort(
      (a, b) =>
        new Date(b.settledAt || b.createdAt).getTime() -
        new Date(a.settledAt || a.createdAt).getTime()
    );

    return results;
  }

  async getAdminSettlement(gymId: string, settlementId: string) {
    // 1. Look in AuditLog
    const log = await this.prisma.auditLog.findFirst({
      where: {
        gymId,
        action: "ADMIN_SETTLEMENT_BATCH",
        OR: [{ entityId: settlementId }, { id: settlementId }],
      },
    });

    if (log && log.after && typeof log.after === "object") {
      const data = log.after as any;
      return {
        ...data,
        id: log.id,
        createdAt: log.createdAt,
      };
    }

    // 2. If not found in auditLog, look for shifts with this settlement tag in note
    const shifts = await this.prisma.shift.findMany({
      where: {
        gymId,
        note: { contains: settlementId },
      },
      include: {
        staff: { select: { id: true, name: true, role: true } },
      },
    });

    const firstShift = shifts[0];
    if (shifts.length > 0 && firstShift) {
      const preview = await this.adminPreviewSettlement(
        gymId,
        shifts.map((s) => s.id)
      );
      const parsed = parseShiftSettlement(firstShift.note);
      return {
        settlementId,
        settledAt: parsed.settledAt || firstShift.closedAt?.toISOString() || new Date().toISOString(),
        settledById: parsed.settledById || "ADMIN",
        settledByName: parsed.settledByName || "الإدارة",
        note: parsed.settledNote || "تسوية وتصفير ورديات",
        shiftsCount: shifts.length,
        shiftIds: shifts.map((s) => s.id),
        staffNames: Array.from(new Set(shifts.map((s) => s.staff?.name).filter(Boolean))),
        totals: preview.totals,
        shifts: preview.shifts,
        expenses: preview.expenses,
        vouchers: preview.vouchers,
        collectedCash: preview.totals.totalCountedCash,
      };
    }

    throw new NotFoundException({
      statusCode: 404,
      code: "SETTLEMENT_NOT_FOUND",
      message: `Settlement ${settlementId} not found`,
    });
  }

  async getShiftReport(gymId: string, id: string) {
    const shift = await this.prisma.shift.findFirst({
      where: { id, gymId },
      include: {
        staff: { select: { id: true, name: true, role: true } },
      },
    });

    if (!shift) {
      throw new NotFoundException({
        statusCode: 404,
        code: "SHIFT_NOT_FOUND",
        message: `Shift ${id} not found`,
      });
    }

    const summary = await this.calculateShiftSummary(shift);
    const payments = await this.prisma.payment.findMany({
      where: { shiftId: shift.id },
      include: {
        invoice: { select: { id: true, number: true, memberId: true } },
      },
      orderBy: { createdAt: "desc" },
    });

    const expenses = await this.prisma.expense.findMany({
      where: { shiftId: shift.id },
      include: {
        createdBy: { select: { id: true, name: true } },
      },
      orderBy: { createdAt: "desc" },
    });

    const vouchers = await this.prisma.cashVoucher.findMany({
      where: { shiftId: shift.id },
      orderBy: { createdAt: "desc" },
    });

    return {
      ...summary,
      shift: {
        ...shift,
        openingCash: decimalToPiasters(shift.openingCash),
        expectedCash: shift.expectedCash !== null ? decimalToPiasters(shift.expectedCash) : summary.expectedCash,
        countedCash: shift.countedCash !== null ? decimalToPiasters(shift.countedCash) : null,
        variance: shift.variance !== null ? decimalToPiasters(shift.variance) : null,
      },
      countedCash: shift.countedCash !== null ? decimalToPiasters(shift.countedCash) : null,
      variance: shift.variance !== null ? decimalToPiasters(shift.variance) : null,
      summary,
      records: {
        payments: payments.map((p) => ({
          ...p,
          amount: decimalToPiasters(p.amount),
        })),
        expenses: expenses.map((e) => ({
          ...e,
          amount: decimalToPiasters(e.amount),
        })),
        vouchers: vouchers.map((v) => ({
          ...v,
          amount: decimalToPiasters(v.amount),
        })),
      },
    };
  }
}
