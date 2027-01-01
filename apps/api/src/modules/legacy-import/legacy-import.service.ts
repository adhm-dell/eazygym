import { Injectable, BadRequestException } from "@nestjs/common";
import { randomUUID } from "crypto";
import * as bcrypt from "bcryptjs";
import { piastersToDecimal, type PlanKind, type SubscriptionStatus, type PaymentMethod, type StaffRole, CommissionEntryStatus } from "@gym/db";
import { buildMilestones, allocateCollected } from "@gym/domain";
import { PrismaService } from "../../prisma/prisma.service";
import { AuditService } from "../audit/audit.service";
import { parseLegacySqlFile, type ParsedLegacyDatabase, type SqlRow } from "./legacy-sql.parser";

export type LegacyMemberScope = "ALL_MEMBERS" | "ACTIVE_SUBSCRIPTION_MEMBERS_ONLY";
export type LegacySubscriptionScope =
  | "ACTIVE_AND_FROZEN"
  | "ACTIVE_FROZEN_AND_DEBT"
  | "ALL_HISTORY";
export type LegacyPasswordMode = "BARCODE" | "CUSTOM";

export interface LegacyImportOptions {
  memberScope?: LegacyMemberScope;
  subscriptionScope?: LegacySubscriptionScope;
  passwordMode?: LegacyPasswordMode;
  customPassword?: string;
  importCoaches?: boolean;
  updateExistingMembers?: boolean;
  referenceDate?: string; // ISO date override for testing; defaults to today
}

export interface NormalizedLegacyOptions {
  memberScope: LegacyMemberScope;
  subscriptionScope: LegacySubscriptionScope;
  passwordMode: LegacyPasswordMode;
  customPassword: string;
  importCoaches: boolean;
  updateExistingMembers: boolean;
  referenceDate: Date;
}

export interface LegacyImportPreview {
  fileSizeBytes: number;
  parseTimeMs: number;
  warnings: string[];
  summary: {
    legacyTotalMembers: number;
    walkInSkipped: number;
    membersToCreate: number;
    membersExisting: number;
    membersToUpdate: number;
    duplicatePhonesResolved: number;
    missingPhonesResolved: number;
    plansToCreate: number;
    plansExisting: number;
    coachesToCreate: number;
    coachesExisting: number;
    subscriptionsToImport: number;
    subscriptionsAlreadyImported: number;
    activeSubscriptions: number;
    frozenSubscriptions: number;
    expiredSubscriptions: number;
    subscriptionsWithDebt: number;
    totalRemainingDebtMinor: number;
  };
  sampleMembers: Array<{
    code: string;
    name: string;
    phone: string;
    phoneAdjusted: boolean;
    gender: "MALE" | "FEMALE";
    isBlocked: boolean;
    isExisting: boolean;
    activeSub?: {
      planName: string;
      kind: PlanKind;
      status: SubscriptionStatus;
      startDate: string;
      endDate: string;
      finalMinor: number;
      remainingMinor: number;
      coachName: string | null;
    } | null;
  }>;
}

export interface LegacyImportResult {
  durationMs: number;
  warnings: string[];
  imported: {
    membersCreated: number;
    membersUpdated: number;
    membersSkippedExisting: number;
    walletsCreated: number;
    duplicatePhonesResolved: number;
    plansCreated: number;
    plansReused: number;
    coachesCreated: number;
    coachesMatched: number;
    subscriptionsCreated: number;
    subscriptionsSkippedExisting: number;
    invoicesCreated: number;
    paymentsCreated: number;
    freezesCreated: number;
    coachAssignmentsCreated: number;
    totalRemainingDebtMinor: number;
  };
}

function normalizeArabicText(s: string): string {
  return s
    .trim()
    .toLowerCase()
    .replace(/[أإآ]/g, "ا")
    .replace(/ة/g, "ه")
    .replace(/ى/g, "ي")
    .replace(/\s+/g, " ");
}

const ARABIC_WORD_MAP: Record<string, string> = {
  احمد: "ahmed",
  محمد: "mohamed",
  محمود: "mahmoud",
  مصطفي: "mostafa",
  يوسف: "youssef",
  ابراهيم: "ibrahim",
  اسماعيل: "ismail",
  اسلام: "islam",
  ايهاب: "ehab",
  السيد: "elsayed",
  امير: "amir",
  ادهم: "adham",
  صلاح: "salah",
  حاتم: "hatem",
  نور: "nour",
  علي: "ali",
  عزت: "ezzat",
  خالد: "khaled",
  عمرو: "amr",
  عصام: "essam",
  ياسر: "yasser",
  هاني: "hany",
  باسل: "basel",
  مازن: "mazen",
  زياد: "ziad",
  حلمي: "helmy",
  مريم: "mariam",
  السمان: "elsamman",
  رغد: "raghad",
  تقي: "toqa",
  حنين: "haneen",
  عادل: "adel",
  تسنيم: "tasneem",
  شروق: "shorouk",
  شيماء: "shimaa",
  ولاء: "walaa",
  عامر: "amer",
  صالح: "saleh",
  ذكي: "zaki",
  زكي: "zaki",
  حمدي: "hamdy",
  زيزو: "zizo",
  عابدين: "abdeen",
  عبدين: "abdeen",
  عبد: "abdel",
  الرحمن: "rahman",
  تايسون: "tyson",
  اورتيجا: "ortega",
  مارتيلو: "martelo",
  الصيني: "elsiny",
  الجن: "elgen",
  جعفر: "gafar",
  ابو: "abo",
  قريش: "qoraish",
};

const ARABIC_CHAR_MAP: Record<string, string> = {
  ا: "a",
  أ: "a",
  إ: "e",
  آ: "a",
  ب: "b",
  ت: "t",
  ث: "th",
  ج: "g",
  ح: "h",
  خ: "kh",
  د: "d",
  ذ: "z",
  ر: "r",
  ز: "z",
  س: "s",
  ش: "sh",
  ص: "s",
  ض: "d",
  ط: "t",
  ظ: "z",
  ع: "a",
  غ: "gh",
  ف: "f",
  ق: "q",
  ك: "k",
  ل: "l",
  م: "m",
  ن: "n",
  ه: "h",
  ة: "a",
  و: "o",
  ي: "y",
  ى: "a",
  ئ: "e",
  ؤ: "o",
  ء: "",
};

function arabicNameToEmailSlug(rawName: string, fallback: string): string {
  // Strip parenthetical nicknames & titles like "د." or "كابتن"
  const cleaned = rawName
    .replace(/\([^)]*\)/g, " ")
    .replace(/(?:^|\s)(?:د\.?|كابتن|ك\.?)(?=\s|$)/g, " ")
    .trim();

  const words = cleaned
    .split(/[\s._-]+/)
    .map((w) => w.trim())
    .filter(Boolean);

  const latinParts: string[] = [];
  for (const word of words) {
    const norm = normalizeArabicText(word).replace(/[^a-z0-9\u0600-\u06FF]/g, "");
    if (!norm) continue;
    if (/^[a-z0-9]+$/.test(norm)) {
      latinParts.push(norm);
    } else if (ARABIC_WORD_MAP[norm]) {
      latinParts.push(ARABIC_WORD_MAP[norm]);
    } else {
      const translit = Array.from(norm)
        .map((ch) => ARABIC_CHAR_MAP[ch] ?? (/[a-z0-9]/.test(ch) ? ch : ""))
        .join("");
      if (translit) latinParts.push(translit);
    }
  }

  // Merge "abdel" + next word into single token ("abdelrahman")
  const merged: string[] = [];
  for (let i = 0; i < latinParts.length; i++) {
    if (latinParts[i] === "abdel" && i + 1 < latinParts.length) {
      merged.push(`abdel${latinParts[i + 1]}`);
      i++;
    } else {
      merged.push(latinParts[i]!);
    }
  }

  const slug = merged
    .slice(0, 3)
    .join(".")
    .replace(/[^a-z0-9.]/g, "")
    .replace(/\.{2,}/g, ".")
    .replace(/^\.|\.$/g, "");

  return slug || fallback;
}

function normalizeEgyptianPhone(raw: unknown): string {
  if (raw === null || raw === undefined) return "";
  let cleaned = String(raw).trim().replace(/[\s\-()+]/g, "");
  // Keep digits only
  cleaned = cleaned.replace(/[^\d]/g, "");
  if (!cleaned) return "";
  // 201XXXXXXXXX (12 digits) -> 01XXXXXXXXX
  if (/^20(1[0125]\d{8})$/.test(cleaned)) {
    return "0" + cleaned.slice(2);
  }
  // 00201XXXXXXXXX (14 digits) -> 01XXXXXXXXX
  if (/^0020(1[0125]\d{8})$/.test(cleaned)) {
    return "0" + cleaned.slice(4);
  }
  // 1XXXXXXXXX (10 digits Egyptian mobile without leading 0) -> 01XXXXXXXXX
  if (/^(1[0125]\d{8})$/.test(cleaned)) {
    return "0" + cleaned;
  }
  return cleaned;
}

function parseSqlDate(raw: unknown): Date | null {
  if (!raw || typeof raw !== "string") return null;
  const s = raw.trim();
  if (!s) return null;
  // Format: YYYY-MM-DD HH:mm:ss
  const iso = s.includes("T") ? s : s.replace(" ", "T") + "Z";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  // Access time-only dates use 1899-12-30
  if (d.getUTCFullYear() < 1920) return null;
  return d;
}

function toMinor(raw: unknown): number {
  const n = Number(raw ?? 0);
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.round(n * 100));
}

function isWalkInDummyAccount(row: SqlRow): boolean {
  const code = String(row.PlBarcode ?? "").trim();
  const name = String(row.AccNam ?? "").trim();
  if (!code || code === "0" || code === "1") return true;
  if (name === "لاعب يومي رجال" || name === "لاعب يومي سيدات") return true;
  return false;
}

function classifyPlan(planRow: SqlRow): {
  kind: PlanKind;
  grantsFloorAccess: boolean;
  commissionable: boolean;
  totalSessions: number | null;
} {
  const memType = Number(planRow.MemType ?? 23);
  const sect = Number(planRow.Sect ?? 101);
  const name = String(planRow.MemName ?? "").trim();
  const classC = Number(planRow.ClassC ?? 0);

  // Class plans: Sect 107 (كيك بوكسينج), 108 (بوكس), 109 (فنون دفاع عن النفس)
  // unless explicitly marked private/PT (e.g. "كيك بوكسينج برايفت بنات")
  const isPrivateName = /برايفت|برايفيت|برابفت|private|\bpt\b/i.test(name);
  const isPremiumOrVipName = /بريميوم|برميوم|premium|\bvip\b/i.test(name);
  const isCoachingProgramName = /نظام تدريب|نظام غذائ|10 سيشن/i.test(name);

  if ((sect === 107 || sect === 108 || sect === 109) && !isPrivateName) {
    return {
      kind: "CLASS",
      grantsFloorAccess: true,
      commissionable: false,
      totalSessions: classC > 0 && classC < Number(planRow.TotDays || 30) ? classC : null,
    };
  }

  // PT & Premium/Bundle plans: MemType=45, Sect=103, Sect=115 (VIP), or explicit PT/Premium/Coaching name
  if (
    memType === 45 ||
    sect === 103 ||
    sect === 115 ||
    isPrivateName ||
    isPremiumOrVipName ||
    isCoachingProgramName
  ) {
    const isBundle = isPremiumOrVipName || /جيم|شامل|bundle/i.test(name);
    return {
      kind: "PT",
      grantsFloorAccess: isBundle,
      commissionable: true,
      totalSessions: classC > 0 ? classC : null,
    };
  }

  // Standard GYM membership
  return {
    kind: "GYM",
    grantsFloorAccess: true,
    commissionable: false,
    totalSessions: null,
  };
}

function chunkArray<T>(items: T[], chunkSize: number): T[][] {
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += chunkSize) {
    chunks.push(items.slice(i, i + chunkSize));
  }
  return chunks;
}

@Injectable()
export class LegacyImportService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService
  ) {}

  normalizeOptions(raw?: LegacyImportOptions): NormalizedLegacyOptions {
    const memberScope: LegacyMemberScope =
      raw?.memberScope === "ACTIVE_SUBSCRIPTION_MEMBERS_ONLY"
        ? "ACTIVE_SUBSCRIPTION_MEMBERS_ONLY"
        : "ALL_MEMBERS";

    const subscriptionScope: LegacySubscriptionScope =
      raw?.subscriptionScope === "ALL_HISTORY"
        ? "ALL_HISTORY"
        : raw?.subscriptionScope === "ACTIVE_FROZEN_AND_DEBT"
        ? "ACTIVE_FROZEN_AND_DEBT"
        : "ACTIVE_AND_FROZEN";

    const passwordMode: LegacyPasswordMode =
      raw?.passwordMode === "CUSTOM" ? "CUSTOM" : "BARCODE";

    const customPassword = (raw?.customPassword || "").trim();
    if (passwordMode === "CUSTOM" && customPassword.length < 4) {
      throw new BadRequestException(
        "كلمة المرور المخصصة يجب أن لا تقل عن 4 أحرف أو أرقام"
      );
    }

    const referenceDate = raw?.referenceDate
      ? new Date(raw.referenceDate)
      : new Date();
    const startOfRefDay = new Date(
      Date.UTC(
        referenceDate.getUTCFullYear(),
        referenceDate.getUTCMonth(),
        referenceDate.getUTCDate(),
        0,
        0,
        0
      )
    );

    return {
      memberScope,
      subscriptionScope,
      passwordMode,
      customPassword,
      importCoaches: raw?.importCoaches !== false,
      updateExistingMembers: Boolean(raw?.updateExistingMembers),
      referenceDate: startOfRefDay,
    };
  }

  private async buildMigrationPlan(
    gymId: string,
    parsed: ParsedLegacyDatabase,
    opts: NormalizedLegacyOptions
  ) {
    if (parsed.accounts.length === 0 && parsed.subscriptions.length === 0) {
      throw new BadRequestException(
        'لم يتم العثور على جداول النظام القديم ("AllAcc" أو "AllEshtrak") داخل ملف SQL المرفوع. يرجى التأكد من رفع ملف Gym_db.sql الصحيح.'
      );
    }

    const warnings: string[] = [];
    if (parsed.trialWatermarkCount > 0) {
      warnings.push(
        `تنبيه خطير: الملف يحتوي على علامات مائية تالفة (***TRIAL***) من نسخة تجريبية لـ DBConvert (${parsed.trialWatermarkCount}+ موضع). يُنصح بشدة برفع ملف Gym_db.sql النظيف بدلاً منه.`
      );
    }

    // Load current gym metadata & existing records for idempotency + collision avoidance
    const [gym, existingMembers, existingPlans, existingStaff, allStaffEmails, existingLegacyInvoices] =
      await Promise.all([
        this.prisma.gym.findUnique({
          where: { id: gymId },
          select: { id: true, slug: true, defaultMinUpfrontPercent: true },
        }),
        this.prisma.member.findMany({
          where: { gymId },
          select: { id: true, code: true, phone: true, name: true },
        }),
        this.prisma.plan.findMany({
          where: { gymId },
          select: { id: true, name: true, kind: true, price: true, durationDays: true },
        }),
        this.prisma.staff.findMany({
          where: { gymId },
          select: { id: true, name: true, email: true, role: true },
        }),
        this.prisma.staff.findMany({
          select: { email: true },
        }),
        this.prisma.invoice.findMany({
          where: { gymId, note: { startsWith: "[LEGACY_ESH:" } },
          select: { note: true },
        }),
      ]);

    if (!gym) {
      throw new BadRequestException("النادي غير موجود");
    }

    const existingMovIds = new Set<number>();
    for (const inv of existingLegacyInvoices) {
      const m = inv.note?.match(/^\[LEGACY_ESH:(\d+)\]/);
      if (m) existingMovIds.add(Number(m[1]));
    }

    const existingMemberByCode = new Map<string, { id: string; code: string; phone: string; name: string }>();
    const usedPhones = new Set<string>();
    for (const m of existingMembers) {
      existingMemberByCode.set(m.code.trim().toLowerCase(), m);
      usedPhones.add(m.phone.trim());
    }

    // Map AllServ invitation IDs & free PT session IDs
    const inviteServiceIds = new Set<number>();
    const freePtServiceIds = new Set<number>();
    for (const srv of parsed.services) {
      const name = String(srv.ServName ?? "");
      const id = Number(srv.ServID);
      if (name.includes("دعو")) {
        inviteServiceIds.add(id);
      } else if (name.includes("برايفت")) {
        freePtServiceIds.add(id);
      }
    }

    // Map plan maxInvitations & freePtSessions from AllMemServ
    const planMaxInvites = new Map<number, number>();
    const planFreePt = new Map<number, number>();
    for (const ms of parsed.planServices) {
      const servCode = Number(ms.ServCode);
      const membCode = Number(ms.MembCode);
      const count = Number(ms.ClasCount ?? 0);
      if (inviteServiceIds.has(servCode) && count > 0) {
        planMaxInvites.set(membCode, (planMaxInvites.get(membCode) ?? 0) + count);
      } else if (freePtServiceIds.has(servCode) && count > 0) {
        planFreePt.set(membCode, (planFreePt.get(membCode) ?? 0) + count);
      }
    }

    // Single-session services (AllMemmber where MemType = 24) & store products (Items)
    const legacyServicesToImport: Array<{ name: string; priceMinor: number }> = [];
    const seenServiceNames = new Set<string>();
    for (const lp of parsed.plans) {
      if (lp.IsDeleted === true) continue;
      if (Number(lp.MemType) !== 24) continue;
      const name = String(lp.MemName ?? "").trim();
      if (!name) continue;
      const key = normalizeArabicText(name);
      if (seenServiceNames.has(key)) continue;
      seenServiceNames.add(key);
      legacyServicesToImport.push({ name, priceMinor: toMinor(lp.MemPrice) });
    }

    const legacyProductsToImport: Array<{ name: string; priceMinor: number; stock: number }> = [];
    const seenProductNames = new Set<string>();
    for (const it of parsed.items) {
      if (it.IsDeleted === true) continue;
      const name = String(it.ItemName ?? "").trim();
      if (!name) continue;
      const key = normalizeArabicText(name);
      if (seenProductNames.has(key)) continue;
      seenProductNames.add(key);
      legacyProductsToImport.push({
        name,
        priceMinor: toMinor(it.SalePrice),
        stock: Math.max(0, Number(it.UNQount ?? 0)),
      });
    }

    // Map per-subscription maxInvitations from AllEshtrakServ & usedInvitations from MemLoginServ
    const subMaxInvites = new Map<number, number>();
    for (const es of parsed.subscriptionServices) {
      const servCode = Number(es.ServCode);
      const eshId = Number(es.EshID);
      const count = Number(es.ClasCount ?? 0);
      if (inviteServiceIds.has(servCode) && count > 0) {
        subMaxInvites.set(eshId, (subMaxInvites.get(eshId) ?? 0) + count);
      }
    }

    const subUsedInvites = new Map<number, number>();
    for (const ml of parsed.serviceLogins) {
      if (ml.IsDeleted === true) continue;
      const servId = Number(ml.ServID);
      const eshId = Number(ml.EshID);
      if (inviteServiceIds.has(servId) && eshId > 0) {
        subUsedInvites.set(eshId, (subUsedInvites.get(eshId) ?? 0) + 1);
      }
    }

    // Map freezes by EshID
    const freezesByEshId = new Map<number, SqlRow[]>();
    for (const f of parsed.freezes) {
      const eshId = Number(f.EshID);
      if (!freezesByEshId.has(eshId)) freezesByEshId.set(eshId, []);
      freezesByEshId.get(eshId)!.push(f);
    }

    // Filter subscriptions according to subscriptionScope
    const refTime = opts.referenceDate.getTime();
    const legacyPlansByMemId = new Map<number, SqlRow>();
    for (const p of parsed.plans) {
      legacyPlansByMemId.set(Number(p.MemID), p);
    }

    interface SelectedSub {
      row: SqlRow;
      movId: number;
      playerCode: string;
      memCode: number;
      startDate: Date;
      endDate: Date;
      status: SubscriptionStatus;
      totalMinor: number;
      discountMinor: number;
      finalMinor: number;
      collectedMinor: number;
      restMinor: number;
      receiptPayments: Array<{
        invId: number;
        date: Date;
        amountMinor: number;
        cashType: number;
      }>;
      isFrozen: boolean;
      coachCode: string | null;
      alreadyImported: boolean;
    }

    // Group legacy receipt vouchers (PayHeader where InvType = 16: سند قبض) by member barcode
    // so deferred subscription balances settled later via سند قبض are reconciled FIFO.
    const receiptsByPlayerCode = new Map<
      string,
      Array<{ invId: number; date: Date; remainingMinor: number; cashType: number }>
    >();
    for (const ph of parsed.payHeaders) {
      if (ph.IsDeleted === true) continue;
      if (Number(ph.InvType) !== 16) continue;
      const codeKey = String(ph.AccCode ?? "").trim().toLowerCase();
      if (!codeKey) continue;
      const amountMinor = toMinor(ph.Paid) || toMinor(ph.Final);
      if (amountMinor <= 0) continue;
      const date = parseSqlDate(ph.InvDate) || new Date();
      const invId = Number(ph.InvID ?? 0);
      const cashType = Number(ph.CashType ?? 11);
      if (!receiptsByPlayerCode.has(codeKey)) receiptsByPlayerCode.set(codeKey, []);
      receiptsByPlayerCode.get(codeKey)!.push({
        invId,
        date,
        remainingMinor: amountMinor,
        cashType,
      });
    }
    for (const list of receiptsByPlayerCode.values()) {
      list.sort((a, b) => a.date.getTime() - b.date.getTime() || a.invId - b.invId);
    }

    // Pre-reconcile ALL non-deleted subscriptions per member chronologically (FIFO)
    // so even when importing ACTIVE_AND_FROZEN only, older unpaid balances consume older receipts accurately.
    const reconciledReceiptsByMovId = new Map<
      number,
      {
        receiptPayments: Array<{ invId: number; date: Date; amountMinor: number; cashType: number }>;
        adjustedRestMinor: number;
      }
    >();
    const allEshChrono = parsed.subscriptions
      .filter((e) => e.IsDeleted !== true && Number(e.EshType ?? 23) !== 24)
      .sort((a, b) => {
        const da = String(a.StartIN ?? "");
        const db = String(b.StartIN ?? "");
        if (da !== db) return da < db ? -1 : 1;
        return Number(a.MovID ?? 0) - Number(b.MovID ?? 0);
      });

    for (const esh of allEshChrono) {
      const movId = Number(esh.MovID ?? 0);
      const codeKey = String(esh.PlayerCode ?? "").trim().toLowerCase();
      const rawRest = toMinor(esh.Rest);
      if (!movId || !codeKey || rawRest <= 0) continue;

      const memberReceipts = receiptsByPlayerCode.get(codeKey);
      if (!memberReceipts || memberReceipts.length === 0) continue;

      let leftToPay = rawRest;
      const applied: Array<{ invId: number; date: Date; amountMinor: number; cashType: number }> = [];
      for (const rec of memberReceipts) {
        if (leftToPay <= 0) break;
        if (rec.remainingMinor <= 0) continue;
        const take = Math.min(leftToPay, rec.remainingMinor);
        rec.remainingMinor -= take;
        leftToPay -= take;
        applied.push({
          invId: rec.invId,
          date: rec.date,
          amountMinor: take,
          cashType: rec.cashType,
        });
      }
      if (applied.length > 0) {
        reconciledReceiptsByMovId.set(movId, {
          receiptPayments: applied,
          adjustedRestMinor: leftToPay,
        });
      }
    }

    const selectedSubs: SelectedSub[] = [];
    const activeMemberCodes = new Set<string>();
    let subscriptionsAlreadyImported = 0;

    for (const esh of parsed.subscriptions) {
      if (esh.IsDeleted === true) continue;
      const eshType = Number(esh.EshType ?? 23);
      if (eshType === 24) continue; // skip single day-pass sessions

      const playerCode = String(esh.PlayerCode ?? "").trim();
      if (!playerCode || playerCode === "0" || playerCode === "1") continue;

      const movId = Number(esh.MovID ?? 0);
      if (!movId) continue;

      const startDate = parseSqlDate(esh.StartIN) || new Date();
      const totDays = Math.max(1, Number(esh.TotDays ?? 30));
      const endDate =
        parseSqlDate(esh.EndIN) ||
        new Date(startDate.getTime() + totDays * 86400_000);

      const isFrozen = Number(esh.Frez ?? 15) === 14;
      const rawRestMinor = toMinor(esh.Rest);
      const reconciled = reconciledReceiptsByMovId.get(movId);
      const restMinor = reconciled ? reconciled.adjustedRestMinor : rawRestMinor;
      const receiptPayments = reconciled ? reconciled.receiptPayments : [];
      const isCurrent = endDate.getTime() >= refTime;

      const include =
        opts.subscriptionScope === "ALL_HISTORY"
          ? true
          : opts.subscriptionScope === "ACTIVE_FROZEN_AND_DEBT"
          ? isCurrent || isFrozen || restMinor > 0
          : isCurrent || isFrozen;

      if (!include) continue;

      activeMemberCodes.add(playerCode.toLowerCase());

      if (existingMovIds.has(movId)) {
        subscriptionsAlreadyImported++;
        continue;
      }

      const totalMinor = toMinor(esh.Total);
      const discountMinor = toMinor(esh.Disc);
      const rawFinalMinor = toMinor(esh.Final);
      const paidMinor = toMinor(esh.Paid);

      const finalMinor =
        rawFinalMinor > 0
          ? rawFinalMinor
          : Math.max(paidMinor + restMinor, Math.max(0, totalMinor - discountMinor));

      // Keep remainingBalance (final - totalCollected) strictly equal to reconciled Rest
      // Upfront collected = final - rawRest; subsequent receipt vouchers cover (rawRest - restMinor)
      const clampedRawRest = Math.min(finalMinor, rawRestMinor);
      const upfrontCollectedMinor = Math.max(0, finalMinor - clampedRawRest);
      const receiptsTotalMinor = receiptPayments.reduce((s, r) => s + r.amountMinor, 0);
      const totalCollectedMinor = Math.min(finalMinor, upfrontCollectedMinor + receiptsTotalMinor);
      const effectiveRestMinor = Math.max(0, finalMinor - totalCollectedMinor);

      const status: SubscriptionStatus = isFrozen
        ? "FROZEN"
        : isCurrent
        ? "ACTIVE"
        : "EXPIRED";

      const coachCodeRaw = String(esh.CoachID ?? "").trim();
      const coachCode = coachCodeRaw.length > 0 ? coachCodeRaw : null;

      selectedSubs.push({
        row: esh,
        movId,
        playerCode,
        memCode: Number(esh.MemCode ?? 0),
        startDate,
        endDate,
        status,
        totalMinor: Math.max(totalMinor, finalMinor),
        discountMinor: Math.max(0, Math.max(totalMinor, finalMinor) - finalMinor),
        finalMinor,
        collectedMinor: totalCollectedMinor,
        restMinor: effectiveRestMinor,
        receiptPayments,
        isFrozen,
        coachCode,
        alreadyImported: false,
      });
    }

    // Filter legacy member accounts (AccType = 7, non-deleted, non-walk-in)
    let walkInSkipped = 0;
    const rawMembers: SqlRow[] = [];
    const seenLegacyCodes = new Set<string>();

    for (const acc of parsed.accounts) {
      if (Number(acc.AccType) !== 7) continue;
      if (acc.IsDeleted === true) continue;
      if (isWalkInDummyAccount(acc)) {
        walkInSkipped++;
        continue;
      }
      const code = String(acc.PlBarcode ?? "").trim();
      const codeKey = code.toLowerCase();
      if (seenLegacyCodes.has(codeKey)) continue;
      seenLegacyCodes.add(codeKey);
      rawMembers.push(acc);
    }

    // Sort so members with active/selected subscriptions come FIRST:
    // if two legacy accounts share a phone number, the currently active member keeps the real phone!
    rawMembers.sort((a, b) => {
      const aActive = activeMemberCodes.has(String(a.PlBarcode ?? "").trim().toLowerCase()) ? 0 : 1;
      const bActive = activeMemberCodes.has(String(b.PlBarcode ?? "").trim().toLowerCase()) ? 0 : 1;
      if (aActive !== bActive) return aActive - bActive;
      return Number(b.AccID ?? 0) - Number(a.AccID ?? 0);
    });

    interface PlannedMember {
      id: string;
      code: string;
      name: string;
      phone: string;
      phoneAdjusted: boolean;
      gender: "MALE" | "FEMALE";
      birthDate: Date | null;
      notes: string | null;
      isBlocked: boolean;
      blockedReason: string | null;
      createdAt: Date;
      isExisting: boolean;
      shouldUpdate: boolean;
    }

    const plannedMembers: PlannedMember[] = [];
    const memberIdByCode = new Map<string, string>();
    let membersToCreate = 0;
    let membersExisting = 0;
    let membersToUpdate = 0;
    let duplicatePhonesResolved = 0;
    let missingPhonesResolved = 0;

    for (const acc of rawMembers) {
      const code = String(acc.PlBarcode ?? "").trim();
      const codeKey = code.toLowerCase();

      if (
        opts.memberScope === "ACTIVE_SUBSCRIPTION_MEMBERS_ONLY" &&
        !activeMemberCodes.has(codeKey)
      ) {
        continue;
      }

      const name = String(acc.AccNam ?? "").trim() || `عضو #${code}`;
      const gender: "MALE" | "FEMALE" = Number(acc.AccCender) === 19 ? "FEMALE" : "MALE";
      const isBlocked = Number(acc.Block) === 14;
      const blockedReason = isBlocked ? "محظور في النظام القديم" : null;
      const birthDate = parseSqlDate(acc.BirthDay);
      const createdAt = parseSqlDate(acc.AddIN) || new Date();

      const noteParts: string[] = [];
      const addr = String(acc.AccAddr ?? "").trim();
      if (addr) noteParts.push(`العنوان: ${addr}`);
      const nid = String(acc.AccIDD ?? "").trim();
      if (nid) noteParts.push(`الرقم القومي: ${nid}`);
      const tall = Number(acc.Tall ?? 0);
      const weight = Number(acc.Whight ?? 0);
      if (tall > 0 || weight > 0) {
        noteParts.push(
          `قياسات سابقة: ${tall > 0 ? `الطول ${tall}` : ""}${tall > 0 && weight > 0 ? " / " : ""}${weight > 0 ? `الوزن ${weight}` : ""}`
        );
      }

      const existing = existingMemberByCode.get(codeKey);
      if (existing) {
        membersExisting++;
        memberIdByCode.set(codeKey, existing.id);
        const shouldUpdate = opts.updateExistingMembers;
        if (shouldUpdate) membersToUpdate++;
        plannedMembers.push({
          id: existing.id,
          code: existing.code,
          name,
          phone: existing.phone,
          phoneAdjusted: false,
          gender,
          birthDate,
          notes: noteParts.length > 0 ? noteParts.join(" | ") : null,
          isBlocked,
          blockedReason,
          createdAt,
          isExisting: true,
          shouldUpdate,
        });
        continue;
      }

      const rawPhone = normalizeEgyptianPhone(acc.AccPhone);
      let finalPhone = rawPhone;
      let phoneAdjusted = false;

      if (!rawPhone || rawPhone.length < 7) {
        finalPhone = `LEGACY-${code}`;
        phoneAdjusted = true;
        missingPhonesResolved++;
        if (acc.AccPhone && String(acc.AccPhone).trim()) {
          noteParts.push(`رقم هاتف قديم غير مكتمل: ${String(acc.AccPhone).trim()}`);
        }
      } else if (usedPhones.has(rawPhone)) {
        finalPhone = `LEGACY-${code}`;
        phoneAdjusted = true;
        duplicatePhonesResolved++;
        noteParts.push(`رقم هاتف مشترك/مكرر: ${rawPhone}`);
      }

      // Guarantee synthetic phone is also unique
      if (usedPhones.has(finalPhone)) {
        let suffix = 1;
        while (usedPhones.has(`${finalPhone}-${suffix}`)) suffix++;
        finalPhone = `${finalPhone}-${suffix}`;
      }
      usedPhones.add(finalPhone);

      const id = randomUUID();
      memberIdByCode.set(codeKey, id);
      membersToCreate++;

      plannedMembers.push({
        id,
        code,
        name,
        phone: finalPhone,
        phoneAdjusted,
        gender,
        birthDate,
        notes: noteParts.length > 0 ? noteParts.join(" | ") : null,
        isBlocked,
        blockedReason,
        createdAt,
        isExisting: false,
        shouldUpdate: false,
      });
    }

    // Filter selectedSubs to only those whose member exists/will exist
    const validSelectedSubs = selectedSubs.filter((s) =>
      memberIdByCode.has(s.playerCode.toLowerCase())
    );

    // Map sections (AllSect) for Plan.category
    const sectNameById = new Map<number, string>();
    for (const sec of parsed.sections) {
      if (sec.IsDeleted === true) continue;
      const id = Number(sec.SectID ?? 0);
      const name = String(sec.SectName ?? "").trim();
      if (id && name) sectNameById.set(id, name);
    }

    // Build plans needed for selected subscriptions (or active legacy plans)
    const referencedMemCodes = new Set<number>(validSelectedSubs.map((s) => s.memCode));
    const existingPlanByNormName = new Map<string, { id: string; name: string; kind: PlanKind }>();
    for (const p of existingPlans) {
      existingPlanByNormName.set(normalizeArabicText(p.name), {
        id: p.id,
        name: p.name,
        kind: p.kind,
      });
    }

    interface PlannedPlan {
      id: string;
      memId: number;
      name: string;
      kind: PlanKind;
      category: string | null;
      priceMinor: number;
      durationDays: number;
      grantsFloorAccess: boolean;
      commissionable: boolean;
      commissionMilestones: number;
      totalSessions: number | null;
      freezeMaxCount: number;
      freezeMaxTotalDays: number;
      maxInvitations: number;
      freePtSessions: number;
      isExisting: boolean;
    }

    const plannedPlans: PlannedPlan[] = [];
    const planByMemId = new Map<number, PlannedPlan>();
    let plansToCreate = 0;
    let plansExisting = 0;

    for (const memCode of referencedMemCodes) {
      const pRow = legacyPlansByMemId.get(memCode);
      const rawName = String(pRow?.MemName ?? "").trim() || `باقة #${memCode}`;
      const norm = normalizeArabicText(rawName);
      const classified = pRow
        ? classifyPlan(pRow)
        : { kind: "GYM" as PlanKind, grantsFloorAccess: true, commissionable: false, totalSessions: null };
      const category = sectNameById.get(Number(pRow?.Sect ?? 0)) ?? null;
      const durationDays = Math.max(1, Number(pRow?.TotDays ?? 30));
      const commissionMilestones =
        classified.kind === "PT" ? Math.max(1, Math.round(durationDays / 30)) : 1;

      const existing = existingPlanByNormName.get(norm);
      if (existing) {
        const entry: PlannedPlan = {
          id: existing.id,
          memId: memCode,
          name: existing.name,
          kind: existing.kind,
          category,
          priceMinor: toMinor(pRow?.MemPrice),
          durationDays,
          grantsFloorAccess: classified.grantsFloorAccess,
          commissionable: classified.commissionable,
          commissionMilestones,
          totalSessions: classified.totalSessions,
          freezeMaxCount: Math.max(0, Number(pRow?.Frz ?? 0)),
          freezeMaxTotalDays: Math.max(0, Number(pRow?.Frzday ?? 0)),
          maxInvitations: planMaxInvites.get(memCode) ?? 0,
          freePtSessions: planFreePt.get(memCode) ?? 0,
          isExisting: true,
        };
        planByMemId.set(memCode, entry);
        plansExisting++;
        continue;
      }

      const id = randomUUID();
      const entry: PlannedPlan = {
        id,
        memId: memCode,
        name: rawName,
        kind: classified.kind,
        category,
        priceMinor: toMinor(pRow?.MemPrice),
        durationDays,
        grantsFloorAccess: classified.grantsFloorAccess,
        commissionable: classified.commissionable,
        commissionMilestones,
        totalSessions: classified.totalSessions,
        freezeMaxCount: Math.max(0, Number(pRow?.Frz ?? 0)),
        freezeMaxTotalDays: Math.max(0, Number(pRow?.Frzday ?? 0)),
        maxInvitations: planMaxInvites.get(memCode) ?? 0,
        freePtSessions: planFreePt.get(memCode) ?? 0,
        isExisting: false,
      };
      planByMemId.set(memCode, entry);
      existingPlanByNormName.set(norm, { id, name: rawName, kind: entry.kind });
      plannedPlans.push(entry);
      plansToCreate++;
    }

    // All Staff & Coaches from AllEmp (COACH, RECEPTION, BAR_CASHIER)
    const existingStaffByNormName = new Map<string, { id: string; name: string; email: string }>();
    const existingStaffByEmail = new Map<string, { id: string; name: string; email: string }>();
    const usedGlobalEmails = new Set<string>(
      allStaffEmails.map((s) => s.email.toLowerCase())
    );
    for (const st of existingStaff) {
      existingStaffByNormName.set(normalizeArabicText(st.name), st);
      existingStaffByEmail.set(st.email.toLowerCase(), st);
    }

    interface PlannedCoach {
      id: string;
      empCode: string;
      name: string;
      email: string;
      role: StaffRole;
      baseSalaryMinor: number;
      isExisting: boolean;
    }

    const plannedCoaches: PlannedCoach[] = [];
    const coachByEmpCode = new Map<string, PlannedCoach>();
    let coachesToCreate = 0;
    let coachesExisting = 0;

    if (opts.importCoaches) {
      for (const emp of parsed.employees) {
        if (emp.IsDeleted === true) continue;
        const empCode = String(emp.EmpCode ?? "").trim();
        const empJop = String(emp.EmpJop ?? "").trim();
        const role: StaffRole =
          empJop.includes("استقبال") || empJop.includes("إستقبال")
            ? "RECEPTION"
            : empJop.includes("بار") || empJop.includes("كاشير")
            ? "BAR_CASHIER"
            : "COACH";

        const name = String(emp.EmpName ?? "").trim() || `موظف #${emp.EmpID}`;
        const normName = normalizeArabicText(name);
        const safeCodeSlug = empCode.replace(/[^a-zA-Z0-9_-]/g, "") || String(emp.EmpID);
        const rolePrefix = role === "RECEPTION" ? "reception" : role === "BAR_CASHIER" ? "cashier" : "coach";
        const nameSlug = arabicNameToEmailSlug(name, `${rolePrefix}.${safeCodeSlug}`);
        const baseEmail = `${nameSlug}@eazygym.com`.toLowerCase();

        const matched = existingStaffByNormName.get(normName) || existingStaffByEmail.get(baseEmail);
        if (matched) {
          const pc: PlannedCoach = {
            id: matched.id,
            empCode,
            name: matched.name,
            email: matched.email,
            role,
            baseSalaryMinor: toMinor(emp.EmpSalary),
            isExisting: true,
          };
          coachByEmpCode.set(empCode, pc);
          coachesExisting++;
          continue;
        }

        let email = baseEmail;
        if (usedGlobalEmails.has(email)) {
          let suffix = 2;
          while (usedGlobalEmails.has(`${nameSlug}${suffix}@eazygym.com`)) suffix++;
          email = `${nameSlug}${suffix}@eazygym.com`;
        }
        usedGlobalEmails.add(email);

        const id = randomUUID();
        const pc: PlannedCoach = {
          id,
          empCode,
          name,
          email,
          role,
          baseSalaryMinor: toMinor(emp.EmpSalary),
          isExisting: false,
        };
        coachByEmpCode.set(empCode, pc);
        existingStaffByEmail.set(email, { id, name, email });
        existingStaffByNormName.set(normName, { id, name, email });
        plannedCoaches.push(pc);
        coachesToCreate++;
      }
    }

    // Aggregate subscription counts & sample preview
    let activeSubscriptions = 0;
    let frozenSubscriptions = 0;
    let expiredSubscriptions = 0;
    let subscriptionsWithDebt = 0;
    let totalRemainingDebtMinor = 0;

    const firstSubByMemberCode = new Map<string, SelectedSub>();
    for (const s of validSelectedSubs) {
      if (s.status === "ACTIVE") activeSubscriptions++;
      else if (s.status === "FROZEN") frozenSubscriptions++;
      else expiredSubscriptions++;

      if (s.restMinor > 0) {
        subscriptionsWithDebt++;
        totalRemainingDebtMinor += s.restMinor;
      }

      const key = s.playerCode.toLowerCase();
      if (!firstSubByMemberCode.has(key)) {
        firstSubByMemberCode.set(key, s);
      }
    }

    const sampleMembers = plannedMembers.slice(0, 12).map((m) => {
      const sub = firstSubByMemberCode.get(m.code.toLowerCase());
      const plan = sub ? planByMemId.get(sub.memCode) : null;
      const coach = sub?.coachCode ? coachByEmpCode.get(sub.coachCode) : null;
      return {
        code: m.code,
        name: m.name,
        phone: m.phone,
        phoneAdjusted: m.phoneAdjusted,
        gender: m.gender,
        isBlocked: m.isBlocked,
        isExisting: m.isExisting,
        activeSub: sub
          ? {
              planName: plan?.name ?? `باقة #${sub.memCode}`,
              kind: plan?.kind ?? ("GYM" as PlanKind),
              status: sub.status,
              startDate: sub.startDate.toISOString().slice(0, 10),
              endDate: sub.endDate.toISOString().slice(0, 10),
              finalMinor: sub.finalMinor,
              remainingMinor: sub.restMinor,
              coachName: coach?.name ?? null,
            }
          : null,
      };
    });

    if (duplicatePhonesResolved > 0) {
      warnings.push(
        `تم اكتشاف ${duplicatePhonesResolved} رقم هاتف مكرر بين أعضاء قدامى؛ تم الإبقاء على الرقم الحقيقي للعضو النشط وحفظ الرقم الأصلي في ملاحظات العضو الآخر تلقائياً.`
      );
    }
    if (missingPhonesResolved > 0) {
      warnings.push(
        `تم اكتشاف ${missingPhonesResolved} عضو بدون رقم هاتف صالح؛ تم إنشاء رقم بديل مؤقت بصيغة LEGACY-<barcode> حتى لا يفشل الاستيراد.`
      );
    }

    return {
      gym,
      warnings,
      plannedMembers,
      plannedPlans,
      planByMemId,
      legacyServicesToImport,
      legacyProductsToImport,
      plannedCoaches,
      coachByEmpCode,
      validSelectedSubs,
      memberIdByCode,
      freezesByEshId,
      subMaxInvites,
      subUsedInvites,
      preview: {
        fileSizeBytes: parsed.fileSizeBytes,
        parseTimeMs: parsed.parseTimeMs,
        warnings,
        summary: {
          legacyTotalMembers: rawMembers.length,
          walkInSkipped,
          membersToCreate,
          membersExisting,
          membersToUpdate,
          duplicatePhonesResolved,
          missingPhonesResolved,
          plansToCreate,
          plansExisting,
          coachesToCreate,
          coachesExisting,
          subscriptionsToImport: validSelectedSubs.length,
          subscriptionsAlreadyImported,
          activeSubscriptions,
          frozenSubscriptions,
          expiredSubscriptions,
          subscriptionsWithDebt,
          totalRemainingDebtMinor,
        },
        sampleMembers,
      } satisfies LegacyImportPreview,
    };
  }

  async preview(
    gymId: string,
    filePath: string,
    rawOptions?: LegacyImportOptions
  ): Promise<LegacyImportPreview> {
    const opts = this.normalizeOptions(rawOptions);
    const parsed = parseLegacySqlFile(filePath);
    const plan = await this.buildMigrationPlan(gymId, parsed, opts);
    return plan.preview;
  }

  async execute(
    gymId: string,
    actorId: string,
    filePath: string,
    rawOptions?: LegacyImportOptions
  ): Promise<LegacyImportResult> {
    const startedAt = Date.now();
    const opts = this.normalizeOptions(rawOptions);
    const parsed = parseLegacySqlFile(filePath);
    const plan = await this.buildMigrationPlan(gymId, parsed, opts);

    // Pre-hash shared passwords ONCE outside the transaction
    const customMemberPasswordHash =
      opts.passwordMode === "CUSTOM"
        ? await bcrypt.hash(opts.customPassword, 10)
        : null;

    const defaultCoachPasswordHash =
      plan.plannedCoaches.length > 0 ? await bcrypt.hash("12345678", 10) : null;

    const result = await this.prisma.$transaction(
      async (tx) => {
        // 1. Create missing staff & coaches (default password 12345678)
        if (plan.plannedCoaches.length > 0) {
          await tx.staff.createMany({
            data: plan.plannedCoaches.map((c) => ({
              id: c.id,
              gymId,
              name: c.name,
              email: c.email,
              passwordHash: defaultCoachPasswordHash!,
              role: c.role,
              baseSalary: piastersToDecimal(c.baseSalaryMinor),
              isActive: true,
            })),
            skipDuplicates: true,
          });
        }

        // 2. Create missing plans (with legacy sub-category from AllSect)
        if (plan.plannedPlans.length > 0) {
          await tx.plan.createMany({
            data: plan.plannedPlans.map((p) => ({
              id: p.id,
              gymId,
              name: p.name,
              kind: p.kind,
              category: p.category,
              price: piastersToDecimal(p.priceMinor),
              durationDays: p.durationDays,
              isActive: true,
              grantsFloorAccess: p.grantsFloorAccess,
              totalSessions: p.totalSessions,
              freezeMaxCount: p.freezeMaxCount,
              freezeMaxTotalDays: p.freezeMaxTotalDays,
              maxInvitations: p.maxInvitations,
              freePtSessions: p.freePtSessions,
              commissionable: p.commissionable,
              commissionMilestones: p.commissionMilestones,
            })) as any,
            skipDuplicates: true,
          });
        }

        // 2b. Create single-session services (MemType = 24) & store products (Items)
        if (plan.legacyServicesToImport.length > 0) {
          await tx.service.createMany({
            data: plan.legacyServicesToImport.map((s) => ({
              id: randomUUID(),
              gymId,
              name: s.name,
              price: piastersToDecimal(s.priceMinor),
              sellableAtPos: true,
              isActive: true,
            })),
            skipDuplicates: true,
          });
        }
        if (plan.legacyProductsToImport.length > 0) {
          await tx.product.createMany({
            data: plan.legacyProductsToImport.map((pr) => ({
              id: randomUUID(),
              gymId,
              name: pr.name,
              price: piastersToDecimal(pr.priceMinor),
              stock: pr.stock,
              isActive: true,
            })),
            skipDuplicates: true,
          });
        }

        // 3. Create new members + wallets in chunks of 1000
        const newMembers = plan.plannedMembers.filter((m) => !m.isExisting);
        for (const chunk of chunkArray(newMembers, 1000)) {
          await tx.member.createMany({
            data: chunk.map((m) => ({
              id: m.id,
              gymId,
              code: m.code,
              name: m.name,
              phone: m.phone,
              gender: m.gender,
              birthDate: m.birthDate,
              notes: m.notes,
              isBlocked: m.isBlocked,
              blockedReason: m.blockedReason,
              passwordHash: customMemberPasswordHash,
              createdAt: m.createdAt,
            })),
            skipDuplicates: true,
          });

          await tx.wallet.createMany({
            data: chunk.map((m) => ({
              id: randomUUID(),
              gymId,
              memberId: m.id,
              balance: piastersToDecimal(0),
            })),
            skipDuplicates: true,
          });
        }

        // 4. Optional: update existing members if requested
        const membersToUpdate = plan.plannedMembers.filter(
          (m) => m.isExisting && m.shouldUpdate
        );
        for (const m of membersToUpdate) {
          await tx.member.update({
            where: { id: m.id },
            data: {
              name: m.name,
              gender: m.gender,
              birthDate: m.birthDate,
              isBlocked: m.isBlocked,
              blockedReason: m.blockedReason,
              ...(m.notes ? { notes: m.notes } : {}),
            },
          });
        }

        // 5. Subscriptions + Historical Invoices/Payments/Allocations + Freezes + Coach Links
        let invoicesCreated = 0;
        let paymentsCreated = 0;
        let freezesCreated = 0;
        let coachAssignmentsCreated = 0;

        if (plan.validSelectedSubs.length > 0) {
          // Ensure a dedicated historical CLOSED shift so live reception cash drawer is never polluted
          let legacyShift = await tx.shift.findFirst({
            where: {
              gymId,
              note: { startsWith: "[LEGACY_IMPORT_SHIFT]" },
            },
            select: { id: true },
          });

          if (!legacyShift) {
            const legacyDate = new Date("2024-01-01T00:00:00.000Z");
            legacyShift = await tx.shift.create({
              data: {
                gymId,
                staffId: actorId,
                closedById: actorId,
                status: "CLOSED",
                openedAt: legacyDate,
                closedAt: legacyDate,
                openingCash: piastersToDecimal(0),
                expectedCash: piastersToDecimal(0),
                countedCash: piastersToDecimal(0),
                variance: piastersToDecimal(0),
                note: "[LEGACY_IMPORT_SHIFT] شفت أرشيف ترحيل البيانات من النظام القديم (لا يؤثر على خزينة اليوم)",
              },
              select: { id: true },
            });
          }

          // Determine starting invoice number safely inside transaction
          const maxInv = await tx.invoice.aggregate({
            where: { gymId },
            _max: { number: true },
          });
          let nextInvoiceNumber = (maxInv._max.number ?? 0) + 1;

          const invoicesBatch: any[] = [];
          const invoiceItemsBatch: any[] = [];
          const paymentsBatch: any[] = [];
          const allocationsBatch: any[] = [];
          const subscriptionsBatch: any[] = [];
          const freezesBatch: any[] = [];
          const assignmentsBatch: any[] = [];
          const commissionEntriesBatch: any[] = [];
          const traineesMap = new Map<string, { coachId: string; memberId: string; startDate: Date }>();

          const defaultMinUpfront = Number(plan.gym.defaultMinUpfrontPercent ?? 0);
          const nowRef = opts.referenceDate;
          const currentMonthStart = new Date(
            Date.UTC(nowRef.getUTCFullYear(), nowRef.getUTCMonth(), 1, 0, 0, 0)
          );

          for (const sub of plan.validSelectedSubs) {
            const memberId = plan.memberIdByCode.get(sub.playerCode.toLowerCase())!;
            const pPlan = plan.planByMemId.get(sub.memCode)!;
            const coach = sub.coachCode ? plan.coachByEmpCode.get(sub.coachCode) : undefined;

            const invoiceId = randomUUID();
            const invoiceItemId = randomUUID();
            const subscriptionId = randomUUID();

            const rawNote = String(sub.row.InvNots ?? "").trim();
            const invNote = `[LEGACY_ESH:${sub.movId}]${rawNote ? ` ${rawNote}` : " ترحيل من النظام القديم"}`;

            invoicesBatch.push({
              id: invoiceId,
              gymId,
              number: nextInvoiceNumber++,
              memberId,
              status: sub.restMinor > 0 ? "OPEN" : "PAID",
              subtotal: piastersToDecimal(sub.totalMinor),
              discount: piastersToDecimal(sub.discountMinor),
              total: piastersToDecimal(sub.finalMinor),
              note: invNote,
              createdById: actorId,
              shiftId: legacyShift.id,
              createdAt: sub.startDate,
            });

            invoiceItemsBatch.push({
              id: invoiceItemId,
              invoiceId,
              kind: "SUBSCRIPTION",
              description: pPlan.name,
              quantity: 1,
              unitPrice: piastersToDecimal(sub.totalMinor),
              total: piastersToDecimal(sub.finalMinor),
              planId: pPlan.id,
              coachId: coach?.id ?? null,
            });

            const allocCoachId =
              coach && (pPlan.kind === "PT" || pPlan.kind === "CLASS") ? coach.id : null;

            const receiptsSumMinor = sub.receiptPayments.reduce((s, r) => s + r.amountMinor, 0);
            const upfrontMinor = Math.max(0, sub.collectedMinor - receiptsSumMinor);

            if (upfrontMinor > 0) {
              const paymentId = randomUUID();
              const method: PaymentMethod =
                Number(sub.row.CashType ?? 11) === 42 ? "CARD" : "CASH";

              paymentsBatch.push({
                id: paymentId,
                gymId,
                invoiceId,
                method,
                amount: piastersToDecimal(upfrontMinor),
                shiftId: legacyShift.id,
                receivedById: actorId,
                note: `[LEGACY_ESH:${sub.movId}] تحصيل سابق من النظام القديم`,
                createdAt: sub.startDate,
              });

              allocationsBatch.push({
                id: randomUUID(),
                gymId,
                paymentId,
                invoiceItemId,
                amount: piastersToDecimal(upfrontMinor),
                coachId: allocCoachId,
                createdAt: sub.startDate,
              });
            }

            // Record subsequent PayHeader (سند قبض) installment payments on their exact receipt date
            let remainingCap = Math.max(0, sub.collectedMinor - upfrontMinor);
            for (const rec of sub.receiptPayments) {
              if (remainingCap <= 0) break;
              const recMinor = Math.min(remainingCap, rec.amountMinor);
              remainingCap -= recMinor;
              if (recMinor <= 0) continue;

              const recPaymentId = randomUUID();
              const recMethod: PaymentMethod = rec.cashType === 42 ? "CARD" : "CASH";

              paymentsBatch.push({
                id: recPaymentId,
                gymId,
                invoiceId,
                method: recMethod,
                amount: piastersToDecimal(recMinor),
                shiftId: legacyShift.id,
                receivedById: actorId,
                note: `[LEGACY_REC:${rec.invId}] سند قبض مرحّل من النظام القديم`,
                createdAt: rec.date,
              });

              allocationsBatch.push({
                id: randomUUID(),
                gymId,
                paymentId: recPaymentId,
                invoiceItemId,
                amount: piastersToDecimal(recMinor),
                coachId: allocCoachId,
                createdAt: rec.date,
              });
            }

            const eshFreezes = plan.freezesByEshId.get(sub.movId) || [];
            const freezeUsedDays = eshFreezes.reduce(
              (acc, f) => acc + Math.max(0, Number(f.AddDay ?? 0)),
              0
            );
            const freezeUsedCount = eshFreezes.length;

            const maxInvites =
              plan.subMaxInvites.get(sub.movId) ?? pPlan.maxInvitations ?? 0;
            const usedInvites = Math.min(
              maxInvites,
              plan.subUsedInvites.get(sub.movId) ?? 0
            );

            const durationDays = Math.max(
              1,
              Number(sub.row.TotDays ?? pPlan.durationDays ?? 30)
            );

            const totalSessions =
              pPlan.kind === "PT"
                ? Number(sub.row.ClsCount ?? pPlan.totalSessions ?? 0) || null
                : pPlan.totalSessions;
            const usedSessions =
              totalSessions !== null
                ? Math.min(totalSessions, Math.max(0, Number(sub.row.CLsMoved ?? 0)))
                : 0;

            subscriptionsBatch.push({
              id: subscriptionId,
              gymId,
              memberId,
              planId: pPlan.id,
              invoiceItemId,
              kind: pPlan.kind,
              status: sub.status,
              price: piastersToDecimal(sub.finalMinor),
              durationDays,
              startDate: sub.startDate,
              endDate: sub.endDate,
              originalEndDate: sub.endDate,
              activatedAt: sub.startDate,
              totalSessions,
              usedSessions,
              freezeMaxCount: Math.max(freezeUsedCount, Number(sub.row.Frz ?? pPlan.freezeMaxCount ?? 0)),
              freezeMaxTotalDays: Math.max(freezeUsedDays, Number(sub.row.Frzday ?? pPlan.freezeMaxTotalDays ?? 0)),
              freezeUsedCount,
              freezeUsedDays,
              minUpfrontPercent: defaultMinUpfront,
              commissionMilestones: pPlan.commissionMilestones,
              maxInvitations: maxInvites,
              usedInvitations: usedInvites,
              freePtSessions: 0,
              createdById: actorId,
              createdAt: sub.startDate,
            });

            if (sub.isFrozen) {
              const latestFreeze = eshFreezes[eshFreezes.length - 1];
              const freezeStart = parseSqlDate(latestFreeze?.Addin) || opts.referenceDate;
              const plannedDays = Number(latestFreeze?.AddDay ?? 0);
              const plannedEnd =
                plannedDays > 0
                  ? new Date(freezeStart.getTime() + plannedDays * 86400_000)
                  : null;

              freezesBatch.push({
                id: randomUUID(),
                subscriptionId,
                startedAt: freezeStart,
                plannedEndAt: plannedEnd,
                endedAt: null,
                days: null,
                reason: "تجميد نشط مرحّل من النظام القديم",
                createdById: actorId,
              });
            }

            if (coach) {
              assignmentsBatch.push({
                id: randomUUID(),
                subscriptionId,
                coachId: coach.id,
                fromDate: sub.startDate,
                toDate: null,
                reason: "LEGACY_IMPORT",
              });

              if ((pPlan.kind === "PT" || pPlan.kind === "CLASS") && sub.finalMinor > 0) {
                const ms = buildMilestones({
                  price: sub.finalMinor,
                  milestones: pPlan.commissionMilestones,
                  startDate: sub.startDate,
                  durationDays,
                });
                const slices = allocateCollected(
                  sub.collectedMinor,
                  ms.map((m) => ({ base: m.base }))
                );
                for (let mi = 0; mi < ms.length; mi++) {
                  const m = ms[mi]!;
                  const allocMinor = slices[mi] ?? 0;
                  const entryStatus =
                    m.dueDate < currentMonthStart
                      ? CommissionEntryStatus.PAID
                      : m.dueDate <= nowRef
                      ? CommissionEntryStatus.EARNED
                      : CommissionEntryStatus.PENDING;

                  commissionEntriesBatch.push({
                    id: randomUUID(),
                    gymId,
                    subscriptionId,
                    coachId: coach.id,
                    milestoneIndex: m.index,
                    periodStart: m.periodStart,
                    dueDate: m.dueDate,
                    baseAmount: piastersToDecimal(m.base),
                    shareBps: 10000,
                    allocatedBase: piastersToDecimal(allocMinor),
                    status: entryStatus,
                  });
                }
              }

              if (sub.status === "ACTIVE" || sub.status === "FROZEN") {
                const tk = `${coach.id}:${memberId}`;
                if (!traineesMap.has(tk)) {
                  traineesMap.set(tk, {
                    coachId: coach.id,
                    memberId,
                    startDate: sub.startDate,
                  });
                }
              }
            }
          }

          // Execute bulk inserts in dependency order
          for (const chunk of chunkArray(invoicesBatch, 1000)) {
            await tx.invoice.createMany({ data: chunk });
          }
          invoicesCreated = invoicesBatch.length;

          for (const chunk of chunkArray(invoiceItemsBatch, 1000)) {
            await tx.invoiceItem.createMany({ data: chunk });
          }

          for (const chunk of chunkArray(paymentsBatch, 1000)) {
            await tx.payment.createMany({ data: chunk });
          }
          paymentsCreated = paymentsBatch.length;

          for (const chunk of chunkArray(allocationsBatch, 1000)) {
            await tx.paymentAllocation.createMany({ data: chunk });
          }

          for (const chunk of chunkArray(subscriptionsBatch, 1000)) {
            await tx.subscription.createMany({ data: chunk });
          }

          for (const chunk of chunkArray(freezesBatch, 1000)) {
            await tx.subscriptionFreeze.createMany({ data: chunk });
          }
          freezesCreated = freezesBatch.length;

          for (const chunk of chunkArray(assignmentsBatch, 1000)) {
            await tx.coachAssignment.createMany({ data: chunk });
          }
          coachAssignmentsCreated = assignmentsBatch.length;

          for (const chunk of chunkArray(commissionEntriesBatch, 1000)) {
            await tx.commissionEntry.createMany({
              data: chunk,
              skipDuplicates: true,
            });
          }

          const traineesBatch = Array.from(traineesMap.values()).map((t) => ({
            id: randomUUID(),
            gymId,
            coachId: t.coachId,
            memberId: t.memberId,
            isActive: true,
            freeSessionsGranted: 0,
            freeSessionsUsed: 0,
            startDate: t.startDate,
          }));
          for (const chunk of chunkArray(traineesBatch, 1000)) {
            await tx.coachTrainee.createMany({
              data: chunk,
              skipDuplicates: true,
            });
          }
        }

        return {
          membersCreated: newMembers.length,
          membersUpdated: membersToUpdate.length,
          membersSkippedExisting:
            plan.preview.summary.membersExisting - membersToUpdate.length,
          walletsCreated: newMembers.length,
          duplicatePhonesResolved:
            plan.preview.summary.duplicatePhonesResolved +
            plan.preview.summary.missingPhonesResolved,
          plansCreated: plan.plannedPlans.length,
          plansReused: plan.preview.summary.plansExisting,
          coachesCreated: plan.plannedCoaches.length,
          coachesMatched: plan.preview.summary.coachesExisting,
          subscriptionsCreated: plan.validSelectedSubs.length,
          subscriptionsSkippedExisting:
            plan.preview.summary.subscriptionsAlreadyImported,
          invoicesCreated,
          paymentsCreated,
          freezesCreated,
          coachAssignmentsCreated,
          totalRemainingDebtMinor: plan.preview.summary.totalRemainingDebtMinor,
        };
      },
      {
        timeout: 120000,
        maxWait: 15000,
      }
    );

    await this.auditService.log({
      gymId,
      actorId,
      action: "LEGACY_SQL_IMPORT",
      entityType: "Gym",
      entityId: gymId,
      after: {
        options: {
          memberScope: opts.memberScope,
          subscriptionScope: opts.subscriptionScope,
          passwordMode: opts.passwordMode,
          importCoaches: opts.importCoaches,
          updateExistingMembers: opts.updateExistingMembers,
        },
        imported: result,
      },
    });

    return {
      durationMs: Date.now() - startedAt,
      warnings: plan.warnings,
      imported: result,
    };
  }
}
