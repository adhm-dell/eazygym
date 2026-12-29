import {
  Injectable,
  Logger,
  NotFoundException,
  BadRequestException,
  UnprocessableEntityException,
} from "@nestjs/common";
import * as crypto from "crypto";
import { PrismaService } from "../../prisma/prisma.service";
import { InvoicesService } from "../invoices/invoices.service";
import { NotificationsService } from "../notifications/notifications.service";
import { RealtimeGateway } from "../realtime/realtime.gateway";
import { ENV } from "../../config/env";
import {
  NotificationRecipientType,
  OnlinePaymentPurpose,
  OnlinePaymentStatus,
  decimalToPiasters,
  piastersToDecimal,
  type Prisma,
} from "@gym/db";
import type {
  CreateKashierCheckoutDto,
  ToggleAutoRenewDto,
  VerifyKashierPaymentDto,
  KashierCheckoutResponse,
  MemberDashboardSummary,
  OnlinePaymentOrderItem,
} from "@gym/contracts";

interface KashierConfig {
  merchantId: string;
  apiKey: string;
  mode: "test" | "live";
  configured: boolean;
}

@Injectable()
export class OnlinePaymentsService {
  private readonly logger = new Logger(OnlinePaymentsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly invoicesService: InvoicesService,
    private readonly notificationsService: NotificationsService,
    private readonly realtimeGateway: RealtimeGateway
  ) {}

  private async getKashierConfig(gymId: string): Promise<KashierConfig> {
    const gym = await this.prisma.gym.findUnique({
      where: { id: gymId },
      select: {
        kashierMerchantId: true,
        kashierApiKey: true,
        kashierMode: true,
      },
    });
    const merchantId = (
      gym?.kashierMerchantId ||
      ENV.KASHIER_MERCHANT_ID ||
      ""
    ).trim();
    const apiKey = (
      gym?.kashierApiKey ||
      ENV.KASHIER_API_KEY ||
      ENV.KASHIER_SECRET_KEY ||
      ""
    ).trim();
    const mode: "test" | "live" =
      gym?.kashierMode === "live" || ENV.KASHIER_MODE === "live"
        ? "live"
        : "test";

    return {
      merchantId,
      apiKey,
      mode,
      configured: Boolean(merchantId && apiKey),
    };
  }

  private formatMajorAmount(piasters: number): string {
    return (piasters / 100).toFixed(2);
  }

  private generateKashierOrderHash(
    merchantId: string,
    merchantOrderId: string,
    amountMajor: string,
    currency: string,
    apiKey: string
  ): string {
    const path = `/?payment=${merchantId}.${merchantOrderId}.${amountMajor}.${currency}`;
    return crypto.createHmac("sha256", apiKey).update(path).digest("hex");
  }

  private verifyKashierRedirectSignature(
    params: Record<string, unknown>,
    apiKey: string
  ): boolean {
    const receivedSignature = String(params.signature || "").trim();
    if (!receivedSignature || !apiKey) return false;

    const ignoredKeys = new Set(["signature", "mode"]);
    const queryString = Object.keys(params)
      .filter((k) => !ignoredKeys.has(k) && params[k] !== undefined && params[k] !== null && params[k] !== "")
      .map((k) => `${k}=${String(params[k])}`)
      .join("&");

    const computed = crypto
      .createHmac("sha256", apiKey)
      .update(queryString)
      .digest("hex");

    const a = Buffer.from(computed, "utf8");
    const b = Buffer.from(receivedSignature, "utf8");
    if (a.length !== b.length) return false;
    return crypto.timingSafeEqual(a, b);
  }

  private verifyKashierWebhookSignature(
    data: Record<string, unknown>,
    signatureHeader: string | undefined,
    apiKey: string
  ): boolean {
    if (!signatureHeader || !apiKey) return false;
    const signatureKeys = Array.isArray(data.signatureKeys)
      ? data.signatureKeys.map((k) => String(k))
      : [];
    if (signatureKeys.length === 0) return false;

    const sortedKeys = [...signatureKeys].sort();
    const payload = sortedKeys
      .map((k) => `${k}=${data[k] !== undefined && data[k] !== null ? String(data[k]) : ""}`)
      .join("&");

    const computed = crypto
      .createHmac("sha256", apiKey)
      .update(payload)
      .digest("hex");

    const a = Buffer.from(computed, "utf8");
    const b = Buffer.from(signatureHeader.trim(), "utf8");
    if (a.length !== b.length) return false;
    return crypto.timingSafeEqual(a, b);
  }

  private buildKashierCheckoutUrl(opts: {
    config: KashierConfig;
    merchantOrderId: string;
    amountMajor: string;
    currency: string;
    redirectUrl: string;
    webhookUrl: string;
  }): string {
    const hash = this.generateKashierOrderHash(
      opts.config.merchantId,
      opts.merchantOrderId,
      opts.amountMajor,
      opts.currency,
      opts.config.apiKey
    );

    const qs = new URLSearchParams({
      merchantId: opts.config.merchantId,
      orderId: opts.merchantOrderId,
      amount: opts.amountMajor,
      currency: opts.currency,
      hash,
      mode: opts.config.mode,
      merchantRedirect: opts.redirectUrl,
      serverWebhook: opts.webhookUrl,
      allowedMethods: "card,wallet,bank_installments",
      display: "ar",
      failureRedirect: "true",
      redirectMethod: "get",
    });

    return `https://checkout.kashier.io/?${qs.toString()}`;
  }

  private async resolveOnlineActorAndShift(gymId: string): Promise<{
    actorId: string;
    actorRole: string;
    temporaryShiftId: string | null;
  }> {
    const openShift = await this.prisma.shift.findFirst({
      where: { gymId, status: "OPEN" },
      orderBy: { openedAt: "desc" },
      include: { staff: { select: { id: true, role: true } } },
    });

    if (openShift) {
      return {
        actorId: openShift.staff.id,
        actorRole: openShift.staff.role,
        temporaryShiftId: null,
      };
    }

    const systemStaff =
      (await this.prisma.staff.findFirst({
        where: { gymId, role: "GYM_ADMIN", isActive: true },
        select: { id: true, role: true },
      })) ||
      (await this.prisma.staff.findFirst({
        where: { gymId, isActive: true },
        select: { id: true, role: true },
      }));

    if (!systemStaff) {
      throw new UnprocessableEntityException(
        "لا يوجد حساب إدارة نشط لإتمام تسوية الدفع الإلكتروني"
      );
    }

    const tempShift = await this.prisma.shift.create({
      data: {
        gymId,
        staffId: systemStaff.id,
        status: "OPEN",
        openingCash: piastersToDecimal(0),
        note: "بوابة الدفع الإلكتروني - Kashier (تسوية تلقائية)",
      },
      select: { id: true },
    });

    return {
      actorId: systemStaff.id,
      actorRole: systemStaff.role,
      temporaryShiftId: tempShift.id,
    };
  }

  private async closeTemporaryShiftIfNeeded(
    temporaryShiftId: string | null,
    actorId: string
  ) {
    if (!temporaryShiftId) return;
    await this.prisma.shift
      .update({
        where: { id: temporaryShiftId },
        data: {
          status: "CLOSED",
          closedAt: new Date(),
          closedById: actorId,
          expectedCash: piastersToDecimal(0),
          countedCash: piastersToDecimal(0),
          variance: piastersToDecimal(0),
        },
      })
      .catch((err: unknown) => {
        this.logger.warn(
          `Failed to close temporary shift ${temporaryShiftId}: ${err instanceof Error ? err.message : String(err)}`
        );
      });
  }

  async listActiveCoaches(gymId: string) {
    return this.prisma.staff.findMany({
      where: { gymId, role: "COACH", isActive: true },
      orderBy: { name: "asc" },
      select: { id: true, name: true },
    });
  }

  // ---------------------------------------------------------------------------
  // Create Kashier Checkout Order (Renewal / New Subscription / Installment)
  // ---------------------------------------------------------------------------

  async createKashierCheckout(
    gymId: string,
    memberId: string,
    dto: CreateKashierCheckoutDto
  ): Promise<KashierCheckoutResponse> {
    const member = await this.prisma.member.findFirst({
      where: { id: memberId, gymId },
      select: { id: true, name: true, code: true, isBlocked: true },
    });
    if (!member) {
      throw new NotFoundException("العضو غير موجود");
    }
    if (member.isBlocked) {
      throw new UnprocessableEntityException(
        "حسابك موقوف حالياً، يرجى التواصل مع إدارة الجيم"
      );
    }

    const config = await this.getKashierConfig(gymId);
    const currency = "EGP";
    let amountPiasters = 0;
    let planId: string | null = null;
    let subscriptionId: string | null = null;
    let coachId: string | null = null;
    let classSlotIds: string[] = [];
    let planName = "تجديد اشتراك";

    if (dto.purpose === "AI_PLAN") {
      const gym = await this.prisma.gym.findUnique({
        where: { id: gymId },
        select: {
          aiPlansEnabled: true,
          aiPlanPrice: true,
          aiPlanDurationDays: true,
        },
      });
      if (!gym || !gym.aiPlansEnabled) {
        throw new UnprocessableEntityException(
          "اشتراك خطط الذكاء الاصطناعي غير مفعّل حالياً في هذا الجيم"
        );
      }
      amountPiasters = decimalToPiasters(gym.aiPlanPrice);
      if (amountPiasters <= 0) {
        throw new UnprocessableEntityException(
          "لم يقم مدير الجيم بتحديد سعر اشتراك خطط الذكاء الاصطناعي بعد"
        );
      }
      planName = `اشتراك خطط الذكاء الاصطناعي (AI Plans) — ${gym.aiPlanDurationDays} يوم`;
    } else if (dto.purpose === "INSTALLMENT") {
      if (!dto.subscriptionId) {
        throw new BadRequestException("يجب تحديد الاشتراك المطلوب سداد قسطه");
      }
      const sub = await this.prisma.subscription.findFirst({
        where: { id: dto.subscriptionId, gymId, memberId },
        include: {
          plan: true,
          invoiceItem: {
            include: {
              invoice: {
                include: { payments: true },
              },
            },
          },
        },
      });
      if (!sub || !sub.invoiceItem?.invoice) {
        throw new NotFoundException("فاتورة الاشتراك غير موجودة");
      }
      const inv = sub.invoiceItem.invoice;
      const total = decimalToPiasters(inv.total);
      const collected = inv.payments.reduce(
        (sum, p) => sum + decimalToPiasters(p.amount),
        0
      );
      const remaining = Math.max(0, total - collected);
      if (remaining <= 0) {
        throw new UnprocessableEntityException("هذا الاشتراك مسدد بالكامل بالفعل");
      }
      amountPiasters = remaining;
      planId = sub.planId;
      subscriptionId = sub.id;
      planName = `سداد متبقي: ${sub.plan.name}`;
    } else {
      let existingSub: { id: string; planId: string; status: string } | null =
        null;
      if (dto.subscriptionId) {
        existingSub = await this.prisma.subscription.findFirst({
          where: { id: dto.subscriptionId, gymId, memberId },
          select: { id: true, planId: true, status: true },
        });
        if (!existingSub) {
          throw new NotFoundException("الاشتراك المحدد غير موجود");
        }
        if (existingSub.status === "CANCELLED") {
          throw new UnprocessableEntityException("لا يمكن تجديد اشتراك ملغي");
        }
      }

      const targetPlanId = dto.planId || existingSub?.planId;
      if (!targetPlanId) {
        throw new BadRequestException("يرجى اختيار الباقة المطلوب الاشتراك أو التجديد بها");
      }

      const plan = await this.prisma.plan.findFirst({
        where: { id: targetPlanId, gymId, isActive: true },
      });
      if (!plan) {
        throw new NotFoundException("الباقة المختارة غير متاحة حالياً");
      }

      amountPiasters = decimalToPiasters(plan.price);
      if (amountPiasters <= 0) {
        throw new UnprocessableEntityException("سعر الباقة غير صالح للدفع الإلكتروني");
      }

      planId = plan.id;
      subscriptionId = existingSub?.id ?? null;
      planName = plan.name;

      // Optional PT coach validation (manual pick; null => automatic PT rotation queue)
      if (plan.kind === "PT" && dto.coachId) {
        const validCoach = await this.prisma.staff.findFirst({
          where: { id: dto.coachId, gymId, role: "COACH", isActive: true },
          select: { id: true },
        });
        if (!validCoach) {
          throw new NotFoundException("الكابتن المختار غير متاح حالياً");
        }
        coachId = validCoach.id;
      }

      // Class schedule slot enforcement / validation
      if (plan.kind === "CLASS") {
        if (plan.classScheduleId) {
          classSlotIds = [plan.classScheduleId];
        } else if (dto.classSlotIds && dto.classSlotIds.length > 0) {
          const validSlots = await this.prisma.classSchedule.findMany({
            where: {
              id: { in: dto.classSlotIds },
              gymId,
              isActive: true,
            },
            select: { id: true },
          });
          classSlotIds = validSlots.map((s) => s.id);
        }
      }
    }

    const amountMajor = this.formatMajorAmount(amountPiasters);
    const merchantOrderId = `EG-${Date.now()}-${crypto.randomBytes(3).toString("hex").toUpperCase()}`;

    const portalBase = (
      dto.returnOrigin?.trim() || ENV.MEMBER_PORTAL_URL
    ).replace(/\/$/, "");
    const apiBase = ENV.API_PUBLIC_URL.replace(/\/$/, "");
    const redirectUrl = `${portalBase}/payment/callback`;
    const webhookUrl = `${apiBase}/api/v1/online-payments/kashier/webhook`;

    const isSandboxSimulation = !config.configured;
    if (isSandboxSimulation && ENV.NODE_ENV === "production") {
      throw new UnprocessableEntityException(
        "بوابة الدفع Kashier غير مفعّلة بعد لهذا الجيم. يرجى التواصل مع إدارة الجيم."
      );
    }

    const checkoutUrl = config.configured
      ? this.buildKashierCheckoutUrl({
          config,
          merchantOrderId,
          amountMajor,
          currency,
          redirectUrl,
          webhookUrl,
        })
      : `${redirectUrl}?merchantOrderId=${encodeURIComponent(merchantOrderId)}&sandbox=1`;

    const order = await this.prisma.onlinePaymentOrder.create({
      data: {
        gymId,
        memberId,
        planId,
        subscriptionId,
        coachId,
        classSlotIds,
        purpose: dto.purpose as OnlinePaymentPurpose,
        provider: "KASHIER",
        merchantOrderId,
        amount: piastersToDecimal(amountPiasters),
        currency,
        status: OnlinePaymentStatus.PENDING,
        enableAutoRenew: Boolean(dto.enableAutoRenew),
        checkoutUrl,
      },
    });

    return {
      orderId: order.id,
      merchantOrderId: order.merchantOrderId,
      amount: amountPiasters,
      amountMajor,
      currency,
      mode: config.mode,
      isSandboxSimulation,
      checkoutUrl,
      planName,
      purpose: dto.purpose,
      enableAutoRenew: Boolean(dto.enableAutoRenew),
    };
  }

  // ---------------------------------------------------------------------------
  // Settle a Confirmed Paid Order into EazyGym Ledger & Subscription Engine
  // ---------------------------------------------------------------------------

  private async settleConfirmedOrder(
    orderId: string,
    providerTransactionId: string | null,
    rawCallback: Record<string, unknown>
  ) {
    const order = await this.prisma.onlinePaymentOrder.findUnique({
      where: { id: orderId },
      include: {
        gym: {
          select: {
            aiPlanDurationDays: true,
          },
        },
        member: {
          select: {
            id: true,
            name: true,
            code: true,
            aiPlanExpiresAt: true,
          },
        },
        plan: true,
        subscription: {
          include: {
            assignments: { where: { toDate: null } },
            classSlots: true,
            invoiceItem: { select: { invoiceId: true } },
          },
        },
      },
    });

    if (!order) {
      throw new NotFoundException("طلب الدفع غير موجود");
    }

    // Strict idempotency
    if (order.status === "PAID") {
      return order;
    }

    const amountPiasters = decimalToPiasters(order.amount);
    const { actorId, actorRole, temporaryShiftId } =
      await this.resolveOnlineActorAndShift(order.gymId);

    let invoiceId: string | null = null;
    let createdSubscriptionId: string | null = null;

    try {
      if (order.purpose === "AI_PLAN") {
        const durationDays = Math.max(1, order.gym?.aiPlanDurationDays ?? 30);
        const invoice = await this.invoicesService.create(
          order.gymId,
          actorId,
          actorRole,
          {
            memberId: order.memberId,
            items: [
              {
                kind: "SERVICE",
                description: `اشتراك خطط الذكاء الاصطناعي (AI Plans) — ${durationDays} يوم`,
                quantity: 1,
                unitPrice: amountPiasters,
              },
            ],
            payments: [
              {
                method: "CARD",
                amount: amountPiasters,
                reference: `KASHIER:${order.merchantOrderId}`,
              },
            ],
            useWallet: false,
            note: `اشتراك خطط الذكاء الاصطناعي (AI Plans) أونلاين عبر Kashier (${order.merchantOrderId})`,
          },
          `kashier:${order.merchantOrderId}`
        );

        invoiceId = invoice.id;
        const now = new Date();
        const baseDate =
          order.member.aiPlanExpiresAt && order.member.aiPlanExpiresAt > now
            ? order.member.aiPlanExpiresAt
            : now;
        const nextExpiry = new Date(
          baseDate.getTime() + durationDays * 24 * 60 * 60 * 1000
        );

        await this.prisma.member.update({
          where: { id: order.memberId },
          data: { aiPlanExpiresAt: nextExpiry },
        });
      } else if (order.purpose === "INSTALLMENT") {
        const targetInvoiceId = order.subscription?.invoiceItem?.invoiceId;
        if (!targetInvoiceId) {
          throw new UnprocessableEntityException(
            "تعذر العثور على الفاتورة الأصلية لسداد القسط"
          );
        }
        await this.invoicesService.collectPayment(
          order.gymId,
          actorId,
          targetInvoiceId,
          {
            payments: [
              {
                method: "CARD",
                amount: amountPiasters,
                reference: `KASHIER:${order.merchantOrderId}`,
              },
            ],
          }
        );
        invoiceId = targetInvoiceId;
        createdSubscriptionId = order.subscriptionId;

        if (order.enableAutoRenew && order.subscriptionId) {
          await this.prisma.subscription.update({
            where: { id: order.subscriptionId },
            data: {
              autoRenewEnabled: true,
              autoRenewPlanId: order.planId,
              autoRenewUpdatedAt: new Date(),
            },
          });
        }
      } else {
        if (!order.planId || !order.plan) {
          throw new UnprocessableEntityException("الباقة المرتبطة بالطلب غير موجودة");
        }

        const existingCoachId =
          order.coachId ||
          order.subscription?.assignments?.[0]?.coachId ||
          undefined;
        let resolvedClassSlotIds: string[] | undefined;
        if (order.plan.kind === "CLASS") {
          if (order.plan.classScheduleId) {
            resolvedClassSlotIds = [order.plan.classScheduleId];
          } else if (order.classSlotIds && order.classSlotIds.length > 0) {
            resolvedClassSlotIds = order.classSlotIds;
          } else if (order.subscription?.classSlots?.length) {
            resolvedClassSlotIds = order.subscription.classSlots.map(
              (cs) => cs.classScheduleId
            );
          }
        }

        const invoice = await this.invoicesService.create(
          order.gymId,
          actorId,
          actorRole,
          {
            memberId: order.memberId,
            items: [
              {
                kind: "SUBSCRIPTION",
                planId: order.planId,
                quantity: 1,
                subscription: {
                  startDate: new Date().toISOString(),
                  coachId: existingCoachId,
                  classSlotIds: resolvedClassSlotIds,
                },
              },
            ],
            payments: [
              {
                method: "CARD",
                amount: amountPiasters,
                reference: `KASHIER:${order.merchantOrderId}`,
              },
            ],
            useWallet: false,
            note: `دفع وتجديد أونلاين عبر Kashier (${order.merchantOrderId})`,
          },
          `kashier:${order.merchantOrderId}`
        );

        invoiceId = invoice.id;
        const createdSub = await this.prisma.subscription.findFirst({
          where: {
            gymId: order.gymId,
            memberId: order.memberId,
            planId: order.planId,
          },
          orderBy: { createdAt: "desc" },
        });
        createdSubscriptionId = createdSub?.id || null;

        if (createdSub && order.enableAutoRenew) {
          await this.prisma.subscription.update({
            where: { id: createdSub.id },
            data: {
              autoRenewEnabled: true,
              autoRenewPlanId: order.planId,
              autoRenewUpdatedAt: new Date(),
            },
          });
        }
      }
    } finally {
      await this.closeTemporaryShiftIfNeeded(temporaryShiftId, actorId);
    }

    const updatedOrder = await this.prisma.onlinePaymentOrder.update({
      where: { id: order.id },
      data: {
        status: OnlinePaymentStatus.PAID,
        providerTransactionId: providerTransactionId || order.providerTransactionId,
        rawCallback: rawCallback as Prisma.InputJsonValue,
        invoiceId,
        createdSubscriptionId,
        paidAt: new Date(),
        failedReason: null,
      },
      include: {
        plan: { select: { id: true, name: true } },
      },
    });

    const labelForNotif =
      order.purpose === "AI_PLAN"
        ? "اشتراك خطط الذكاء الاصطناعي (AI Plans)"
        : order.plan?.name || "اشتراك";

    await Promise.all([
      this.notificationsService
        .createNotification({
          gymId: order.gymId,
          recipientType: NotificationRecipientType.MEMBER,
          recipientId: order.memberId,
          type:
            order.purpose === "AI_PLAN"
              ? "AI_PLAN_ACTIVATED"
              : "ONLINE_PAYMENT_SUCCESS",
          title:
            order.purpose === "AI_PLAN"
              ? "تم تفعيل اشتراك خطط الذكاء الاصطناعي بنجاح 🤖✨"
              : "تم تأكيد الدفع وتفعيل اشتراكك بنجاح 🎉",
          body:
            order.purpose === "AI_PLAN"
              ? `تم استلام مبلغ ${this.formatMajorAmount(amountPiasters)} ج.م عبر Kashier. افتح قسم «برنامجي» الآن لاستكمال بياناتك وتوليد نظامك التدريبي والغذائي تلقائياً!`
              : `تم استلام مبلغ ${this.formatMajorAmount(amountPiasters)} ج.م عبر Kashier (${labelForNotif})${order.enableAutoRenew ? " مع تفعيل التجديد التلقائي." : "."}`,
          dedupeKey: `online-paid:${order.id}`,
        })
        .catch((err: unknown) => {
          this.logger.warn(
            `Failed to send member payment notification for order ${order.id}: ${err instanceof Error ? err.message : String(err)}`
          );
        }),
      this.notificationsService
        .createNotification({
          gymId: order.gymId,
          recipientType: NotificationRecipientType.ADMIN_BROADCAST,
          recipientId: order.gymId,
          type: "ONLINE_PAYMENT_RECEIVED",
          title: `دفع أونلاين جديد عبر Kashier (${order.member.name})`,
          body: `قام العضو ${order.member.name} (${order.member.code}) بدفع ${this.formatMajorAmount(amountPiasters)} ج.م أونلاين (${labelForNotif}) — رقم الطلب ${order.merchantOrderId}.`,
          dedupeKey: `admin-online-paid:${order.id}`,
        })
        .catch((err: unknown) => {
          this.logger.warn(
            `Failed to send admin payment notification for order ${order.id}: ${err instanceof Error ? err.message : String(err)}`
          );
        }),
    ]);

    this.realtimeGateway.emitMemberUpdate(order.gymId, order.memberId, {
      reason:
        order.purpose === "AI_PLAN"
          ? "AI_PLAN_ACTIVATED"
          : "ONLINE_PAYMENT_SETTLED",
      scopes: ["dashboard", "subscriptions", "program", "wallet", "notifications"],
    });
    this.realtimeGateway.emitStaffUpdate(order.gymId, {
      reason: "ONLINE_PAYMENT_RECEIVED",
      scopes: ["dashboard", "subscriptions", "notifications"],
      memberId: order.memberId,
    });

    return updatedOrder;
  }

  // ---------------------------------------------------------------------------
  // Verify Callback from Member Portal Redirect (or Local Dev Sandbox)
  // ---------------------------------------------------------------------------

  async verifyMemberCallback(
    gymId: string,
    memberId: string,
    dto: VerifyKashierPaymentDto
  ) {
    const order = await this.prisma.onlinePaymentOrder.findFirst({
      where: {
        merchantOrderId: dto.merchantOrderId,
        gymId,
        memberId,
      },
      include: { plan: { select: { id: true, name: true } } },
    });

    if (!order) {
      throw new NotFoundException("طلب الدفع غير موجود");
    }

    if (order.status === "PAID") {
      return {
        status: "PAID",
        order: this.mapOrderToItem(order),
        message: "تم تأكيد الدفع وتفعيل الاشتراك بنجاح!",
      };
    }

    const config = await this.getKashierConfig(gymId);

    // Local development sandbox confirmation when Kashier keys aren't configured yet
    if (!config.configured && dto.simulateSandboxSuccess) {
      if (ENV.NODE_ENV === "production") {
        throw new BadRequestException("محاكاة الدفع غير مسموحة في بيئة الإنتاج");
      }
      const settled = await this.settleConfirmedOrder(
        order.id,
        `SANDBOX-${Date.now()}`,
        { sandbox: true, simulatedAt: new Date().toISOString() }
      );
      return {
        status: "PAID",
        order: this.mapOrderToItem(settled),
        message: "تم محاكاة الدفع عبر Kashier Test Sandbox وتفعيل الاشتراك بنجاح!",
      };
    }

    const paymentStatus = String(dto.paymentStatus || "").toUpperCase();
    if (paymentStatus === "FAILED" || paymentStatus === "CANCELLED") {
      const updated = await this.prisma.onlinePaymentOrder.update({
        where: { id: order.id },
        data: {
          status:
            paymentStatus === "CANCELLED"
              ? OnlinePaymentStatus.CANCELLED
              : OnlinePaymentStatus.FAILED,
          failedReason: `Kashier status: ${paymentStatus}`,
          rawCallback: (dto.rawParams || {
            paymentStatus,
          }) as Prisma.InputJsonValue,
        },
        include: { plan: { select: { id: true, name: true } } },
      });
      return {
        status: updated.status,
        order: this.mapOrderToItem(updated),
        message: "لم تكتمل عملية الدفع عبر Kashier. يمكنك المحاولة مرة أخرى.",
      };
    }

    if (paymentStatus === "SUCCESS" || paymentStatus === "CAPTURED") {
      if (config.configured) {
        const paramsToVerify: Record<string, unknown> = dto.rawParams || {
          paymentStatus: dto.paymentStatus,
          merchantOrderId: dto.merchantOrderId,
          transactionId: dto.transactionId,
          amount: dto.amount,
          currency: dto.currency,
          signature: dto.signature,
        };
        const validSig = this.verifyKashierRedirectSignature(
          paramsToVerify,
          config.apiKey
        );
        if (!validSig) {
          throw new BadRequestException(
            "فشل التحقق من توقيع بوابة الدفع Kashier. يرجى الانتظار لتأكيد الـ Webhook أو التواصل مع الإدارة."
          );
        }
      }

      const settled = await this.settleConfirmedOrder(
        order.id,
        dto.transactionId || null,
        (dto.rawParams || { paymentStatus }) as Record<string, unknown>
      );
      return {
        status: "PAID",
        order: this.mapOrderToItem(settled),
        message: "تم تأكيد الدفع عبر Kashier وتجديد اشتراكك تلقائياً!",
      };
    }

    return {
      status: order.status,
      order: this.mapOrderToItem(order),
      message: "طلب الدفع لا يزال قيد الانتظار.",
    };
  }

  // ---------------------------------------------------------------------------
  // Public Kashier Server-to-Server Webhook Handler
  // ---------------------------------------------------------------------------

  async handleKashierWebhook(
    payload: Record<string, unknown>,
    signatureHeader?: string
  ) {
    const data =
      payload && typeof payload.data === "object" && payload.data !== null
        ? (payload.data as Record<string, unknown>)
        : payload;

    const merchantOrderId = String(
      data?.merchantOrderId || data?.orderId || ""
    ).trim();
    if (!merchantOrderId) {
      throw new BadRequestException("Missing merchantOrderId in Kashier webhook");
    }

    const order = await this.prisma.onlinePaymentOrder.findUnique({
      where: { merchantOrderId },
    });
    if (!order) {
      this.logger.warn(`Kashier webhook for unknown order ${merchantOrderId}`);
      return { received: true, ignored: true };
    }

    const config = await this.getKashierConfig(order.gymId);
    if (config.configured) {
      const valid = this.verifyKashierWebhookSignature(
        data,
        signatureHeader,
        config.apiKey
      );
      if (!valid) {
        this.logger.error(`Invalid Kashier webhook signature for ${merchantOrderId}`);
        throw new BadRequestException("Invalid Kashier webhook signature");
      }
    }

    const status = String(
      data?.status || data?.paymentStatus || ""
    ).toUpperCase();
    const txId = String(
      data?.transactionId || data?.kashierOrderId || ""
    ).trim() || null;

    if (status === "SUCCESS" || status === "CAPTURED") {
      await this.settleConfirmedOrder(order.id, txId, data);
      return { received: true, settled: true };
    }

    if (status === "FAILED" || status === "CANCELLED") {
      await this.prisma.onlinePaymentOrder.update({
        where: { id: order.id },
        data: {
          status:
            status === "CANCELLED"
              ? OnlinePaymentStatus.CANCELLED
              : OnlinePaymentStatus.FAILED,
          failedReason: `Webhook status: ${status}`,
          rawCallback: data as Prisma.InputJsonValue,
        },
      });
    }

    return { received: true, status };
  }

  // ---------------------------------------------------------------------------
  // Auto-Renew Toggle & Hourly Auto-Renew Notification Engine
  // ---------------------------------------------------------------------------

  async toggleAutoRenew(
    gymId: string,
    memberId: string,
    subscriptionId: string,
    dto: ToggleAutoRenewDto
  ) {
    const sub = await this.prisma.subscription.findFirst({
      where: { id: subscriptionId, gymId, memberId },
      include: { plan: { select: { id: true, name: true } } },
    });
    if (!sub) {
      throw new NotFoundException("الاشتراك غير موجود");
    }
    if (sub.status === "CANCELLED") {
      throw new UnprocessableEntityException(
        "لا يمكن تفعيل التجديد التلقائي لاشتراك ملغي"
      );
    }

    let nextPlanId = dto.planId || sub.planId;
    if (dto.planId) {
      const targetPlan = await this.prisma.plan.findFirst({
        where: { id: dto.planId, gymId, isActive: true },
        select: { id: true },
      });
      if (!targetPlan) {
        throw new NotFoundException("الباقة المحددة للتجديد غير متاحة");
      }
      nextPlanId = targetPlan.id;
    }

    const updated = await this.prisma.subscription.update({
      where: { id: sub.id },
      data: {
        autoRenewEnabled: dto.enabled,
        autoRenewPlanId: dto.enabled ? nextPlanId : null,
        autoRenewUpdatedAt: new Date(),
      },
      select: {
        id: true,
        planId: true,
        autoRenewEnabled: true,
        autoRenewPlanId: true,
        autoRenewUpdatedAt: true,
      },
    });

    return {
      ...updated,
      message: dto.enabled
        ? `تم تفعيل التجديد التلقائي لاشتراك "${sub.plan.name}" بنجاح`
        : `تم إيقاف التجديد التلقائي لاشتراك "${sub.plan.name}"`,
    };
  }

  async processDueAutoRenewals() {
    const now = new Date();
    const in24Hours = new Date(now.getTime() + 24 * 60 * 60 * 1000);
    const yesterday = new Date(now.getTime() - 24 * 60 * 60 * 1000);

    const dueSubs = await this.prisma.subscription.findMany({
      where: {
        status: "ACTIVE",
        autoRenewEnabled: true,
        endDate: { gte: now, lte: in24Hours },
      },
      include: {
        plan: true,
        member: { select: { id: true, name: true, isBlocked: true } },
      },
    });

    let prepared = 0;
    for (const sub of dueSubs) {
      if (sub.member.isBlocked) continue;

      // Skip if member already has an upcoming chained subscription in same bucket
      const upcomingExists = await this.prisma.subscription.findFirst({
        where: {
          gymId: sub.gymId,
          memberId: sub.memberId,
          kind: sub.kind,
          status: "ACTIVE",
          startDate: { gt: now },
        },
        select: { id: true },
      });
      if (upcomingExists) continue;

      // Skip if we already generated a renewal order in the last 24h
      const recentOrder = await this.prisma.onlinePaymentOrder.findFirst({
        where: {
          gymId: sub.gymId,
          memberId: sub.memberId,
          subscriptionId: sub.id,
          createdAt: { gte: yesterday },
          status: { in: ["PENDING", "PAID"] },
        },
        select: { id: true },
      });
      if (recentOrder) continue;

      try {
        const checkout = await this.createKashierCheckout(
          sub.gymId,
          sub.memberId,
          {
            purpose: "RENEWAL",
            subscriptionId: sub.id,
            planId: sub.autoRenewPlanId || sub.planId,
            classSlotIds: [],
            enableAutoRenew: true,
          }
        );

        await this.notificationsService.createNotification({
          gymId: sub.gymId,
          recipientType: NotificationRecipientType.MEMBER,
          recipientId: sub.memberId,
          type: "AUTO_RENEW_PAYMENT_READY",
          title: "تجديد اشتراكك التلقائي جاهز للدفع ⚡",
          body: `اشتراكك "${sub.plan.name}" سينتهي خلال 24 ساعة. تم تجهيز رابط الدفع الآمن عبر Kashier بمبلغ ${checkout.amountMajor} ج.م — افتح قسم «اشتراكاتي» لإتمام التجديد بضغطة واحدة.`,
          dedupeKey: `auto-renew:${sub.id}:${now.toISOString().slice(0, 10)}`,
        });
        prepared += 1;
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : String(err);
        this.logger.warn(
          `Auto-renew prep skipped for sub ${sub.id}: ${msg}`
        );
      }
    }

    return { prepared };
  }

  // ---------------------------------------------------------------------------
  // Member Informative Dashboard Summary (Attendance + Kashier + Auto-Renew)
  // ---------------------------------------------------------------------------

  private mapOrderToItem(o: {
    id: string;
    merchantOrderId: string;
    provider: string;
    purpose: OnlinePaymentPurpose;
    amount: Prisma.Decimal | number | string;
    currency: string;
    status: OnlinePaymentStatus;
    enableAutoRenew: boolean;
    checkoutUrl: string | null;
    planId: string | null;
    plan?: { name: string } | null;
    subscriptionId: string | null;
    invoiceId: string | null;
    createdSubscriptionId: string | null;
    paidAt: Date | null;
    failedReason: string | null;
    createdAt: Date;
  }): OnlinePaymentOrderItem {
    return {
      id: o.id,
      merchantOrderId: o.merchantOrderId,
      provider: o.provider,
      purpose: o.purpose,
      amount: decimalToPiasters(o.amount),
      currency: o.currency,
      status: o.status,
      enableAutoRenew: o.enableAutoRenew,
      checkoutUrl: o.checkoutUrl,
      planId: o.planId,
      planName:
        o.plan?.name ||
        (o.purpose === "AI_PLAN"
          ? "اشتراك خطط الذكاء الاصطناعي (AI Plans)"
          : null),
      subscriptionId: o.subscriptionId,
      invoiceId: o.invoiceId,
      createdSubscriptionId: o.createdSubscriptionId,
      paidAt: o.paidAt ? o.paidAt.toISOString() : null,
      failedReason: o.failedReason,
      createdAt: o.createdAt.toISOString(),
    };
  }

  async getMemberDashboardSummary(
    gymId: string,
    memberId: string
  ): Promise<MemberDashboardSummary> {
    const now = new Date();
    const startOfToday = new Date(now);
    startOfToday.setHours(0, 0, 0, 0);
    const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);
    const thirtyDaysAgo = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);

    const [
      kashierConfig,
      gymAiConfig,
      memberAiInfo,
      aiUsedToday,
      visitsThisMonth,
      visitsLast30Days,
      totalVisits,
      recentCheckIns,
      activeSubs,
      orders,
    ] = await Promise.all([
      this.getKashierConfig(gymId),
      this.prisma.gym.findUnique({
        where: { id: gymId },
        select: {
          aiPlansEnabled: true,
          aiPlanPrice: true,
          aiPlanDurationDays: true,
          aiPlanDailyLimit: true,
        },
      }),
      this.prisma.member.findFirst({
        where: { id: memberId, gymId },
        select: { aiPlanExpiresAt: true },
      }),
      this.prisma.memberAiUsageLog.count({
        where: {
          gymId,
          memberId,
          createdAt: { gte: startOfToday },
        },
      }),
      this.prisma.accessLog.count({
        where: {
          gymId,
          memberId,
          allowed: true,
          scannedAt: { gte: startOfMonth },
        },
      }),
      this.prisma.accessLog.count({
        where: {
          gymId,
          memberId,
          allowed: true,
          scannedAt: { gte: thirtyDaysAgo },
        },
      }),
      this.prisma.accessLog.count({
        where: { gymId, memberId, allowed: true },
      }),
      this.prisma.accessLog.findMany({
        where: { gymId, memberId },
        orderBy: { scannedAt: "desc" },
        take: 8,
        select: {
          id: true,
          scannedAt: true,
          reason: true,
          allowed: true,
        },
      }),
      this.prisma.subscription.findMany({
        where: {
          gymId,
          memberId,
          status: { in: ["ACTIVE", "FROZEN"] },
        },
        orderBy: { endDate: "desc" },
        select: {
          id: true,
          planId: true,
          autoRenewEnabled: true,
          autoRenewPlanId: true,
          endDate: true,
          plan: { select: { name: true } },
        },
      }),
      this.prisma.onlinePaymentOrder.findMany({
        where: { gymId, memberId },
        orderBy: { createdAt: "desc" },
        take: 15,
        include: { plan: { select: { name: true } } },
      }),
    ]);

    const aiExpiresAt = memberAiInfo?.aiPlanExpiresAt ?? null;
    const hasActiveAiSub = Boolean(aiExpiresAt && aiExpiresAt > now);
    const aiDaysLeft =
      aiExpiresAt && aiExpiresAt > now
        ? Math.max(
            1,
            Math.ceil((aiExpiresAt.getTime() - now.getTime()) / (1000 * 60 * 60 * 24))
          )
        : 0;

    const aiDailyLimit = gymAiConfig?.aiPlanDailyLimit ?? 4;
    const aiRemainingToday =
      aiDailyLimit > 0 ? Math.max(0, aiDailyLimit - aiUsedToday) : null;

    return {
      kashier: {
        configured: kashierConfig.configured,
        mode: kashierConfig.mode,
        sandboxSimulationAllowed:
          !kashierConfig.configured && ENV.NODE_ENV !== "production",
      },
      aiSubscription: {
        enabledByGym: Boolean(gymAiConfig?.aiPlansEnabled),
        price: decimalToPiasters(gymAiConfig?.aiPlanPrice ?? 300),
        durationDays: gymAiConfig?.aiPlanDurationDays ?? 30,
        dailyLimit: aiDailyLimit,
        usedToday: aiUsedToday,
        remainingToday: aiRemainingToday,
        hasActiveSubscription: hasActiveAiSub,
        expiresAt: aiExpiresAt ? aiExpiresAt.toISOString() : null,
        daysLeft: aiDaysLeft,
      },
      attendance: {
        visitsThisMonth,
        visitsLast30Days,
        totalVisits,
        lastCheckInAt:
          recentCheckIns.find((c) => c.allowed)?.scannedAt.toISOString() ||
          null,
        recentCheckIns: recentCheckIns.map((c) => ({
          id: c.id,
          scannedAt: c.scannedAt.toISOString(),
          reason: c.reason,
          allowed: c.allowed,
        })),
      },
      autoRenew: {
        enabledCount: activeSubs.filter((s) => s.autoRenewEnabled).length,
        subscriptions: activeSubs.map((s) => ({
          subscriptionId: s.id,
          planId: s.planId,
          planName: s.plan.name,
          autoRenewEnabled: s.autoRenewEnabled,
          autoRenewPlanId: s.autoRenewPlanId,
          endDate: s.endDate.toISOString(),
        })),
      },
      onlineOrders: orders.map((o) => this.mapOrderToItem(o)),
    };
  }
}
