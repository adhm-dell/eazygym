"use client";

import React, { useState, useEffect } from "react";
import { Badge, Button } from "@gym/ui";
import {
  BookMarked,
  Dumbbell,
  Utensils,
  Search,
  X,
  CheckCircle2,
  Loader2,
  Flame,
  Sparkles,
} from "lucide-react";
import {
  coachTrainingApi,
  type WorkoutPlanTemplate,
  type NutritionPlanTemplate,
} from "../api";
import { GOAL_LABELS_AR } from "./saved-plans-library";

interface AssignSavedPlanDialogProps {
  isOpen: boolean;
  onClose: () => void;
  memberId: string;
  memberName: string;
  initialKind?: "workout" | "nutrition";
  onSuccess: (msg: string) => void;
  onOpenAiBuilder?: () => void;
}

export function AssignSavedPlanDialog({
  isOpen,
  onClose,
  memberId,
  memberName,
  initialKind = "workout",
  onSuccess,
  onOpenAiBuilder,
}: AssignSavedPlanDialogProps) {
  const [kind, setKind] = useState<"workout" | "nutrition">(initialKind);
  const [workouts, setWorkouts] = useState<WorkoutPlanTemplate[]>([]);
  const [nutritions, setNutritions] = useState<NutritionPlanTemplate[]>([]);
  const [loading, setLoading] = useState(false);
  const [search, setSearch] = useState("");
  const [assigningId, setAssigningId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setKind(initialKind);
    setSearch("");
    setErrorMsg(null);
    setLoading(true);
    Promise.all([
      coachTrainingApi.listWorkoutTemplates().catch(() => []),
      coachTrainingApi.listNutritionTemplates().catch(() => []),
    ])
      .then(([w, n]) => {
        setWorkouts(Array.isArray(w) ? w : []);
        setNutritions(Array.isArray(n) ? n : []);
      })
      .finally(() => setLoading(false));
  }, [isOpen, initialKind]);

  if (!isOpen) return null;

  const q = search.trim().toLowerCase();
  const visibleWorkouts = workouts.filter(
    (t) =>
      !q ||
      t.name.toLowerCase().includes(q) ||
      (t.splitName || "").toLowerCase().includes(q) ||
      (t.tags || []).some((tag) => tag.toLowerCase().includes(q))
  );
  const visibleNutritions = nutritions.filter(
    (t) =>
      !q ||
      t.name.toLowerCase().includes(q) ||
      String(t.dailyCalories).includes(q) ||
      (t.tags || []).some((tag) => tag.toLowerCase().includes(q))
  );

  const handleAssign = async (
    planKind: "workout" | "nutrition",
    templateId: string,
    templateName: string
  ) => {
    setAssigningId(templateId);
    setErrorMsg(null);
    try {
      if (planKind === "workout") {
        await coachTrainingApi.assignWorkoutTemplate(templateId, {
          memberIds: [memberId],
        });
      } else {
        await coachTrainingApi.assignNutritionTemplate(templateId, {
          memberIds: [memberId],
        });
      }
      onSuccess(
        `تم إسناد ${planKind === "workout" ? "نظام التمرين" : "نظام التغذية"} "${templateName}" إلى ${memberName} بنجاح!`
      );
      onClose();
    } catch (err: any) {
      setErrorMsg(
        err?.response?.message || err?.message || "تعذر إسناد الخطة للمتدرب"
      );
    } finally {
      setAssigningId(null);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-[2px] flex items-center justify-center p-4">
      <div
        className="bg-white rounded-2xl border border-[#E1E5DF] w-full max-w-lg shadow-2xl overflow-hidden text-start"
        dir="rtl"
      >
        <div className="p-4 bg-[#14181F] text-white flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <BookMarked className="h-4 w-4 text-[#C6F24E] shrink-0" />
            <div className="min-w-0">
              <p className="text-[10px] text-[#C6F24E] font-bold">
                إسناد سريع من مكتبتي
              </p>
              <h4 className="text-sm font-black truncate">
                المتدرب: {memberName}
              </h4>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg bg-white/10 hover:bg-white/20 cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="p-4 space-y-3">
          {/* Switcher */}
          <div className="grid grid-cols-2 gap-1.5 bg-[#F2F4F1] p-1 rounded-xl text-xs font-bold">
            <button
              type="button"
              onClick={() => setKind("workout")}
              className={`py-2 rounded-lg flex items-center justify-center gap-1.5 cursor-pointer ${
                kind === "workout"
                  ? "bg-[#14181F] text-[#C6F24E]"
                  : "text-[#5B6470]"
              }`}
            >
              <Dumbbell className="h-3.5 w-3.5" />
              <span>أنظمة التدريب ({workouts.length})</span>
            </button>
            <button
              type="button"
              onClick={() => setKind("nutrition")}
              className={`py-2 rounded-lg flex items-center justify-center gap-1.5 cursor-pointer ${
                kind === "nutrition"
                  ? "bg-[#14181F] text-[#C6F24E]"
                  : "text-[#5B6470]"
              }`}
            >
              <Utensils className="h-3.5 w-3.5" />
              <span>أنظمة التغذية ({nutritions.length})</span>
            </button>
          </div>

          <div className="relative">
            <Search className="h-3.5 w-3.5 text-[#5B6470] absolute right-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="ابحث في الأنظمة المحفوظة..."
              className="w-full pr-9 pl-3 py-2 rounded-xl bg-[#F6F8F5] border border-[#E1E5DF] text-xs focus:outline-none focus:border-[#14181F]"
            />
          </div>

          {errorMsg && (
            <div className="p-2.5 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs font-bold">
              {errorMsg}
            </div>
          )}

          <div className="max-h-72 overflow-y-auto space-y-2">
            {loading ? (
              <div className="py-8 text-center text-xs text-[#5B6470] flex items-center justify-center gap-2">
                <Loader2 className="h-4 w-4 animate-spin" />
                <span>جاري تحميل الأنظمة...</span>
              </div>
            ) : kind === "workout" ? (
              visibleWorkouts.length === 0 ? (
                <div className="py-6 text-center space-y-2 bg-[#F9FAF8] rounded-xl border border-dashed border-[#E1E5DF]">
                  <p className="text-xs font-bold text-[#5B6470]">
                    لا توجد أنظمة تدريب محفوظة في مكتبتك بعد
                  </p>
                  {onOpenAiBuilder && (
                    <Button
                      type="button"
                      variant="lime"
                      size="sm"
                      onClick={() => {
                        onClose();
                        onOpenAiBuilder();
                      }}
                      className="text-xs font-black"
                    >
                      <Sparkles className="h-3.5 w-3.5 me-1" />
                      توليد نظام جديد بالـ AI
                    </Button>
                  )}
                </div>
              ) : (
                visibleWorkouts.map((tpl) => (
                  <div
                    key={tpl.id}
                    className="p-3 rounded-xl bg-[#F8FAF6] border border-[#E1E5DF] flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-black text-[#14181F] truncate">
                        {tpl.name}
                      </p>
                      <div className="flex items-center gap-1.5 flex-wrap mt-1 text-[10px] text-[#5B6470]">
                        <Badge variant="lime" className="text-[9px]">
                          {GOAL_LABELS_AR[tpl.goal] || tpl.goal}
                        </Badge>
                        <span>
                          {tpl.days.length} أيام · {tpl.weeks} أسابيع
                        </span>
                      </div>
                    </div>
                    <Button
                      type="button"
                      variant="default"
                      size="sm"
                      disabled={assigningId === tpl.id}
                      onClick={() => handleAssign("workout", tpl.id, tpl.name)}
                      className="shrink-0 bg-[#14181F] text-[#C6F24E] hover:bg-black text-xs font-bold rounded-xl"
                    >
                      {assigningId === tpl.id ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <>
                          <CheckCircle2 className="h-3.5 w-3.5 me-1" />
                          إسناد
                        </>
                      )}
                    </Button>
                  </div>
                ))
              )
            ) : visibleNutritions.length === 0 ? (
              <div className="py-6 text-center space-y-2 bg-[#F9FAF8] rounded-xl border border-dashed border-[#E1E5DF]">
                <p className="text-xs font-bold text-[#5B6470]">
                  لا توجد أنظمة تغذية محفوظة في مكتبتك بعد
                </p>
                {onOpenAiBuilder && (
                  <Button
                    type="button"
                    variant="lime"
                    size="sm"
                    onClick={() => {
                      onClose();
                      onOpenAiBuilder();
                    }}
                    className="text-xs font-black"
                  >
                    <Sparkles className="h-3.5 w-3.5 me-1" />
                    توليد نظام تغذية بالـ AI
                  </Button>
                )}
              </div>
            ) : (
              visibleNutritions.map((tpl) => (
                <div
                  key={tpl.id}
                  className="p-3 rounded-xl bg-[#F8FAF6] border border-[#E1E5DF] flex items-center justify-between gap-2"
                >
                  <div className="min-w-0">
                    <p className="text-xs font-black text-[#14181F] truncate">
                      {tpl.name}
                    </p>
                    <div className="flex items-center gap-1.5 flex-wrap mt-1 text-[10px] text-[#5B6470]">
                      <span className="px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-900 font-bold font-mono flex items-center gap-0.5">
                        <Flame className="h-2.5 w-2.5" />
                        {tpl.dailyCalories} kcal
                      </span>
                      <span className="font-mono">
                        P:{tpl.dailyProtein}g · C:{tpl.dailyCarbs}g · F:
                        {tpl.dailyFat}g
                      </span>
                    </div>
                  </div>
                  <Button
                    type="button"
                    variant="default"
                    size="sm"
                    disabled={assigningId === tpl.id}
                    onClick={() => handleAssign("nutrition", tpl.id, tpl.name)}
                    className="shrink-0 bg-emerald-700 text-white hover:bg-emerald-800 text-xs font-bold rounded-xl"
                  >
                    {assigningId === tpl.id ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <>
                        <CheckCircle2 className="h-3.5 w-3.5 me-1" />
                        إسناد
                      </>
                    )}
                  </Button>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
