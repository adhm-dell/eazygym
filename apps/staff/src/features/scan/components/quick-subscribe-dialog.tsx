"use client";

import React, { useState, useEffect } from "react";
import {
  Dialog,
  Button,
  Badge,
  Input,
  useToast,
  SearchableSelect,
} from "@gym/ui";
import {
  Layers,
  CreditCard,
  Banknote,
  Smartphone,
  Wallet as WalletIcon,
  Check,
  Calendar,
  User,
  ExternalLink,
  Sparkles,
  Search,
  X,
  Split,
  CheckCircle2,
  Loader2,
  Lock,
  AlertTriangle,
} from "lucide-react";
import { sellApi } from "../../sell/api";
import { membersApi } from "../../members/api";
import { coachOpsApi } from "../../coach-ops/api";
import {
  FitnessProfileIntakeDialog,
  type IntakeData,
} from "../../coach-ops/components/fitness-profile-intake-dialog";
import { formatMoney } from "../../../lib/money";
import { toMinor } from "@gym/domain";
import { useShift } from "../../../lib/shift-context";
import type { Plan, Staff, ClassScheduleWithDetails } from "@gym/contracts";

interface QuickSubscribeDialogProps {
  isOpen: boolean;
  onClose: () => void;
  member: {
    id: string;
    name: string;
    code: string;
    phone?: string;
  } | null;
  onSuccess: (invoice: any) => void;
  onOpenPos?: (memberId: string) => void;
}

export function QuickSubscribeDialog({
  isOpen,
  onClose,
  member,
  onSuccess,
  onOpenPos,
}: QuickSubscribeDialogProps) {
  const { toast } = useToast();
  const { shift: currentShift, openShiftModal } = useShift();

  const [plans, setPlans] = useState<Plan[]>([]);
  const [coaches, setCoaches] = useState<Staff[]>([]);
  const [classSchedules, setClassSchedules] = useState<ClassScheduleWithDetails[]>([]);
  const [walletBalance, setWalletBalance] = useState<number>(0);
  const [isLoadingData, setIsLoadingData] = useState<boolean>(true);

  // Form State
  const [localMember, setLocalMember] = useState<{
    id: string;
    name: string;
    code: string;
    phone?: string;
  } | null>(member);

  useEffect(() => {
    setLocalMember(member);
  }, [member, isOpen]);

  const activeMember = member || localMember;

  // Search state when no member is pre-selected
  const [memberSearchQuery, setMemberSearchQuery] = useState("");
  const [memberSearchResults, setMemberSearchResults] = useState<any[]>([]);
  const [isSearchingMember, setIsSearchingMember] = useState(false);

  useEffect(() => {
    const q = memberSearchQuery.trim();
    if (q.length < 2) {
      setMemberSearchResults([]);
      setIsSearchingMember(false);
      return;
    }
    const timer = setTimeout(async () => {
      setIsSearchingMember(true);
      try {
        const res = await sellApi.searchMembers(q);
        setMemberSearchResults(res);
      } catch {
        // ignore
      } finally {
        setIsSearchingMember(false);
      }
    }, 250);
    return () => clearTimeout(timer);
  }, [memberSearchQuery]);

  const [activeCategory, setActiveCategory] = useState<"ALL" | "GYM" | "PREMIUM" | "PT" | "CLASS">("ALL");
  const [selectedPlanId, setSelectedPlanId] = useState<string>("");
  const [startDate, setStartDate] = useState<string>(new Date().toISOString().slice(0, 10));
  const [selectedCoachId, setSelectedCoachId] = useState<string>("");
  const [ptRotationGroup, setPtRotationGroup] = useState<"ROTATION" | "NO_ROTATION">("ROTATION");
  const [ptRotationSubMode, setPtRotationSubMode] = useState<"AUTO" | "OVERRIDE">("AUTO");
  const [ptOverrideReason, setPtOverrideReason] = useState<string>("");
  const [selectedClassSlotId, setSelectedClassSlotId] = useState<string>("");

  // PT Rotation State
  const [suggestedPtCoach, setSuggestedPtCoach] = useState<any | null>(null);
  const [isLoadingPtSuggestion, setIsLoadingPtSuggestion] = useState<boolean>(false);

  // Automatic Early Renewal Preview State
  const [earlyRenewalPreview, setEarlyRenewalPreview] = useState<{
    isEarlyRenewal: boolean;
    bucket: "GYM" | "PREMIUM" | "PT" | "CLASS";
    durationDays: number;
    effectiveStartDate: string;
    effectiveEndDate: string;
    existingSubscription: {
      id: string;
      planName: string;
      status: string;
      startDate: string;
      endDate: string;
      daysLeft: number;
      sessionsLeft: number | null;
    } | null;
  } | null>(null);

  // Payment State
  const [paymentMethod, setPaymentMethod] = useState<"CASH" | "INSTAPAY" | "VODAFONE" | "CARD" | "WALLET">("CASH");
  const [paymentRef, setPaymentRef] = useState<string>("");
  const [payFull, setPayFull] = useState<boolean>(true);
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [isIntakeModalOpen, setIsIntakeModalOpen] = useState<boolean>(false);

  // Split Payment States
  const [isSplitPayment, setIsSplitPayment] = useState<boolean>(false);
  const [splitCashStr, setSplitCashStr] = useState<string>("");
  const [splitInstapayStr, setSplitInstapayStr] = useState<string>("");
  const [splitInstapayRef, setSplitInstapayRef] = useState<string>("");
  const [splitVodafoneStr, setSplitVodafoneStr] = useState<string>("");
  const [splitVodafoneRef, setSplitVodafoneRef] = useState<string>("");
  const [splitCardStr, setSplitCardStr] = useState<string>("");
  const [splitWalletStr, setSplitWalletStr] = useState<string>("");

  useEffect(() => {
    if (isOpen) {
      setIsSplitPayment(false);
      setSplitCashStr("");
      setSplitInstapayStr("");
      setSplitInstapayRef("");
      setSplitVodafoneStr("");
      setSplitVodafoneRef("");
      setSplitCardStr("");
      setSplitWalletStr("");
      setPaymentRef("");
    }
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;

    let mounted = true;
    setIsLoadingData(true);
    setError(null);

    const promises: Promise<any>[] = [
      sellApi.listPlans(),
      sellApi.listCoaches(),
      sellApi.listClassSchedules(),
    ];
    if (activeMember?.id) {
      promises.push(sellApi.getMemberWallet(activeMember.id));
    }

    Promise.all(promises)
      .then(([p, c, cs, w]) => {
        if (!mounted) return;
        const activePlans = (p as any[]).filter((item: any) => item.isActive);
        setPlans(activePlans);
        setCoaches(c);
        setClassSchedules(cs);
        if (w) setWalletBalance(w?.balance || 0);
        if (activePlans.length > 0 && !selectedPlanId && activePlans[0]) {
          setSelectedPlanId(activePlans[0].id);
        }
      })
      .catch((err) => {
        if (!mounted) return;
        setError("تعذر تحميل باقات الاشتراك: " + (err?.message || String(err)));
      })
      .finally(() => {
        if (mounted) setIsLoadingData(false);
      });

    return () => {
      mounted = false;
    };
  }, [isOpen, activeMember?.id]);

  const selectedPlan = plans.find((p) => p.id === selectedPlanId);

  // PT Rotation Suggestion
  useEffect(() => {
    if (isOpen && selectedPlan?.kind === "PT") {
      setIsLoadingPtSuggestion(true);
      coachOpsApi
        .suggestPtCoach(activeMember?.id)
        .then((res) => {
          if (res?.recommendedCoach) {
            setSuggestedPtCoach(res.recommendedCoach);
            if (!res.recommendedCoach.isOnShift) {
              setPtRotationSubMode("OVERRIDE");
            }
          } else {
            setSuggestedPtCoach(null);
            setPtRotationSubMode("OVERRIDE");
          }
        })
        .catch(() => {
          setSuggestedPtCoach(null);
          setPtRotationSubMode("OVERRIDE");
        })
        .finally(() => setIsLoadingPtSuggestion(false));
    }
  }, [isOpen, selectedPlan?.kind, activeMember?.id]);

  // Pre-select linked class slot if plan has one (or first available schedule)
  useEffect(() => {
    if (selectedPlan && selectedPlan.kind === "CLASS") {
      if (selectedPlan.classScheduleId && classSchedules.some((cs) => cs.id === selectedPlan.classScheduleId)) {
        setSelectedClassSlotId(selectedPlan.classScheduleId);
      } else if (!selectedClassSlotId && classSchedules[0]?.id) {
        setSelectedClassSlotId(classSchedules[0].id);
      }
    }
  }, [selectedPlanId, plans, classSchedules]);

  // Automatic Early Renewal Preview whenever member + plan + class slot changes
  useEffect(() => {
    if (!isOpen || !activeMember?.id || !selectedPlan?.id) {
      setEarlyRenewalPreview(null);
      return;
    }
    let active = true;
    sellApi
      .previewEarlyRenewal({
        memberId: activeMember.id,
        planId: selectedPlan.id,
        classSlotId:
          selectedPlan.kind === "CLASS"
            ? selectedPlan.classScheduleId || selectedClassSlotId || undefined
            : undefined,
      })
      .then((res) => {
        if (!active) return;
        setEarlyRenewalPreview(res);
        if (res?.isEarlyRenewal && res.effectiveStartDate) {
          setStartDate(res.effectiveStartDate.slice(0, 10));
        } else {
          setStartDate(new Date().toISOString().slice(0, 10));
        }
      })
      .catch(() => {
        if (active) setEarlyRenewalPreview(null);
      });
    return () => {
      active = false;
    };
  }, [isOpen, activeMember?.id, selectedPlan?.id, selectedClassSlotId]);

  if (!isOpen) return null;

  const isPremiumPlan = (p: Plan) => p.kind === "PT" && Boolean(p.grantsFloorAccess);

  const filteredPlans = plans.filter((p) => {
    if (activeCategory === "ALL") return true;
    if (activeCategory === "PREMIUM") return isPremiumPlan(p);
    if (activeCategory === "PT") return p.kind === "PT" && !p.grantsFloorAccess;
    return p.kind === activeCategory;
  });

  const planPrice = selectedPlan?.price || 0;
  const minUpfrontPercent = selectedPlan?.minUpfrontPercent ?? 30;
  const minUpfrontPiasters = Math.round((planPrice * minUpfrontPercent) / 100);
  const amountToPayPiasters = payFull ? planPrice : minUpfrontPiasters;

  const splitCashPiasters = toMinor(parseFloat(splitCashStr) || 0);
  const splitInstapayPiasters = toMinor(parseFloat(splitInstapayStr) || 0);
  const splitVodafonePiasters = toMinor(parseFloat(splitVodafoneStr) || 0);
  const splitCardPiasters = toMinor(parseFloat(splitCardStr) || 0);
  const splitWalletPiasters = toMinor(parseFloat(splitWalletStr) || 0);

  const totalSplitPiasters =
    splitCashPiasters +
    splitInstapayPiasters +
    splitVodafonePiasters +
    splitCardPiasters +
    splitWalletPiasters;

  const splitRemainingPiasters = amountToPayPiasters - totalSplitPiasters;

  const fillRemaining = (setter: (val: string) => void, currentValStr: string) => {
    const currentPiasters = toMinor(parseFloat(currentValStr) || 0);
    const availableToAddPiasters = Math.max(0, splitRemainingPiasters + currentPiasters);
    const egp = (availableToAddPiasters / 100).toFixed(2).replace(/\.00$/, "");
    setter(egp);
  };

  const executeSubscriptionCheckout = async (opts?: { skipFitnessRotation?: boolean }) => {
    if (!activeMember) throw new Error("يرجى اختيار العضو أولاً");
    if (!selectedPlan) throw new Error("يرجى اختيار باقة اشتراك");

    const paymentRows: {
      method: "CASH" | "INSTAPAY" | "CARD" | "WALLET";
      amount: number;
      reference?: string | null;
      isInternalWallet?: boolean;
    }[] = [];

    if (isSplitPayment) {
      if (splitCashPiasters > 0) {
        paymentRows.push({ method: "CASH", amount: splitCashPiasters });
      }
      if (splitInstapayPiasters > 0) {
        paymentRows.push({
          method: "INSTAPAY",
          amount: splitInstapayPiasters,
          reference: splitInstapayRef.trim() || null,
        });
      }
      if (splitVodafonePiasters > 0) {
        paymentRows.push({
          method: "WALLET",
          amount: splitVodafonePiasters,
          reference: splitVodafoneRef.trim() ? `فودافون كاش: ${splitVodafoneRef.trim()}` : "فودافون كاش",
          isInternalWallet: false,
        });
      }
      if (splitCardPiasters > 0) {
        paymentRows.push({ method: "CARD", amount: splitCardPiasters });
      }
      if (splitWalletPiasters > 0) {
        paymentRows.push({
          method: "WALLET",
          amount: splitWalletPiasters,
          reference: "خصم من رصيد المحفظة الداخلية",
          isInternalWallet: true,
        });
      }
    } else {
      if (amountToPayPiasters > 0) {
        if (paymentMethod === "VODAFONE") {
          paymentRows.push({
            method: "WALLET",
            amount: amountToPayPiasters,
            reference: paymentRef.trim() ? `فودافون كاش: ${paymentRef.trim()}` : "فودافون كاش",
            isInternalWallet: false,
          });
        } else if (paymentMethod === "WALLET") {
          paymentRows.push({
            method: "WALLET",
            amount: amountToPayPiasters,
            reference: "خصم من رصيد المحفظة الداخلية",
            isInternalWallet: true,
          });
        } else {
          paymentRows.push({
            method: paymentMethod as "CASH" | "INSTAPAY" | "CARD",
            amount: amountToPayPiasters,
            reference: paymentRef.trim() || null,
          });
        }
      }
    }

    const invoice = await sellApi.createInvoice({
      memberId: activeMember.id,
      items: [
        {
          kind: "SUBSCRIPTION",
          planId: selectedPlan.id,
          quantity: 1,
          unitPrice: selectedPlan.price,
          subscription: {
            startDate: startDate ? new Date(startDate).toISOString() : new Date().toISOString(),
            coachId:
              selectedPlan.kind === "PT"
                ? ptRotationGroup === "ROTATION" && ptRotationSubMode === "AUTO"
                  ? "AUTO"
                  : selectedCoachId
                : undefined,
            countInRotation:
              selectedPlan.kind === "PT"
                ? ptRotationGroup === "ROTATION"
                : undefined,
            overrideReason:
              selectedPlan.kind === "PT" &&
              ptRotationGroup === "ROTATION" &&
              ptRotationSubMode === "OVERRIDE" &&
              ptOverrideReason.trim()
                ? ptOverrideReason.trim()
                : undefined,
            classSlotIds:
              selectedPlan.kind === "CLASS"
                ? selectedPlan.classScheduleId
                  ? [selectedPlan.classScheduleId]
                  : selectedClassSlotId
                  ? [selectedClassSlotId]
                  : undefined
                : undefined,
            skipFitnessRotation: opts?.skipFitnessRotation,
          },
        },
      ],
      payments: paymentRows,
      useWallet: false,
    });

    toast({
      title: "تم إصدار الاشتراك بنجاح",
      description: `تم تفعيل باقة "${selectedPlan.name}" للعضو ${activeMember.name}`,
      variant: "success",
    });

    onSuccess(invoice);
    onClose();
    return invoice;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentShift || currentShift.status !== "OPEN") {
      toast({
        title: "الوردية مغلقة",
        description: "يجب فتح وردية الكاشير أولاً لتفعيل وتجديد الاشتراكات",
        variant: "warning",
      });
      openShiftModal();
      return;
    }

    if (!activeMember) {
      setError("يرجى اختيار العضو أولاً");
      return;
    }
    if (!selectedPlan) {
      setError("يرجى اختيار باقة اشتراك");
      return;
    }

    if (selectedPlan.kind === "CLASS" && !selectedPlan.classScheduleId && !selectedClassSlotId && classSchedules.length > 0) {
      setError("يرجى اختيار جدول الحصة");
      return;
    }

    if (selectedPlan.kind === "PT") {
      const isPtAuto = ptRotationGroup === "ROTATION" && ptRotationSubMode === "AUTO";
      if (isPtAuto && !suggestedPtCoach?.isOnShift) {
        setError("الروتيشن التلقائي مغلق لعدم توفر مدربين على الوردية حالياً. اختر «اختيار يدوي (Override — يُحسب دور)» أو «خارج الروتيشن».");
        return;
      }
      if (!isPtAuto && !selectedCoachId) {
        setError("يرجى اختيار الكابتن المسؤول عن التدريب الخاص (PT) من القائمة.");
        return;
      }
    }

    if (isSplitPayment) {
      if (Math.abs(splitRemainingPiasters) > 10) {
        setError(
          `يجب استيفاء كامل المبلغ المطلوب (${formatMoney(amountToPayPiasters)}). الموزع حالياً: ${formatMoney(totalSplitPiasters)} · المتبقي: ${formatMoney(splitRemainingPiasters)}`
        );
        return;
      }
      if (splitWalletPiasters > walletBalance) {
        setError(
          `المبلغ المخصوم من المحفظة (${formatMoney(splitWalletPiasters)}) أكبر من الرصيد المتاح (${formatMoney(walletBalance)})`
        );
        return;
      }
    } else {
      if (paymentMethod === "WALLET" && walletBalance < amountToPayPiasters) {
        setError(`رصيد المحفظة (${formatMoney(walletBalance)}) لا يكفي لسداد ${formatMoney(amountToPayPiasters)}`);
        return;
      }
    }

    // Check if this is member's first subscription ever (ONLY for GYM plans!)
    // Rotation & intake dialog apply strictly to GYM plans.
    // Also skip if member already has subscriptions or an existing fitness profile.
    if (selectedPlan.kind === "GYM") {
      setIsSubmitting(true);
      setError(null);
      try {
        let hasPriorSubs = ((activeMember as any).subscriptions?.length ?? 0) > 0;
        if (!hasPriorSubs && (activeMember as any).subscriptions === undefined) {
          try {
            const mData = await membersApi.getMemberById(activeMember.id);
            if ((mData?.subscriptions?.length ?? 0) > 0) {
              hasPriorSubs = true;
            }
          } catch {
            // ignore
          }
        }

        if (!hasPriorSubs) {
          const existingProfile = await coachOpsApi.getFitnessProfile(activeMember.id);
          if (!existingProfile || !existingProfile.id) {
            setIsIntakeModalOpen(true);
            setIsSubmitting(false);
            return;
          }
        }
      } catch {
        setIsIntakeModalOpen(true);
        setIsSubmitting(false);
        return;
      }
    }

    try {
      await executeSubscriptionCheckout();
    } catch (err: any) {
      setError(err?.message || "تعذر إتمام عملية الاشتراك");
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleConfirmIntakeAndSubscribe = async (intakeData: IntakeData) => {
    if (!activeMember) return;
    const isNoCoach = intakeData.assignmentMode === "NONE";
    const finalNotes = [
      intakeData.jobNature ? `طبيعة العمل: ${intakeData.jobNature}` : "",
      isNoCoach ? "[NO_COACH] العضو لا يرغب في تعيين كابتن (تخطي جلسة التعارف والتقييم)" : "",
      intakeData.notes,
    ]
      .filter(Boolean)
      .join(" · ");

    // 1. Update fitness profile
    await coachOpsApi.updateFitnessProfile(activeMember.id, {
      previousGymExperience: intakeData.previousGymExperience,
      medicalConditions: intakeData.medicalConditions,
      injuries: intakeData.injuries,
      goals: intakeData.goals,
      notes: finalNotes,
    });

    // 2. Execute subscription checkout (skip auto-rotation when MANUAL override is chosen so no coach loses a turn!)
    await executeSubscriptionCheckout({
      skipFitnessRotation: intakeData.assignmentMode === "MANUAL" && Boolean(intakeData.manualCoachId),
    });

    // 3. If Manual assignment chosen (Rotation Override or Outside Rotation), assign coach explicitly
    if (intakeData.assignmentMode === "MANUAL" && intakeData.manualCoachId) {
      const profile = await coachOpsApi.getFitnessProfile(activeMember.id);
      if (profile?.id) {
        await coachOpsApi.assignManually(profile.id, {
          coachId: intakeData.manualCoachId,
          countInRotation: Boolean(intakeData.countInRotation),
          overrideReason: intakeData.overrideReason || null,
        });
        const coachObj = coaches.find((c) => c.id === intakeData.manualCoachId);
        toast({
          title: intakeData.countInRotation
            ? "تم تعيين الكابتن (روتيشن يدوي 🎯)"
            : "تم تعيين الكابتن (خارج الروتيشن)",
          description: intakeData.countInRotation
            ? `تم تعيين الكابتن ${coachObj?.name || ""} ونقله لآخر طابور الفيتنس بروفايل`
            : `تم تعيين الكابتن ${coachObj?.name || ""} بدون التأثير على طابور الروتيشن`,
          variant: "success",
        });
      }
    } else if (isNoCoach) {
      toast({
        title: "تم تفعيل الاشتراك بدون كابتن",
        description: "تم حفظ الملف البدني وتخطي تعيين المدرب بناءً على رغبة العضو",
        variant: "success",
      });
    }

    setIsIntakeModalOpen(false);
  };

  return (
    <Dialog
      isOpen={isOpen}
      onClose={onClose}
      title="شراء وتجديد الاشتراك (شاشة سريعة)"
      description={
        activeMember
          ? `تفعيل اشتراك جديد للعضو: ${activeMember.name} (كود: ${activeMember.code})`
          : "اختر المتدرب لتفعيل أو تجديد باقة اشتراك جديدة له"
      }
      className="max-w-2xl"
    >
      {!activeMember ? (
        <div className="space-y-4 py-4" dir="rtl">
          <div className="bg-[#FAFBF9] border border-[#E1E5DF] rounded-2xl p-5 text-center space-y-3">
            <div className="h-12 w-12 rounded-full bg-[#14181F] text-[#C6F24E] flex items-center justify-center mx-auto">
              <User className="h-6 w-6" />
            </div>
            <div>
              <h3 className="font-bold text-sm text-[#14181F]">اختر المتدرب للاشتراك أو التجديد</h3>
              <p className="text-xs text-[#5B6470]">ابحث عن المتدرب بالاسم أو الكود أو رقم الهاتف للمتابعة</p>
            </div>
            <div className="relative max-w-md mx-auto">
              <div className="relative flex items-center">
                <input
                  type="text"
                  value={memberSearchQuery}
                  onChange={(e) => setMemberSearchQuery(e.target.value)}
                  placeholder="ابحث بالاسم أو كود العضوية أو الهاتف..."
                  className="w-full text-xs px-3.5 py-2.5 pe-9 bg-white border border-[#E1E5DF] rounded-xl outline-none focus:border-[#14181F]"
                  autoFocus
                />
                <Search className="h-4 w-4 text-[#5B6470] absolute end-3" />
              </div>

              {isSearchingMember && (
                <div className="text-[11px] text-[#5B6470] mt-2">جاري البحث عن الأعضاء...</div>
              )}

              {memberSearchResults.length > 0 && (
                <div className="mt-2 bg-white border border-[#E1E5DF] rounded-xl shadow-lg max-h-56 overflow-y-auto text-start">
                  {memberSearchResults.map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => {
                        setLocalMember(m);
                        setMemberSearchQuery("");
                        setMemberSearchResults([]);
                      }}
                      className="w-full p-2.5 hover:bg-[#F2F4F1] flex items-center justify-between border-b border-[#F2F4F1] last:border-none transition-colors"
                    >
                      <div>
                        <div className="font-bold text-xs text-[#14181F]">{m.name}</div>
                        <div className="text-[11px] text-[#5B6470]">{m.phone}</div>
                      </div>
                      <span className="text-[10px] font-mono bg-[#F2F4F1] px-2 py-0.5 rounded">
                        #{m.code}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      ) : (
      <form onSubmit={handleSubmit} className="space-y-5 pt-2" dir="rtl">
        {error && (
          <div className="p-3 bg-red-50 border border-red-200 text-red-700 rounded-xl text-xs font-semibold">
            {error}
          </div>
        )}

        {/* Member Summary Header */}
        <div className="p-3.5 rounded-2xl bg-[#F6F8F5] border border-[#E1E5DF] flex items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-2.5">
            <div className="h-8 w-8 rounded-full bg-[#14181F] text-[#C6F24E] flex items-center justify-center font-bold">
              <User className="h-4 w-4" />
            </div>
            <div>
              <b className="text-sm text-[#14181F] block">{activeMember.name}</b>
              <span className="text-[#5B6470] font-mono">
                كود: {activeMember.code} {activeMember.phone && `· ${activeMember.phone}`}
              </span>
            </div>
          </div>
          <div className="flex items-center gap-3">
            <div className="text-end">
              <span className="text-[#5B6470] block">رصيد المحفظة</span>
              <b className="text-[#14181F] font-mono">{formatMoney(walletBalance)}</b>
            </div>
            {!member && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setLocalMember(null)}
                className="text-[11px] h-7 px-2 font-bold text-[#5B6470] hover:text-[#14181F]"
              >
                تغيير المتدرب
              </Button>
            )}
          </div>
        </div>

        {/* Categories Filter */}
        <div className="flex flex-wrap items-center gap-1.5 p-1 bg-[#F2F4F1] rounded-xl text-xs font-bold border border-[#E1E5DF]">
          {[
            { id: "ALL", label: "الكل" },
            { id: "GYM", label: "جيم" },
            { id: "PREMIUM", label: "بريميوم" },
            { id: "PT", label: "برايفت (PT)" },
            { id: "CLASS", label: "حصص" },
          ].map((cat) => (
            <button
              key={cat.id}
              type="button"
              onClick={() => setActiveCategory(cat.id as any)}
              className={`flex-1 min-w-[70px] py-1.5 px-2 rounded-lg transition-all cursor-pointer ${
                activeCategory === cat.id
                  ? cat.id === "PREMIUM"
                    ? "bg-amber-100 text-amber-950 shadow-sm font-black"
                    : "bg-white text-[#14181F] shadow-sm font-black"
                  : "text-[#5B6470] hover:text-[#14181F]"
              }`}
            >
              {cat.label}
            </button>
          ))}
        </div>

        {/* Plans Selector Cards */}
        <div className="space-y-1.5">
          <label className="text-xs font-bold text-[#14181F] block">
            اختر الباقة المطلوبة ({filteredPlans.length} باقة متاحة)
          </label>
          {isLoadingData ? (
            <div className="p-8 text-center text-xs text-[#5B6470]">جاري تحميل الباقات...</div>
          ) : filteredPlans.length === 0 ? (
            <div className="p-6 text-center text-xs text-[#5B6470] bg-white rounded-xl border border-dashed border-[#E1E5DF]">
              لا توجد باقات متاحة في هذا القسم
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 max-h-48 overflow-y-auto p-1">
              {filteredPlans.map((plan) => {
                const isSelected = plan.id === selectedPlanId;
                return (
                  <div
                    key={plan.id}
                    onClick={() => setSelectedPlanId(plan.id)}
                    className={`p-3 rounded-xl border-2 transition-all cursor-pointer flex flex-col justify-between gap-2 ${
                      isSelected
                        ? "border-[#14181F] bg-[#14181F]/5 shadow-sm"
                        : "border-[#E1E5DF] bg-white hover:border-[#14181F]/30"
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <b className="text-xs font-bold text-[#14181F] block leading-snug">{plan.name}</b>
                        <span className="text-[11px] text-[#5B6470]">
                          {plan.durationDays
                            ? `${plan.durationDays} يوم`
                            : plan.totalSessions
                            ? `${plan.totalSessions} جلسة`
                            : ""}
                        </span>
                      </div>
                      {isPremiumPlan(plan) ? (
                        <span className="px-2 py-0.5 rounded-full text-[11px] font-black bg-amber-100 text-amber-900 shrink-0">
                          بريميوم
                        </span>
                      ) : (
                        <Badge variant={plan.kind === "PT" ? "g" : plan.kind === "CLASS" ? "w" : "default"}>
                          {plan.kind}
                        </Badge>
                      )}
                    </div>

                    <div className="flex items-center justify-between pt-1 border-t border-[#E1E5DF]/60">
                      <b className="text-sm font-black text-[#14181F] font-mono">{formatMoney(plan.price)}</b>
                      {isSelected && (
                        <span className="h-5 w-5 rounded-full bg-[#14181F] text-[#C6F24E] flex items-center justify-center">
                          <Check className="h-3 w-3 stroke-[3]" />
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Selected Plan Details & Options */}
        {selectedPlan && (
          <div className="p-3.5 rounded-2xl bg-white border border-[#E1E5DF] space-y-3">
            {/* Automatic Early Renewal Banner */}
            {earlyRenewalPreview?.isEarlyRenewal && earlyRenewalPreview.existingSubscription && (
              <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-300 text-emerald-950 text-xs space-y-1">
                <div className="font-black text-emerald-900 flex items-center gap-1.5">
                  <Sparkles className="h-4 w-4 text-emerald-700 shrink-0" />
                  <span>تجديد مبكر تلقائي — يبدأ فور انتهاء الاشتراك الحالي</span>
                </div>
                <p className="text-[11px] text-emerald-900 leading-relaxed">
                  الاشتراك الحالي: <b>{earlyRenewalPreview.existingSubscription.planName}</b> (ينتهي في{" "}
                  <b className="font-mono">
                    {new Date(earlyRenewalPreview.existingSubscription.endDate).toLocaleDateString("ar-EG", {
                      year: "numeric",
                      month: "short",
                      day: "numeric",
                    })}
                  </b>
                  ) ← يبدأ الاشتراك الجديد تلقائياً في{" "}
                  <b className="font-mono">
                    {new Date(earlyRenewalPreview.effectiveStartDate).toLocaleDateString("ar-EG", {
                      year: "numeric",
                      month: "short",
                      day: "numeric",
                    })}
                  </b>{" "}
                  وينتهي في{" "}
                  <b className="font-mono">
                    {new Date(earlyRenewalPreview.effectiveEndDate).toLocaleDateString("ar-EG", {
                      year: "numeric",
                      month: "short",
                      day: "numeric",
                    })}
                  </b>
                  .
                </p>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {/* Start Date */}
              <div>
                <label className="text-[11px] font-bold text-[#5B6470] block mb-1">
                  {earlyRenewalPreview?.isEarlyRenewal
                    ? "تاريخ بدء الاشتراك (مجدول تلقائياً)"
                    : "تاريخ بدء الاشتراك"}
                </label>
                <input
                  type="date"
                  value={startDate}
                  onChange={(e) => setStartDate(e.target.value)}
                  className="w-full bg-[#F2F4F1] border border-[#E1E5DF] rounded-xl px-3 py-2 text-xs font-mono font-bold"
                />
              </div>

              {/* Coach selector for PT (2-level: ROTATION [AUTO | OVERRIDE] vs NO_ROTATION) */}
              {selectedPlan.kind === "PT" && (
                <div className="sm:col-span-2 space-y-2.5 bg-[#F2F4F1] p-3 rounded-xl border border-[#E1E5DF]">
                  <div className="flex items-center justify-between flex-wrap gap-1">
                    <label className="text-[11px] font-bold text-[#14181F] block">
                      المدرب المسند (PT Coach) ونظام الروتيشن:
                    </label>
                    <span
                      className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${
                        suggestedPtCoach?.isOnShift
                          ? "text-emerald-700 bg-emerald-50 border-emerald-200"
                          : "text-amber-800 bg-amber-50 border-amber-300"
                      }`}
                    >
                      {suggestedPtCoach?.isOnShift ? "نظام الروتيشن العادل" : "التلقائي مغلق (لا يوجد مدرب على الوردية)"}
                    </span>
                  </div>

                  {/* Level 1: Inside Rotation vs Outside Rotation */}
                  <div className="grid grid-cols-2 gap-1.5 p-1 bg-white rounded-xl border border-[#E1E5DF]">
                    <button
                      type="button"
                      onClick={() => {
                        setPtRotationGroup("ROTATION");
                        if (suggestedPtCoach?.isOnShift) {
                          setPtRotationSubMode("AUTO");
                        } else {
                          setPtRotationSubMode("OVERRIDE");
                        }
                      }}
                      className={`py-1.5 px-2 rounded-lg text-[11px] font-black cursor-pointer transition-all ${
                        ptRotationGroup === "ROTATION"
                          ? "bg-[#14181F] text-[#C6F24E]"
                          : "text-[#5B6470] hover:text-[#14181F]"
                      }`}
                    >
                      🎯 داخل الروتيشن (يُحسب دور)
                    </button>
                    <button
                      type="button"
                      onClick={() => setPtRotationGroup("NO_ROTATION")}
                      className={`py-1.5 px-2 rounded-lg text-[11px] font-black cursor-pointer transition-all ${
                        ptRotationGroup === "NO_ROTATION"
                          ? "bg-[#14181F] text-[#C6F24E]"
                          : "text-[#5B6470] hover:text-[#14181F]"
                      }`}
                    >
                      🚫 خارج الروتيشن (بدون دور)
                    </button>
                  </div>

                  {ptRotationGroup === "ROTATION" ? (
                    <div className="space-y-2">
                      <div className="grid grid-cols-2 gap-1.5 p-1 bg-white/80 rounded-lg border border-[#E1E5DF]">
                        <button
                          type="button"
                          disabled={!suggestedPtCoach?.isOnShift}
                          onClick={() => setPtRotationSubMode("AUTO")}
                          className={`py-1 px-2 rounded-md text-[10px] font-black transition-all ${
                            !suggestedPtCoach?.isOnShift
                              ? "opacity-50 cursor-not-allowed text-[#5B6470]"
                              : ptRotationSubMode === "AUTO"
                              ? "bg-[#14181F] text-[#C6F24E] cursor-pointer"
                              : "text-[#5B6470] cursor-pointer"
                          }`}
                        >
                          تلقائي بالدور (Auto)
                        </button>
                        <button
                          type="button"
                          onClick={() => setPtRotationSubMode("OVERRIDE")}
                          className={`py-1 px-2 rounded-md text-[10px] font-black cursor-pointer transition-all ${
                            ptRotationSubMode === "OVERRIDE"
                              ? "bg-[#14181F] text-[#C6F24E]"
                              : "text-[#5B6470]"
                          }`}
                        >
                          اختيار يدوي (Override + دور 🎯)
                        </button>
                      </div>

                      {ptRotationSubMode === "AUTO" ? (
                        <div className="p-2.5 bg-white rounded-lg border border-[#E1E5DF] text-[11px] space-y-1">
                          <div className="flex items-center justify-between font-bold">
                            <span className="text-[#5B6470]">الكابتن المقترح بالدور الآن:</span>
                            {isLoadingPtSuggestion ? (
                              <span className="text-[#5B6470] flex items-center gap-1">
                                <Loader2 className="h-3 w-3 animate-spin" /> جاري الفحص...
                              </span>
                            ) : suggestedPtCoach && suggestedPtCoach.isOnShift ? (
                              <span className="text-[#14181F] flex items-center gap-1">
                                كابتن {suggestedPtCoach.name}
                                <span className="text-[9px] px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800">
                                  على الوردية
                                </span>
                                {suggestedPtCoach.onBreak && (
                                  <span className="text-[9px] px-1.5 py-0.5 rounded bg-amber-100 text-amber-800">
                                    ☕ في استراحة
                                  </span>
                                )}
                              </span>
                            ) : (
                              <span className="text-amber-800 font-bold flex items-center gap-1">
                                <Lock className="h-3 w-3 text-amber-700 shrink-0" /> التلقائي مغلق — استخدم Override
                              </span>
                            )}
                          </div>
                          {suggestedPtCoach && suggestedPtCoach.isOnShift && (
                            <div className="text-[10px] text-[#5B6470] flex items-center gap-2 pt-0.5">
                              <span>👥 المشتركين النشطين: <b>{suggestedPtCoach.activeTraineesCount ?? 0}</b></span>
                              <span>🎯 ترتيب الدور: رقم <b>{suggestedPtCoach.queuePosition ?? 1}</b></span>
                            </div>
                          )}
                        </div>
                      ) : (
                        <div className="space-y-1.5">
                          <SearchableSelect
                            value={selectedCoachId}
                            onChange={(e) => setSelectedCoachId(e.target.value)}
                            className="w-full bg-white border border-[#14181F] rounded-xl px-3 py-2 text-xs font-bold"
                          >
                            <option value="">-- اختر الكابتن (Override داخل الروتيشن) --</option>
                            {coaches.map((c) => (
                              <option key={c.id} value={c.id}>
                                الكابتن: {c.name} {suggestedPtCoach?.id === c.id ? "⭐ (المستحق في الدور)" : ""}
                              </option>
                            ))}
                          </SearchableSelect>
                          <input
                            type="text"
                            value={ptOverrideReason}
                            onChange={(e) => setPtOverrideReason(e.target.value)}
                            placeholder="سبب التجاوز اليدوي (اختياري — يُسجّل في Audit Log)..."
                            className="w-full bg-white border border-[#E1E5DF] rounded-lg px-2.5 py-1.5 text-[11px]"
                          />
                          <p className="text-[10px] font-bold text-emerald-800">
                            🎯 سيُحسب دور على الكابتن المختار في طابور الـ PT ويُسجّل في Audit Log.
                          </p>
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="space-y-1.5">
                      <SearchableSelect
                        value={selectedCoachId}
                        onChange={(e) => setSelectedCoachId(e.target.value)}
                        className="w-full bg-white border border-[#14181F] rounded-xl px-3 py-2 text-xs font-bold"
                      >
                        <option value="">-- اختر الكابتن (خارج الروتيشن) --</option>
                        {coaches.map((c) => (
                          <option key={c.id} value={c.id}>
                            الكابتن: {c.name} {suggestedPtCoach?.id === c.id ? "⭐ (المستحق في الدور)" : ""}
                          </option>
                        ))}
                      </SearchableSelect>
                      <p className="text-[10px] text-[#5B6470]">
                        🚫 خارج الروتيشن تماماً — لن يُحسب دور ولا يتغير ترتيب الكابتن في الطابور.
                      </p>
                    </div>
                  )}
                </div>
              )}

              {/* Class Schedule Info (locked if plan already bound to a class) or Selector (if generic class plan) */}
              {selectedPlan.kind === "CLASS" && (() => {
                const effectiveSlotId = selectedPlan.classScheduleId || selectedClassSlotId;
                const selectedCls = classSchedules.find((cs) => cs.id === effectiveSlotId);
                if (selectedPlan.classScheduleId) {
                  return (
                    <div className="space-y-1.5">
                      <label className="text-[11px] font-bold text-[#5B6470] block">
                        الكلاس والكابتن المرتبطان بالباقة
                      </label>
                      <div className="p-2.5 bg-amber-50/70 border border-amber-200 rounded-xl text-xs space-y-1">
                        <div className="font-bold text-[#14181F]">
                          {selectedCls?.name || (selectedPlan as any).classScheduleName || selectedPlan.name}
                          {selectedCls && (selectedCls as any).dayName
                            ? ` (${(selectedCls as any).dayName} ${selectedCls.effectiveStartTime || ""})`
                            : ""}
                        </div>
                        {selectedCls && (
                          <div className="text-[11px] text-amber-900">
                            الكابتن المسؤول: <b>كابتن {selectedCls.coachName}</b> · تُحسب عمولة الكلاس له تلقائياً.
                          </div>
                        )}
                      </div>
                    </div>
                  );
                }

                return (
                  <div className="space-y-1.5">
                    <label className="text-[11px] font-bold text-[#14181F] block">
                      الكلاس المجدول (يربط العضو بالكلاس والكابتن)
                    </label>
                    <SearchableSelect
                      value={selectedClassSlotId}
                      onChange={(e) => setSelectedClassSlotId(e.target.value)}
                      className="w-full bg-[#F2F4F1] border border-[#14181F] rounded-xl px-3 py-2 text-xs font-bold"
                    >
                      <option value="">اختر الكلاس المجدول</option>
                      {classSchedules.map((cs) => (
                        <option key={cs.id} value={cs.id}>
                          {cs.name} {(cs as any).dayName ? `(${(cs as any).dayName} ${cs.effectiveStartTime || ""})` : cs.effectiveStartTime ? `(${cs.effectiveStartTime})` : ""} · كابتن {cs.coachName}
                        </option>
                      ))}
                    </SearchableSelect>
                    {selectedCls && (
                      <p className="text-[10px] font-semibold text-amber-900 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1.5">
                        الكابتن المسؤول: <b>كابتن {selectedCls.coachName}</b> · سيتم ربط العضو بالكلاس واحتساب عمولة الكلاس للكابتن تلقائياً.
                      </p>
                    )}
                  </div>
                );
              })()}
            </div>

            {/* Payment Method & Amount Options */}
            <div className="pt-2 border-t border-[#E1E5DF] space-y-3">
              {/* Amount Option: Full vs Upfront */}
              <div className="flex items-center justify-between text-xs">
                <span className="font-bold text-[#5B6470]">مبلغ السداد المطلوب:</span>
                <div className="flex items-center gap-2">
                  <label className="inline-flex items-center gap-1.5 cursor-pointer font-bold text-xs">
                    <input
                      type="radio"
                      name="paymentOption"
                      checked={payFull}
                      onChange={() => setPayFull(true)}
                      className="accent-[#14181F]"
                    />
                    <span>كامل ({formatMoney(planPrice)})</span>
                  </label>
                  {minUpfrontPercent < 100 && (
                    <label className="inline-flex items-center gap-1.5 cursor-pointer font-bold text-xs">
                      <input
                        type="radio"
                        name="paymentOption"
                        checked={!payFull}
                        onChange={() => setPayFull(false)}
                        className="accent-[#14181F]"
                      />
                      <span>مقدم {minUpfrontPercent}% ({formatMoney(minUpfrontPiasters)})</span>
                    </label>
                  )}
                </div>
              </div>

              {/* Payment Mode Selector: Single vs Split */}
              <div className="flex items-center justify-between bg-[#F2F4F1] p-1 rounded-xl">
                <button
                  type="button"
                  onClick={() => setIsSplitPayment(false)}
                  className={`flex-1 py-1.5 rounded-lg text-xs font-bold transition-all ${
                    !isSplitPayment
                      ? "bg-white text-[#14181F] shadow-sm"
                      : "text-[#5B6470] hover:text-[#14181F]"
                  }`}
                >
                  طريقة دفع واحدة
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setIsSplitPayment(true);
                    if (!splitCashStr && !splitInstapayStr && !splitVodafoneStr && !splitCardStr && !splitWalletStr) {
                      setSplitCashStr((amountToPayPiasters / 100).toFixed(2).replace(/\.00$/, ""));
                    }
                  }}
                  className={`flex-1 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center justify-center gap-1.5 ${
                    isSplitPayment
                      ? "bg-[#14181F] text-[#C6F24E] shadow-sm"
                      : "text-[#5B6470] hover:text-[#14181F]"
                  }`}
                >
                  <Split className="h-3.5 w-3.5" />
                  <span>تقسيم الدفع (Payment Split)</span>
                </button>
              </div>

              {/* Mode A: Single Payment Method */}
              {!isSplitPayment ? (
                <div className="space-y-2">
                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-1.5 pt-1">
                    {[
                      { id: "CASH", label: "كاش", icon: Banknote },
                      { id: "INSTAPAY", label: "إنستاباي", icon: Smartphone },
                      { id: "VODAFONE", label: "فودافون كاش", icon: Smartphone },
                      { id: "CARD", label: "بطاقة", icon: CreditCard },
                      { id: "WALLET", label: "رصيد المحفظة", icon: WalletIcon, disabled: walletBalance < amountToPayPiasters },
                    ].map((m) => {
                      const Icon = m.icon;
                      const isSelected = paymentMethod === m.id;
                      return (
                        <button
                          key={m.id}
                          type="button"
                          disabled={m.disabled}
                          onClick={() => setPaymentMethod(m.id as any)}
                          className={`p-2 rounded-xl border flex flex-col items-center gap-1 text-[11px] font-bold transition-all cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                            isSelected
                              ? "bg-[#14181F] text-white border-[#14181F] shadow-sm"
                              : "bg-[#F2F4F1] text-[#5B6470] border-[#E1E5DF] hover:text-[#14181F]"
                          }`}
                        >
                          <Icon className="h-4 w-4" />
                          <span>{m.label}</span>
                        </button>
                      );
                    })}
                  </div>

                  {paymentMethod === "WALLET" && (
                    <div className="p-2 bg-blue-50 border border-blue-200 rounded-xl text-blue-900 text-xs flex items-center justify-between">
                      <span>رصيد محفظة العضو المتاح حالياً:</span>
                      <b className="font-mono text-sm">{formatMoney(walletBalance)}</b>
                    </div>
                  )}

                  {(paymentMethod === "INSTAPAY" || paymentMethod === "VODAFONE" || paymentMethod === "CARD") && (
                    <div className="pt-1">
                      <Input
                        label={
                          paymentMethod === "VODAFONE"
                            ? "رقم المحفظة / العملية (اختياري)"
                            : paymentMethod === "INSTAPAY"
                            ? "رقم مرجع إنستاباي (اختياري)"
                            : "رقم المرجع / آخر 4 أرقام (اختياري)"
                        }
                        placeholder={
                          paymentMethod === "VODAFONE"
                            ? "رقم محفظة فودافون كاش أو كود التحويل"
                            : paymentMethod === "INSTAPAY"
                            ? "رقم مرجع التحويل"
                            : "رقم العملية أو آخر 4 أرقام من البطاقة"
                        }
                        value={paymentRef}
                        onChange={(e) => setPaymentRef(e.target.value)}
                        className="text-xs"
                      />
                    </div>
                  )}
                </div>
              ) : (
                /* Mode B: Split Payment */
                <div className="space-y-2.5 bg-[#FAFBF9] border border-[#E1E5DF] p-3 rounded-2xl">
                  {/* Status Bar */}
                  <div className="flex items-center justify-between text-xs p-2 rounded-xl bg-white border border-[#E1E5DF]">
                    <span className="text-[#5B6470]">
                      المطلوب: <b className="text-[#14181F]">{formatMoney(amountToPayPiasters)}</b> · تم توزيع: <b className="text-[#14181F]">{formatMoney(totalSplitPiasters)}</b>
                    </span>
                    {Math.abs(splitRemainingPiasters) <= 10 ? (
                      <span className="text-emerald-700 font-bold flex items-center gap-1 bg-emerald-50 px-2 py-0.5 rounded-lg border border-emerald-200">
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        <span>مستوفى بالكامل</span>
                      </span>
                    ) : splitRemainingPiasters > 0 ? (
                      <span className="text-amber-700 font-bold flex items-center gap-1 bg-amber-50 px-2 py-0.5 rounded-lg border border-amber-200">
                        <span>متبقي: {formatMoney(splitRemainingPiasters)}</span>
                      </span>
                    ) : (
                      <span className="text-red-700 font-bold flex items-center gap-1 bg-red-50 px-2 py-0.5 rounded-lg border border-red-200">
                        <span>زيادة: {formatMoney(-splitRemainingPiasters)}</span>
                      </span>
                    )}
                  </div>

                  {/* Split Inputs Grid */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                    {/* 1. Cash */}
                    <div className="bg-white p-2 rounded-xl border border-[#E1E5DF] space-y-1">
                      <div className="flex items-center justify-between font-bold text-[#14181F]">
                        <span className="flex items-center gap-1">
                          <Banknote className="h-3.5 w-3.5" />
                          <span>كاش (ج.م)</span>
                        </span>
                        {splitRemainingPiasters > 0 && (
                          <button
                            type="button"
                            onClick={() => fillRemaining(setSplitCashStr, splitCashStr)}
                            className="text-[10px] text-emerald-700 hover:underline"
                          >
                            + المتبقي
                          </button>
                        )}
                      </div>
                      <input
                        type="number"
                        step="any"
                        placeholder="0.00"
                        value={splitCashStr}
                        onChange={(e) => setSplitCashStr(e.target.value)}
                        className="w-full px-2.5 py-1.5 bg-[#F2F4F1] border border-[#E1E5DF] rounded-lg font-mono font-bold text-xs outline-none focus:bg-white focus:border-[#14181F]"
                      />
                    </div>

                    {/* 2. InstaPay */}
                    <div className="bg-white p-2 rounded-xl border border-[#E1E5DF] space-y-1">
                      <div className="flex items-center justify-between font-bold text-[#14181F]">
                        <span className="flex items-center gap-1">
                          <Smartphone className="h-3.5 w-3.5" />
                          <span>إنستاباي (ج.م)</span>
                        </span>
                        {splitRemainingPiasters > 0 && (
                          <button
                            type="button"
                            onClick={() => fillRemaining(setSplitInstapayStr, splitInstapayStr)}
                            className="text-[10px] text-emerald-700 hover:underline"
                          >
                            + المتبقي
                          </button>
                        )}
                      </div>
                      <input
                        type="number"
                        step="any"
                        placeholder="0.00"
                        value={splitInstapayStr}
                        onChange={(e) => setSplitInstapayStr(e.target.value)}
                        className="w-full px-2.5 py-1.5 bg-[#F2F4F1] border border-[#E1E5DF] rounded-lg font-mono font-bold text-xs outline-none focus:bg-white focus:border-[#14181F]"
                      />
                      <input
                        type="text"
                        placeholder="مرجع إنستاباي (اختياري)..."
                        value={splitInstapayRef}
                        onChange={(e) => setSplitInstapayRef(e.target.value)}
                        className="w-full px-2 py-1 bg-white border border-[#E1E5DF] rounded text-[11px] outline-none"
                      />
                    </div>

                    {/* 3. Vodafone Cash / Electronic Wallet */}
                    <div className="bg-white p-2 rounded-xl border border-[#E1E5DF] space-y-1">
                      <div className="flex items-center justify-between font-bold text-[#14181F]">
                        <span className="flex items-center gap-1">
                          <WalletIcon className="h-3.5 w-3.5" />
                          <span>محفظة فودافون كاش (ج.م)</span>
                        </span>
                        {splitRemainingPiasters > 0 && (
                          <button
                            type="button"
                            onClick={() => fillRemaining(setSplitVodafoneStr, splitVodafoneStr)}
                            className="text-[10px] text-emerald-700 hover:underline"
                          >
                            + المتبقي
                          </button>
                        )}
                      </div>
                      <input
                        type="number"
                        step="any"
                        placeholder="0.00"
                        value={splitVodafoneStr}
                        onChange={(e) => setSplitVodafoneStr(e.target.value)}
                        className="w-full px-2.5 py-1.5 bg-[#F2F4F1] border border-[#E1E5DF] rounded-lg font-mono font-bold text-xs outline-none focus:bg-white focus:border-[#14181F]"
                      />
                      <input
                        type="text"
                        placeholder="رقم المحفظة / المرجع (اختياري)..."
                        value={splitVodafoneRef}
                        onChange={(e) => setSplitVodafoneRef(e.target.value)}
                        className="w-full px-2 py-1 bg-white border border-[#E1E5DF] rounded text-[11px] outline-none"
                      />
                    </div>

                    {/* 4. Card / Visa */}
                    <div className="bg-white p-2 rounded-xl border border-[#E1E5DF] space-y-1">
                      <div className="flex items-center justify-between font-bold text-[#14181F]">
                        <span className="flex items-center gap-1">
                          <CreditCard className="h-3.5 w-3.5" />
                          <span>فيزا / بطاقة (ج.م)</span>
                        </span>
                        {splitRemainingPiasters > 0 && (
                          <button
                            type="button"
                            onClick={() => fillRemaining(setSplitCardStr, splitCardStr)}
                            className="text-[10px] text-emerald-700 hover:underline"
                          >
                            + المتبقي
                          </button>
                        )}
                      </div>
                      <input
                        type="number"
                        step="any"
                        placeholder="0.00"
                        value={splitCardStr}
                        onChange={(e) => setSplitCardStr(e.target.value)}
                        className="w-full px-2.5 py-1.5 bg-[#F2F4F1] border border-[#E1E5DF] rounded-lg font-mono font-bold text-xs outline-none focus:bg-white focus:border-[#14181F]"
                      />
                    </div>

                    {/* 5. Internal Member Wallet */}
                    {walletBalance > 0 && (
                      <div className="bg-white p-2 rounded-xl border border-[#E1E5DF] space-y-1 sm:col-span-2">
                        <div className="flex items-center justify-between font-bold text-[#14181F]">
                          <span className="flex items-center gap-1">
                            <WalletIcon className="h-3.5 w-3.5 text-emerald-600" />
                            <span>خصم من رصيد محفظة العضو (المتاح: {formatMoney(walletBalance)})</span>
                          </span>
                          {splitRemainingPiasters > 0 && (
                            <button
                              type="button"
                              onClick={() => {
                                const currentPiasters = toMinor(parseFloat(splitWalletStr) || 0);
                                const available = Math.min(walletBalance, splitRemainingPiasters + currentPiasters);
                                setSplitWalletStr((available / 100).toFixed(2).replace(/\.00$/, ""));
                              }}
                              className="text-[10px] text-emerald-700 hover:underline"
                            >
                              + أقصى متاح
                            </button>
                          )}
                        </div>
                        <input
                          type="number"
                          step="any"
                          max={walletBalance / 100}
                          placeholder="0.00"
                          value={splitWalletStr}
                          onChange={(e) => setSplitWalletStr(e.target.value)}
                          className="w-full px-2.5 py-1.5 bg-[#F2F4F1] border border-[#E1E5DF] rounded-lg font-mono font-bold text-xs outline-none focus:bg-white focus:border-[#14181F]"
                        />
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        {/* Dialog Actions Footer */}
        <div className="flex flex-col sm:flex-row items-center justify-between gap-3 pt-3 border-t border-[#E1E5DF]">
          {onOpenPos && (
            <button
              type="button"
              onClick={() => onOpenPos(activeMember.id)}
              className="text-xs text-[#5B6470] hover:text-[#14181F] font-bold flex items-center gap-1 cursor-pointer"
            >
              <ExternalLink className="h-3.5 w-3.5" />
              <span>فتح في شاشة البيع المتقدمة (POS)</span>
            </button>
          )}

          <div className="flex items-center gap-2 w-full sm:w-auto ms-auto">
            <Button type="button" variant="outline" onClick={onClose} disabled={isSubmitting}>
              إلغاء
            </Button>
            <Button
              type="submit"
              variant="lime"
              className="font-bold px-6"
              disabled={isSubmitting || !selectedPlan}
              isLoading={isSubmitting}
            >
              تأكيد الاشتراك وتفعيل الدخول
            </Button>
          </div>
        </div>
      </form>
      )}

      {/* Fitness Profile Intake Modal for First-time Subscriber */}
      {activeMember && (
        <FitnessProfileIntakeDialog
          isOpen={isIntakeModalOpen}
          onClose={() => setIsIntakeModalOpen(false)}
          member={activeMember as any}
          planName={selectedPlan?.name}
          coaches={coaches}
          onConfirm={handleConfirmIntakeAndSubscribe}
        />
      )}
    </Dialog>
  );
}
