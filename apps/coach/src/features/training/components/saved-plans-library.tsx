"use client";

import React, { useState, useEffect, useMemo } from "react";
import Link from "next/link";
import { Badge, Button, SearchableSelect } from "@gym/ui";
import {
  BookMarked,
  Dumbbell,
  Utensils,
  Search,
  UserPlus,
  Trash2,
  Eye,
  Sparkles,
  Flame,
  Check,
  X,
  Loader2,
  Users,
  Tag,
  CheckCircle2,
  Plus,
} from "lucide-react";
import type { AiCoachingMode } from "@gym/contracts";
import type { Trainee } from "../../trainees/api";
import {
  coachTrainingApi,
  type WorkoutPlanTemplate,
  type NutritionPlanTemplate,
} from "../api";

export const GOAL_LABELS_AR: Record<string, string> = {
  BULK: "تضخيم عضلي",
  CUT: "تنشيف وحرق دهون",
  BODY_RECOMP: "إعادة تشكيل الجسم",
  STRENGTH: "قوة بدنية",
  MAINTENANCE: "ثبات ولياقة",
};

interface SavedPlansLibraryProps {
  trainees: Trainee[];
  preselectedMemberId?: string | null;
  onAssigned?: (msg: string) => void;
  onOpenAiWithPrompt?: (opts: {
    mode: AiCoachingMode;
    prompt: string;
    memberId?: string | null;
  }) => void;
}

export function SavedPlansLibrary({
  trainees,
  preselectedMemberId,
  onAssigned,
  onOpenAiWithPrompt,
}: SavedPlansLibraryProps) {
  const [planKind, setPlanKind] = useState<"workout" | "nutrition">("workout");
  const [workoutTemplates, setWorkoutTemplates] = useState<
    WorkoutPlanTemplate[]
  >([]);
  const [nutritionTemplates, setNutritionTemplates] = useState<
    NutritionPlanTemplate[]
  >([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState("");
  const [goalFilter, setGoalFilter] = useState<string>("ALL");

  // Assign modal state
  const [assignTarget, setAssignTarget] = useState<{
    kind: "workout" | "nutrition";
    id: string;
    name: string;
  } | null>(null);
  const [selectedMemberIds, setSelectedMemberIds] = useState<string[]>([]);
  const [assignSearch, setAssignSearch] = useState("");
  const [assignCustomName, setAssignCustomName] = useState("");
  const [assigning, setAssigning] = useState(false);

  // Delete confirm
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  // Feedback
  const [feedback, setFeedback] = useState<{
    text: string;
    isError?: boolean;
  } | null>(null);

  const showLocalFeedback = (text: string, isError = false) => {
    setFeedback({ text, isError });
    setTimeout(() => setFeedback(null), 4500);
  };

  const loadTemplates = async () => {
    setLoading(true);
    try {
      const [wt, nt] = await Promise.all([
        coachTrainingApi.listWorkoutTemplates().catch(() => []),
        coachTrainingApi.listNutritionTemplates().catch(() => []),
      ]);
      setWorkoutTemplates(Array.isArray(wt) ? wt : []);
      setNutritionTemplates(Array.isArray(nt) ? nt : []);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadTemplates();
  }, []);

  const filteredWorkouts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return workoutTemplates.filter((t) => {
      if (goalFilter !== "ALL" && t.goal !== goalFilter) return false;
      if (!q) return true;
      return (
        t.name.toLowerCase().includes(q) ||
        (t.splitName || "").toLowerCase().includes(q) ||
        (t.notes || "").toLowerCase().includes(q) ||
        (t.tags || []).some((tag) => tag.toLowerCase().includes(q))
      );
    });
  }, [workoutTemplates, searchQuery, goalFilter]);

  const filteredNutritions = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return nutritionTemplates.filter((t) => {
      if (goalFilter !== "ALL" && t.goal !== goalFilter) return false;
      if (!q) return true;
      return (
        t.name.toLowerCase().includes(q) ||
        (t.dietType || "").toLowerCase().includes(q) ||
        String(t.dailyCalories).includes(q) ||
        (t.notes || "").toLowerCase().includes(q) ||
        (t.tags || []).some((tag) => tag.toLowerCase().includes(q))
      );
    });
  }, [nutritionTemplates, searchQuery, goalFilter]);

  const openAssignModal = (
    kind: "workout" | "nutrition",
    id: string,
    name: string
  ) => {
    setAssignTarget({ kind, id, name });
    setAssignCustomName(name);
    setAssignSearch("");
    setSelectedMemberIds(
      preselectedMemberId &&
        trainees.some((t) => t.memberId === preselectedMemberId)
        ? [preselectedMemberId]
        : []
    );
  };

  const toggleMemberForAssign = (memberId: string) => {
    setSelectedMemberIds((prev) =>
      prev.includes(memberId)
        ? prev.filter((id) => id !== memberId)
        : [...prev, memberId]
    );
  };

  const handleConfirmAssign = async () => {
    if (!assignTarget || selectedMemberIds.length === 0) return;
    setAssigning(true);
    try {
      const payload = {
        memberIds: selectedMemberIds,
        customName: assignCustomName.trim() || undefined,
      };
      const res =
        assignTarget.kind === "workout"
          ? await coachTrainingApi.assignWorkoutTemplate(
              assignTarget.id,
              payload
            )
          : await coachTrainingApi.assignNutritionTemplate(
              assignTarget.id,
              payload
            );

      const label =
        assignTarget.kind === "workout" ? "نظام التمرين" : "نظام التغذية";
      const msg = `تم إسناد ${label} "${assignCustomName.trim() || assignTarget.name}" إلى ${res.assignedCount} متدرب بنجاح وإرسال إشعار فوري لهم!`;
      showLocalFeedback(msg);
      onAssigned?.(msg);
      setAssignTarget(null);
      await loadTemplates();
    } catch (err: any) {
      showLocalFeedback(
        err?.response?.message || err?.message || "تعذر إسناد الخطة",
        true
      );
    } finally {
      setAssigning(false);
    }
  };

  const handleDelete = async (kind: "workout" | "nutrition", id: string) => {
    setDeletingId(id);
    try {
      if (kind === "workout") {
        await coachTrainingApi.deleteWorkoutPlan(id);
      } else {
        await coachTrainingApi.deleteNutritionPlan(id);
      }
      setConfirmDeleteId(null);
      showLocalFeedback("تم حذف القالب من المكتبة");
      await loadTemplates();
    } catch (err: any) {
      showLocalFeedback(err?.message || "تعذر حذف القالب", true);
    } finally {
      setDeletingId(null);
    }
  };

  const filteredTraineesForAssign = useMemo(() => {
    const q = assignSearch.trim().toLowerCase();
    if (!q) return trainees;
    return trainees.filter(
      (t) =>
        (t.member?.name || "").toLowerCase().includes(q) ||
        (t.member?.code || "").toLowerCase().includes(q) ||
        (t.member?.phone || "").includes(q)
    );
  }, [trainees, assignSearch]);

  return (
    <div className="space-y-3 text-start">
      {/* Header Card */}
      <div className="bg-white border border-[#E1E5DF] rounded-2xl p-3.5 space-y-3 shadow-xs">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-2">
            <div className="h-9 w-9 rounded-xl bg-[#14181F] text-[#C6F24E] flex items-center justify-center shrink-0">
              <BookMarked className="h-4 w-4" />
            </div>
            <div>
              <h3 className="text-sm font-black text-[#14181F]">
                مكتبة الأنظمة المحفوظة (Saved Plans Library)
              </h3>
              <p className="text-[11px] text-[#5B6470]">
                احفظ خطط الـ AI هنا وأسندها لمتدرب واحد أو عدة متدربين بضغطة زر
              </p>
            </div>
          </div>

          {onOpenAiWithPrompt && (
            <button
              type="button"
              onClick={() =>
                onOpenAiWithPrompt({
                  mode: planKind === "workout" ? "WORKOUT" : "NUTRITION",
                  prompt:
                    planKind === "workout"
                      ? "صمم لي نظام تمرين احترافي جديد لأحفظه في مكتبتي"
                      : "صمم لي نظام تغذية متكامل بالبدائل لأحفظه في مكتبتي",
                })
              }
              className="px-3 py-1.5 rounded-xl bg-[#C6F24E] text-[#14181F] text-xs font-black hover:bg-[#b5e03e] transition-colors flex items-center gap-1 cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>توليد خطة جديدة بالـ AI</span>
            </button>
          )}
        </div>

        {/* Workout vs Nutrition Switcher */}
        <div className="grid grid-cols-2 gap-1.5 bg-[#F2F4F1] p-1 rounded-xl text-xs font-bold">
          <button
            type="button"
            onClick={() => setPlanKind("workout")}
            className={`py-2 rounded-lg flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
              planKind === "workout"
                ? "bg-[#14181F] text-[#C6F24E] shadow-xs"
                : "text-[#5B6470] hover:text-[#14181F]"
            }`}
          >
            <Dumbbell className="h-3.5 w-3.5" />
            <span>أنظمة التدريب</span>
            <span className="px-1.5 py-0.5 rounded-full text-[10px] font-mono bg-white/15">
              {workoutTemplates.length}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setPlanKind("nutrition")}
            className={`py-2 rounded-lg flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
              planKind === "nutrition"
                ? "bg-[#14181F] text-[#C6F24E] shadow-xs"
                : "text-[#5B6470] hover:text-[#14181F]"
            }`}
          >
            <Utensils className="h-3.5 w-3.5" />
            <span>أنظمة التغذية</span>
            <span className="px-1.5 py-0.5 rounded-full text-[10px] font-mono bg-white/15">
              {nutritionTemplates.length}
            </span>
          </button>
        </div>

        {/* Search & Goal Filter */}
        <div className="flex flex-col sm:flex-row gap-2">
          <div className="relative flex-1">
            <Search className="h-3.5 w-3.5 text-[#5B6470] absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={
                planKind === "workout"
                  ? "ابحث باسم النظام، التقسيمة (PPL / Upper-Lower)، أو الوسوم..."
                  : "ابحث باسم النظام، السعرات (مثل 2200)، نوع الدايت، أو الوسوم..."
              }
              className="w-full pr-9 pl-3 py-2 text-xs bg-[#F6F8F5] border border-[#E1E5DF] rounded-xl focus:outline-none focus:border-[#14181F]"
            />
          </div>
          <div className="sm:w-44">
            <SearchableSelect
              value={goalFilter}
              onChange={(e) => setGoalFilter(e.target.value)}
              className="w-full bg-[#F6F8F5] border border-[#E1E5DF] rounded-xl px-3 py-2 text-xs font-bold"
            >
              <option value="ALL">كل الأهداف</option>
              <option value="BULK">تضخيم عضلي</option>
              <option value="CUT">تنشيف وحرق دهون</option>
              <option value="BODY_RECOMP">إعادة تشكيل الجسم</option>
              <option value="STRENGTH">قوة بدنية</option>
              <option value="MAINTENANCE">ثبات ولياقة</option>
            </SearchableSelect>
          </div>
        </div>
      </div>

      {/* Feedback Banner */}
      {feedback && (
        <div
          className={`p-3 rounded-xl border text-xs font-bold flex items-center gap-2 ${
            feedback.isError
              ? "bg-red-50 border-red-200 text-red-700"
              : "bg-emerald-50 border-emerald-200 text-emerald-800"
          }`}
        >
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{feedback.text}</span>
        </div>
      )}

      {/* Templates Grid / List */}
      {loading ? (
        <div className="bg-white border border-[#E1E5DF] rounded-2xl p-8 text-center text-xs text-[#5B6470] flex items-center justify-center gap-2">
          <Loader2 className="h-4 w-4 animate-spin" />
          <span>جاري تحميل مكتبة الأنظمة...</span>
        </div>
      ) : planKind === "workout" ? (
        filteredWorkouts.length === 0 ? (
          <div className="bg-white border border-dashed border-[#E1E5DF] rounded-2xl p-8 text-center space-y-2.5">
            <div className="h-11 w-11 rounded-2xl bg-[#F2F4F1] text-[#5B6470] flex items-center justify-center mx-auto">
              <Dumbbell className="h-5 w-5" />
            </div>
            <p className="text-sm font-black text-[#14181F]">
              لا توجد أنظمة تدريب محفوظة بعد
            </p>
            <p className="text-xs text-[#5B6470] max-w-sm mx-auto">
              صمم أي نظام تمرين بالـ AI واضغط «حفظ في مكتبتي» لتتمكن من إعادة
              إسناده لأي متدرب لاحقاً في ثوانٍ.
            </p>
            {onOpenAiWithPrompt && (
              <Button
                type="button"
                variant="lime"
                size="sm"
                onClick={() =>
                  onOpenAiWithPrompt({
                    mode: "WORKOUT",
                    prompt: "اعمل نظام تضخيم عضلي 4 أيام Push Pull Legs + Upper",
                  })
                }
                className="font-black text-xs rounded-xl"
              >
                <Sparkles className="h-3.5 w-3.5 me-1" />
                توليد أول نظام تمرين بالـ AI
              </Button>
            )}
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {filteredWorkouts.map((tpl) => {
              const totalExercises = tpl.days.reduce(
                (acc, d) => acc + d.exercises.length,
                0
              );

              return (
                <div
                  key={tpl.id}
                  className="bg-white border border-[#E1E5DF] rounded-2xl p-4 space-y-3 shadow-xs hover:border-[#14181F]/40 transition-all flex flex-col justify-between"
                >
                  <div className="space-y-2.5">
                    {/* Top Row */}
                    <div className="flex items-start justify-between gap-2">
                      <Link
                        href={`/plans/workout/${tpl.id}`}
                        className="min-w-0 group"
                      >
                        <div className="flex items-center gap-1.5">
                          <Dumbbell className="h-4 w-4 text-[#14181F] shrink-0" />
                          <h4 className="text-sm font-black text-[#14181F] group-hover:underline leading-snug line-clamp-2">
                            {tpl.name}
                          </h4>
                        </div>
                        <p className="text-[11px] text-[#5B6470] mt-1">
                          {tpl.splitName || "برنامج متكامل"} · {tpl.days.length}{" "}
                          أيام · {totalExercises} تمرين · {tpl.weeks} أسابيع
                        </p>
                      </Link>
                      <Badge variant="lime" className="text-[10px] shrink-0">
                        {GOAL_LABELS_AR[tpl.goal] || tpl.goal}
                      </Badge>
                    </div>

                    {/* Days Preview Chips */}
                    {tpl.days.length > 0 && (
                      <div className="flex flex-wrap gap-1">
                        {tpl.days.slice(0, 5).map((d) => (
                          <span
                            key={d.id}
                            className="px-2 py-0.5 rounded-md bg-[#F6F8F5] border border-[#E1E5DF] text-[10px] font-semibold text-[#5B6470]"
                          >
                            {d.name}
                          </span>
                        ))}
                        {tpl.days.length > 5 && (
                          <span className="px-2 py-0.5 rounded-md bg-[#F6F8F5] text-[10px] text-[#5B6470]">
                            +{tpl.days.length - 5}
                          </span>
                        )}
                      </div>
                    )}

                    {/* Tags & Usage Metrics */}
                    <div className="flex items-center justify-between gap-2 flex-wrap text-[10px]">
                      <div className="flex flex-wrap gap-1">
                        {tpl.workoutPlace && (
                          <span className="px-2 py-0.5 rounded-md bg-[#F2F4F1] text-[#14181F] font-bold">
                            {tpl.workoutPlace === "home" ? "🏠 منزلي" : "🏋️ جيم"}
                          </span>
                        )}
                        {(tpl.tags || []).map((tag) => (
                          <span
                            key={tag}
                            className="px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-800 border border-emerald-200 font-bold flex items-center gap-0.5"
                          >
                            <Tag className="h-2.5 w-2.5" />
                            {tag}
                          </span>
                        ))}
                      </div>
                      <span className="text-[#5B6470] font-bold flex items-center gap-1">
                        <Users className="h-3 w-3" />
                        <span>
                          مُسنَد لـ {tpl.assignedActiveCount || 0} نشط
                        </span>
                      </span>
                    </div>
                  </div>

                  {/* Clean Actions Bar */}
                  <div className="flex items-center gap-1.5 flex-wrap pt-2.5 border-t border-[#F0F2EE]">
                    <button
                      type="button"
                      onClick={() =>
                        openAssignModal("workout", tpl.id, tpl.name)
                      }
                      className="flex-1 min-w-[125px] py-2 px-3 rounded-xl bg-[#14181F] text-[#C6F24E] hover:bg-black text-xs font-black flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
                    >
                      <UserPlus className="h-3.5 w-3.5" />
                      <span>إسناد لمتدربين</span>
                    </button>

                    <Link
                      href={`/plans/workout/${tpl.id}`}
                      className="py-2 px-3 rounded-xl bg-[#C6F24E]/30 hover:bg-[#C6F24E]/50 border border-[#C6F24E] text-[#14181F] text-xs font-black flex items-center gap-1.5 transition-colors"
                    >
                      <Eye className="h-3.5 w-3.5" />
                      <span>التفاصيل والتعديل</span>
                    </Link>

                    {onOpenAiWithPrompt && (
                      <button
                        type="button"
                        onClick={() =>
                          onOpenAiWithPrompt({
                            mode: "WORKOUT",
                            prompt: `أريد تعديل نظام التمرين المحفوظ "${tpl.name}" (${tpl.days.length} أيام، الهدف: ${GOAL_LABELS_AR[tpl.goal] || tpl.goal}، الأيام: ${tpl.days.map((d) => d.name).join(" - ")}). أريد تطويره أو تخصيصه كالتالي: `,
                          })
                        }
                        className="p-2 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 hover:bg-amber-100 cursor-pointer"
                        title="تطوير القالب بالـ AI"
                      >
                        <Sparkles className="h-3.5 w-3.5" />
                      </button>
                    )}

                    {confirmDeleteId === tpl.id ? (
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          disabled={deletingId === tpl.id}
                          onClick={() => handleDelete("workout", tpl.id)}
                          className="px-2 py-1.5 rounded-lg bg-red-600 text-white text-[10px] font-bold cursor-pointer"
                        >
                          {deletingId === tpl.id ? "..." : "تأكيد"}
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="px-2 py-1.5 rounded-lg bg-[#F2F4F1] text-[#5B6470] text-[10px] font-bold cursor-pointer"
                        >
                          لا
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(tpl.id)}
                        className="p-2 rounded-xl bg-white border border-[#E1E5DF] text-[#5B6470] hover:text-red-600 hover:border-red-200 cursor-pointer"
                        title="حذف القالب"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )
      ) : filteredNutritions.length === 0 ? (
        <div className="bg-white border border-dashed border-[#E1E5DF] rounded-2xl p-8 text-center space-y-2.5">
          <div className="h-11 w-11 rounded-2xl bg-emerald-50 text-emerald-700 flex items-center justify-center mx-auto">
            <Utensils className="h-5 w-5" />
          </div>
          <p className="text-sm font-black text-[#14181F]">
            لا توجد أنظمة تغذية محفوظة بعد
          </p>
          <p className="text-xs text-[#5B6470] max-w-sm mx-auto">
            صمم أي نظام غذائي بالـ AI (مع بدائل الجرامات والماكروز) واضغط «حفظ
            في مكتبتي» لتسنده لأي عميل لاحقاً بضغطة واحدة.
          </p>
          {onOpenAiWithPrompt && (
            <Button
              type="button"
              variant="lime"
              size="sm"
              onClick={() =>
                onOpenAiWithPrompt({
                  mode: "NUTRITION",
                  prompt:
                    "اعمل نظام تغذية 2200 سعرة عالي البروتين ومناسب للأكل المصري مع بدائل لكل وجبة",
                })
              }
              className="font-black text-xs rounded-xl"
            >
              <Sparkles className="h-3.5 w-3.5 me-1" />
              توليد أول نظام تغذية بالـ AI
            </Button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {filteredNutritions.map((tpl) => (
            <div
              key={tpl.id}
              className="bg-white border border-[#E1E5DF] rounded-2xl p-4 space-y-3 shadow-xs hover:border-emerald-600/50 transition-all flex flex-col justify-between"
            >
              <div className="space-y-2.5">
                {/* Top Row */}
                <div className="flex items-start justify-between gap-2">
                  <Link
                    href={`/plans/nutrition/${tpl.id}`}
                    className="min-w-0 group"
                  >
                    <div className="flex items-center gap-1.5">
                      <Utensils className="h-4 w-4 text-emerald-700 shrink-0" />
                      <h4 className="text-sm font-black text-[#14181F] group-hover:underline leading-snug line-clamp-2">
                        {tpl.name}
                      </h4>
                    </div>
                    <p className="text-[11px] text-[#5B6470] mt-1">
                      {GOAL_LABELS_AR[tpl.goal] || tpl.goal} ·{" "}
                      {tpl.dietType || "متوازن"} · {tpl.weeks} أسابيع
                    </p>
                  </Link>
                  <span className="text-[11px] font-black px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-900 flex items-center gap-1 shrink-0 font-mono">
                    <Flame className="h-3 w-3" />
                    {tpl.dailyCalories} kcal
                  </span>
                </div>

                {/* Macro Strip */}
                <div className="grid grid-cols-3 gap-1.5 text-center text-[10px]">
                  <div className="p-1.5 rounded-lg bg-blue-50 text-blue-900 font-bold font-mono">
                    بروتين: {tpl.dailyProtein}g
                  </div>
                  <div className="p-1.5 rounded-lg bg-amber-50 text-amber-900 font-bold font-mono">
                    كارب: {tpl.dailyCarbs}g
                  </div>
                  <div className="p-1.5 rounded-lg bg-rose-50 text-rose-900 font-bold font-mono">
                    دهون: {tpl.dailyFat}g
                  </div>
                </div>

                {/* Tags & Usage */}
                <div className="flex items-center justify-between gap-2 flex-wrap text-[10px]">
                  <div className="flex flex-wrap gap-1">
                    {(tpl.tags || []).map((tag) => (
                      <span
                        key={tag}
                        className="px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-800 border border-emerald-200 font-bold flex items-center gap-0.5"
                      >
                        <Tag className="h-2.5 w-2.5" />
                        {tag}
                      </span>
                    ))}
                  </div>
                  <span className="text-[#5B6470] font-bold flex items-center gap-1">
                    <Users className="h-3 w-3" />
                    <span>مُسنَد لـ {tpl.assignedActiveCount || 0} نشط</span>
                  </span>
                </div>
              </div>

              {/* Actions Bar */}
              <div className="flex items-center gap-1.5 flex-wrap pt-2.5 border-t border-[#F0F2EE]">
                <button
                  type="button"
                  onClick={() => openAssignModal("nutrition", tpl.id, tpl.name)}
                  className="flex-1 min-w-[125px] py-2 px-3 rounded-xl bg-emerald-700 text-white hover:bg-emerald-800 text-xs font-black flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
                >
                  <UserPlus className="h-3.5 w-3.5" />
                  <span>إسناد لمتدربين</span>
                </button>

                <Link
                  href={`/plans/nutrition/${tpl.id}`}
                  className="py-2 px-3 rounded-xl bg-emerald-50 hover:bg-emerald-100 border border-emerald-300 text-emerald-950 text-xs font-black flex items-center gap-1.5 transition-colors"
                >
                  <Eye className="h-3.5 w-3.5" />
                  <span>التفاصيل والتعديل</span>
                </Link>

                {onOpenAiWithPrompt && (
                  <button
                    type="button"
                    onClick={() =>
                      onOpenAiWithPrompt({
                        mode: "NUTRITION",
                        prompt: `أريد تعديل نظام التغذية المحفوظ "${tpl.name}" (${tpl.dailyCalories} سعرة، بروتين ${tpl.dailyProtein}g، كارب ${tpl.dailyCarbs}g، دهون ${tpl.dailyFat}g). أريد تعديله كالتالي: `,
                      })
                    }
                    className="p-2 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 hover:bg-amber-100 cursor-pointer"
                    title="تطوير القالب بالـ AI"
                  >
                    <Sparkles className="h-3.5 w-3.5" />
                  </button>
                )}

                {confirmDeleteId === tpl.id ? (
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      disabled={deletingId === tpl.id}
                      onClick={() => handleDelete("nutrition", tpl.id)}
                      className="px-2 py-1.5 rounded-lg bg-red-600 text-white text-[10px] font-bold cursor-pointer"
                    >
                      {deletingId === tpl.id ? "..." : "تأكيد"}
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteId(null)}
                      className="px-2 py-1.5 rounded-lg bg-[#F2F4F1] text-[#5B6470] text-[10px] font-bold cursor-pointer"
                    >
                      لا
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteId(tpl.id)}
                    className="p-2 rounded-xl bg-white border border-[#E1E5DF] text-[#5B6470] hover:text-red-600 hover:border-red-200 cursor-pointer"
                    title="حذف القالب"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Multi-Assign Modal */}
      {assignTarget && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-[2px] flex items-center justify-center p-4">
          <div
            className="bg-white rounded-2xl border border-[#E1E5DF] w-full max-w-md shadow-2xl overflow-hidden text-start"
            dir="rtl"
          >
            <div className="p-4 bg-[#14181F] text-white flex items-center justify-between">
              <div className="min-w-0">
                <p className="text-[10px] text-[#C6F24E] font-bold">
                  {assignTarget.kind === "workout"
                    ? "إسناد نظام تدريب محفوظ"
                    : "إسناد نظام تغذية محفوظ"}
                </p>
                <h4 className="text-sm font-black truncate">
                  {assignTarget.name}
                </h4>
              </div>
              <button
                type="button"
                onClick={() => setAssignTarget(null)}
                className="p-1.5 rounded-lg bg-white/10 hover:bg-white/20 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="p-4 space-y-3">
              <div>
                <label className="text-[11px] font-bold text-[#5B6470] block mb-1">
                  اسم الخطة للمتدرب (اختياري — اتركه كما هو أو خصصه):
                </label>
                <input
                  type="text"
                  value={assignCustomName}
                  onChange={(e) => setAssignCustomName(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-[#F6F8F5] border border-[#E1E5DF] text-xs font-bold focus:outline-none focus:border-[#14181F]"
                />
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <label className="text-[11px] font-bold text-[#14181F]">
                    اختر المتدربين ({selectedMemberIds.length} محدد):
                  </label>
                  {trainees.length > 0 && (
                    <button
                      type="button"
                      onClick={() =>
                        setSelectedMemberIds(
                          selectedMemberIds.length === trainees.length
                            ? []
                            : trainees.map((t) => t.memberId)
                        )
                      }
                      className="text-[10px] font-bold text-emerald-700 hover:underline cursor-pointer"
                    >
                      {selectedMemberIds.length === trainees.length
                        ? "إلغاء تحديد الكل"
                        : "تحديد الكل"}
                    </button>
                  )}
                </div>

                <div className="relative">
                  <Search className="h-3.5 w-3.5 text-[#5B6470] absolute right-2.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={assignSearch}
                    onChange={(e) => setAssignSearch(e.target.value)}
                    placeholder="ابحث بالاسم أو الكود أو الهاتف..."
                    className="w-full pr-8 pl-3 py-1.5 rounded-xl bg-[#F6F8F5] border border-[#E1E5DF] text-xs focus:outline-none focus:border-[#14181F]"
                  />
                </div>

                <div className="max-h-56 overflow-y-auto space-y-1.5 border border-[#E1E5DF] rounded-xl p-2 bg-[#F9FAF8]">
                  {filteredTraineesForAssign.length === 0 ? (
                    <p className="text-xs text-center text-[#5B6470] py-4">
                      لا يوجد متدربين مطابقين للبحث
                    </p>
                  ) : (
                    filteredTraineesForAssign.map((t) => {
                      const checked = selectedMemberIds.includes(t.memberId);
                      return (
                        <button
                          key={t.memberId}
                          type="button"
                          onClick={() => toggleMemberForAssign(t.memberId)}
                          className={`w-full p-2.5 rounded-xl border flex items-center justify-between gap-2 text-start transition-all cursor-pointer ${
                            checked
                              ? "bg-[#14181F] text-white border-[#14181F]"
                              : "bg-white text-[#14181F] border-[#E1E5DF] hover:border-[#14181F]/40"
                          }`}
                        >
                          <div className="min-w-0">
                            <p className="text-xs font-bold truncate">
                              {t.member?.name || "متدرب"}
                            </p>
                            <p
                              className={`text-[10px] ${
                                checked ? "text-white/75" : "text-[#5B6470]"
                              }`}
                            >
                              كود: {t.member?.code || "—"} ·{" "}
                              {t.subscription?.planName || "متدرب"}
                            </p>
                          </div>
                          <span
                            className={`h-5 w-5 rounded-md flex items-center justify-center shrink-0 border ${
                              checked
                                ? "bg-[#C6F24E] border-[#C6F24E] text-[#14181F]"
                                : "bg-[#F2F4F1] border-[#E1E5DF]"
                            }`}
                          >
                            {checked && <Check className="h-3.5 w-3.5" />}
                          </span>
                        </button>
                      );
                    })
                  )}
                </div>
              </div>

              <p className="text-[10px] text-[#5B6470] bg-[#F2F4F1] p-2 rounded-lg">
                💡 يتم إنشاء نسخة مستقلة لكل متدرب وتفعيلها تلقائياً مع إرسال
                إشعار فوري على حسابه، دون التأثير على القالب المحفوظ في مكتبتك.
              </p>

              <div className="flex items-center gap-2 pt-1">
                <Button
                  type="button"
                  variant="lime"
                  disabled={assigning || selectedMemberIds.length === 0}
                  onClick={handleConfirmAssign}
                  className="flex-1 font-black text-xs rounded-xl py-2.5"
                >
                  {assigning ? (
                    <Loader2 className="h-4 w-4 animate-spin me-1.5" />
                  ) : (
                    <UserPlus className="h-4 w-4 me-1.5" />
                  )}
                  <span>
                    تأكيد الإسناد ({selectedMemberIds.length} متدرب)
                  </span>
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setAssignTarget(null)}
                  className="text-xs font-bold rounded-xl"
                >
                  إلغاء
                </Button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
