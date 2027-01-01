import {
  Injectable,
  NotFoundException,
  BadRequestException,
  UnprocessableEntityException,
  ConflictException,
} from "@nestjs/common";
import { PrismaService } from "../../prisma/prisma.service";
import { AuditService } from "../audit/audit.service";
import { NumberingService } from "../numbering/numbering.service";
import { PromotionsService } from "../promotions/promotions.service";
import { SubscriptionsService } from "../subscriptions/subscriptions.service";
import { CommissionsService } from "../commissions/commissions.service";
import {
  allocateProRata,
  planWalletUse,
  settleTender,
  type CartItem,
} from "@gym/domain";
import { CommissionEntryStatus, NotificationRecipientType, decimalToPiasters, piastersToDecimal } from "@gym/db";
import type { CreateInvoiceDto, CollectPaymentDto } from "@gym/contracts";
import { RealtimeGateway } from "../realtime/realtime.gateway";

interface PricedItem {
  kind: any;
  planId?: string | null;
  serviceId?: string | null;
  productId?: string | null;
  coachId?: string | null;
  isAiPlan?: boolean;
  aiPlanDurationDays?: number;
  description: string;
  quantity: number;
  unitPricePiasters: number;
  grossTotalPiasters: number;
  plan?: any;
  subscriptionOptions?: any;
}

@Injectable()
export class InvoicesService {
  private idempotencyCache = new Map<string, { result: any; createdAt: number }>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
    private readonly numberingService: NumberingService,
    private readonly promotionsService: PromotionsService,
    private readonly subscriptionsService: SubscriptionsService,
    private readonly commissionsService: CommissionsService,
    private readonly realtimeGateway: RealtimeGateway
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
        message: "No open shift found. An active shift is required for sales/payments.",
      });
    }
    return shift;
  }

  async create(
    gymId: string,
    actorId: string,
    actorRole: string,
    dto: CreateInvoiceDto,
    idempotencyKey?: string
  ) {
    if (idempotencyKey) {
      const cached = this.idempotencyCache.get(`${gymId}:${idempotencyKey}`);
      if (cached && Date.now() - cached.createdAt < 24 * 3600 * 1000) {
        return cached.result;
      }
    }

    const shift = await this.getOpenShift(gymId, actorId);
    const gym = await this.prisma.gym.findUnique({ where: { id: gymId } });

    // Walk-in check
    if (!dto.memberId) {
      const hasSubOrAi = dto.items.some(
        (i) => i.kind === "SUBSCRIPTION" || (i.kind === "SERVICE" && i.isAiPlan)
      );
      if (hasSubOrAi) {
        throw new UnprocessableEntityException({
          statusCode: 422,
          code: "MEMBER_REQUIRED",
          message: "يجب تحديد عضو مسجل لبيع الاشتراكات أو خطط الذكاء الاصطناعي",
        });
      }
    }

    // Load and price items
    const pricedItems: PricedItem[] = [];

    for (const item of dto.items) {
      if (item.kind === "SUBSCRIPTION") {
        if (!item.planId) {
          throw new BadRequestException({
            statusCode: 400,
            code: "INVALID_ITEM",
            message: "planId is required for subscription items",
          });
        }
        const plan = await this.prisma.plan.findFirst({
          where: { id: item.planId, gymId, isActive: true },
        });
        if (!plan) {
          throw new NotFoundException({
            statusCode: 404,
            code: "PLAN_NOT_FOUND",
            message: `Plan ${item.planId} not found or inactive`,
          });
        }
        const unitPrice =
          actorRole === "GYM_ADMIN" && item.unitPrice !== undefined
            ? item.unitPrice
            : decimalToPiasters(plan.price);

        pricedItems.push({
          kind: "SUBSCRIPTION",
          planId: plan.id,
          description: plan.name,
          quantity: item.quantity,
          unitPricePiasters: unitPrice,
          grossTotalPiasters: unitPrice * item.quantity,
          plan,
          subscriptionOptions: item.subscription || (item as any).subscriptionOptions,
        });
      } else if (item.kind === "SERVICE") {
        let resolvedCoachId: string | null = null;
        if (item.coachId) {
          const coach = await this.prisma.staff.findFirst({
            where: { id: item.coachId, gymId, isActive: true },
            select: { id: true },
          });
          if (!coach) {
            throw new NotFoundException({
              statusCode: 404,
              code: "COACH_NOT_FOUND",
              message: "الكابتن المختار غير موجود أو غير نشط",
            });
          }
          resolvedCoachId = coach.id;
        }

        if (item.isAiPlan) {
          if (!gym?.aiPlansEnabled) {
            throw new UnprocessableEntityException({
              statusCode: 422,
              code: "AI_PLANS_DISABLED",
              message: "اشتراك خطط الذكاء الاصطناعي غير مفعّل في إعدادات الجيم",
            });
          }
          const durationDays = Math.max(1, gym.aiPlanDurationDays ?? 30);
          const defaultAiPrice = decimalToPiasters(gym.aiPlanPrice ?? 300);
          const unitPrice =
            actorRole === "GYM_ADMIN" && item.unitPrice !== undefined
              ? item.unitPrice
              : defaultAiPrice;

          pricedItems.push({
            kind: "SERVICE",
            serviceId: null,
            coachId: null,
            isAiPlan: true,
            aiPlanDurationDays: durationDays,
            description:
              item.description?.trim() ||
              `اشتراك خطط الذكاء الاصطناعي (AI Plans) — ${durationDays} يوم`,
            quantity: item.quantity,
            unitPricePiasters: unitPrice,
            grossTotalPiasters: unitPrice * item.quantity,
          });
        } else if (item.serviceId) {
          const service = await this.prisma.service.findFirst({
            where: { id: item.serviceId, gymId, isActive: true },
          });
          if (!service) {
            throw new NotFoundException({
              statusCode: 404,
              code: "SERVICE_NOT_FOUND",
              message: `Service ${item.serviceId} not found or inactive`,
            });
          }
          const unitPrice =
            item.unitPrice !== undefined
              ? item.unitPrice
              : decimalToPiasters(service.price);

          pricedItems.push({
            kind: "SERVICE",
            serviceId: service.id,
            coachId: resolvedCoachId,
            description: item.description?.trim() || service.name,
            quantity: item.quantity,
            unitPricePiasters: unitPrice,
            grossTotalPiasters: unitPrice * item.quantity,
          });
        } else if (item.description && item.unitPrice !== undefined) {
          // Ad-hoc single session / day-pass service item (e.g. when no catalog service is configured yet)
          pricedItems.push({
            kind: "SERVICE",
            serviceId: null,
            coachId: resolvedCoachId,
            description: item.description.trim(),
            quantity: item.quantity,
            unitPricePiasters: item.unitPrice,
            grossTotalPiasters: item.unitPrice * item.quantity,
          });
        } else {
          throw new BadRequestException({
            statusCode: 400,
            code: "INVALID_ITEM",
            message: "serviceId or description+unitPrice is required for service items",
          });
        }
      } else if (item.kind === "PRODUCT") {
        if (!item.productId) {
          throw new BadRequestException({
            statusCode: 400,
            code: "INVALID_ITEM",
            message: "productId is required for product items",
          });
        }
        const product = await this.prisma.product.findFirst({
          where: { id: item.productId, gymId, isActive: true },
        });
        if (!product) {
          throw new NotFoundException({
            statusCode: 404,
            code: "PRODUCT_NOT_FOUND",
            message: `Product ${item.productId} not found or inactive`,
          });
        }
        if (product.stock < item.quantity) {
          throw new UnprocessableEntityException({
            statusCode: 422,
            code: "OUT_OF_STOCK",
            message: `Insufficient stock for product ${product.name}. Available: ${product.stock}`,
          });
        }
        const unitPrice =
          item.unitPrice !== undefined
            ? item.unitPrice
            : decimalToPiasters(product.price);

        pricedItems.push({
          kind: "PRODUCT",
          productId: product.id,
          description: product.name,
          quantity: item.quantity,
          unitPricePiasters: unitPrice,
          grossTotalPiasters: unitPrice * item.quantity,
        });
      }
    }

    const subtotal = pricedItems.reduce((sum, i) => sum + i.grossTotalPiasters, 0);

    // Discounts
    let totalDiscount = 0;
    let appliedPromotionId: string | null = null;
    let discountNote: string | null = null;
    let discountApprovedById: string | null = null;
    let itemDiscounts: number[] = new Array(pricedItems.length).fill(0);

    if (dto.promotionCode || dto.promotionId) {
      if (dto.manualDiscount && dto.manualDiscount.amount > 0) {
        throw new BadRequestException({
          statusCode: 400,
          code: "MULTIPLE_DISCOUNTS",
          message: "Only one of promotion or manual discount can be applied per invoice",
        });
      }

      const cartItems: CartItem[] = pricedItems.map((p, idx) => ({
        id: `item_${idx}`,
        kind: p.kind,
        planId: p.planId || undefined,
        total: p.grossTotalPiasters,
      }));

      const preview = await this.promotionsService.preview(gymId, {
        promotionId: dto.promotionId || undefined,
        code: dto.promotionCode || undefined,
        memberId: dto.memberId ? dto.memberId : undefined,
        items: cartItems as any,
      });

      totalDiscount = preview.discount;
      appliedPromotionId = preview.promotionId;
      itemDiscounts = preview.perItem.map((pi: any) => pi.discount);
    } else if (dto.manualDiscount && dto.manualDiscount.amount > 0) {
      const discountAmount = Math.min(dto.manualDiscount.amount, subtotal);
      totalDiscount = discountAmount;
      discountNote = dto.manualDiscount.note;

      const discountPercent = (discountAmount / subtotal) * 100;
      const limitPercent = gym ? Number(gym.manualDiscountLimitPercent) : 0;

      if (actorRole === "GYM_ADMIN" || actorRole === "SUPER_ADMIN") {
        discountApprovedById = actorId;
      } else if (discountPercent <= limitPercent) {
        discountApprovedById = actorId;
      } else {
        discountApprovedById = null;
      }

      itemDiscounts = allocateProRata(
        totalDiscount,
        pricedItems.map((i) => i.grossTotalPiasters)
      );
    }

    const netInvoiceTotal = Math.max(0, subtotal - totalDiscount);

    // Payments resolution
    let walletUseAmount = 0;
    let memberWallet: any = null;

    if (dto.memberId) {
      memberWallet = await this.prisma.wallet.findUnique({
        where: { memberId: dto.memberId },
      });
    }

    if (dto.useWallet !== false && memberWallet && Number(memberWallet.balance) > 0) {
      const walletBalance = decimalToPiasters(memberWallet.balance);
      const planned = planWalletUse({
        balance: walletBalance,
        due: netInvoiceTotal,
      });
      walletUseAmount = planned.fromWallet;
    }

    const tenderPayments: Array<{
      method: any;
      amount: number;
      reference?: string;
      isInternalWallet?: boolean;
    }> = [];

    if (walletUseAmount > 0) {
      tenderPayments.push({
        method: "WALLET",
        amount: walletUseAmount,
        reference: "Wallet Auto-Apply",
        isInternalWallet: true,
      });
    }

    for (const p of dto.payments || []) {
      const ref = (p.reference || "").toLowerCase();

      // Check external mobile wallet (Vodafone Cash, Orange Cash, etc.) vs internal gym credit wallet:
      // If isInternalWallet is explicitly false, or reference contains external wallet keywords -> external mobile wallet payment
      const hasExternalKeyword =
        ref.includes("فودافون") ||
        ref.includes("vodafone") ||
        ref.includes("اورنج") ||
        ref.includes("أورنج") ||
        ref.includes("orange") ||
        ref.includes("اتصالات") ||
        ref.includes("etisalat") ||
        ref.includes("we") ||
        ref.includes("وي") ||
        ref.includes("كاش") ||
        ref.includes("محفظة الكترونية") ||
        ref.includes("محفظة إلكترونية") ||
        ref.includes("mobile") ||
        ref.includes("external");

      const hasInternalKeyword =
        ref.includes("داخلية") ||
        ref.includes("internal") ||
        ref.includes("رصيد محفظة") ||
        ref.includes("رصيد المحفظة");

      const isInternalWalletDeduction =
        p.method === "WALLET" &&
        p.isInternalWallet !== false &&
        (p.isInternalWallet === true ||
          hasInternalKeyword ||
          (!hasExternalKeyword && !p.reference));

      if (isInternalWalletDeduction) {
        const walletBalance = memberWallet ? decimalToPiasters(memberWallet.balance) : 0;
        if (p.amount > walletBalance) {
          throw new UnprocessableEntityException({
            statusCode: 422,
            code: "INSUFFICIENT_WALLET_BALANCE",
            message: "Insufficient wallet balance",
          });
        }
      }

      tenderPayments.push({
        method: p.method,
        amount: p.amount,
        reference: p.reference || undefined,
        isInternalWallet: isInternalWalletDeduction,
      });
    }

    const totalTendered = tenderPayments.reduce((sum, p) => sum + p.amount, 0);
    const settle = settleTender({
      due: netInvoiceTotal,
      tendered: totalTendered,
    });

    const netItemTotals: number[] = pricedItems.map((item, idx) =>
      Math.max(0, item.grossTotalPiasters - (itemDiscounts[idx] ?? 0))
    );

    const actualCollected = Math.min(totalTendered, netInvoiceTotal);

    // Execute atomic serializable transaction
    const result = await this.prisma.runInTransaction(async (tx) => {
      // 0. Upsert Walk-in / Day-Pass Visitor if provided
      let resolvedVisitor: any = null;
      if (!dto.memberId && dto.visitor) {
        const vName = dto.visitor.name.trim();
        const vPhone = dto.visitor.phone.trim();
        const vNationalId = dto.visitor.nationalId?.trim() || null;
        const vNotes = dto.visitor.notes?.trim() || null;

        let existingVisitor = dto.visitor.id
          ? await tx.visitor.findFirst({ where: { id: dto.visitor.id, gymId } })
          : null;
        if (!existingVisitor) {
          existingVisitor = await tx.visitor.findFirst({
            where: { gymId, phone: vPhone },
          });
        }

        if (existingVisitor) {
          resolvedVisitor = await tx.visitor.update({
            where: { id: existingVisitor.id },
            data: {
              name: vName || existingVisitor.name,
              nationalId: vNationalId || existingVisitor.nationalId,
              notes: vNotes !== null ? vNotes : existingVisitor.notes,
            },
          });
        } else {
          resolvedVisitor = await tx.visitor.create({
            data: {
              gymId,
              name: vName,
              phone: vPhone,
              nationalId: vNationalId,
              notes: vNotes,
            },
          });
        }
      }

      // 1. Invoice
      const invoiceCount = await tx.invoice.count({ where: { gymId } });
      const invoiceNumber = invoiceCount + 1;

      const invoice = await tx.invoice.create({
        data: {
          gymId,
          number: invoiceNumber,
          memberId: dto.memberId || null,
          visitorId: resolvedVisitor?.id || null,
          status: actualCollected >= netInvoiceTotal ? "PAID" : "OPEN",
          subtotal: piastersToDecimal(subtotal),
          discount: piastersToDecimal(totalDiscount),
          promotionId: appliedPromotionId,
          discountNote,
          discountApprovedById,
          total: piastersToDecimal(netInvoiceTotal),
          note: dto.note || null,
          createdById: actorId,
          shiftId: shift.id,
        },
      });

      // 2. InvoiceItems & Subscriptions
      const createdItems: any[] = [];
      const createdSubscriptions: any[] = [];
      const itemSubMap = new Map<string, any>();

      for (let i = 0; i < pricedItems.length; i++) {
        const pItem = pricedItems[i]!;
        const netTotal = netItemTotals[i] ?? 0;

        const initialCoachId =
          pItem.coachId ||
          (pItem.subscriptionOptions?.coachId &&
          pItem.subscriptionOptions.coachId !== "AUTO" &&
          pItem.subscriptionOptions.coachId !== "ROTATION"
            ? pItem.subscriptionOptions.coachId
            : null);

        const invItem = await tx.invoiceItem.create({
          data: {
            invoiceId: invoice.id,
            kind: pItem.kind,
            description: pItem.description,
            quantity: pItem.quantity,
            unitPrice: piastersToDecimal(pItem.unitPricePiasters),
            total: piastersToDecimal(netTotal),
            planId: pItem.planId || null,
            serviceId: pItem.serviceId || null,
            productId: pItem.productId || null,
            coachId: initialCoachId,
          },
        });
        createdItems.push(invItem);

        if (pItem.kind === "SUBSCRIPTION" && dto.memberId) {
          const itemAllocatedCollected =
            netInvoiceTotal > 0
              ? Math.round((netTotal / netInvoiceTotal) * actualCollected)
              : 0;

          const sub = await this.subscriptionsService.createFromItem(tx, {
            gymId,
            invoiceId: invoice.id,
            invoiceItemId: invItem.id,
            memberId: dto.memberId,
            plan: pItem.plan,
            netPricePiasters: netTotal,
            allocatedCollectedPiasters: itemAllocatedCollected,
            options: pItem.subscriptionOptions,
            createdById: actorId,
          });
          createdSubscriptions.push(sub);
          itemSubMap.set(invItem.id, sub);

          // Persist resolved PT coach (important when coachId was AUTO/ROTATION)
          const resolvedCoachId = (sub as any).resolvedCoachId || null;
          if (resolvedCoachId && resolvedCoachId !== invItem.coachId) {
            await tx.invoiceItem.update({
              where: { id: invItem.id },
              data: { coachId: resolvedCoachId },
            });
            invItem.coachId = resolvedCoachId;
          }
        } else if (pItem.kind === "PRODUCT") {
          await tx.product.update({
            where: { id: pItem.productId! },
            data: { stock: { decrement: pItem.quantity } },
          });
        } else if (pItem.isAiPlan && dto.memberId) {
          const memberRow = await tx.member.findUnique({
            where: { id: dto.memberId },
            select: { aiPlanExpiresAt: true },
          });
          const nowDate = new Date();
          const baseDate =
            memberRow?.aiPlanExpiresAt && memberRow.aiPlanExpiresAt > nowDate
              ? memberRow.aiPlanExpiresAt
              : nowDate;
          const totalDays = (pItem.aiPlanDurationDays || 30) * pItem.quantity;
          const nextExpiry = new Date(
            baseDate.getTime() + totalDays * 24 * 60 * 60 * 1000
          );
          await tx.member.update({
            where: { id: dto.memberId },
            data: { aiPlanExpiresAt: nextExpiry },
          });
        }
      }

      // 3. Payments & Allocations
      const createdPayments: any[] = [];
      for (const p of tenderPayments) {
        const paymentRow = await tx.payment.create({
          data: {
            gymId,
            invoiceId: invoice.id,
            shiftId: shift.id,
            method: p.method,
            amount: piastersToDecimal(p.amount),
            reference: p.reference || null,
            receivedById: actorId,
          },
        });
        createdPayments.push(paymentRow);

        if (p.method === "WALLET" && p.isInternalWallet && dto.memberId) {
          const updatedWallet = await tx.wallet.update({
            where: { memberId: dto.memberId },
            data: {
              balance: { decrement: piastersToDecimal(p.amount) },
            },
          });
          await tx.walletTransaction.create({
            data: {
              gymId,
              walletId: updatedWallet.id,
              type: "PURCHASE",
              amount: piastersToDecimal(-p.amount),
              balanceAfter: updatedWallet.balance,
              paymentId: paymentRow.id,
              createdById: actorId,
              note: `Invoice #${invoice.number}`,
            },
          });
        }

        // Pro rata allocations across invoice items
        const itemAllocations = allocateProRata(
          p.amount,
          netItemTotals.map((tot) => (tot > 0 ? tot : 1))
        );

        for (let j = 0; j < createdItems.length; j++) {
          const allocAmount = itemAllocations[j];
          const itemRow = createdItems[j]!;
          const netTotal = netItemTotals[j] ?? 0;
          if (allocAmount && allocAmount > 0) {
            const linkedSub = itemSubMap.get(itemRow.id);
            const effectiveCoachId =
              (linkedSub as any)?.resolvedCoachId ||
              itemRow.coachId ||
              pricedItems[j]?.coachId ||
              null;
            const commBasePiasters: number | null =
              linkedSub && (linkedSub as any).commissionBasePiasters !== undefined
                ? (linkedSub as any).commissionBasePiasters
                : null;

            // For Bundle/Premium plans where coach commission base < total plan price
            // (e.g. 1500 total = 400 Gym + 1100 PT), split PaymentAllocation into
            // coach-attributed PT slice + non-commissionable Gym slice.
            if (
              effectiveCoachId &&
              commBasePiasters !== null &&
              netTotal > 0 &&
              commBasePiasters < netTotal
            ) {
              const coachPortion = Math.min(
                allocAmount,
                Math.max(0, Math.round((allocAmount * commBasePiasters) / netTotal))
              );
              const gymPortion = allocAmount - coachPortion;

              if (coachPortion > 0) {
                await tx.paymentAllocation.create({
                  data: {
                    gymId,
                    paymentId: paymentRow.id,
                    invoiceItemId: itemRow.id,
                    amount: piastersToDecimal(coachPortion),
                    coachId: effectiveCoachId,
                  },
                });
              }
              if (gymPortion > 0) {
                await tx.paymentAllocation.create({
                  data: {
                    gymId,
                    paymentId: paymentRow.id,
                    invoiceItemId: itemRow.id,
                    amount: piastersToDecimal(gymPortion),
                    coachId: null,
                  },
                });
              }
            } else {
              await tx.paymentAllocation.create({
                data: {
                  gymId,
                  paymentId: paymentRow.id,
                  invoiceItemId: itemRow.id,
                  amount: piastersToDecimal(allocAmount),
                  coachId: effectiveCoachId,
                },
              });
            }
          }
        }
      }

      // Overpayment credited to wallet
      if (settle.walletCredit > 0 && dto.memberId) {
        const updatedWallet = await tx.wallet.update({
          where: { memberId: dto.memberId },
          data: { balance: { increment: piastersToDecimal(settle.walletCredit) } },
        });

        await tx.walletTransaction.create({
          data: {
            gymId,
            walletId: updatedWallet.id,
            type: "OVERPAYMENT",
            amount: piastersToDecimal(settle.walletCredit),
            balanceAfter: updatedWallet.balance,
            createdById: actorId,
            note: `Change/overpayment on Invoice #${invoice.number}`,
          },
        });
      }

      // Promotion redemption
      if (appliedPromotionId) {
        await tx.promotionRedemption.create({
          data: {
            gymId,
            promotionId: appliedPromotionId,
            invoiceId: invoice.id,
            memberId: dto.memberId || null,
            amount: piastersToDecimal(totalDiscount),
          },
        });
      }

      // Recompute commission allocation for created subscriptions
      for (const sub of createdSubscriptions) {
        await this.commissionsService.recomputeAllocation(tx, gymId, sub.id);
      }

      // Create immediate EARNED CommissionEntry for single PT service items with a coachId
      const saleTime = new Date();
      for (let i = 0; i < createdItems.length; i++) {
        const pItem = pricedItems[i]!;
        const invItem = createdItems[i]!;
        const netTotal = netItemTotals[i] ?? 0;
        if (pItem.kind === "SERVICE" && pItem.coachId && netTotal > 0) {
          const allocsForItem = await tx.paymentAllocation.findMany({
            where: { invoiceItemId: invItem.id },
          });
          const itemCollectedPiasters = allocsForItem.reduce(
            (sum: number, a: any) => sum + decimalToPiasters(a.amount),
            0
          );

          await tx.commissionEntry.create({
            data: {
              gymId,
              subscriptionId: null,
              invoiceItemId: invItem.id,
              coachId: pItem.coachId,
              milestoneIndex: 1,
              periodStart: saleTime,
              dueDate: saleTime,
              baseAmount: piastersToDecimal(netTotal),
              shareBps: 10000,
              allocatedBase: piastersToDecimal(Math.min(netTotal, itemCollectedPiasters)),
              status: CommissionEntryStatus.EARNED,
            },
          });
        }
      }

      let invoiceRotation: any = null;
      for (const sub of createdSubscriptions) {
        if ((sub as any).rotation) {
          invoiceRotation = (sub as any).rotation;
          break;
        }
      }

      // Auto check-in walk-in / single-session guest when requested
      let visitorCheckedIn = false;
      const shouldCheckInVisitor =
        Boolean(resolvedVisitor) &&
        (dto.checkInVisitor === true ||
          (dto.checkInVisitor !== false &&
            pricedItems.some((p) => p.kind === "SERVICE")));

      if (resolvedVisitor && shouldCheckInVisitor) {
        await tx.visitorAttendance.create({
          data: {
            gymId,
            visitorId: resolvedVisitor.id,
            invitedByMemberId: null,
            subscriptionId: null,
            invoiceId: invoice.id,
          },
        });

        await tx.accessLog.create({
          data: {
            gymId,
            memberId: null,
            visitorId: resolvedVisitor.id,
            subscriptionId: null,
            allowed: true,
            reason: "DAY_PASS",
            scannedById: actorId,
          },
        });

        visitorCheckedIn = true;
      }

      return {
        ...invoice,
        visitor: resolvedVisitor,
        checkedIn: visitorCheckedIn,
        items: createdItems,
        payments: createdPayments,
        subscriptions: createdSubscriptions,
        rotation: invoiceRotation || undefined,
      };
    });

    if (idempotencyKey) {
      this.idempotencyCache.set(`${gymId}:${idempotencyKey}`, {
        result,
        createdAt: Date.now(),
      });
    }

    if (dto.manualDiscount && dto.manualDiscount.amount > 0) {
      await this.auditService.logSafe({
        gymId,
        actorId,
        action: "MANUAL_DISCOUNT_APPLIED",
        entityType: "Invoice",
        entityId: result.id,
        after: {
          invoiceNumber: result.number,
          discountAmountPiasters: dto.manualDiscount.amount,
          discountNote: dto.manualDiscount.note || null,
          memberId: dto.memberId || null,
        },
      });
    }

    // Notify & push live WebSocket update if an AI Plan was activated via POS Cashier
    const aiPlanItems = pricedItems.filter((p) => p.isAiPlan);
    if (aiPlanItems.length > 0 && dto.memberId) {
      const totalDays = aiPlanItems.reduce(
        (sum, p) => sum + (p.aiPlanDurationDays || 30) * p.quantity,
        0
      );
      const aiNotif = await this.prisma.notification
        .create({
          data: {
            gymId,
            recipientType: NotificationRecipientType.MEMBER,
            recipientId: dto.memberId,
            type: "AI_PLAN_ACTIVATED",
            title: "تم تفعيل اشتراك خطط الذكاء الاصطناعي بنجاح 🤖✨",
            body: `تم تفعيل باقة خطط وشات الذكاء الاصطناعي لمدة ${totalDays} يوم عبر الاستقبال. افتح قسم «برنامجي» الآن لتصميم خطتك أو سؤال المدرب الذكي!`,
            dedupeKey: `pos-ai-plan:${result.id}`,
          },
        })
        .catch(() => null);

      if (aiNotif) {
        this.realtimeGateway.emitNotification(
          gymId,
          NotificationRecipientType.MEMBER,
          dto.memberId,
          {
            id: aiNotif.id,
            type: aiNotif.type,
            title: aiNotif.title,
            body: aiNotif.body,
            createdAt: aiNotif.createdAt.toISOString(),
            isRead: false,
          }
        );
      }
      this.realtimeGateway.emitMemberUpdate(gymId, dto.memberId, {
        reason: "AI_PLAN_ACTIVATED_POS",
        scopes: ["program", "dashboard", "notifications"],
      });
    }

    await this.auditService.log({
      gymId,
      actorId,
      action: "INVOICE_CREATE",
      entityType: "Invoice",
      entityId: result.id,
      after: {
        number: result.number,
        total: netInvoiceTotal,
        discount: totalDiscount,
        visitorId: result.visitor?.id || null,
        checkedIn: result.checkedIn,
      },
    });

    const fullInvoice = await this.getById(gymId, result.id);
    return {
      ...fullInvoice,
      checkedIn: result.checkedIn,
      rotation: result.rotation,
    };
  }

  async list(gymId: string, filters: any = {}) {
    const where: any = { gymId };
    if (filters.memberId) where.memberId = filters.memberId;
    if (filters.status) where.status = filters.status;

    const invoices = await this.prisma.invoice.findMany({
      where,
      orderBy: { createdAt: "desc" },
      include: {
        member: { select: { id: true, name: true, phone: true, code: true } },
        visitor: { select: { id: true, name: true, phone: true, nationalId: true } },
        items: true,
        payments: true,
      },
    });

    return invoices.map((inv) => {
      const total = decimalToPiasters(inv.total);
      const collected = inv.payments.reduce(
        (sum, p) => sum + decimalToPiasters(p.amount),
        0
      );
      const remaining = Math.max(0, total - collected);

      return {
        id: inv.id,
        number: inv.number,
        status: inv.status,
        member: inv.member,
        visitor: inv.visitor,
        subtotal: decimalToPiasters(inv.subtotal),
        discount: decimalToPiasters(inv.discount),
        total,
        collected,
        remaining,
        discountNote: inv.discountNote,
        discountApprovedById: inv.discountApprovedById,
        createdAt: inv.createdAt.toISOString(),
      };
    });
  }

  async getById(gymId: string, id: string) {
    const inv = await this.prisma.invoice.findFirst({
      where: { id, gymId },
      include: {
        member: { select: { id: true, name: true, phone: true, code: true } },
        visitor: { select: { id: true, name: true, phone: true, nationalId: true } },
        items: {
          include: {
            allocations: true,
            subscription: true,
          },
        },
        payments: {
          include: {
            allocations: true,
          },
        },
        promotion: true,
      },
    });

    if (!inv) {
      throw new NotFoundException({
        statusCode: 404,
        code: "NOT_FOUND",
        message: "Invoice not found",
      });
    }

    const total = decimalToPiasters(inv.total);
    const collected = inv.payments.reduce(
      (sum, p) => sum + decimalToPiasters(p.amount),
      0
    );
    const remaining = Math.max(0, total - collected);

    return {
      id: inv.id,
      number: inv.number,
      status: inv.status,
      member: inv.member,
      visitor: inv.visitor,
      subtotal: decimalToPiasters(inv.subtotal),
      discount: decimalToPiasters(inv.discount),
      total,
      collected,
      remaining,
      promotion: inv.promotion ? { id: inv.promotion.id, name: inv.promotion.name } : null,
      discountNote: inv.discountNote,
      discountApprovedById: inv.discountApprovedById,
      items: inv.items.map((it) => ({
        id: it.id,
        kind: it.kind,
        description: it.description,
        quantity: it.quantity,
        unitPrice: decimalToPiasters(it.unitPrice),
        total: decimalToPiasters(it.total),
        coachId: it.coachId || null,
        subscriptionId: it.subscription?.id || null,
      })),
      payments: inv.payments.map((p) => ({
        id: p.id,
        method: p.method,
        amount: decimalToPiasters(p.amount),
        reference: p.reference,
        createdAt: p.createdAt.toISOString(),
      })),
      createdAt: inv.createdAt.toISOString(),
    };
  }

  async collectPayment(gymId: string, actorId: string, id: string, dto: CollectPaymentDto) {
    const shift = await this.getOpenShift(gymId, actorId);
    const inv = await this.prisma.invoice.findFirst({
      where: { id, gymId },
      include: {
        items: {
          include: {
            subscription: {
              include: {
                assignments: { where: { toDate: null } },
                classSlots: {
                  include: {
                    classSchedule: { select: { coachId: true } },
                  },
                },
              },
            },
          },
        },
        payments: true,
      },
    });

    if (!inv) {
      throw new NotFoundException({
        statusCode: 404,
        code: "NOT_FOUND",
        message: "Invoice not found",
      });
    }

    if (inv.status === "VOID") {
      throw new ConflictException({
        statusCode: 409,
        code: "INVOICE_VOIDED",
        message: "Cannot collect payment on a voided invoice",
      });
    }

    const invoiceTotal = decimalToPiasters(inv.total);
    const alreadyCollected = inv.payments.reduce(
      (sum, p) => sum + decimalToPiasters(p.amount),
      0
    );
    const remainingDue = Math.max(0, invoiceTotal - alreadyCollected);

    const tenderedTotal = dto.payments.reduce((sum, p) => sum + p.amount, 0);
    const settle = settleTender({ due: remainingDue, tendered: tenderedTotal });

    await this.prisma.runInTransaction(async (tx) => {
      for (const p of dto.payments) {
        const paymentRow = await tx.payment.create({
          data: {
            gymId,
            invoiceId: inv.id,
            shiftId: shift.id,
            method: p.method,
            amount: piastersToDecimal(p.amount),
            reference: p.reference || null,
            receivedById: actorId,
          },
        });

        // Allocations across invoice items pro-rata
        const itemTotals = inv.items.map((it) => decimalToPiasters(it.total));
        const allocations = allocateProRata(
          p.amount,
          itemTotals.map((tot) => (tot > 0 ? tot : 1))
        );

        for (let j = 0; j < inv.items.length; j++) {
          const alloc = allocations[j];
          const itemRow = inv.items[j]!;
          if (alloc && alloc > 0) {
            const sub = (itemRow as any).subscription;
            const effectiveCoachId =
              sub?.assignments?.[0]?.coachId ||
              sub?.classSlots?.[0]?.classSchedule?.coachId ||
              itemRow.coachId ||
              null;
            const itemTotalPiasters = itemTotals[j] ?? 0;
            const commBasePiasters =
              sub && sub.commissionBasePrice !== null && sub.commissionBasePrice !== undefined
                ? decimalToPiasters(sub.commissionBasePrice)
                : null;

            if (
              effectiveCoachId &&
              commBasePiasters !== null &&
              itemTotalPiasters > 0 &&
              commBasePiasters < itemTotalPiasters
            ) {
              const coachPortion = Math.min(
                alloc,
                Math.max(0, Math.round((alloc * commBasePiasters) / itemTotalPiasters))
              );
              const gymPortion = alloc - coachPortion;

              if (coachPortion > 0) {
                await tx.paymentAllocation.create({
                  data: {
                    gymId,
                    paymentId: paymentRow.id,
                    invoiceItemId: itemRow.id,
                    amount: piastersToDecimal(coachPortion),
                    coachId: effectiveCoachId,
                  },
                });
              }
              if (gymPortion > 0) {
                await tx.paymentAllocation.create({
                  data: {
                    gymId,
                    paymentId: paymentRow.id,
                    invoiceItemId: itemRow.id,
                    amount: piastersToDecimal(gymPortion),
                    coachId: null,
                  },
                });
              }
            } else {
              await tx.paymentAllocation.create({
                data: {
                  gymId,
                  paymentId: paymentRow.id,
                  invoiceItemId: itemRow.id,
                  amount: piastersToDecimal(alloc),
                  coachId: effectiveCoachId,
                },
              });
            }
          }
        }
      }

      if (settle.walletCredit > 0 && inv.memberId) {
        const updatedWallet = await tx.wallet.update({
          where: { memberId: inv.memberId },
          data: { balance: { increment: piastersToDecimal(settle.walletCredit) } },
        });
        await tx.walletTransaction.create({
          data: {
            gymId,
            walletId: updatedWallet.id,
            type: "OVERPAYMENT",
            amount: piastersToDecimal(settle.walletCredit),
            balanceAfter: updatedWallet.balance,
            createdById: actorId,
            note: `Change on Invoice #${inv.number}`,
          },
        });
      }

      const totalCollectedNow = alreadyCollected + settle.applied;
      if (totalCollectedNow >= invoiceTotal) {
        await tx.invoice.update({
          where: { id: inv.id },
          data: { status: "PAID" },
        });
      }

      // Recompute affected subscriptions
      const subs = await tx.subscription.findMany({
        where: { invoiceItemId: { in: inv.items.map((i) => i.id) } },
      });
      await this.subscriptionsService.recompute(
        tx,
        subs.map((s) => s.id)
      );

      for (const sub of subs) {
        await this.commissionsService.recomputeAllocation(tx, gymId, sub.id);
      }

      // Recompute commission allocatedBase for any single PT service items on this invoice
      for (const item of inv.items) {
        if (item.kind === "SERVICE" && item.coachId) {
          const itemAllocs = await tx.paymentAllocation.findMany({
            where: { invoiceItemId: item.id },
          });
          const itemCollectedPiasters = itemAllocs.reduce(
            (sum: number, a: any) => sum + decimalToPiasters(a.amount),
            0
          );
          const itemTotalPiasters = decimalToPiasters(item.total);
          await tx.commissionEntry.updateMany({
            where: { invoiceItemId: item.id },
            data: {
              allocatedBase: piastersToDecimal(
                Math.max(0, Math.min(itemTotalPiasters, itemCollectedPiasters))
              ),
            },
          });
        }
      }
    });

    return this.getById(gymId, id);
  }

  async approveDiscount(gymId: string, actorId: string, id: string) {
    const inv = await this.prisma.invoice.findFirst({
      where: { id, gymId },
    });

    if (!inv) {
      throw new NotFoundException({
        statusCode: 404,
        code: "NOT_FOUND",
        message: "Invoice not found",
      });
    }

    const updated = await this.prisma.invoice.update({
      where: { id },
      data: { discountApprovedById: actorId },
    });

    await this.auditService.log({
      gymId,
      actorId,
      action: "DISCOUNT_APPROVE",
      entityType: "Invoice",
      entityId: id,
    });

    return updated;
  }

  async void(gymId: string, actorId: string, id: string, reason: string) {
    if (!reason || !reason.trim()) {
      throw new BadRequestException({
        statusCode: 400,
        code: "REASON_REQUIRED",
        message: "Void reason is required",
      });
    }

    const shift = await this.getOpenShift(gymId, actorId);
    const inv = await this.prisma.invoice.findFirst({
      where: { id, gymId },
      include: {
        items: { include: { allocations: true } },
        payments: { include: { allocations: true, walletTx: true } },
      },
    });

    if (!inv) {
      throw new NotFoundException({
        statusCode: 404,
        code: "NOT_FOUND",
        message: "Invoice not found",
      });
    }

    if (inv.status === "VOID") {
      throw new ConflictException({
        statusCode: 409,
        code: "ALREADY_VOIDED",
        message: "Invoice is already voided",
      });
    }

    await this.prisma.runInTransaction(async (tx) => {
      // 1. Create negative payment rows reversing all completed payments
      for (const p of inv.payments) {
        const pAmountPiasters = decimalToPiasters(p.amount);
        if (pAmountPiasters <= 0) continue; // skip already negative rows

        const negPayment = await tx.payment.create({
          data: {
            gymId,
            invoiceId: inv.id,
            shiftId: shift.id,
            method: p.method,
            amount: piastersToDecimal(-pAmountPiasters),
            reference: `Void: ${reason}`,
            receivedById: actorId,
          },
        });

        for (const alloc of p.allocations) {
          const allocAmountPiasters = decimalToPiasters(alloc.amount);
          if (allocAmountPiasters > 0) {
            await tx.paymentAllocation.create({
              data: {
                gymId,
                paymentId: negPayment.id,
                invoiceItemId: alloc.invoiceItemId,
                amount: piastersToDecimal(-allocAmountPiasters),
                coachId: alloc.coachId,
              },
            });
          }
        }

        // If payment was WALLET and had an associated walletTx (internal wallet debit), refund back to member wallet
        if (p.method === "WALLET" && (p as any).walletTx && inv.memberId) {
          const updatedWallet = await tx.wallet.update({
            where: { memberId: inv.memberId },
            data: { balance: { increment: p.amount } },
          });
          await tx.walletTransaction.create({
            data: {
              gymId,
              walletId: updatedWallet.id,
              type: "REFUND",
              amount: p.amount,
              balanceAfter: updatedWallet.balance,
              createdById: actorId,
              note: `Void refund for Invoice #${inv.number}`,
            },
          });
        }
      }

      // 2. Restore product stock & cancel subscriptions
      for (const item of inv.items) {
        if (item.kind === "PRODUCT" && item.productId) {
          await tx.product.update({
            where: { id: item.productId },
            data: { stock: { increment: item.quantity } },
          });
        } else if (item.kind === "SERVICE" && item.coachId) {
          await tx.commissionEntry.updateMany({
            where: { invoiceItemId: item.id },
            data: { allocatedBase: 0 },
          });
          await tx.commissionEntry.updateMany({
            where: { invoiceItemId: item.id, payrollRunId: null },
            data: { status: CommissionEntryStatus.VOID },
          });
        } else if (item.kind === "SUBSCRIPTION") {
          const subs = await tx.subscription.findMany({
            where: { invoiceItemId: item.id },
          });
          await tx.subscription.updateMany({
            where: { invoiceItemId: item.id },
            data: { status: "CANCELLED", cancelledAt: new Date() },
          });
          for (const sub of subs) {
            await this.commissionsService.recomputeAllocation(tx, gymId, sub.id);
            await this.commissionsService.voidUnearned(tx, sub.id);
          }
        }
      }

      // 3. Remove promotion redemption if any
      await tx.promotionRedemption.deleteMany({
        where: { invoiceId: inv.id },
      });

      // 4. Set invoice status to VOID
      await tx.invoice.update({
        where: { id: inv.id },
        data: { status: "VOID", voidedAt: new Date(), note: `Voided: ${reason}` },
      });
    });

    await this.auditService.log({
      gymId,
      actorId,
      action: "INVOICE_VOID",
      entityType: "Invoice",
      entityId: id,
      after: { reason },
    });

    return { success: true };
  }
}
