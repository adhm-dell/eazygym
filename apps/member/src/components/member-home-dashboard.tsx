"use client";

import React from "react";
import {
  ScanBarcode,
  Calendar,
  Wallet,
  Dumbbell,
  AlertTriangle,
  CheckCircle2,
  WifiOff,
  Sparkles,
  CalendarDays,
  RotateCcw,
  CreditCard,
  MessageCircle,
  Utensils,
  Scale,
  RefreshCw,
  Activity,
  Snowflake,
  Flame,
  ArrowUpLeft,
  Clock,
  Star,
} from "lucide-react";
import type { MemberDashboardSummary, PendingReviewPrompt } from "@gym/contracts";
import { formatMoney } from "../lib/money";
import { Code128Barcode } from "./code128-barcode";

export type MemberTab =
  | "home"
  | "program"
  | "subscriptions"
  | "chat"
  | "freeze"
  | "wallet"
  | "classes";

interface MemberHomeDashboardProps {
  member: any;
  primarySub: any | null;
  subscriptions: any[];
  upcomingSubs: any[];
  wallet: { balance: number; transactions: any[] };
  todayClasses: any[];
  trainingOverview: any | null;
  summary: MemberDashboardSummary | null;
  isOffline: boolean;
  unreadChatCount: number;
  togglingAutoRenewId: string | null;
  onToggleAutoRenew: (sub: any, enabled: boolean) => void;
  onOpenKashierCheckout: (opts: {
    purpose: "RENEWAL" | "NEW_SUBSCRIPTION" | "INSTALLMENT";
    subscription?: any;
    planId?: string;
  }) => void;
  onNavigateTab: (tab: MemberTab) => void;
  getStatusBadge: (status: string, isUpcoming?: boolean) => React.ReactNode;
  pendingReviews?: PendingReviewPrompt[];
  onOpenReviewModal?: () => void;
}

export function MemberHomeDashboard({
  member,
  primarySub,
  subscriptions,
  upcomingSubs,
  wallet,
  todayClasses,
  trainingOverview,
  summary,
  isOffline,
  unreadChatCount,
  togglingAutoRenewId,
  onToggleAutoRenew,
  onOpenKashierCheckout,
  onNavigateTab,
  getStatusBadge,
  pendingReviews = [],
  onOpenReviewModal,
}: MemberHomeDashboardProps) {
  const workoutPlan = trainingOverview?.workoutPlan || null;
  const nutritionPlan = trainingOverview?.nutritionPlan || null;
  const workoutLogs: any[] = trainingOverview?.workoutLogs || [];
  const weightSummary = trainingOverview?.weightSummary || null;

  const ptSub =
    subscriptions.find((s) => s.kind === "PT" && s.status === "ACTIVE") ||
    subscriptions.find((s) => s.kind === "PT") ||
    null;

  const autoRenewRow = primarySub
    ? summary?.autoRenew.subscriptions.find(
        (r) => r.subscriptionId === primarySub.id
      )
    : null;
  const isPrimaryAutoRenew = Boolean(
    autoRenewRow?.autoRenewEnabled ?? primarySub?.autoRenewEnabled
  );

  const daysProgressPct = primarySub
    ? Math.min(
        100,
        Math.max(
          5,
          Math.round(
            ((Math.max(1, primarySub.durationDays) -
              Math.max(0, primarySub.daysLeft ?? 0)) /
              Math.max(1, primarySub.durationDays)) *
              100
          )
        )
      )
    : 0;

  const isExpiringSoon =
    primarySub &&
    primarySub.status === "ACTIVE" &&
    (primarySub.daysLeft ?? 99) <= 5 &&
    upcomingSubs.length === 0;
  const isExpired = primarySub && primarySub.status === "EXPIRED";
  const hasDueBalance = primarySub && (primarySub.remaining ?? 0) > 0;

  const pendingOnlineOrder = (summary?.onlineOrders || []).find(
    (o) => o.status === "PENDING" && o.checkoutUrl
  );

  return (
    <div className="space-y-4 text-start">
      {/* 1. Offline Notice */}
      {isOffline && (
        <div className="p-3 rounded-2xl bg-amber-50 border border-amber-200 text-amber-800 text-xs flex items-center gap-2 font-bold">
          <WifiOff className="h-4 w-4 shrink-0 text-amber-600" />
          <span>
            أنت تتصفح في وضع عدم الاتصال. باركود الدخول وبيانات عضويتك جاهزة للمسح
            في الاستقبال.
          </span>
        </div>
      )}

      {/* 1.5 Smart Access 1D Barcode Pass Card — Always at the Top of Home */}
      <section className="bg-white border-2 border-[#14181F] rounded-3xl p-4 sm:p-5 shadow-sm relative overflow-hidden">
        <div className="flex items-center justify-between gap-2 mb-3">
          <span className="text-xs font-black text-[#14181F] flex items-center gap-1.5">
            <ScanBarcode className="h-4 w-4" />
            <span>بطاقة الدخول الذكية</span>
          </span>
          <div className="flex items-center gap-1.5">
            {primarySub && getStatusBadge(primarySub.status)}
            <span className="text-[10px] font-bold text-emerald-700 bg-[#E3F5EA] px-2 py-0.5 rounded-full flex items-center gap-1">
              <CheckCircle2 className="h-3 w-3" />
              <span>يعمل Offline</span>
            </span>
          </div>
        </div>

        <div className="flex flex-col items-center gap-3">
          {/* Pure white high-contrast barcode container optimized for 1D laser & 2D barcode scanners */}
          <div
            dir="ltr"
            className="w-full max-w-[360px] bg-white border border-[#E1E5DF] rounded-2xl px-3 py-4 shadow-xs"
          >
            <Code128Barcode value={String(member?.code || "")} height={88} />
          </div>

          <div className="text-center space-y-1">
            <span className="text-[11px] text-[#5B6470] font-semibold block">
              كود العضو (للمسح على جهاز الاستقبال)
            </span>
            <b
              dir="ltr"
              className="inline-block text-3xl sm:text-4xl font-mono font-black text-[#14181F] tracking-widest tabular-nums"
            >
              {member?.code || "—"}
            </b>
            {member?.name && (
              <p className="text-xs font-bold text-[#14181F]">
                {member.name}
                {primarySub?.plan?.name ? (
                  <span className="text-[#5B6470] font-medium">
                    {" "}
                    · {primarySub.plan.name}
                  </span>
                ) : null}
              </p>
            )}
          </div>
        </div>
      </section>

      {/* 1.8 Pending 7-Day Review Prompt Banner */}
      {pendingReviews.length > 0 && onOpenReviewModal && (
        <div className="p-4 rounded-2xl bg-[#14181F] text-white border border-[#14181F] flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-sm">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-[#C6F24E] text-[#14181F] flex items-center justify-center shrink-0">
              <Star className="h-5 w-5 fill-[#14181F]" />
            </div>
            <div>
              <b className="text-sm font-black block">
                {pendingReviews.some((p) => p.targetType === "COACH") &&
                pendingReviews.some((p) => p.targetType === "GYM")
                  ? "مرّ أسبوع على اشتراكك! شاركنا تقييمك للكابتن وللجيم ⭐"
                  : pendingReviews[0]?.targetType === "COACH"
                  ? `مرّ أسبوع على تدريبك مع كابتن ${pendingReviews[0]?.coachName || ""} — قيّم تجربتك ⭐`
                  : "مرّ أسبوع على اشتراكك! شاركنا رأيك في تجربتك بالجيم ⭐"}
              </b>
              <span className="text-[11px] text-[#C9CFD6] block mt-0.5">
                تقييمك بياخد أقل من دقيقة وبيساعدنا نطور مستوى التدريب والخدمة.
              </span>
            </div>
          </div>
          <button
            type="button"
            onClick={onOpenReviewModal}
            className="px-4 py-2 rounded-xl bg-[#C6F24E] hover:bg-[#b8e442] text-[#14181F] font-black text-xs shrink-0 cursor-pointer"
          >
            قيّم الآن
          </button>
        </div>
      )}

      {/* 2. Smart Actionable Alerts (Pending Kashier Order / Due Balance / Expiring Soon) */}
      {pendingOnlineOrder && (
        <div className="p-3.5 rounded-2xl bg-indigo-50 border-2 border-indigo-300 text-indigo-950 text-xs flex items-center justify-between gap-3 flex-wrap shadow-xs">
          <div className="flex items-center gap-2 min-w-0">
            <CreditCard className="h-4 w-4 text-indigo-700 shrink-0" />
            <div>
              <b className="block font-black">
                لديك رابط تجديد أونلاين جاهز للدفع (Kashier)
              </b>
              <span className="text-[11px] text-indigo-900">
                {pendingOnlineOrder.planName || "تجديد اشتراك"} ·{" "}
                {formatMoney(pendingOnlineOrder.amount)}
              </span>
            </div>
          </div>
          <a
            href={pendingOnlineOrder.checkoutUrl!}
            className="px-3.5 py-2 rounded-xl bg-indigo-700 hover:bg-indigo-800 text-white font-black text-xs shrink-0"
          >
            إتمام الدفع الآن
          </a>
        </div>
      )}

      {hasDueBalance && (
        <div className="p-3.5 rounded-2xl bg-[#FDE7E4] border border-red-300 text-[#8F1F18] text-xs flex items-center justify-between gap-3 flex-wrap">
          <div className="flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 text-[#B3261E] shrink-0" />
            <div>
              <b className="font-black block">
                متبقي قسط مستحق: {formatMoney(primarySub.remaining)}
              </b>
              <span className="text-[11px]">
                يمكنك السداد الفوري أونلاين بالبطاقة أو المحفظة الإلكترونية عبر
                Kashier.
              </span>
            </div>
          </div>
          <button
            type="button"
            onClick={() =>
              onOpenKashierCheckout({
                purpose: "INSTALLMENT",
                subscription: primarySub,
              })
            }
            className="px-3.5 py-2 rounded-xl bg-[#B3261E] hover:bg-red-800 text-white font-black text-xs shrink-0 cursor-pointer flex items-center gap-1.5"
          >
            <CreditCard className="h-3.5 w-3.5" />
            <span>سداد أونلاين الآن</span>
          </button>
        </div>
      )}

      {(isExpiringSoon || isExpired) && (
        <div className="p-3.5 rounded-2xl bg-amber-50 border-2 border-amber-400 text-amber-950 text-xs flex items-center justify-between gap-3 flex-wrap">
          <div className="flex items-center gap-2">
            <RefreshCw className="h-4 w-4 text-amber-700 shrink-0" />
            <div>
              <b className="font-black block">
                {isExpired
                  ? "انتهى اشتراكك الحالي — جدّد الآن أونلاين في ثوانٍ!"
                  : `اشتراكك سينتهي خلال ${primarySub.daysLeft} أيام فقط`}
              </b>
              <span className="text-[11px] text-amber-900">
                جدّد عبر Kashier وفعّل التجديد التلقائي لضمان استمرار دخولك بدون
                انقطاع.
              </span>
            </div>
          </div>
          <button
            type="button"
            onClick={() =>
              onOpenKashierCheckout({
                purpose: "RENEWAL",
                subscription: primarySub,
              })
            }
            className="px-3.5 py-2 rounded-xl bg-[#14181F] hover:bg-black text-[#C6F24E] font-black text-xs shrink-0 cursor-pointer flex items-center gap-1.5"
          >
            <CreditCard className="h-3.5 w-3.5" />
            <span>تجديد أونلاين (Kashier)</span>
          </button>
        </div>
      )}

      {/* 3. 4 Executive Member KPI Cards */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
        <button
          type="button"
          onClick={() => onNavigateTab("subscriptions")}
          className="bg-white border border-[#E1E5DF] hover:border-[#14181F] rounded-2xl p-3.5 text-start transition-all cursor-pointer shadow-xs"
        >
          <div className="flex items-center justify-between text-[#5B6470]">
            <span className="text-[11px] font-bold">الاشتراك الحالي</span>
            <CreditCard className="h-4 w-4 text-[#14181F]" />
          </div>
          <p className="text-xl sm:text-2xl font-black text-[#14181F] mt-1 tabular-nums">
            {primarySub
              ? primarySub.status === "ACTIVE"
                ? `${primarySub.daysLeft} يوم`
                : primarySub.status === "FROZEN"
                ? "مجمّد"
                : "منتهي"
              : "لا يوجد"}
          </p>
          <p className="text-[10px] text-[#5B6470] mt-0.5 truncate">
            {primarySub?.plan?.name || "اشترك الآن أونلاين"}
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigateTab("program")}
          className="bg-white border border-[#E1E5DF] hover:border-[#14181F] rounded-2xl p-3.5 text-start transition-all cursor-pointer shadow-xs"
        >
          <div className="flex items-center justify-between text-[#5B6470]">
            <span className="text-[11px] font-bold">التزامك هذا الشهر</span>
            <Activity className="h-4 w-4 text-emerald-700" />
          </div>
          <p className="text-xl sm:text-2xl font-black text-[#14181F] mt-1 tabular-nums">
            {summary?.attendance.visitsThisMonth ?? 0}
            <span className="text-xs font-bold text-[#5B6470] ms-1">زيارة</span>
          </p>
          <p className="text-[10px] text-emerald-700 font-bold mt-0.5 truncate">
            {workoutLogs.length} تمرين مسجل · إجمالي{" "}
            {summary?.attendance.totalVisits ?? 0} دخول
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigateTab(ptSub ? "chat" : "classes")}
          className="bg-white border border-[#E1E5DF] hover:border-[#14181F] rounded-2xl p-3.5 text-start transition-all cursor-pointer shadow-xs"
        >
          <div className="flex items-center justify-between text-[#5B6470]">
            <span className="text-[11px] font-bold">
              {ptSub ? "جلسات البرايفت (PT)" : "حصص اليوم"}
            </span>
            <Dumbbell className="h-4 w-4 text-amber-600" />
          </div>
          <p className="text-xl sm:text-2xl font-black text-[#14181F] mt-1 tabular-nums">
            {ptSub
              ? `${ptSub.sessionsLeft ?? 0} / ${ptSub.totalSessions ?? 0}`
              : todayClasses.length}
          </p>
          <p className="text-[10px] text-[#5B6470] mt-0.5 truncate">
            {ptSub
              ? `كابتن: ${ptSub.activeCoach?.name || "غير محدد"}`
              : "حصص لياقة جماعية متاحة"}
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigateTab("wallet")}
          className="bg-white border border-[#E1E5DF] hover:border-[#14181F] rounded-2xl p-3.5 text-start transition-all cursor-pointer shadow-xs"
        >
          <div className="flex items-center justify-between text-[#5B6470]">
            <span className="text-[11px] font-bold">رصيد المحفظة</span>
            <Wallet className="h-4 w-4 text-emerald-700" />
          </div>
          <p className="text-lg sm:text-xl font-black text-[#14181F] mt-1 tabular-nums truncate">
            {formatMoney(wallet.balance)}
          </p>
          <p className="text-[10px] text-[#5B6470] mt-0.5 truncate">
            {hasDueBalance
              ? `قسط متبقي: ${formatMoney(primarySub.remaining)}`
              : "لا توجد مديونيات ✓"}
          </p>
        </button>
      </section>

      {/* 4. Quick Actions Strip */}
      <section className="grid grid-cols-2 sm:grid-cols-4 gap-2">
        <button
          type="button"
          onClick={() =>
            onOpenKashierCheckout({
              purpose: primarySub ? "RENEWAL" : "NEW_SUBSCRIPTION",
              subscription: primarySub || undefined,
            })
          }
          className="p-2.5 rounded-xl bg-[#14181F] hover:bg-black text-[#C6F24E] font-black text-xs flex items-center justify-center gap-1.5 cursor-pointer transition-colors shadow-xs"
        >
          <CreditCard className="h-3.5 w-3.5 shrink-0" />
          <span>{primarySub ? "تجديد أونلاين (Kashier)" : "اشترك أونلاين"}</span>
        </button>
        <button
          type="button"
          onClick={() => onNavigateTab("program")}
          className="p-2.5 rounded-xl bg-[#C6F24E] hover:bg-[#b5e03e] text-[#14181F] font-black text-xs flex items-center justify-center gap-1.5 cursor-pointer transition-colors shadow-xs"
        >
          <Sparkles className="h-3.5 w-3.5 shrink-0" />
          <span>برنامجي وتسجيل الأوزان</span>
        </button>
        <button
          type="button"
          onClick={() => onNavigateTab("chat")}
          className="p-2.5 rounded-xl bg-white border border-[#E1E5DF] hover:border-[#14181F] text-[#14181F] font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
        >
          <MessageCircle className="h-3.5 w-3.5 shrink-0" />
          <span>مراسلة الكابتن</span>
          {unreadChatCount > 0 && (
            <span className="px-1.5 py-0.5 rounded-full bg-red-600 text-white text-[9px] font-black">
              {unreadChatCount}
            </span>
          )}
        </button>
        <button
          type="button"
          onClick={() => onNavigateTab("freeze")}
          className="p-2.5 rounded-xl bg-white border border-[#E1E5DF] hover:border-[#14181F] text-[#14181F] font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
        >
          <Snowflake className="h-3.5 w-3.5 text-blue-600 shrink-0" />
          <span>تجميد الاشتراك</span>
        </button>
      </section>

      {/* 5. Main 2-Column Responsive Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        {/* Primary Column (7 cols on lg) */}
        <div className="lg:col-span-7 space-y-4">
          {/* Active Subscription & Auto-Renew Hero Card */}
          {primarySub ? (
            <section className="bg-[#14181F] text-white rounded-3xl p-5 shadow-sm space-y-4">
              <div className="flex items-start justify-between gap-2 flex-wrap">
                <div>
                  <span className="text-[11px] text-[#C9CFD6] font-medium block">
                    الاشتراك الرئيسي
                  </span>
                  <h3 className="text-lg sm:text-xl font-black text-white mt-0.5">
                    {primarySub.plan?.name || "اشتراك الجيم"}
                  </h3>
                  <p className="text-[11px] text-white/75 mt-0.5">
                    من{" "}
                    {new Date(primarySub.startDate).toLocaleDateString("ar-EG")}{" "}
                    حتى{" "}
                    <b className="text-[#C6F24E]">
                      {new Date(primarySub.endDate).toLocaleDateString("ar-EG")}
                    </b>
                  </p>
                </div>
                {getStatusBadge(primarySub.status)}
              </div>

              {/* Progress Bar */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-white/85">
                    متبقي{" "}
                    <b className="text-[#C6F24E] font-mono">
                      {primarySub.daysLeft} يوم
                    </b>{" "}
                    من {primarySub.durationDays} يوم
                  </span>
                  <span className="font-mono font-bold text-white/75">
                    {daysProgressPct}%
                  </span>
                </div>
                <div className="h-2.5 bg-white/15 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-[#C6F24E] rounded-full transition-all"
                    style={{ width: `${daysProgressPct}%` }}
                  />
                </div>
              </div>

              {/* Freeze + Auto-Renew Live Control Row */}
              <div className="p-3 rounded-2xl bg-white/5 border border-white/10 flex items-center justify-between gap-3 flex-wrap">
                <div className="flex items-center gap-2.5">
                  <div
                    className={`h-9 w-9 rounded-xl flex items-center justify-center shrink-0 ${
                      isPrimaryAutoRenew
                        ? "bg-[#C6F24E] text-[#14181F]"
                        : "bg-white/10 text-white/75"
                    }`}
                  >
                    <RefreshCw className="h-4 w-4" />
                  </div>
                  <div>
                    <b className="text-xs font-black text-white block">
                      التجديد التلقائي عبر Kashier
                    </b>
                    <span className="text-[10px] text-white/75">
                      {isPrimaryAutoRenew
                        ? "مفعّل ✓ — سيصلك رابط دفع فوري قبل الانتهاء بـ 24 ساعة"
                        : "غير مفعّل — فعّله لتجديد اشتراكك أونلاين بدون انقطاع"}
                    </span>
                  </div>
                </div>

                <button
                  type="button"
                  disabled={togglingAutoRenewId === primarySub.id}
                  onClick={() =>
                    onToggleAutoRenew(primarySub, !isPrimaryAutoRenew)
                  }
                  className={`px-3 py-1.5 rounded-xl text-xs font-black transition-all cursor-pointer shrink-0 ${
                    isPrimaryAutoRenew
                      ? "bg-[#C6F24E] text-[#14181F] hover:bg-[#b5e03e]"
                      : "bg-white/15 text-white hover:bg-white/25"
                  }`}
                >
                  {togglingAutoRenewId === primarySub.id
                    ? "جاري..."
                    : isPrimaryAutoRenew
                    ? "مفعّل ✓"
                    : "تفعيل الآن"}
                </button>
              </div>

              {/* Actions */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() =>
                    onOpenKashierCheckout({
                      purpose: "RENEWAL",
                      subscription: primarySub,
                    })
                  }
                  className="py-2.5 px-4 rounded-xl bg-[#C6F24E] hover:bg-[#b5e03e] text-[#14181F] font-black text-xs flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
                >
                  <CreditCard className="h-4 w-4" />
                  <span>تجديد أونلاين الآن (Kashier)</span>
                </button>
                <button
                  type="button"
                  onClick={() => onNavigateTab("subscriptions")}
                  className="py-2.5 px-4 rounded-xl bg-white/10 hover:bg-white/20 text-white font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
                >
                  <span>تفاصيل الاشتراك والمدفوعات</span>
                  <ArrowUpLeft className="h-3.5 w-3.5" />
                </button>
              </div>
            </section>
          ) : (
            <section className="bg-[#14181F] text-white rounded-3xl p-6 text-center space-y-3">
              <h3 className="text-base font-black">لا يوجد اشتراك نشط حالياً</h3>
              <p className="text-xs text-white/75">
                اختر الباقة المناسبة لك واشترك أونلاين فوراً عبر بوابة الدفع
                Kashier لتفعيل دخولك للصالة مباشرة.
              </p>
              <button
                type="button"
                onClick={() =>
                  onOpenKashierCheckout({ purpose: "NEW_SUBSCRIPTION" })
                }
                className="px-5 py-2.5 rounded-xl bg-[#C6F24E] text-[#14181F] font-black text-xs cursor-pointer inline-flex items-center gap-1.5"
              >
                <CreditCard className="h-4 w-4" />
                <span>تصفح الباقات واشترك أونلاين</span>
              </button>
            </section>
          )}

          {/* My Training, Nutrition & Weight Progress Snapshot */}
          <section className="bg-white border border-[#E1E5DF] rounded-2xl p-4 space-y-3 shadow-xs">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <div className="h-8 w-8 rounded-xl bg-[#14181F] text-[#C6F24E] flex items-center justify-center shrink-0">
                  <Sparkles className="h-4 w-4" />
                </div>
                <div>
                  <h3 className="text-xs sm:text-sm font-black text-[#14181F]">
                    ملخص برنامجك التدريبي والغذائي
                  </h3>
                  <p className="text-[10px] text-[#5B6470]">
                    تابع تمرينك اليوم، سعراتك، وتطور وزنك وأوزانك
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => onNavigateTab("program")}
                className="px-2.5 py-1 rounded-lg bg-[#C6F24E] text-[#14181F] text-[11px] font-black hover:bg-[#b5e03e] cursor-pointer shrink-0"
              >
                فتح برنامجي
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
              {/* Workout Plan Mini Card */}
              <div className="p-3 rounded-xl bg-[#F8FAF6] border border-[#E1E5DF] space-y-1.5">
                <div className="flex items-center gap-1.5 text-[#5B6470] text-[10px] font-bold">
                  <Dumbbell className="h-3.5 w-3.5 text-[#14181F]" />
                  <span>نظام التمرين النشط</span>
                </div>
                {workoutPlan ? (
                  <>
                    <b className="text-xs font-black text-[#14181F] block truncate">
                      {workoutPlan.name}
                    </b>
                    <p className="text-[10px] text-[#5B6470]">
                      {workoutPlan.days?.length || 0} أيام تمرين ·{" "}
                      {workoutPlan.weeks} أسابيع
                    </p>
                  </>
                ) : (
                  <p className="text-[11px] text-[#5B6470]">
                    سيقوم الكابتن بإضافة نظام التمرين قريباً
                  </p>
                )}
              </div>

              {/* Nutrition Plan Mini Card */}
              <div className="p-3 rounded-xl bg-[#F8FAF6] border border-[#E1E5DF] space-y-1.5">
                <div className="flex items-center gap-1.5 text-[#5B6470] text-[10px] font-bold">
                  <Utensils className="h-3.5 w-3.5 text-emerald-700" />
                  <span>نظام التغذية النشط</span>
                </div>
                {nutritionPlan ? (
                  <>
                    <b className="text-xs font-black text-[#14181F] block truncate">
                      {nutritionPlan.name}
                    </b>
                    <div className="flex items-center gap-1.5 flex-wrap text-[10px] font-mono">
                      <span className="px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-900 font-bold flex items-center gap-0.5">
                        <Flame className="h-2.5 w-2.5" />
                        {nutritionPlan.dailyCalories} kcal
                      </span>
                      <span className="text-[#5B6470]">
                        P:{nutritionPlan.dailyProtein}g · C:
                        {nutritionPlan.dailyCarbs}g
                      </span>
                    </div>
                  </>
                ) : (
                  <p className="text-[11px] text-[#5B6470]">
                    لا يوجد نظام تغذية نشط حالياً
                  </p>
                )}
              </div>
            </div>

            {/* Body Weight & Last Logged Workout Strip */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px]">
              <div className="p-2.5 rounded-xl bg-[#F2F4F1] flex items-center justify-between gap-2">
                <span className="flex items-center gap-1.5 font-bold text-[#14181F]">
                  <Scale className="h-3.5 w-3.5 text-emerald-700" />
                  <span>الوزن الحالي:</span>
                </span>
                {weightSummary ? (
                  <span className="font-mono font-black text-[#14181F]">
                    {weightSummary.currentWeight} كجم (
                    {weightSummary.weightChange > 0 ? "+" : ""}
                    {weightSummary.weightChange})
                  </span>
                ) : (
                  <button
                    type="button"
                    onClick={() => onNavigateTab("program")}
                    className="text-[10px] font-bold text-emerald-700 underline cursor-pointer"
                  >
                    سجّل وزنك
                  </button>
                )}
              </div>

              <div className="p-2.5 rounded-xl bg-[#F2F4F1] flex items-center justify-between gap-2">
                <span className="flex items-center gap-1.5 font-bold text-[#14181F]">
                  <Clock className="h-3.5 w-3.5 text-[#5B6470]" />
                  <span>آخر تمرين:</span>
                </span>
                {workoutLogs[0] ? (
                  <span className="font-bold text-[#14181F] truncate">
                    {workoutLogs[0].dayName} ·{" "}
                    {new Date(workoutLogs[0].startedAt).toLocaleDateString(
                      "ar-EG"
                    )}
                  </span>
                ) : (
                  <span className="text-[#5B6470]">لم تسجل بعد</span>
                )}
              </div>
            </div>
          </section>

          {/* PT Coach + Today's Group Classes */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {ptSub && (
              <section className="bg-white border border-[#E1E5DF] rounded-2xl p-4 space-y-2.5 shadow-xs">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2 min-w-0">
                    <div className="h-8 w-8 rounded-xl bg-[#14181F] text-[#C6F24E] flex items-center justify-center shrink-0">
                      <Dumbbell className="h-4 w-4" />
                    </div>
                    <div className="min-w-0">
                      <b className="text-xs font-black text-[#14181F] block truncate">
                        {ptSub.plan?.name || "تدريب خاص (PT)"}
                      </b>
                      <span className="text-[10px] text-[#5B6470] block truncate">
                        الكابتن: {ptSub.activeCoach?.name || "غير محدد"}
                      </span>
                    </div>
                  </div>
                  <span className="text-[10px] font-black px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-800 shrink-0">
                    {ptSub.sessionsLeft ?? 0} جلسة
                  </span>
                </div>

                {ptSub.activeCoach && (
                  <button
                    type="button"
                    onClick={() => onNavigateTab("chat")}
                    className="w-full py-2 px-3 rounded-xl bg-[#14181F] hover:bg-black text-[#C6F24E] text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <MessageCircle className="h-3.5 w-3.5" />
                    <span>مراسلة كابتن {ptSub.activeCoach.name}</span>
                  </button>
                )}
              </section>
            )}

            <section
              className={`bg-white border border-[#E1E5DF] rounded-2xl p-4 space-y-2.5 shadow-xs ${
                ptSub ? "" : "sm:col-span-2"
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-black text-[#14181F] flex items-center gap-1.5">
                  <CalendarDays className="h-4 w-4 text-emerald-700" />
                  <span>حصص اليوم ({todayClasses.length})</span>
                </span>
                <button
                  type="button"
                  onClick={() => onNavigateTab("classes")}
                  className="text-[11px] font-bold text-emerald-700 hover:underline cursor-pointer"
                >
                  الجدول الكامل
                </button>
              </div>
              {todayClasses.length > 0 ? (
                <div className="space-y-1.5">
                  {todayClasses.slice(0, 2).map((cls) => (
                    <div
                      key={cls.id}
                      className="p-2.5 rounded-xl bg-[#F8FAF6] border border-[#E1E5DF] flex items-center justify-between text-xs"
                    >
                      <div className="min-w-0">
                        <b className="text-[#14181F] block truncate">
                          {cls.name}
                        </b>
                        <span className="text-[10px] text-[#5B6470] font-mono">
                          {cls.startTime} - {cls.endTime}
                        </span>
                      </div>
                      <span className="text-[10px] font-bold bg-[#14181F] text-[#C6F24E] px-2 py-0.5 rounded-lg shrink-0">
                        اليوم
                      </span>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-[#5B6470] py-2">
                  لا توجد حصص جماعية مجدولة لباقي اليوم.
                </p>
              )}
            </section>
          </div>
        </div>

        {/* Secondary Column (5 cols on lg) */}
        <div className="lg:col-span-5 space-y-4">
          {/* Queued Early Renewals */}
          {upcomingSubs.length > 0 && (
            <section className="bg-indigo-50/80 border border-indigo-200 rounded-2xl p-3.5 space-y-2">
              <div className="flex items-center justify-between">
                <b className="text-xs font-black text-indigo-950 flex items-center gap-1.5">
                  <RotateCcw className="h-3.5 w-3.5 text-indigo-700" />
                  <span>تجديد مبكر مجدول ({upcomingSubs.length})</span>
                </b>
                <span className="text-[10px] font-bold text-indigo-700 bg-white px-2 py-0.5 rounded-full border border-indigo-200">
                  تفعيل تلقائي
                </span>
              </div>
              <div className="space-y-1.5">
                {upcomingSubs.map((u) => (
                  <div
                    key={u.id}
                    className="p-2.5 rounded-xl bg-white border border-indigo-200/80 flex items-center justify-between gap-2 text-xs"
                  >
                    <div>
                      <b className="text-[#14181F] block text-xs">
                        {u.plan?.name}
                      </b>
                      <span className="text-[10px] text-[#5B6470]">
                        يبدأ تلقائياً في{" "}
                        <b className="text-indigo-900">
                          {new Date(u.startDate).toLocaleDateString("ar-EG")}
                        </b>
                      </span>
                    </div>
                    <span className="text-[10px] font-mono font-bold bg-indigo-100 text-indigo-900 px-2 py-1 rounded-lg shrink-0">
                      {u.durationDays} يوم
                    </span>
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* Attendance & Recent Check-ins Card */}
          <section className="bg-white border border-[#E1E5DF] rounded-2xl p-4 space-y-3 shadow-xs">
            <div className="flex items-center justify-between">
              <h3 className="text-xs sm:text-sm font-black text-[#14181F] flex items-center gap-1.5">
                <Calendar className="h-4 w-4 text-emerald-700" />
                <span>سجل حضورك وزياراتك</span>
              </h3>
              <span className="text-[10px] font-mono font-bold bg-[#F2F4F1] text-[#14181F] px-2 py-0.5 rounded-md">
                آخر 30 يوم: {summary?.attendance.visitsLast30Days ?? 0}
              </span>
            </div>

            {summary?.attendance.recentCheckIns &&
            summary.attendance.recentCheckIns.length > 0 ? (
              <div className="space-y-1.5 max-h-52 overflow-y-auto">
                {summary.attendance.recentCheckIns.slice(0, 6).map((c) => (
                  <div
                    key={c.id}
                    className="p-2 rounded-xl bg-[#F8FAF6] border border-[#E1E5DF] flex items-center justify-between text-[11px]"
                  >
                    <span className="font-bold text-[#14181F]">
                      {c.allowed ? "دخول ناجح ✓" : `مرفوض (${c.reason})`}
                    </span>
                    <span className="font-mono text-[10px] text-[#5B6470]">
                      {new Date(c.scannedAt).toLocaleString("ar-EG", {
                        month: "short",
                        day: "numeric",
                        hour: "2-digit",
                        minute: "2-digit",
                      })}
                    </span>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-xs text-[#5B6470] text-center py-4 bg-[#F8FAF6] rounded-xl border border-dashed border-[#E1E5DF]">
                لا توجد زيارات مسجلة بعد — امسح رمز الـ QR في الاستقبال عند
                دخولك القادم.
              </p>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
