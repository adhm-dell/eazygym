"use client";

import React, { useState, useMemo } from "react";
import { SearchableSelect } from "@gym/ui";
import {
  Sparkles,
  Loader2,
  CheckCircle2,
  AlertCircle,
  Dumbbell,
  Utensils,
  Plus,
  X,
  User,
  Flame,
  ShieldAlert,
} from "lucide-react";
import { memberApi } from "../lib/api";

export interface MemberProfileForAi {
  weightKg: number | null;
  heightCm: number | null;
  age: number | null;
  gender: "MALE" | "FEMALE" | null;
  goals: string | null;
  injuries: string | null;
  medicalConditions: string | null;
  previousGymExperience: string | null;
  aiPreferences?: Record<string, any>;
}

interface MemberAiPlanWizardProps {
  profile?: MemberProfileForAi | null;
  defaultMode?: "BOTH" | "WORKOUT" | "NUTRITION";
  dailyQuota?: {
    dailyLimit: number;
    usedToday: number;
    remainingToday: number | null;
  } | null;
  onGenerated: () => Promise<void> | void;
  onFeedback?: (msg: string, isError?: boolean) => void;
  onCancel?: () => void;
}

const GOAL_OPTIONS = [
  { id: "BULK" as const, label: "تضخيم وبناء عضل", icon: "💪" },
  { id: "CUT" as const, label: "تنشيف وحرق دهون", icon: "🔥" },
  { id: "RECOMP" as const, label: "حرق دهون + عضل", icon: "⚡" },
  { id: "STRENGTH" as const, label: "قوة بدنية وأوزان", icon: "🏋️" },
  { id: "ENDURANCE" as const, label: "لياقة وتحمل", icon: "🏃" },
  { id: "MAINTAIN" as const, label: "الحفاظ على الوزن", icon: "⚖️" },
];

const SUGGESTED_FAVORITE_FOODS = [
  "صدور فراخ",
  "لحم أحمر قليل الدهون",
  "سمك / تونة",
  "بيض",
  "جبنة قريش",
  "شوفان",
  "أرز أبيض / بسمتي",
  "بطاطا / بطاطس",
  "مكرونة",
  "فول / عدس",
  "زبادي يوناني",
  "موز / تفاح",
  "مكسرات / زبدة فول سوداني",
  "واي بروتين",
];

const SUGGESTED_DISLIKED_FOODS = [
  "سمك / مأكولات بحرية",
  "تونة",
  "جبنة قريش",
  "شوفان",
  "بيض",
  "لحم أحمر",
  "ألبان / لاكتوز",
  "بروكلي / خضار سوتيه",
  "كبدة",
];

export function MemberAiPlanWizard({
  profile,
  defaultMode = "BOTH",
  dailyQuota = null,
  onGenerated,
  onFeedback,
  onCancel,
}: MemberAiPlanWizardProps) {
  const isLimitReached =
    Boolean(dailyQuota && dailyQuota.dailyLimit > 0 && (dailyQuota.remainingToday ?? 0) <= 0);
  const prefs = profile?.aiPreferences || {};

  const [mode, setMode] = useState<"BOTH" | "WORKOUT" | "NUTRITION">(defaultMode);
  const [goal, setGoal] = useState<
    "BULK" | "CUT" | "RECOMP" | "STRENGTH" | "ENDURANCE" | "MAINTAIN"
  >((prefs.goal as any) || "RECOMP");
  const [weightKg, setWeightKg] = useState<string>(
    profile?.weightKg ? String(profile.weightKg) : ""
  );
  const [heightCm, setHeightCm] = useState<string>(
    profile?.heightCm ? String(profile.heightCm) : ""
  );
  const [age, setAge] = useState<string>(
    profile?.age ? String(profile.age) : ""
  );
  const [gender, setGender] = useState<string>(profile?.gender || "");
  const [fitnessLevel, setFitnessLevel] = useState<
    "BEGINNER" | "INTERMEDIATE" | "ADVANCED"
  >((prefs.fitnessLevel as any) || "INTERMEDIATE");
  const [trainingDaysPerWeek, setTrainingDaysPerWeek] = useState<string>(
    String(prefs.trainingDaysPerWeek || 4)
  );
  const [workoutPlace, setWorkoutPlace] = useState<"GYM" | "HOME">(
    prefs.workoutPlace === "HOME" ? "HOME" : "GYM"
  );
  const [trainingStyle, setTrainingStyle] = useState<string>(
    prefs.trainingStyle || ""
  );
  const [preferredMealsCount, setPreferredMealsCount] = useState<string>(
    String(prefs.preferredMealsCount || 4)
  );
  const [favoriteFoods, setFavoriteFoods] = useState<string[]>(
    Array.isArray(prefs.favoriteFoods) ? prefs.favoriteFoods : []
  );
  const [customFavFood, setCustomFavFood] = useState("");
  const [dislikedFoods, setDislikedFoods] = useState<string[]>(
    Array.isArray(prefs.dislikedFoods) ? prefs.dislikedFoods : []
  );
  const [customDislikedFood, setCustomDislikedFood] = useState("");
  const [allergies, setAllergies] = useState<string>(prefs.allergies || "");
  const [injuries, setInjuries] = useState<string>(profile?.injuries || "");
  const [medicalConditions, setMedicalConditions] = useState<string>(
    profile?.medicalConditions || ""
  );
  const [extraNotes, setExtraNotes] = useState<string>(prefs.extraNotes || "");

  const [generating, setGenerating] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Strict validation of required details so member NEVER wastes a daily AI message!
  const missingFields = useMemo(() => {
    const missing: string[] = [];
    const w = parseFloat(weightKg);
    const h = parseFloat(heightCm);
    const a = parseInt(age, 10);
    if (!weightKg.trim() || Number.isNaN(w) || w < 25 || w > 300) {
      missing.push("الوزن الحالي (25 - 300 كجم)");
    }
    if (!heightCm.trim() || Number.isNaN(h) || h < 100 || h > 250) {
      missing.push("الطول (100 - 250 سم)");
    }
    if (!age.trim() || Number.isNaN(a) || a < 12 || a > 95) {
      missing.push("العمر (12 - 95 سنة)");
    }
    if (!gender) {
      missing.push("النوع (ذكر / أنثى)");
    }
    if (mode !== "WORKOUT" && favoriteFoods.length === 0) {
      missing.push("اختيار أكلة مفضلة واحدة على الأقل");
    }
    return missing;
  }, [weightKg, heightCm, age, gender, mode, favoriteFoods]);

  const isProfileComplete = missingFields.length === 0;

  const toggleChip = (
    item: string,
    list: string[],
    setter: React.Dispatch<React.SetStateAction<string[]>>
  ) => {
    setter(list.includes(item) ? list.filter((x) => x !== item) : [...list, item]);
  };

  const addCustomItem = (
    val: string,
    list: string[],
    setter: React.Dispatch<React.SetStateAction<string[]>>,
    clearInput: () => void
  ) => {
    const trimmed = val.trim();
    if (!trimmed) return;
    if (!list.includes(trimmed)) {
      setter([...list, trimmed]);
    }
    clearInput();
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    const parsedWeight = parseFloat(weightKg);
    const parsedHeight = parseFloat(heightCm);
    const parsedAge = parseInt(age, 10);

    if (!parsedWeight || parsedWeight < 25 || parsedWeight > 300) {
      setErrorMsg("يرجى إدخال وزنك الحالي بشكل صحيح (بالكيلوجرام)");
      return;
    }
    if (!parsedHeight || parsedHeight < 100 || parsedHeight > 250) {
      setErrorMsg("يرجى إدخال طولك بشكل صحيح (بالسنتيمتر)");
      return;
    }
    if (!parsedAge || parsedAge < 12 || parsedAge > 95) {
      setErrorMsg("يرجى إدخال عمرك بشكل صحيح");
      return;
    }
    if (!gender) {
      setErrorMsg("يرجى تحديد النوع (ذكر / أنثى) لحساب السعرات بدقة");
      return;
    }

    setGenerating(true);
    try {
      await memberApi.generateMyAiPlan({
        mode,
        goal,
        weightKg: parsedWeight,
        heightCm: parsedHeight,
        age: parsedAge,
        gender: gender as "MALE" | "FEMALE",
        fitnessLevel,
        trainingDaysPerWeek: parseInt(trainingDaysPerWeek, 10) || 4,
        workoutPlace,
        trainingStyle: trainingStyle.trim() || null,
        preferredMealsCount: parseInt(preferredMealsCount, 10) || 4,
        favoriteFoods,
        dislikedFoods,
        allergies: allergies.trim() || null,
        injuries: injuries.trim() || null,
        medicalConditions: medicalConditions.trim() || null,
        extraNotes: extraNotes.trim() || null,
      });

      onFeedback?.(
        "عاش! تم تصميم وتفعيل نظامك الذكي بالذكاء الاصطناعي بنجاح بناءً على بياناتك وتفضيلاتك 🤖🔥"
      );
      await onGenerated();
    } catch (err: any) {
      const msg =
        err?.response?.message ||
        err?.message ||
        "تعذر توليد الخطة الآن، يرجى المحاولة مرة أخرى.";
      setErrorMsg(msg);
      onFeedback?.(msg, true);
    } finally {
      setGenerating(false);
    }
  };

  return (
    <form
      onSubmit={handleSubmit}
      className="bg-white border border-[#E1E5DF] rounded-3xl overflow-hidden shadow-sm text-start"
    >
      {/* Header */}
      <div className="p-5 bg-[#14181F] text-white flex items-start justify-between gap-3">
        <div className="space-y-1">
          <div className="flex items-center gap-2 flex-wrap">
            <div className="inline-flex items-center gap-1.5 text-[11px] font-black text-[#C6F24E]">
              <Sparkles className="h-3.5 w-3.5" />
              <span>مصمم الخطط الذكي (AI Coach)</span>
            </div>
            {dailyQuota && dailyQuota.dailyLimit > 0 && (
              <span
                className={`px-2.5 py-0.5 rounded-full text-[10px] font-black font-mono ${
                  isLimitReached
                    ? "bg-red-500/20 text-red-200 border border-red-400/40"
                    : "bg-[#C6F24E]/20 text-[#C6F24E] border border-[#C6F24E]/30"
                }`}
              >
                المتبقي اليوم: {dailyQuota.remainingToday ?? 0} /{" "}
                {dailyQuota.dailyLimit} رسائل
              </span>
            )}
          </div>
          <h3 className="text-base font-black">
            استكمل بياناتك الناقصة لتوليد خطتك التلقائية
          </h3>
          <p className="text-[11px] text-white/75 leading-relaxed">
            أدخل بياناتك الجسدية وهدفك والأكلات التي تحبها ليقوم الذكاء الاصطناعي ببناء خطة مخصصة لك فوراً وحفظها في ملفك.
          </p>
        </div>
        {onCancel && (
          <button
            type="button"
            onClick={onCancel}
            className="p-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-white cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        )}
      </div>

      <div className="p-5 space-y-5">
        {isLimitReached && (
          <div className="p-3.5 rounded-2xl bg-red-50 border border-red-200 text-red-800 text-xs font-bold flex items-start gap-2">
            <AlertCircle className="h-4 w-4 text-red-600 shrink-0 mt-0.5" />
            <div>
              <b className="block font-black">وصلت للحد اليومي للاستخدام ({dailyQuota?.dailyLimit} رسائل / يوم)</b>
              <span className="text-[11px] font-semibold">
                لقد استخدمت كامل رصيدك اليومي لتوليد الخطط بالذكاء الاصطناعي. سيتجدد رصيدك تلقائياً غداً!
              </span>
            </div>
          </div>
        )}
        {/* Missing Fields Alert */}
        {missingFields.length > 0 && (
          <div className="p-3 rounded-2xl bg-amber-50 border border-amber-200 text-amber-950 text-xs flex items-start gap-2">
            <AlertCircle className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
            <div>
              <b className="block font-black">بيانات ناقصة في بروفايلك تحتاج استكمال:</b>
              <span className="text-[11px]">{missingFields.join(" · ")}</span>
            </div>
          </div>
        )}

        {/* 1. Plan Scope Selector */}
        <div className="space-y-2">
          <label className="text-xs font-black text-[#14181F] block">
            1. ما الذي تريد أن يصممه لك الذكاء الاصطناعي؟
          </label>
          <div className="grid grid-cols-3 gap-2 text-xs font-bold">
            {[
              { id: "BOTH" as const, label: "تمرين + تغذية", icon: Sparkles },
              { id: "WORKOUT" as const, label: "تمرين فقط", icon: Dumbbell },
              { id: "NUTRITION" as const, label: "تغذية فقط", icon: Utensils },
            ].map((item) => {
              const Icon = item.icon;
              const active = mode === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setMode(item.id)}
                  className={`py-2.5 px-2 rounded-xl border-2 flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                    active
                      ? "bg-[#14181F] text-[#C6F24E] border-[#14181F]"
                      : "bg-[#F8FAF6] text-[#5B6470] border-[#E1E5DF] hover:border-[#14181F]/40"
                  }`}
                >
                  <Icon className="h-3.5 w-3.5 shrink-0" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* 2. Body Profile Details */}
        <div className="p-4 rounded-2xl bg-[#F8FAF6] border border-[#E1E5DF] space-y-3">
          <div className="flex items-center gap-1.5 text-xs font-black text-[#14181F]">
            <User className="h-4 w-4 text-emerald-700" />
            <span>2. بياناتك الأساسية (مطلوبة لحساب السعرات والأحمال)</span>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
            <div className="space-y-1">
              <label className="font-bold text-[#14181F] block">
                الوزن (كجم) *
              </label>
              <input
                type="number"
                step="0.5"
                min="25"
                max="300"
                value={weightKg}
                onChange={(e) => setWeightKg(e.target.value)}
                placeholder="مثال: 78"
                className="w-full h-10 px-3 bg-white border border-[#E1E5DF] rounded-xl font-mono font-bold focus:outline-none focus:border-[#14181F]"
              />
            </div>

            <div className="space-y-1">
              <label className="font-bold text-[#14181F] block">
                الطول (سم) *
              </label>
              <input
                type="number"
                min="100"
                max="250"
                value={heightCm}
                onChange={(e) => setHeightCm(e.target.value)}
                placeholder="مثال: 178"
                className="w-full h-10 px-3 bg-white border border-[#E1E5DF] rounded-xl font-mono font-bold focus:outline-none focus:border-[#14181F]"
              />
            </div>

            <div className="space-y-1">
              <label className="font-bold text-[#14181F] block">العمر *</label>
              <input
                type="number"
                min="12"
                max="95"
                value={age}
                onChange={(e) => setAge(e.target.value)}
                placeholder="مثال: 26"
                className="w-full h-10 px-3 bg-white border border-[#E1E5DF] rounded-xl font-mono font-bold focus:outline-none focus:border-[#14181F]"
              />
            </div>

            <div className="space-y-1">
              <label className="font-bold text-[#14181F] block">النوع *</label>
              <SearchableSelect
                value={gender}
                onChange={(e) => setGender(e.target.value)}
                placeholder="اختر النوع..."
                className="w-full h-10 px-3 bg-white border border-[#E1E5DF] rounded-xl text-xs font-bold"
              >
                <option value="">-- اختر --</option>
                <option value="MALE">ذكر</option>
                <option value="FEMALE">أنثى</option>
              </SearchableSelect>
            </div>
          </div>
        </div>

        {/* 3. Goal Selection */}
        <div className="space-y-2">
          <label className="text-xs font-black text-[#14181F] flex items-center gap-1.5">
            <Flame className="h-4 w-4 text-orange-500" />
            <span>3. ما هو هدفك الرئيسي؟</span>
          </label>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
            {GOAL_OPTIONS.map((g) => (
              <button
                key={g.id}
                type="button"
                onClick={() => setGoal(g.id)}
                className={`p-2.5 rounded-xl border text-xs font-bold flex items-center gap-2 transition-all cursor-pointer text-start ${
                  goal === g.id
                    ? "bg-[#C6F24E] text-[#14181F] border-[#14181F] font-black shadow-xs"
                    : "bg-[#F8FAF6] text-[#14181F] border-[#E1E5DF] hover:border-[#14181F]/40"
                }`}
              >
                <span>{g.icon}</span>
                <span>{g.label}</span>
              </button>
            ))}
          </div>
        </div>

        {/* 4. Workout Preferences */}
        {mode !== "NUTRITION" && (
          <div className="p-4 rounded-2xl bg-[#F8FAF6] border border-[#E1E5DF] space-y-3">
            <div className="flex items-center gap-1.5 text-xs font-black text-[#14181F]">
              <Dumbbell className="h-4 w-4 text-[#14181F]" />
              <span>4. تفاصيل التمرين</span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
              <div className="space-y-1">
                <label className="font-bold text-[#14181F] block">
                  المستوى التدريبي
                </label>
                <SearchableSelect
                  value={fitnessLevel}
                  onChange={(e) => setFitnessLevel(e.target.value as any)}
                  className="w-full h-10 px-3 bg-white border border-[#E1E5DF] rounded-xl text-xs font-bold"
                >
                  <option value="BEGINNER">مبتدئ (أقل من 6 شهور)</option>
                  <option value="INTERMEDIATE">متوسط (6 شهور - سنتين)</option>
                  <option value="ADVANCED">متقدم (أكثر من سنتين)</option>
                </SearchableSelect>
              </div>

              <div className="space-y-1">
                <label className="font-bold text-[#14181F] block">
                  أيام التمرين أسبوعياً
                </label>
                <SearchableSelect
                  value={trainingDaysPerWeek}
                  onChange={(e) => setTrainingDaysPerWeek(e.target.value)}
                  className="w-full h-10 px-3 bg-white border border-[#E1E5DF] rounded-xl text-xs font-bold"
                >
                  <option value="3">3 أيام / أسبوع</option>
                  <option value="4">4 أيام / أسبوع</option>
                  <option value="5">5 أيام / أسبوع</option>
                  <option value="6">6 أيام / أسبوع</option>
                </SearchableSelect>
              </div>

              <div className="space-y-1">
                <label className="font-bold text-[#14181F] block">
                  مكان التمرين
                </label>
                <SearchableSelect
                  value={workoutPlace}
                  onChange={(e) => setWorkoutPlace(e.target.value as any)}
                  className="w-full h-10 px-3 bg-white border border-[#E1E5DF] rounded-xl text-xs font-bold"
                >
                  <option value="GYM">في الجيم (أجهزة وأوزان)</option>
                  <option value="HOME">في المنزل (وزن جسم / دمبل)</option>
                </SearchableSelect>
              </div>
            </div>

            <div className="space-y-1 text-xs">
              <label className="font-bold text-[#14181F] block">
                نظام أو أسلوب التمرين المفضل (اختياري)
              </label>
              <input
                type="text"
                value={trainingStyle}
                onChange={(e) => setTrainingStyle(e.target.value)}
                placeholder="مثال: Push Pull Legs أو Upper Lower أو Low Volume High Intensity..."
                className="w-full h-10 px-3 bg-white border border-[#E1E5DF] rounded-xl text-xs focus:outline-none focus:border-[#14181F]"
              />
            </div>
          </div>
        )}

        {/* 5. Nutrition & Food Preferences */}
        {mode !== "WORKOUT" && (
          <div className="p-4 rounded-2xl bg-[#F8FAF6] border border-[#E1E5DF] space-y-4">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-1.5 text-xs font-black text-[#14181F]">
                <Utensils className="h-4 w-4 text-emerald-700" />
                <span>5. تفضيلات الأكل والتغذية</span>
              </div>
              <div className="w-40">
                <SearchableSelect
                  value={preferredMealsCount}
                  onChange={(e) => setPreferredMealsCount(e.target.value)}
                  className="w-full h-9 px-2.5 bg-white border border-[#E1E5DF] rounded-xl text-xs font-bold"
                >
                  <option value="3">3 وجبات يومياً</option>
                  <option value="4">4 وجبات يومياً</option>
                  <option value="5">5 وجبات يومياً</option>
                  <option value="6">6 وجبات يومياً</option>
                </SearchableSelect>
              </div>
            </div>

            {/* Favorite Foods */}
            <div className="space-y-2">
              <label className="text-xs font-bold text-[#14181F] block">
                الأكلات اللي بتحبها (اختار أو أضف):
              </label>
              <div className="flex flex-wrap gap-1.5">
                {SUGGESTED_FAVORITE_FOODS.map((food) => {
                  const selected = favoriteFoods.includes(food);
                  return (
                    <button
                      key={food}
                      type="button"
                      onClick={() =>
                        toggleChip(food, favoriteFoods, setFavoriteFoods)
                      }
                      className={`px-2.5 py-1 rounded-full text-[11px] font-bold border transition-all cursor-pointer ${
                        selected
                          ? "bg-emerald-700 text-white border-emerald-700"
                          : "bg-white text-[#14181F] border-[#E1E5DF] hover:border-emerald-500"
                      }`}
                    >
                      {selected ? "✓ " : "+ "}
                      {food}
                    </button>
                  );
                })}
                {favoriteFoods
                  .filter((f) => !SUGGESTED_FAVORITE_FOODS.includes(f))
                  .map((food) => (
                    <button
                      key={food}
                      type="button"
                      onClick={() =>
                        toggleChip(food, favoriteFoods, setFavoriteFoods)
                      }
                      className="px-2.5 py-1 rounded-full text-[11px] font-bold bg-emerald-700 text-white border border-emerald-700 cursor-pointer"
                    >
                      ✓ {food} ×
                    </button>
                  ))}
              </div>
              <div className="flex gap-1.5">
                <input
                  type="text"
                  value={customFavFood}
                  onChange={(e) => setCustomFavFood(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      addCustomItem(
                        customFavFood,
                        favoriteFoods,
                        setFavoriteFoods,
                        () => setCustomFavFood("")
                      );
                    }
                  }}
                  placeholder="أضف أكلة مفضلة أخرى (مثال: جمبري، عيش بلدي...)"
                  className="flex-1 h-9 px-3 bg-white border border-[#E1E5DF] rounded-xl text-xs focus:outline-none focus:border-[#14181F]"
                />
                <button
                  type="button"
                  onClick={() =>
                    addCustomItem(
                      customFavFood,
                      favoriteFoods,
                      setFavoriteFoods,
                      () => setCustomFavFood("")
                    )
                  }
                  className="px-3 h-9 rounded-xl bg-[#14181F] text-[#C6F24E] text-xs font-bold flex items-center gap-1 cursor-pointer"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>إضافة</span>
                </button>
              </div>
            </div>

            {/* Disliked Foods */}
            <div className="space-y-2">
              <label className="text-xs font-bold text-[#14181F] block">
                أكلات مش بتحبها (نستبعدها من النظام):
              </label>
              <div className="flex flex-wrap gap-1.5">
                {SUGGESTED_DISLIKED_FOODS.map((food) => {
                  const selected = dislikedFoods.includes(food);
                  return (
                    <button
                      key={food}
                      type="button"
                      onClick={() =>
                        toggleChip(food, dislikedFoods, setDislikedFoods)
                      }
                      className={`px-2.5 py-1 rounded-full text-[11px] font-bold border transition-all cursor-pointer ${
                        selected
                          ? "bg-red-600 text-white border-red-600"
                          : "bg-white text-[#5B6470] border-[#E1E5DF] hover:border-red-400"
                      }`}
                    >
                      {selected ? "✕ " : ""}
                      {food}
                    </button>
                  );
                })}
                {dislikedFoods
                  .filter((f) => !SUGGESTED_DISLIKED_FOODS.includes(f))
                  .map((food) => (
                    <button
                      key={food}
                      type="button"
                      onClick={() =>
                        toggleChip(food, dislikedFoods, setDislikedFoods)
                      }
                      className="px-2.5 py-1 rounded-full text-[11px] font-bold bg-red-600 text-white border border-red-600 cursor-pointer"
                    >
                      ✕ {food}
                    </button>
                  ))}
              </div>
              <div className="flex gap-1.5">
                <input
                  type="text"
                  value={customDislikedFood}
                  onChange={(e) => setCustomDislikedFood(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      addCustomItem(
                        customDislikedFood,
                        dislikedFoods,
                        setDislikedFoods,
                        () => setCustomDislikedFood("")
                      );
                    }
                  }}
                  placeholder="أضف أكلة لا تحبها لاستبعادها..."
                  className="flex-1 h-9 px-3 bg-white border border-[#E1E5DF] rounded-xl text-xs focus:outline-none focus:border-[#14181F]"
                />
                <button
                  type="button"
                  onClick={() =>
                    addCustomItem(
                      customDislikedFood,
                      dislikedFoods,
                      setDislikedFoods,
                      () => setCustomDislikedFood("")
                    )
                  }
                  className="px-3 h-9 rounded-xl bg-white border border-[#E1E5DF] hover:border-red-400 text-[#14181F] text-xs font-bold flex items-center gap-1 cursor-pointer"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>استبعاد</span>
                </button>
              </div>
            </div>

            <div className="space-y-1 text-xs">
              <label className="font-bold text-[#14181F] block">
                حساسية غذائية (اختياري)
              </label>
              <input
                type="text"
                value={allergies}
                onChange={(e) => setAllergies(e.target.value)}
                placeholder="مثال: حساسية ألبان، مكسرات، جلوتين..."
                className="w-full h-9 px-3 bg-white border border-[#E1E5DF] rounded-xl text-xs focus:outline-none focus:border-[#14181F]"
              />
            </div>
          </div>
        )}

        {/* 6. Injuries & Health Notes */}
        <div className="p-4 rounded-2xl bg-[#F8FAF6] border border-[#E1E5DF] space-y-3 text-xs">
          <div className="flex items-center gap-1.5 font-black text-[#14181F]">
            <ShieldAlert className="h-4 w-4 text-amber-600" />
            <span>6. إصابات أو ملاحظات صحية (اختياري)</span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <input
              type="text"
              value={injuries}
              onChange={(e) => setInjuries(e.target.value)}
              placeholder="إصابات (مثال: ألم أسفل الظهر، الكتف الأيمن...)"
              className="w-full h-10 px-3 bg-white border border-[#E1E5DF] rounded-xl text-xs focus:outline-none focus:border-[#14181F]"
            />
            <input
              type="text"
              value={medicalConditions}
              onChange={(e) => setMedicalConditions(e.target.value)}
              placeholder="حالات صحية (مثال: مقاومة أنسولين، ضغط...)"
              className="w-full h-10 px-3 bg-white border border-[#E1E5DF] rounded-xl text-xs focus:outline-none focus:border-[#14181F]"
            />
          </div>
          <textarea
            rows={2}
            value={extraNotes}
            onChange={(e) => setExtraNotes(e.target.value)}
            placeholder="أي ملاحظات أخرى تحب أن يراعيها الذكاء الاصطناعي في نظامك (مثال: ميزانية اقتصادية، وقت التمرين صباحاً...)"
            className="w-full p-3 bg-white border border-[#E1E5DF] rounded-xl text-xs focus:outline-none focus:border-[#14181F]"
          />
        </div>

        {errorMsg && (
          <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs font-bold flex items-center gap-2">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}

        {!isProfileComplete && !isLimitReached && (
          <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-[11px] font-bold flex items-center gap-2">
            <AlertCircle className="h-4 w-4 text-amber-600 shrink-0" />
            <span>
              زر إنشاء الخطة مغلق لحماية رصيد رسائلك اليومية حتى تستكمل:{" "}
              {missingFields.join(" · ")}
            </span>
          </div>
        )}

        <button
          type="submit"
          disabled={generating || isLimitReached || !isProfileComplete}
          className="w-full py-3.5 px-5 rounded-2xl bg-[#14181F] hover:bg-black disabled:bg-gray-300 disabled:text-gray-600 disabled:cursor-not-allowed text-[#C6F24E] font-black text-sm flex items-center justify-center gap-2 shadow-md cursor-pointer transition-all"
        >
          {generating ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" />
              <span>جاري تصميم وتفعيل خطتك الذكية (قد يستغرق 15-30 ثانية)...</span>
            </>
          ) : isLimitReached ? (
            <>
              <AlertCircle className="h-4 w-4" />
              <span>وصلت للحد اليومي ({dailyQuota?.dailyLimit} رسائل) — يتجدد غداً</span>
            </>
          ) : !isProfileComplete ? (
            <>
              <AlertCircle className="h-4 w-4" />
              <span>استكمل البيانات الناقصة أعلاه لتفعيل زر إنشاء الخطة</span>
            </>
          ) : (
            <>
              <Sparkles className="h-4 w-4" />
              <span>إنشاء وتفعيل خطتي بالذكاء الاصطناعي الآن</span>
              <CheckCircle2 className="h-4 w-4" />
            </>
          )}
        </button>
      </div>
    </form>
  );
}
