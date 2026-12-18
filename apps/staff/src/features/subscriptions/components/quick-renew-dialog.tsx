"use client";

import { SearchableSelect } from "@gym/ui";
import React, { useState, useEffect, useMemo } from "react";
import {
  RotateCcw,
  AlertCircle,
  CheckCircle2,
  Banknote,
  CreditCard,
  Smartphone,
  Wallet,
  Calendar,
  Sparkles,
  User,
  Clock,
  ArrowRight,
  Layers,
  Dumbbell,
  Users,
  Split,
} from "lucide-react";
import { formatMoney } from "../../../lib/money";
import { useShift } from "../../../lib/shift-context";
import { subscriptionsApi, type SubscriptionItem } from "../api";
import { sellApi } from "../../sell/api";
import type { Staff } from "@gym/contracts";

interface QuickRenewDialogProps {
  subscription: SubscriptionItem | null;
  isOpen: boolean;
  onClose: () => void;
  onSuccess: () => void;
}

export function QuickRenewDialog({
  subscription,
  isOpen,
  onClose,
  onSuccess,
}: QuickRenewDialogProps) {
  const { shift: currentShift, openShiftModal } = useShift();

  const [plans, setPlans] = useState<any[]>([]);
  const [selectedPlanId, setSelectedPlanId] = useState<string>("");
  const [filterByKind, setFilterByKind] = useState<boolean>(true);

  // Single payment mode state
  const [isSplitMode, setIsSplitMode] = useState(false);
  const [paymentMethod, setPaymentMethod] = useState<"CASH" | "CARD" | "INSTAPAY" | "WALLET">("CASH");
  const [amountEgp, setAmountEgp] = useState<string>("");
  const [reference, setReference] = useState("");

  // Split payment mode state
  const [cashSplitEgp, setCashSplitEgp] = useState<string>("");
  const [instapaySplitEgp, setInstapaySplitEgp] = useState<string>("");
  const [instapaySplitRef, setInstapaySplitRef] = useState<string>("");
  const [cardSplitEgp, setCardSplitEgp] = useState<string>("");
  const [walletSplitEgp, setWalletSplitEgp] = useState<string>("");
  const [walletBalancePiasters, setWalletBalancePiasters] = useState<number>(0);

  const [notes, setNotes] = useState("");
  const [coaches, setCoaches] = useState<Staff[]>([]);
  const [selectedCoachId, setSelectedCoachId] = useState<string>("");
  const [isLoadingPlans, setIsLoadingPlans] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Detect current subscription bucket (GYM, PREMIUM, PT, CLASS)
  const isCurrentPremium =
    (subscription?.plan?.kind || (subscription as any)?.kind) === "PT" &&
    Boolean((subscription?.plan as any)?.grantsFloorAccess);
  const currentSubKind: "GYM" | "PREMIUM" | "PT" | "CLASS" = isCurrentPremium
    ? "PREMIUM"
    : subscription?.plan?.kind || (subscription as any)?.kind || "GYM";

  const [serverPreview, setServerPreview] = useState<{
    isEarlyRenewal: boolean;
    effectiveStartDate: string;
    effectiveEndDate: string;
    existingSubscription?: { planName: string; endDate: string; daysLeft: number } | null;
  } | null>(null);

  // Filter plans smartly based on current subscription category (4 buckets: GYM, PREMIUM, PT, CLASS)
  const availablePlans = useMemo(() => {
    if (!plans || plans.length === 0) return [];
    if (!filterByKind) return plans;
    const filtered = plans.filter((p) => {
      if (currentSubKind === "PREMIUM") return p.kind === "PT" && Boolean(p.grantsFloorAccess);
      if (currentSubKind === "PT") return p.kind === "PT" && !p.grantsFloorAccess;
      return p.kind === currentSubKind;
    });
    return filtered.length > 0 ? filtered : plans;
  }, [plans, currentSubKind, filterByKind]);

  // Load available plans, coaches, and member wallet when modal opens
  useEffect(() => {
    if (subscription && isOpen) {
      setIsSplitMode(false);
      setFilterByKind(true);
      setPaymentMethod("CASH");
      setReference("");
      setNotes("");
      setError(null);
      setSelectedCoachId(subscription.currentCoach?.id || subscription.activeCoach?.id || "");

      setIsLoadingPlans(true);
      const memberId = subscription.memberId || subscription.member?.id;

      Promise.all([
        subscriptionsApi.listPlans().catch(() => []),
        subscriptionsApi.listCoaches().catch(() => []),
        memberId ? sellApi.getMemberWallet(memberId).catch(() => null) : Promise.resolve(null),
      ])
        .then(([plansList, coachesList, walletData]) => {
          const activePlans = (plansList || []).filter((p: any) => p.isActive !== false);
          setPlans(activePlans);
          setCoaches(coachesList || []);
          setWalletBalancePiasters(walletData?.balance || 0);

          const subKind = subscription.plan?.kind || "GYM";
          const subIsPremium = subKind === "PT" && Boolean((subscription.plan as any)?.grantsFloorAccess);
          const kindPlans = activePlans.filter((p: any) => {
            if (subIsPremium) return p.kind === "PT" && Boolean(p.grantsFloorAccess);
            if (subKind === "PT") return p.kind === "PT" && !p.grantsFloorAccess;
            return p.kind === subKind;
          });
          const matchingList = kindPlans.length > 0 ? kindPlans : activePlans;

          const targetPlan =
            matchingList.find((p: any) => p.id === subscription.planId) ||
            matchingList[0] ||
            subscription.plan;

          if (targetPlan) {
            setSelectedPlanId(targetPlan.id);
            const egp = ((targetPlan.price ?? subscription.price) / 100).toString();
            setAmountEgp(egp);
            setCashSplitEgp(egp);
            setInstapaySplitEgp("");
            setInstapaySplitRef("");
            setCardSplitEgp("");
            setWalletSplitEgp("");
          }

          if (!selectedCoachId && coachesList?.length > 0 && coachesList[0]) {
            setSelectedCoachId(coachesList[0].id);
          }
        })
        .finally(() => {
          setIsLoadingPlans(false);
        });
    }
  }, [subscription, isOpen]);

  // Selected plan object
  const currentPlan = useMemo(() => {
    if (!subscription) return null;
    return plans.find((p) => p.id === selectedPlanId) || subscription.plan;
  }, [plans, selectedPlanId, subscription]);

  // Price calculations in EGP
  const planPricePiasters = currentPlan?.price || subscription?.price || 0;
  const planPriceEgp = planPricePiasters / 100;

  // Handle plan change by user
  const handlePlanChange = (planId: string) => {
    setSelectedPlanId(planId);
    const chosen = plans.find((p) => p.id === planId);
    if (chosen?.price) {
      const egp = (chosen.price / 100).toString();
      setAmountEgp(egp);
      setCashSplitEgp(egp);
      setInstapaySplitEgp("");
      setCardSplitEgp("");
      setWalletSplitEgp("");
    }
  };

  // Split amounts calculations
  const totalPaidEgp = useMemo(() => {
    if (isSplitMode) {
      const c = parseFloat(cashSplitEgp) || 0;
      const i = parseFloat(instapaySplitEgp) || 0;
      const k = parseFloat(cardSplitEgp) || 0;
      const w = parseFloat(walletSplitEgp) || 0;
      return c + i + k + w;
    }
    return parseFloat(amountEgp) || 0;
  }, [isSplitMode, cashSplitEgp, instapaySplitEgp, cardSplitEgp, walletSplitEgp, amountEgp]);

  const remainingDebtEgp = Math.max(0, planPriceEgp - totalPaidEgp);

  // Fetch accurate server-side early renewal chaining preview (handles already-queued renewals too!)
  useEffect(() => {
    const memberId = subscription?.memberId || subscription?.member?.id;
    if (!isOpen || !memberId || !selectedPlanId) {
      setServerPreview(null);
      return;
    }
    let active = true;
    const classSlotId = subscription?.classSlots?.[0]?.classScheduleId;
    subscriptionsApi
      .previewEarlyRenewal({ memberId, planId: selectedPlanId, classSlotId })
      .then((res) => {
        if (active) setServerPreview(res);
      })
      .catch(() => {
        if (active) setServerPreview(null);
      });
    return () => {
      active = false;
    };
  }, [isOpen, subscription?.id, selectedPlanId]);

  // Chaining dates calculation (prefers authoritative server preview when available)
  const { isFutureChain, chainStartDate, chainStartDateStr, projectedEndDateStr } = useMemo(() => {
    if (!subscription) {
      return {
        isFutureChain: false,
        chainStartDate: new Date(),
        chainStartDateStr: "",
        projectedEndDateStr: "",
      };
    }

    const fmt = (d: Date) =>
      d.toLocaleDateString("ar-EG", {
        year: "numeric",
        month: "short",
        day: "numeric",
      });

    if (serverPreview) {
      const startD = new Date(serverPreview.effectiveStartDate);
      const endD = new Date(serverPreview.effectiveEndDate);
      return {
        isFutureChain: serverPreview.isEarlyRenewal,
        chainStartDate: startD,
        chainStartDateStr: fmt(startD),
        projectedEndDateStr: fmt(endD),
      };
    }

    const end = new Date(subscription.endDate);
    const now = new Date();
    const isFuture = end > now;
    const startDate = isFuture ? end : now;

    const durationDays = currentPlan?.durationDays || subscription.durationDays || 30;
    const projectedEnd = new Date(startDate.getTime() + durationDays * 86400000);

    return {
      isFutureChain: isFuture,
      chainStartDate: startDate,
      chainStartDateStr: fmt(startDate),
      projectedEndDateStr: fmt(projectedEnd),
    };
  }, [subscription, currentPlan, serverPreview]);

  if (!isOpen || !subscription) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!currentShift || currentShift.status !== "OPEN") {
      setError("لا يمكن التجديد: لا توجد وردية مفتوحة حالياً للكاشير. يجب فتح وردية أولاً لتسجيل دفعة التجديد في الدرج والرقابة المالية.");
      return;
    }

    const payments: Array<{
      method: "CASH" | "CARD" | "INSTAPAY" | "WALLET";
      amount: number;
      reference?: string | null;
      isInternalWallet?: boolean;
    }> = [];

    if (isSplitMode) {
      const c = parseFloat(cashSplitEgp) || 0;
      const i = parseFloat(instapaySplitEgp) || 0;
      const k = parseFloat(cardSplitEgp) || 0;
      const w = parseFloat(walletSplitEgp) || 0;

      const totalSplitEgp = c + i + k + w;
      if (totalSplitEgp <= 0) {
        setError("يرجى إدخال مبلغ مدفوع في إحدى طرق الدفع على الأقل");
        return;
      }

      if (totalSplitEgp > planPriceEgp + 0.01) {
        setError(`إجمالي المبالغ المدخلة بالتقسيم (${formatMoney(Math.round(totalSplitEgp * 100))}) يتجاوز سعر الباقة (${formatMoney(planPricePiasters)})`);
        return;
      }

      if (w > 0 && Math.round(w * 100) > walletBalancePiasters) {
        setError(`المبلغ المطلوب سحبه من المحفظة (${formatMoney(Math.round(w * 100))}) يتجاوز الرصيد المتاح (${formatMoney(walletBalancePiasters)})`);
        return;
      }

      if (c > 0) payments.push({ method: "CASH", amount: Math.round(c * 100) });
      if (i > 0) payments.push({ method: "INSTAPAY", amount: Math.round(i * 100), reference: instapaySplitRef.trim() || null });
      if (k > 0) payments.push({ method: "CARD", amount: Math.round(k * 100) });
      if (w > 0) payments.push({ method: "WALLET", amount: Math.round(w * 100), isInternalWallet: true });
    } else {
      const val = parseFloat(amountEgp || "0");
      if (isNaN(val) || val <= 0) {
        setError("المبلغ المدفوع غير صالح");
        return;
      }

      if (val > planPriceEgp + 0.01) {
        setError(`المبلغ المدفوع (${formatMoney(Math.round(val * 100))}) يتجاوز سعر الباقة (${formatMoney(planPricePiasters)})`);
        return;
      }

      const piasters = Math.round(val * 100);
      if (paymentMethod === "WALLET" && piasters > walletBalancePiasters) {
        setError(`المبلغ المطلوب سحبه من المحفظة يتجاوز الرصيد المتاح (${formatMoney(walletBalancePiasters)})`);
        return;
      }

      payments.push({
        method: paymentMethod,
        amount: piasters,
        reference: reference.trim() || null,
        isInternalWallet: paymentMethod === "WALLET",
      });
    }

    setIsSubmitting(true);
    setError(null);

    try {
      await subscriptionsApi.renewSubscription(subscription.id, {
        planId: selectedPlanId || undefined,
        coachId: currentPlan?.kind === "PT" ? selectedCoachId || undefined : undefined,
        payments,
        notes: notes.trim() || undefined,
      });

      onSuccess();
      onClose();
    } catch (err: any) {
      setError(err?.message || "حدث خطأ أثناء تجديد الاشتراك");
    } finally {
      setIsSubmitting(false);
    }
  };

  const kindLabel =
    currentSubKind === "GYM"
      ? "الجيم"
      : currentSubKind === "PREMIUM"
      ? "البريميوم (جيم + PT)"
      : currentSubKind === "PT"
      ? "التدريب الخاص (البرايفت PT)"
      : "الحصص الجماعية";

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/60 backdrop-blur-sm overflow-y-auto animate-in fade-in duration-150">
      <div
        className="relative w-full max-w-lg my-auto max-h-[90vh] bg-white rounded-3xl shadow-2xl border border-[#E1E5DF] overflow-hidden flex flex-col"
        dir="rtl"
      >
        {/* Header */}
        <div className="p-4 sm:p-5 border-b border-[#E1E5DF] bg-[#F2F4F1] flex items-center justify-between shrink-0">
          <div className="flex items-center gap-3">
            <div className="h-10 w-10 rounded-xl bg-[#14181F] text-[#C6F24E] flex items-center justify-center font-bold">
              <RotateCcw className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base sm:text-lg font-black text-[#14181F]">
                {isFutureChain ? "التجديد المبكر للاشتراك" : "تجديد الاشتراك"}
              </h2>
              <p className="text-xs text-[#5B6470]">
                المشترك: {subscription.member.name} (#{subscription.member.code})
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="text-gray-400 hover:text-gray-700 text-lg font-bold p-1 rounded-lg transition-colors cursor-pointer"
          >
            ✕
          </button>
        </div>

        {/* Form Container */}
        <form onSubmit={handleSubmit} className="flex flex-col flex-1 min-h-0 overflow-hidden">
          <div className="p-5 sm:p-6 space-y-4 overflow-y-auto flex-1 min-h-0">
            {/* Shift Guard Warning */}
            {(!currentShift || currentShift.status !== "OPEN") && (
              <div className="p-3 bg-amber-50 border border-amber-200 rounded-xl text-amber-900 text-xs flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <AlertCircle className="h-4 w-4 shrink-0 text-amber-600" />
                  <span>تنبيه: لا توجد وردية مفتوحة حالياً للكاشير.</span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    openShiftModal();
                  }}
                  className="px-2.5 py-1 bg-amber-600 hover:bg-amber-700 text-white rounded-lg text-xs font-bold transition-colors cursor-pointer"
                >
                  فتح وردية الآن
                </button>
              </div>
            )}

            {/* Error Banner */}
            {error && (
              <div className="p-3 bg-red-50 border border-red-200 rounded-xl text-red-700 text-xs flex items-center gap-2 animate-in fade-in">
                <AlertCircle className="h-4 w-4 shrink-0 text-red-600" />
                <span>{error}</span>
              </div>
            )}

            {/* Chaining Timeline Banner */}
            <div className="p-4 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-950 text-xs space-y-2">
              <div className="flex items-center gap-2 font-black text-emerald-900 text-sm">
                <Sparkles className="h-4 w-4 text-emerald-600 shrink-0" />
                <span>
                  {isFutureChain
                    ? "تسلسل التجديد المبكر الذكي (يبدأ فور انتهاء الحالي)"
                    : "تجديد فوري للاشتراك يبدأ من اليوم"}
                </span>
              </div>

              <div className="grid grid-cols-2 gap-2 pt-1 border-t border-emerald-200/60 text-[11px]">
                <div>
                  <span className="text-[#5B6470] block">تاريخ بدء الاشتراك الجديد:</span>
                  <span className="font-bold text-[#14181F] block mt-0.5">
                    {chainStartDateStr}
                  </span>
                </div>
                <div>
                  <span className="text-[#5B6470] block">تاريخ الانتهاء الجديد المتوقع:</span>
                  <span className="font-bold text-[#14181F] block mt-0.5">
                    {projectedEndDateStr}
                  </span>
                </div>
              </div>

              <p className="text-[11px] text-emerald-800 leading-relaxed">
                {isFutureChain
                  ? "سيبدأ هذا الاشتراك الجديد تلقائياً في لحظة انتهاء الاشتراك الحالي، مما يحافظ على أيام وجلسات العضو المتبقية كاملة دون أي تداخل أو إهدار."
                  : "سيبدأ الاشتراك الجديد فوراً اليوم ويتم تفعيل صلاحية الدخول."}
              </p>
            </div>

            {/* Smart Plan Selector: Filtered by subscription category */}
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label className="block text-xs font-bold text-[#14181F]">
                  اختر باقة التجديد ({filterByKind ? `باقات ${kindLabel} المتاحة` : "جميع باقات النادي"}): <span className="text-red-500">*</span>
                </label>
                <button
                  type="button"
                  onClick={() => setFilterByKind(!filterByKind)}
                  className="text-[11px] text-emerald-800 hover:text-emerald-950 font-bold underline cursor-pointer"
                >
                  {filterByKind ? "عرض كل الباقات الأخرى" : `حصر باقات ${kindLabel} فقط`}
                </button>
              </div>

              <SearchableSelect
                value={selectedPlanId}
                onChange={(e) => handlePlanChange(e.target.value)}
                className="w-full text-xs font-bold p-3 border border-[#14181F] rounded-xl bg-white focus:outline-none focus:ring-2 focus:ring-[#C6F24E] shadow-xs cursor-pointer"
                required
              >
                {availablePlans.length > 0 ? (
                  availablePlans.map((p) => {
                    const isSamePlan = p.id === (subscription.planId || subscription.plan?.id);
                    const kindBadge =
                      p.kind === "PT"
                        ? "تدريب خاص"
                        : p.kind === "CLASS"
                        ? "حصة"
                        : "جيم";
                    return (
                      <option key={p.id} value={p.id}>
                        {p.name} [{kindBadge}] - {formatMoney(p.price)} ({p.durationDays || 30} يوم)
                        {isSamePlan ? " ★ (نفس الباقة الحالية)" : ""}
                      </option>
                    );
                  })
                ) : (
                  <option value={subscription.planId || subscription.plan?.id}>
                    {subscription.plan?.name || "الباقة الحالية"} - {formatMoney(subscription.price)}
                  </option>
                )}
              </SearchableSelect>
            </div>

            {/* Coach selection for PT subscriptions */}
            {currentPlan?.kind === "PT" && coaches.length > 0 && (
              <div>
                <label className="block text-xs font-bold text-[#14181F] mb-1.5">
                  المدرب المعين للتدريب الخاص:
                </label>
                <SearchableSelect
                  value={selectedCoachId}
                  onChange={(e) => setSelectedCoachId(e.target.value)}
                  className="w-full text-xs font-bold p-2.5 border border-[#14181F] rounded-xl bg-white focus:outline-none focus:ring-2 focus:ring-[#C6F24E]"
                >
                  <option value="">-- احتفظ بنفس المدرب أو اختر مدرباً --</option>
                  {coaches.map((c) => (
                    <option key={c.id} value={c.id}>
                      كابتن {c.name}
                    </option>
                  ))}
                </SearchableSelect>
              </div>
            )}

            {/* Payment Section: Single Payment vs Payment Split */}
            <div className="space-y-2">
              <div className="flex items-center justify-between pb-1 border-b border-[#E1E5DF]">
                <label className="text-xs font-bold text-[#14181F]">
                  طريقة السداد والتحصيل:
                </label>
                <div className="flex items-center p-0.5 bg-[#F2F4F1] border border-[#E1E5DF] rounded-xl text-xs font-bold">
                  <button
                    type="button"
                    onClick={() => setIsSplitMode(false)}
                    className={`px-3 py-1 rounded-lg transition-all cursor-pointer ${
                      !isSplitMode
                        ? "bg-white text-[#14181F] shadow-xs"
                        : "text-[#5B6470] hover:text-[#14181F]"
                    }`}
                  >
                    دفع بطريقة واحدة
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setIsSplitMode(true);
                      if (!cashSplitEgp && !instapaySplitEgp && !cardSplitEgp && !walletSplitEgp) {
                        setCashSplitEgp(amountEgp || planPriceEgp.toString());
                      }
                    }}
                    className={`px-3 py-1 rounded-lg transition-all flex items-center gap-1 cursor-pointer ${
                      isSplitMode
                        ? "bg-[#14181F] text-[#C6F24E] shadow-xs"
                        : "text-[#5B6470] hover:text-[#14181F]"
                    }`}
                  >
                    <Split className="h-3 w-3" />
                    <span>تقسيم الدفع (Split)</span>
                  </button>
                </div>
              </div>

              {!isSplitMode ? (
                /* SINGLE PAYMENT METHOD */
                <div className="space-y-3 pt-1 animate-in fade-in">
                  <div className="grid grid-cols-4 gap-2">
                    {[
                      { id: "CASH", label: "نقداً", icon: Banknote },
                      { id: "CARD", label: "فيزا/كارت", icon: CreditCard },
                      { id: "INSTAPAY", label: "إنستاباي", icon: Smartphone },
                      { id: "WALLET", label: "محفظة", icon: Wallet },
                    ].map((item) => {
                      const Icon = item.icon;
                      const isSelected = paymentMethod === item.id;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => setPaymentMethod(item.id as any)}
                          className={`py-2 px-2 rounded-xl border text-xs font-bold transition-all flex flex-col items-center gap-1 cursor-pointer ${
                            isSelected
                              ? "border-[#14181F] bg-[#14181F] text-[#C6F24E] shadow-sm"
                              : "border-[#E1E5DF] text-[#5B6470] bg-white hover:bg-gray-50"
                          }`}
                        >
                          <Icon className="h-4 w-4" />
                          <span className="text-[11px]">{item.label}</span>
                        </button>
                      );
                    })}
                  </div>

                  {paymentMethod === "WALLET" && (
                    <div className="p-2.5 bg-blue-50 border border-blue-200 rounded-xl text-blue-900 text-xs flex items-center justify-between">
                      <span>رصيد محفظة العضو المتاح حالياً:</span>
                      <b className="font-mono text-sm">{formatMoney(walletBalancePiasters)}</b>
                    </div>
                  )}

                  {/* Paid Amount */}
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="block text-xs font-bold text-[#14181F]">
                        المبلغ المحصل الآن (ج.م) <span className="text-red-500">*</span>
                      </label>
                      {currentPlan?.price && (
                        <span className="text-[11px] text-[#5B6470]">
                          سعر الباقة الإجمالي: <b>{formatMoney(currentPlan.price)}</b>
                        </span>
                      )}
                    </div>
                    <input
                      type="number"
                      step="0.5"
                      min="1"
                      value={amountEgp}
                      onChange={(e) => setAmountEgp(e.target.value)}
                      className="w-full px-3.5 py-2.5 rounded-xl border border-[#14181F] text-sm font-black focus:outline-none focus:ring-2 focus:ring-[#C6F24E] bg-white font-mono"
                      required
                    />
                    <p className="text-[11px] text-[#5B6470] mt-1">
                      يمكن تحصيل المبلغ بالكامل أو تسجيل دفعة جزئية (وترحيل المتبقي كمديونية تلقائية على الفاتورة).
                    </p>
                  </div>

                  {/* Reference if non-cash */}
                  {paymentMethod === "INSTAPAY" && (
                    <div>
                      <label className="block text-xs font-bold text-[#14181F] mb-1">
                        رقم مرجع تحويل إنستاباي (اختياري)
                      </label>
                      <input
                        type="text"
                        value={reference}
                        onChange={(e) => setReference(e.target.value)}
                        placeholder="مثال: رقم العملية أو اسم صاحب الحساب المحول منه..."
                        className="w-full px-3.5 py-2 rounded-xl border border-[#E1E5DF] text-xs focus:outline-none focus:ring-2 focus:ring-[#C6F24E] bg-white"
                      />
                    </div>
                  )}
                  {paymentMethod === "CARD" && (
                    <div>
                      <label className="block text-xs font-bold text-[#14181F] mb-1">
                        رقم إيصال الفيزا / POS (اختياري)
                      </label>
                      <input
                        type="text"
                        value={reference}
                        onChange={(e) => setReference(e.target.value)}
                        placeholder="رقم الإيصال أو مرجع جهاز الدفع..."
                        className="w-full px-3.5 py-2 rounded-xl border border-[#E1E5DF] text-xs focus:outline-none focus:ring-2 focus:ring-[#C6F24E] bg-white"
                      />
                    </div>
                  )}
                </div>
              ) : (
                /* SPLIT PAYMENT MODE */
                <div className="space-y-3 pt-1 animate-in fade-in bg-[#F8FAF6] p-3.5 rounded-2xl border border-[#E1E5DF]">
                  {/* Quick Presets */}
                  <div className="flex items-center justify-between pb-2 border-b border-[#E1E5DF] flex-wrap gap-2">
                    <span className="text-[11px] font-bold text-[#5B6470]">توزيع سريع:</span>
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <button
                        type="button"
                        onClick={() => {
                          const half = (planPriceEgp / 2).toString();
                          setCashSplitEgp(half);
                          setInstapaySplitEgp(half);
                          setCardSplitEgp("");
                          setWalletSplitEgp("");
                        }}
                        className="px-2 py-1 bg-white border border-[#E1E5DF] hover:border-black rounded-lg text-[10px] font-bold text-[#14181F] transition-all cursor-pointer"
                      >
                        نصف كاش + نصف إنستا
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setCashSplitEgp(planPriceEgp.toString());
                          setInstapaySplitEgp("");
                          setCardSplitEgp("");
                          setWalletSplitEgp("");
                        }}
                        className="px-2 py-1 bg-white border border-[#E1E5DF] hover:border-black rounded-lg text-[10px] font-bold text-[#14181F] transition-all cursor-pointer"
                      >
                        كل المبلغ كاش
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setInstapaySplitEgp(planPriceEgp.toString());
                          setCashSplitEgp("");
                          setCardSplitEgp("");
                          setWalletSplitEgp("");
                        }}
                        className="px-2 py-1 bg-white border border-[#E1E5DF] hover:border-black rounded-lg text-[10px] font-bold text-[#14181F] transition-all cursor-pointer"
                      >
                        كل المبلغ إنستا
                      </button>
                    </div>
                  </div>

                  {/* Split Inputs Grid */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                    {/* Cash Input */}
                    <div>
                      <label className="text-xs font-bold text-[#14181F] block mb-1 flex items-center gap-1.5">
                        <Banknote className="h-4 w-4 text-emerald-600" />
                        <span>نقدًا (كاش الدرج)</span>
                      </label>
                      <input
                        type="number"
                        step="0.5"
                        min="0"
                        value={cashSplitEgp}
                        onChange={(e) => setCashSplitEgp(e.target.value)}
                        placeholder="0"
                        className="w-full px-3 py-2 bg-white border border-[#14181F] rounded-xl text-sm font-black font-mono focus:outline-none focus:ring-2 focus:ring-[#C6F24E]"
                      />
                    </div>

                    {/* InstaPay Input */}
                    <div>
                      <label className="text-xs font-bold text-[#14181F] block mb-1 flex items-center gap-1.5">
                        <Smartphone className="h-4 w-4 text-purple-600" />
                        <span>إنستاباي (InstaPay)</span>
                      </label>
                      <input
                        type="number"
                        step="0.5"
                        min="0"
                        value={instapaySplitEgp}
                        onChange={(e) => setInstapaySplitEgp(e.target.value)}
                        placeholder="0"
                        className="w-full px-3 py-2 bg-white border border-[#14181F] rounded-xl text-sm font-black font-mono focus:outline-none focus:ring-2 focus:ring-[#C6F24E]"
                      />
                      {(parseFloat(instapaySplitEgp) || 0) > 0 && (
                        <input
                          type="text"
                          value={instapaySplitRef}
                          onChange={(e) => setInstapaySplitRef(e.target.value)}
                          placeholder="مرجع / رقم عملية إنستاباي..."
                          className="w-full px-2.5 py-1.5 mt-1.5 bg-white border border-[#E1E5DF] rounded-lg text-[11px] focus:outline-none focus:ring-1 focus:ring-[#C6F24E]"
                        />
                      )}
                    </div>

                    {/* Card Input */}
                    <div>
                      <label className="text-xs font-bold text-[#14181F] block mb-1 flex items-center gap-1.5">
                        <CreditCard className="h-4 w-4 text-blue-600" />
                        <span>فيزا / كارت (POS)</span>
                      </label>
                      <input
                        type="number"
                        step="0.5"
                        min="0"
                        value={cardSplitEgp}
                        onChange={(e) => setCardSplitEgp(e.target.value)}
                        placeholder="0"
                        className="w-full px-3 py-2 bg-white border border-[#14181F] rounded-xl text-sm font-black font-mono focus:outline-none focus:ring-2 focus:ring-[#C6F24E]"
                      />
                    </div>

                    {/* Member Wallet Input */}
                    <div>
                      <div className="flex items-center justify-between mb-1">
                        <label className="text-xs font-bold text-[#14181F] flex items-center gap-1.5">
                          <Wallet className="h-4 w-4 text-amber-600" />
                          <span>محفظة العضو</span>
                        </label>
                        <span className="text-[10px] text-[#5B6470] font-mono">
                          متاح: {formatMoney(walletBalancePiasters)}
                        </span>
                      </div>
                      <input
                        type="number"
                        step="0.5"
                        min="0"
                        max={walletBalancePiasters / 100}
                        value={walletSplitEgp}
                        onChange={(e) => setWalletSplitEgp(e.target.value)}
                        placeholder="0"
                        className="w-full px-3 py-2 bg-white border border-[#14181F] rounded-xl text-sm font-black font-mono focus:outline-none focus:ring-2 focus:ring-[#C6F24E]"
                      />
                    </div>
                  </div>

                  {/* Split Summary Box */}
                  <div className="mt-3 p-3 bg-white rounded-xl border border-[#E1E5DF] text-xs space-y-1.5">
                    <div className="flex items-center justify-between text-[#5B6470]">
                      <span>سعر الباقة الإجمالي:</span>
                      <b className="font-mono text-[#14181F]">{formatMoney(planPricePiasters)}</b>
                    </div>
                    <div className="flex items-center justify-between font-bold text-[#14181F]">
                      <span>إجمالي المبلغ المحصل بالتقسيم:</span>
                      <b className="font-mono text-emerald-700 text-sm">
                        {formatMoney(Math.round(totalPaidEgp * 100))}
                      </b>
                    </div>

                    {remainingDebtEgp > 0 && (
                      <div className="flex items-center justify-between text-amber-900 bg-amber-50 px-2.5 py-1.5 rounded-lg border border-amber-200 mt-1">
                        <span>المتبقي (مديونية مرحلة على الفاتورة):</span>
                        <b className="font-mono text-red-600 font-bold">{formatMoney(Math.round(remainingDebtEgp * 100))}</b>
                      </div>
                    )}

                    {totalPaidEgp > planPriceEgp + 0.01 && (
                      <div className="text-red-600 text-[11px] font-bold pt-1">
                        ⚠️ تنبيه: إجمالي المبالغ المدخلة يتجاوز سعر الباقة بمقدار {formatMoney(Math.round((totalPaidEgp - planPriceEgp) * 100))}.
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* Notes */}
            <div>
              <label className="block text-xs font-bold text-[#14181F] mb-1">
                ملاحظات التجديد (اختياري)
              </label>
              <input
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="أي ملاحظات خاصة بالتجديد المبكر أو تفاصيل الدفع..."
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#E1E5DF] text-xs focus:outline-none focus:ring-2 focus:ring-[#C6F24E] bg-white"
              />
            </div>
          </div>

          {/* Footer Actions */}
          <div className="p-4 sm:p-5 border-t border-[#E1E5DF] flex items-center justify-end gap-3 bg-white shrink-0">
            <button
              type="button"
              onClick={onClose}
              disabled={isSubmitting}
              className="px-4 py-2.5 rounded-xl border border-[#E1E5DF] text-xs font-bold text-[#5B6470] hover:bg-gray-50 transition-colors cursor-pointer"
            >
              إلغاء
            </button>
            <button
              type="submit"
              disabled={isSubmitting || !currentShift || currentShift.status !== "OPEN"}
              className="px-6 py-2.5 rounded-xl bg-[#C6F24E] hover:bg-[#b5e03f] disabled:opacity-50 disabled:cursor-not-allowed text-[#14181F] text-xs font-black shadow-sm transition-all flex items-center gap-2 cursor-pointer"
            >
              {isSubmitting ? (
                <span>جاري حفظ التجديد...</span>
              ) : (
                <>
                  <CheckCircle2 className="h-4 w-4 stroke-[2.5]" />
                  <span>تأكيد التجديد وإصدار الفاتورة</span>
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
