"use client";

import React, { useState, useEffect, useCallback } from "react";
import {
  ShieldAlert,
  RefreshCw,
  Search,
  ChevronDown,
  ChevronUp,
  RotateCcw,
  CreditCard,
  Lock,
  Activity,
  DollarSign,
  Settings,
  UserCheck,
  ChevronRight,
  ChevronLeft,
} from "lucide-react";
import { Button, SearchableSelect } from "@gym/ui";
import type { AuditLogItem, AuditLogListResponse, Staff } from "@gym/contracts";
import { auditApi } from "../../../features/audit/api";
import { useShift } from "../../../lib/shift-context";
import { formatMoney } from "../../../lib/money";

type AuditCategory = "ALL" | "ROTATION" | "AUTH" | "SUBSCRIPTION" | "FINANCE" | "SETTINGS";

const CATEGORY_TABS: Array<{ id: AuditCategory; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { id: "ALL", label: "الكل", icon: Activity },
  { id: "ROTATION", label: "تجاوز الروتيشن 🎯", icon: RotateCcw },
  { id: "AUTH", label: "الدخول والأدمن 🔐", icon: Lock },
  { id: "SUBSCRIPTION", label: "الاشتراكات 💳", icon: CreditCard },
  { id: "FINANCE", label: "المالية والخصومات 💰", icon: DollarSign },
  { id: "SETTINGS", label: "الإعدادات ⚙️", icon: Settings },
];

const ACTION_META: Record<
  string,
  { label: string; badgeClass: string }
> = {
  ROTATION_OVERRIDE_FITNESS: {
    label: "تجاوز روتيشن الفيتنس بروفايل 🎯",
    badgeClass: "bg-amber-100 text-amber-950 border-amber-300",
  },
  ROTATION_OVERRIDE_PT: {
    label: "تجاوز روتيشن البرايفت (PT) 🎯",
    badgeClass: "bg-amber-100 text-amber-950 border-amber-300",
  },
  MANUAL_COACH_ASSIGNED_FITNESS: {
    label: "تعيين كابتن (فيتنس خارج الروتيشن)",
    badgeClass: "bg-slate-100 text-slate-800 border-slate-300",
  },
  MANUAL_COACH_ASSIGNED_PT: {
    label: "تعيين كابتن (PT خارج الروتيشن)",
    badgeClass: "bg-slate-100 text-slate-800 border-slate-300",
  },
  ROTATION_QUEUE_UPDATED: {
    label: "تعديل ترتيب طابور الروتيشن",
    badgeClass: "bg-purple-100 text-purple-950 border-purple-300",
  },
  ADMIN_LOGIN: {
    label: "دخول حساب الأدمن 🔐",
    badgeClass: "bg-blue-100 text-blue-950 border-blue-300",
  },
  STAFF_LOGIN: {
    label: "دخول حساب الأدمن 🔐",
    badgeClass: "bg-blue-100 text-blue-950 border-blue-300",
  },
  ADMIN_DASHBOARD_OPENED: {
    label: "فتح لوحة تحكم الأدمن 🛡️",
    badgeClass: "bg-indigo-100 text-indigo-950 border-indigo-300",
  },
  SUBSCRIPTION_FREEZE: {
    label: "تجميد اشتراك ❄️",
    badgeClass: "bg-sky-100 text-sky-950 border-sky-300",
  },
  SUBSCRIPTION_UNFREEZE: {
    label: "فك تجميد اشتراك",
    badgeClass: "bg-teal-100 text-teal-950 border-teal-300",
  },
  SUBSCRIPTION_CANCEL: {
    label: "إلغاء اشتراك ❌",
    badgeClass: "bg-red-100 text-red-950 border-red-300",
  },
  SUBSCRIPTION_CHANGE_COACH: {
    label: "تغيير كابتن اشتراك 🔄",
    badgeClass: "bg-amber-50 text-amber-900 border-amber-300",
  },
  SUBSCRIPTION_CHANGE_CLASS_SLOTS: {
    label: "تعديل كلاس الاشتراك",
    badgeClass: "bg-amber-50 text-amber-900 border-amber-300",
  },
  INVOICE_VOID: {
    label: "إلغاء فاتورة (Void) ⚠️",
    badgeClass: "bg-red-100 text-red-950 border-red-300",
  },
  MANUAL_DISCOUNT_APPLIED: {
    label: "تطبيق خصم يدوي 💸",
    badgeClass: "bg-orange-100 text-orange-950 border-orange-300",
  },
  DISCOUNT_APPROVE: {
    label: "اعتماد خصم فاتورة",
    badgeClass: "bg-emerald-50 text-emerald-900 border-emerald-300",
  },
  GYM_SETTINGS_UPDATE: {
    label: "تحديث إعدادات الجيم ⚙️",
    badgeClass: "bg-violet-100 text-violet-950 border-violet-300",
  },
  SHIFT_BATCH_CLOSE: {
    label: "إغلاق / تسوية ورديات",
    badgeClass: "bg-gray-100 text-gray-900 border-gray-300",
  },
};

const ROLE_LABELS_AR: Record<string, string> = {
  GYM_ADMIN: "مدير الجيم",
  SUPER_ADMIN: "مدير المنصة",
  RECEPTION: "استقبال",
  BAR_CASHIER: "كاشير",
  COACH: "كابتن",
};

function buildArabicSummary(item: AuditLogItem): string {
  const after = item.after || {};
  const before = item.before || {};
  const str = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);

  switch (item.action) {
    case "ROTATION_OVERRIDE_FITNESS":
    case "ROTATION_OVERRIDE_PT": {
      const coachName = str(after.assignedCoachName) || "كابتن";
      const memberName = str(after.memberName) || "عضو";
      const leaderName = str(before.queueLeaderCoachName);
      const reason = str(after.overrideReason);
      const planName = str(after.planName);
      const parts = [
        `تم اختيار كابتن «${coachName}» للعضو «${memberName}»${planName ? ` (${planName})` : ""} مع احتساب دور روتيشن`,
      ];
      if (leaderName && leaderName !== coachName) {
        parts.push(`بدلاً من صاحب الدور «${leaderName}»`);
      }
      if (reason) parts.push(`السبب: ${reason}`);
      return parts.join(" · ");
    }
    case "MANUAL_COACH_ASSIGNED_FITNESS":
    case "MANUAL_COACH_ASSIGNED_PT": {
      const coachName = str(after.assignedCoachName) || "كابتن";
      const memberName = str(after.memberName) || "عضو";
      const planName = str(after.planName);
      return `تعيين كابتن «${coachName}» للعضو «${memberName}»${planName ? ` (${planName})` : ""} خارج الروتيشن (بدون دور)`;
    }
    case "ROTATION_QUEUE_UPDATED": {
      const qk = after.queueKind === "PT" ? "طابور البرايفت (PT)" : "طابور الفيتنس بروفايل";
      return `تم تعديل ترتيب المدربين يدوياً في ${qk}`;
    }
    case "ADMIN_LOGIN":
    case "STAFF_LOGIN": {
      const roleAr = ROLE_LABELS_AR[str(after.role) || ""] || str(after.role) || "";
      return `دخول حساب «${str(after.name) || item.actor?.name || "الأدمن"}» (${roleAr}) — ${str(after.email) || ""}`;
    }
    case "ADMIN_DASHBOARD_OPENED": {
      return `فتح لوحة تحكم الإدارة (/admin) بواسطة «${str(after.actorName) || item.actor?.name || "الإدارة"}»`;
    }
    case "SUBSCRIPTION_CHANGE_COACH": {
      return `تغيير الكابتن للعضو «${str(after.memberName) || ""}» إلى كابتن «${str(after.newCoachName) || ""}»${str(after.reason) ? ` — السبب: ${str(after.reason)}` : ""}`;
    }
    case "SUBSCRIPTION_FREEZE":
      return `تجميد الاشتراك رقم ${item.entityId.slice(0, 8)}${str(after.reason) ? ` — السبب: ${str(after.reason)}` : ""}`;
    case "SUBSCRIPTION_UNFREEZE":
      return `فك تجميد الاشتراك (${after.settledDays ?? 0} يوم مضاف لنهاية الاشتراك)`;
    case "SUBSCRIPTION_CANCEL":
      return `إلغاء الاشتراك${str(after.reason) ? ` — السبب: ${str(after.reason)}` : ""}`;
    case "INVOICE_VOID":
      return `إلغاء الفاتورة بالكامل${str(after.reason) ? ` — السبب: ${str(after.reason)}` : ""}`;
    case "MANUAL_DISCOUNT_APPLIED": {
      const amt = typeof after.discountAmountPiasters === "number" ? formatMoney(after.discountAmountPiasters) : "";
      return `خصم يدوي بقيمة ${amt} على فاتورة #${after.invoiceNumber ?? ""}${str(after.discountNote) ? ` — السبب: ${str(after.discountNote)}` : ""}`;
    }
    case "GYM_SETTINGS_UPDATE":
      return "تم تعديل إعدادات الجيم الأساسية / العمولات / خطط الـ AI";
    default:
      return `${item.entityType} · ${item.entityId}`;
  }
}

export default function AuditLogsPage() {
  const { currentUser } = useShift();
  const isAdmin =
    currentUser?.role === "GYM_ADMIN" || currentUser?.role === "SUPER_ADMIN";

  const [category, setCategory] = useState<AuditCategory>("ALL");
  const [actorId, setActorId] = useState<string>("");
  const [fromDate, setFromDate] = useState<string>("");
  const [toDate, setToDate] = useState<string>("");
  const [searchText, setSearchText] = useState<string>("");
  const [page, setPage] = useState<number>(1);
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const [staffList, setStaffList] = useState<Staff[]>([]);
  const [data, setData] = useState<AuditLogListResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadLogs = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await auditApi.list({
        category,
        actorId: actorId || undefined,
        fromDate: fromDate || undefined,
        toDate: toDate || undefined,
        q: searchText || undefined,
        page,
        limit: 25,
      });
      setData(res);
    } catch (err: unknown) {
      setErrorMsg(
        err instanceof Error ? err.message : "تعذر تحميل سجل المراجعة"
      );
    } finally {
      setLoading(false);
    }
  }, [category, actorId, fromDate, toDate, searchText, page]);

  useEffect(() => {
    if (!isAdmin) return;
    auditApi
      .listStaff()
      .then((list) => setStaffList(Array.isArray(list) ? list : []))
      .catch(() => {});
  }, [isAdmin]);

  useEffect(() => {
    if (!isAdmin) return;
    const timer = setTimeout(() => {
      loadLogs();
    }, 200);
    return () => clearTimeout(timer);
  }, [isAdmin, loadLogs]);

  if (!isAdmin) {
    return (
      <div className="p-8 text-center bg-white border border-[#E1E5DF] rounded-3xl max-w-lg mx-auto mt-10 space-y-2">
        <ShieldAlert className="h-10 w-10 text-red-600 mx-auto" />
        <h2 className="text-base font-black text-[#14181F]">
          صلاحية مقيدة — مدير الجيم فقط
        </h2>
        <p className="text-xs text-[#5B6470]">
          سجل المراجعة والرقابة (Audit Log) متاح حصرياً لحساب مدير الجيم.
        </p>
      </div>
    );
  }

  const totalPages = data ? Math.max(1, Math.ceil(data.total / data.limit)) : 1;

  return (
    <div className="space-y-5 text-start" dir="rtl">
      {/* Header */}
      <div className="bg-white border border-[#E1E5DF] rounded-3xl p-5 flex items-center justify-between gap-4 flex-wrap shadow-xs">
        <div className="flex items-center gap-3">
          <div className="h-11 w-11 rounded-2xl bg-[#14181F] text-[#C6F24E] flex items-center justify-center shrink-0">
            <ShieldAlert className="h-6 w-6" />
          </div>
          <div>
            <h1 className="text-lg sm:text-xl font-black text-[#14181F]">
              سجل المراجعة والرقابة (Audit Log)
            </h1>
            <p className="text-xs text-[#5B6470] mt-0.5">
              يركّز على العمليات الحساسة فقط: تجاوزات الروتيشن (Override)، فتح/دخول حساب الأدمن، تعديلات أو إلغاء الاشتراكات، الخصومات اليدوية وإلغاء الفواتير وتعديل الإعدادات.
            </p>
          </div>
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={loadLogs}
          isLoading={loading}
          className="rounded-xl font-bold text-xs"
        >
          <RefreshCw className="h-3.5 w-3.5 me-1.5" />
          <span>تحديث السجل</span>
        </Button>
      </div>

      {/* 4 KPI Summary Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-[#14181F] text-white rounded-2xl p-4 space-y-1">
          <span className="text-[11px] text-white/75 font-bold block">
            إجمالي الأحداث اليوم
          </span>
          <b className="text-2xl font-mono font-black text-[#C6F24E]">
            {data?.stats.totalToday ?? 0}
          </b>
          <span className="text-[10px] text-white/60 block">
            من أصل {data?.total ?? 0} سجل مطابق للفلتر
          </span>
        </div>

        <button
          type="button"
          onClick={() => {
            setCategory("ROTATION");
            setPage(1);
          }}
          className="bg-amber-50 border border-amber-300 hover:border-amber-500 rounded-2xl p-4 text-start space-y-1 cursor-pointer transition-all"
        >
          <span className="text-[11px] text-amber-900 font-bold flex items-center justify-between">
            <span>تجاوزات الروتيشن اليوم (Override)</span>
            <RotateCcw className="h-4 w-4 text-amber-700" />
          </span>
          <b className="text-2xl font-mono font-black text-amber-950 block">
            {data?.stats.rotationOverridesToday ?? 0}
          </b>
          <span className="text-[10px] text-amber-800 block">
            فيتنس بروفايل + برايفت + تعديل الطابور
          </span>
        </button>

        <button
          type="button"
          onClick={() => {
            setCategory("SUBSCRIPTION");
            setPage(1);
          }}
          className="bg-white border border-[#E1E5DF] hover:border-[#14181F] rounded-2xl p-4 text-start space-y-1 cursor-pointer transition-all"
        >
          <span className="text-[11px] text-[#5B6470] font-bold flex items-center justify-between">
            <span>تعديلات الاشتراكات اليوم</span>
            <CreditCard className="h-4 w-4 text-emerald-700" />
          </span>
          <b className="text-2xl font-mono font-black text-[#14181F] block">
            {data?.stats.subscriptionEditsToday ?? 0}
          </b>
          <span className="text-[10px] text-[#5B6470] block">
            تجميد، فك تجميد، إلغاء، تغيير كابتن/كلاس
          </span>
        </button>

        <button
          type="button"
          onClick={() => {
            setCategory("AUTH");
            setPage(1);
          }}
          className="bg-white border border-[#E1E5DF] hover:border-[#14181F] rounded-2xl p-4 text-start space-y-1 cursor-pointer transition-all"
        >
          <span className="text-[11px] text-[#5B6470] font-bold flex items-center justify-between">
            <span>دخول وفتح الأدمن اليوم</span>
            <Lock className="h-4 w-4 text-indigo-700" />
          </span>
          <b className="text-2xl font-mono font-black text-[#14181F] block">
            {data?.stats.adminAccessToday ?? 0}
          </b>
          <span className="text-[10px] text-[#5B6470] block">
            تسجيل دخول حساب الأدمن وفتح لوحة الإدارة
          </span>
        </button>
      </div>

      {/* Category Pills + Filters */}
      <div className="bg-white border border-[#E1E5DF] rounded-2xl p-4 space-y-3 shadow-xs">
        <div className="flex items-center gap-1.5 flex-wrap">
          {CATEGORY_TABS.map((tab) => {
            const Icon = tab.icon;
            const active = category === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  setCategory(tab.id);
                  setPage(1);
                }}
                className={`px-3 py-1.5 rounded-xl text-xs font-black flex items-center gap-1.5 cursor-pointer transition-all ${
                  active
                    ? "bg-[#14181F] text-[#C6F24E]"
                    : "bg-[#F2F4F1] text-[#5B6470] hover:text-[#14181F]"
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 pt-2 border-t border-[#E1E5DF]">
          <div className="relative">
            <Search className="h-3.5 w-3.5 text-[#5B6470] absolute start-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchText}
              onChange={(e) => {
                setSearchText(e.target.value);
                setPage(1);
              }}
              placeholder="بحث باسم الموظف أو نوع العملية..."
              className="w-full ps-8 pe-3 py-2 rounded-xl bg-[#F6F8F5] border border-[#E1E5DF] text-xs focus:outline-none focus:border-[#14181F]"
            />
          </div>

          <SearchableSelect
            value={actorId}
            onChange={(e) => {
              setActorId(e.target.value);
              setPage(1);
            }}
            placeholder="تصفية حسب الموظف..."
            className="w-full px-3 py-2 rounded-xl bg-[#F6F8F5] border border-[#E1E5DF] text-xs font-bold"
          >
            <option value="">كل الموظفين والإدارة</option>
            {staffList.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name} ({ROLE_LABELS_AR[s.role] || s.role})
              </option>
            ))}
          </SearchableSelect>

          <input
            type="date"
            value={fromDate}
            onChange={(e) => {
              setFromDate(e.target.value);
              setPage(1);
            }}
            className="w-full px-3 py-2 rounded-xl bg-[#F6F8F5] border border-[#E1E5DF] text-xs font-mono"
            title="من تاريخ"
          />

          <div className="flex items-center gap-1.5">
            <input
              type="date"
              value={toDate}
              onChange={(e) => {
                setToDate(e.target.value);
                setPage(1);
              }}
              className="flex-1 px-3 py-2 rounded-xl bg-[#F6F8F5] border border-[#E1E5DF] text-xs font-mono"
              title="إلى تاريخ"
            />
            {(actorId || fromDate || toDate || searchText || category !== "ALL") && (
              <button
                type="button"
                onClick={() => {
                  setCategory("ALL");
                  setActorId("");
                  setFromDate("");
                  setToDate("");
                  setSearchText("");
                  setPage(1);
                }}
                className="px-2.5 py-2 rounded-xl bg-red-50 text-red-700 hover:bg-red-100 text-[11px] font-bold cursor-pointer shrink-0"
              >
                مسح
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Error */}
      {errorMsg && (
        <div className="p-3 rounded-2xl bg-red-50 border border-red-200 text-red-800 text-xs font-bold">
          {errorMsg}
        </div>
      )}

      {/* Logs Table */}
      <div className="bg-white border border-[#E1E5DF] rounded-3xl overflow-hidden shadow-xs">
        {loading && !data ? (
          <div className="p-10 text-center text-xs text-[#5B6470]">
            جاري تحميل سجل المراجعة...
          </div>
        ) : !data || data.items.length === 0 ? (
          <div className="p-10 text-center text-xs text-[#5B6470] space-y-1">
            <ShieldAlert className="h-8 w-8 text-[#5B6470]/40 mx-auto" />
            <p className="font-bold text-[#14181F]">لا توجد سجلات مطابقة لهذا الفلتر حالياً</p>
            <p>أي تجاوز للروتيشن أو تسجيل دخول أو تعديل اشتراك سيظهر هنا تلقائياً بالوقت والموظف.</p>
          </div>
        ) : (
          <div className="divide-y divide-[#E1E5DF]">
            {data.items.map((item) => {
              const meta = ACTION_META[item.action] || {
                label: item.action,
                badgeClass: "bg-gray-100 text-gray-800 border-gray-300",
              };
              const isOpen = expandedId === item.id;
              return (
                <div key={item.id} className="p-4 hover:bg-[#FAFBF9] transition-colors space-y-2">
                  <div className="flex items-start justify-between gap-3 flex-wrap">
                    <div className="space-y-1 min-w-0 flex-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span
                          className={`px-2.5 py-0.5 rounded-full border text-[11px] font-black ${meta.badgeClass}`}
                        >
                          {meta.label}
                        </span>
                        <span className="text-[11px] font-bold text-[#14181F] inline-flex items-center gap-1 bg-[#F2F4F1] px-2 py-0.5 rounded-lg">
                          <UserCheck className="h-3 w-3 text-emerald-700" />
                          <span>
                            {item.actor?.name || "النظام"}
                            {item.actor?.role
                              ? ` (${ROLE_LABELS_AR[item.actor.role] || item.actor.role})`
                              : ""}
                          </span>
                        </span>
                      </div>
                      <p className="text-xs font-bold text-[#14181F] leading-relaxed">
                        {buildArabicSummary(item)}
                      </p>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <span className="text-[11px] font-mono text-[#5B6470]">
                        {new Date(item.createdAt).toLocaleString("ar-EG", {
                          year: "numeric",
                          month: "short",
                          day: "numeric",
                          hour: "2-digit",
                          minute: "2-digit",
                        })}
                      </span>
                      {(item.before || item.after) && (
                        <button
                          type="button"
                          onClick={() => setExpandedId(isOpen ? null : item.id)}
                          className="px-2 py-1 rounded-lg bg-[#F2F4F1] hover:bg-[#E1E5DF] text-[10px] font-bold text-[#14181F] flex items-center gap-1 cursor-pointer"
                        >
                          <span>التفاصيل</span>
                          {isOpen ? (
                            <ChevronUp className="h-3 w-3" />
                          ) : (
                            <ChevronDown className="h-3 w-3" />
                          )}
                        </button>
                      )}
                    </div>
                  </div>

                  {isOpen && (item.before || item.after) && (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-2 pt-2 border-t border-[#E1E5DF]/70 text-[11px]">
                      {item.before && (
                        <div className="p-2.5 rounded-xl bg-red-50/60 border border-red-200/80 space-y-1">
                          <b className="text-red-900 block">قبل التعديل (Before):</b>
                          <pre
                            dir="ltr"
                            className="text-[10px] font-mono text-red-950 overflow-x-auto whitespace-pre-wrap break-all"
                          >
                            {JSON.stringify(item.before, null, 2)}
                          </pre>
                        </div>
                      )}
                      {item.after && (
                        <div className="p-2.5 rounded-xl bg-emerald-50/60 border border-emerald-200/80 space-y-1">
                          <b className="text-emerald-900 block">بعد التعديل / التفاصيل (After):</b>
                          <pre
                            dir="ltr"
                            className="text-[10px] font-mono text-emerald-950 overflow-x-auto whitespace-pre-wrap break-all"
                          >
                            {JSON.stringify(item.after, null, 2)}
                          </pre>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {/* Pagination Footer */}
        {data && data.total > data.limit && (
          <div className="px-4 py-3 bg-[#F8FAF6] border-t border-[#E1E5DF] flex items-center justify-between text-xs">
            <span className="text-[#5B6470] font-bold">
              صفحة {page} من {totalPages} (إجمالي {data.total} سجل)
            </span>
            <div className="flex items-center gap-1.5">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="h-8 text-xs font-bold"
              >
                <ChevronRight className="h-3.5 w-3.5" />
                <span>السابق</span>
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={page >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                className="h-8 text-xs font-bold"
              >
                <span>التالي</span>
                <ChevronLeft className="h-3.5 w-3.5" />
              </Button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
