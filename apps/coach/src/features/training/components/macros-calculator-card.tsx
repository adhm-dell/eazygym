"use client";

import React, { useState, useEffect, useMemo } from "react";
import { Button, SearchableSelect } from "@gym/ui";
import { Utensils, Sparkles, Flame, Info, RotateCcw, AlertTriangle } from "lucide-react";
import type { BmrTransferPayload } from "./bmr-calculator-card";

interface MacrosCalculatorCardProps {
  initialData?: BmrTransferPayload | null;
  onGenerateWithAi: (payload: {
    memberId?: string;
    prompt: string;
  }) => void;
}

type DietType =
  | "balanced"
  | "highCarb"
  | "lowCarb"
  | "keto"
  | "highProtein"
  | "mediterranean"
  | "bodybuilderCut"
  | "carbCycle";

interface DietPresetInfo {
  label: string;
  description: string;
  proteinFactor: number; // g per kg body weight
  fatFactor: number; // g per kg body weight
}

const DIET_PRESETS: Record<DietType, DietPresetInfo> = {
  balanced: {
    label: "متوازن (Balanced)",
    description:
      "نهج معتدل مناسب لمعظم الأهداف (تضخيم أو ثبات أو تنشيف متوازن)، يوازن بين جميع العناصر.",
    proteinFactor: 2.0,
    fatFactor: 0.8,
  },
  highCarb: {
    label: "كارب عالي (High Carb)",
    description:
      "مثالي للتضخيم ورياضيي التحمّل أو أصحاب التمرين اليومي عالي الكثافة لدعم الجليكوجين والأداء.",
    proteinFactor: 1.8,
    fatFactor: 0.6,
  },
  lowCarb: {
    label: "كارب منخفض (Low Carb)",
    description:
      "فعّال لفقدان الدهون وتحسين حساسية الإنسولين مع الحفاظ على البروتين والدهون الصحية.",
    proteinFactor: 2.2,
    fatFactor: 0.9,
  },
  keto: {
    label: "كيتو (Keto)",
    description:
      "كارب منخفض جداً ودهون عالية مبنية على وزن الجسم لتحفيز الحالة الكيتونية.",
    proteinFactor: 1.6,
    fatFactor: 1.5,
  },
  highProtein: {
    label: "بروتين عالي (High Protein)",
    description:
      "يعطي الأولوية القصوى للحفاظ على الكتلة العضلية والشبع أثناء فترات خسارة الدهون.",
    proteinFactor: 2.5,
    fatFactor: 0.7,
  },
  mediterranean: {
    label: "البحر المتوسط (Mediterranean)",
    description:
      "دهون صحية متوازنة (زيت زيتون، مكسرات، أسماك) وبروتين معتدل لصحة القلب والاستمرارية.",
    proteinFactor: 1.8,
    fatFactor: 1.0,
  },
  bodybuilderCut: {
    label: "تنشيف كمال أجسام (Bodybuilder Cut)",
    description:
      "بروتين هجومي (2.8 جم/كجم) ودهون منخفضة (0.5 جم/كجم) للحفاظ على أقصى كتلة عضلية أثناء العجز.",
    proteinFactor: 2.8,
    fatFactor: 0.5,
  },
  carbCycle: {
    label: "دوامة الكارب (Carb Cycle)",
    description:
      "يبدّل بين أيام الكارب العالي والمتوسط والمنخفض لتعظيم الأداء في أيام التمرين وحرق الدهون في أيام الراحة.",
    proteinFactor: 2.2,
    fatFactor: 0.8,
  },
};

interface ComputedMacroSet {
  targetCals: number;
  actualCals: number;
  proteinGrams: number;
  carbsGrams: number;
  fatGrams: number;
  proteinCals: number;
  carbsCals: number;
  fatCals: number;
  proteinPct: number;
  carbsPct: number;
  fatPct: number;
  proteinPerKg: string;
  carbsPerKg: string;
  fatPerKg: string;
  exceedsTarget: boolean;
}

function computeBodyWeightMacros(
  targetCals: number,
  weightKg: number,
  proteinFactor: number,
  fatFactor: number
): ComputedMacroSet {
  const safeCals = Math.max(800, targetCals);
  const safeWeight = Math.max(30, weightKg);
  const safeP = Math.max(0.5, proteinFactor);
  const safeF = Math.max(0.2, fatFactor);

  const proteinGrams = Math.round(safeWeight * safeP);
  const fatGrams = Math.round(safeWeight * safeF);
  const proteinCals = proteinGrams * 4;
  const fatCals = fatGrams * 9;
  const remainingCals = safeCals - proteinCals - fatCals;
  const exceedsTarget = remainingCals < 0;
  const carbsGrams = Math.max(0, Math.round(remainingCals / 4));
  const carbsCals = carbsGrams * 4;
  const actualCals = proteinCals + carbsCals + fatCals;

  const proteinPct = Math.round((proteinCals / Math.max(1, actualCals)) * 100);
  const fatPct = Math.round((fatCals / Math.max(1, actualCals)) * 100);
  const carbsPct = Math.max(0, 100 - proteinPct - fatPct);

  return {
    targetCals: Math.round(safeCals),
    actualCals: Math.round(actualCals),
    proteinGrams,
    carbsGrams,
    fatGrams,
    proteinCals,
    carbsCals,
    fatCals,
    proteinPct,
    carbsPct,
    fatPct,
    proteinPerKg: (proteinGrams / safeWeight).toFixed(2),
    carbsPerKg: (carbsGrams / safeWeight).toFixed(2),
    fatPerKg: (fatGrams / safeWeight).toFixed(2),
    exceedsTarget,
  };
}

export function MacrosCalculatorCard({
  initialData,
  onGenerateWithAi,
}: MacrosCalculatorCardProps) {
  const [calories, setCalories] = useState<string>(
    String(initialData?.targetCalories || 2200)
  );
  const [weightKg, setWeightKg] = useState<string>(
    String(initialData?.weightKg || 80)
  );
  const [goal, setGoal] = useState<"CUT" | "BULK" | "MAINTENANCE" | "BODY_RECOMP">(
    initialData?.goal || "CUT"
  );
  const [dietType, setDietType] = useState<DietType>("balanced");
  const [proteinFactor, setProteinFactor] = useState<string>("2.0");
  const [fatFactor, setFatFactor] = useState<string>("0.8");
  const [mealsPerDay, setMealsPerDay] = useState<string>("4");

  // Carb Cycle extra controls (matching Fr3on Fit)
  const [highCarbPercent, setHighCarbPercent] = useState<string>("20");
  const [highCarbFatFactor, setHighCarbFatFactor] = useState<string>("0.6");
  const [lowCarbPercent, setLowCarbPercent] = useState<string>("-20");
  const [lowCarbFatFactor, setLowCarbFatFactor] = useState<string>("1.0");

  useEffect(() => {
    if (initialData) {
      setCalories(String(initialData.targetCalories));
      setWeightKg(String(initialData.weightKg));
      setGoal(initialData.goal);
    }
  }, [initialData]);

  const handleDietTypeChange = (nextDiet: DietType) => {
    setDietType(nextDiet);
    const preset = DIET_PRESETS[nextDiet];
    if (preset) {
      setProteinFactor(String(preset.proteinFactor));
      setFatFactor(String(preset.fatFactor));
    }
  };

  const applyRecommendedFactors = () => {
    const preset = DIET_PRESETS[dietType];
    if (preset) {
      setProteinFactor(String(preset.proteinFactor));
      setFatFactor(String(preset.fatFactor));
      if (dietType === "carbCycle") {
        setHighCarbPercent("20");
        setHighCarbFatFactor("0.6");
        setLowCarbPercent("-20");
        setLowCarbFatFactor("1.0");
      }
    }
  };

  const computed = useMemo(() => {
    const cals = Math.max(800, parseFloat(calories) || 0);
    const w = Math.max(30, parseFloat(weightKg) || 80);
    const pFactor = Math.max(0.5, parseFloat(proteinFactor) || 2.0);
    const fFactor = Math.max(0.2, parseFloat(fatFactor) || 0.8);
    const meals = Math.max(2, Math.min(7, parseInt(mealsPerDay, 10) || 4));

    const base = computeBodyWeightMacros(cals, w, pFactor, fFactor);

    if (dietType === "carbCycle") {
      const baseForCycle = initialData?.tdee || cals;
      const hiPct = (parseFloat(highCarbPercent) || 20) / 100;
      const loPctRaw = parseFloat(lowCarbPercent);
      const loPct = (isNaN(loPctRaw) ? -20 : loPctRaw) / 100;
      const hiFat = Math.max(0.2, parseFloat(highCarbFatFactor) || 0.6);
      const loFat = Math.max(0.2, parseFloat(lowCarbFatFactor) || 1.0);

      const highCarb = computeBodyWeightMacros(
        baseForCycle * (1 + hiPct),
        w,
        pFactor,
        hiFat
      );
      const lowCarb = computeBodyWeightMacros(
        baseForCycle * (1 + loPct),
        w,
        pFactor,
        loFat
      );

      return {
        isCarbCycle: true as const,
        base,
        highCarb,
        lowCarb,
        meals,
      };
    }

    return {
      isCarbCycle: false as const,
      base,
      highCarb: null,
      lowCarb: null,
      meals,
    };
  }, [
    calories,
    weightKg,
    proteinFactor,
    fatFactor,
    mealsPerDay,
    dietType,
    highCarbPercent,
    highCarbFatFactor,
    lowCarbPercent,
    lowCarbFatFactor,
    initialData?.tdee,
  ]);

  const goalLabelAr: Record<string, string> = {
    CUT: "تنشيف وحرق دهون (Cut)",
    BULK: "تضخيم عضلي (Bulk)",
    MAINTENANCE: "ثبات الوزن (Maintenance)",
    BODY_RECOMP: "إعادة تشكيل الجسم (Recomp)",
  };

  const currentDietInfo = DIET_PRESETS[dietType];
  const isCustomFactors =
    parseFloat(proteinFactor) !== currentDietInfo.proteinFactor ||
    parseFloat(fatFactor) !== currentDietInfo.fatFactor;

  const buildAiPrompt = () => {
    const w = parseFloat(weightKg) || 80;
    if (computed.isCarbCycle && computed.highCarb && computed.lowCarb) {
      return `اعمل نظام تغذية بنظام دوامة الكارب (Carb Cycle) لمتدرب وزنه ${w} كجم لهدف ${goalLabelAr[goal]} موزع على ${computed.meals} وجبات يومياً بأكلات مصرية عملية مع بدائل:
- يوم كارب عالي (تمرين شاق): ${computed.highCarb.actualCals} سعرة (بروتين ${computed.highCarb.proteinGrams} جم، كارب ${computed.highCarb.carbsGrams} جم، دهون ${computed.highCarb.fatGrams} جم)
- يوم كارب متوسط (تمرين عادي): ${computed.base.actualCals} سعرة (بروتين ${computed.base.proteinGrams} جم، كارب ${computed.base.carbsGrams} جم، دهون ${computed.base.fatGrams} جم)
- يوم كارب منخفض (راحة): ${computed.lowCarb.actualCals} سعرة (بروتين ${computed.lowCarb.proteinGrams} جم، كارب ${computed.lowCarb.carbsGrams} جم، دهون ${computed.lowCarb.fatGrams} جم).`;
    }

    return `اعمل نظام تغذية (${currentDietInfo.label}) لمتدرب وزنه ${w} كجم لهدف ${goalLabelAr[goal]} بإجمالي ${computed.base.actualCals} سعرة يومياً (بروتين ${computed.base.proteinGrams} جم بمعدل ${computed.base.proteinPerKg} جم/كجم، كارب ${computed.base.carbsGrams} جم، دهون ${computed.base.fatGrams} جم بمعدل ${computed.base.fatPerKg} جم/كجم) موزع على ${computed.meals} وجبات يومياً بأكلات مصرية وعملية مع بدائل لكل وجبة.`;
  };

  return (
    <div className="space-y-3 text-start">
      <div className="bg-white border border-[#E1E5DF] rounded-2xl p-3.5 space-y-3 shadow-xs">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <div className="h-8 w-8 rounded-xl bg-emerald-700 text-white flex items-center justify-center shrink-0">
              <Utensils className="h-4 w-4" />
            </div>
            <div>
              <h3 className="text-xs font-black text-[#14181F]">
                حاسبة الماكروز حسب وزن الجسم (Macros Calculator)
              </h3>
              <p className="text-[10px] text-[#5B6470]">
                البروتين والدهون تُحسب بـ (جم/كجم من وزن الجسم) والمتبقي للكاربوهيدرات
              </p>
            </div>
          </div>
        </div>

        {/* Calories + Body Weight */}
        <div className="grid grid-cols-2 gap-2.5 text-xs">
          <div>
            <label className="text-[11px] font-bold text-[#5B6470] block mb-1">
              السعرات المستهدفة (kcal) *
            </label>
            <input
              type="number"
              step="50"
              min="800"
              max="8000"
              value={calories}
              onChange={(e) => setCalories(e.target.value)}
              className="w-full px-3 py-2 bg-[#F6F8F5] border border-[#E1E5DF] rounded-xl font-mono font-bold text-[#14181F] focus:outline-none focus:border-[#14181F]"
            />
          </div>
          <div>
            <label className="text-[11px] font-bold text-[#5B6470] block mb-1">
              وزن الجسم (كجم) *
            </label>
            <input
              type="number"
              step="0.5"
              min="30"
              max="250"
              value={weightKg}
              onChange={(e) => setWeightKg(e.target.value)}
              className="w-full px-3 py-2 bg-[#F6F8F5] border border-[#E1E5DF] rounded-xl font-mono font-bold text-[#14181F] focus:outline-none focus:border-[#14181F]"
            />
          </div>
        </div>

        {/* Goal + Meals */}
        <div className="grid grid-cols-2 gap-2.5 text-xs">
          <div>
            <label className="text-[11px] font-bold text-[#5B6470] block mb-1">
              الهدف
            </label>
            <SearchableSelect
              value={goal}
              onChange={(e) => setGoal(e.target.value as any)}
              className="w-full bg-[#F6F8F5] border border-[#E1E5DF] rounded-xl px-3 py-2 text-xs font-bold"
            >
              <option value="CUT">تنشيف (Cut)</option>
              <option value="BULK">تضخيم (Bulk)</option>
              <option value="BODY_RECOMP">إعادة تشكيل (Recomp)</option>
              <option value="MAINTENANCE">ثبات (Maintenance)</option>
            </SearchableSelect>
          </div>
          <div>
            <label className="text-[11px] font-bold text-[#5B6470] block mb-1">
              عدد الوجبات يومياً
            </label>
            <SearchableSelect
              value={mealsPerDay}
              onChange={(e) => setMealsPerDay(e.target.value)}
              className="w-full bg-[#F6F8F5] border border-[#E1E5DF] rounded-xl px-3 py-2 text-xs font-bold"
            >
              <option value="3">3 وجبات</option>
              <option value="4">4 وجبات</option>
              <option value="5">5 وجبات</option>
              <option value="6">6 وجبات</option>
            </SearchableSelect>
          </div>
        </div>

        {/* Diet Type */}
        <div>
          <label className="text-[11px] font-bold text-[#5B6470] block mb-1">
            نوع الدايت (Diet Type):
          </label>
          <SearchableSelect
            value={dietType}
            onChange={(e) => handleDietTypeChange(e.target.value as DietType)}
            className="w-full bg-[#F6F8F5] border border-[#E1E5DF] rounded-xl px-3 py-2 text-xs font-bold"
          >
            {(Object.keys(DIET_PRESETS) as DietType[]).map((key) => (
              <option key={key} value={key}>
                {DIET_PRESETS[key].label} — بروتين {DIET_PRESETS[key].proteinFactor} / دهون{" "}
                {DIET_PRESETS[key].fatFactor} جم/كجم
              </option>
            ))}
          </SearchableSelect>
        </div>

        {/* Protein Factor & Fat Factor (g/kg body weight) */}
        <div className="grid grid-cols-2 gap-2.5 text-xs">
          <div>
            <label className="text-[11px] font-bold text-blue-900 block mb-1">
              معامل البروتين (جم / كجم)
            </label>
            <input
              type="number"
              step="0.1"
              min="0.8"
              max="4.0"
              value={proteinFactor}
              onChange={(e) => setProteinFactor(e.target.value)}
              className="w-full px-3 py-2 bg-blue-50/50 border border-blue-200 rounded-xl font-mono font-bold text-blue-950 focus:outline-none focus:border-blue-600"
            />
            <span className="text-[10px] text-[#5B6470] block mt-0.5">
              الموصى به: 1.6 – 2.5 جم/كجم
            </span>
          </div>
          <div>
            <label className="text-[11px] font-bold text-rose-900 block mb-1">
              معامل الدهون (جم / كجم)
            </label>
            <input
              type="number"
              step="0.1"
              min="0.3"
              max="2.5"
              value={fatFactor}
              onChange={(e) => setFatFactor(e.target.value)}
              className="w-full px-3 py-2 bg-rose-50/50 border border-rose-200 rounded-xl font-mono font-bold text-rose-950 focus:outline-none focus:border-rose-600"
            />
            <span className="text-[10px] text-[#5B6470] block mt-0.5">
              الموصى به: 0.5 – 1.0 جم/كجم
            </span>
          </div>
        </div>

        {/* Diet Info + Reset to Recommended */}
        <div className="p-2.5 rounded-xl bg-[#F6F8F5] border border-[#E1E5DF] space-y-1.5">
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-start gap-1.5 text-[11px] text-[#14181F]">
              <Info className="h-3.5 w-3.5 text-emerald-700 shrink-0 mt-0.5" />
              <p className="leading-relaxed text-[#5B6470]">
                <b className="text-[#14181F]">{currentDietInfo.label}:</b>{" "}
                {currentDietInfo.description}
              </p>
            </div>
            {isCustomFactors && (
              <button
                type="button"
                onClick={applyRecommendedFactors}
                className="shrink-0 text-[10px] font-bold text-emerald-800 bg-emerald-100 hover:bg-emerald-200 px-2 py-1 rounded-lg flex items-center gap-1 cursor-pointer"
              >
                <RotateCcw className="h-3 w-3" />
                <span>تطبيق التوصية</span>
              </button>
            )}
          </div>
          <p className="text-[10px] font-bold text-emerald-800">
            التوصية القياسية لهذا النظام: {currentDietInfo.proteinFactor} جم/كجم بروتين ·{" "}
            {currentDietInfo.fatFactor} جم/كجم دهون · باقي السعرات كاربوهيدرات.
          </p>
        </div>

        {/* Carb Cycle Extra Settings */}
        {dietType === "carbCycle" && (
          <div className="p-3 rounded-xl bg-amber-50/60 border border-amber-200 space-y-2.5 text-xs">
            <p className="text-[11px] font-black text-amber-950">
              إعدادات دوامة الكارب (Carb Cycling) — محسوبة على{" "}
              {initialData?.tdee ? `سعرات الثبات (${initialData.tdee} kcal)` : "السعرات المستهدفة"}:
            </p>
            <div className="grid grid-cols-2 gap-2.5">
              <div className="space-y-1.5 bg-white p-2 rounded-xl border border-amber-200">
                <span className="text-[10px] font-black text-emerald-800 block">
                  🟢 يوم الكارب العالي
                </span>
                <div>
                  <label className="text-[10px] text-[#5B6470] block">تعديل السعرات (%)</label>
                  <input
                    type="number"
                    step="5"
                    value={highCarbPercent}
                    onChange={(e) => setHighCarbPercent(e.target.value)}
                    className="w-full px-2 py-1 bg-[#F6F8F5] border border-[#E1E5DF] rounded-lg font-mono font-bold text-xs"
                  />
                </div>
                <div>
                  <label className="text-[10px] text-[#5B6470] block">معامل الدهون (جم/كجم)</label>
                  <input
                    type="number"
                    step="0.1"
                    min="0.3"
                    max="2.0"
                    value={highCarbFatFactor}
                    onChange={(e) => setHighCarbFatFactor(e.target.value)}
                    className="w-full px-2 py-1 bg-[#F6F8F5] border border-[#E1E5DF] rounded-lg font-mono font-bold text-xs"
                  />
                </div>
              </div>

              <div className="space-y-1.5 bg-white p-2 rounded-xl border border-amber-200">
                <span className="text-[10px] font-black text-blue-800 block">
                  🔵 يوم الكارب المنخفض
                </span>
                <div>
                  <label className="text-[10px] text-[#5B6470] block">تعديل السعرات (%)</label>
                  <input
                    type="number"
                    step="5"
                    value={lowCarbPercent}
                    onChange={(e) => setLowCarbPercent(e.target.value)}
                    className="w-full px-2 py-1 bg-[#F6F8F5] border border-[#E1E5DF] rounded-lg font-mono font-bold text-xs"
                  />
                </div>
                <div>
                  <label className="text-[10px] text-[#5B6470] block">معامل الدهون (جم/كجم)</label>
                  <input
                    type="number"
                    step="0.1"
                    min="0.3"
                    max="2.0"
                    value={lowCarbFatFactor}
                    onChange={(e) => setLowCarbFatFactor(e.target.value)}
                    className="w-full px-2 py-1 bg-[#F6F8F5] border border-[#E1E5DF] rounded-lg font-mono font-bold text-xs"
                  />
                </div>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Macro Breakdown Output */}
      <div className="bg-white border border-[#E1E5DF] rounded-2xl p-3.5 space-y-3 shadow-xs">
        <div className="flex items-center justify-between">
          <span className="text-xs font-black text-[#14181F] flex items-center gap-1.5">
            <Flame className="h-4 w-4 text-emerald-700" />
            <span>
              {computed.isCarbCycle
                ? "نتائج دوامة الكارب (3 أيام)"
                : "التوزيع اليومي المحسوب حسب الوزن"}
            </span>
          </span>
          <span className="text-xs font-mono font-black px-2.5 py-0.5 rounded-full bg-[#14181F] text-[#C6F24E]">
            {computed.base.actualCals.toLocaleString()} kcal
          </span>
        </div>

        {computed.base.exceedsTarget && (
          <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-300 text-amber-950 text-[11px] font-bold flex items-start gap-2">
            <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
            <span>
              مجموع سعرات البروتين والدهون ({computed.base.proteinCals + computed.base.fatCals}{" "}
              kcal) يتجاوز السعرات المستهدفة ({computed.base.targetCals} kcal)؛ لذا أصبحت
              الكاربوهيدرات 0 جم. يمكنك تقليل معامل الدهون أو رفع السعرات قليلاً.
            </span>
          </div>
        )}

        {computed.isCarbCycle && computed.highCarb && computed.lowCarb ? (
          /* 3-Day Carb Cycle Result Cards */
          <div className="space-y-2">
            {[
              {
                title: "🔵 يوم كارب منخفض (راحة)",
                data: computed.lowCarb,
                badgeCls: "bg-blue-100 text-blue-900",
                borderCls: "border-blue-200 bg-blue-50/40",
              },
              {
                title: "⚪ يوم كارب متوسط (عادي)",
                data: computed.base,
                badgeCls: "bg-[#14181F] text-[#C6F24E]",
                borderCls: "border-[#E1E5DF] bg-[#F6F8F5]",
              },
              {
                title: "🟢 يوم كارب عالي (تمرين شاق)",
                data: computed.highCarb,
                badgeCls: "bg-emerald-100 text-emerald-900",
                borderCls: "border-emerald-200 bg-emerald-50/40",
              },
            ].map((day) => (
              <div
                key={day.title}
                className={`p-2.5 rounded-xl border ${day.borderCls} space-y-2`}
              >
                <div className="flex items-center justify-between">
                  <b className="text-[11px] font-black text-[#14181F]">{day.title}</b>
                  <span
                    className={`text-[11px] font-mono font-black px-2 py-0.5 rounded-full ${day.badgeCls}`}
                  >
                    {day.data.actualCals.toLocaleString()} kcal
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-1.5 text-center text-[11px]">
                  <div className="bg-white rounded-lg p-1.5 border border-blue-200">
                    <span className="text-[9px] font-bold text-blue-900 block">بروتين</span>
                    <b className="font-mono font-black text-blue-950 block">
                      {day.data.proteinGrams}g
                    </b>
                    <span className="text-[9px] text-blue-700">
                      {day.data.proteinPerKg} جم/كجم
                    </span>
                  </div>
                  <div className="bg-white rounded-lg p-1.5 border border-amber-200">
                    <span className="text-[9px] font-bold text-amber-900 block">كارب</span>
                    <b className="font-mono font-black text-amber-950 block">
                      {day.data.carbsGrams}g
                    </b>
                    <span className="text-[9px] text-amber-700">
                      {day.data.carbsPerKg} جم/كجم
                    </span>
                  </div>
                  <div className="bg-white rounded-lg p-1.5 border border-rose-200">
                    <span className="text-[9px] font-bold text-rose-900 block">دهون</span>
                    <b className="font-mono font-black text-rose-950 block">
                      {day.data.fatGrams}g
                    </b>
                    <span className="text-[9px] text-rose-700">{day.data.fatPerKg} جم/كجم</span>
                  </div>
                </div>
              </div>
            ))}
          </div>
        ) : (
          /* Standard Single-Day Body-Weight Macro Breakdown */
          <>
            {/* Visual Split Bar */}
            <div className="h-3 rounded-full overflow-hidden flex bg-[#F2F4F1]">
              <div
                className="bg-blue-600 h-full transition-all"
                style={{ width: `${computed.base.proteinPct}%` }}
                title={`بروتين ${computed.base.proteinPct}%`}
              />
              <div
                className="bg-amber-500 h-full transition-all"
                style={{ width: `${computed.base.carbsPct}%` }}
                title={`كارب ${computed.base.carbsPct}%`}
              />
              <div
                className="bg-rose-500 h-full transition-all"
                style={{ width: `${computed.base.fatPct}%` }}
                title={`دهون ${computed.base.fatPct}%`}
              />
            </div>

            {/* 3 Macro Cards */}
            <div className="grid grid-cols-3 gap-2 text-center">
              <div className="p-2.5 rounded-xl bg-blue-50 border border-blue-200">
                <span className="text-[10px] font-bold text-blue-900 block">بروتين</span>
                <b className="text-base font-black font-mono text-blue-950 block">
                  {computed.base.proteinGrams}g
                </b>
                <span className="text-[10px] text-blue-800 block font-bold">
                  {computed.base.proteinPerKg} جم/كجم
                </span>
                <span className="text-[9px] text-blue-700 block">
                  {computed.base.proteinPct}% · {computed.base.proteinCals} kcal
                </span>
              </div>

              <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-200">
                <span className="text-[10px] font-bold text-amber-900 block">كاربوهيدرات</span>
                <b className="text-base font-black font-mono text-amber-950 block">
                  {computed.base.carbsGrams}g
                </b>
                <span className="text-[10px] text-amber-800 block font-bold">
                  {computed.base.carbsPerKg} جم/كجم
                </span>
                <span className="text-[9px] text-amber-700 block">
                  {computed.base.carbsPct}% · {computed.base.carbsCals} kcal
                </span>
              </div>

              <div className="p-2.5 rounded-xl bg-rose-50 border border-rose-200">
                <span className="text-[10px] font-bold text-rose-900 block">دهون صحية</span>
                <b className="text-base font-black font-mono text-rose-950 block">
                  {computed.base.fatGrams}g
                </b>
                <span className="text-[10px] text-rose-800 block font-bold">
                  {computed.base.fatPerKg} جم/كجم
                </span>
                <span className="text-[9px] text-rose-700 block">
                  {computed.base.fatPct}% · {computed.base.fatCals} kcal
                </span>
              </div>
            </div>
          </>
        )}

        {/* Per-Meal Average */}
        <div className="p-2.5 rounded-xl bg-[#F6F8F5] border border-[#E1E5DF] text-[11px] space-y-1">
          <div className="flex items-center justify-between font-bold text-[#14181F]">
            <span>المتوسط لكل وجبة ({computed.meals} وجبات/يوم):</span>
            <span className="font-mono">
              {Math.round(computed.base.actualCals / computed.meals)} kcal
            </span>
          </div>
          <p className="text-[10px] text-[#5B6470] font-mono">
            بروتين: {Math.round(computed.base.proteinGrams / computed.meals)}g · كارب:{" "}
            {Math.round(computed.base.carbsGrams / computed.meals)}g · دهون:{" "}
            {Math.round(computed.base.fatGrams / computed.meals)}g
          </p>
          <p className="text-[10px] text-[#5B6470] leading-relaxed">
            💡 المعادلة: البروتين = الوزن × معامل البروتين، الدهون = الوزن × معامل الدهون، والباقي من السعرات = كاربوهيدرات.
          </p>
        </div>

        {/* Direct Bridge to AI Chat */}
        <Button
          type="button"
          variant="lime"
          onClick={() =>
            onGenerateWithAi({
              memberId: initialData?.memberId,
              prompt: buildAiPrompt(),
            })
          }
          className="w-full font-black text-xs py-2.5 rounded-xl shadow-xs flex items-center justify-center gap-1.5"
        >
          <Sparkles className="h-4 w-4" />
          <span>ولّد نظام تغذية بهذه الأرقام بالـ AI الآن</span>
        </Button>
      </div>
    </div>
  );
}
