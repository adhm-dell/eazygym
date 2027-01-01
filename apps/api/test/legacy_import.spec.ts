import { describe, it, expect, beforeAll, afterAll } from "vitest";
import * as fs from "fs";
import * as path from "path";
import { PrismaService } from "../src/prisma/prisma.service";
import { AuditService } from "../src/modules/audit/audit.service";
import { LegacyImportService } from "../src/modules/legacy-import/legacy-import.service";

const sqlPath = path.resolve(__dirname, "../../../../Gym_db.sql");
const hasRealDump = fs.existsSync(sqlPath);

describe.skipIf(!hasRealDump)("LegacyImportService (Gym_db.sql E2E)", () => {
  let prisma: PrismaService;
  let service: LegacyImportService;
  let gymId = "";
  let adminId = "";

  beforeAll(async () => {
    prisma = new PrismaService();
    await prisma.$connect();
    const audit = new AuditService(prisma);
    service = new LegacyImportService(prisma, audit);

    const slug = `legacy-test-${Date.now()}`;
    const gym = await prisma.gym.create({
      data: { name: "Legacy Import Test Gym", slug },
    });
    gymId = gym.id;

    const admin = await prisma.staff.create({
      data: {
        gymId,
        name: "Legacy Test Admin",
        email: `${slug}@test.local`,
        passwordHash: "$2a$10$dummyhashdummyhashdummyhashdummyhashdummyhashdummyha",
        role: "GYM_ADMIN",
      },
    });
    adminId = admin.id;
  });

  afterAll(async () => {
    if (gymId) {
      await prisma.auditLog.deleteMany({ where: { gymId } });
      await prisma.coachTrainee.deleteMany({ where: { gymId } });
      await prisma.coachAssignment.deleteMany({ where: { subscription: { gymId } } });
      await prisma.subscriptionFreeze.deleteMany({ where: { subscription: { gymId } } });
      await prisma.subscription.deleteMany({ where: { gymId } });
      await prisma.paymentAllocation.deleteMany({ where: { gymId } });
      await prisma.payment.deleteMany({ where: { gymId } });
      await prisma.invoiceItem.deleteMany({ where: { invoice: { gymId } } });
      await prisma.invoice.deleteMany({ where: { gymId } });
      await prisma.shift.deleteMany({ where: { gymId } });
      await prisma.wallet.deleteMany({ where: { gymId } });
      await prisma.member.deleteMany({ where: { gymId } });
      await prisma.plan.deleteMany({ where: { gymId } });
      await prisma.staff.deleteMany({ where: { gymId } });
      await prisma.gym.delete({ where: { id: gymId } });
    }
    await prisma.$disconnect();
  });

  it("previews, executes full import, and is 100% idempotent on re-import", async () => {
    const opts = {
      memberScope: "ALL_MEMBERS" as const,
      subscriptionScope: "ACTIVE_AND_FROZEN" as const,
      passwordMode: "BARCODE" as const,
      importCoaches: true,
      referenceDate: "2026-12-31T00:00:00Z",
    };

    const preview = await service.preview(gymId, sqlPath, opts);
    console.log("Preview parseTimeMs:", preview.parseTimeMs);
    console.log("Preview summary:", preview.summary);
    expect(preview.summary.membersToCreate).toBe(7326);
    expect(preview.summary.walkInSkipped).toBe(3);
    expect(preview.summary.subscriptionsToImport).toBeGreaterThan(1000);
    expect(preview.summary.subscriptionsWithDebt).toBeGreaterThan(200);
    expect(preview.warnings.some((w) => w.includes("***TRIAL***"))).toBe(false);

    const res1 = await service.execute(gymId, adminId, sqlPath, opts);
    console.log("Execute #1 durationMs:", res1.durationMs, res1.imported);
    expect(res1.imported.membersCreated).toBe(7326);
    expect(res1.imported.walletsCreated).toBe(7326);
    expect(res1.imported.subscriptionsCreated).toBe(preview.summary.subscriptionsToImport);
    expect(res1.imported.invoicesCreated).toBe(preview.summary.subscriptionsToImport);
    expect(res1.imported.freezesCreated).toBe(preview.summary.frozenSubscriptions);
    expect(res1.imported.coachesCreated).toBeGreaterThan(15);
    expect(res1.imported.plansCreated).toBeGreaterThan(10);

    // Re-running must be 100% idempotent
    const res2 = await service.execute(gymId, adminId, sqlPath, opts);
    console.log("Execute #2 durationMs:", res2.durationMs, res2.imported);
    expect(res2.imported.membersCreated).toBe(0);
    expect(res2.imported.plansCreated).toBe(0);
    expect(res2.imported.coachesCreated).toBe(0);
    expect(res2.imported.subscriptionsCreated).toBe(0);
    expect(res2.imported.subscriptionsSkippedExisting).toBe(preview.summary.subscriptionsToImport);
  }, 60000);
});
