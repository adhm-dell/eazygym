"use client";

import React, { useState, useEffect, useMemo } from "react";
import { SearchableSelect } from "@gym/ui";
import {
  CreditCard,
  ShieldCheck,
  X,
  RefreshCw,
  Loader2,
  AlertCircle,
  CheckCircle2,
  Sparkles,
  Dumbbell,
  Calendar,
  UserCheck,
} from "lucide-react";
import { memberApi } from "../lib/api";
import { formatMoney } from "../lib/money";

export interface KashierRenewalDialogProps {
  isOpen: boolean;
  onClose: () => void;
  purpose: "RENEWAL" | "NEW_SUBSCRIPTION" | "INSTALLMENT" | "AI_PLAN";
  subscription?: any | null;
  subscriptions?: any[];
  plans: any[];
  coaches?: Array<{ id: string; name: string }>;
  classSchedules?: any[];
  initialPlanId?: string | null;
  initialKindFilter?: "ALL" | "GYM" | "PT" | "CLASS";
  aiSubscription?: {
    enabledByGym: boolean;
    price: number;
    durationDays: number;
    dailyLimit?: number;
    usedToday?: number;
    remainingToday?: number | null;
    hasActiveSubscription: boolean;
    expiresAt: string | null;
    daysLeft: number;
  } | null;
  kashierConfigured?: boolean;
  kashierMode?: "test" | "live";
}

const DAYS_AR = [
  "الأحد",
  "الاثنين",
  "الثلاثاء",
  "الأربعاء",
  "الخميس",
  "الجمعة",
  "السبت",
];

export function KashierRenewalDialog({
  isOpen,
  onClose,
  purpose,
  subscription,
  subscriptions = [],
  plans,
  coaches = [],
  classSchedules = [],
  initialPlanId,
  initialKindFilter,
  aiSubscription = null,
  kashierConfigured = false,
  kashierMode = "test",
}: KashierRenewalDialogProps) {
  const [kindFilter, setKindFilter] = useState<"ALL" | "GYM" | "PT" | "CLASS">(
    "ALL"
  );
  const [selectedPlanId, setSelectedPlanId] = useState<string>("");
  const [selectedCoachId, setSelectedCoachId] = useState<string>("");
  const [selectedClassSlotId, setSelectedClassSlotId] = useState<string>("");
  const [enableAutoRenew, setEnableAutoRenew] = useState<boolean>(true);
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [liveAiSub, setLiveAiSub] = useState(aiSubscription);
  const [loadingAiPrice, setLoadingAiPrice] = useState(false);

  useEffect(() => {
    setLiveAiSub(aiSubscription);
  }, [aiSubscription]);

  // Always fetch latest Admin-configured AI price & daily limit when opening AI_PLAN checkout
  useEffect(() => {
    if (!isOpen || purpose !== "AI_PLAN") return;
    let mounted = true;
    setLoadingAiPrice(true);
    memberApi
      .getDashboardSummary()
      .then((res) => {
        if (mounted && res?.aiSubscription) {
          setLiveAiSub(res.aiSubscription);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (mounted) setLoadingAiPrice(false);
      });
    return () => {
      mounted = false;
    };
  }, [isOpen, purpose]);

  useEffect(() => {
    if (!isOpen) return;
    setErrorMsg(null);
    const defaultPlanId =
      initialPlanId ||
      subscription?.autoRenewPlanId ||
      subscription?.planId ||
      plans.find((p) => p.isActive)?.id ||
      "";
    const defaultPlan = plans.find((p) => p.id === defaultPlanId);

    setKindFilter(
      initialKindFilter
        ? initialKindFilter
        : initialPlanId && defaultPlan?.kind
        ? defaultPlan.kind
        : purpose === "RENEWAL" && subscription?.kind
        ? subscription.kind
        : "ALL"
    );
    setSelectedPlanId(defaultPlanId);
    setSelectedCoachId(subscription?.activeCoach?.id || "");
    setSelectedClassSlotId(
      defaultPlan?.classScheduleId ||
        subscription?.classSlots?.[0]?.classScheduleId ||
        ""
    );
    setEnableAutoRenew(
      purpose === "INSTALLMENT"
        ? Boolean(subscription?.autoRenewEnabled)
        : true
    );
  }, [isOpen, initialPlanId, subscription, plans, purpose]);

  const activePlans = useMemo(
    () =>
      plans.filter((p) => {
        if (p.isActive === false) return false;
        if (kindFilter !== "ALL" && p.kind !== kindFilter) return false;
        return true;
      }),
    [plans, kindFilter]
  );

  const selectedPlan = useMemo(
    () =>
      plans.find((p) => p.id === selectedPlanId) ||
      activePlans[0] ||
      subscription?.plan ||
      null,
    [plans, activePlans, selectedPlanId, subscription]
  );

  // When category filter changes, keep selection valid
  useEffect(() => {
    if (!isOpen || purpose === "INSTALLMENT") return;
    if (
      activePlans.length > 0 &&
      !activePlans.some((p) => p.id === selectedPlanId)
    ) {
      setSelectedPlanId(activePlans[0].id);
    }
  }, [kindFilter, activePlans, selectedPlanId, isOpen, purpose]);

  // Detect whether purchasing this plan will be an Early Renewal (same active bucket) OR an Additional Membership
  const matchingActiveSubInBucket = useMemo(() => {
    if (!selectedPlan) return null;
    const targetKind = selectedPlan.kind;
    const isBundle = targetKind === "PT" && Boolean(selectedPlan.grantsFloorAccess);
    return (
      subscriptions.find((s) => {
        if (s.status !== "ACTIVE") return false;
        if (s.kind !== targetKind) return false;
        if (targetKind === "PT") {
          const sBundle = Boolean(s.plan?.grantsFloorAccess);
          return sBundle === isBundle && (s.sessionsLeft === null || s.sessionsLeft > 0);
        }
        return true;
      }) || null
    );
  }, [selectedPlan, subscriptions]);

  if (!isOpen) return null;

  const fixedClassSchedule = selectedPlan?.classScheduleId
    ? classSchedules.find((cs) => cs.id === selectedPlan.classScheduleId)
    : null;

  const effectiveAiSub = liveAiSub || aiSubscription;

  const payableAmountPiasters =
    purpose === "AI_PLAN"
      ? effectiveAiSub?.price || 0
      : purpose === "INSTALLMENT"
      ? subscription?.remaining || 0
      : selectedPlan?.price || 0;

  const effectivePurpose:
    | "RENEWAL"
    | "NEW_SUBSCRIPTION"
    | "INSTALLMENT"
    | "AI_PLAN" =
    purpose === "AI_PLAN"
      ? "AI_PLAN"
      : purpose === "INSTALLMENT"
      ? "INSTALLMENT"
      : matchingActiveSubInBucket
      ? "RENEWAL"
      : "NEW_SUBSCRIPTION";

  const titleLabel =
    purpose === "AI_PLAN"
      ? "اشتراك خطط الذكاء الاصطناعي (AI Plans)"
      : purpose === "INSTALLMENT"
      ? "سداد القسط المتبقي أونلاين"
      : matchingActiveSubInBucket
      ? "تجديد مبكر / ترقية عبر Kashier"
      : "اشتراك جديد عبر Kashier";

  const handleProceed = async () => {
    if (
      purpose !== "INSTALLMENT" &&
      purpose !== "AI_PLAN" &&
      selectedPlan?.kind === "CLASS" &&
      !selectedPlan.classScheduleId &&
      classSchedules.length > 0 &&
      !selectedClassSlotId
    ) {
      setErrorMsg("يرجى اختيار موعد الكلاس المطلوب قبل المتابعة للدفع");
      return;
    }

    setSubmitting(true);
    setErrorMsg(null);
    try {
      const origin =
        typeof window !== "undefined" ? window.location.origin : undefined;

      const classSlotIds =
        purpose !== "AI_PLAN" && selectedPlan?.kind === "CLASS"
          ? selectedPlan.classScheduleId
            ? [selectedPlan.classScheduleId]
            : selectedClassSlotId
            ? [selectedClassSlotId]
            : []
          : [];

      const res = await memberApi.createKashierCheckout({
        purpose: effectivePurpose,
        subscriptionId:
          purpose === "AI_PLAN"
            ? null
            : purpose === "INSTALLMENT"
            ? subscription?.id
            : matchingActiveSubInBucket?.id || subscription?.id || null,
        planId:
          purpose === "AI_PLAN"
            ? null
            : purpose === "INSTALLMENT"
            ? subscription?.planId
            : selectedPlan?.id,
        coachId:
          purpose !== "AI_PLAN" && selectedPlan?.kind === "PT"
            ? selectedCoachId || null
            : null,
        classSlotIds,
        enableAutoRenew: purpose === "AI_PLAN" ? false : enableAutoRenew,
        returnOrigin: origin,
      });

      if (res?.checkoutUrl) {
        window.location.href = res.checkoutUrl;
      } else {
        setErrorMsg("تعذر إنشاء رابط الدفع من بوابة Kashier");
      }
    } catch (err: any) {
      setErrorMsg(
        err?.response?.message ||
          err?.message ||
          "حدث خطأ أثناء تجهيز بوابة الدفع Kashier"
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/55 backdrop-blur-[2px] flex items-center justify-center p-4 overflow-y-auto">
      <div
        className="bg-white rounded-3xl border border-[#E1E5DF] w-full max-w-lg shadow-2xl overflow-hidden text-start my-auto"
        dir="rtl"
      >
        {/* Header */}
        <div className="p-5 bg-[#14181F] text-white flex items-start justify-between gap-3">
          <div className="space-y-1">
            <div className="flex items-center gap-1.5 text-[11px] font-black text-[#C6F24E]">
              <CreditCard className="h-3.5 w-3.5" />
              <span>بوابة الدفع الإلكتروني · Kashier</span>
              {kashierMode === "test" && (
                <span className="px-1.5 py-0.5 rounded bg-white/10 text-amber-300 text-[9px]">
                  TEST
                </span>
              )}
            </div>
            <h3 className="text-base font-black text-white">{titleLabel}</h3>
            <p className="text-[11px] text-white/75">
              اشترك في عضوية جيم، تجديد مبكر، تدريب خاص (PT)، أو كلاسيس جماعية
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-white cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 space-y-4 max-h-[78vh] overflow-y-auto">
          {purpose === "AI_PLAN" ? (
            <div className="p-4 rounded-2xl bg-[#14181F] text-white space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-black text-[#C6F24E]">
                  <Sparkles className="h-4 w-4" />
                  <span>باقة خطط الذكاء الاصطناعي (AI Plans)</span>
                </span>
                <span className="px-2.5 py-0.5 rounded-full bg-white/15 text-[#C6F24E] text-[11px] font-black">
                  {effectiveAiSub?.durationDays || 30} يوم
                </span>
              </div>
              <ul className="space-y-1.5 text-[11px] text-white/85 leading-relaxed">
                <li>✓ استكمال تفاصيل جسمك وهدفك والأكلات اللي بتحبها ومبتحبهاش</li>
                <li>✓ توليد فوري لنظام تمرين احترافي متوازن بالمجموعات العضلية</li>
                <li>✓ نظام تغذية كامل بالسعرات والماكروز وبدائل وجبات بالجرام</li>
                <li>
                  ✓ إمكانية تحديث وتجديد خطتك{" "}
                  {effectiveAiSub?.dailyLimit && effectiveAiSub.dailyLimit > 0
                    ? `(حتى ${effectiveAiSub.dailyLimit} رسائل / محاولات يومياً)`
                    : "في أي وقت طوال مدة الاشتراك"}
                </li>
              </ul>
            </div>
          ) : purpose !== "INSTALLMENT" ? (
            <div className="space-y-3">
              {/* Plan Kind Filter Tabs */}
              <div className="grid grid-cols-4 gap-1 bg-[#F2F4F1] p-1 rounded-xl text-[11px] font-bold">
                {[
                  { id: "ALL" as const, label: "الكل" },
                  { id: "GYM" as const, label: "🏋️ جيم" },
                  { id: "PT" as const, label: "🔥 برايفت" },
                  { id: "CLASS" as const, label: "🎯 كلاسيس" },
                ].map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setKindFilter(tab.id)}
                    className={`py-1.5 rounded-lg transition-all cursor-pointer ${
                      kindFilter === tab.id
                        ? "bg-[#14181F] text-[#C6F24E]"
                        : "text-[#5B6470] hover:text-[#14181F]"
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              {/* Searchable Plan Picker */}
              <div className="space-y-1.5">
                <label className="text-xs font-bold text-[#14181F] block">
                  اختر الباقة المطلوبة:
                </label>
                <SearchableSelect
                  value={selectedPlan?.id || ""}
                  onChange={(e) => setSelectedPlanId(e.target.value)}
                  placeholder="ابحث واختر الباقة..."
                  className="w-full px-3 py-2.5 rounded-xl bg-[#F6F8F5] border border-[#E1E5DF] text-xs font-bold"
                >
                  {(activePlans.length > 0 ? activePlans : plans).map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} — {formatMoney(p.price)} ({p.durationDays} يوم
                      {p.sessions ? ` · ${p.sessions} جلسة` : ""})
                    </option>
                  ))}
                </SearchableSelect>
              </div>

              {/* Optional PT Coach Selector */}
              {selectedPlan?.kind === "PT" && (
                <div className="p-3 rounded-2xl bg-[#F8FAF6] border border-[#E1E5DF] space-y-2">
                  <label className="text-xs font-black text-[#14181F] flex items-center gap-1.5">
                    <UserCheck className="h-3.5 w-3.5 text-emerald-700" />
                    <span>اختيار الكابتن للتدريب الخاص (اختياري):</span>
                  </label>
                  <SearchableSelect
                    value={selectedCoachId}
                    onChange={(e) => setSelectedCoachId(e.target.value)}
                    placeholder="اختر كابتن أو اتركه للتوزيع التلقائي..."
                    className="w-full px-3 py-2 rounded-xl bg-white border border-[#E1E5DF] text-xs font-bold"
                  >
                    <option value="">
                      ⚡ توزيع تلقائي على الكابتن التالي في الدور (الأسرع)
                    </option>
                    {coaches.map((c) => (
                      <option key={c.id} value={c.id}>
                        كابتن {c.name}
                      </option>
                    ))}
                  </SearchableSelect>
                  {selectedPlan.grantsFloorAccess && (
                    <span className="inline-flex items-center gap-1 text-[10px] font-bold text-emerald-800 bg-emerald-50 px-2 py-0.5 rounded-md border border-emerald-200">
                      <Dumbbell className="h-3 w-3" />
                      باقة شاملة (تشمل دخول الصالة GYM + جلسات PT)
                    </span>
                  )}
                </div>
              )}

              {/* Class Schedule Fixed Display or Selector */}
              {selectedPlan?.kind === "CLASS" && (
                <div className="p-3 rounded-2xl bg-[#F8FAF6] border border-[#E1E5DF] space-y-2">
                  <label className="text-xs font-black text-[#14181F] flex items-center gap-1.5">
                    <Calendar className="h-3.5 w-3.5 text-emerald-700" />
                    <span>موعد الكلاس الجماعي:</span>
                  </label>
                  {fixedClassSchedule ? (
                    <div className="p-2.5 rounded-xl bg-white border border-emerald-200 text-xs">
                      <b className="text-[#14181F] block">
                        {fixedClassSchedule.name}
                      </b>
                      <span className="text-[11px] text-[#5B6470]">
                        {DAYS_AR[fixedClassSchedule.dayOfWeek] || "أسبوعياً"} ·{" "}
                        {fixedClassSchedule.startTime} -{" "}
                        {fixedClassSchedule.endTime}
                        {fixedClassSchedule.coach?.name
                          ? ` · كابتن ${fixedClassSchedule.coach.name}`
                          : ""}
                      </span>
                    </div>
                  ) : (
                    <SearchableSelect
                      value={selectedClassSlotId}
                      onChange={(e) => setSelectedClassSlotId(e.target.value)}
                      placeholder="اختر موعد الكلاس..."
                      className="w-full px-3 py-2 rounded-xl bg-white border border-[#E1E5DF] text-xs font-bold"
                    >
                      <option value="">-- اختر الكلاس والموعد --</option>
                      {classSchedules.map((cs) => (
                        <option key={cs.id} value={cs.id}>
                          {cs.name} ({DAYS_AR[cs.dayOfWeek] || ""}{" "}
                          {cs.startTime}-{cs.endTime}
                          {cs.coach?.name ? ` · كابتن ${cs.coach.name}` : ""})
                        </option>
                      ))}
                    </SearchableSelect>
                  )}
                </div>
              )}
            </div>
          ) : (
            <div className="p-3 rounded-2xl bg-[#F8FAF6] border border-[#E1E5DF] text-xs space-y-1">
              <span className="text-[#5B6470] block">الاشتراك:</span>
              <b className="text-sm font-black text-[#14181F]">
                {subscription?.plan?.name}
              </b>
            </div>
          )}

          {/* Smart Price & Chaining / Activation Preview */}
          <div className="p-4 rounded-2xl bg-[#F8FAF6] border border-[#E1E5DF] space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="text-[#5B6470] font-semibold">
                المبلغ المطلوب سداده:
              </span>
              <b className="text-xl font-black font-mono text-[#14181F]">
                {purpose === "AI_PLAN" && loadingAiPrice && payableAmountPiasters <= 0
                  ? "جاري تحميل السعر..."
                  : formatMoney(payableAmountPiasters)}
              </b>
            </div>

            {purpose === "AI_PLAN" ? (
              <p className="text-[11px] text-emerald-900 bg-emerald-50 border border-emerald-200 rounded-xl p-2.5 font-semibold leading-relaxed">
                🤖 <b>تفعيل فوري لخطط الـ AI:</b> فور إتمام الدفع عبر Kashier،
                ستفتح لك استمارة استكمال بياناتك في قسم «برنامجي» لتوليد نظامك
                التدريبي والغذائي تلقائياً!
              </p>
            ) : (
              purpose !== "INSTALLMENT" &&
              (matchingActiveSubInBucket ? (
                <p className="text-[11px] text-indigo-900 bg-indigo-50 border border-indigo-200 rounded-xl p-2.5 font-semibold leading-relaxed">
                  🔄 <b>تجديد مبكر ذكي:</b> لديك اشتراك سارٍ من نفس النوع (
                  {matchingActiveSubInBucket.plan?.name}) ينتهي في{" "}
                  {new Date(
                    matchingActiveSubInBucket.endDate
                  ).toLocaleDateString("ar-EG")}
                  ، فسيبدأ هذا الاشتراك تلقائياً فور انتهائه بدون خسارة يوم
                  واحد!
                </p>
              ) : (
                <p className="text-[11px] text-emerald-900 bg-emerald-50 border border-emerald-200 rounded-xl p-2.5 font-semibold leading-relaxed">
                  ⚡ <b>تفعيل فوري:</b> سيتم تفعيل هذه العضوية الجديدة فوراً
                  (ويمكن جمعها مع اشتراكاتك الحالية الأخرى كـ GYM + PT +
                  Classes).
                </p>
              ))
            )}
          </div>

          {/* Auto-Renew Toggle */}
          {purpose !== "AI_PLAN" && (
            <label className="p-3.5 rounded-2xl border-2 border-[#C6F24E] bg-[#C6F24E]/15 flex items-start gap-3 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={enableAutoRenew}
                onChange={(e) => setEnableAutoRenew(e.target.checked)}
                className="mt-0.5 h-4 w-4 accent-[#14181F] rounded"
              />
              <div className="space-y-0.5">
                <span className="text-xs font-black text-[#14181F] flex items-center gap-1.5">
                  <RefreshCw className="h-3.5 w-3.5 text-emerald-700" />
                  <span>تفعيل التجديد التلقائي (Auto-Renew)</span>
                </span>
                <p className="text-[11px] text-[#5B6470] leading-relaxed">
                  قبل انتهاء هذا الاشتراك بـ 24 ساعة، سيجهز النظام رابط تجديد
                  Kashier فوري ويرسل لك تنبيهاً حتى لا يتوقف اشتراكك.
                </p>
              </div>
            </label>
          )}

          {/* Supported Payment Methods */}
          <div className="flex items-center justify-between text-[10px] text-[#5B6470] bg-[#F2F4F1] px-3 py-2 rounded-xl">
            <span className="flex items-center gap-1 font-bold text-[#14181F]">
              <ShieldCheck className="h-3.5 w-3.5 text-emerald-600" />
              <span>دفع مشفر وآمن 100%</span>
            </span>
            <span>Visa · Mastercard · Meeza · Wallets</span>
          </div>

          {!kashierConfigured && (
            <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-[11px] flex items-start gap-2">
              <Sparkles className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
              <span>
                بوابة Kashier تعمل حالياً بوضع <b>التجربة المحلي (Sandbox)</b> لعدم
                إضافة مفاتيح التاجر بعد — يمكنك اختبار دورة الاشتراك والدفع
                والتفعيل كاملة الآن.
              </span>
            </div>
          )}

          {errorMsg && (
            <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs font-bold flex items-center gap-2">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          <div className="flex items-center gap-2 pt-1">
            <button
              type="button"
              disabled={submitting || payableAmountPiasters <= 0}
              onClick={handleProceed}
              className="flex-1 py-3 px-4 rounded-xl bg-[#14181F] hover:bg-black disabled:opacity-50 text-[#C6F24E] font-black text-xs flex items-center justify-center gap-2 cursor-pointer transition-colors shadow-sm"
            >
              {submitting ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <CheckCircle2 className="h-4 w-4" />
              )}
              <span>
                {submitting
                  ? "جاري التوجيه لبوابة Kashier..."
                  : `الدفع الآن (${formatMoney(payableAmountPiasters)})`}
              </span>
            </button>
            <button
              type="button"
              disabled={submitting}
              onClick={onClose}
              className="px-4 py-3 rounded-xl bg-[#F2F4F1] hover:bg-[#E1E5DF] text-[#14181F] font-bold text-xs cursor-pointer"
            >
              إلغاء
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
