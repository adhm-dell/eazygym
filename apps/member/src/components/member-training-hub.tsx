"use client";

import React, { useState, useEffect } from "react";
import {
  Dumbbell,
  Utensils,
  TrendingUp,
  Play,
  CheckCircle2,
  Plus,
  Trash2,
  Clock,
  Flame,
  Scale,
  Sparkles,
  ChevronDown,
  ChevronUp,
  Loader2,
  Info,
  UserCheck,
  MessageCircle,
  Wand2,
  Bot,
  Video,
  PlayCircle,
  ExternalLink,
} from "lucide-react";
import { memberApi } from "../lib/api";
import { subscribeMemberRealtime } from "../lib/realtime";
import { formatMoney } from "../lib/money";
import { MemberAiPlanWizard } from "./member-ai-plan-wizard";
import { MemberAiChat } from "./member-ai-chat";

interface EditableSet {
  setNumber: number;
  weight: string;
  reps: string;
  rir: string;
}

interface EditableExerciseLog {
  workoutDayExerciseId: string;
  exerciseName: string;
  exerciseNameAr?: string | null;
  videoUrl?: string | null;
  orderIndex: number;
  sets: EditableSet[];
}

function getYouTubeEmbedUrl(rawUrl?: string | null): string | null {
  if (!rawUrl) return null;
  const trimmed = rawUrl.trim();
  if (!/^https?:\/\//i.test(trimmed)) return null;
  try {
    const u = new URL(trimmed);
    const host = u.hostname.replace(/^www\./i, "").toLowerCase();
    let videoId: string | null = null;
    if (host === "youtu.be") {
      videoId = u.pathname.replace(/^\/+/, "").split("/")[0] || null;
    } else if (
      host === "youtube.com" ||
      host === "m.youtube.com" ||
      host === "youtube-nocookie.com"
    ) {
      if (u.pathname === "/watch") {
        videoId = u.searchParams.get("v");
      } else if (u.pathname.startsWith("/shorts/")) {
        videoId = u.pathname.split("/")[2] || null;
      } else if (u.pathname.startsWith("/embed/")) {
        videoId = u.pathname.split("/")[2] || null;
      } else if (u.pathname.startsWith("/live/")) {
        videoId = u.pathname.split("/")[2] || null;
      }
    }
    if (videoId && /^[a-zA-Z0-9_-]{6,20}$/.test(videoId)) {
      return `https://www.youtube-nocookie.com/embed/${videoId}?rel=0`;
    }
  } catch {
    return null;
  }
  return null;
}

function isDirectVideoFile(rawUrl?: string | null): boolean {
  if (!rawUrl) return false;
  return /^https?:\/\/.+\.(mp4|webm|ogg|mov)(\?.*)?$/i.test(rawUrl.trim());
}

function getVideoPlatformLabel(rawUrl?: string | null): string {
  if (!rawUrl) return "فيديو";
  const lower = rawUrl.toLowerCase();
  if (lower.includes("youtube.com") || lower.includes("youtu.be")) return "يوتيوب";
  if (lower.includes("instagram.com")) return "إنستجرام";
  if (lower.includes("tiktok.com")) return "تيك توك";
  if (lower.includes("vimeo.com")) return "فيميو";
  if (lower.includes("drive.google.com")) return "Google Drive";
  if (isDirectVideoFile(rawUrl)) return "فيديو مباشر";
  return "فيديو الشرح";
}

export function MemberTrainingHub({
  onFeedback,
  onSubscribePt,
  onSubscribeAi,
  onOpenCoachChat,
  onPlanUpdated,
}: {
  onFeedback?: (msg: string, isError?: boolean) => void;
  onSubscribePt?: () => void;
  onSubscribeAi?: (aiSub?: any) => void;
  onOpenCoachChat?: () => void;
  onPlanUpdated?: () => void;
}) {
  const [subTab, setSubTab] = useState<"workout" | "nutrition" | "progress" | "ai_chat">("workout");
  const [planSource, setPlanSource] = useState<"coach" | "ai">("coach");
  const [overview, setOverview] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [showAiWizard, setShowAiWizard] = useState(false);

  const [selectedDayIdx, setSelectedDayIdx] = useState(0);
  const [selectedNutDayIdx, setSelectedNutDayIdx] = useState(0);
  const [expandedExId, setExpandedExId] = useState<string | null>(null);
  const [openVideoExId, setOpenVideoExId] = useState<string | null>(null);
  const [expandedFoodId, setExpandedFoodId] = useState<string | null>(null);

  // Interactive Workout Logger state
  const [isLogging, setIsLogging] = useState(false);
  const [logStartTime, setLogStartTime] = useState<string | null>(null);
  const [logExercises, setLogExercises] = useState<EditableExerciseLog[]>([]);
  const [logNotes, setLogNotes] = useState("");
  const [savingLog, setSavingLog] = useState(false);

  // Body Weight Logger state
  const [weightStr, setWeightStr] = useState("");
  const [smmStr, setSmmStr] = useState("");
  const [pbfStr, setPbfStr] = useState("");
  const [savingWeight, setSavingWeight] = useState(false);

  const loadOverview = async () => {
    setLoading(true);
    try {
      const data = await memberApi.getTrainingOverview();
      setOverview(data);
    } catch {
      // ignore
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadOverview();
    const unsub = subscribeMemberRealtime("member:updated", () => {
      loadOverview();
    });
    return () => {
      unsub();
    };
  }, []);

  const coachWorkoutPlan = overview?.coachWorkoutPlan || null;
  const aiWorkoutPlan = overview?.aiWorkoutPlan || null;
  const coachNutritionPlan = overview?.coachNutritionPlan || null;
  const aiNutritionPlan = overview?.aiNutritionPlan || null;

  const hasBothWorkouts = Boolean(coachWorkoutPlan && aiWorkoutPlan);
  const hasBothNutritions = Boolean(coachNutritionPlan && aiNutritionPlan);

  const workoutPlan = hasBothWorkouts
    ? planSource === "ai"
      ? aiWorkoutPlan
      : coachWorkoutPlan
    : overview?.workoutPlan || coachWorkoutPlan || aiWorkoutPlan || null;

  const nutritionPlan = hasBothNutritions
    ? planSource === "ai"
      ? aiNutritionPlan
      : coachNutritionPlan
    : overview?.nutritionPlan || coachNutritionPlan || aiNutritionPlan || null;

  const workoutLogs: any[] = overview?.workoutLogs || [];
  const exerciseProgress: Record<string, any> = overview?.exerciseProgress || {};
  const bodyWeightLogs: any[] = overview?.bodyWeightLogs || [];
  const weightSummary = overview?.weightSummary || null;
  const memberProfile = overview?.memberProfile || null;
  const ptStatus = overview?.ptStatus || {
    hasActivePt: false,
    coachId: null,
    coachName: null,
    planName: null,
  };
  const aiSubscription = overview?.aiSubscription || {
    enabledByGym: true,
    price: 30000,
    durationDays: 30,
    dailyLimit: 4,
    usedToday: 0,
    remainingToday: 4,
    hasActiveSubscription: false,
    expiresAt: null,
    daysLeft: 0,
  };

  const activeDay = workoutPlan?.days?.[selectedDayIdx] || null;
  const activeNutDay = nutritionPlan?.days?.[selectedNutDayIdx] || null;

  const startLoggingDay = () => {
    if (!activeDay) return;
    const initial: EditableExerciseLog[] = (activeDay.exercises || []).map(
      (ex: any, idx: number) => {
        const key = String(ex.exerciseName || "").trim().toLowerCase();
        const prog = exerciseProgress[key];
        const defaultWeight =
          prog?.recommendation?.suggestedWeight ?? prog?.latestMaxWeight ?? "";
        const defaultReps =
          prog?.recommendation?.suggestedReps ?? ex.repsMin ?? 10;

        const sets: EditableSet[] = Array.from({ length: ex.sets || 3 }).map(
          (_, sIdx) => ({
            setNumber: sIdx + 1,
            weight: defaultWeight !== "" ? String(defaultWeight) : "",
            reps: String(defaultReps),
            rir: "2",
          })
        );

        return {
          workoutDayExerciseId: ex.id,
          exerciseName: ex.exerciseName,
          exerciseNameAr: ex.exerciseNameAr,
          videoUrl: ex.videoUrl || null,
          orderIndex: idx + 1,
          sets,
        };
      }
    );
    setLogExercises(initial);
    setLogStartTime(new Date().toISOString());
    setLogNotes("");
    setIsLogging(true);
  };

  const updateSetField = (
    exIdx: number,
    setIdx: number,
    field: keyof EditableSet,
    value: string
  ) => {
    setLogExercises((prev) =>
      prev.map((ex, i) =>
        i !== exIdx
          ? ex
          : {
              ...ex,
              sets: ex.sets.map((s, si) =>
                si !== setIdx ? s : { ...s, [field]: value }
              ),
            }
      )
    );
  };

  const addSetToExercise = (exIdx: number) => {
    setLogExercises((prev) =>
      prev.map((ex, i) => {
        if (i !== exIdx) return ex;
        const last = ex.sets[ex.sets.length - 1];
        return {
          ...ex,
          sets: [
            ...ex.sets,
            {
              setNumber: ex.sets.length + 1,
              weight: last?.weight || "",
              reps: last?.reps || "10",
              rir: last?.rir || "2",
            },
          ],
        };
      })
    );
  };

  const removeSetFromExercise = (exIdx: number, setIdx: number) => {
    setLogExercises((prev) =>
      prev.map((ex, i) => {
        if (i !== exIdx || ex.sets.length <= 1) return ex;
        const filtered = ex.sets
          .filter((_, si) => si !== setIdx)
          .map((s, newIdx) => ({ ...s, setNumber: newIdx + 1 }));
        return { ...ex, sets: filtered };
      })
    );
  };

  const handleSaveWorkoutLog = async () => {
    if (!activeDay || savingLog) return;
    const cleanedExercises = logExercises
      .map((ex) => ({
        workoutDayExerciseId: ex.workoutDayExerciseId,
        exerciseName: ex.exerciseName,
        orderIndex: ex.orderIndex,
        sets: ex.sets
          .map((s, idx) => ({
            setNumber: idx + 1,
            weight: parseFloat(s.weight) || 0,
            reps: parseInt(s.reps, 10) || 0,
            rir: s.rir.trim() !== "" ? parseFloat(s.rir) : null,
          }))
          .filter((s) => s.reps > 0),
      }))
      .filter((ex) => ex.sets.length > 0);

    if (cleanedExercises.length === 0) {
      onFeedback?.("يرجى إدخال عدات مجموعة واحدة على الأقل قبل الحفظ", true);
      return;
    }

    setSavingLog(true);
    try {
      const finishedAt = new Date().toISOString();
      const totalDuration = logStartTime
        ? Math.max(
            60,
            Math.round(
              (new Date(finishedAt).getTime() - new Date(logStartTime).getTime()) /
                1000
            )
          )
        : undefined;

      const saved = await memberApi.logWorkoutSession({
        workoutDayId: activeDay.id,
        dayName: activeDay.name,
        startedAt: logStartTime || finishedAt,
        finishedAt,
        totalDuration,
        notes: logNotes.trim() || null,
        exercises: cleanedExercises,
      });

      setIsLogging(false);
      onFeedback?.(
        `عاش! تم حفظ تمرين "${activeDay.name}" بإجمالي حمل ${(saved?.totalVolume || 0).toLocaleString()} كجم وإرسال تقرير للكابتن.`
      );
      await loadOverview();
    } catch (err: any) {
      onFeedback?.(err?.message || "تعذر حفظ التمرين", true);
    } finally {
      setSavingLog(false);
    }
  };

  const handleSaveWeight = async (e: React.FormEvent) => {
    e.preventDefault();
    const w = parseFloat(weightStr);
    if (!w || w <= 0) {
      onFeedback?.("يرجى إدخال وزن صحيح بالكيلوجرام", true);
      return;
    }
    setSavingWeight(true);
    try {
      await memberApi.logBodyWeight({
        weight: w,
        smm: smmStr.trim() ? parseFloat(smmStr) : null,
        pbf: pbfStr.trim() ? parseFloat(pbfStr) : null,
      });
      setWeightStr("");
      setSmmStr("");
      setPbfStr("");
      onFeedback?.(`تم تسجيل وزنك (${w} كجم) وإرسال تحديث للكابتن`);
      await loadOverview();
    } catch (err: any) {
      onFeedback?.(err?.message || "تعذر حفظ الوزن", true);
    } finally {
      setSavingWeight(false);
    }
  };

  if (loading) {
    return (
      <div className="bg-white border border-[#E1E5DF] rounded-2xl p-8 text-center text-xs text-[#5B6470] flex flex-col items-center gap-2">
        <Loader2 className="h-5 w-5 animate-spin text-[#14181F]" />
        <span>جاري تحميل برنامج التمرين والتغذية...</span>
      </div>
    );
  }

  const progressEntries = Object.values(exerciseProgress);

  const renderNoPlanState = (kind: "workout" | "nutrition") => {
    const planLabelAr = kind === "workout" ? "التدريبي" : "الغذائي";

    // Case 1: Member has an active AI Plans subscription -> show AI Profile & Plan Wizard + Free AI Chat + PT Upgrade!
    if (aiSubscription?.hasActiveSubscription) {
      return (
        <div className="space-y-3">
          {/* If member ALSO subscribed to PT while having AI -> show Coach status strip! */}
          {ptStatus?.hasActivePt ? (
            <div className="p-3.5 rounded-2xl bg-amber-50 border border-amber-300 text-amber-950 text-xs flex items-center justify-between gap-2 flex-wrap">
              <div className="space-y-0.5">
                <b className="font-black block">
                  ⏳ اشتراك البرايفت مفعّل مع كابتن{" "}
                  {ptStatus.coachName || "الخاص بك"} — في انتظار إضافة خطة الكابتن
                </b>
                <span className="text-[11px] text-amber-900">
                  بمجرد ما الكابتن يضيفلك نظامك هتقدر تتنقل بين خطة الكابتن وخطط وشات الـ AI في أي وقت!
                </span>
              </div>
              {onOpenCoachChat && (
                <button
                  type="button"
                  onClick={onOpenCoachChat}
                  className="px-3 py-1.5 rounded-xl bg-[#14181F] text-[#C6F24E] font-black text-[11px] flex items-center gap-1 cursor-pointer shrink-0"
                >
                  <MessageCircle className="h-3.5 w-3.5" />
                  <span>مراسلة الكابتن</span>
                </button>
              )}
            </div>
          ) : (
            onSubscribePt && (
              <div className="p-3.5 rounded-2xl bg-white border border-[#E1E5DF] text-xs flex items-center justify-between gap-3 flex-wrap shadow-2xs">
                <div className="flex items-center gap-2.5">
                  <div className="h-9 w-9 rounded-xl bg-[#F2F4F1] text-[#14181F] flex items-center justify-center shrink-0">
                    <UserCheck className="h-5 w-5" />
                  </div>
                  <div>
                    <b className="text-[#14181F] font-black block">
                      عايز تترقى لكابتن شخصي (PT) بجانب الـ AI؟
                    </b>
                    <span className="text-[11px] text-[#5B6470]">
                      اشترك في البرايفت وهيفضل عندك كامل صلاحيات الـ AI + خطط ومتابعة الكابتن معاً!
                    </span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={onSubscribePt}
                  className="px-3.5 py-2 rounded-xl bg-[#14181F] hover:bg-black text-[#C6F24E] font-black text-[11px] flex items-center gap-1.5 cursor-pointer shrink-0"
                >
                  <UserCheck className="h-3.5 w-3.5" />
                  <span>ترقية لاشتراك برايفت (PT)</span>
                </button>
              </div>
            )
          )}

          <div className="p-3.5 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-950 text-xs flex items-center justify-between gap-2 flex-wrap">
            <span className="font-black flex items-center gap-1.5">
              <Sparkles className="h-4 w-4 text-emerald-700" />
              <span>
                اشتراك خطط الذكاء الاصطناعي مفعّل ✓ (متبقي{" "}
                {aiSubscription.daysLeft} يوم)
              </span>
            </span>
            <button
              type="button"
              onClick={() => setSubTab("ai_chat")}
              className="px-3 py-1.5 rounded-xl bg-emerald-800 hover:bg-emerald-900 text-white font-black text-[11px] flex items-center gap-1.5 cursor-pointer"
            >
              <Bot className="h-3.5 w-3.5" />
              <span>أو اسأل الـ AI سؤال عشوائي مباشر</span>
            </button>
          </div>

          <MemberAiPlanWizard
            profile={memberProfile}
            defaultMode="BOTH"
            dailyQuota={{
              dailyLimit: aiSubscription.dailyLimit ?? 4,
              usedToday: aiSubscription.usedToday ?? 0,
              remainingToday:
                aiSubscription.remainingToday !== undefined
                  ? aiSubscription.remainingToday
                  : aiSubscription.dailyLimit ?? 4,
            }}
            onFeedback={onFeedback}
            onGenerated={async () => {
              setShowAiWizard(false);
              await loadOverview();
              onPlanUpdated?.();
            }}
          />
        </div>
      );
    }

    // Case 2: Member has an active PT subscription -> Waiting for Coach to add the plan
    if (ptStatus?.hasActivePt) {
      return (
        <div className="space-y-3">
          <div className="bg-white border-2 border-[#C6F24E] rounded-3xl p-6 text-center space-y-3 shadow-xs">
            <div className="h-14 w-14 rounded-2xl bg-[#14181F] text-[#C6F24E] flex items-center justify-center mx-auto">
              <Clock className="h-7 w-7" />
            </div>
            <div className="space-y-1 max-w-md mx-auto">
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-amber-100 text-amber-900 text-[11px] font-black">
                ⏳ في انتظار الكابتن لإضافة الخطة
              </span>
              <h3 className="text-base font-black text-[#14181F] pt-1">
                في انتظار الكابتن{" "}
                {ptStatus.coachName ? `(${ptStatus.coachName})` : "الخاص بك"}{" "}
                لإضافة نظامك {planLabelAr}
              </h3>
              <p className="text-xs text-[#5B6470] leading-relaxed">
                اشتراك البرايفت الخاص بك ({ptStatus.planName || "PT"}) مفعّل
                بنجاح! يقوم الكابتن حالياً بإعداد خطتك المخصصة، وبمجرد إضافتها
                ستظهر لك هنا مباشرةً مع إمكانية تسجيل أوزانك ومتابعة تطورك.
              </p>
            </div>
            <div className="flex items-center justify-center gap-2 flex-wrap pt-1">
              {onOpenCoachChat && (
                <button
                  type="button"
                  onClick={onOpenCoachChat}
                  className="px-4 py-2.5 rounded-xl bg-[#14181F] hover:bg-black text-[#C6F24E] text-xs font-black flex items-center gap-1.5 cursor-pointer"
                >
                  <MessageCircle className="h-4 w-4" />
                  <span>مراسلة الكابتن الآن</span>
                </button>
              )}
              {aiSubscription?.enabledByGym && onSubscribeAi && (
                <button
                  type="button"
                  onClick={() => onSubscribeAi(aiSubscription)}
                  className="px-4 py-2.5 rounded-xl bg-[#F2F4F1] hover:bg-[#E1E5DF] text-[#14181F] text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                >
                  <Sparkles className="h-3.5 w-3.5 text-emerald-700" />
                  <span>
                    أو أضف خطط الـ AI التلقائية ({formatMoney(aiSubscription.price)})
                  </span>
                </button>
              )}
            </div>
          </div>
        </div>
      );
    }

    // Case 3: No plan, no PT, no AI sub -> Show the 2 Clear Subscription Paths (PT vs AI Plans)
    return (
      <div className="space-y-4">
        <div className="bg-white border border-[#E1E5DF] rounded-2xl p-4 text-center space-y-1">
          <h3 className="text-sm font-black text-[#14181F]">
            لا يوجد نظام {kind === "workout" ? "تمرين" : "تغذية"} مضاف لك حالياً
          </h3>
          <p className="text-xs text-[#5B6470]">
            اختر الطريقة الأنسب لك للحصول على برنامجك التدريبي والغذائي الكامل الآن:
          </p>
        </div>

        <div
          className={`grid grid-cols-1 ${
            aiSubscription?.enabledByGym ? "md:grid-cols-2" : ""
          } gap-4`}
        >
          {/* Option 1: Private Training (PT) with Coach */}
          <div className="bg-white border-2 border-[#E1E5DF] hover:border-[#14181F] rounded-3xl p-5 flex flex-col justify-between gap-4 shadow-xs transition-all">
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="h-11 w-11 rounded-2xl bg-[#F2F4F1] text-[#14181F] flex items-center justify-center">
                  <UserCheck className="h-6 w-6" />
                </div>
                <span className="px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-800 border border-emerald-200 text-[10px] font-black">
                  متابعة شخصية 1-on-1
                </span>
              </div>

              <div className="space-y-1">
                <h4 className="text-base font-black text-[#14181F]">
                  1. اشتراك برايفت مع كابتن (PT)
                </h4>
                <p className="text-xs text-[#5B6470] leading-relaxed">
                  اشترك مع كابتن شخصي يتابعك في التمرين ويصمم لك خطتك التدريبية
                  والغذائية بنفسه. فور الاشتراك سيتحول وضعك إلى{" "}
                  <b className="text-[#14181F]">«في انتظار الكابتن لإضافة الخطة»</b>.
                </p>
              </div>

              <ul className="space-y-1.5 text-[11px] text-[#14181F] font-semibold">
                <li className="flex items-center gap-1.5">
                  <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
                  <span>اختيار الكابتن المفضل أو التوزيع التلقائي الفوري</span>
                </li>
                <li className="flex items-center gap-1.5">
                  <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
                  <span>الكابتن يضيف ويعدل خطة التمرين والتغذية حسب تطورك</span>
                </li>
                <li className="flex items-center gap-1.5">
                  <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
                  <span>محادثة مباشرة ومتابعة مستمرة لجلساتك وأوزانك</span>
                </li>
              </ul>
            </div>

            <button
              type="button"
              onClick={() => onSubscribePt?.()}
              className="w-full py-3 px-4 rounded-xl bg-[#14181F] hover:bg-black text-white font-black text-xs flex items-center justify-center gap-2 cursor-pointer transition-colors"
            >
              <UserCheck className="h-4 w-4 text-[#C6F24E]" />
              <span>اشترك في البرايفت الآن (PT)</span>
            </button>
          </div>

          {/* Option 2: AI Plans Subscription (Admin-priced) */}
          {aiSubscription?.enabledByGym && (
            <div className="bg-[#14181F] text-white border-2 border-[#14181F] rounded-3xl p-5 flex flex-col justify-between gap-4 shadow-md relative overflow-hidden">
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="h-11 w-11 rounded-2xl bg-[#C6F24E] text-[#14181F] flex items-center justify-center">
                    <Sparkles className="h-6 w-6" />
                  </div>
                  <div className="text-end">
                    <span className="inline-block px-2.5 py-1 rounded-full bg-[#C6F24E] text-[#14181F] text-xs font-black font-mono">
                      {formatMoney(aiSubscription.price)}
                    </span>
                    <span className="block text-[10px] text-white/70 mt-0.5">
                      لمدة {aiSubscription.durationDays} يوم
                    </span>
                  </div>
                </div>

                <div className="space-y-1">
                  <h4 className="text-base font-black text-white">
                    2. اشتراك خطط الذكاء الاصطناعي (AI)
                  </h4>
                  <p className="text-xs text-white/80 leading-relaxed">
                    السيستم يطلب منك أي بيانات ناقصة في بروفايلك (وزنك، طولك،
                    هدفك، الأكلات اللي بتحبها ومبتحبهاش، الإصابات) ويصمم لك
                    نظام تمرين وتغذية تلقائي فوري!
                  </p>
                </div>

                <ul className="space-y-1.5 text-[11px] text-white/90 font-semibold">
                  <li className="flex items-center gap-1.5">
                    <CheckCircle2 className="h-3.5 w-3.5 text-[#C6F24E] shrink-0" />
                    <span>توليد فوري لنظام التمرين متوازن المجموعات العضلية</span>
                  </li>
                  <li className="flex items-center gap-1.5">
                    <CheckCircle2 className="h-3.5 w-3.5 text-[#C6F24E] shrink-0" />
                    <span>نظام تغذية مخصص بأكلاتك المفضلة وبدائل بالجرام</span>
                  </li>
                  <li className="flex items-center gap-1.5">
                    <CheckCircle2 className="h-3.5 w-3.5 text-[#C6F24E] shrink-0" />
                    <span>
                      تحديث وتجديد خطتك تلقائياً{" "}
                      {aiSubscription.dailyLimit > 0
                        ? `(حتى ${aiSubscription.dailyLimit} رسائل / محاولات يومياً)`
                        : "(استخدام غير محدود)"}
                    </span>
                  </li>
                </ul>
              </div>

              <button
                type="button"
                onClick={() => onSubscribeAi?.(aiSubscription)}
                className="w-full py-3 px-4 rounded-xl bg-[#C6F24E] hover:bg-[#b5e03e] text-[#14181F] font-black text-xs flex items-center justify-center gap-2 cursor-pointer transition-colors"
              >
                <Sparkles className="h-4 w-4" />
                <span>
                  اشترك في خطط الـ AI الآن ({formatMoney(aiSubscription.price)})
                </span>
              </button>
            </div>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-3 text-start">
      {/* Active AI / PT Combined Control Bar (when member already has a plan) */}
      {aiSubscription?.hasActiveSubscription && (workoutPlan || nutritionPlan) && (
        <div className="bg-[#14181F] text-white rounded-2xl p-3.5 flex items-center justify-between gap-3 flex-wrap shadow-xs">
          <div className="flex items-center gap-2.5">
            <div className="h-9 w-9 rounded-xl bg-[#C6F24E] text-[#14181F] flex items-center justify-center shrink-0">
              <Sparkles className="h-5 w-5" />
            </div>
            <div>
              <b className="text-xs font-black text-[#C6F24E] block">
                {ptStatus?.hasActivePt
                  ? `مشترك برايفت (كابتن ${ptStatus.coachName || "الخاص بك"}) + خطط وشات الـ AI ✓`
                  : "اشتراك خطط الذكاء الاصطناعي مفعّل ✓"}
              </b>
              <span className="text-[11px] text-white/75">
                متبقي {aiSubscription.daysLeft} يوم
                {aiSubscription.dailyLimit > 0
                  ? ` · الرصيد اليومي: ${aiSubscription.remainingToday ?? 0} / ${aiSubscription.dailyLimit} رسائل`
                  : " · استخدام يومي غير محدود"}
              </span>
            </div>
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            {ptStatus?.hasActivePt ? (
              onOpenCoachChat && (
                <button
                  type="button"
                  onClick={onOpenCoachChat}
                  className="px-3 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                >
                  <MessageCircle className="h-3.5 w-3.5 text-[#C6F24E]" />
                  <span>مراسلة الكابتن</span>
                </button>
              )
            ) : (
              onSubscribePt && (
                <button
                  type="button"
                  onClick={onSubscribePt}
                  className="px-3 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                >
                  <UserCheck className="h-3.5 w-3.5 text-[#C6F24E]" />
                  <span>ترقية لاشتراك برايفت (PT)</span>
                </button>
              )
            )}
            <button
              type="button"
              onClick={() => setSubTab("ai_chat")}
              className="px-3 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-[#C6F24E] text-xs font-black flex items-center gap-1.5 cursor-pointer"
            >
              <Bot className="h-3.5 w-3.5" />
              <span>اسأل الـ AI</span>
            </button>
            <button
              type="button"
              onClick={() => setShowAiWizard((v) => !v)}
              className="px-3.5 py-2 rounded-xl bg-[#C6F24E] hover:bg-[#b5e03e] text-[#14181F] text-xs font-black flex items-center gap-1.5 cursor-pointer shrink-0"
            >
              <Wand2 className="h-3.5 w-3.5" />
              <span>{showAiWizard ? "إغلاق مصمم الـ AI" : "تحديث خطة الـ AI"}</span>
            </button>
          </div>
        </div>
      )}

      {/* Dual PT + AI Waiting Banner if member upgraded to PT while using AI plan and coach hasn't added a coach plan yet */}
      {ptStatus?.hasActivePt &&
        aiSubscription?.hasActiveSubscription &&
        !coachWorkoutPlan &&
        Boolean(aiWorkoutPlan) && (
          <div className="p-3 rounded-2xl bg-amber-50 border border-amber-300 text-amber-950 text-xs flex items-center justify-between gap-2 flex-wrap">
            <span>
              ⏳ <b>اشتراك البرايفت مفعّل مع كابتن {ptStatus.coachName || "الخاص بك"}:</b>{" "}
              في انتظار إضافة خطة الكابتن — يمكنك متابعة خطتك الذكية (AI) حالياً وبمجرد إضافة خطة الكابتن ستظهر لك مع إمكانية التبديل بينهما!
            </span>
          </div>
        )}

      {/* Inline AI Wizard when toggled while existing plans exist */}
      {aiSubscription?.hasActiveSubscription &&
        showAiWizard &&
        (workoutPlan || nutritionPlan) && (
          <MemberAiPlanWizard
            profile={memberProfile}
            defaultMode="BOTH"
            dailyQuota={{
              dailyLimit: aiSubscription.dailyLimit ?? 4,
              usedToday: aiSubscription.usedToday ?? 0,
              remainingToday:
                aiSubscription.remainingToday !== undefined
                  ? aiSubscription.remainingToday
                  : aiSubscription.dailyLimit ?? 4,
            }}
            onFeedback={onFeedback}
            onCancel={() => setShowAiWizard(false)}
            onGenerated={async () => {
              setShowAiWizard(false);
              await loadOverview();
              onPlanUpdated?.();
            }}
          />
        )}

      {/* Sub-Tabs (4 tabs when AI subscribed so member has direct Free AI Coach Chat!) */}
      <div
        className={`grid ${
          aiSubscription?.hasActiveSubscription ? "grid-cols-4" : "grid-cols-3"
        } gap-1.5 bg-white p-1.5 rounded-2xl border border-[#E1E5DF] text-xs font-bold shadow-subtle`}
      >
        <button
          type="button"
          onClick={() => setSubTab("workout")}
          className={`py-2 rounded-xl flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
            subTab === "workout"
              ? "bg-[#14181F] text-[#C6F24E] shadow-xs"
              : "text-[#5B6470] hover:text-[#14181F]"
          }`}
        >
          <Dumbbell className="h-3.5 w-3.5" />
          <span>التمرين</span>
        </button>
        <button
          type="button"
          onClick={() => setSubTab("nutrition")}
          className={`py-2 rounded-xl flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
            subTab === "nutrition"
              ? "bg-[#14181F] text-[#C6F24E] shadow-xs"
              : "text-[#5B6470] hover:text-[#14181F]"
          }`}
        >
          <Utensils className="h-3.5 w-3.5" />
          <span>التغذية</span>
        </button>
        <button
          type="button"
          onClick={() => setSubTab("progress")}
          className={`py-2 rounded-xl flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
            subTab === "progress"
              ? "bg-[#14181F] text-[#C6F24E] shadow-xs"
              : "text-[#5B6470] hover:text-[#14181F]"
          }`}
        >
          <TrendingUp className="h-3.5 w-3.5" />
          <span>تطوري</span>
        </button>
        {aiSubscription?.hasActiveSubscription && (
          <button
            type="button"
            onClick={() => setSubTab("ai_chat")}
            className={`py-2 rounded-xl flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
              subTab === "ai_chat"
                ? "bg-[#14181F] text-[#C6F24E] shadow-xs"
                : "text-[#5B6470] hover:text-[#14181F]"
            }`}
          >
            <Bot className="h-3.5 w-3.5" />
            <span>اسأل الـ AI</span>
          </button>
        )}
      </div>

      {/* Plan Source Switcher when member has BOTH Coach PT Plan AND AI Plan! */}
      {((subTab === "workout" && hasBothWorkouts) ||
        (subTab === "nutrition" && hasBothNutritions)) && (
        <div className="bg-white border border-[#E1E5DF] rounded-2xl p-2 flex items-center justify-between gap-2 text-xs">
          <span className="font-bold text-[#5B6470] px-2">مصدر الخطة المعروضة:</span>
          <div className="grid grid-cols-2 gap-1.5 bg-[#F2F4F1] p-1 rounded-xl font-black">
            <button
              type="button"
              onClick={() => {
                setPlanSource("coach");
                setSelectedDayIdx(0);
                setSelectedNutDayIdx(0);
              }}
              className={`px-3 py-1.5 rounded-lg cursor-pointer transition-all ${
                planSource === "coach"
                  ? "bg-[#14181F] text-[#C6F24E]"
                  : "text-[#5B6470] hover:text-[#14181F]"
              }`}
            >
              👨‍🏫 خطة الكابتن (PT)
            </button>
            <button
              type="button"
              onClick={() => {
                setPlanSource("ai");
                setSelectedDayIdx(0);
                setSelectedNutDayIdx(0);
              }}
              className={`px-3 py-1.5 rounded-lg cursor-pointer transition-all ${
                planSource === "ai"
                  ? "bg-[#14181F] text-[#C6F24E]"
                  : "text-[#5B6470] hover:text-[#14181F]"
              }`}
            >
              🤖 خطة الذكاء الاصطناعي
            </button>
          </div>
        </div>
      )}

      {/* ==================== SUBTAB 4: FREE AI COACH CHAT ==================== */}
      {subTab === "ai_chat" && aiSubscription?.hasActiveSubscription && (
        <MemberAiChat
          dailyQuota={{
            dailyLimit: aiSubscription.dailyLimit ?? 4,
            usedToday: aiSubscription.usedToday ?? 0,
            remainingToday:
              aiSubscription.remainingToday !== undefined
                ? aiSubscription.remainingToday
                : aiSubscription.dailyLimit ?? 4,
          }}
          onFeedback={onFeedback}
          onQuotaChange={(q) => {
            setOverview((prev: any) =>
              prev
                ? {
                    ...prev,
                    aiSubscription: {
                      ...prev.aiSubscription,
                      ...q,
                    },
                  }
                : prev
            );
          }}
        />
      )}

      {/* ==================== SUBTAB 1: WORKOUT PLAN & LIVE LOGGER ==================== */}
      {subTab === "workout" && (
        <div className="space-y-3">
          {!workoutPlan ? (
            renderNoPlanState("workout")
          ) : (
            <>
              {/* Workout Plan Header */}
              <div className="bg-[#14181F] text-white rounded-2xl p-4 space-y-2 shadow-sm">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <span className="text-[10px] font-bold text-[#C6F24E] block">
                      نظام التمرين النشط · كابتن {workoutPlan.coach?.name || "المدرب"}
                    </span>
                    <h3 className="text-base font-black mt-0.5">{workoutPlan.name}</h3>
                  </div>
                  <span className="px-2 py-0.5 rounded-full bg-white/15 text-[#C6F24E] text-[10px] font-bold shrink-0">
                    {workoutPlan.weeks} أسابيع
                  </span>
                </div>
                <div className="flex flex-wrap gap-1.5 text-[10px] text-white/80">
                  {workoutPlan.splitName && (
                    <span className="px-2 py-0.5 rounded-lg bg-white/10">
                      التقسيمة: {workoutPlan.splitName}
                    </span>
                  )}
                  {workoutPlan.phase && (
                    <span className="px-2 py-0.5 rounded-lg bg-white/10">
                      المرحلة: {workoutPlan.phase}
                    </span>
                  )}
                </div>
                {workoutPlan.notes && (
                  <p className="text-[11px] text-white/80 bg-white/10 p-2 rounded-xl leading-relaxed">
                    {workoutPlan.notes}
                  </p>
                )}
              </div>

              {/* Day Tabs */}
              <div className="flex gap-1.5 overflow-x-auto pb-1">
                {workoutPlan.days.map((d: any, idx: number) => (
                  <button
                    key={d.id}
                    type="button"
                    onClick={() => {
                      setSelectedDayIdx(idx);
                      setIsLogging(false);
                    }}
                    className={`px-3 py-2 rounded-xl text-xs font-bold whitespace-nowrap border transition-all cursor-pointer ${
                      selectedDayIdx === idx
                        ? "bg-[#14181F] text-[#C6F24E] border-[#14181F]"
                        : "bg-white text-[#5B6470] border-[#E1E5DF]"
                    }`}
                  >
                    {d.name}
                  </button>
                ))}
              </div>

              {/* Start / Active Logging Banner */}
              {activeDay && !isLogging && (
                <button
                  type="button"
                  onClick={startLoggingDay}
                  className="w-full py-3 px-4 rounded-2xl bg-[#C6F24E] hover:bg-[#b5e23d] text-[#14181F] font-black text-xs flex items-center justify-center gap-2 shadow-sm cursor-pointer transition-colors"
                >
                  <Play className="h-4 w-4 fill-[#14181F]" />
                  <span>ابدأ تسجيل تمرين {activeDay.name} (الأوزان والعدات)</span>
                </button>
              )}

              {/* VIEW MODE: Exercises List */}
              {activeDay && !isLogging && (
                <div className="space-y-2">
                  {activeDay.exercises.map((ex: any, idx: number) => {
                    const key = String(ex.exerciseName || "").trim().toLowerCase();
                    const prog = exerciseProgress[key];
                    const isOpen = expandedExId === ex.id;
                    const alts = Array.isArray(ex.alternatives) ? ex.alternatives : [];

                    return (
                      <div
                        key={ex.id}
                        className="bg-white border border-[#E1E5DF] rounded-2xl p-3.5 space-y-2 shadow-subtle"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <div className="text-xs font-black text-[#14181F]">
                              {idx + 1}. {ex.exerciseNameAr || ex.exerciseName}
                            </div>
                            {ex.exerciseNameAr && (
                              <span className="text-[10px] text-[#5B6470] block">
                                {ex.exerciseName}
                              </span>
                            )}
                          </div>
                          <span className="font-mono font-black text-xs px-2.5 py-1 rounded-xl bg-[#14181F] text-[#C6F24E] shrink-0">
                            {ex.sets} × {ex.repsMin}-{ex.repsMax}
                          </span>
                        </div>

                        <div className="flex flex-wrap gap-1.5 text-[10px] text-[#5B6470]">
                          {ex.targetMuscle && (
                            <span className="px-2 py-0.5 rounded-lg bg-[#F2F4F1] font-semibold text-[#14181F]">
                              {ex.targetMuscle}
                            </span>
                          )}
                          {ex.equipment && (
                            <span className="px-2 py-0.5 rounded-lg bg-[#F2F4F1]">
                              {ex.equipment}
                            </span>
                          )}
                          <span className="px-2 py-0.5 rounded-lg bg-[#F2F4F1] flex items-center gap-1">
                            <Clock className="h-3 w-3" /> راحة {ex.restSeconds}ث
                          </span>
                          {ex.rirTarget && (
                            <span className="px-2 py-0.5 rounded-lg bg-amber-50 text-amber-900 font-bold">
                              {ex.rirTarget}
                            </span>
                          )}
                        </div>

                        {/* Smart Overload Tip from previous logs */}
                        {prog?.recommendation && (
                          <div className="p-2 rounded-xl bg-emerald-50 border border-emerald-200 text-[10px] text-emerald-900 font-bold flex items-start gap-1.5">
                            <Sparkles className="h-3.5 w-3.5 text-emerald-600 shrink-0 mt-0.5" />
                            <span>
                              آخر وزن: {prog.latestMaxWeight} كجم × {prog.latestBestReps} ·{" "}
                              {prog.recommendation.reasonAr}
                            </span>
                          </div>
                        )}

                        {/* Exercise Demo Video (YouTube / Direct MP4 / External Link) */}
                        {ex.videoUrl &&
                          /^https?:\/\//i.test(String(ex.videoUrl).trim()) &&
                          (() => {
                            const url = String(ex.videoUrl).trim();
                            const embedUrl = getYouTubeEmbedUrl(url);
                            const directVideo = isDirectVideoFile(url);
                            const canEmbed = Boolean(embedUrl) || directVideo;
                            const isVideoOpen = openVideoExId === ex.id;
                            const platformLabel = getVideoPlatformLabel(url);

                            return (
                              <div className="space-y-2">
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  {canEmbed ? (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setOpenVideoExId(
                                          isVideoOpen ? null : ex.id
                                        )
                                      }
                                      className={`px-2.5 py-1.5 rounded-xl text-[11px] font-black flex items-center gap-1.5 transition-all cursor-pointer ${
                                        isVideoOpen
                                          ? "bg-red-600 text-white"
                                          : "bg-red-50 hover:bg-red-100 text-red-700 border border-red-200"
                                      }`}
                                    >
                                      <PlayCircle className="h-3.5 w-3.5" />
                                      <span>
                                        {isVideoOpen
                                          ? "إخفاء فيديو الشرح"
                                          : `شاهد فيديو شرح التمرين (${platformLabel})`}
                                      </span>
                                    </button>
                                  ) : (
                                    <a
                                      href={url}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="px-2.5 py-1.5 rounded-xl bg-red-50 hover:bg-red-100 text-red-700 border border-red-200 text-[11px] font-black inline-flex items-center gap-1.5 transition-colors"
                                    >
                                      <Video className="h-3.5 w-3.5" />
                                      <span>
                                        شاهد فيديو شرح التمرين ({platformLabel})
                                      </span>
                                      <ExternalLink className="h-3 w-3" />
                                    </a>
                                  )}
                                  {canEmbed && (
                                    <a
                                      href={url}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="px-2 py-1.5 rounded-xl bg-[#F8FAF6] hover:bg-[#F2F4F1] text-[#5B6470] border border-[#E1E5DF] text-[10px] font-bold inline-flex items-center gap-1"
                                    >
                                      <ExternalLink className="h-3 w-3" />
                                      <span>فتح الرابط</span>
                                    </a>
                                  )}
                                </div>

                                {isVideoOpen && embedUrl && (
                                  <div className="relative w-full aspect-video rounded-2xl overflow-hidden bg-black border border-[#E1E5DF]">
                                    <iframe
                                      src={embedUrl}
                                      title={ex.exerciseNameAr || ex.exerciseName}
                                      className="w-full h-full"
                                      allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                                      allowFullScreen
                                    />
                                  </div>
                                )}

                                {isVideoOpen && !embedUrl && directVideo && (
                                  <video
                                    controls
                                    playsInline
                                    src={url}
                                    className="w-full max-h-64 rounded-2xl bg-black border border-[#E1E5DF]"
                                  />
                                )}
                              </div>
                            );
                          })()}

                        {((ex.instructions && ex.instructions.length > 0) || alts.length > 0) && (
                          <button
                            type="button"
                            onClick={() => setExpandedExId(isOpen ? null : ex.id)}
                            className="text-[11px] font-bold text-[#5B6470] hover:text-[#14181F] flex items-center gap-1 cursor-pointer"
                          >
                            <Info className="h-3 w-3" />
                            <span>التعليمات والبدائل ({alts.length})</span>
                            {isOpen ? (
                              <ChevronUp className="h-3.5 w-3.5" />
                            ) : (
                              <ChevronDown className="h-3.5 w-3.5" />
                            )}
                          </button>
                        )}

                        {isOpen && (
                          <div className="pt-2 border-t border-[#E1E5DF] space-y-2 text-[11px]">
                            {ex.instructions && ex.instructions.length > 0 && (
                              <div className="space-y-1">
                                <b className="text-[#14181F] text-[10px] block">طريقة الأداء:</b>
                                {ex.instructions.map((ins: string, i: number) => (
                                  <p key={i} className="text-[#5B6470]">
                                    • {ins}
                                  </p>
                                ))}
                              </div>
                            )}
                            {alts.length > 0 && (
                              <div className="space-y-1">
                                <b className="text-[#14181F] text-[10px] block">
                                  بدائل التمرين (لو الجهاز مشغول):
                                </b>
                                <div className="flex flex-wrap gap-1.5">
                                  {alts.map((a: any, ai: number) => (
                                    <span
                                      key={ai}
                                      className="px-2 py-1 rounded-lg bg-[#F8FAF6] border border-[#E1E5DF] text-[10px] font-semibold text-[#14181F]"
                                    >
                                      {a.nameAr || a.name}
                                      {a.equipment ? ` (${a.equipment})` : ""}
                                      {a.notes ? ` — ${a.notes}` : ""}
                                    </span>
                                  ))}
                                </div>
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}

              {/* INTERACTIVE WORKOUT LOGGING MODE */}
              {activeDay && isLogging && (
                <div className="space-y-3">
                  <div className="p-3 rounded-2xl bg-amber-50 border border-amber-300 text-amber-950 text-xs flex items-center justify-between">
                    <span className="font-black">جاري تسجيل: {activeDay.name}</span>
                    <button
                      type="button"
                      onClick={() => setIsLogging(false)}
                      className="text-[11px] font-bold text-red-700 hover:underline cursor-pointer"
                    >
                      إلغاء
                    </button>
                  </div>

                  {logExercises.map((ex, exIdx) => (
                    <div
                      key={ex.workoutDayExerciseId}
                      className="bg-white border border-[#14181F]/20 rounded-2xl p-3 space-y-2 shadow-xs"
                    >
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <b className="text-xs font-black text-[#14181F]">
                          {exIdx + 1}. {ex.exerciseNameAr || ex.exerciseName}
                        </b>
                        <div className="flex items-center gap-1.5">
                          {ex.videoUrl &&
                            /^https?:\/\//i.test(ex.videoUrl.trim()) && (
                              <a
                                href={ex.videoUrl.trim()}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="text-[10px] font-black px-2 py-1 rounded-lg bg-red-50 hover:bg-red-100 text-red-700 border border-red-200 inline-flex items-center gap-1"
                                title="مشاهدة فيديو شرح الأداء الصحيح"
                              >
                                <Video className="h-3 w-3" />
                                <span>فيديو الشرح</span>
                              </a>
                            )}
                          <button
                            type="button"
                            onClick={() => addSetToExercise(exIdx)}
                            className="text-[10px] font-bold px-2 py-1 rounded-lg bg-[#F2F4F1] hover:bg-[#14181F] hover:text-[#C6F24E] flex items-center gap-1 cursor-pointer"
                          >
                            <Plus className="h-3 w-3" />
                            <span>مجموعة</span>
                          </button>
                        </div>
                      </div>

                      <div className="grid grid-cols-12 gap-1.5 text-[10px] font-bold text-[#5B6470] text-center">
                        <span className="col-span-2">المجموعة</span>
                        <span className="col-span-4">الوزن (كجم)</span>
                        <span className="col-span-3">العدات</span>
                        <span className="col-span-2">RIR</span>
                        <span className="col-span-1"></span>
                      </div>

                      {ex.sets.map((s, sIdx) => (
                        <div
                          key={sIdx}
                          className="grid grid-cols-12 gap-1.5 items-center text-xs"
                        >
                          <span className="col-span-2 text-center font-mono font-bold text-[#14181F] bg-[#F2F4F1] py-1.5 rounded-lg">
                            #{s.setNumber}
                          </span>
                          <input
                            type="number"
                            step="0.5"
                            min="0"
                            value={s.weight}
                            onChange={(e) =>
                              updateSetField(exIdx, sIdx, "weight", e.target.value)
                            }
                            placeholder="كجم"
                            className="col-span-4 px-2 py-1.5 bg-[#F8FAF6] border border-[#E1E5DF] rounded-lg text-center font-mono font-bold focus:outline-none focus:border-[#14181F]"
                          />
                          <input
                            type="number"
                            min="0"
                            value={s.reps}
                            onChange={(e) =>
                              updateSetField(exIdx, sIdx, "reps", e.target.value)
                            }
                            placeholder="عدات"
                            className="col-span-3 px-2 py-1.5 bg-[#F8FAF6] border border-[#E1E5DF] rounded-lg text-center font-mono font-bold focus:outline-none focus:border-[#14181F]"
                          />
                          <input
                            type="number"
                            min="0"
                            max="10"
                            value={s.rir}
                            onChange={(e) =>
                              updateSetField(exIdx, sIdx, "rir", e.target.value)
                            }
                            placeholder="RIR"
                            className="col-span-2 px-1 py-1.5 bg-[#F8FAF6] border border-[#E1E5DF] rounded-lg text-center font-mono focus:outline-none focus:border-[#14181F]"
                          />
                          <button
                            type="button"
                            disabled={ex.sets.length <= 1}
                            onClick={() => removeSetFromExercise(exIdx, sIdx)}
                            className="col-span-1 flex items-center justify-center text-red-500 disabled:opacity-20 cursor-pointer"
                            title="حذف المجموعة"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      ))}
                    </div>
                  ))}

                  <input
                    type="text"
                    value={logNotes}
                    onChange={(e) => setLogNotes(e.target.value)}
                    placeholder="ملاحظات التمرين للكابتن (اختياري)..."
                    className="w-full px-3 py-2.5 bg-white border border-[#E1E5DF] rounded-xl text-xs focus:outline-none focus:border-[#14181F]"
                  />

                  <button
                    type="button"
                    disabled={savingLog}
                    onClick={handleSaveWorkoutLog}
                    className="w-full py-3 rounded-2xl bg-[#14181F] hover:bg-black disabled:opacity-50 text-[#C6F24E] font-black text-xs flex items-center justify-center gap-2 shadow-md cursor-pointer"
                  >
                    {savingLog ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <CheckCircle2 className="h-4 w-4" />
                    )}
                    <span>إنهاء وحفظ التمرين وإرسال الأرقام للكابتن</span>
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      )}

      {/* ==================== SUBTAB 2: NUTRITION PLAN ==================== */}
      {subTab === "nutrition" && (
        <div className="space-y-3">
          {!nutritionPlan ? (
            renderNoPlanState("nutrition")
          ) : (
            <>
              <div className="bg-emerald-900 text-white rounded-2xl p-4 space-y-2.5 shadow-sm">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <span className="text-[10px] font-bold text-[#C6F24E] block">
                      نظام التغذية النشط · كابتن {nutritionPlan.coach?.name || "المدرب"}
                    </span>
                    <h3 className="text-base font-black mt-0.5">{nutritionPlan.name}</h3>
                  </div>
                  <span
                    dir="ltr"
                    className="px-2.5 py-1 rounded-full bg-white/15 text-[#C6F24E] text-xs font-black inline-flex items-center gap-1 shrink-0"
                  >
                    <Flame className="h-3.5 w-3.5" />
                    <span>{nutritionPlan.dailyCalories} kcal</span>
                  </span>
                </div>

                <div className="grid grid-cols-3 gap-2 text-center text-xs">
                  <div className="p-2 rounded-xl bg-white/10">
                    <span className="text-[10px] text-white/75 block">بروتين</span>
                    <b className="font-mono font-black">{nutritionPlan.dailyProtein}g</b>
                  </div>
                  <div className="p-2 rounded-xl bg-white/10">
                    <span className="text-[10px] text-white/75 block">كارب</span>
                    <b className="font-mono font-black">{nutritionPlan.dailyCarbs}g</b>
                  </div>
                  <div className="p-2 rounded-xl bg-white/10">
                    <span className="text-[10px] text-white/75 block">دهون</span>
                    <b className="font-mono font-black">{nutritionPlan.dailyFat}g</b>
                  </div>
                </div>

                {nutritionPlan.notes && (
                  <p className="text-[11px] text-white/85 bg-white/10 p-2 rounded-xl leading-relaxed">
                    {nutritionPlan.notes}
                  </p>
                )}
              </div>

              {nutritionPlan.days.length > 1 && (
                <div className="flex gap-1.5 overflow-x-auto pb-1">
                  {nutritionPlan.days.map((d: any, idx: number) => (
                    <button
                      key={d.id}
                      type="button"
                      onClick={() => setSelectedNutDayIdx(idx)}
                      className={`px-3 py-2 rounded-xl text-xs font-bold whitespace-nowrap border cursor-pointer ${
                        selectedNutDayIdx === idx
                          ? "bg-emerald-700 text-white border-emerald-700"
                          : "bg-white text-[#5B6470] border-[#E1E5DF]"
                      }`}
                    >
                      {d.name}
                    </button>
                  ))}
                </div>
              )}

              {activeNutDay && (
                <div className="space-y-2.5">
                  {activeNutDay.meals.map((meal: any) => {
                    const mealCals = (meal.foods || []).reduce(
                      (s: number, f: any) => s + (f.calories || 0),
                      0
                    );
                    const mealP = (meal.foods || []).reduce(
                      (s: number, f: any) => s + (f.protein || 0),
                      0
                    );
                    const mealC = (meal.foods || []).reduce(
                      (s: number, f: any) => s + (f.carbs || 0),
                      0
                    );
                    const mealF = (meal.foods || []).reduce(
                      (s: number, f: any) => s + (f.fat || 0),
                      0
                    );

                    return (
                      <div
                        key={meal.id}
                        className="bg-white border border-[#E1E5DF] rounded-2xl p-3.5 space-y-2 shadow-subtle"
                      >
                        <div className="flex items-center justify-between gap-2 flex-wrap pb-1.5 border-b border-[#E1E5DF]">
                          <div>
                            <b className="text-xs font-black text-[#14181F] block">
                              {meal.name}
                            </b>
                            {meal.time && (
                              <span className="text-[10px] text-[#5B6470] font-mono">
                                ⏰ {meal.time}
                              </span>
                            )}
                          </div>
                          <span
                            dir="ltr"
                            className="text-[10px] font-bold px-2 py-0.5 rounded-lg bg-emerald-50 text-emerald-900 font-mono"
                          >
                            {Math.round(mealCals)} kcal · P:{Math.round(mealP)}g · C:{Math.round(mealC)}g · F:{Math.round(mealF)}g
                          </span>
                        </div>

                        <div className="space-y-2">
                          {meal.foods.map((food: any) => {
                            const alts = Array.isArray(food.alternatives)
                              ? food.alternatives
                              : [];
                            const isOpen = expandedFoodId === food.id;
                            return (
                              <div
                                key={food.id}
                                className="p-2.5 rounded-xl bg-[#F8FAF6] border border-[#E1E5DF] text-xs space-y-1.5"
                              >
                                <div className="flex items-start justify-between gap-2">
                                  <div className="min-w-0">
                                    <b className="text-[#14181F] font-bold block">
                                      {food.foodNameAr || food.foodName}
                                    </b>
                                    {food.notes && (
                                      <span className="text-[10px] font-semibold text-emerald-800 block mt-0.5">
                                        📌 {food.notes}
                                      </span>
                                    )}
                                  </div>
                                  <span
                                    dir="ltr"
                                    className="font-mono font-black text-[11px] px-2 py-0.5 rounded-lg bg-[#14181F] text-[#C6F24E] shrink-0"
                                  >
                                    {food.quantity} {food.unit}
                                  </span>
                                </div>
                                <div className="flex items-center justify-between gap-2 text-[10px] text-[#5B6470] font-mono">
                                  <span dir="ltr">
                                    {Math.round(food.calories)} kcal · P:{Math.round(food.protein)}g · C:{Math.round(food.carbs)}g · F:{Math.round(food.fat)}g
                                  </span>
                                  {alts.length > 0 && (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setExpandedFoodId(isOpen ? null : food.id)
                                      }
                                      className="font-sans font-bold text-emerald-700 hover:underline cursor-pointer"
                                    >
                                      بدائل ({alts.length})
                                    </button>
                                  )}
                                </div>
                                {isOpen && alts.length > 0 && (
                                  <div className="pt-1.5 mt-1 border-t border-[#E1E5DF] space-y-1">
                                    <span className="text-[10px] font-bold text-emerald-800 block">
                                      🔄 بدائل مكافئة بالجرام (بدل {food.quantity} {food.unit} {food.foodNameAr || food.foodName}):
                                    </span>
                                    <div className="space-y-1">
                                      {alts.map((a: any, ai: number) => (
                                        <div
                                          key={ai}
                                          className="px-2 py-1 rounded-lg bg-white border border-emerald-200 text-[10px] flex items-center justify-between gap-2"
                                        >
                                          <span className="font-bold text-emerald-950">
                                            • {a.nameAr || a.name}{" "}
                                            <span dir="ltr" className="inline-block font-mono text-emerald-800">
                                              ({a.quantity} {a.unit || "g"})
                                            </span>
                                          </span>
                                          {(a.calories !== undefined || a.protein !== undefined) && (
                                            <span dir="ltr" className="font-mono text-[9px] text-[#5B6470] shrink-0">
                                              {a.calories !== undefined ? `${Math.round(a.calories)} kcal` : ""}
                                              {a.protein !== undefined ? ` · P:${Math.round(a.protein)}g` : ""}
                                              {a.carbs !== undefined ? ` · C:${Math.round(a.carbs)}g` : ""}
                                              {a.fat !== undefined ? ` · F:${Math.round(a.fat)}g` : ""}
                                            </span>
                                          )}
                                        </div>
                                      ))}
                                    </div>
                                  </div>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </>
          )}
        </div>
      )}

      {/* ==================== SUBTAB 3: PROGRESS, WEIGHT & LOGS ==================== */}
      {subTab === "progress" && (
        <div className="space-y-3">
          {/* Quick Body Weight Form */}
          <form
            onSubmit={handleSaveWeight}
            className="bg-white border border-[#E1E5DF] rounded-2xl p-3.5 space-y-2.5 shadow-subtle"
          >
            <div className="flex items-center justify-between">
              <b className="text-xs font-black text-[#14181F] flex items-center gap-1.5">
                <Scale className="h-4 w-4 text-[#14181F]" />
                <span>تسجيل الوزن والقياسات اليوم</span>
              </b>
              {weightSummary && (
                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-[#F2F4F1] text-[#14181F]">
                  الحالي: {weightSummary.currentWeight} كجم ({weightSummary.weightChange > 0 ? "+" : ""}
                  {weightSummary.weightChange} كجم)
                </span>
              )}
            </div>

            <div className="grid grid-cols-3 gap-2">
              <div>
                <label className="text-[10px] text-[#5B6470] block mb-0.5 font-bold">
                  الوزن (كجم) *
                </label>
                <input
                  type="number"
                  step="0.1"
                  required
                  value={weightStr}
                  onChange={(e) => setWeightStr(e.target.value)}
                  placeholder="78.5"
                  className="w-full px-2.5 py-2 bg-[#F8FAF6] border border-[#E1E5DF] rounded-xl text-xs font-mono font-bold focus:outline-none focus:border-[#14181F]"
                />
              </div>
              <div>
                <label className="text-[10px] text-[#5B6470] block mb-0.5 font-bold">
                  عضلات SMM
                </label>
                <input
                  type="number"
                  step="0.1"
                  value={smmStr}
                  onChange={(e) => setSmmStr(e.target.value)}
                  placeholder="اختياري"
                  className="w-full px-2.5 py-2 bg-[#F8FAF6] border border-[#E1E5DF] rounded-xl text-xs font-mono focus:outline-none focus:border-[#14181F]"
                />
              </div>
              <div>
                <label className="text-[10px] text-[#5B6470] block mb-0.5 font-bold">
                  دهون PBF %
                </label>
                <input
                  type="number"
                  step="0.1"
                  value={pbfStr}
                  onChange={(e) => setPbfStr(e.target.value)}
                  placeholder="اختياري"
                  className="w-full px-2.5 py-2 bg-[#F8FAF6] border border-[#E1E5DF] rounded-xl text-xs font-mono focus:outline-none focus:border-[#14181F]"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={savingWeight}
              className="w-full py-2 rounded-xl bg-[#14181F] text-[#C6F24E] font-bold text-xs cursor-pointer disabled:opacity-50"
            >
              {savingWeight ? "جاري الحفظ..." : "حفظ الوزن وإبلاغ الكابتن"}
            </button>
          </form>

          {/* 1RM & Overload PRs */}
          {progressEntries.length > 0 && (
            <div className="bg-white border border-[#E1E5DF] rounded-2xl p-3.5 space-y-2">
              <b className="text-xs font-black text-[#14181F] block">
                أرقامك القياسية والتطور (1RM)
              </b>
              <div className="space-y-1.5">
                {progressEntries.slice(0, 8).map((ep: any) => (
                  <div
                    key={ep.exerciseName}
                    className="p-2.5 rounded-xl bg-[#F8FAF6] border border-[#E1E5DF] text-xs flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <b className="text-[#14181F] block truncate">{ep.exerciseName}</b>
                      <span className="text-[10px] text-[#5B6470]">
                        أفضل مجموعة: {ep.latestMaxWeight} كجم × {ep.latestBestReps} · 1RM: <b>{ep.oneRepMax} كجم</b>
                      </span>
                    </div>
                    {ep.volumeDiff !== null && (
                      <span
                        className={`text-[10px] font-mono font-bold px-2 py-0.5 rounded-full shrink-0 ${
                          ep.volumeDiff >= 0
                            ? "bg-emerald-100 text-emerald-800"
                            : "bg-red-100 text-red-800"
                        }`}
                      >
                        {ep.volumeDiff >= 0 ? `+${ep.volumeDiff}` : ep.volumeDiff} kg
                      </span>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Logged Workouts History */}
          <div className="bg-white border border-[#E1E5DF] rounded-2xl p-3.5 space-y-2">
            <b className="text-xs font-black text-[#14181F] block">
              سجل تمارينك السابقة ({workoutLogs.length})
            </b>
            {workoutLogs.length === 0 ? (
              <p className="text-xs text-[#5B6470] text-center py-4">
                لم تسجل أي تمرين بعد — ابدأ من تبويب «التمرين» لتسجيل أوزانك.
              </p>
            ) : (
              <div className="space-y-2">
                {workoutLogs.slice(0, 10).map((sess: any) => (
                  <div
                    key={sess.id}
                    className="p-2.5 rounded-xl bg-[#F8FAF6] border border-[#E1E5DF] text-xs space-y-1"
                  >
                    <div className="flex items-center justify-between">
                      <b className="text-[#14181F]">{sess.dayName}</b>
                      <span className="text-[10px] font-mono font-bold text-emerald-800 bg-emerald-50 px-2 py-0.5 rounded-lg">
                        حمل: {(sess.totalVolume || 0).toLocaleString()} كجم
                      </span>
                    </div>
                    <span className="text-[10px] text-[#5B6470] block">
                      {new Date(sess.startedAt).toLocaleDateString("ar-EG")} ·{" "}
                      {sess.exercises?.length || 0} تمارين
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Body Weight History */}
          {bodyWeightLogs.length > 0 && (
            <div className="bg-white border border-[#E1E5DF] rounded-2xl p-3.5 space-y-1.5">
              <b className="text-xs font-black text-[#14181F] block">
                سجل قياسات الوزن ({bodyWeightLogs.length})
              </b>
              <div className="space-y-1">
                {bodyWeightLogs.slice(0, 8).map((bw: any) => (
                  <div
                    key={bw.id}
                    className="flex items-center justify-between text-[11px] py-1 border-b border-[#E1E5DF]/60 last:border-none"
                  >
                    <span className="text-[#5B6470]">
                      {new Date(bw.loggedAt).toLocaleDateString("ar-EG")}
                    </span>
                    <span className="font-mono font-bold text-[#14181F]">
                      {bw.weight} كجم
                      {bw.pbf ? ` · دهون ${bw.pbf}%` : ""}
                      {bw.smm ? ` · عضل ${bw.smm}` : ""}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
