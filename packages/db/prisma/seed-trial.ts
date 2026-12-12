/**
 * packages/db/prisma/seed-trial.ts
 * Seeds a clean trial environment:
 *  - Bootstraps the Gym + GYM_ADMIN (+ optional SUPER_ADMIN) from .env
 *  - Adds sample Staff (RECEPTION, BAR_CASHIER, COACHES)
 *  - Adds sample ClassSchedules for CLASS plans
 *  - Adds diverse Plans across all PlanKind values (GYM, PT, CLASS)
 *  - Adds sample Members (with empty Wallets)
 *
 * Intentionally creates NO subscriptions, NO invoices, NO payments, NO shifts, NO access logs.
 * Idempotent (safe to run multiple times).
 */
import * as fs from "fs";
import * as path from "path";
import { PrismaClient, PlanKind, StaffRole } from "@prisma/client";
import * as bcrypt from "bcryptjs";
import { bootstrap } from "./bootstrap";

function loadEnvFile() {
  const candidates = [
    path.resolve(process.cwd(), ".env"),
    path.resolve(__dirname, "../.env"),
    path.resolve(__dirname, "../../.env"),
    path.resolve(__dirname, "../../../.env"),
  ];
  for (const p of candidates) {
    if (fs.existsSync(p)) {
      const content = fs.readFileSync(p, "utf-8");
      for (const line of content.split(/\r?\n/)) {
        const trimmed = line.trim();
        if (!trimmed || trimmed.startsWith("#")) continue;
        const eqIdx = trimmed.indexOf("=");
        if (eqIdx > 0) {
          const key = trimmed.slice(0, eqIdx).trim();
          let val = trimmed.slice(eqIdx + 1).trim();
          if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
            val = val.slice(1, -1);
          }
          if (process.env[key] === undefined) {
            process.env[key] = val;
          }
        }
      }
    }
  }
}
loadEnvFile();

const TRIAL_STAFF_PASSWORD = process.env.TRIAL_STAFF_PASSWORD || "trial123456";

async function seedTrial() {
  const prisma = new PrismaClient();
  try {
    const { gymId, slug, adminEmail } = await bootstrap(prisma);
    const passwordHash = await bcrypt.hash(TRIAL_STAFF_PASSWORD, 12);

    // 1. Staff (RECEPTION, BAR_CASHIER, 9 COACHES across 3 shifts)
    type CoachShiftWindow = { label: string; startTime: string; endTime: string };
    const SHIFT_MORNING: CoachShiftWindow = { label: "صباحية", startTime: "06:00", endTime: "14:00" };
    const SHIFT_EVENING: CoachShiftWindow = { label: "مسائية", startTime: "14:00", endTime: "22:00" };
    const SHIFT_NIGHT: CoachShiftWindow = { label: "ليلية", startTime: "22:00", endTime: "06:00" };

    const staffList: Array<{
      name: string;
      email: string;
      role: StaffRole;
      baseSalary: number;
      shift?: CoachShiftWindow;
    }> = [
      {
        name: "سارة حسن (استقبال)",
        email: "reception@fr3on.com",
        role: StaffRole.RECEPTION,
        baseSalary: 6500,
      },
      {
        name: "عمر خالد (كاشير البار)",
        email: "cashier@fr3on.com",
        role: StaffRole.BAR_CASHIER,
        baseSalary: 5500,
      },
      // Shift 1: Morning (06:00 - 14:00) - 3 coaches
      {
        name: "كابتن أحمد علي (صباحي - لياقة وبرايفت)",
        email: "coach.ahmed@fr3on.com",
        role: StaffRole.COACH,
        baseSalary: 8000,
        shift: SHIFT_MORNING,
      },
      {
        name: "كابتن طارق الديب (صباحي - كمال أجسام)",
        email: "coach.tarek@fr3on.com",
        role: StaffRole.COACH,
        baseSalary: 8500,
        shift: SHIFT_MORNING,
      },
      {
        name: "كابتن منى زكي (صباحي - فتنس وكلاسات)",
        email: "coach.mona@fr3on.com",
        role: StaffRole.COACH,
        baseSalary: 7500,
        shift: SHIFT_MORNING,
      },
      // Shift 2: Evening (14:00 - 22:00) - 3 coaches
      {
        name: "كابتن خالد جمال (مسائي - قوة بدنية)",
        email: "coach.khaled@fr3on.com",
        role: StaffRole.COACH,
        baseSalary: 8000,
        shift: SHIFT_EVENING,
      },
      {
        name: "كابتن عمر فؤاد (مسائي - كروس فت)",
        email: "coach.omar@fr3on.com",
        role: StaffRole.COACH,
        baseSalary: 8200,
        shift: SHIFT_EVENING,
      },
      {
        name: "كابتن ياسر نبيل (مسائي - تأهيل ولياقة)",
        email: "coach.yasser@fr3on.com",
        role: StaffRole.COACH,
        baseSalary: 7800,
        shift: SHIFT_EVENING,
      },
      // Shift 3: Night (22:00 - 06:00) - 3 coaches
      {
        name: "كابتن مصطفى سعيد (ليلي - كمال أجسام)",
        email: "coach.mostafa@fr3on.com",
        role: StaffRole.COACH,
        baseSalary: 8500,
        shift: SHIFT_NIGHT,
      },
      {
        name: "كابتن حسن إبراهيم (ليلي - لياقة وتخسيس)",
        email: "coach.hassan@fr3on.com",
        role: StaffRole.COACH,
        baseSalary: 7800,
        shift: SHIFT_NIGHT,
      },
      {
        name: "كابتن نادية كمال (ليلية - فتنس)",
        email: "coach.nadia@fr3on.com",
        role: StaffRole.COACH,
        baseSalary: 7600,
        shift: SHIFT_NIGHT,
      },
    ];

    const coachesByEmail = new Map<string, string>();
    const coachShiftsToSeed: Array<{ coachId: string; shift: CoachShiftWindow }> = [];
    let rotationPosition = 1;

    for (const s of staffList) {
      const staff = await prisma.staff.upsert({
        where: { email: s.email },
        update: {
          gymId,
          name: s.name,
          role: s.role,
          baseSalary: s.baseSalary,
          isActive: true,
        },
        create: {
          gymId,
          name: s.name,
          email: s.email,
          passwordHash,
          role: s.role,
          baseSalary: s.baseSalary,
          isActive: true,
        },
      });
      if (s.role === StaffRole.COACH) {
        coachesByEmail.set(s.email, staff.id);
        if (s.shift) {
          coachShiftsToSeed.push({ coachId: staff.id, shift: s.shift });
        }
        for (const queueKind of ["FITNESS_PROFILE", "PT"] as const) {
          await prisma.coachRotationQueue.upsert({
            where: { gymId_coachId_queueKind: { gymId, coachId: staff.id, queueKind } },
            update: { position: rotationPosition },
            create: { gymId, coachId: staff.id, queueKind, position: rotationPosition },
          });
        }
        rotationPosition += 1;
      }
    }

    // 1b. Coach weekly shifts (7 days a week for each coach in their assigned shift)
    for (const { coachId, shift } of coachShiftsToSeed) {
      await prisma.coachShift.deleteMany({
        where: { gymId, coachId },
      });
      await prisma.coachShift.createMany({
        data: [0, 1, 2, 3, 4, 5, 6].map((dayOfWeek) => ({
          gymId,
          coachId,
          dayOfWeek,
          startTime: shift.startTime,
          endTime: shift.endTime,
          isActive: true,
        })),
      });
    }

    // 2. Class Schedules (for CLASS plans)
    const coachAhmedId = coachesByEmail.get("coach.ahmed@fr3on.com")!;
    const coachMonaId = coachesByEmail.get("coach.mona@fr3on.com")!;

    const scheduleDefs = [
      {
        name: "CrossFit المسائي",
        coachId: coachAhmedId,
        dayOfWeek: 0, // Sunday
        startTime: "19:00",
        endTime: "20:00",
        capacity: 15,
      },
      {
        name: "Yoga & Mobility",
        coachId: coachMonaId,
        dayOfWeek: 2, // Tuesday
        startTime: "18:00",
        endTime: "19:00",
        capacity: 20,
      },
      {
        name: "HIIT Fat Burn",
        coachId: coachMonaId,
        dayOfWeek: 4, // Thursday
        startTime: "20:00",
        endTime: "21:00",
        capacity: 18,
      },
    ];

    const scheduleIds = new Map<string, string>();
    for (const sch of scheduleDefs) {
      const existing = await prisma.classSchedule.findFirst({
        where: { gymId, name: sch.name },
      });
      const record = existing
        ? await prisma.classSchedule.update({
            where: { id: existing.id },
            data: sch,
          })
        : await prisma.classSchedule.create({
            data: { gymId, ...sch },
          });
      scheduleIds.set(sch.name, record.id);
    }

    // 3. Plans (GYM, PT, CLASS)
    const planDefs: Array<{
      name: string;
      kind: PlanKind;
      price: number;
      durationDays: number;
      grantsFloorAccess: boolean;
      totalSessions: number | null;
      sessionsPerWeek: number | null;
      freezeMaxCount: number;
      freezeMaxTotalDays: number;
      minUpfrontPercent: number | null;
      dueAfterDays: number | null;
      dueAfterPercent: number | null;
      maxInvitations: number;
      freePtSessions: number;
      commissionable: boolean;
      commissionMilestones: number;
      classScheduleId?: string | null;
    }> = [
      // GYM Plans
      {
        name: "اشتراك جيم شهري (Floor Access)",
        kind: PlanKind.GYM,
        price: 900,
        durationDays: 30,
        grantsFloorAccess: true,
        totalSessions: null,
        sessionsPerWeek: null,
        freezeMaxCount: 1,
        freezeMaxTotalDays: 7,
        minUpfrontPercent: 100,
        dueAfterDays: null,
        dueAfterPercent: null,
        maxInvitations: 1,
        freePtSessions: 0,
        commissionable: false,
        commissionMilestones: 1,
      },
      {
        name: "اشتراك جيم 3 شهور",
        kind: PlanKind.GYM,
        price: 2400,
        durationDays: 90,
        grantsFloorAccess: true,
        totalSessions: null,
        sessionsPerWeek: null,
        freezeMaxCount: 2,
        freezeMaxTotalDays: 14,
        minUpfrontPercent: 50,
        dueAfterDays: 14,
        dueAfterPercent: 50,
        maxInvitations: 2,
        freePtSessions: 1,
        commissionable: false,
        commissionMilestones: 1,
      },
      {
        name: "اشتراك جيم سنوي VIP",
        kind: PlanKind.GYM,
        price: 7500,
        durationDays: 365,
        grantsFloorAccess: true,
        totalSessions: null,
        sessionsPerWeek: null,
        freezeMaxCount: 4,
        freezeMaxTotalDays: 45,
        minUpfrontPercent: 50,
        dueAfterDays: 30,
        dueAfterPercent: 50,
        maxInvitations: 6,
        freePtSessions: 3,
        commissionable: false,
        commissionMilestones: 1,
      },
      {
        name: "اشتراك جيم 12 حصة (شهري)",
        kind: PlanKind.GYM,
        price: 650,
        durationDays: 30,
        grantsFloorAccess: true,
        totalSessions: 12,
        sessionsPerWeek: null,
        freezeMaxCount: 0,
        freezeMaxTotalDays: 0,
        minUpfrontPercent: 100,
        dueAfterDays: null,
        dueAfterPercent: null,
        maxInvitations: 0,
        freePtSessions: 0,
        commissionable: false,
        commissionMilestones: 1,
      },
      // PT Plans
      {
        name: "باقة تدريب شخصي PT - 8 حصص",
        kind: PlanKind.PT,
        price: 2400,
        durationDays: 30,
        grantsFloorAccess: false,
        totalSessions: 8,
        sessionsPerWeek: null,
        freezeMaxCount: 1,
        freezeMaxTotalDays: 7,
        minUpfrontPercent: 50,
        dueAfterDays: 10,
        dueAfterPercent: 50,
        maxInvitations: 0,
        freePtSessions: 0,
        commissionable: true,
        commissionMilestones: 1,
      },
      {
        name: "باقة تدريب شخصي PT - 16 حصة",
        kind: PlanKind.PT,
        price: 4400,
        durationDays: 60,
        grantsFloorAccess: false,
        totalSessions: 16,
        sessionsPerWeek: null,
        freezeMaxCount: 2,
        freezeMaxTotalDays: 14,
        minUpfrontPercent: 50,
        dueAfterDays: 14,
        dueAfterPercent: 50,
        maxInvitations: 1,
        freePtSessions: 0,
        commissionable: true,
        commissionMilestones: 2,
      },
      {
        name: "باقة PT + جيم شاملة (12 حصة)",
        kind: PlanKind.PT,
        price: 3000,
        durationDays: 30,
        grantsFloorAccess: true,
        totalSessions: 12,
        sessionsPerWeek: null,
        freezeMaxCount: 1,
        freezeMaxTotalDays: 7,
        minUpfrontPercent: 50,
        dueAfterDays: 14,
        dueAfterPercent: 50,
        maxInvitations: 1,
        freePtSessions: 0,
        commissionable: true,
        commissionMilestones: 1,
      },
      // CLASS Plans
      {
        name: "كلاس CrossFit شهري (3 حصص/أسبوع)",
        kind: PlanKind.CLASS,
        price: 1200,
        durationDays: 30,
        grantsFloorAccess: true,
        totalSessions: 12,
        sessionsPerWeek: 3,
        freezeMaxCount: 1,
        freezeMaxTotalDays: 7,
        minUpfrontPercent: 100,
        dueAfterDays: null,
        dueAfterPercent: null,
        maxInvitations: 0,
        freePtSessions: 0,
        commissionable: false,
        commissionMilestones: 1,
        classScheduleId: scheduleIds.get("CrossFit المسائي") ?? null,
      },
      {
        name: "كلاس Yoga & Fitness شهري (حصتين/أسبوع)",
        kind: PlanKind.CLASS,
        price: 1000,
        durationDays: 30,
        grantsFloorAccess: true,
        totalSessions: 8,
        sessionsPerWeek: 2,
        freezeMaxCount: 1,
        freezeMaxTotalDays: 7,
        minUpfrontPercent: 100,
        dueAfterDays: null,
        dueAfterPercent: null,
        maxInvitations: 0,
        freePtSessions: 0,
        commissionable: false,
        commissionMilestones: 1,
        classScheduleId: scheduleIds.get("Yoga & Mobility") ?? null,
      },
    ];

    for (const p of planDefs) {
      const existing = await prisma.plan.findFirst({
        where: { gymId, name: p.name },
      });
      if (existing) {
        await prisma.plan.update({
          where: { id: existing.id },
          data: { ...p, isActive: true },
        });
      } else {
        await prisma.plan.create({
          data: { gymId, ...p, isActive: true },
        });
      }
    }

    // 4. Members (with empty Wallets, NO subscriptions)
    const memberDefs = [
      { code: "MEM-001", name: "كريم محمد محمود", phone: "01010000001", gender: "MALE", email: "karim.m@example.com" },
      { code: "MEM-002", name: "نورهان أحمد سمير", phone: "01010000002", gender: "FEMALE", email: "nourhan.a@example.com" },
      { code: "MEM-003", name: "يوسف علاء الدين", phone: "01010000003", gender: "MALE", email: "youssef.a@example.com" },
      { code: "MEM-004", name: "مريم مصطفى كامل", phone: "01010000004", gender: "FEMALE", email: "mariam.m@example.com" },
      { code: "MEM-005", name: "أحمد حسام البدوي", phone: "01010000005", gender: "MALE", email: "ahmed.h@example.com" },
      { code: "MEM-006", name: "سلمى خالد إبراهيم", phone: "01010000006", gender: "FEMALE", email: "salma.k@example.com" },
      { code: "MEM-007", name: "مصطفى طارق شوقي", phone: "01010000007", gender: "MALE", email: "mostafa.t@example.com" },
      { code: "MEM-008", name: "هبة الله عادل", phone: "01010000008", gender: "FEMALE", email: "heba.a@example.com" },
    ];

    for (const m of memberDefs) {
      const member = await prisma.member.upsert({
        where: { gymId_code: { gymId, code: m.code } },
        update: {
          name: m.name,
          phone: m.phone,
          gender: m.gender,
          email: m.email,
        },
        create: {
          gymId,
          code: m.code,
          name: m.name,
          phone: m.phone,
          gender: m.gender,
          email: m.email,
        },
      });

      await prisma.wallet.upsert({
        where: { memberId: member.id },
        update: {},
        create: {
          gymId,
          memberId: member.id,
          balance: 0,
        },
      });
    }

    const [staffCount, coachShiftCount, rotationCount, planCount, memberCount, subCount, scheduleCount] = await Promise.all([
      prisma.staff.count(),
      prisma.coachShift.count({ where: { gymId } }),
      prisma.coachRotationQueue.count({ where: { gymId } }),
      prisma.plan.count({ where: { gymId } }),
      prisma.member.count({ where: { gymId } }),
      prisma.subscription.count({ where: { gymId } }),
      prisma.classSchedule.count({ where: { gymId } }),
    ]);

    console.log(
      `Trial seed complete for gym "${slug}" (admin: ${adminEmail}, trial staff password: ${TRIAL_STAFF_PASSWORD}):`,
    );
    console.log(
      `  Staff: ${staffCount} | CoachShifts: ${coachShiftCount} | RotationQueue: ${rotationCount} | Plans: ${planCount} | ClassSchedules: ${scheduleCount} | Members: ${memberCount} | Subscriptions: ${subCount}`,
    );
  } finally {
    await prisma.$disconnect();
  }
}

seedTrial().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
