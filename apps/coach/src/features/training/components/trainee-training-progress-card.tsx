"use client";

import React, { useState } from "react";
import { Badge } from "@gym/ui";
import {
  Dumbbell,
  Utensils,
  TrendingUp,
  Sparkles,
  Scale,
  Calendar,
  ChevronDown,
  ChevronUp,
} from "lucide-react";
import type { TraineeTrainingOverview } from "../api";

interface TraineeTrainingProgressCardProps {
  overview: TraineeTrainingOverview | null;
  loading?: boolean;
  onOpenAiBuilder: () => void;
}

export function TraineeTrainingProgressCard({
  overview,
  loading,
  onOpenAiBuilder,
}: TraineeTrainingProgressCardProps) {
  const [expandedSessionId, setExpandedSessionId] = useState<string | null>(null);

  if (loading) {
    return (
      <div className="p-3 rounded-xl bg-[#F8FAF6] border border-[#E1E5DF] text-[11px] text-[#5B6470] text-center">
        جاري تحميل خطط المتدرب وسجل تمارينه...
      </div>
    );
  }

  const progressEntries = overview ? Object.values(overview.exerciseProgress || {}) : [];

  return (
    <div className="space-y-2.5 text-start">
      {/* Active Plans Summary + AI Quick Trigger */}
      <div className="bg-[#F8FAF6] border border-[#E1E5DF] rounded-xl p-3 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-black text-[#14181F] flex items-center gap-1.5">
            <Sparkles className="h-3.5 w-3.5 text-[#14181F]" />
            <span>الأنظمة التدريبية والتغذية</span>
          </span>
          <button
            type="button"
            onClick={onOpenAiBuilder}
            className="px-2.5 py-1 rounded-lg bg-[#14181F] text-[#C6F24E] text-[10px] font-bold hover:bg-black transition-colors cursor-pointer flex items-center gap-1"
          >
            <Sparkles className="h-3 w-3" />
            <span>توليد بالـ AI</span>
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px]">
          <div className="p-2 rounded-lg bg-white border border-[#E1E5DF]">
            <div className="flex items-center gap-1 text-[#5B6470] text-[10px]">
              <Dumbbell className="h-3 w-3 text-[#14181F]" />
              <span>نظام التمرين النشط</span>
            </div>
            {overview?.workoutPlan ? (
              <div className="mt-0.5">
                <b className="text-[#14181F] block truncate">{overview.workoutPlan.name}</b>
                <span className="text-[10px] text-[#5B6470]">
                  {overview.workoutPlan.days?.length || 0} أيام · {overview.workoutPlan.weeks} أسابيع
                </span>
              </div>
            ) : (
              <span className="text-[10px] text-[#5B6470] block mt-0.5">
                لا يوجد نظام تمرين بعد
              </span>
            )}
          </div>

          <div className="p-2 rounded-lg bg-white border border-[#E1E5DF]">
            <div className="flex items-center gap-1 text-[#5B6470] text-[10px]">
              <Utensils className="h-3 w-3 text-emerald-700" />
              <span>نظام التغذية النشط</span>
            </div>
            {overview?.nutritionPlan ? (
              <div className="mt-0.5">
                <b className="text-[#14181F] block truncate">{overview.nutritionPlan.name}</b>
                <span className="text-[10px] text-emerald-800 font-mono">
                  {overview.nutritionPlan.dailyCalories} kcal · P:{overview.nutritionPlan.dailyProtein}g
                </span>
              </div>
            ) : (
              <span className="text-[10px] text-[#5B6470] block mt-0.5">
                لا يوجد نظام تغذية بعد
              </span>
            )}
          </div>
        </div>
      </div>

      {/* Body Weight Trend Summary */}
      {overview?.weightSummary && (
        <div className="bg-white border border-[#E1E5DF] rounded-xl p-2.5 text-[11px] flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <Scale className="h-3.5 w-3.5 text-[#14181F]" />
            <span className="font-bold text-[#14181F]">
              الوزن الحالي: {overview.weightSummary.currentWeight} كجم
            </span>
          </div>
          <span
            className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
              overview.weightSummary.weightChange > 0
                ? "bg-blue-50 text-blue-800"
                : overview.weightSummary.weightChange < 0
                ? "bg-emerald-50 text-emerald-800"
                : "bg-gray-100 text-gray-700"
            }`}
          >
            التغير: {overview.weightSummary.weightChange > 0 ? "+" : ""}
            {overview.weightSummary.weightChange} كجم ({overview.weightSummary.logsCount} قراءة)
          </span>
        </div>
      )}

      {/* Top Exercise 1RM & Progressive Overload */}
      {progressEntries.length > 0 && (
        <div className="bg-white border border-[#E1E5DF] rounded-xl p-2.5 space-y-1.5">
          <div className="text-[11px] font-bold text-[#14181F] flex items-center gap-1.5">
            <TrendingUp className="h-3.5 w-3.5 text-emerald-600" />
            <span>أرقام التطور والأوزان (1RM & Overload)</span>
          </div>
          <div className="space-y-1 max-h-40 overflow-y-auto">
            {progressEntries.slice(0, 6).map((ep) => (
              <div
                key={ep.exerciseName}
                className="p-2 rounded-lg bg-[#F8FAF6] border border-[#E1E5DF] text-[10px] flex items-center justify-between gap-2"
              >
                <div className="min-w-0">
                  <b className="text-[#14181F] block truncate">{ep.exerciseName}</b>
                  <span className="text-[#5B6470]">
                    أعلى وزن: <b>{ep.latestMaxWeight} كجم × {ep.latestBestReps}</b> · 1RM: <b>{ep.oneRepMax} كجم</b>
                  </span>
                </div>
                {ep.volumeDiff !== null && (
                  <Badge
                    variant={ep.volumeDiff >= 0 ? "g" : "r"}
                    className="text-[9px] shrink-0 font-mono"
                  >
                    {ep.volumeDiff >= 0 ? `+${ep.volumeDiff}` : ep.volumeDiff} كجم
                  </Badge>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Logged Workout Sessions */}
      <div className="bg-white border border-[#E1E5DF] rounded-xl p-2.5 space-y-1.5">
        <div className="flex items-center justify-between">
          <span className="text-[11px] font-bold text-[#14181F] flex items-center gap-1.5">
            <Calendar className="h-3.5 w-3.5 text-[#5B6470]" />
            <span>سجل التمارين المسجلة بواسطة المتدرب ({overview?.workoutLogs?.length || 0})</span>
          </span>
        </div>

        {!overview?.workoutLogs || overview.workoutLogs.length === 0 ? (
          <p className="text-[10px] text-[#5B6470] text-center py-2">
            لم يقم المتدرب بتسجيل أي جلسة تمرين حتى الآن
          </p>
        ) : (
          <div className="space-y-1.5 max-h-52 overflow-y-auto">
            {overview.workoutLogs.slice(0, 8).map((sess) => {
              const isOpen = expandedSessionId === sess.id;
              return (
                <div
                  key={sess.id}
                  className="rounded-lg bg-[#F8FAF6] border border-[#E1E5DF] overflow-hidden"
                >
                  <button
                    type="button"
                    onClick={() => setExpandedSessionId(isOpen ? null : sess.id)}
                    className="w-full p-2 flex items-center justify-between text-[11px] cursor-pointer hover:bg-[#F2F4F1]"
                  >
                    <div className="text-start">
                      <b className="text-[#14181F] block">{sess.dayName}</b>
                      <span className="text-[10px] text-[#5B6470]">
                        {new Date(sess.startedAt).toLocaleDateString("ar-EG")} ·{" "}
                        {sess.exercises.length} تمارين · حمل {sess.totalVolume.toLocaleString()} كجم
                      </span>
                    </div>
                    {isOpen ? (
                      <ChevronUp className="h-3.5 w-3.5 text-[#5B6470]" />
                    ) : (
                      <ChevronDown className="h-3.5 w-3.5 text-[#5B6470]" />
                    )}
                  </button>

                  {isOpen && (
                    <div className="p-2 pt-0 space-y-1.5 border-t border-[#E1E5DF]/70 bg-white">
                      {sess.exercises.map((ex) => (
                        <div key={ex.id} className="text-[10px] pt-1.5">
                          <b className="text-[#14181F] block">{ex.exerciseName}</b>
                          <div className="flex flex-wrap gap-1 mt-1">
                            {ex.sets.map((s) => (
                              <span
                                key={s.id}
                                className="px-1.5 py-0.5 rounded bg-[#F2F4F1] border border-[#E1E5DF] font-mono text-[#14181F]"
                              >
                                #{s.setNumber}: {s.weight}kg × {s.reps}
                                {s.rir !== null && s.rir !== undefined ? ` (RIR ${s.rir})` : ""}
                              </span>
                            ))}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
