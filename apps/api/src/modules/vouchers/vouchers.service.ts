import {
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from "@nestjs/common";
import { PrismaService } from "../../prisma/prisma.service";
import { AuditService } from "../audit/audit.service";
import { decimalToPiasters, piastersToDecimal } from "@gym/db";

@Injectable()
export class VouchersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService
  ) {}

  private async getOpenShift(gymId: string, staffId: string) {
    const shift = await this.prisma.shift.findFirst({
      where: { gymId, staffId, status: "OPEN" },
    });
    if (!shift) {
      const anyOpenShift = await this.prisma.shift.findFirst({
        where: { gymId, status: "OPEN" },
      });
      if (anyOpenShift) return anyOpenShift;

      throw new UnprocessableEntityException({
        statusCode: 422,
        code: "NO_OPEN_SHIFT",
        message: "No open shift found",
      });
    }
    return shift;
  }

  async createVoucher(
    gymId: string,
    actorId: string,
    type: "RECEIPT" | "DISBURSEMENT",
    amount: number,
    method: "CASH" | "INSTAPAY" | "CARD" | "WALLET",
    note: string,
    memberId?: string,
    creditToWallet?: boolean,
    reference?: string
  ) {
    const shift = await this.getOpenShift(gymId, actorId);

    const fullReason = [note, reference ? `مرجع: ${reference}` : ""]
      .filter(Boolean)
      .join(" - ");

    const result = await this.prisma.runInTransaction(async (tx) => {
      const voucher = await tx.cashVoucher.create({
        data: {
          gymId,
          shiftId: shift.id,
          type: type as any,
          amount: piastersToDecimal(amount),
          method: method as any,
          memberId: memberId || null,
          reason: fullReason,
          createdById: actorId,
        },
        include: {
          member: {
            select: { id: true, name: true, code: true, phone: true },
          },
        },
      });

      // Optional wallet integration if memberId provided and creditToWallet is true
      if (memberId && creditToWallet) {
        let wallet = await tx.wallet.findFirst({
          where: { memberId, gymId },
        });

        if (!wallet) {
          wallet = await tx.wallet.create({
            data: {
              gymId,
              memberId,
              balance: 0,
            },
          });
        }

        const amtDecimal = piastersToDecimal(amount);
        if (type === "RECEIPT") {
          const updatedWallet = await tx.wallet.update({
            where: { id: wallet.id },
            data: { balance: { increment: amtDecimal } },
          });

          await tx.walletTransaction.create({
            data: {
              gymId,
              walletId: updatedWallet.id,
              type: "TOPUP",
              amount: amtDecimal,
              balanceAfter: updatedWallet.balance,
              voucherId: voucher.id,
              note: fullReason || `شحن محفظة عبر سند قبض ${voucher.id}`,
              createdById: actorId,
            },
          });
        } else if (type === "DISBURSEMENT") {
          const updatedWallet = await tx.wallet.update({
            where: { id: wallet.id },
            data: { balance: { decrement: amtDecimal } },
          });

          await tx.walletTransaction.create({
            data: {
              gymId,
              walletId: updatedWallet.id,
              type: "REFUND",
              amount: amtDecimal,
              balanceAfter: updatedWallet.balance,
              voucherId: voucher.id,
              note: fullReason || `خصم/استرداد محفظة عبر سند صرف ${voucher.id}`,
              createdById: actorId,
            },
          });
        }
      }

      return voucher;
    });

    await this.auditService.log({
      gymId,
      actorId,
      action: `VOUCHER_${type}`,
      entityType: "CashVoucher",
      entityId: result.id,
      after: { type, amount, method, reason: fullReason, memberId },
    });

    return {
      id: result.id,
      gymId: result.gymId,
      type: result.type,
      amount: decimalToPiasters(result.amount),
      method: result.method,
      reason: result.reason,
      memberId: result.memberId,
      member: result.member,
      createdAt: result.createdAt.toISOString(),
    };
  }

  async list(gymId: string) {
    const vouchers = await this.prisma.cashVoucher.findMany({
      where: { gymId },
      include: {
        member: {
          select: { id: true, name: true, code: true, phone: true },
        },
      },
      orderBy: { createdAt: "desc" },
    });

    return vouchers.map((v) => ({
      id: v.id,
      gymId: v.gymId,
      type: v.type,
      amount: decimalToPiasters(v.amount),
      method: v.method,
      reason: v.reason,
      memberId: v.memberId,
      member: v.member,
      createdAt: v.createdAt.toISOString(),
    }));
  }
}
