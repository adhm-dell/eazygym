import {
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
  ForbiddenException,
} from "@nestjs/common";
import { PrismaService } from "../../prisma/prisma.service";
import { AuditService } from "../audit/audit.service";
import { decimalToPiasters, piastersToDecimal } from "@gym/db";
import type {
  CreateExpenseDto,
  VoidExpenseDto,
} from "@gym/contracts";

@Injectable()
export class ExpensesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService
  ) {}

  async getAvailableDrawerCash(shiftId: string, openingCashDecimal: any): Promise<number> {
    const openingCash = decimalToPiasters(openingCashDecimal);

    const payments = await this.prisma.payment.findMany({
      where: { shiftId, method: "CASH" },
      select: { amount: true },
    });
    const cashPayments = payments.reduce((sum, p) => sum + decimalToPiasters(p.amount), 0);

    const vouchers = await this.prisma.cashVoucher.findMany({
      where: { shiftId },
      select: { amount: true, type: true, method: true },
    });
    let cashVouchersNet = 0;
    for (const v of vouchers) {
      if (v.method && v.method !== "CASH") continue;
      const amt = decimalToPiasters(v.amount);
      if (v.type === "RECEIPT") cashVouchersNet += amt;
      else if (v.type === "DISBURSEMENT") cashVouchersNet -= amt;
    }

    const expenses = await this.prisma.expense.findMany({
      where: { shiftId, paidFromDrawer: true, voidedAt: null },
      select: { amount: true },
    });
    const expensesFromDrawer = expenses.reduce((sum, e) => sum + decimalToPiasters(e.amount), 0);

    return openingCash + cashPayments + cashVouchersNet - expensesFromDrawer;
  }

  async createExpense(gymId: string, actorId: string, actorRole: string, dto: CreateExpenseDto) {
    const shift = await this.prisma.shift.findFirst({
      where: { gymId, staffId: actorId, status: "OPEN" },
    });

    if (!shift) {
      throw new UnprocessableEntityException({
        statusCode: 422,
        code: "NO_OPEN_SHIFT",
        message: "An active open shift is required to record expenses",
      });
    }

    const isAdmin = actorRole === "GYM_ADMIN" || actorRole === "SUPER_ADMIN";

    // 1. Reception & non-admin staff can ONLY spend from their active shift drawer
    if (!isAdmin && !dto.paidFromDrawer) {
      throw new ForbiddenException({
        statusCode: 403,
        code: "RECEPTION_DRAWER_ONLY",
        message: "موظف الاستقبال مسموح له فقط بإخراج المصروفات من عهدة الدرج الخاصة بورديته",
      });
    }

    // 2. Validate that drawer has enough cash when paid from drawer
    if (dto.paidFromDrawer) {
      const availableCash = await this.getAvailableDrawerCash(shift.id, shift.openingCash);
      if (dto.amount > availableCash) {
        throw new UnprocessableEntityException({
          statusCode: 422,
          code: "INSUFFICIENT_DRAWER_CASH",
          message: `المبلغ المطلوب صرفه (${(dto.amount / 100).toFixed(2)} ج.م) يتجاوز الرصيد النقدي المتوفر حالياً بدرج الوردية (${(availableCash / 100).toFixed(2)} ج.م)`,
        });
      }
    }

    const expense = await this.prisma.expense.create({
      data: {
        gymId,
        shiftId: shift.id,
        category: dto.category,
        amount: piastersToDecimal(dto.amount),
        description: dto.description || null,
        paidFromDrawer: dto.paidFromDrawer,
        createdById: actorId,
      },
      include: {
        createdBy: { select: { id: true, name: true } },
      },
    });

    await this.auditService.log({
      gymId,
      actorId,
      action: "EXPENSE_CREATE",
      entityType: "Expense",
      entityId: expense.id,
      after: {
        amount: dto.amount,
        category: dto.category,
        shiftId: shift.id,
        paidFromDrawer: dto.paidFromDrawer,
      },
    });

    return {
      ...expense,
      amount: dto.amount,
    };
  }

  async listExpenses(
    gymId: string,
    actorId: string,
    actorRole: string,
    query: { shiftId?: string; category?: string }
  ) {
    const isAdmin = actorRole === "GYM_ADMIN" || actorRole === "SUPER_ADMIN";
    const expenses = await this.prisma.expense.findMany({
      where: {
        gymId,
        ...(isAdmin ? {} : { createdById: actorId }),
        ...(query.shiftId ? { shiftId: query.shiftId } : {}),
        ...(query.category ? { category: query.category } : {}),
      },
      include: {
        createdBy: { select: { id: true, name: true } },
      },
      orderBy: { createdAt: "desc" },
    });

    return expenses.map((e) => ({
      ...e,
      amount: decimalToPiasters(e.amount),
    }));
  }

  async voidExpense(gymId: string, actorId: string, id: string, dto: { reason?: string; voidReason?: string }) {
    const reason = dto.reason || dto.voidReason;
    if (!reason) {
      throw new UnprocessableEntityException({
        statusCode: 422,
        code: "REASON_REQUIRED",
        message: "Void reason is required",
      });
    }

    const expense = await this.prisma.expense.findFirst({
      where: { id, gymId },
    });

    if (!expense) {
      throw new NotFoundException({
        statusCode: 404,
        code: "EXPENSE_NOT_FOUND",
        message: `Expense ${id} not found`,
      });
    }

    if (expense.voidedAt) {
      throw new UnprocessableEntityException({
        statusCode: 422,
        code: "ALREADY_VOIDED",
        message: "Expense is already voided",
      });
    }

    const updated = await this.prisma.expense.update({
      where: { id },
      data: {
        voidedAt: new Date(),
        voidReason: reason,
      },
    });

    await this.auditService.log({
      gymId,
      actorId,
      action: "EXPENSE_VOID",
      entityType: "Expense",
      entityId: id,
      after: { voidReason: reason },
    });

    return {
      ...updated,
      amount: decimalToPiasters(updated.amount),
    };
  }
}
