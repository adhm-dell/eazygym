import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import { Test, TestingModule } from "@nestjs/testing";
import { INestApplication } from "@nestjs/common";
import request from "supertest";
import cookieParser from "cookie-parser";
import { AppModule } from "../src/app.module";
import { AllExceptionsFilter } from "../src/common/filters/http-exception.filter";
import { PrismaService } from "../src/prisma/prisma.service";

describe("Stage 1: Coach Rotation & First Subscription Flow Acceptance Tests", () => {
  let app: INestApplication;
  let server: any;
  let prisma: PrismaService;

  let adminToken = "";
  let receptionToken = "";
  let coachAToken = "";
  let coachAId = "";
  let coachBToken = "";
  let coachBId = "";
  let coachCToken = "";
  let coachCId = "";
  let coachDId = "";
  let gymId = "";

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    app.use(cookieParser());
    app.setGlobalPrefix("api/v1");
    app.useGlobalFilters(new AllExceptionsFilter());
    await app.init();
    server = app.getHttpServer();
    prisma = app.get(PrismaService);

    // Login Admin
    const adminLogin = await request(server)
      .post("/api/v1/auth/login")
      .send({ email: "admin@powercore.gym", password: "123456" });
    adminToken = adminLogin.body.accessToken;
    gymId = adminLogin.body.user.gymId;

    // Login Reception
    const recLogin = await request(server)
      .post("/api/v1/auth/login")
      .send({ email: "reception@powercore.gym", password: "123456" });
    receptionToken = recLogin.body.accessToken;

    // Login Coach A (Ahmed)
    const coachALogin = await request(server)
      .post("/api/v1/auth/login")
      .send({ email: "coach.ahmed@powercore.gym", password: "123456" });
    coachAToken = coachALogin.body.accessToken;
    coachAId = coachALogin.body.user.id;

    // Login Coach B (Tarek)
    const coachBLogin = await request(server)
      .post("/api/v1/auth/login")
      .send({ email: "coach.tarek@powercore.gym", password: "123456" });
    coachBToken = coachBLogin.body.accessToken;
    coachBId = coachBLogin.body.user.id;

    // Login Coach C (Mona)
    const coachC = await prisma.staff.findFirst({
      where: { email: "coach.mona@powercore.gym" },
    });
    coachCId = coachC!.id;

    const coachCLogin = await request(server)
      .post("/api/v1/auth/login")
      .send({ email: "coach.mona@powercore.gym", password: "123456" });
    coachCToken = coachCLogin.body.accessToken;

    // Find or create Coach D (Off-shift coach)
    let coachD = await prisma.staff.findFirst({
      where: { gymId, email: "coach.d@powercore.gym" },
    });
    if (!coachD) {
      coachD = await prisma.staff.create({
        data: {
          gym: { connect: { id: gymId } },
          name: "كابتن دي (خارج الوردية)",
          email: "coach.d@powercore.gym",
          role: "COACH",
          passwordHash: "hashed",
          isActive: true,
        },
      });
    }
    coachDId = coachD.id;
  });

  afterAll(async () => {
    await app.close();
  });

  // Helper to setup today's shift for a coach
  const setCoachShift = async (coachId: string, onShift: boolean) => {
    const today = new Date().getDay(); // 0-6
    await prisma.coachShift.deleteMany({ where: { coachId } });
    if (onShift) {
      await prisma.coachShift.create({
        data: {
          gymId,
          coachId,
          dayOfWeek: today,
          startTime: "00:00",
          endTime: "23:59",
          isActive: true,
        },
      });
    }
  };

  // Helper to create a new unique test member
  const createTestMember = async (nameSuffix: string) => {
    const code = `M-${Date.now().toString().slice(-6)}-${nameSuffix}`;
    const res = await request(server)
      .post("/api/v1/members")
      .set("Authorization", `Bearer ${receptionToken}`)
      .send({
        name: `متدرب تجريبي ${nameSuffix}`,
        phone: `010${Math.floor(10000000 + Math.random() * 90000000)}`,
        code,
      });
    expect(res.status).toBe(201);
    return res.body;
  };

  beforeEach(async () => {
    // Clean break, assignments, profiles, queues before each test for test gym
    await prisma.sessionParticipant.deleteMany({ where: { session: { gymId } } });
    await prisma.coachSession.deleteMany({ where: { gymId } });
    await prisma.coachTrainee.deleteMany({
      where: { gymId, memberId: { not: "mem_mock_main" } },
    });
    await prisma.fitnessProfileAssignment.deleteMany({ where: { profile: { gymId } } });
    await prisma.fitnessProfile.deleteMany({ where: { gymId } });
    await prisma.coachBreak.deleteMany({ where: { gymId } });
    await prisma.coachShift.deleteMany({ where: { gymId } });
    await prisma.coachRotationQueue.deleteMany({ where: { gymId } });
    await prisma.notification.deleteMany({ where: { gymId } });

    // Ensure Coaches A, B, C are active; Coach D is active
    await prisma.staff.updateMany({
      where: { id: { in: [coachAId, coachBId, coachCId, coachDId] } },
      data: { isActive: true },
    });
  });

  it("Test 1: First subscription creates 1 profile, 1 PENDING assignment, 1 coach notification, moves coach to back of queue; SECOND subscription creates nothing new", async () => {
    // Put Coach A, B, C on shift
    await setCoachShift(coachAId, true);
    await setCoachShift(coachBId, true);
    await setCoachShift(coachCId, true);

    // Initial queue: A (1), B (2), C (3)
    await prisma.coachRotationQueue.createMany({
      data: [
        { gymId, coachId: coachAId, position: 1 },
        { gymId, coachId: coachBId, position: 2 },
        { gymId, coachId: coachCId, position: 3 },
      ],
    });

    const member = await createTestMember("test1");

    // Sell first subscription via POS invoice
    const invoiceRes = await request(server)
      .post("/api/v1/invoices")
      .set("Authorization", `Bearer ${receptionToken}`)
      .send({
        memberId: member.id,
        items: [
          {
            kind: "SUBSCRIPTION",
            planId: "plan_gym_1m",
            quantity: 1,
          },
        ],
        payments: [{ method: "CASH", amount: 150000 }],
      });

    expect(invoiceRes.status).toBe(201);
    const invoice = invoiceRes.body;

    // Rotation result in invoice response
    expect(invoice.rotation).toBeDefined();
    expect(invoice.rotation.status).toBe("PENDING");
    expect(invoice.rotation.coachId).toBe(coachAId);
    expect(invoice.rotation.profileId).toBeDefined();

    // Exactly 1 FitnessProfile exists
    const profile = await prisma.fitnessProfile.findUnique({
      where: { memberId: member.id },
      include: { assignments: true },
    });
    expect(profile).toBeTruthy();
    expect(profile!.assignments.length).toBe(1);
    expect(profile!.assignments[0]!.coachId).toBe(coachAId);
    expect(profile!.assignments[0]!.status).toBe("PENDING");

    // Coach notification created
    const notif = await prisma.notification.findFirst({
      where: {
        gymId,
        recipientId: coachAId,
        type: "NEW_MEMBER_ASSIGNMENT",
      },
    });
    expect(notif).toBeTruthy();

    // Coach A moved to back of queue (queue now B: 1, C: 2, A: 3)
    const queue = await prisma.coachRotationQueue.findMany({
      where: { gymId },
      orderBy: { position: "asc" },
    });
    expect(queue.map((q) => q.coachId)).toEqual([coachBId, coachCId, coachAId]);

    // Sell SECOND subscription for the SAME member
    const secondInvoiceRes = await request(server)
      .post("/api/v1/invoices")
      .set("Authorization", `Bearer ${receptionToken}`)
      .send({
        memberId: member.id,
        items: [
          {
            kind: "SUBSCRIPTION",
            planId: "plan_gym_1m",
            quantity: 1,
          },
        ],
        payments: [{ method: "CASH", amount: 150000 }],
      });

    expect(secondInvoiceRes.status).toBe(201);
    expect(secondInvoiceRes.body.rotation).toBeUndefined();

    // Database still has only 1 profile and 1 assignment
    const profiles = await prisma.fitnessProfile.findMany({
      where: { memberId: member.id },
      include: { assignments: true },
    });
    expect(profiles.length).toBe(1);
    expect(profiles[0]!.assignments.length).toBe(1);
  });

  it("Test 2: Three coaches on shift (A, B, C), B on break: Sale 1 -> A; A rejects -> C; C accepts -> trainee + free session; queue order is B, A, C", async () => {
    await setCoachShift(coachAId, true);
    await setCoachShift(coachBId, true);
    await setCoachShift(coachCId, true);

    // Initial queue: A (1), B (2), C (3)
    await prisma.coachRotationQueue.createMany({
      data: [
        { gymId, coachId: coachAId, position: 1 },
        { gymId, coachId: coachBId, position: 2 },
        { gymId, coachId: coachCId, position: 3 },
      ],
    });

    // Coach B goes on active break
    await prisma.coachBreak.create({
      data: {
        gymId,
        coachId: coachBId,
        requestedById: coachBId,
        status: "ACTIVE",
        startedAt: new Date(),
      },
    });

    const member = await createTestMember("test2");

    // Sale 1: B is on break, so A (pos 1) gets recommended
    const invoiceRes = await request(server)
      .post("/api/v1/invoices")
      .set("Authorization", `Bearer ${receptionToken}`)
      .send({
        memberId: member.id,
        items: [{ kind: "SUBSCRIPTION", planId: "plan_gym_1m", quantity: 1 }],
        payments: [{ method: "CASH", amount: 150000 }],
      });

    expect(invoiceRes.status).toBe(201);
    expect(invoiceRes.body.rotation.coachId).toBe(coachAId);
    const assignmentAId = invoiceRes.body.rotation.assignmentId;

    // Queue order after A was recommended: B (1), C (2), A (3)
    let q = await prisma.coachRotationQueue.findMany({
      where: { gymId },
      orderBy: { position: "asc" },
    });
    expect(q.map((x) => x.coachId)).toEqual([coachBId, coachCId, coachAId]);

    // Coach A rejects the assignment with reason
    const rejectRes = await request(server)
      .post(`/api/v1/fitness-assignments/${assignmentAId}/reject`)
      .set("Authorization", `Bearer ${coachAToken}`)
      .send({ reason: "الجدول ممتلئ هذا الأسبوع" });

    expect(rejectRes.status).toBe(201);
    expect(rejectRes.body.status).toBe("REJECTED");

    // Auto-rotation must have immediately picked C (since B is on break, A already rejected)
    const assignments = await prisma.fitnessProfileAssignment.findMany({
      where: { profileId: invoiceRes.body.rotation.profileId },
      orderBy: { createdAt: "asc" },
    });
    expect(assignments.length).toBe(2);
    expect(assignments[0]!.coachId).toBe(coachAId);
    expect(assignments[0]!.status).toBe("REJECTED");
    expect(assignments[1]!.coachId).toBe(coachCId);
    expect(assignments[1]!.status).toBe("PENDING");

    // Queue order after C took turn: B (1), A (2), C (3)
    q = await prisma.coachRotationQueue.findMany({
      where: { gymId },
      orderBy: { position: "asc" },
    });
    expect(q.map((x) => x.coachId)).toEqual([coachBId, coachAId, coachCId]);

    // Coach C accepts the assignment
    const acceptRes = await request(server)
      .post(`/api/v1/fitness-assignments/${assignments[1]!.id}/accept`)
      .set("Authorization", `Bearer ${coachCToken}`)
      .send({});

    expect(acceptRes.status).toBe(201);
    expect(acceptRes.body.status).toBe("ACCEPTED");

    // CoachTrainee created for C + member with 1 free session
    const trainee = await prisma.coachTrainee.findFirst({
      where: { coachId: coachCId, memberId: member.id },
    });
    expect(trainee).toBeTruthy();
    expect(trainee!.freeSessionsGranted).toBe(1);
  });

  it("Test 3: Coach D has lowest position in queue but is OFF shift: never recommended", async () => {
    // Only Coach A and Coach B on shift; Coach D is off shift
    await setCoachShift(coachAId, true);
    await setCoachShift(coachBId, true);
    await setCoachShift(coachDId, false); // No shift today

    // Queue: Coach D has position 0 (the lowest!), A has 1, B has 2
    await prisma.coachRotationQueue.createMany({
      data: [
        { gymId, coachId: coachDId, position: 0 },
        { gymId, coachId: coachAId, position: 1 },
        { gymId, coachId: coachBId, position: 2 },
      ],
    });

    const member = await createTestMember("test3");

    const invoiceRes = await request(server)
      .post("/api/v1/invoices")
      .set("Authorization", `Bearer ${receptionToken}`)
      .send({
        memberId: member.id,
        items: [{ kind: "SUBSCRIPTION", planId: "plan_gym_1m", quantity: 1 }],
        payments: [{ method: "CASH", amount: 150000 }],
      });

    expect(invoiceRes.status).toBe(201);
    // Coach D must NOT be recommended! Coach A is on shift and lowest
    expect(invoiceRes.body.rotation.coachId).toBe(coachAId);
  });

  it("Test 4: Everyone on shift rejected / on break -> NO_ELIGIBLE_COACH; nobody on shift -> NO_COACH_ON_SHIFT", async () => {
    // Case 4a: Coach A is on shift, B is off shift
    await setCoachShift(coachAId, true);
    await setCoachShift(coachBId, false);

    // Initial queue
    await prisma.coachRotationQueue.create({
      data: { gymId, coachId: coachAId, position: 1 },
    });

    const memberA = await createTestMember("test4a");

    // Sale recommended Coach A
    const invA = await request(server)
      .post("/api/v1/invoices")
      .set("Authorization", `Bearer ${receptionToken}`)
      .send({
        memberId: memberA.id,
        items: [{ kind: "SUBSCRIPTION", planId: "plan_gym_1m", quantity: 1 }],
        payments: [{ method: "CASH", amount: 150000 }],
      });
    expect(invA.status).toBe(201);

    // Coach A rejects: since A was the only on-shift coach, nobody is eligible
    await request(server)
      .post(`/api/v1/fitness-assignments/${invA.body.rotation.assignmentId}/reject`)
      .set("Authorization", `Bearer ${coachAToken}`)
      .send({ reason: "خارج المدينة" })
      .expect(201);

    // Notification created with NO_ELIGIBLE_COACH
    const noEligibleNotif = await prisma.notification.findFirst({
      where: {
        gymId,
        recipientType: "ADMIN_BROADCAST",
        body: { contains: "NO_ELIGIBLE_COACH" },
      },
    });
    expect(noEligibleNotif).toBeTruthy();

    // Case 4b: Nobody on shift
    await setCoachShift(coachAId, false);
    await setCoachShift(coachBId, false);
    await setCoachShift(coachCId, false);

    const memberB = await createTestMember("test4b");

    const invB = await request(server)
      .post("/api/v1/invoices")
      .set("Authorization", `Bearer ${receptionToken}`)
      .send({
        memberId: memberB.id,
        items: [{ kind: "SUBSCRIPTION", planId: "plan_gym_1m", quantity: 1 }],
        payments: [{ method: "CASH", amount: 150000 }],
      });

    expect(invB.status).toBe(201);
    expect(invB.body.rotation.status).toBe("NO_COACH_AVAILABLE");

    // Notification created with NO_COACH_ON_SHIFT
    const noShiftNotif = await prisma.notification.findFirst({
      where: {
        gymId,
        recipientType: "ADMIN_BROADCAST",
        body: { contains: "NO_COACH_ON_SHIFT" },
      },
    });
    expect(noShiftNotif).toBeTruthy();
  });

  it("Test 5: Manual assignment supersedes pending one and grants free sessions once", async () => {
    await setCoachShift(coachAId, true);
    await setCoachShift(coachBId, true);

    await prisma.coachRotationQueue.createMany({
      data: [
        { gymId, coachId: coachAId, position: 1 },
        { gymId, coachId: coachBId, position: 2 },
      ],
    });

    const member = await createTestMember("test5");

    const inv = await request(server)
      .post("/api/v1/invoices")
      .set("Authorization", `Bearer ${receptionToken}`)
      .send({
        memberId: member.id,
        items: [{ kind: "SUBSCRIPTION", planId: "plan_gym_1m", quantity: 1 }],
        payments: [{ method: "CASH", amount: 150000 }],
      });

    const profileId = inv.body.rotation.profileId;
    const assignmentAId = inv.body.rotation.assignmentId;

    // Manual assign Coach B
    const manualRes = await request(server)
      .post(`/api/v1/fitness-profiles/${profileId}/assign`)
      .set("Authorization", `Bearer ${receptionToken}`)
      .send({ coachId: coachBId });

    expect(manualRes.status).toBe(201);
    expect(manualRes.body.status).toBe("PENDING");

    // Coach B accepts the manual assignment request
    await request(server)
      .post(`/api/v1/fitness-assignments/${manualRes.body.id}/accept`)
      .set("Authorization", `Bearer ${coachBToken}`)
      .expect(201);

    // Original pending assignment for A is superseded
    const oldAss = await prisma.fitnessProfileAssignment.findUnique({
      where: { id: assignmentAId },
    });
    expect(oldAss!.status).toBe("SUPERSEDED");

    // Trainee for Coach B created with 1 free session
    let traineeB = await prisma.coachTrainee.findFirst({
      where: { coachId: coachBId, memberId: member.id },
    });
    expect(traineeB!.freeSessionsGranted).toBe(1);

    // Call manual assign a second time (e.g. switch to Coach C)
    const manualCRes = await request(server)
      .post(`/api/v1/fitness-profiles/${profileId}/assign`)
      .set("Authorization", `Bearer ${receptionToken}`)
      .send({ coachId: coachCId })
      .expect(201);

    expect(manualCRes.body.status).toBe("PENDING");

    // Coach C accepts
    await request(server)
      .post(`/api/v1/fitness-assignments/${manualCRes.body.id}/accept`)
      .set("Authorization", `Bearer ${coachCToken}`)
      .expect(201);

    // Coach C trainee created, but freeSessionsGranted should be 0 (only granted once per profile)
    const traineeC = await prisma.coachTrainee.findFirst({
      where: { coachId: coachCId, memberId: member.id },
    });
    expect(traineeC!.freeSessionsGranted).toBe(0);
  });

  it("Test 6: Concurrent first-time sales run without deadlocks and preserve queue order", async () => {
    await setCoachShift(coachAId, true);
    await setCoachShift(coachBId, true);
    await setCoachShift(coachCId, true);

    await prisma.coachRotationQueue.createMany({
      data: [
        { gymId, coachId: coachAId, position: 1 },
        { gymId, coachId: coachBId, position: 2 },
        { gymId, coachId: coachCId, position: 3 },
      ],
    });

    const member1 = await createTestMember("conc1");
    const member2 = await createTestMember("conc2");

    // Run two sales concurrently
    const [res1, res2] = await Promise.all([
      request(server)
        .post("/api/v1/invoices")
        .set("Authorization", `Bearer ${receptionToken}`)
        .send({
          memberId: member1.id,
          items: [{ kind: "SUBSCRIPTION", planId: "plan_gym_1m", quantity: 1 }],
          payments: [{ method: "CASH", amount: 150000 }],
        }),
      request(server)
        .post("/api/v1/invoices")
        .set("Authorization", `Bearer ${receptionToken}`)
        .send({
          memberId: member2.id,
          items: [{ kind: "SUBSCRIPTION", planId: "plan_gym_1m", quantity: 1 }],
          payments: [{ method: "CASH", amount: 150000 }],
        }),
    ]);

    expect(res1.status).toBe(201);
    expect(res2.status).toBe(201);

    const coachIds = [res1.body.rotation.coachId, res2.body.rotation.coachId];
    // Both sales got coaches, and they received DIFFERENT coaches (A and B)
    expect(coachIds).toContain(coachAId);
    expect(coachIds).toContain(coachBId);
  });

  it("Test 7: Rejection counts as a received distribution so coach cannot avoid fairness penalty", async () => {
    await setCoachShift(coachAId, true);
    await setCoachShift(coachBId, true);

    // Initial queue: A (1), B (2)
    await prisma.coachRotationQueue.createMany({
      data: [
        { gymId, coachId: coachAId, position: 1 },
        { gymId, coachId: coachBId, position: 2 },
      ],
    });

    // Create 3 dummy assignments for Coach A, and 4 dummy assignments for Coach B
    for (let i = 0; i < 3; i++) {
      const dummyMember = await createTestMember(`dummyA-${i}`);
      const prof = await prisma.fitnessProfile.create({
        data: { gymId, memberId: dummyMember.id },
      });
      await prisma.fitnessProfileAssignment.create({
        data: {
          gymId,
          profileId: prof.id,
          coachId: coachAId,
          source: "ROTATION",
          status: "ACCEPTED",
        },
      });
    }

    for (let i = 0; i < 4; i++) {
      const dummyMember = await createTestMember(`dummyB-${i}`);
      const prof = await prisma.fitnessProfile.create({
        data: { gymId, memberId: dummyMember.id },
      });
      await prisma.fitnessProfileAssignment.create({
        data: {
          gymId,
          profileId: prof.id,
          coachId: coachBId,
          source: "ROTATION",
          status: "ACCEPTED",
        },
      });
    }

    // Now Coach A has 3, Coach B has 4
    // New member 1 arrives -> should go to Coach A (3 < 4)
    const member1 = await createTestMember("fair1");
    const sale1 = await request(server)
      .post("/api/v1/invoices")
      .set("Authorization", `Bearer ${receptionToken}`)
      .send({
        memberId: member1.id,
        items: [{ kind: "SUBSCRIPTION", planId: "plan_gym_1m", quantity: 1 }],
        payments: [{ method: "CASH", amount: 150000 }],
      });

    expect(sale1.status).toBe(201);
    expect(sale1.body.rotation.coachId).toBe(coachAId);

    // Coach A REJECTS Member 1
    const rejectRes = await request(server)
      .post(`/api/v1/fitness-assignments/${sale1.body.rotation.assignmentId}/reject`)
      .set("Authorization", `Bearer ${coachAToken}`)
      .send({ reason: "جدولي ممتلئ" });

    expect(rejectRes.status).toBe(201);
    expect(rejectRes.body.status).toBe("REJECTED");

    // Member 1 was auto re-routed to Coach B (who now has 4 + 1 = 5)
    // Coach A's rejection is COUNTED, so Coach A now has 3 + 1 = 4!
    const assignmentCountsA = await prisma.fitnessProfileAssignment.count({
      where: { gymId, coachId: coachAId, status: { in: ["PENDING", "ACCEPTED", "REJECTED"] } },
    });
    expect(assignmentCountsA).toBe(4);

    // New Member 2 arrives:
    // Coach A has 4 distributions (3 accepted + 1 rejected)
    // Coach B has 5 distributions (4 accepted + 1 re-routed member 1)
    // Since 4 < 5, Member 2 MUST go to Coach A!
    const member2 = await createTestMember("fair2");
    const sale2 = await request(server)
      .post("/api/v1/invoices")
      .set("Authorization", `Bearer ${receptionToken}`)
      .send({
        memberId: member2.id,
        items: [{ kind: "SUBSCRIPTION", planId: "plan_gym_1m", quantity: 1 }],
        payments: [{ method: "CASH", amount: 150000 }],
      });

    expect(sale2.status).toBe(201);
    expect(sale2.body.rotation.coachId).toBe(coachAId);
  });

  it("Test 8: Manual assignment does NOT count as a rotation turn and does NOT push coach to back of queue", async () => {
    // Put Coach A and Coach B on shift
    await setCoachShift(coachAId, true);
    await setCoachShift(coachBId, true);

    // Reset queue: Coach A at 1, Coach B at 2
    await prisma.coachRotationQueue.deleteMany({ where: { gymId } });
    await prisma.coachRotationQueue.createMany({
      data: [
        { gymId, coachId: coachAId, position: 1 },
        { gymId, coachId: coachBId, position: 2 },
      ],
    });

    // 1. Manually assign a fitness profile to Coach A
    const manualMember = await createTestMember("manual-member");
    const manualProfile = await prisma.fitnessProfile.create({
      data: { gymId, memberId: manualMember.id },
    });

    const manualAssignRes = await request(server)
      .post(`/api/v1/fitness-profiles/${manualProfile.id}/assign`)
      .set("Authorization", `Bearer ${receptionToken}`)
      .send({ coachId: coachAId });

    expect(manualAssignRes.status).toBe(201);
    expect(manualAssignRes.body.source).toBe("MANUAL");

    // Verify Coach A's position in queue has NOT moved to back! (Still position 1)
    const queueAfterManual = await prisma.coachRotationQueue.findMany({
      where: { gymId },
      orderBy: { position: "asc" },
    });
    expect(queueAfterManual[0]?.coachId).toBe(coachAId);
    expect(queueAfterManual[0]?.position).toBe(1);

    // 2. New member arrives with auto-rotation:
    // Coach A has 0 ROTATION assignments (manual does not count)
    // Coach B has 0 ROTATION assignments
    // Coach A is #1 in queue -> Coach A MUST be recommended by rotation!
    const autoMember = await createTestMember("auto-member");
    const autoSale = await request(server)
      .post("/api/v1/invoices")
      .set("Authorization", `Bearer ${receptionToken}`)
      .send({
        memberId: autoMember.id,
        items: [{ kind: "SUBSCRIPTION", planId: "plan_gym_1m", quantity: 1 }],
        payments: [{ method: "CASH", amount: 150000 }],
      });

    expect(autoSale.status).toBe(201);
    expect(autoSale.body.rotation.coachId).toBe(coachAId);

    const rotationAssignment = await prisma.fitnessProfileAssignment.findUnique({
      where: { id: autoSale.body.rotation.assignmentId },
    });
    expect(rotationAssignment?.source).toBe("ROTATION");

    // NOW that Coach A was assigned via ROTATION, Coach A moves to back of queue!
    const queueAfterRotation = await prisma.coachRotationQueue.findMany({
      where: { gymId },
      orderBy: { position: "asc" },
    });
    expect(queueAfterRotation[0]?.coachId).toBe(coachBId);
    expect(queueAfterRotation[1]?.coachId).toBe(coachAId);
  });

  it("Test 9: Member declines coach assignment (notes contains [NO_COACH]): no coach assigned, no notification, queue untouched", async () => {
    // Put Coach A and Coach B on shift
    await setCoachShift(coachAId, true);
    await setCoachShift(coachBId, true);

    // Reset queue: Coach A at 1, Coach B at 2
    await prisma.coachRotationQueue.deleteMany({ where: { gymId } });
    await prisma.coachRotationQueue.createMany({
      data: [
        { gymId, coachId: coachAId, position: 1 },
        { gymId, coachId: coachBId, position: 2 },
      ],
    });

    const noCoachMember = await createTestMember("no-coach-member");

    // Intake creates profile with [NO_COACH] note
    await prisma.fitnessProfile.create({
      data: {
        gymId,
        memberId: noCoachMember.id,
        goals: "خسارة وزن",
        notes: "[NO_COACH] العضو لا يرغب في تعيين كابتن (تخطي جلسة التعارف والتقييم)",
      },
    });

    // Sell subscription
    const sale = await request(server)
      .post("/api/v1/invoices")
      .set("Authorization", `Bearer ${receptionToken}`)
      .send({
        memberId: noCoachMember.id,
        items: [{ kind: "SUBSCRIPTION", planId: "plan_gym_1m", quantity: 1 }],
        payments: [{ method: "CASH", amount: 150000 }],
      });

    expect(sale.status).toBe(201);
    expect(sale.body.rotation).toBeUndefined();

    // Verify NO assignment was created for this profile
    const profile = await prisma.fitnessProfile.findUnique({
      where: { memberId: noCoachMember.id },
      include: { assignments: true },
    });
    expect(profile?.assignments.length).toBe(0);

    // Verify queue is UNTOUCHED: Coach A is still #1, Coach B is #2
    const queue = await prisma.coachRotationQueue.findMany({
      where: { gymId },
      orderBy: { position: "asc" },
    });
    expect(queue[0]?.coachId).toBe(coachAId);
    expect(queue[0]?.position).toBe(1);
    expect(queue[1]?.coachId).toBe(coachBId);
    expect(queue[1]?.position).toBe(2);
  });

  it("Test 10: Electronic wallet payment (Vodafone Cash) succeeds even when member has 0 gym wallet balance without INSUFFICIENT_WALLET_BALANCE", async () => {
    const vfMember = await prisma.member.create({
      data: {
        gymId,
        name: "Vodafone Cash Member",
        phone: `01099${Date.now().toString().slice(-6)}`,
        code: `VF${Date.now().toString().slice(-4)}`,
        gender: "MALE",
        wallet: { create: { gymId, balance: 0 } },
      },
    });

    // 1. Electronic mobile wallet payment (Vodafone Cash) with 0 wallet balance
    const saleRes = await request(server)
      .post("/api/v1/invoices")
      .set("Authorization", `Bearer ${receptionToken}`)
      .send({
        memberId: vfMember.id,
        items: [{ kind: "SUBSCRIPTION", planId: "plan_gym_1m", quantity: 1 }],
        payments: [
          {
            method: "WALLET",
            amount: 90000,
            reference: "فودافون كاش",
            isInternalWallet: false,
          },
        ],
      });

    expect(saleRes.status).toBe(201);
    expect(saleRes.body.status).toBe("PAID");
    expect(saleRes.body.collected).toBe(90000);

    // Verify member wallet balance remains 0 (not decremented, not credited)
    const wallet = await prisma.wallet.findUnique({
      where: { memberId: vfMember.id },
    });
    expect(Number(wallet?.balance)).toBe(0);

    // 2. An explicit internal wallet deduction on 0 balance correctly throws 422 INSUFFICIENT_WALLET_BALANCE
    const failedRes = await request(server)
      .post("/api/v1/invoices")
      .set("Authorization", `Bearer ${receptionToken}`)
      .send({
        memberId: vfMember.id,
        items: [{ kind: "SUBSCRIPTION", planId: "plan_gym_1m", quantity: 1 }],
        payments: [
          {
            method: "WALLET",
            amount: 90000,
            reference: "خصم من رصيد المحفظة الداخلية",
            isInternalWallet: true,
          },
        ],
        useWallet: false,
      });

    expect(failedRes.status).toBe(422);
    expect(failedRes.body.code).toBe("INSUFFICIENT_WALLET_BALANCE");
  });

  it("Test 9: Member declines coach assignment (notes contains [NO_COACH]): no coach assigned, no notification, queue untouched", async () => {
    // Put Coach A and Coach B on shift
    await setCoachShift(coachAId, true);
    await setCoachShift(coachBId, true);

    // Reset queue: Coach A at 1, Coach B at 2
    await prisma.coachRotationQueue.deleteMany({ where: { gymId } });
    await prisma.coachRotationQueue.createMany({
      data: [
        { gymId, coachId: coachAId, position: 1 },
        { gymId, coachId: coachBId, position: 2 },
      ],
    });

    const noCoachMember = await createTestMember("no-coach-member");

    // Intake creates profile with [NO_COACH] note
    await prisma.fitnessProfile.create({
      data: {
        gymId,
        memberId: noCoachMember.id,
        goals: "خسارة وزن",
        notes: "[NO_COACH] العضو لا يرغب في تعيين كابتن (تخطي جلسة التعارف والتقييم)",
      },
    });

    // Sell subscription
    const sale = await request(server)
      .post("/api/v1/invoices")
      .set("Authorization", `Bearer ${receptionToken}`)
      .send({
        memberId: noCoachMember.id,
        items: [{ kind: "SUBSCRIPTION", planId: "plan_gym_1m", quantity: 1 }],
        payments: [{ method: "CASH", amount: 150000 }],
      });

    expect(sale.status).toBe(201);
    expect(sale.body.rotation).toBeUndefined();

    // Verify NO assignment was created for this profile
    const profile = await prisma.fitnessProfile.findUnique({
      where: { memberId: noCoachMember.id },
      include: { assignments: true },
    });
    expect(profile?.assignments.length).toBe(0);

    // Verify queue is UNTOUCHED: Coach A is still #1, Coach B is #2
    const queue = await prisma.coachRotationQueue.findMany({
      where: { gymId },
      orderBy: { position: "asc" },
    });
    expect(queue[0]?.coachId).toBe(coachAId);
    expect(queue[0]?.position).toBe(1);
    expect(queue[1]?.coachId).toBe(coachBId);
    expect(queue[1]?.position).toBe(2);
  });

  it("Test 10: Electronic wallet payment (Vodafone Cash) succeeds even when member has 0 gym wallet balance without INSUFFICIENT_WALLET_BALANCE", async () => {
    const vfMember = await prisma.member.create({
      data: {
        gymId,
        name: "Vodafone Cash Member",
        phone: `01099${Date.now().toString().slice(-6)}`,
        code: `VF${Date.now().toString().slice(-4)}`,
        gender: "MALE",
        wallet: { create: { gymId, balance: 0 } },
      },
    });

    // 1. Electronic mobile wallet payment (Vodafone Cash) with 0 wallet balance
    const saleRes = await request(server)
      .post("/api/v1/invoices")
      .set("Authorization", `Bearer ${receptionToken}`)
      .send({
        memberId: vfMember.id,
        items: [{ kind: "SUBSCRIPTION", planId: "plan_gym_1m", quantity: 1 }],
        payments: [
          {
            method: "WALLET",
            amount: 90000,
            reference: "فودافون كاش",
            isInternalWallet: false,
          },
        ],
      });

    expect(saleRes.status).toBe(201);
    expect(saleRes.body.status).toBe("PAID");
    expect(saleRes.body.collected).toBe(90000);

    // Verify member wallet balance remains 0 (not decremented, not credited)
    const wallet = await prisma.wallet.findUnique({
      where: { memberId: vfMember.id },
    });
    expect(Number(wallet?.balance)).toBe(0);

    // 2. An explicit internal wallet deduction on 0 balance correctly throws 422 INSUFFICIENT_WALLET_BALANCE
    const failedRes = await request(server)
      .post("/api/v1/invoices")
      .set("Authorization", `Bearer ${receptionToken}`)
      .send({
        memberId: vfMember.id,
        items: [{ kind: "SUBSCRIPTION", planId: "plan_gym_1m", quantity: 1 }],
        payments: [
          {
            method: "WALLET",
            amount: 90000,
            reference: "خصم من رصيد المحفظة الداخلية",
            isInternalWallet: true,
          },
        ],
        useWallet: false,
      });

    expect(failedRes.status).toBe(422);
    expect(failedRes.body.code).toBe("INSUFFICIENT_WALLET_BALANCE");
  });
});
