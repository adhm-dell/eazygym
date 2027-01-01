import {
  Injectable,
  BadRequestException,
  NotFoundException,
} from "@nestjs/common";
import { randomUUID } from "crypto";
import { PrismaService } from "../../prisma/prisma.service";
import { NotificationsService } from "../notifications/notifications.service";
import {
  NotificationRecipientType,
  PayrollLineKind,
  StaffRole,
  decimalToPiasters,
} from "@gym/db";
import type {
  SubmitMemberReviewsBatchDto,
  PendingReviewPrompt,
  PendingReviewsResponse,
  MemberReviewItem,
  AdminReviewsListResponse,
  CoachMonthlyScorecardItem,
  CoachMonthlyScorecardResponse,
  CoachOwnReviewsResponse,
  ReviewTargetType,
} from "@gym/contracts";

const REVIEW_ELIGIBILITY_DAYS = 7;
const MS_PER_DAY = 86_400_000;

interface RawReviewJoinRow {
  id: string;
  gymId: string;
  memberId: string;
  memberName: string | null;
  memberCode: string | null;
  subscriptionId: string;
  planName: string | null;
  targetType: ReviewTargetType;
  coachId: string | null;
  coachName: string | null;
  overallRating: number;
  subRatings: any;
  comment: string | null;
  isAnonymous: boolean;
  createdAt: Date | string;
}

@Injectable()
export class ReviewsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly notificationsService: NotificationsService
  ) {}

  private mapRawReviewRow(
    row: RawReviewJoinRow,
    maskMemberForCoach = false
  ): MemberReviewItem {
    const hideIdentity = maskMemberForCoach && Boolean(row.isAnonymous);
    return {
      id: row.id,
      gymId: row.gymId,
      memberId: hideIdentity ? "" : row.memberId,
      memberName: hideIdentity ? "متدرب (تقييم سري)" : row.memberName || "عضو",
      memberCode: hideIdentity ? "" : row.memberCode || "",
      subscriptionId: row.subscriptionId,
      planName: row.planName || "اشتراك",
      targetType: row.targetType,
      coachId: row.coachId ?? null,
      coachName: row.coachName ?? null,
      overallRating: Number(row.overallRating),
      subRatings:
        row.subRatings && typeof row.subRatings === "object"
          ? (row.subRatings as Record<string, number>)
          : null,
      comment: row.comment ?? null,
      isAnonymous: Boolean(row.isAnonymous),
      createdAt:
        row.createdAt instanceof Date
          ? row.createdAt.toISOString()
          : new Date(row.createdAt).toISOString(),
    };
  }

  /**
   * Returns all pending review prompts for the logged-in member (eligible >= 7 days after subscription start)
   * plus the member's submitted review history.
   * - Pure GYM plan -> asks for GYM review
   * - Pure PT plan -> asks for COACH review
   * - Premium/Bundle (PT + grantsFloorAccess) OR member having both GYM + PT -> asks for BOTH!
   */
  async getMemberPendingReviews(
    gymId: string,
    memberId: string
  ): Promise<PendingReviewsResponse> {
    const now = new Date();
    const sevenDaysAgo = new Date(now.getTime() - REVIEW_ELIGIBILITY_DAYS * MS_PER_DAY);
    const recentExpiryCutoff = new Date(now.getTime() - 30 * MS_PER_DAY);

    const [subscriptions, existingReviews] = await Promise.all([
      this.prisma.subscription.findMany({
        where: {
          gymId,
          memberId,
          startDate: { lte: sevenDaysAgo },
          OR: [
            { status: { in: ["ACTIVE", "FROZEN"] } },
            { status: "EXPIRED", endDate: { gte: recentExpiryCutoff } },
          ],
        },
        include: {
          plan: {
            select: {
              id: true,
              name: true,
              kind: true,
              grantsFloorAccess: true,
            },
          },
          assignments: {
            orderBy: { fromDate: "desc" },
            take: 1,
            include: {
              coach: { select: { id: true, name: true } },
            },
          },
          classSlots: {
            take: 1,
            include: {
              classSchedule: {
                include: { coach: { select: { id: true, name: true } } },
              },
            },
          },
        },
        orderBy: { startDate: "desc" },
      }),
      this.prisma.$queryRaw<RawReviewJoinRow[]>`
        SELECT
          r.id,
          r."gymId",
          r."memberId",
          m.name AS "memberName",
          m.code AS "memberCode",
          r."subscriptionId",
          p.name AS "planName",
          r."targetType"::text AS "targetType",
          r."coachId",
          c.name AS "coachName",
          r."overallRating",
          r."subRatings",
          r.comment,
          r."isAnonymous",
          r."createdAt"
        FROM "MemberReview" r
        LEFT JOIN "Member" m ON m.id = r."memberId"
        LEFT JOIN "Staff" c ON c.id = r."coachId"
        LEFT JOIN "Subscription" s ON s.id = r."subscriptionId"
        LEFT JOIN "Plan" p ON p.id = s."planId"
        WHERE r."gymId" = ${gymId} AND r."memberId" = ${memberId}
        ORDER BY r."createdAt" DESC
      `,
    ]);

    const submittedKeySet = new Set<string>(
      existingReviews.map((r) => `${r.subscriptionId}:${r.targetType}`)
    );

    const recentGymReview = existingReviews.find(
      (r) =>
        r.targetType === "GYM" &&
        new Date(r.createdAt).getTime() >= recentExpiryCutoff.getTime()
    );

    const pending: PendingReviewPrompt[] = [];
    let addedGymPrompt = Boolean(recentGymReview);
    const addedCoachIds = new Set<string>();

    for (const sub of subscriptions) {
      const daysSinceStart = Math.floor(
        (now.getTime() - new Date(sub.startDate).getTime()) / MS_PER_DAY
      );
      if (daysSinceStart < REVIEW_ELIGIBILITY_DAYS) continue;

      const assignedCoach =
        sub.assignments?.[0]?.coach ||
        sub.classSlots?.[0]?.classSchedule?.coach ||
        null;

      const needsCoachReview =
        (sub.kind === "PT" || sub.kind === "CLASS") && Boolean(assignedCoach?.id);

      const needsGymReview =
        sub.kind === "GYM" || Boolean(sub.plan?.grantsFloorAccess);

      if (
        needsCoachReview &&
        assignedCoach &&
        !submittedKeySet.has(`${sub.id}:COACH`) &&
        !addedCoachIds.has(assignedCoach.id)
      ) {
        addedCoachIds.add(assignedCoach.id);
        pending.push({
          subscriptionId: sub.id,
          planName: sub.plan?.name || "اشتراك تدريب خاص",
          planKind: sub.kind as any,
          grantsFloorAccess: Boolean(sub.plan?.grantsFloorAccess),
          startDate: sub.startDate.toISOString(),
          daysSinceStart,
          targetType: "COACH",
          coachId: assignedCoach.id,
          coachName: assignedCoach.name,
        });
      }

      if (
        needsGymReview &&
        !addedGymPrompt &&
        !submittedKeySet.has(`${sub.id}:GYM`)
      ) {
        addedGymPrompt = true;
        pending.push({
          subscriptionId: sub.id,
          planName: sub.plan?.name || "اشتراك جيم",
          planKind: sub.kind as any,
          grantsFloorAccess: Boolean(sub.plan?.grantsFloorAccess),
          startDate: sub.startDate.toISOString(),
          daysSinceStart,
          targetType: "GYM",
          coachId: null,
          coachName: null,
        });
      }
    }

    pending.sort((a, b) => {
      if (a.targetType === b.targetType) return b.daysSinceStart - a.daysSinceStart;
      return a.targetType === "COACH" ? -1 : 1;
    });

    return {
      pending,
      submitted: existingReviews.map((r) => this.mapRawReviewRow(r, false)),
    };
  }

  /**
   * Submit one or more reviews (e.g. COACH + GYM together) for the logged-in member.
   */
  async submitMemberReviews(
    gymId: string,
    memberId: string,
    dto: SubmitMemberReviewsBatchDto
  ) {
    const now = new Date();
    const member = await this.prisma.member.findFirst({
      where: { id: memberId, gymId },
      select: { id: true, name: true, code: true },
    });

    if (!member) {
      throw new NotFoundException({
        statusCode: 404,
        code: "MEMBER_NOT_FOUND",
        message: "العضو غير موجود",
      });
    }

    const subIds = Array.from(new Set(dto.reviews.map((r) => r.subscriptionId)));
    const subs = await this.prisma.subscription.findMany({
      where: { gymId, memberId, id: { in: subIds } },
      include: {
        plan: { select: { name: true, kind: true, grantsFloorAccess: true } },
        assignments: {
          orderBy: { fromDate: "desc" },
          take: 1,
          include: { coach: { select: { id: true, name: true } } },
        },
        classSlots: {
          take: 1,
          include: {
            classSchedule: {
              include: { coach: { select: { id: true, name: true } } },
            },
          },
        },
      },
    });
    const subById = new Map(subs.map((s) => [s.id, s]));

    const createdItems: MemberReviewItem[] = [];

    for (const item of dto.reviews) {
      const sub = subById.get(item.subscriptionId);
      if (!sub) {
        throw new BadRequestException({
          statusCode: 400,
          code: "INVALID_SUBSCRIPTION",
          message: "الاشتراك المحدد غير تابع لهذا العضو",
        });
      }

      const daysSinceStart = Math.floor(
        (now.getTime() - new Date(sub.startDate).getTime()) / MS_PER_DAY
      );
      if (daysSinceStart < REVIEW_ELIGIBILITY_DAYS) {
        throw new BadRequestException({
          statusCode: 400,
          code: "TOO_EARLY_FOR_REVIEW",
          message: `يتاح التقييم بعد مرور ${REVIEW_ELIGIBILITY_DAYS} أيام من بداية الاشتراك`,
        });
      }

      let resolvedCoachId: string | null = null;
      let resolvedCoachName: string | null = null;

      if (item.targetType === "COACH") {
        const assignedCoach =
          sub.assignments?.[0]?.coach ||
          sub.classSlots?.[0]?.classSchedule?.coach ||
          null;
        if (!assignedCoach) {
          throw new BadRequestException({
            statusCode: 400,
            code: "NO_COACH_ASSIGNED",
            message: "لا يوجد كابتن معيّن على هذا الاشتراك لتقييمه",
          });
        }
        resolvedCoachId = assignedCoach.id;
        resolvedCoachName = assignedCoach.name;
      }

      const newId = randomUUID();
      const subRatingsJson = item.subRatings ? JSON.stringify(item.subRatings) : null;
      const cleanComment = item.comment?.trim() || null;
      const isAnon = Boolean(item.isAnonymous);

      const savedRows = await this.prisma.$queryRaw<
        Array<{ id: string; createdAt: Date }>
      >`
        INSERT INTO "MemberReview" (
          id, "gymId", "memberId", "subscriptionId", "targetType",
          "coachId", "overallRating", "subRatings", comment, "isAnonymous", "createdAt"
        )
        VALUES (
          ${newId}, ${gymId}, ${memberId}, ${sub.id}, ${item.targetType}::"ReviewTargetType",
          ${resolvedCoachId}, ${item.overallRating}, ${subRatingsJson}::jsonb, ${cleanComment}, ${isAnon}, NOW()
        )
        ON CONFLICT ("subscriptionId", "targetType")
        DO UPDATE SET
          "coachId" = EXCLUDED."coachId",
          "overallRating" = EXCLUDED."overallRating",
          "subRatings" = EXCLUDED."subRatings",
          comment = EXCLUDED.comment,
          "isAnonymous" = EXCLUDED."isAnonymous"
        RETURNING id, "createdAt"
      `;

      const savedId = savedRows[0]?.id || newId;
      const savedCreatedAt = savedRows[0]?.createdAt || now;

      createdItems.push({
        id: savedId,
        gymId,
        memberId,
        memberName: member.name,
        memberCode: member.code,
        subscriptionId: sub.id,
        planName: sub.plan?.name || "اشتراك",
        targetType: item.targetType,
        coachId: resolvedCoachId,
        coachName: resolvedCoachName,
        overallRating: item.overallRating,
        subRatings: item.subRatings ?? null,
        comment: cleanComment,
        isAnonymous: isAnon,
        createdAt:
          savedCreatedAt instanceof Date
            ? savedCreatedAt.toISOString()
            : new Date(savedCreatedAt).toISOString(),
      });

      // Notify gym admin on low ratings (<= 2 stars) for immediate follow-up
      if (item.overallRating <= 2) {
        const targetLabel =
          item.targetType === "COACH"
            ? `للكابتن ${resolvedCoachName || ""}`
            : "لتجربة الجيم";
        await this.notificationsService
          .createNotification({
            gymId,
            recipientType: NotificationRecipientType.ADMIN_BROADCAST,
            recipientId: gymId,
            type: "LOW_MEMBER_REVIEW",
            title: `تنبيه: تقييم منخفض (${item.overallRating}/5) ${targetLabel}`,
            body: `قام العضو ${member.name} (${member.code}) بتقييم ${item.overallRating} من 5${
              cleanComment ? `: "${cleanComment.slice(0, 120)}"` : ""
            }`,
            dedupeKey: `review-low:${savedId}`,
          })
          .catch(() => {});
      }

      // Notify coach when a coach review is submitted
      if (item.targetType === "COACH" && resolvedCoachId) {
        const senderLabel = isAnon ? "أحد متدربيك" : member.name;
        await this.notificationsService
          .createNotification({
            gymId,
            recipientType: NotificationRecipientType.STAFF,
            recipientId: resolvedCoachId,
            type: "NEW_COACH_REVIEW",
            title: `تقييم جديد من ${senderLabel} (${item.overallRating}/5 ⭐)`,
            body: cleanComment
              ? `"${cleanComment.slice(0, 120)}"`
              : `حصلت على تقييم ${item.overallRating} من 5 نجوم.`,
            dedupeKey: `review-coach:${savedId}`,
          })
          .catch(() => {});
      }
    }

    return {
      submittedCount: createdItems.length,
      items: createdItems,
    };
  }

  /**
   * Admin list of all member reviews with summary statistics and filters.
   */
  async listAdminReviews(
    gymId: string,
    filters: {
      targetType?: string;
      coachId?: string;
      rating?: number;
      minRating?: number;
      maxRating?: number;
      month?: string; // YYYY-MM
      search?: string;
    }
  ): Promise<AdminReviewsListResponse> {
    let allInPeriod: RawReviewJoinRow[];

    if (filters.month && /^\d{4}-\d{2}$/.test(filters.month)) {
      const [yStr, mStr] = filters.month.split("-");
      const y = Number(yStr);
      const m = Number(mStr);
      const start = new Date(Date.UTC(y, m - 1, 1, 0, 0, 0));
      const end = new Date(Date.UTC(y, m, 0, 23, 59, 59, 999));

      allInPeriod = await this.prisma.$queryRaw<RawReviewJoinRow[]>`
        SELECT
          r.id, r."gymId", r."memberId",
          m.name AS "memberName", m.code AS "memberCode",
          r."subscriptionId", p.name AS "planName",
          r."targetType"::text AS "targetType",
          r."coachId", c.name AS "coachName",
          r."overallRating", r."subRatings", r.comment, r."isAnonymous", r."createdAt"
        FROM "MemberReview" r
        LEFT JOIN "Member" m ON m.id = r."memberId"
        LEFT JOIN "Staff" c ON c.id = r."coachId"
        LEFT JOIN "Subscription" s ON s.id = r."subscriptionId"
        LEFT JOIN "Plan" p ON p.id = s."planId"
        WHERE r."gymId" = ${gymId}
          AND r."createdAt" >= ${start}
          AND r."createdAt" <= ${end}
        ORDER BY r."createdAt" DESC
      `;
    } else {
      allInPeriod = await this.prisma.$queryRaw<RawReviewJoinRow[]>`
        SELECT
          r.id, r."gymId", r."memberId",
          m.name AS "memberName", m.code AS "memberCode",
          r."subscriptionId", p.name AS "planName",
          r."targetType"::text AS "targetType",
          r."coachId", c.name AS "coachName",
          r."overallRating", r."subRatings", r.comment, r."isAnonymous", r."createdAt"
        FROM "MemberReview" r
        LEFT JOIN "Member" m ON m.id = r."memberId"
        LEFT JOIN "Staff" c ON c.id = r."coachId"
        LEFT JOIN "Subscription" s ON s.id = r."subscriptionId"
        LEFT JOIN "Plan" p ON p.id = s."planId"
        WHERE r."gymId" = ${gymId}
        ORDER BY r."createdAt" DESC
      `;
    }

    const ratingDistribution: Record<number, number> = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
    let totalSum = 0;
    let gymCount = 0;
    let gymSum = 0;
    let coachCount = 0;
    let coachSum = 0;
    let lowRatingCount = 0;

    for (const r of allInPeriod) {
      const rating = Number(r.overallRating);
      totalSum += rating;
      if (rating >= 1 && rating <= 5) {
        ratingDistribution[rating] = (ratingDistribution[rating] || 0) + 1;
      }
      if (rating <= 2) lowRatingCount++;
      if (r.targetType === "GYM") {
        gymCount++;
        gymSum += rating;
      } else if (r.targetType === "COACH") {
        coachCount++;
        coachSum += rating;
      }
    }

    const searchQ = (filters.search || "").trim().toLowerCase();
    const filtered = allInPeriod.filter((r) => {
      if (filters.targetType && filters.targetType !== "ALL" && r.targetType !== filters.targetType) {
        return false;
      }
      if (filters.coachId && filters.coachId !== "ALL" && r.coachId !== filters.coachId) {
        return false;
      }
      if (filters.rating && Number(r.overallRating) !== filters.rating) {
        return false;
      }
      if (filters.maxRating && Number(r.overallRating) > filters.maxRating) {
        return false;
      }
      if (filters.minRating && Number(r.overallRating) < filters.minRating) {
        return false;
      }
      if (searchQ) {
        const haystack = [
          r.memberName || "",
          r.memberCode || "",
          r.coachName || "",
          r.planName || "",
          r.comment || "",
        ]
          .join(" ")
          .toLowerCase();
        if (!haystack.includes(searchQ)) return false;
      }
      return true;
    });

    const round1 = (v: number) => Math.round(v * 10) / 10;

    return {
      summary: {
        totalReviews: allInPeriod.length,
        avgOverallRating: allInPeriod.length > 0 ? round1(totalSum / allInPeriod.length) : 0,
        gymReviewsCount: gymCount,
        avgGymRating: gymCount > 0 ? round1(gymSum / gymCount) : 0,
        coachReviewsCount: coachCount,
        avgCoachRating: coachCount > 0 ? round1(coachSum / coachCount) : 0,
        lowRatingCount,
        ratingDistribution,
      },
      items: filtered.map((r) => this.mapRawReviewRow(r, false)),
    };
  }

  /**
   * Automatic Monthly Coach Performance Scorecard (0..100):
   * - Client Reviews (40 pts): Bayesian-smoothed average rating for COACH reviews
   * - Monthly Sales / Collections (35 pts): Collected revenue relative to top performer (floor 10,000 EGP)
   * - Discipline & Zero Deductions (25 pts): Base 25, penalized by payroll DEDUCTION lines,
   *   rejected assignments, and coach no-shows; boosted by payroll BONUS lines (capped at 25).
   */
  async getCoachMonthlyScorecard(
    gymId: string,
    year: number,
    month: number
  ): Promise<CoachMonthlyScorecardResponse> {
    const monthStart = new Date(Date.UTC(year, month - 1, 1, 0, 0, 0));
    const monthEnd = new Date(Date.UTC(year, month, 0, 23, 59, 59, 999));

    const [
      coaches,
      monthReviews,
      allocations,
      payrollRun,
      activeAssignments,
      rejectedAssignments,
      coachSessions,
    ] = await Promise.all([
      this.prisma.staff.findMany({
        where: { gymId, role: StaffRole.COACH, isActive: true },
        select: { id: true, name: true, email: true, isActive: true },
        orderBy: { name: "asc" },
      }),
      this.prisma.$queryRaw<Array<{ coachId: string | null; overallRating: number }>>`
        SELECT "coachId", "overallRating"
        FROM "MemberReview"
        WHERE "gymId" = ${gymId}
          AND "targetType" = 'COACH'::"ReviewTargetType"
          AND "coachId" IS NOT NULL
          AND "createdAt" >= ${monthStart}
          AND "createdAt" <= ${monthEnd}
      `,
      this.prisma.paymentAllocation.findMany({
        where: {
          gymId,
          coachId: { not: null },
          createdAt: { gte: monthStart, lte: monthEnd },
        },
        select: { coachId: true, amount: true },
      }),
      this.prisma.payrollRun.findUnique({
        where: { gymId_year_month: { gymId, year, month } },
        include: {
          lines: {
            where: {
              kind: { in: [PayrollLineKind.DEDUCTION, PayrollLineKind.BONUS] },
            },
            select: { staffId: true, kind: true, amount: true },
          },
        },
      }),
      this.prisma.coachAssignment.findMany({
        where: {
          toDate: null,
          subscription: { gymId, status: { in: ["ACTIVE", "FROZEN"] } },
        },
        select: { coachId: true, subscription: { select: { memberId: true } } },
      }),
      this.prisma.fitnessProfileAssignment.findMany({
        where: {
          gymId,
          status: "REJECTED",
          createdAt: { gte: monthStart, lte: monthEnd },
        },
        select: { coachId: true },
      }),
      this.prisma.coachSession.findMany({
        where: {
          gymId,
          startTime: { gte: monthStart, lte: monthEnd },
          status: { in: ["COMPLETED", "NO_SHOW"] },
        },
        select: { coachId: true, status: true },
      }),
    ]);

    const reviewsByCoach = new Map<string, number[]>();
    for (const r of monthReviews) {
      if (!r.coachId) continue;
      if (!reviewsByCoach.has(r.coachId)) reviewsByCoach.set(r.coachId, []);
      reviewsByCoach.get(r.coachId)!.push(Number(r.overallRating));
    }

    const revenueByCoach = new Map<string, number>();
    for (const a of allocations) {
      if (!a.coachId) continue;
      revenueByCoach.set(
        a.coachId,
        (revenueByCoach.get(a.coachId) || 0) + decimalToPiasters(a.amount)
      );
    }

    const deductionsByCoach = new Map<string, { count: number; totalMinor: number }>();
    const bonusesByCoach = new Map<string, { count: number; totalMinor: number }>();
    for (const line of payrollRun?.lines || []) {
      const minor = Math.abs(decimalToPiasters(line.amount));
      if (line.kind === PayrollLineKind.DEDUCTION) {
        const cur = deductionsByCoach.get(line.staffId) || { count: 0, totalMinor: 0 };
        cur.count += 1;
        cur.totalMinor += minor;
        deductionsByCoach.set(line.staffId, cur);
      } else if (line.kind === PayrollLineKind.BONUS) {
        const cur = bonusesByCoach.get(line.staffId) || { count: 0, totalMinor: 0 };
        cur.count += 1;
        cur.totalMinor += minor;
        bonusesByCoach.set(line.staffId, cur);
      }
    }

    const traineesByCoach = new Map<string, Set<string>>();
    for (const ca of activeAssignments) {
      if (!traineesByCoach.has(ca.coachId)) traineesByCoach.set(ca.coachId, new Set());
      if (ca.subscription?.memberId) {
        traineesByCoach.get(ca.coachId)!.add(ca.subscription.memberId);
      }
    }

    const rejectedByCoach = new Map<string, number>();
    for (const ra of rejectedAssignments) {
      rejectedByCoach.set(ra.coachId, (rejectedByCoach.get(ra.coachId) || 0) + 1);
    }

    const sessionsByCoach = new Map<string, { completed: number; noShow: number }>();
    for (const cs of coachSessions) {
      const cur = sessionsByCoach.get(cs.coachId) || { completed: 0, noShow: 0 };
      if (cs.status === "COMPLETED") cur.completed += 1;
      else if (cs.status === "NO_SHOW") cur.noShow += 1;
      sessionsByCoach.set(cs.coachId, cur);
    }

    // Benchmark revenue: max coach revenue in month, floored at 10,000 EGP (1,000,000 piasters)
    let topRevenueMinor = 1_000_000;
    for (const rev of revenueByCoach.values()) {
      if (rev > topRevenueMinor) topRevenueMinor = rev;
    }

    const rawItems: CoachMonthlyScorecardItem[] = coaches.map((coach) => {
      const ratings = reviewsByCoach.get(coach.id) || [];
      const reviewsCount = ratings.length;
      const sumRatings = ratings.reduce((s, v) => s + v, 0);
      const avgRating =
        reviewsCount > 0 ? Math.round((sumRatings / reviewsCount) * 10) / 10 : 0;
      const positiveReviewsCount = ratings.filter((v) => v >= 4).length;
      const lowReviewsCount = ratings.filter((v) => v <= 2).length;

      // 1. Reviews Score (0..40): Bayesian prior (2 virtual reviews at 3.5) when reviews exist; neutral 20 when 0 reviews
      let reviewsScore = 20;
      if (reviewsCount > 0) {
        const bayesianAvg = (sumRatings + 3.5 * 2) / (reviewsCount + 2);
        reviewsScore = Math.round(((bayesianAvg / 5) * 40) * 10) / 10;
      }

      // 2. Sales Score (0..35)
      const collectedRevenueMinor = revenueByCoach.get(coach.id) || 0;
      const activeTraineesCount = traineesByCoach.get(coach.id)?.size || 0;
      const salesScore =
        collectedRevenueMinor > 0
          ? Math.min(
              35,
              Math.round(((collectedRevenueMinor / topRevenueMinor) * 35) * 10) / 10
            )
          : 0;

      // 3. Discipline & Zero-Deductions Score (0..25)
      const ded = deductionsByCoach.get(coach.id) || { count: 0, totalMinor: 0 };
      const bon = bonusesByCoach.get(coach.id) || { count: 0, totalMinor: 0 };
      const rejectedCount = rejectedByCoach.get(coach.id) || 0;
      const sess = sessionsByCoach.get(coach.id) || { completed: 0, noShow: 0 };

      let disciplineScore = 25;
      disciplineScore -= Math.min(15, ded.count * 7);
      disciplineScore -= Math.min(6, rejectedCount * 3);
      disciplineScore -= Math.min(4, sess.noShow * 2);
      disciplineScore += Math.min(6, bon.count * 3);
      disciplineScore = Math.max(0, Math.min(25, disciplineScore));

      const totalScore = Math.round((reviewsScore + salesScore + disciplineScore) * 10) / 10;

      const grade: CoachMonthlyScorecardItem["grade"] =
        totalScore >= 85
          ? "ممتاز"
          : totalScore >= 70
          ? "جيد جداً"
          : totalScore >= 55
          ? "جيد"
          : "يحتاج متابعة";

      const highlights: string[] = [];
      const warnings: string[] = [];

      if (reviewsCount > 0 && avgRating >= 4.5) {
        highlights.push(`تقييمات ممتازة (${avgRating}/5 من ${reviewsCount} مراجعة)`);
      } else if (reviewsCount > 0 && avgRating >= 4) {
        highlights.push(`تقييمات جيدة جداً (${avgRating}/5)`);
      } else if (reviewsCount === 0) {
        warnings.push("لا توجد مراجعات عملاء هذا الشهر بعد");
      }

      if (
        collectedRevenueMinor > 0 &&
        collectedRevenueMinor === topRevenueMinor &&
        topRevenueMinor > 1_000_000
      ) {
        highlights.push("أعلى مبيعات وتحصيل في الشهر");
      } else if (collectedRevenueMinor >= 1_000_000) {
        highlights.push("حقق تارجت المبيعات الشهري");
      }

      if (ded.count === 0 && rejectedCount === 0) {
        highlights.push("سجل التزام نظيف بدون أي خصومات");
      }
      if (bon.count > 0) {
        highlights.push(`حصل على ${bon.count} مكافأة هذا الشهر`);
      }

      if (ded.count > 0) {
        warnings.push(`عليه ${ded.count} خصم في كشف الرواتب`);
      }
      if (lowReviewsCount > 0) {
        warnings.push(`${lowReviewsCount} تقييم منخفض (≤ 2 نجوم) يحتاج مراجعة`);
      }
      if (rejectedCount > 0) {
        warnings.push(`رفض ${rejectedCount} تعيين متدربين`);
      }

      return {
        rank: 0,
        coachId: coach.id,
        coachName: coach.name,
        coachEmail: coach.email,
        isActive: coach.isActive,
        totalScore,
        grade,
        isTopPerformer: false,
        reviewsScore,
        salesScore,
        disciplineScore,
        metrics: {
          reviewsCount,
          avgRating,
          positiveReviewsCount,
          lowReviewsCount,
          collectedRevenueMinor,
          activeTraineesCount,
          deductionsCount: ded.count,
          deductionsTotalMinor: ded.totalMinor,
          bonusesCount: bon.count,
          bonusesTotalMinor: bon.totalMinor,
          rejectedAssignmentsCount: rejectedCount,
          completedSessionsCount: sess.completed,
          noShowSessionsCount: sess.noShow,
        },
        highlights,
        warnings,
      };
    });

    rawItems.sort((a, b) => {
      if (b.totalScore !== a.totalScore) return b.totalScore - a.totalScore;
      if (b.metrics.collectedRevenueMinor !== a.metrics.collectedRevenueMinor) {
        return b.metrics.collectedRevenueMinor - a.metrics.collectedRevenueMinor;
      }
      if (b.metrics.avgRating !== a.metrics.avgRating) {
        return b.metrics.avgRating - a.metrics.avgRating;
      }
      return a.metrics.deductionsCount - b.metrics.deductionsCount;
    });

    rawItems.forEach((item, idx) => {
      item.rank = idx + 1;
    });

    const topCoach =
      rawItems.find(
        (c) =>
          c.metrics.collectedRevenueMinor > 0 ||
          c.metrics.reviewsCount > 0 ||
          c.metrics.activeTraineesCount > 0
      ) || null;
    if (topCoach) {
      topCoach.isTopPerformer = true;
    }

    return {
      year,
      month,
      weights: { reviews: 40, sales: 35, discipline: 25 },
      topCoach,
      coaches: rawItems,
    };
  }

  /**
   * Coach's own reviews & current month scorecard summary (respects isAnonymous).
   */
  async getCoachOwnReviews(
    gymId: string,
    coachId: string,
    year: number,
    month: number
  ): Promise<CoachOwnReviewsResponse> {
    const [reviews, scorecard] = await Promise.all([
      this.prisma.$queryRaw<RawReviewJoinRow[]>`
        SELECT
          r.id, r."gymId", r."memberId",
          m.name AS "memberName", m.code AS "memberCode",
          r."subscriptionId", p.name AS "planName",
          r."targetType"::text AS "targetType",
          r."coachId", c.name AS "coachName",
          r."overallRating", r."subRatings", r.comment, r."isAnonymous", r."createdAt"
        FROM "MemberReview" r
        LEFT JOIN "Member" m ON m.id = r."memberId"
        LEFT JOIN "Staff" c ON c.id = r."coachId"
        LEFT JOIN "Subscription" s ON s.id = r."subscriptionId"
        LEFT JOIN "Plan" p ON p.id = s."planId"
        WHERE r."gymId" = ${gymId}
          AND r."targetType" = 'COACH'::"ReviewTargetType"
          AND r."coachId" = ${coachId}
        ORDER BY r."createdAt" DESC
        LIMIT 30
      `,
      this.getCoachMonthlyScorecard(gymId, year, month),
    ]);

    const totalReviews = reviews.length;
    const sum = reviews.reduce((s, r) => s + Number(r.overallRating), 0);
    const avgRating = totalReviews > 0 ? Math.round((sum / totalReviews) * 10) / 10 : 0;
    const positiveReviewsCount = reviews.filter((r) => Number(r.overallRating) >= 4).length;
    const lowRatingCount = reviews.filter((r) => Number(r.overallRating) <= 2).length;

    const subTotals: Record<string, { sum: number; count: number }> = {};
    for (const r of reviews) {
      if (r.subRatings && typeof r.subRatings === "object") {
        for (const [k, v] of Object.entries(r.subRatings)) {
          const num = Number(v);
          if (!Number.isFinite(num)) continue;
          if (!subTotals[k]) subTotals[k] = { sum: 0, count: 0 };
          subTotals[k]!.sum += num;
          subTotals[k]!.count += 1;
        }
      }
    }
    const subRatingAverages: Record<string, number> = {};
    for (const [k, v] of Object.entries(subTotals)) {
      subRatingAverages[k] = Math.round((v.sum / v.count) * 10) / 10;
    }

    const monthlyScorecard =
      scorecard.coaches.find((c) => c.coachId === coachId) || null;

    return {
      avgRating,
      totalReviews,
      lowRatingCount,
      positiveReviewsCount,
      subRatingAverages,
      recentReviews: reviews.map((r) => this.mapRawReviewRow(r, true)),
      monthlyScorecard,
    };
  }
}
