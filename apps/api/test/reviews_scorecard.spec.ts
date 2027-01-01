import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { PrismaService } from "../src/prisma/prisma.service";
import { NotificationsService } from "../src/modules/notifications/notifications.service";
import { ReviewsService } from "../src/modules/reviews/reviews.service";
import { piastersToDecimal } from "@gym/db";

describe("ReviewsService & Automatic Monthly Coach Scorecard", () => {
  let prisma: PrismaService;
  let reviewsService: ReviewsService;
  let gymId = "";
  let coachTopId = "";
  let coachDeductedId = "";
  let memberId = "";
  let premiumSubId = "";
  let freshSubId = "";

  beforeAll(async () => {
    prisma = new PrismaService();
    await prisma.$connect();
    const notifications = new NotificationsService(prisma, {
      emitToGym: () => {},
      emitCoachUpdate: () => {},
      emitMemberUpdate: () => {},
    } as any);
    reviewsService = new ReviewsService(prisma, notifications);

    const slug = `reviews-test-${Date.now()}`;
    const gym = await prisma.gym.create({
      data: { name: "Reviews Test Gym", slug },
    });
    gymId = gym.id;

    const [admin, coachTop, coachDed] = await Promise.all([
      prisma.staff.create({
        data: {
          gymId,
          name: "Test Admin",
          email: `admin.${slug}@eazygym.com`,
          passwordHash: "$2a$10$dummyhashdummyhashdummyhashdummyhashdummyhashdummyha",
          role: "GYM_ADMIN",
        },
      }),
      prisma.staff.create({
        data: {
          gymId,
          name: "Coach Star",
          email: `star.${slug}@eazygym.com`,
          passwordHash: "$2a$10$dummyhashdummyhashdummyhashdummyhashdummyhashdummyha",
          role: "COACH",
        },
      }),
      prisma.staff.create({
        data: {
          gymId,
          name: "Coach Deducted",
          email: `ded.${slug}@eazygym.com`,
          passwordHash: "$2a$10$dummyhashdummyhashdummyhashdummyhashdummyhashdummyha",
          role: "COACH",
        },
      }),
    ]);
    coachTopId = coachTop.id;
    coachDeductedId = coachDed.id;

    const member = await prisma.member.create({
      data: {
        gymId,
        code: `RV-${Date.now()}`,
        name: "Test Reviewer",
        phone: `010${String(Date.now()).slice(-8)}`,
      },
    });
    memberId = member.id;

    const [premiumPlan, gymPlan] = await Promise.all([
      prisma.plan.create({
        data: {
          gymId,
          name: "شهر Premium",
          kind: "PT",
          grantsFloorAccess: true,
          commissionable: true,
          price: piastersToDecimal(150000),
          durationDays: 30,
        },
      }),
      prisma.plan.create({
        data: {
          gymId,
          name: "جيم شهري",
          kind: "GYM",
          grantsFloorAccess: true,
          price: piastersToDecimal(60000),
          durationDays: 30,
        },
      }),
    ]);

    const now = new Date();
    const tenDaysAgo = new Date(now.getTime() - 10 * 86_400_000);
    const threeDaysAgo = new Date(now.getTime() - 3 * 86_400_000);
    const inTwentyDays = new Date(now.getTime() + 20 * 86_400_000);

    const premiumSub = await prisma.subscription.create({
      data: {
        gymId,
        memberId,
        planId: premiumPlan.id,
        kind: "PT",
        status: "ACTIVE",
        price: piastersToDecimal(150000),
        durationDays: 30,
        startDate: tenDaysAgo,
        endDate: inTwentyDays,
        originalEndDate: inTwentyDays,
        freezeMaxCount: 0,
        freezeMaxTotalDays: 0,
        minUpfrontPercent: 0,
        createdById: admin.id,
      },
    });
    premiumSubId = premiumSub.id;

    await prisma.coachAssignment.create({
      data: {
        subscriptionId: premiumSub.id,
        coachId: coachTopId,
        fromDate: tenDaysAgo,
        reason: "INITIAL",
      },
    });

    const freshSub = await prisma.subscription.create({
      data: {
        gymId,
        memberId,
        planId: gymPlan.id,
        kind: "GYM",
        status: "ACTIVE",
        price: piastersToDecimal(60000),
        durationDays: 30,
        startDate: threeDaysAgo,
        endDate: inTwentyDays,
        originalEndDate: inTwentyDays,
        freezeMaxCount: 0,
        freezeMaxTotalDays: 0,
        minUpfrontPercent: 0,
        createdById: admin.id,
      },
    });
    freshSubId = freshSub.id;

    // Add a deduction for coachDeducted in the current month's payroll run
    const run = await prisma.payrollRun.create({
      data: {
        gymId,
        year: now.getUTCFullYear(),
        month: now.getUTCMonth() + 1,
        status: "DRAFT",
      },
    });
    await prisma.payrollLine.create({
      data: {
        payrollRunId: run.id,
        staffId: coachDeductedId,
        kind: "DEDUCTION",
        amount: piastersToDecimal(50000),
        description: "تأخير متكرر",
      },
    });
  });

  afterAll(async () => {
    if (gymId) {
      await prisma.$executeRaw`DELETE FROM "MemberReview" WHERE "gymId" = ${gymId}`;
      await prisma.notification.deleteMany({ where: { gymId } });
      await prisma.payrollLine.deleteMany({ where: { payrollRun: { gymId } } });
      await prisma.payrollRun.deleteMany({ where: { gymId } });
      await prisma.coachAssignment.deleteMany({ where: { subscription: { gymId } } });
      await prisma.subscription.deleteMany({ where: { gymId } });
      await prisma.member.deleteMany({ where: { gymId } });
      await prisma.plan.deleteMany({ where: { gymId } });
      await prisma.staff.deleteMany({ where: { gymId } });
      await prisma.gym.delete({ where: { id: gymId } });
    }
    await prisma.$disconnect();
  });

  it("prompts BOTH COACH & GYM after 7 days for Premium sub, blocks <7 days, and ranks coaches automatically", async () => {
    // 1. Pending prompts should include BOTH COACH and GYM for the 10-day-old Premium sub, and NOT the 3-day-old sub
    const pendingBefore = await reviewsService.getMemberPendingReviews(gymId, memberId);
    expect(pendingBefore.pending.length).toBe(2);
    expect(pendingBefore.pending.map((p) => p.targetType).sort()).toEqual(["COACH", "GYM"]);
    expect(pendingBefore.pending.every((p) => p.subscriptionId === premiumSubId)).toBe(true);

    // 2. Reject review for <7-day-old sub
    await expect(
      reviewsService.submitMemberReviews(gymId, memberId, {
        reviews: [
          {
            subscriptionId: freshSubId,
            targetType: "GYM",
            overallRating: 5,
            isAnonymous: false,
          },
        ],
      })
    ).rejects.toThrow();

    // 3. Submit BOTH COACH (5 stars, anonymous to coach) and GYM (4 stars)
    const submitRes = await reviewsService.submitMemberReviews(gymId, memberId, {
      reviews: [
        {
          subscriptionId: premiumSubId,
          targetType: "COACH",
          coachId: coachTopId,
          overallRating: 5,
          subRatings: { commitment: 5, knowledge: 5, motivation: 5 },
          comment: "كابتن ممتاز جداً وملتزم بالمواعيد",
          isAnonymous: true,
        },
        {
          subscriptionId: premiumSubId,
          targetType: "GYM",
          overallRating: 4,
          subRatings: { cleanliness: 4, equipment: 5, staff: 4 },
          comment: "الأجهزة ممتازة والجيم نظيف",
          isAnonymous: false,
        },
      ],
    });
    expect(submitRes.submittedCount).toBe(2);

    // 4. Pending list should now be empty
    const pendingAfter = await reviewsService.getMemberPendingReviews(gymId, memberId);
    expect(pendingAfter.pending.length).toBe(0);
    expect(pendingAfter.submitted.length).toBe(2);

    // 5. Coach own view masks anonymous reviewer name, while Admin view sees real member name
    const now = new Date();
    const coachOwn = await reviewsService.getCoachOwnReviews(
      gymId,
      coachTopId,
      now.getUTCFullYear(),
      now.getUTCMonth() + 1
    );
    expect(coachOwn.avgRating).toBe(5);
    expect(coachOwn.recentReviews[0]?.memberName).toContain("سري");

    const adminList = await reviewsService.listAdminReviews(gymId, {});
    expect(adminList.summary.totalReviews).toBe(2);
    expect(adminList.summary.avgCoachRating).toBe(5);
    expect(adminList.summary.avgGymRating).toBe(4);
    const coachRevAdmin = adminList.items.find((i) => i.targetType === "COACH");
    expect(coachRevAdmin?.memberName).toBe("Test Reviewer");

    // 6. Monthly Coach Scorecard ranks Coach Star (#1) above Coach Deducted (#2)
    const scorecard = await reviewsService.getCoachMonthlyScorecard(
      gymId,
      now.getUTCFullYear(),
      now.getUTCMonth() + 1
    );
    expect(scorecard.topCoach?.coachId).toBe(coachTopId);
    expect(scorecard.coaches[0]?.rank).toBe(1);
    expect(scorecard.coaches[0]?.coachId).toBe(coachTopId);
    expect(scorecard.coaches[0]?.disciplineScore).toBe(25);
    const dedItem = scorecard.coaches.find((c) => c.coachId === coachDeductedId);
    expect(dedItem?.metrics.deductionsCount).toBe(1);
    expect(dedItem?.disciplineScore).toBe(18); // 25 - 7
  });
});
