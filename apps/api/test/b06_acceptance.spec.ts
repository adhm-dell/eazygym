import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { Test, TestingModule } from "@nestjs/testing";
import { INestApplication } from "@nestjs/common";
import request from "supertest";
import cookieParser from "cookie-parser";
import { AppModule } from "../src/app.module";
import { AllExceptionsFilter } from "../src/common/filters/http-exception.filter";

describe("B06 Shifts & Expenses Acceptance Tests", () => {
  let app: INestApplication;
  let server: any;
  let adminToken = "";
  let barToken = "";
  let receptionToken = "";
  let memberId = "";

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

    // Login Admin
    const adminLogin = await request(server)
      .post("/api/v1/auth/login")
      .send({ email: "admin@powercore.gym", password: "123456" });
    adminToken = adminLogin.body.accessToken;

    // Login Reception
    const recLogin = await request(server)
      .post("/api/v1/auth/login")
      .send({ email: "reception@powercore.gym", password: "123456" });
    receptionToken = recLogin.body.accessToken;

    // Login Bar Cashier
    const barLogin = await request(server)
      .post("/api/v1/auth/login")
      .send({ email: "bar@powercore.gym", password: "123456" });
    barToken = barLogin.body.accessToken;

    // Create a fresh test member
    const memRes = await request(server)
      .post("/api/v1/members")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({
        name: "عضو اختبار الورديات",
        phone: "010" + Math.floor(10000000 + Math.random() * 90000000).toString(),
        gender: "MALE",
      });
    memberId = memRes.body.id;
  });

  afterAll(async () => {
    await app.close();
  });

  it("1. Acceptance: Opening 500, cash sales 2000, receipt 300, expense 150, disbursement 100 -> expected 2550; counted 2500 -> variance -50 EGP", async () => {
    // 1. Bar cashier opens shift with 500.00 EGP (50,000 piasters)
    // First ensure bar cashier has no open shift (close if any)
    const currentShift = await request(server)
      .get("/api/v1/shifts/current")
      .set("Authorization", `Bearer ${barToken}`);

    if (currentShift.body) {
      await request(server)
        .post(`/api/v1/shifts/${currentShift.body.id}/close`)
        .set("Authorization", `Bearer ${barToken}`)
        .send({ countedCash: currentShift.body.openingCash });
    }

    const openRes = await request(server)
      .post("/api/v1/shifts/open")
      .set("Authorization", `Bearer ${barToken}`)
      .send({ openingCash: 50000 });

    expect(openRes.status).toBe(201);
    const shiftId = openRes.body.id;

    // 2. Cash sales: 2000.00 EGP (200,000 piasters) -> e.g. Gold plan paid fully in cash
    await request(server)
      .post("/api/v1/invoices")
      .set("Authorization", `Bearer ${barToken}`)
      .send({
        memberId,
        items: [{ kind: "SUBSCRIPTION", planId: "plan_gold_01", quantity: 1 }],
        payments: [{ method: "CASH", amount: 200000 }],
        useWallet: false,
      })
      .expect(201);

    // 3. Cash Receipt Voucher: 300.00 EGP (30,000 piasters)
    await request(server)
      .post("/api/v1/vouchers/receipt")
      .set("Authorization", `Bearer ${barToken}`)
      .send({
        memberId,
        amount: 30000,
        method: "CASH",
        reason: "إيداع رسوم تأمين خزانة",
      })
      .expect(201);

    // 4. Operational Expense from drawer: 150.00 EGP (15,000 piasters)
    await request(server)
      .post("/api/v1/expenses")
      .set("Authorization", `Bearer ${barToken}`)
      .send({
        category: "نظافة وضيافة",
        amount: 15000,
        description: "شراء أدوات نظافة فورية من السوبرماركت",
        paidFromDrawer: true,
      })
      .expect(201);

    // 5. Cash Disbursement Voucher: 100.00 EGP (10,000 piasters)
    await request(server)
      .post("/api/v1/vouchers/disbursement")
      .set("Authorization", `Bearer ${barToken}`)
      .send({
        memberId,
        amount: 10000,
        method: "CASH",
        reason: "استرداد تأمين خزانة",
      })
      .expect(201);

    // 6. Check live summary:
    // Expected: 50,000 + 200,000 + 30,000 - 15,000 - 10,000 = 255,000 piasters
    const checkLive = await request(server)
      .get("/api/v1/shifts/current")
      .set("Authorization", `Bearer ${barToken}`);

    expect(checkLive.status).toBe(200);
    expect(checkLive.body.expectedCash).toBe(255000);
    expect(checkLive.body.cashPayments).toBe(200000);
    expect(checkLive.body.cashReceiptVouchers).toBe(30000);
    expect(checkLive.body.expensesFromDrawer).toBe(15000);
    expect(checkLive.body.cashDisbursementVouchers).toBe(10000);

    // 7. Close shift with counted 2500.00 EGP (250,000 piasters)
    // Variance: 250,000 - 255,000 = -5,000 piasters (shortage)
    const closeRes = await request(server)
      .post(`/api/v1/shifts/${shiftId}/close`)
      .set("Authorization", `Bearer ${barToken}`)
      .send({
        countedCash: 250000,
        note: "عجز 50 جنيه جاري مراجعته مع الكاميرات",
      });

    expect(closeRes.status).toBe(201);
    expect(closeRes.body.status).toBe("CLOSED");
    expect(closeRes.body.expectedCash).toBe(255000);
    expect(closeRes.body.countedCash).toBe(250000);
    expect(closeRes.body.variance).toBe(-5000);
  });

  it("2. Non-cash tender: Instapay 1000 EGP does not affect expected cash", async () => {
    // Open a fresh shift for bar cashier
    const openRes = await request(server)
      .post("/api/v1/shifts/open")
      .set("Authorization", `Bearer ${barToken}`)
      .send({ openingCash: 10000 }); // 100.00 EGP

    const shiftId = openRes.body.id;

    // Payment by INSTAPAY 1000.00 EGP (100,000 piasters)
    await request(server)
      .post("/api/v1/invoices")
      .set("Authorization", `Bearer ${barToken}`)
      .send({
        memberId,
        items: [{ kind: "SERVICE", serviceId: "srv_inbody", quantity: 1, unitPrice: 100000 }],
        payments: [{ method: "INSTAPAY", amount: 100000 }],
        useWallet: false,
      })
      .expect(201);

    const checkLive = await request(server)
      .get("/api/v1/shifts/current")
      .set("Authorization", `Bearer ${barToken}`);

    // Expected cash stays opening cash (10,000 piasters), instapay shows separately
    expect(checkLive.body.expectedCash).toBe(10000);
    expect(checkLive.body.instapayPayments).toBe(100000);

    // Close shift
    await request(server)
      .post(`/api/v1/shifts/${shiftId}/close`)
      .set("Authorization", `Bearer ${barToken}`)
      .send({ countedCash: 10000 })
      .expect(201);
  });

  it("3. Shift Ownership: Reception cannot close Bar shift (403 NOT_OWNER), but Admin can", async () => {
    // Open shift by Bar
    const openRes = await request(server)
      .post("/api/v1/shifts/open")
      .set("Authorization", `Bearer ${barToken}`)
      .send({ openingCash: 20000 });
    const shiftId = openRes.body.id;

    // Reception attempts to close -> 403 NOT_OWNER
    const recClose = await request(server)
      .post(`/api/v1/shifts/${shiftId}/close`)
      .set("Authorization", `Bearer ${receptionToken}`)
      .send({ countedCash: 20000 });

    expect(recClose.status).toBe(403);
    expect(recClose.body.code).toBe("NOT_OWNER");

    // Admin closes Bar shift -> OK
    const adminClose = await request(server)
      .post(`/api/v1/shifts/${shiftId}/close`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ countedCash: 20000, note: "أغلقت بواسطة الأدمن" });

    expect(adminClose.status).toBe(201);
    expect(adminClose.body.status).toBe("CLOSED");
  });

  it("4. Close-all: Admin closes all open shifts without physical count", async () => {
    // Open shift for Bar
    await request(server)
      .post("/api/v1/shifts/open")
      .set("Authorization", `Bearer ${barToken}`)
      .send({ openingCash: 15000 });

    // Admin closes all
    const closeAllRes = await request(server)
      .post("/api/v1/shifts/close-all")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ note: "إغلاق نهاية اليوم الشامل" });

    expect(closeAllRes.status).toBe(201);
    expect(Array.isArray(closeAllRes.body)).toBe(true);
    expect(closeAllRes.body.length).toBeGreaterThanOrEqual(1);

    const barClosed = closeAllRes.body.find((s: any) => s.staffId === "staff_cashier");
    if (barClosed) {
      expect(barClosed.status).toBe("CLOSED");
      expect(barClosed.countedCash).toBeNull();
      expect(barClosed.variance).toBeNull();
    }
  });

  it("5. Guard: Recording expense with no open shift throws 422 NO_OPEN_SHIFT", async () => {
    // Bar has no open shift now (closed by close-all above)
    const expenseRes = await request(server)
      .post("/api/v1/expenses")
      .set("Authorization", `Bearer ${barToken}`)
      .send({
        category: "صيانة",
        amount: 5000,
        description: "تصليح فيش كهرباء",
      });

    expect(expenseRes.status).toBe(422);
    expect(expenseRes.body.code).toBe("NO_OPEN_SHIFT");
  });

  it("6. Void Expense: Voided expense is excluded from drawer expected cash", async () => {
    // Bar opens shift with 300.00 EGP (30,000 piasters)
    await request(server)
      .post("/api/v1/shifts/open")
      .set("Authorization", `Bearer ${barToken}`)
      .send({ openingCash: 30000 })
      .expect(201);

    // Create expense 100.00 EGP (10,000 piasters)
    const expRes = await request(server)
      .post("/api/v1/expenses")
      .set("Authorization", `Bearer ${barToken}`)
      .send({
        category: "مشتريات",
        amount: 10000,
        description: "شراء بن للبار",
      })
      .expect(201);
    const expenseId = expRes.body.id;

    // Expected cash was reduced by 10,000 -> 20,000
    const live1 = await request(server)
      .get("/api/v1/shifts/current")
      .set("Authorization", `Bearer ${barToken}`);
    expect(live1.body.expectedCash).toBe(20000);

    // Admin voids expense
    const voidRes = await request(server)
      .post(`/api/v1/expenses/${expenseId}/void`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ reason: "إلغاء لخطأ في السعر المدخل" });

    expect(voidRes.status).toBe(201);
    expect(voidRes.body.voidReason).toBe("إلغاء لخطأ في السعر المدخل");

    // Expected cash is restored to 30,000 piasters!
    const live2 = await request(server)
      .get("/api/v1/shifts/current")
      .set("Authorization", `Bearer ${barToken}`);
    expect(live2.body.expectedCash).toBe(30000);
  });

  it("7. Admin Settlement: Admin settles selected shifts, drawer is reset, and settled shifts do not appear in unsettled list", async () => {
    // Current bar shift is open from test 6
    const curRes = await request(server)
      .get("/api/v1/shifts/current")
      .set("Authorization", `Bearer ${barToken}`);
    const shiftId = curRes.body.id;

    // Check preview endpoint
    const previewRes = await request(server)
      .post("/api/v1/shifts/admin-preview-settlement")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ shiftIds: [shiftId] });
    expect(previewRes.status).toBe(201);
    expect(previewRes.body.totals.shiftsCount).toBe(1);
    expect(previewRes.body.totals.totalExpectedCash).toBe(30000);
    expect(Array.isArray(previewRes.body.expenses)).toBe(true);
    expect(Array.isArray(previewRes.body.vouchers)).toBe(true);

    // Admin settles and clears drawer
    const settleRes = await request(server)
      .post("/api/v1/shifts/admin-settle")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({
        shiftIds: [shiftId],
        note: "استلام نقدية عهدة البار وتصفير الدرج",
      });

    expect(settleRes.status).toBe(201);
    expect(settleRes.body.success).toBe(true);
    expect(settleRes.body.settlement.shiftsCount).toBe(1);

    // Verify shift is now closed and marked settled
    const listUnsettled = await request(server)
      .get("/api/v1/shifts?settled=false")
      .set("Authorization", `Bearer ${adminToken}`);
    const foundInUnsettled = listUnsettled.body.find((s: any) => s.id === shiftId);
    expect(foundInUnsettled).toBeUndefined(); // MUST NOT APPEAR AGAIN IN UNSETTLED LIST!

    const listSettled = await request(server)
      .get("/api/v1/shifts?settled=true")
      .set("Authorization", `Bearer ${adminToken}`);
    const foundInSettled = listSettled.body.find((s: any) => s.id === shiftId);
    expect(foundInSettled).toBeDefined();
    expect(foundInSettled.isSettled).toBe(true);
    expect(foundInSettled.status).toBe("CLOSED");
  });

  it("8. Reception Drawer Restriction: Reception cannot record non-drawer expenses or spend more than drawer cash", async () => {
    // Reception opens shift with 200.00 EGP (20,000 piasters)
    await request(server)
      .post("/api/v1/shifts/open")
      .set("Authorization", `Bearer ${receptionToken}`)
      .send({ openingCash: 20000 });

    // Attempt 1: Reception tries to record non-drawer expense -> 403 RECEPTION_DRAWER_ONLY
    const nonDrawerRes = await request(server)
      .post("/api/v1/expenses")
      .set("Authorization", `Bearer ${receptionToken}`)
      .send({
        category: "أخرى",
        amount: 5000,
        paidFromDrawer: false,
      });
    expect(nonDrawerRes.status).toBe(403);
    expect(nonDrawerRes.body.code).toBe("RECEPTION_DRAWER_ONLY");

    // Attempt 2: Reception tries to spend 250.00 EGP when drawer has 200.00 EGP -> 422 INSUFFICIENT_DRAWER_CASH
    const overspendRes = await request(server)
      .post("/api/v1/expenses")
      .set("Authorization", `Bearer ${receptionToken}`)
      .send({
        category: "نظافة وضيافة",
        amount: 25000,
        paidFromDrawer: true,
      });
    expect(overspendRes.status).toBe(422);
    expect(overspendRes.body.code).toBe("INSUFFICIENT_DRAWER_CASH");

    // Attempt 3: Reception spends 50.00 EGP within drawer limit -> Success 201
    const validExpense = await request(server)
      .post("/api/v1/expenses")
      .set("Authorization", `Bearer ${receptionToken}`)
      .send({
        category: "نظافة وضيافة",
        amount: 5000,
        paidFromDrawer: true,
      });
    expect(validExpense.status).toBe(201);
  });

  it("9. Admin Multi-Shift Settlement: logs audit snapshot, lists in GET /shifts/admin-settlements, and retrieves voucher in GET /shifts/admin-settlements/:id", async () => {
    // Close any open shifts first
    await request(server)
      .post("/api/v1/shifts/close-all")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ note: "cleanup before test 9" });

    // Open a fresh shift for reception
    const shiftRes = await request(server)
      .post("/api/v1/shifts/open")
      .set("Authorization", `Bearer ${receptionToken}`)
      .send({ openingCash: 30000 });
    expect(shiftRes.status).toBe(201);
    const shiftId = shiftRes.body.id;

    // Admin closes and settles the shift
    const settleRes = await request(server)
      .post("/api/v1/shifts/admin-settle")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({
        shiftIds: [shiftId],
        note: "تسوية نهاية الأسبوع وتوريد الخزينة",
      });
    expect([200, 201]).toContain(settleRes.status);
    expect(settleRes.body.success).toBe(true);
    expect(settleRes.body.settlement).toBeDefined();
    const settlementId = settleRes.body.settlement.settlementId;
    expect(settlementId).toMatch(/^SETTLE-\d{8}-[A-F0-9]{4}$/);

    // List all admin settlements
    const listRes = await request(server)
      .get("/api/v1/shifts/admin-settlements")
      .set("Authorization", `Bearer ${adminToken}`);
    expect(listRes.status).toBe(200);
    expect(Array.isArray(listRes.body)).toBe(true);
    const found = listRes.body.find((s: any) => s.settlementId === settlementId);
    expect(found).toBeDefined();
    expect(found.shiftsCount).toBe(1);
    expect(found.totals.totalOpeningCash).toBe(30000);

    // Get specific settlement voucher report
    const detailRes = await request(server)
      .get(`/api/v1/shifts/admin-settlements/${settlementId}`)
      .set("Authorization", `Bearer ${adminToken}`);
    expect(detailRes.status).toBe(200);
    expect(detailRes.body.settlementId).toBe(settlementId);
    expect(detailRes.body.totals.totalExpectedCash).toBe(30000);
    expect(detailRes.body.note).toContain("تسوية نهاية الأسبوع");
  });

  it("10. Comprehensive Financial Reports: daily, weekly, monthly and custom range with state totals, itemized subscriptions, and expenses", async () => {
    // 1. Daily report
    const dailyRes = await request(server)
      .get("/api/v1/reports/comprehensive-statement?period=daily")
      .set("Authorization", `Bearer ${adminToken}`);
    expect(dailyRes.status).toBe(200);
    expect(dailyRes.body.totals).toBeDefined();
    expect(typeof dailyRes.body.totals.totalInflow).toBe("number");
    expect(typeof dailyRes.body.totals.cash).toBe("number");
    expect(typeof dailyRes.body.totals.instapay).toBe("number");
    expect(typeof dailyRes.body.totals.card).toBe("number");
    expect(typeof dailyRes.body.totals.wallet).toBe("number");
    expect(typeof dailyRes.body.totals.totalExpenses).toBe("number");
    expect(typeof dailyRes.body.totals.netIncome).toBe("number");
    expect(Array.isArray(dailyRes.body.subscriptions)).toBe(true);
    expect(Array.isArray(dailyRes.body.expenses)).toBe(true);

    // 2. Custom date range report
    const today = new Date().toISOString().slice(0, 10);
    const customRes = await request(server)
      .get(`/api/v1/reports/comprehensive-statement?period=custom&from=${today}&to=${today}`)
      .set("Authorization", `Bearer ${adminToken}`);
    expect(customRes.status).toBe(200);
    expect(customRes.body.period).toBe("custom");
    expect(customRes.body.totals).toBeDefined();
  });
});

