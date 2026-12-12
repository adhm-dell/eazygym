import {
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { PrismaService } from "../../prisma/prisma.service";
import { SubscriptionsService } from "../subscriptions/subscriptions.service";
import { NotificationsService } from "../notifications/notifications.service";
import { NotificationRecipientType } from "@gym/db";
import { evaluateAccess, evaluateSubscription, type AccessDecision } from "@gym/domain";
import { extractMemberPhoto } from "../members/members.service";

interface DebounceEntry {
  timestamp: number;
  response: any;
}

@Injectable()
export class AccessService {
  private readonly debounceMap = new Map<string, DebounceEntry>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly subscriptionsService: SubscriptionsService,
    private readonly notificationsService: NotificationsService
  ) {}

  async scan(
    gymId: string,
    actorId: string,
    query: string,
    customNow?: Date,
    selectedSubscriptionId?: string,
    confirmDuplicate?: boolean
  ) {
    const now = customNow || new Date();

    // 1. Resolve member (by code, prefix, phone, or id)
    const member = await this.prisma.member.findFirst({
      where: {
        gymId,
        OR: [
          { code: { equals: query, mode: "insensitive" } },
          { code: { startsWith: query, mode: "insensitive" } },
          { phone: query },
          { phone: { endsWith: query } },
          { id: query },
        ],
      },
      include: {
        wallet: true,
        invoices: {
          where: { status: "OPEN" },
          include: {
            payments: true,
          },
        },
      },
    });

    if (!member) {
      await this.prisma.accessLog.create({
        data: {
          gymId,
          memberId: null,
          subscriptionId: null,
          allowed: false,
          reason: "MEMBER_NOT_FOUND",
          scannedAt: now,
          scannedById: actorId,
        },
      });

      throw new NotFoundException({
        statusCode: 404,
        code: "MEMBER_NOT_FOUND",
        message: `Member '${query}' not found`,
      });
    }

    // 2. Debounce check & check previous scans today for this member
    const startOfDay = new Date(now);
    startOfDay.setHours(0, 0, 0, 0);
    const endOfDay = new Date(now);
    endOfDay.setHours(23, 59, 59, 999);

    const todayPreviousLogs = await this.prisma.accessLog.findMany({
      where: {
        gymId,
        memberId: member.id,
        scannedAt: {
          gte: startOfDay,
          lte: endOfDay,
        },
      },
      orderBy: { scannedAt: "desc" },
    });

    const todayAllowedLogs = todayPreviousLogs.filter((l) => l.allowed);
    const hasPreviousEntryToday = todayAllowedLogs.length > 0;
    const previousScansTodayCount = todayPreviousLogs.length;
    const hasPreviousScanToday = previousScansTodayCount > 0;
    const latestLog = todayAllowedLogs[0] || todayPreviousLogs[0];
    const lastScanTimeToday = latestLog ? latestLog.scannedAt.toISOString() : null;
    const lastScanAllowedToday = todayPreviousLogs[0]?.allowed ?? null;

    const debounceKey = `${gymId}_${member.id}`;
    const cached = this.debounceMap.get(debounceKey);
    if (!selectedSubscriptionId && !confirmDuplicate && cached && now.getTime() - cached.timestamp < 10000) {
      return {
        ...cached.response,
        duplicate: true,
        hasPreviousScanToday,
        scansCountToday: previousScansTodayCount,
        lastScanTimeToday,
        lastScanAllowedToday,
      };
    }

    // Calculate member finances
    let remainingDebt = 0;
    if (member.invoices) {
      for (const inv of member.invoices) {
        const totalPiasters = Math.round(Number(inv.total) * 100);
        const paidPiasters = inv.payments.reduce((sum, p) => sum + Math.round(Number(p.amount) * 100), 0);
        remainingDebt += Math.max(0, totalPiasters - paidPiasters);
      }
    }
    const walletBalance = member.wallet?.balance ?? 0;

    // 3. Load gym settings
    const gym = await this.prisma.gym.findUnique({
      where: { id: gymId },
    });

    const timeZone = gym?.timezone || "Africa/Cairo";
    const classEntryMode = (gym?.classEntryMode as any) || "RECEPTION_STARTS";
    const classEarlyMinutes = gym?.classCheckinEarlyMinutes ?? 15;
    const expiringSoonDays = 7;

    const accessOpts = {
      timeZone,
      classEntryMode,
      classEarlyMinutes,
      expiringSoonDays,
    };

    // 4. Build access input & evaluate all subscriptions
    const accessSubs = await this.subscriptionsService.buildAccessInput(
      gymId,
      member.id,
      now
    );

    const allMemberSubs = await this.prisma.subscription.findMany({
      where: { memberId: member.id, gymId },
      include: {
        plan: true,
        classSlots: {
          include: {
            classSchedule: {
              include: { coach: true },
            },
          },
        },
        assignments: {
          where: { toDate: null },
          include: { coach: true },
        },
      },
      orderBy: { createdAt: "desc" },
    });

    const evaluatedSubs = accessSubs.map((s) => ({
      s,
      status: evaluateSubscription(s, now, accessOpts),
    }));

    const activeList = evaluatedSubs.filter((e) => e.status === "ACTIVE");

    const activeSubsSummary = activeList.map((item) => {
      const subRow = allMemberSubs.find((s) => s.id === item.s.id);
      const classSlot = subRow?.classSlots[0]?.classSchedule;
      const coach = subRow?.assignments[0]?.coach || classSlot?.coach;
      const daysLeft = Math.max(0, Math.ceil((item.s.endDate.getTime() - now.getTime()) / 86_400_000));
      return {
        id: item.s.id,
        kind: item.s.kind,
        planName: subRow?.plan?.name || item.s.kind,
        daysLeft,
        sessionsLeft: item.s.sessionsLeft,
        totalSessions: subRow?.totalSessions,
        usedSessions: subRow?.usedSessions,
        className: classSlot?.name,
        classTime: classSlot ? `${classSlot.startTime} - ${classSlot.endTime}` : undefined,
        coachName: coach?.name,
      };
    });

    // Detect expired / depleted / overdue subscriptions (e.g. member has ACTIVE Gym sub,
    // but their PT or Class subscription has EXPIRED or ran out of sessions).
    // Only warn per kind if the member does NOT currently have another ACTIVE subscription of that same kind.
    // Note: pure PT subscriptions with grantsFloorAccess=false return NO_FLOOR_ACCESS while valid/active.
    const activeKinds = new Set(
      evaluatedSubs
        .filter(
          (e) =>
            e.status === "ACTIVE" ||
            (e.s.kind === "PT" && e.status === "NO_FLOOR_ACCESS")
        )
        .map((e) => e.s.kind)
    );
    const WARNING_STATUSES = new Set([
      "EXPIRED",
      "NO_SESSIONS_LEFT",
      "PAYMENT_OVERDUE",
      "PENDING_PAYMENT",
    ]);

    const latestWarningByKind = new Map<string, any>();
    for (const item of evaluatedSubs) {
      if (!WARNING_STATUSES.has(item.status)) continue;
      if (activeKinds.has(item.s.kind)) continue;
      if (latestWarningByKind.has(item.s.kind)) continue; // allMemberSubs / accessSubs ordered desc by createdAt

      const subRow = allMemberSubs.find((s) => s.id === item.s.id);
      if (!subRow) continue;
      const classSlot = subRow.classSlots[0]?.classSchedule;
      const coach = subRow.assignments[0]?.coach || classSlot?.coach || null;
      const daysSinceExpired =
        item.status === "EXPIRED"
          ? Math.max(0, Math.floor((now.getTime() - item.s.endDate.getTime()) / 86_400_000))
          : 0;
      const kindLabelAr =
        item.s.kind === "PT"
          ? "التدريب الشخصي (PT)"
          : item.s.kind === "CLASS"
          ? "الكلاس الجماعي"
          : "الجيم";
      const endDateAr = subRow.endDate.toLocaleDateString("ar-EG");

      let message = "";
      if (item.status === "EXPIRED") {
        message = `انتهى اشتراك ${kindLabelAr} (${subRow.plan.name}) بتاريخ ${endDateAr}${coach ? ` · كابتن ${coach.name}` : ""}`;
      } else if (item.status === "NO_SESSIONS_LEFT") {
        message = `نفدت جميع جلسات ${kindLabelAr} (${subRow.plan.name}: ${subRow.usedSessions}/${subRow.totalSessions})${coach ? ` · كابتن ${coach.name}` : ""}`;
      } else if (item.status === "PAYMENT_OVERDUE") {
        message = `اشتراك ${kindLabelAr} (${subRow.plan.name}) متأخر السداد${coach ? ` · كابتن ${coach.name}` : ""}`;
      } else {
        message = `اشتراك ${kindLabelAr} (${subRow.plan.name}) بانتظار استكمال الدفعة المقدمة`;
      }

      latestWarningByKind.set(item.s.kind, {
        subscriptionId: subRow.id,
        kind: item.s.kind,
        status: item.status,
        planName: subRow.plan.name,
        endDate: subRow.endDate.toISOString(),
        daysSinceExpired,
        totalSessions: subRow.totalSessions,
        usedSessions: subRow.usedSessions,
        coachId: coach?.id || null,
        coachName: coach?.name || null,
        className: classSlot?.name || null,
        message,
      });
    }

    const subscriptionWarnings = Array.from(latestWarningByKind.values());

    // If specific subscription selected by receptionist
    let subsToEvaluate = accessSubs;
    if (selectedSubscriptionId) {
      const target = accessSubs.filter((s) => s.id === selectedSubscriptionId);
      if (target.length > 0) {
        subsToEvaluate = target;
      }
    }

    const decision: AccessDecision = evaluateAccess(
      {
        isBlocked: member.isBlocked,
        subscriptions: subsToEvaluate,
      },
      now,
      accessOpts
    );

    // 5. Decrement session if GYM subscription has session limit
    let activeSubRow = decision.subscriptionId
      ? allMemberSubs.find((s) => s.id === decision.subscriptionId)
      : null;

    if (!activeSubRow && decision.subscriptionId) {
      activeSubRow = await this.prisma.subscription.findUnique({
        where: { id: decision.subscriptionId },
        include: {
          plan: true,
          classSlots: {
            include: {
              classSchedule: {
                include: { coach: true },
              },
            },
          },
          assignments: {
            where: { toDate: null },
            include: { coach: true },
          },
        },
      });
    }

    // 4b. If member has already entered today and receptionist hasn't confirmed yet:
    // Do NOT write to AccessLog and do NOT decrement sessions. Return duplicate confirmation request!
    if (decision.allowed && hasPreviousEntryToday && !confirmDuplicate) {
      const chosenClassSlot = activeSubRow?.classSlots[0]?.classSchedule;
      const chosenCoach = activeSubRow?.assignments[0]?.coach || chosenClassSlot?.coach;
      const sessionsLeft =
        activeSubRow?.totalSessions !== null && activeSubRow?.totalSessions !== undefined
          ? Math.max(0, activeSubRow.totalSessions - activeSubRow.usedSessions)
          : null;

      return {
        requiresDuplicateConfirmation: true,
        allowed: decision.allowed,
        reason: decision.reason,
        member: {
          id: member.id,
          code: member.code,
          name: member.name,
          phone: member.phone,
          photoUrl: extractMemberPhoto(member.notes).photoUrl,
          isBlocked: member.isBlocked,
          blockedReason: member.blockedReason,
          remainingDebt,
          walletBalance,
        },
        subscription: activeSubRow
          ? {
              id: activeSubRow.id,
              kind: activeSubRow.kind,
              planName: activeSubRow.plan.name,
              startDate: activeSubRow.startDate.toISOString(),
              endDate: activeSubRow.endDate.toISOString(),
              daysLeft: decision.daysLeft,
              sessionsLeft,
              totalSessions: activeSubRow.totalSessions,
              usedSessions: activeSubRow.usedSessions,
              coachName: chosenCoach?.name,
              className: chosenClassSlot?.name,
              classTime: chosenClassSlot ? `${chosenClassSlot.startTime} - ${chosenClassSlot.endTime}` : undefined,
            }
          : undefined,
        planName: activeSubRow?.plan?.name,
        planKind: activeSubRow?.kind,
        daysLeft: decision.daysLeft,
        sessionsLeft,
        totalSessions: activeSubRow?.totalSessions,
        coachName: chosenCoach?.name,
        className: chosenClassSlot?.name,
        classTime: chosenClassSlot ? `${chosenClassSlot.startTime} - ${chosenClassSlot.endTime}` : undefined,
        expiringSoon: decision.expiringSoon ?? false,
        nextAction: "NONE",
        hasMultipleSubscriptions: activeSubsSummary.length > 1,
        activeSubscriptions: activeSubsSummary,
        subscriptionWarnings,
        hasPreviousScanToday: true,
        scansCountToday: todayAllowedLogs.length,
        lastScanTimeToday,
      };
    }

    if (
      decision.allowed &&
      activeSubRow &&
      activeSubRow.kind === "GYM" &&
      activeSubRow.totalSessions !== null
    ) {
      await this.prisma.subscription.update({
        where: { id: activeSubRow.id },
        data: { usedSessions: activeSubRow.usedSessions + 1 },
      });
    }

    // 6. Write AccessLog
    await this.prisma.accessLog.create({
      data: {
        gymId,
        memberId: member.id,
        subscriptionId: decision.subscriptionId || null,
        allowed: decision.allowed,
        reason: decision.reason,
        scannedAt: now,
        scannedById: actorId,
      },
    });

    // 6b. Dispatch deduplicated notifications (once per day per subscription warning)
    // to Coach, Member, Receptionist, and Admin whenever an expired / depleted / overdue
    // subscription (especially PT / Class while Gym is active) is detected at check-in.
    if (subscriptionWarnings.length > 0) {
      const todayKey = now.toISOString().slice(0, 10);
      for (const warn of subscriptionWarnings) {
        const isPt = warn.kind === "PT";
        const kindLabelAr =
          warn.kind === "PT"
            ? "البرايفت (PT)"
            : warn.kind === "CLASS"
            ? "الكلاس الجماعي"
            : "الجيم";
        const notifType = isPt ? "PT_SUBSCRIPTION_EXPIRED" : "SUBSCRIPTION_EXPIRED";
        const statusTitleAr =
          warn.status === "NO_SESSIONS_LEFT"
            ? `نفاد جلسات اشتراك ${kindLabelAr}`
            : warn.status === "PAYMENT_OVERDUE"
            ? `تأخر سداد اشتراك ${kindLabelAr}`
            : `انتهاء اشتراك ${kindLabelAr}`;

        // 1. Notify assigned Coach (PT or Class coach)
        if (warn.coachId) {
          await this.notificationsService
            .createNotification({
              gymId,
              recipientType: NotificationRecipientType.STAFF,
              recipientId: warn.coachId,
              type: notifType,
              title: `تنبيه: ${statusTitleAr} للمتدرب ${member.name}`,
              body: `سجّل العضو ${member.name} (كود: ${member.code}) دخولاً للصالة الآن، ولكن ${warn.message}. يرجى متابعته لتجديد الاشتراك.`,
              dedupeKey: `scan-warn:coach:${warn.coachId}:${warn.subscriptionId}:${warn.status}:${todayKey}`,
            })
            .catch(() => {});
        }

        // 2. Notify the Member (visible in Member Portal)
        await this.notificationsService
          .createNotification({
            gymId,
            recipientType: NotificationRecipientType.MEMBER,
            recipientId: member.id,
            type: notifType,
            title: `تنبيه: ${statusTitleAr}`,
            body: `مرحباً ${member.name}، نود تنبيهك بأن ${warn.message}. يمكنك تجديد الاشتراك من الاستقبال في أي وقت.`,
            dedupeKey: `scan-warn:member:${member.id}:${warn.subscriptionId}:${warn.status}:${todayKey}`,
          })
          .catch(() => {});

        // 3. Notify Receptionist (current scanner) & Admin broadcast
        if (actorId) {
          await this.notificationsService
            .createNotification({
              gymId,
              recipientType: NotificationRecipientType.STAFF,
              recipientId: actorId,
              type: notifType,
              title: `تنبيه استقبال: ${statusTitleAr} — ${member.name}`,
              body: `العضو ${member.name} (كود: ${member.code}) — ${warn.message}. يرجى تذكير العضو بالتجديد.`,
              dedupeKey: `scan-warn:staff:${actorId}:${warn.subscriptionId}:${warn.status}:${todayKey}`,
            })
            .catch(() => {});
        }

        await this.notificationsService
          .createNotification({
            gymId,
            recipientType: NotificationRecipientType.ADMIN_BROADCAST,
            recipientId: "ADMIN",
            type: notifType,
            title: `تنبيه: ${statusTitleAr} — ${member.name}`,
            body: `العضو ${member.name} (كود: ${member.code}) سجل دخولاً ولديه ${warn.message}.`,
            dedupeKey: `scan-warn:admin:${warn.subscriptionId}:${warn.status}:${todayKey}`,
          })
          .catch(() => {});
      }
    }

    // 7. Resolve nextAction
    let nextAction: "SELL" | "COLLECT_BALANCE" | "UNFREEZE" | "RENEW" | "START_CLASS" | "NONE" = "NONE";
    if (decision.allowed) {
      nextAction = decision.expiringSoon ? "RENEW" : "NONE";
    } else {
      switch (decision.reason) {
        case "FROZEN":
          nextAction = "UNFREEZE";
          break;
        case "PAYMENT_OVERDUE":
        case "PENDING_PAYMENT":
          nextAction = "COLLECT_BALANCE";
          break;
        case "NO_SUBSCRIPTION":
        case "EXPIRED":
        case "PT_EXPIRED":
        case "NO_SESSIONS_LEFT":
          nextAction = "SELL";
          break;
        case "CLASS_NOT_STARTED":
          nextAction = "START_CLASS";
          break;
        default:
          nextAction = "NONE";
      }
    }

    const chosenClassSlot = activeSubRow?.classSlots[0]?.classSchedule;
    const chosenCoach = activeSubRow?.assignments[0]?.coach || chosenClassSlot?.coach;
    const sessionsLeft =
      activeSubRow?.totalSessions !== null && activeSubRow?.totalSessions !== undefined
        ? Math.max(0, activeSubRow.totalSessions - activeSubRow.usedSessions)
        : null;

    const response = {
      allowed: decision.allowed,
      reason: decision.reason,
      member: {
        id: member.id,
        code: member.code,
        name: member.name,
        phone: member.phone,
        photoUrl: extractMemberPhoto(member.notes).photoUrl,
        isBlocked: member.isBlocked,
        blockedReason: member.blockedReason,
        remainingDebt,
        walletBalance,
      },
      subscription: activeSubRow
        ? {
            id: activeSubRow.id,
            kind: activeSubRow.kind,
            planName: activeSubRow.plan.name,
            startDate: activeSubRow.startDate.toISOString(),
            endDate: activeSubRow.endDate.toISOString(),
            daysLeft: decision.daysLeft,
            sessionsLeft,
            totalSessions: activeSubRow.totalSessions,
            usedSessions: activeSubRow.usedSessions,
            coachName: chosenCoach?.name,
            className: chosenClassSlot?.name,
            classTime: chosenClassSlot ? `${chosenClassSlot.startTime} - ${chosenClassSlot.endTime}` : undefined,
          }
        : undefined,
      planName: activeSubRow?.plan?.name,
      planKind: activeSubRow?.kind,
      daysLeft: decision.daysLeft,
      sessionsLeft,
      totalSessions: activeSubRow?.totalSessions,
      coachName: chosenCoach?.name,
      className: chosenClassSlot?.name,
      classTime: chosenClassSlot ? `${chosenClassSlot.startTime} - ${chosenClassSlot.endTime}` : undefined,
      expiringSoon: decision.expiringSoon ?? false,
      nextAction,
      hasMultipleSubscriptions: activeSubsSummary.length > 1,
      activeSubscriptions: activeSubsSummary,
      subscriptionWarnings,
      hasPreviousScanToday,
      scansCountToday: previousScansTodayCount,
      lastScanTimeToday,
      lastScanAllowedToday,
    };

    this.debounceMap.set(debounceKey, {
      timestamp: now.getTime(),
      response,
    });

    return response;
  }

  async getRecentLogs(gymId: string, limit = 50, dateStr?: string) {
    let dateFilter: any = undefined;
    if (dateStr && dateStr !== "all") {
      const parts = dateStr.split("-").map(Number);
      if (parts.length === 3 && parts[0] && parts[1] && parts[2]) {
        const start = new Date(parts[0], parts[1] - 1, parts[2], 0, 0, 0, 0);
        const end = new Date(parts[0], parts[1] - 1, parts[2], 23, 59, 59, 999);
        dateFilter = { gte: start, lte: end };
      }
    } else if (!dateStr) {
      // Default to TODAY only!
      const now = new Date();
      const start = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0, 0);
      const end = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999);
      dateFilter = { gte: start, lte: end };
    }

    const logs = await this.prisma.accessLog.findMany({
      where: {
        gymId,
        ...(dateFilter ? { scannedAt: dateFilter } : {}),
      },
      include: {
        member: {
          select: {
            id: true,
            code: true,
            name: true,
            phone: true,
          },
        },
        visitor: {
          select: {
            id: true,
            name: true,
            phone: true,
            nationalId: true,
          },
        },
      },
      orderBy: { scannedAt: "desc" },
      take: limit,
    });

    const subIds = logs.map((l) => l.subscriptionId).filter(Boolean) as string[];
    const subs = subIds.length > 0
      ? await this.prisma.subscription.findMany({
          where: { id: { in: subIds } },
          include: {
            plan: {
              select: {
                id: true,
                name: true,
                kind: true,
              },
            },
          },
        })
      : [];

    const subMap = new Map(subs.map((s) => [s.id, s]));

    // Cache scan counts per (memberId, day) to detect duplicate check-ins on the same day
    const dayCounts = new Map<string, number>();
    for (const log of logs) {
      if (log.memberId) {
        const scanDate = new Date(log.scannedAt);
        const dayKey = `${log.memberId}_${scanDate.getFullYear()}-${scanDate.getMonth()}-${scanDate.getDate()}`;
        if (!dayCounts.has(dayKey)) {
          const startOfDay = new Date(scanDate);
          startOfDay.setHours(0, 0, 0, 0);
          const endOfDay = new Date(scanDate);
          endOfDay.setHours(23, 59, 59, 999);

          const count = await this.prisma.accessLog.count({
            where: {
              gymId,
              memberId: log.memberId,
              scannedAt: {
                gte: startOfDay,
                lte: endOfDay,
              },
            },
          });
          dayCounts.set(dayKey, count);
        }
      }
    }

    // Query active unpaid debt for all members in logs to know if debt still exists
    const memberIds = Array.from(
      new Set(logs.map((l) => l.memberId).filter(Boolean) as string[])
    );
    const memberDebts = new Map<string, number>();
    if (memberIds.length > 0) {
      const openInvoices = await this.prisma.invoice.findMany({
        where: {
          gymId,
          memberId: { in: memberIds },
          status: "OPEN",
        },
        include: { payments: true },
      });

      for (const inv of openInvoices) {
        if (!inv.memberId) continue;
        const totalPiasters = Math.round(Number(inv.total) * 100);
        const paidPiasters = inv.payments.reduce(
          (sum, p) => sum + Math.round(Number(p.amount) * 100),
          0
        );
        const debt = Math.max(0, totalPiasters - paidPiasters);
        memberDebts.set(
          inv.memberId,
          (memberDebts.get(inv.memberId) ?? 0) + debt
        );
      }
    }

    return logs.map((log) => {
      const sub = log.subscriptionId ? subMap.get(log.subscriptionId) : null;
      let scansCountToday = 1;
      let isDuplicateToday = false;

      if (log.memberId) {
        const scanDate = new Date(log.scannedAt);
        const dayKey = `${log.memberId}_${scanDate.getFullYear()}-${scanDate.getMonth()}-${scanDate.getDate()}`;
        scansCountToday = dayCounts.get(dayKey) ?? 1;
        isDuplicateToday = scansCountToday > 1;
      }

      const memberRemainingDebt = log.memberId
        ? (memberDebts.get(log.memberId) ?? 0)
        : 0;

      return {
        ...log,
        memberName: log.member?.name || log.visitor?.name || (log as any).memberName || null,
        memberCode: log.member?.code || null,
        memberPhone: log.member?.phone || log.visitor?.phone || null,
        visitorId: log.visitorId || null,
        visitorNationalId: log.visitor?.nationalId || null,
        isVisitor: Boolean(log.visitorId && !log.memberId),
        planName:
          sub?.plan?.name ||
          (log.reason === "DAY_PASS" ? "سيشن واحدة / دخول يومي" : (log as any).planName || null),
        planKind: sub?.kind || null,
        isDuplicateToday,
        scansCountToday,
        memberRemainingDebt,
      };
    });
  }

  async deleteLog(gymId: string, logId: string) {
    const log = await this.prisma.accessLog.findFirst({
      where: { id: logId, gymId },
    });

    if (!log) {
      throw new NotFoundException({
        statusCode: 404,
        code: "LOG_NOT_FOUND",
        message: "سجل الدخول غير موجود",
      });
    }

    if (log.memberId) {
      this.debounceMap.delete(`${gymId}_${log.memberId}`);
    }

    // If this log was allowed and decremented a session on a subscription with limited sessions, restore it
    if (log.allowed && log.subscriptionId) {
      const sub = await this.prisma.subscription.findUnique({
        where: { id: log.subscriptionId },
      });
      if (sub && sub.totalSessions !== null && sub.usedSessions > 0) {
        await this.prisma.subscription.update({
          where: { id: sub.id },
          data: { usedSessions: sub.usedSessions - 1 },
        });
      }
    }

    await this.prisma.accessLog.delete({
      where: { id: logId },
    });

    return { success: true, message: "تم حذف سجل الدخول بنجاح" };
  }
}
