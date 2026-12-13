"use client";

import React, { useState, useMemo } from "react";
import { Button, SearchableSelect } from "@gym/ui";
import { Flame, ArrowLeft, Calculator, User } from "lucide-react";
import type { Trainee } from "../../trainees/api";
import { assessmentsApi } from "../../assessments/api";
import { coachTrainingApi } from "../api";

export interface BmrTransferPayload {
  weightKg: number;
  bmr: number;
  tdee: number;
  targetCalories: number;
  goal: "CUT" | "BULK" | "MAINTENANCE" | "BODY_RECOMP";
  memberId?: string;
}

interface BmrCalculatorCardProps {
  trainees: Trainee[];
  initialMemberId?: string | null;
  onSendToMacros: (payload: BmrTransferPayload) => void;
}

const ACTIVITY_LEVELS = [
  { value: "1.2", label: "خامل / عمل مكتبي (بدون تمرين) × 1.2" },
  { value: "1.375", label: "نشاط خفيف (1–3 أيام تمرين أسبوعياً) × 1.375" },
  { value: "1.55", label: "نشاط متوسط (3–5 أيام تمرين أسبوعياً) × 1.55" },
  { value: "1.725", label: "نشيط جداً (6–7 أيام تمرين شاق) × 1.725" },
  { value: "1.9", label: "رياضي محترف (تمرين مرتين يومياً) × 1.9" },
];

export function BmrCalculatorCard({
  trainees,
  initialMemberId,
  onSendToMacros,
}: BmrCalculatorCardProps) {
  const [selectedMemberId, setSelectedMemberId] = useState<string>(initialMemberId || "");
  const [gender, setGender] = useState<"male" | "female">("male");
  const [age, setAge] = useState<string>("26");
  const [weight, setWeight] = useState<string>("80");
  const [height, setHeight] = useState<string>("178");
  const [bodyFat, setBodyFat] = useState<string>("");
  const [activityFactor, setActivityFactor] = useState<string>("1.55");
  const [loadingTrainee, setLoadingTrainee] = useState(false);

  const handlePickTrainee = async (memberId: string) => {
    setSelectedMemberId(memberId);
    if (!memberId) return;
    setLoadingTrainee(true);
    try {
      const [assessments, overview] = await Promise.all([
        assessmentsApi.getAssessments(memberId).catch(() => []),
        coachTrainingApi.getTraineeOverview(memberId).catch(() => null),
      ]);
      const latestAssessment = assessments?.[0] as any;
      const latestWeightLog = overview?.bodyWeightLogs?.[0];
      const w = latestWeightLog?.weight ?? latestAssessment?.metrics?.weight;
      const bf = latestWeightLog?.pbf ?? latestAssessment?.metrics?.bodyFatPercent;
      if (w) setWeight(String(w));
      if (bf) setBodyFat(String(bf));
    } finally {
      setLoadingTrainee(false);
    }
  };

  const results = useMemo(() => {
    const w = parseFloat(weight) || 0;
    const h = parseFloat(height) || 0;
    const a = parseFloat(age) || 0;
    const bf = parseFloat(bodyFat);
    const mult = parseFloat(activityFactor) || 1.55;

    if (w <= 0 || h <= 0 || a <= 0) return null;

    // Mifflin-St Jeor Equation
    const mifflinBmr =
      gender === "male"
        ? 10 * w + 6.25 * h - 5 * a + 5
        : 10 * w + 6.25 * h - 5 * a - 161;

    // Katch-McArdle Equation (when Body Fat % is available)
    const hasValidBf = !isNaN(bf) && bf >= 3 && bf <= 65;
    const leanBodyMass = hasValidBf ? w * (1 - bf / 100) : null;
    const katchBmr = leanBodyMass !== null ? 370 + 21.6 * leanBodyMass : null;

    const primaryBmr = Math.round(katchBmr ?? mifflinBmr);
    const tdee = Math.round(primaryBmr * mult);

    return {
      mifflinBmr: Math.round(mifflinBmr),
      katchBmr: katchBmr !== null ? Math.round(katchBmr) : null,
      leanBodyMass: leanBodyMass !== null ? Math.round(leanBodyMass * 10) / 10 : null,
      primaryBmr,
      tdee,
      cutFast: Math.max(1200, tdee - 500),
      cutMild: Math.max(1200, tdee - 300),
      recomp: Math.max(1200, tdee - 150),
      bulkLean: tdee + 300,
      bulkStrong: tdee + 500,
    };
  }, [gender, age, weight, height, bodyFat, activityFactor]);

  return (
    <div className="space-y-3 text-start">
      <div className="bg-white border border-[#E1E5DF] rounded-2xl p-3.5 space-y-3 shadow-xs">
        <div className="flex items-center gap-2">
          <div className="h-8 w-8 rounded-xl bg-[#14181F] text-[#C6F24E] flex items-center justify-center shrink-0">
            <Calculator className="h-4 w-4" />
          </div>
          <div>
            <h3 className="text-xs font-black text-[#14181F]">
              حاسبة معدل الحرق (BMR & TDEE Calculator)
            </h3>
            <p className="text-[10px] text-[#5B6470]">
              معادلة Mifflin-St Jeor + معادلة Katch-McArdle عند إدخال نسبة الدهون
            </p>
          </div>
        </div>

        {/* Optional Trainee Auto-Fill */}
        {trainees.length > 0 && (
          <div>
            <label className="text-[11px] font-bold text-[#5B6470] flex items-center gap-1 mb-1">
              <User className="h-3 w-3" />
              <span>سحب بيانات متدرب تلقائياً (اختياري):</span>
            </label>
            <SearchableSelect
              value={selectedMemberId}
              onChange={(e) => handlePickTrainee(e.target.value)}
              placeholder="اختر متدرباً لملء الوزن ونسبة الدهون..."
              className="w-full bg-[#F6F8F5] border border-[#E1E5DF] rounded-xl px-3 py-2 text-xs font-bold"
            >
              <option value="">-- إدخال يدوي --</option>
              {trainees.map((t) => (
                <option key={t.memberId} value={t.memberId}>
                  {t.member?.name || "متدرب"} (كود: {t.member?.code || "—"})
                </option>
              ))}
            </SearchableSelect>
            {loadingTrainee && (
              <p className="text-[10px] text-[#5B6470] mt-1">جاري سحب آخر قياسات المتدرب...</p>
            )}
          </div>
        )}

        {/* Gender Toggle */}
        <div className="grid grid-cols-2 gap-1.5 bg-[#F2F4F1] p-1 rounded-xl text-xs font-bold">
          <button
            type="button"
            onClick={() => setGender("male")}
            className={`py-1.5 rounded-lg transition-all cursor-pointer ${
              gender === "male"
                ? "bg-[#14181F] text-[#C6F24E] shadow-xs"
                : "text-[#5B6470]"
            }`}
          >
            ذكر (Male)
          </button>
          <button
            type="button"
            onClick={() => setGender("female")}
            className={`py-1.5 rounded-lg transition-all cursor-pointer ${
              gender === "female"
                ? "bg-[#14181F] text-[#C6F24E] shadow-xs"
                : "text-[#5B6470]"
            }`}
          >
            أنثى (Female)
          </button>
        </div>

        {/* Inputs Grid */}
        <div className="grid grid-cols-2 gap-2.5 text-xs">
          <div>
            <label className="text-[11px] font-bold text-[#5B6470] block mb-1">
              الوزن (كجم) *
            </label>
            <input
              type="number"
              step="0.5"
              min="25"
              max="250"
              value={weight}
              onChange={(e) => setWeight(e.target.value)}
              className="w-full px-3 py-2 bg-[#F6F8F5] border border-[#E1E5DF] rounded-xl font-mono font-bold text-[#14181F] focus:outline-none focus:border-[#14181F]"
            />
          </div>
          <div>
            <label className="text-[11px] font-bold text-[#5B6470] block mb-1">
              الطول (سم) *
            </label>
            <input
              type="number"
              min="100"
              max="230"
              value={height}
              onChange={(e) => setHeight(e.target.value)}
              className="w-full px-3 py-2 bg-[#F6F8F5] border border-[#E1E5DF] rounded-xl font-mono font-bold text-[#14181F] focus:outline-none focus:border-[#14181F]"
            />
          </div>
          <div>
            <label className="text-[11px] font-bold text-[#5B6470] block mb-1">
              العمر (سنة) *
            </label>
            <input
              type="number"
              min="12"
              max="90"
              value={age}
              onChange={(e) => setAge(e.target.value)}
              className="w-full px-3 py-2 bg-[#F6F8F5] border border-[#E1E5DF] rounded-xl font-mono font-bold text-[#14181F] focus:outline-none focus:border-[#14181F]"
            />
          </div>
          <div>
            <label className="text-[11px] font-bold text-[#5B6470] block mb-1">
              نسبة الدهون % (اختياري)
            </label>
            <input
              type="number"
              step="0.5"
              min="3"
              max="65"
              value={bodyFat}
              onChange={(e) => setBodyFat(e.target.value)}
              placeholder="مثلاً 18%"
              className="w-full px-3 py-2 bg-[#F6F8F5] border border-[#E1E5DF] rounded-xl font-mono font-bold text-[#14181F] focus:outline-none focus:border-[#14181F]"
            />
          </div>
        </div>

        {/* Activity Level */}
        <div>
          <label className="text-[11px] font-bold text-[#5B6470] block mb-1">
            مستوى النشاط اليومي:
          </label>
          <SearchableSelect
            value={activityFactor}
            onChange={(e) => setActivityFactor(e.target.value)}
            className="w-full bg-[#F6F8F5] border border-[#E1E5DF] rounded-xl px-3 py-2 text-xs font-bold"
          >
            {ACTIVITY_LEVELS.map((lv) => (
              <option key={lv.value} value={lv.value}>
                {lv.label}
              </option>
            ))}
          </SearchableSelect>
        </div>
      </div>

      {/* Results Card */}
      {results && (
        <div className="bg-white border border-[#E1E5DF] rounded-2xl p-3.5 space-y-3 shadow-xs">
          {/* Top KPIs */}
          <div className="grid grid-cols-2 gap-2">
            <div className="p-3 rounded-xl bg-[#F6F8F5] border border-[#E1E5DF] text-center">
              <span className="text-[10px] font-bold text-[#5B6470] block">
                معدل الحرق الأساسي (BMR)
              </span>
              <b className="text-lg font-black font-mono text-[#14181F] block mt-0.5">
                {results.primaryBmr.toLocaleString()}
              </b>
              <span className="text-[10px] text-[#5B6470]">
                {results.katchBmr ? "Katch-McArdle" : "Mifflin-St Jeor"} · سعرة/يوم
              </span>
            </div>

            <div className="p-3 rounded-xl bg-[#14181F] text-white text-center">
              <span className="text-[10px] font-bold text-[#C6F24E] block">
                سعرات الثبات (TDEE)
              </span>
              <b className="text-lg font-black font-mono text-white block mt-0.5">
                {results.tdee.toLocaleString()}
              </b>
              <span className="text-[10px] text-white/75">سعرة حرارية / يوم</span>
            </div>
          </div>

          {results.katchBmr !== null && results.leanBodyMass !== null && (
            <div className="p-2.5 rounded-xl bg-emerald-50 border border-emerald-200 text-[11px] flex items-center justify-between text-emerald-950 font-bold">
              <span>الكتلة العضلية الصافية (LBM): {results.leanBodyMass} كجم</span>
              <span className="text-[10px] font-mono">
                Mifflin: {results.mifflinBmr} kcal
              </span>
            </div>
          )}

          {/* Goal Targets */}
          <div className="space-y-1.5">
            <span className="text-[11px] font-bold text-[#14181F] flex items-center gap-1">
              <Flame className="h-3.5 w-3.5 text-amber-600" />
              <span>السعرات المقترحة حسب الهدف (اضغط للنقل لحاسبة الماكروز):</span>
            </span>

            <div className="grid grid-cols-1 gap-1.5 text-xs">
              {[
                {
                  label: "تنشيف قوي (-500 سعرة)",
                  sub: "خسارة ~0.5 كجم / أسبوع",
                  cals: results.cutFast,
                  goal: "CUT" as const,
                  cls: "bg-red-50/70 border-red-200 hover:border-red-400 text-red-950",
                },
                {
                  label: "تنشيف متوازن (-300 سعرة)",
                  sub: "حفاظ أعلى على الكتلة العضلية",
                  cals: results.cutMild,
                  goal: "CUT" as const,
                  cls: "bg-amber-50/70 border-amber-200 hover:border-amber-400 text-amber-950",
                },
                {
                  label: "إعادة تشكيل الجسم (-150 سعرة)",
                  sub: "حرق دهون مع بناء عضل بطيء",
                  cals: results.recomp,
                  goal: "BODY_RECOMP" as const,
                  cls: "bg-purple-50/70 border-purple-200 hover:border-purple-400 text-purple-950",
                },
                {
                  label: "ثبات الوزن (TDEE)",
                  sub: "الحفاظ على الوزن والأداء",
                  cals: results.tdee,
                  goal: "MAINTENANCE" as const,
                  cls: "bg-[#F6F8F5] border-[#E1E5DF] hover:border-[#14181F] text-[#14181F]",
                },
                {
                  label: "تضخيم نظيف (+300 سعرة)",
                  sub: "بناء عضل بأقل زيادة دهون",
                  cals: results.bulkLean,
                  goal: "BULK" as const,
                  cls: "bg-emerald-50/70 border-emerald-200 hover:border-emerald-400 text-emerald-950",
                },
              ].map((row) => (
                <button
                  key={row.label}
                  type="button"
                  onClick={() =>
                    onSendToMacros({
                      weightKg: parseFloat(weight) || 80,
                      bmr: results.primaryBmr,
                      tdee: results.tdee,
                      targetCalories: row.cals,
                      goal: row.goal,
                      memberId: selectedMemberId || undefined,
                    })
                  }
                  className={`p-2.5 rounded-xl border flex items-center justify-between gap-2 transition-all cursor-pointer text-start ${row.cls}`}
                >
                  <div>
                    <b className="font-bold block text-xs">{row.label}</b>
                    <span className="text-[10px] opacity-75">{row.sub}</span>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <span className="font-mono font-black text-sm">
                      {row.cals.toLocaleString()}
                    </span>
                    <ArrowLeft className="h-3.5 w-3.5 opacity-60" />
                  </div>
                </button>
              ))}
            </div>
          </div>

          <Button
            type="button"
            variant="lime"
            onClick={() =>
              onSendToMacros({
                weightKg: parseFloat(weight) || 80,
                bmr: results.primaryBmr,
                tdee: results.tdee,
                targetCalories: results.tdee,
                goal: "MAINTENANCE",
                memberId: selectedMemberId || undefined,
              })
            }
            className="w-full font-black text-xs rounded-xl"
          >
            نقل السعرات إلى حاسبة الماكروز
          </Button>
        </div>
      )}
    </div>
  );
}
