"use client";

import React, { useState, useEffect, useMemo } from "react";
import { useParams, useRouter } from "next/navigation";
import { Badge, Button, SearchableSelect } from "@gym/ui";
import {
  ArrowRight,
  Dumbbell,
  Utensils,
  Edit3,
  Trash2,
  UserPlus,
  BookMarked,
  Flame,
  Clock,
  Check,
  X,
  Plus,
  Loader2,
  AlertCircle,
  CheckCircle2,
  Users,
  Tag,
  ArrowLeftRight,
  Save,
  Search,
  Layers,
  Calculator,
  BarChart3,
  Video,
  ExternalLink,
  PlayCircle,
} from "lucide-react";
import type {
  TrainingGoal,
  FitnessLevel,
  NasmPhase,
  MuscleGroupItem,
  MuscleWeeklyVolumeItem,
} from "@gym/contracts";
import {
  coachTrainingApi,
  type WorkoutPlanTemplate,
  type NutritionPlanTemplate,
} from "../../../../../features/training/api";
import { traineesApi, type Trainee } from "../../../../../features/trainees/api";
import { GOAL_LABELS_AR } from "../../../../../features/training/components/saved-plans-library";

const PHASE_LABELS_AR: Record<string, string> = {
  STABILIZATION: "تأسيس وثبات",
  STRENGTH_ENDURANCE: "تحمّل عضلي",
  HYPERTROPHY: "تضخيم عضلي",
  MAX_STRENGTH: "قوة قصوى",
  POWER: "قوة انفجارية",
  LOW_VOLUME_HIGH_INTENSITY: "حجم منخفض شدة عالية (HIT)",
};

const LEVEL_LABELS_AR: Record<string, string> = {
  BEGINNER: "مبتدئ",
  INTERMEDIATE: "متوسط",
  ADVANCED: "متقدم",
};

function normalizeVideoUrl(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return "";
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  if (/^[a-z0-9.-]+\.[a-z]{2,}(\/|$)/i.test(trimmed)) {
    return `https://${trimmed}`;
  }
  return trimmed;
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
  return "رابط فيديو";
}

interface EditableWorkoutExercise {
  muscleGroupId: string;
  exerciseName: string;
  exerciseNameAr: string;
  targetMuscle: string;
  equipment: string;
  sets: number;
  repsMin: number;
  repsMax: number;
  restSeconds: number;
  tempo: string;
  rirTarget: string;
  videoUrl: string;
  notes: string;
  alternatives: any[];
}

interface EditableWorkoutDay {
  name: string;
  targetMuscles: string[];
  exercises: EditableWorkoutExercise[];
}

interface EditableNutritionFood {
  foodName: string;
  foodNameAr: string;
  quantity: number;
  unit: string;
  calories: number;
  protein: number;
  carbs: number;
  fat: number;
  notes: string;
  alternatives: any[];
}

interface EditableNutritionMeal {
  name: string;
  time: string;
  foods: EditableNutritionFood[];
}

interface EditableNutritionDay {
  name: string;
  dayType: string;
  meals: EditableNutritionMeal[];
}

export default function PlanDetailPage() {
  const params = useParams<{ kind: string; id: string }>();
  const router = useRouter();
  const kind = params?.kind === "nutrition" ? "nutrition" : "workout";
  const planId = params?.id || "";

  const [workoutPlan, setWorkoutPlan] = useState<WorkoutPlanTemplate | null>(
    null
  );
  const [nutritionPlan, setNutritionPlan] =
    useState<NutritionPlanTemplate | null>(null);
  const [muscleGroups, setMuscleGroups] = useState<MuscleGroupItem[]>([]);
  const [trainees, setTrainees] = useState<Trainee[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  // View controls
  const [selectedDayIdx, setSelectedDayIdx] = useState<number>(-1); // -1 = All days
  const [openVideoExId, setOpenVideoExId] = useState<string | null>(null);
  const [isEditing, setIsEditing] = useState(false);
  const [isSaving, setIsSaving] = useState(false);

  // Delete confirmation modal
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);

  // Save member plan as template
  const [isSavingTemplate, setIsSavingTemplate] = useState(false);

  // Assign modal
  const [showAssignModal, setShowAssignModal] = useState(false);
  const [selectedMemberIds, setSelectedMemberIds] = useState<string[]>([]);
  const [assignSearch, setAssignSearch] = useState("");
  const [assignCustomName, setAssignCustomName] = useState("");
  const [isAssigning, setIsAssigning] = useState(false);

  // Editable form state (shared + workout + nutrition)
  const [formName, setFormName] = useState("");
  const [formGoal, setFormGoal] = useState<TrainingGoal>("BULK");
  const [formWeeks, setFormWeeks] = useState<number>(4);
  const [formTagsText, setFormTagsText] = useState("");
  const [formNotes, setFormNotes] = useState("");

  // Workout-specific edit fields
  const [formSplitName, setFormSplitName] = useState("");
  const [formPlace, setFormPlace] = useState("gym");
  const [formPhase, setFormPhase] = useState<string>("");
  const [formLevel, setFormLevel] = useState<string>("");
  const [editWorkoutDays, setEditWorkoutDays] = useState<EditableWorkoutDay[]>(
    []
  );

  // Nutrition-specific edit fields
  const [formDietType, setFormDietType] = useState("balanced");
  const [formCalories, setFormCalories] = useState<number>(2000);
  const [formProtein, setFormProtein] = useState<number>(150);
  const [formCarbs, setFormCarbs] = useState<number>(200);
  const [formFat, setFormFat] = useState<number>(65);
  const [editNutritionDays, setEditNutritionDays] = useState<
    EditableNutritionDay[]
  >([]);

  const showToast = (msg: string, isError = false) => {
    if (isError) {
      setErrorMsg(msg);
      setTimeout(() => setErrorMsg(null), 5000);
    } else {
      setSuccessMsg(msg);
      setTimeout(() => setSuccessMsg(null), 4500);
    }
  };

  const hydrateWorkoutForm = (plan: WorkoutPlanTemplate) => {
    setFormName(plan.name);
    setFormGoal(plan.goal);
    setFormWeeks(plan.weeks);
    setFormTagsText((plan.tags || []).join("، "));
    setFormNotes(plan.notes || "");
    setFormSplitName(plan.splitName || "");
    setFormPlace(plan.workoutPlace || "gym");
    setFormPhase(plan.phase || "");
    setFormLevel(plan.fitnessLevel || "");
    setEditWorkoutDays(
      plan.days.map((d) => ({
        name: d.name,
        targetMuscles: d.targetMuscles || [],
        exercises: d.exercises.map((ex) => ({
          muscleGroupId: ex.muscleGroupId || ex.muscleGroup?.id || "",
          exerciseName: ex.exerciseName,
          exerciseNameAr: ex.exerciseNameAr || "",
          targetMuscle: ex.targetMuscle || "",
          equipment: ex.equipment || "",
          sets: ex.sets,
          repsMin: ex.repsMin,
          repsMax: ex.repsMax,
          restSeconds: ex.restSeconds,
          tempo: (ex as any).tempo || "",
          rirTarget: ex.rirTarget || "",
          videoUrl: ex.videoUrl || "",
          notes: ex.notes || "",
          alternatives: Array.isArray(ex.alternatives) ? ex.alternatives : [],
        })),
      }))
    );
  };

  const hydrateNutritionForm = (plan: NutritionPlanTemplate) => {
    setFormName(plan.name);
    setFormGoal(plan.goal);
    setFormWeeks(plan.weeks);
    setFormTagsText((plan.tags || []).join("، "));
    setFormNotes(plan.notes || "");
    setFormDietType(plan.dietType || "balanced");
    setFormCalories(plan.dailyCalories);
    setFormProtein(plan.dailyProtein);
    setFormCarbs(plan.dailyCarbs);
    setFormFat(plan.dailyFat);
    setEditNutritionDays(
      plan.days.map((d) => ({
        name: d.name,
        dayType: d.dayType || "moderate",
        meals: d.meals.map((m) => ({
          name: m.name,
          time: m.time || "",
          foods: m.foods.map((f) => ({
            foodName: f.foodName,
            foodNameAr: f.foodNameAr || "",
            quantity: f.quantity,
            unit: f.unit || "g",
            calories: f.calories,
            protein: f.protein,
            carbs: f.carbs,
            fat: f.fat,
            notes: f.notes || "",
            alternatives: Array.isArray(f.alternatives) ? f.alternatives : [],
          })),
        })),
      }))
    );
  };

  const loadData = async () => {
    if (!planId) return;
    setLoading(true);
    setErrorMsg(null);
    try {
      const [planRes, traineesRes, musclesRes] = await Promise.all([
        kind === "workout"
          ? coachTrainingApi.getWorkoutPlan(planId)
          : coachTrainingApi.getNutritionPlan(planId),
        traineesApi.getMyTrainees().catch(() => []),
        kind === "workout"
          ? coachTrainingApi.listMuscleGroups().catch(() => [])
          : Promise.resolve([]),
      ]);
      if (kind === "workout") {
        const wp = planRes as WorkoutPlanTemplate;
        setWorkoutPlan(wp);
        hydrateWorkoutForm(wp);
        setAssignCustomName(wp.name);
        setMuscleGroups(Array.isArray(musclesRes) ? musclesRes : []);
      } else {
        const np = planRes as NutritionPlanTemplate;
        setNutritionPlan(np);
        hydrateNutritionForm(np);
        setAssignCustomName(np.name);
      }
      setTrainees(Array.isArray(traineesRes) ? traineesRes : []);
    } catch (err: any) {
      setErrorMsg(
        err?.response?.message ||
          err?.message ||
          "تعذر تحميل تفاصيل الخطة، تأكد من وجودها وصلاحياتك."
      );
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, [kind, planId]);

  const activePlan = kind === "workout" ? workoutPlan : nutritionPlan;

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

  const handleSaveChanges = async () => {
    if (!formName.trim()) {
      showToast("يرجى إدخال اسم الخطة", true);
      return;
    }
    setIsSaving(true);
    setErrorMsg(null);
    try {
      const tags = formTagsText
        .split(/[,،]/)
        .map((s) => s.trim())
        .filter(Boolean);

      if (kind === "workout") {
        if (editWorkoutDays.length === 0) {
          showToast("يجب وجود يوم واحد على الأقل في نظام التمرين", true);
          setIsSaving(false);
          return;
        }
        const updated = await coachTrainingApi.updateWorkoutPlan(planId, {
          name: formName.trim(),
          goal: formGoal,
          weeks: Number(formWeeks) || 4,
          splitName: formSplitName.trim() || null,
          workoutPlace: formPlace || "gym",
          phase: (formPhase || null) as NasmPhase | null,
          fitnessLevel: (formLevel || null) as FitnessLevel | null,
          notes: formNotes.trim() || null,
          tags,
          days: editWorkoutDays.map((d, dIdx) => ({
            dayIndex: dIdx,
            name: d.name.trim() || `اليوم ${dIdx + 1}`,
            targetMuscles: d.targetMuscles || [],
            exercises: d.exercises
              .filter((ex) => ex.exerciseName.trim() || ex.exerciseNameAr.trim())
              .map((ex, eIdx) => {
                const pickedMg = muscleGroups.find(
                  (m) => m.id === ex.muscleGroupId
                );
                return {
                  orderIndex: eIdx + 1,
                  muscleGroupId: ex.muscleGroupId || null,
                  exerciseName:
                    ex.exerciseName.trim() || ex.exerciseNameAr.trim(),
                  exerciseNameAr: ex.exerciseNameAr.trim() || null,
                  targetMuscle: pickedMg
                    ? `${pickedMg.nameAr} (${pickedMg.nameEn})`
                    : null,
                  equipment: ex.equipment.trim() || null,
                  sets: Math.max(1, Math.min(12, Number(ex.sets) || 3)),
                  repsMin: Math.max(1, Number(ex.repsMin) || 8),
                  repsMax: Math.max(
                    Math.max(1, Number(ex.repsMin) || 8),
                    Number(ex.repsMax) || 12
                  ),
                  restSeconds: Math.max(0, Number(ex.restSeconds) || 90),
                  tempo: ex.tempo.trim() || null,
                  rirTarget: ex.rirTarget.trim() || null,
                  videoUrl: normalizeVideoUrl(ex.videoUrl || "") || null,
                  notes: ex.notes.trim() || null,
                  alternatives: ex.alternatives,
                };
              }),
          })),
        });
        setWorkoutPlan(updated);
        hydrateWorkoutForm(updated);
      } else {
        if (editNutritionDays.length === 0) {
          showToast("يجب وجود يوم واحد على الأقل في نظام التغذية", true);
          setIsSaving(false);
          return;
        }
        const updated = await coachTrainingApi.updateNutritionPlan(planId, {
          name: formName.trim(),
          goal: formGoal,
          weeks: Number(formWeeks) || 4,
          dietType: formDietType.trim() || "balanced",
          dailyCalories: Math.max(800, Math.round(Number(formCalories) || 2000)),
          dailyProtein: Math.max(20, Math.round(Number(formProtein) || 150)),
          dailyCarbs: Math.max(0, Math.round(Number(formCarbs) || 200)),
          dailyFat: Math.max(10, Math.round(Number(formFat) || 65)),
          notes: formNotes.trim() || null,
          tags,
          days: editNutritionDays.map((d, dIdx) => ({
            dayIndex: dIdx,
            name: d.name.trim() || `اليوم ${dIdx + 1}`,
            dayType: d.dayType || "moderate",
            meals: d.meals.map((m, mIdx) => ({
              orderIndex: mIdx,
              name: m.name.trim() || `الوجبة ${mIdx + 1}`,
              time: m.time.trim() || null,
              foods: m.foods
                .filter((f) => f.foodName.trim() || f.foodNameAr.trim())
                .map((f, fIdx) => ({
                  orderIndex: fIdx,
                  foodName: f.foodName.trim() || f.foodNameAr.trim(),
                  foodNameAr: f.foodNameAr.trim() || null,
                  quantity: Math.max(0.1, Number(f.quantity) || 100),
                  unit: f.unit.trim() || "g",
                  calories: Math.max(0, Number(f.calories) || 0),
                  protein: Math.max(0, Number(f.protein) || 0),
                  carbs: Math.max(0, Number(f.carbs) || 0),
                  fat: Math.max(0, Number(f.fat) || 0),
                  notes: f.notes.trim() || null,
                  alternatives: f.alternatives,
                })),
            })),
          })),
        });
        setNutritionPlan(updated);
        hydrateNutritionForm(updated);
      }
      setIsEditing(false);
      showToast("تم حفظ جميع التعديلات على الخطة بنجاح!");
    } catch (err: any) {
      showToast(
        err?.response?.message || err?.message || "تعذر حفظ التعديلات",
        true
      );
    } finally {
      setIsSaving(false);
    }
  };

  const handleDeletePlan = async () => {
    setIsDeleting(true);
    try {
      if (kind === "workout") {
        await coachTrainingApi.deleteWorkoutPlan(planId);
      } else {
        await coachTrainingApi.deleteNutritionPlan(planId);
      }
      router.push(activePlan?.isTemplate ? "/?tab=library" : "/?tab=trainees");
    } catch (err: any) {
      showToast(
        err?.response?.message || err?.message || "تعذر حذف الخطة",
        true
      );
      setShowDeleteModal(false);
    } finally {
      setIsDeleting(false);
    }
  };

  const handleSaveAsTemplate = async () => {
    if (!activePlan) return;
    setIsSavingTemplate(true);
    try {
      if (kind === "workout") {
        await coachTrainingApi.saveWorkoutPlanAsTemplate(activePlan.id, {
          name: activePlan.name,
        });
      } else {
        await coachTrainingApi.saveNutritionPlanAsTemplate(activePlan.id, {
          name: activePlan.name,
        });
      }
      showToast("تم حفظ نسخة من هذه الخطة في مكتبة الأنظمة الخاصة بك!");
    } catch (err: any) {
      showToast(err?.message || "تعذر الحفظ في المكتبة", true);
    } finally {
      setIsSavingTemplate(false);
    }
  };

  const handleConfirmAssign = async () => {
    if (!activePlan || selectedMemberIds.length === 0) return;
    setIsAssigning(true);
    try {
      const dto = {
        memberIds: selectedMemberIds,
        customName: assignCustomName.trim() || undefined,
      };
      const res =
        kind === "workout"
          ? await coachTrainingApi.assignWorkoutTemplate(activePlan.id, dto)
          : await coachTrainingApi.assignNutritionTemplate(activePlan.id, dto);
      showToast(
        `تم إسناد الخطة بنجاح إلى ${res.assignedCount} متدرب وإرسال إشعار فوري لهم!`
      );
      setShowAssignModal(false);
      setSelectedMemberIds([]);
      await loadData();
    } catch (err: any) {
      showToast(
        err?.response?.message || err?.message || "تعذر إسناد الخطة",
        true
      );
    } finally {
      setIsAssigning(false);
    }
  };

  const recalculateNutritionFromFirstDay = () => {
    const day = editNutritionDays[0];
    if (!day) return;
    let cal = 0,
      pro = 0,
      carb = 0,
      fat = 0;
    day.meals.forEach((m) =>
      m.foods.forEach((f) => {
        cal += Number(f.calories) || 0;
        pro += Number(f.protein) || 0;
        carb += Number(f.carbs) || 0;
        fat += Number(f.fat) || 0;
      })
    );
    setFormCalories(Math.max(800, Math.round(cal)));
    setFormProtein(Math.max(20, Math.round(pro)));
    setFormCarbs(Math.max(0, Math.round(carb)));
    setFormFat(Math.max(10, Math.round(fat)));
    showToast("تم إعادة حساب إجمالي السعرات والماكروز من وجبات اليوم الأول");
  };

  const totalWorkoutExercises = useMemo(
    () =>
      workoutPlan?.days.reduce((sum, d) => sum + d.exercises.length, 0) || 0,
    [workoutPlan]
  );

  const totalWorkoutSets = useMemo(
    () =>
      workoutPlan?.days.reduce(
        (sum, d) => sum + d.exercises.reduce((s, ex) => s + ex.sets, 0),
        0
      ) || 0,
    [workoutPlan]
  );

  // Live Weekly Sets per Muscle Group (recalculates instantly in Edit Mode as coach changes muscle or sets!)
  const weeklyVolumeByMuscle = useMemo<MuscleWeeklyVolumeItem[]>(() => {
    if (kind !== "workout") return [];
    if (!isEditing && workoutPlan?.weeklyVolumeByMuscle) {
      return workoutPlan.weeklyVolumeByMuscle;
    }

    const phase = (isEditing ? formPhase : workoutPlan?.phase) || "";
    const isHit = phase === "LOW_VOLUME_HIGH_INTENSITY";
    const sourceDays = isEditing
      ? editWorkoutDays
      : workoutPlan?.days || [];

    const buckets = new Map<
      string,
      {
        mg: MuscleGroupItem | null;
        weeklySets: number;
        exercisesCount: number;
        dayIndexes: Set<number>;
      }
    >();

    sourceDays.forEach((day, dIdx) => {
      day.exercises.forEach((ex: any) => {
        const mgId = ex.muscleGroupId || ex.muscleGroup?.id || "";
        const mg =
          muscleGroups.find((m) => m.id === mgId) || ex.muscleGroup || null;
        const key = mg ? mg.id : "__UNASSIGNED__";
        const current = buckets.get(key) || {
          mg,
          weeklySets: 0,
          exercisesCount: 0,
          dayIndexes: new Set<number>(),
        };
        current.weeklySets += Math.max(0, Number(ex.sets) || 0);
        current.exercisesCount += 1;
        current.dayIndexes.add(dIdx);
        buckets.set(key, current);
      });
    });

    const list: MuscleWeeklyVolumeItem[] = [];
    for (const b of buckets.values()) {
      const baseMin = b.mg?.minWeeklySets ?? 8;
      const baseMax = b.mg?.maxWeeklySets ?? 18;
      const minRec = isHit ? Math.max(3, Math.round(baseMin * 0.45)) : baseMin;
      const maxRec = isHit
        ? Math.min(10, Math.max(6, Math.round(baseMax * 0.5)))
        : baseMax;
      const status: "LOW" | "OPTIMAL" | "HIGH" =
        b.weeklySets < minRec
          ? "LOW"
          : b.weeklySets > maxRec
          ? "HIGH"
          : "OPTIMAL";

      list.push({
        muscleGroupId: b.mg?.id ?? null,
        code: b.mg?.code ?? "OTHER",
        nameAr: b.mg?.nameAr ?? "عضلات غير مصنفة",
        nameEn: b.mg?.nameEn ?? "Unassigned",
        bodyRegion: b.mg?.bodyRegion ?? "OTHER",
        weeklySets: b.weeklySets,
        exercisesCount: b.exercisesCount,
        daysCount: b.dayIndexes.size,
        minRecommendedSets: minRec,
        maxRecommendedSets: maxRec,
        status,
      });
    }

    return list.sort((a, b) => {
      if (a.code === "OTHER") return 1;
      if (b.code === "OTHER") return -1;
      return b.weeklySets - a.weeklySets;
    });
  }, [
    kind,
    isEditing,
    workoutPlan,
    editWorkoutDays,
    muscleGroups,
    formPhase,
  ]);

  const regionVolumeTotals = useMemo(() => {
    let upper = 0;
    let lower = 0;
    let core = 0;
    let total = 0;
    weeklyVolumeByMuscle.forEach((m) => {
      total += m.weeklySets;
      if (m.bodyRegion === "UPPER") upper += m.weeklySets;
      else if (m.bodyRegion === "LOWER") lower += m.weeklySets;
      else if (m.bodyRegion === "CORE") core += m.weeklySets;
    });
    return { upper, lower, core, total };
  }, [weeklyVolumeByMuscle]);

  return (
    <div className="min-h-screen bg-[#F2F4F1] text-[#14181F] pb-12" dir="rtl">
      {/* Top Sticky Action Bar */}
      <header className="sticky top-0 z-30 bg-white/95 backdrop-blur-sm border-b border-[#E1E5DF] px-4 sm:px-6 py-3">
        <div className="max-w-5xl mx-auto flex items-center justify-between gap-3 flex-wrap">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={() =>
                router.push(
                  activePlan?.isTemplate ? "/?tab=library" : "/?tab=trainees"
                )
              }
              className="p-2 rounded-xl bg-[#F2F4F1] hover:bg-[#E1E5DF] text-[#14181F] transition-colors cursor-pointer shrink-0"
              title="العودة"
            >
              <ArrowRight className="h-4 w-4" />
            </button>
            <div className="min-w-0">
              <p className="text-[11px] font-bold text-[#5B6470]">
                {activePlan?.isTemplate
                  ? "مكتبة الأنظمة المحفوظة · تفاصيل القالب"
                  : activePlan?.member
                  ? `خطة المتدرب: ${activePlan.member.name} (${activePlan.member.code})`
                  : "تفاصيل الخطة"}
              </p>
              <h1 className="text-sm sm:text-lg font-black text-[#14181F] truncate">
                {activePlan?.name || "جاري التحميل..."}
              </h1>
            </div>
          </div>

          {activePlan && (
            <div className="flex items-center gap-2 flex-wrap">
              {!isEditing ? (
                <>
                  {activePlan.isTemplate ? (
                    <Button
                      type="button"
                      variant="lime"
                      size="sm"
                      onClick={() => {
                        setAssignCustomName(activePlan.name);
                        setShowAssignModal(true);
                      }}
                      className="font-black text-xs rounded-xl"
                    >
                      <UserPlus className="h-3.5 w-3.5 me-1.5" />
                      <span>إسناد لمتدربين</span>
                    </Button>
                  ) : (
                    <Button
                      type="button"
                      variant="lime"
                      size="sm"
                      disabled={isSavingTemplate}
                      onClick={handleSaveAsTemplate}
                      className="font-black text-xs rounded-xl"
                    >
                      {isSavingTemplate ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin me-1.5" />
                      ) : (
                        <BookMarked className="h-3.5 w-3.5 me-1.5" />
                      )}
                      <span>حفظ في مكتبتي</span>
                    </Button>
                  )}

                  <Button
                    type="button"
                    variant="default"
                    size="sm"
                    onClick={() => setIsEditing(true)}
                    className="bg-[#14181F] text-[#C6F24E] hover:bg-black font-bold text-xs rounded-xl"
                  >
                    <Edit3 className="h-3.5 w-3.5 me-1.5" />
                    <span>تعديل الخطة</span>
                  </Button>

                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setShowDeleteModal(true)}
                    className="border-red-200 text-red-600 hover:bg-red-50 font-bold text-xs rounded-xl"
                  >
                    <Trash2 className="h-3.5 w-3.5 me-1.5" />
                    <span>حذف</span>
                  </Button>
                </>
              ) : (
                <>
                  <Button
                    type="button"
                    variant="lime"
                    size="sm"
                    disabled={isSaving}
                    onClick={handleSaveChanges}
                    className="font-black text-xs rounded-xl"
                  >
                    {isSaving ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin me-1.5" />
                    ) : (
                      <Save className="h-3.5 w-3.5 me-1.5" />
                    )}
                    <span>حفظ التعديلات</span>
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={isSaving}
                    onClick={() => {
                      if (workoutPlan) hydrateWorkoutForm(workoutPlan);
                      if (nutritionPlan) hydrateNutritionForm(nutritionPlan);
                      setIsEditing(false);
                    }}
                    className="font-bold text-xs rounded-xl"
                  >
                    <X className="h-3.5 w-3.5 me-1" />
                    <span>إلغاء</span>
                  </Button>
                </>
              )}
            </div>
          )}
        </div>
      </header>

      <main className="max-w-5xl mx-auto px-4 sm:px-6 pt-5 space-y-5 text-start">
        {/* Feedback Banners */}
        {successMsg && (
          <div className="p-3.5 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs sm:text-sm font-bold flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
            <span>{successMsg}</span>
          </div>
        )}
        {errorMsg && (
          <div className="p-3.5 rounded-2xl bg-red-50 border border-red-200 text-red-700 text-xs sm:text-sm font-bold flex items-center gap-2">
            <AlertCircle className="h-4 w-4 shrink-0 text-red-600" />
            <span>{errorMsg}</span>
          </div>
        )}

        {loading ? (
          <div className="bg-white border border-[#E1E5DF] rounded-2xl p-12 text-center text-sm text-[#5B6470] flex items-center justify-center gap-2">
            <Loader2 className="h-5 w-5 animate-spin text-[#14181F]" />
            <span>جاري تحميل تفاصيل الخطة...</span>
          </div>
        ) : !activePlan ? (
          <div className="bg-white border border-[#E1E5DF] rounded-2xl p-12 text-center space-y-3">
            <p className="text-sm font-black text-[#14181F]">
              تعذر العثور على هذه الخطة
            </p>
            <Button
              type="button"
              variant="lime"
              onClick={() => router.push("/?tab=library")}
              className="font-bold text-xs rounded-xl"
            >
              العودة لمكتبة الأنظمة
            </Button>
          </div>
        ) : (
          <>
            {/* ==================== HERO SUMMARY / METADATA ==================== */}
            {!isEditing ? (
              <section className="bg-[#14181F] text-white rounded-3xl p-5 sm:p-6 shadow-sm space-y-4">
                <div className="flex items-start justify-between gap-3 flex-wrap">
                  <div className="space-y-1.5">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="h-9 w-9 rounded-xl bg-[#C6F24E] text-[#14181F] flex items-center justify-center shrink-0">
                        {kind === "workout" ? (
                          <Dumbbell className="h-5 w-5" />
                        ) : (
                          <Utensils className="h-5 w-5" />
                        )}
                      </span>
                      <h2 className="text-lg sm:text-2xl font-black text-white leading-tight">
                        {activePlan.name}
                      </h2>
                    </div>
                    <div className="flex items-center gap-2 flex-wrap text-xs text-white/80">
                      <Badge variant="lime" className="text-[11px] font-black">
                        {GOAL_LABELS_AR[activePlan.goal] || activePlan.goal}
                      </Badge>
                      {activePlan.isTemplate ? (
                        <span className="px-2.5 py-0.5 rounded-full bg-white/10 text-[#C6F24E] font-bold text-[11px]">
                          📚 قالب محفوظ في المكتبة
                        </span>
                      ) : activePlan.member ? (
                        <span className="px-2.5 py-0.5 rounded-full bg-white/10 text-white font-bold text-[11px]">
                          👤 متدرب: {activePlan.member.name}
                        </span>
                      ) : null}
                      {kind === "workout" && workoutPlan?.phase && (
                        <span className="px-2.5 py-0.5 rounded-full bg-white/10 text-white/90 font-semibold text-[11px]">
                          {PHASE_LABELS_AR[workoutPlan.phase] ||
                            workoutPlan.phase}
                        </span>
                      )}
                      {kind === "workout" && workoutPlan?.fitnessLevel && (
                        <span className="px-2.5 py-0.5 rounded-full bg-white/10 text-white/90 font-semibold text-[11px]">
                          المستوى:{" "}
                          {LEVEL_LABELS_AR[workoutPlan.fitnessLevel] ||
                            workoutPlan.fitnessLevel}
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                {/* Key Metrics Grid */}
                {kind === "workout" && workoutPlan && (
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
                    <div className="p-3 rounded-2xl bg-white/5 border border-white/10">
                      <span className="text-white/65 block text-[11px]">
                        التقسيمة والمدة
                      </span>
                      <b className="text-sm font-black text-white block mt-0.5">
                        {workoutPlan.splitName || `${workoutPlan.days.length} أيام`}
                      </b>
                      <span className="text-[10px] text-[#C6F24E]">
                        {workoutPlan.weeks} أسابيع
                      </span>
                    </div>
                    <div className="p-3 rounded-2xl bg-white/5 border border-white/10">
                      <span className="text-white/65 block text-[11px]">
                        إجمالي التمارين
                      </span>
                      <b className="text-lg font-black text-[#C6F24E] font-mono">
                        {totalWorkoutExercises}
                      </b>
                      <span className="text-[10px] text-white/70 ms-1">
                        في {workoutPlan.days.length} أيام
                      </span>
                    </div>
                    <div className="p-3 rounded-2xl bg-white/5 border border-white/10">
                      <span className="text-white/65 block text-[11px]">
                        المجموعات الأسبوعية
                      </span>
                      <b className="text-lg font-black text-white font-mono">
                        {totalWorkoutSets}
                      </b>
                      <span className="text-[10px] text-white/70 ms-1">
                        مجموعة
                      </span>
                    </div>
                    <div className="p-3 rounded-2xl bg-white/5 border border-white/10">
                      <span className="text-white/65 block text-[11px]">
                        مكان التمرين
                      </span>
                      <b className="text-sm font-black text-white block mt-1">
                        {workoutPlan.workoutPlace === "home"
                          ? "🏠 تمرين منزلي"
                          : "🏋️ داخل الجيم"}
                      </b>
                    </div>
                  </div>
                )}

                {kind === "nutrition" && nutritionPlan && (
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
                    <div className="p-3 rounded-2xl bg-emerald-500/20 border border-emerald-400/30">
                      <span className="text-emerald-200 block text-[11px] flex items-center gap-1">
                        <Flame className="h-3.5 w-3.5" /> السعرات اليومية
                      </span>
                      <b className="text-xl font-black text-white font-mono block mt-0.5">
                        {nutritionPlan.dailyCalories}
                        <span className="text-xs font-normal text-emerald-200 ms-1">
                          kcal
                        </span>
                      </b>
                    </div>
                    <div className="p-3 rounded-2xl bg-white/5 border border-white/10">
                      <span className="text-blue-200 block text-[11px]">
                        البروتين (Protein)
                      </span>
                      <b className="text-xl font-black text-white font-mono block mt-0.5">
                        {nutritionPlan.dailyProtein}g
                      </b>
                    </div>
                    <div className="p-3 rounded-2xl bg-white/5 border border-white/10">
                      <span className="text-amber-200 block text-[11px]">
                        الكربوهيدرات (Carbs)
                      </span>
                      <b className="text-xl font-black text-white font-mono block mt-0.5">
                        {nutritionPlan.dailyCarbs}g
                      </b>
                    </div>
                    <div className="p-3 rounded-2xl bg-white/5 border border-white/10">
                      <span className="text-rose-200 block text-[11px]">
                        الدهون الصحية (Fat)
                      </span>
                      <b className="text-xl font-black text-white font-mono block mt-0.5">
                        {nutritionPlan.dailyFat}g
                      </b>
                    </div>
                  </div>
                )}

                {/* Tags & Notes */}
                {((activePlan.tags && activePlan.tags.length > 0) ||
                  activePlan.notes) && (
                  <div className="pt-3 border-t border-white/10 space-y-2">
                    {activePlan.tags && activePlan.tags.length > 0 && (
                      <div className="flex flex-wrap gap-1.5">
                        {activePlan.tags.map((tag) => (
                          <span
                            key={tag}
                            className="px-2.5 py-0.5 rounded-full bg-white/10 text-[#C6F24E] text-[11px] font-bold flex items-center gap-1"
                          >
                            <Tag className="h-3 w-3" />
                            {tag}
                          </span>
                        ))}
                      </div>
                    )}
                    {activePlan.notes && (
                      <p className="text-xs text-white/85 leading-relaxed bg-white/5 p-3 rounded-xl border border-white/10">
                        <strong className="text-[#C6F24E]">ملاحظات الكابتن: </strong>
                        {activePlan.notes}
                      </p>
                    )}
                  </div>
                )}
              </section>
            ) : (
              /* ==================== EDIT MODE METADATA FORM ==================== */
              <section className="bg-white border-2 border-[#14181F] rounded-3xl p-5 space-y-4 shadow-sm">
                <div className="flex items-center justify-between border-b border-[#E1E5DF] pb-3">
                  <h2 className="text-base font-black text-[#14181F] flex items-center gap-2">
                    <Edit3 className="h-4 w-4 text-[#14181F]" />
                    <span>تعديل بيانات ومحتوى الخطة</span>
                  </h2>
                  <Badge variant="lime">وضع التعديل</Badge>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
                  <div className="sm:col-span-2 lg:col-span-1">
                    <label className="text-[11px] font-bold text-[#5B6470] block mb-1">
                      اسم الخطة *
                    </label>
                    <input
                      type="text"
                      value={formName}
                      onChange={(e) => setFormName(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl bg-[#F6F8F5] border border-[#E1E5DF] text-xs font-bold focus:outline-none focus:border-[#14181F]"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] font-bold text-[#5B6470] block mb-1">
                      الهدف التدريبي
                    </label>
                    <SearchableSelect
                      value={formGoal}
                      onChange={(e) =>
                        setFormGoal(e.target.value as TrainingGoal)
                      }
                      className="w-full px-3 py-2 rounded-xl bg-[#F6F8F5] border border-[#E1E5DF] text-xs font-bold"
                    >
                      <option value="BULK">تضخيم عضلي</option>
                      <option value="CUT">تنشيف وحرق دهون</option>
                      <option value="BODY_RECOMP">إعادة تشكيل الجسم</option>
                      <option value="STRENGTH">قوة بدنية</option>
                      <option value="MAINTENANCE">ثبات ولياقة</option>
                    </SearchableSelect>
                  </div>
                  <div>
                    <label className="text-[11px] font-bold text-[#5B6470] block mb-1">
                      عدد الأسابيع
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={52}
                      value={formWeeks}
                      onChange={(e) => setFormWeeks(Number(e.target.value))}
                      className="w-full px-3 py-2 rounded-xl bg-[#F6F8F5] border border-[#E1E5DF] text-xs font-mono font-bold"
                    />
                  </div>

                  {kind === "workout" ? (
                    <>
                      <div>
                        <label className="text-[11px] font-bold text-[#5B6470] block mb-1">
                          اسم التقسيمة (Split)
                        </label>
                        <input
                          type="text"
                          value={formSplitName}
                          onChange={(e) => setFormSplitName(e.target.value)}
                          placeholder="مثال: Upper / Lower 4 Days"
                          className="w-full px-3 py-2 rounded-xl bg-[#F6F8F5] border border-[#E1E5DF] text-xs font-bold"
                        />
                      </div>
                      <div>
                        <label className="text-[11px] font-bold text-[#5B6470] block mb-1">
                          مكان التمرين
                        </label>
                        <SearchableSelect
                          value={formPlace}
                          onChange={(e) => setFormPlace(e.target.value)}
                          className="w-full px-3 py-2 rounded-xl bg-[#F6F8F5] border border-[#E1E5DF] text-xs font-bold"
                        >
                          <option value="gym">داخل الجيم</option>
                          <option value="home">تمرين منزلي</option>
                        </SearchableSelect>
                      </div>
                      <div>
                        <label className="text-[11px] font-bold text-[#5B6470] block mb-1">
                          المستوى
                        </label>
                        <SearchableSelect
                          value={formLevel}
                          onChange={(e) => setFormLevel(e.target.value)}
                          className="w-full px-3 py-2 rounded-xl bg-[#F6F8F5] border border-[#E1E5DF] text-xs font-bold"
                        >
                          <option value="">غير محدد</option>
                          <option value="BEGINNER">مبتدئ</option>
                          <option value="INTERMEDIATE">متوسط</option>
                          <option value="ADVANCED">متقدم</option>
                        </SearchableSelect>
                      </div>
                    </>
                  ) : (
                    <>
                      <div>
                        <label className="text-[11px] font-bold text-[#5B6470] block mb-1">
                          نوع النظام الغذائي
                        </label>
                        <input
                          type="text"
                          value={formDietType}
                          onChange={(e) => setFormDietType(e.target.value)}
                          placeholder="balanced / high_protein / low_carb"
                          className="w-full px-3 py-2 rounded-xl bg-[#F6F8F5] border border-[#E1E5DF] text-xs font-bold"
                        />
                      </div>
                      <div className="sm:col-span-2 grid grid-cols-2 sm:grid-cols-4 gap-2">
                        <div>
                          <label className="text-[10px] font-bold text-[#5B6470] block mb-1">
                            السعرات (kcal)
                          </label>
                          <input
                            type="number"
                            value={formCalories}
                            onChange={(e) =>
                              setFormCalories(Number(e.target.value))
                            }
                            className="w-full px-2.5 py-2 rounded-xl bg-[#F6F8F5] border border-[#E1E5DF] text-xs font-mono font-bold"
                          />
                        </div>
                        <div>
                          <label className="text-[10px] font-bold text-[#5B6470] block mb-1">
                            بروتين (g)
                          </label>
                          <input
                            type="number"
                            value={formProtein}
                            onChange={(e) =>
                              setFormProtein(Number(e.target.value))
                            }
                            className="w-full px-2.5 py-2 rounded-xl bg-[#F6F8F5] border border-[#E1E5DF] text-xs font-mono font-bold"
                          />
                        </div>
                        <div>
                          <label className="text-[10px] font-bold text-[#5B6470] block mb-1">
                            كارب (g)
                          </label>
                          <input
                            type="number"
                            value={formCarbs}
                            onChange={(e) => setFormCarbs(Number(e.target.value))}
                            className="w-full px-2.5 py-2 rounded-xl bg-[#F6F8F5] border border-[#E1E5DF] text-xs font-mono font-bold"
                          />
                        </div>
                        <div>
                          <label className="text-[10px] font-bold text-[#5B6470] block mb-1">
                            دهون (g)
                          </label>
                          <input
                            type="number"
                            value={formFat}
                            onChange={(e) => setFormFat(Number(e.target.value))}
                            className="w-full px-2.5 py-2 rounded-xl bg-[#F6F8F5] border border-[#E1E5DF] text-xs font-mono font-bold"
                          />
                        </div>
                      </div>
                      <div className="sm:col-span-2 lg:col-span-3">
                        <button
                          type="button"
                          onClick={recalculateNutritionFromFirstDay}
                          className="px-3 py-1.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-[11px] font-bold hover:bg-emerald-100 flex items-center gap-1.5 cursor-pointer"
                        >
                          <Calculator className="h-3.5 w-3.5" />
                          <span>
                            احسب السعرات والماكروز تلقائياً من مجموع وجبات اليوم
                            الأول
                          </span>
                        </button>
                      </div>
                    </>
                  )}

                  <div className="sm:col-span-2 lg:col-span-3">
                    <label className="text-[11px] font-bold text-[#5B6470] block mb-1">
                      الوسوم / التصنيفات (افصل بينها بفاصلة)
                    </label>
                    <input
                      type="text"
                      value={formTagsText}
                      onChange={(e) => setFormTagsText(e.target.value)}
                      placeholder="مثال: تضخيم، 4 أيام، HIT"
                      className="w-full px-3 py-2 rounded-xl bg-[#F6F8F5] border border-[#E1E5DF] text-xs"
                    />
                  </div>
                  <div className="sm:col-span-2 lg:col-span-3">
                    <label className="text-[11px] font-bold text-[#5B6470] block mb-1">
                      ملاحظات وتوجيهات الكابتن
                    </label>
                    <textarea
                      rows={2}
                      value={formNotes}
                      onChange={(e) => setFormNotes(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl bg-[#F6F8F5] border border-[#E1E5DF] text-xs"
                    />
                  </div>
                </div>
              </section>
            )}

            {/* ==================== WEEKLY VOLUME PER MUSCLE GROUP (LIVE) ==================== */}
            {kind === "workout" && weeklyVolumeByMuscle.length > 0 && (
              <section className="bg-white border border-[#E1E5DF] rounded-3xl p-4 sm:p-5 space-y-3.5 shadow-xs">
                <div className="flex items-start justify-between gap-2 flex-wrap">
                  <div className="flex items-center gap-2.5">
                    <div className="h-9 w-9 rounded-xl bg-[#14181F] text-[#C6F24E] flex items-center justify-center shrink-0">
                      <BarChart3 className="h-4 w-4" />
                    </div>
                    <div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <h3 className="text-sm sm:text-base font-black text-[#14181F]">
                          توزيع المجموعات الأسبوعية لكل عضلة
                        </h3>
                        {isEditing && (
                          <Badge variant="lime" className="text-[10px]">
                            تحديث لحظي أثناء التعديل
                          </Badge>
                        )}
                      </div>
                      <p className="text-[11px] text-[#5B6470]">
                        إجمالي {regionVolumeTotals.total} مجموعة أسبوعياً
                        {regionVolumeTotals.upper > 0
                          ? ` · علوي ${regionVolumeTotals.upper}`
                          : ""}
                        {regionVolumeTotals.lower > 0
                          ? ` · سفلي ${regionVolumeTotals.lower}`
                          : ""}
                        {regionVolumeTotals.core > 0
                          ? ` · كور ${regionVolumeTotals.core}`
                          : ""}
                      </p>
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                  {weeklyVolumeByMuscle.map((mv) => {
                    const maxScale = Math.max(
                      mv.maxRecommendedSets,
                      mv.weeklySets,
                      1
                    );
                    const barWidth = Math.min(
                      100,
                      Math.round((mv.weeklySets / maxScale) * 100)
                    );
                    const statusStyle =
                      mv.status === "OPTIMAL"
                        ? {
                            badge: "bg-emerald-50 text-emerald-800 border-emerald-200",
                            bar: "bg-emerald-600",
                            label: "مثالي",
                          }
                        : mv.status === "LOW"
                        ? {
                            badge: "bg-amber-50 text-amber-900 border-amber-200",
                            bar: "bg-amber-500",
                            label: "منخفض",
                          }
                        : {
                            badge: "bg-rose-50 text-rose-800 border-rose-200",
                            bar: "bg-rose-600",
                            label: "مرتفع",
                          };

                    return (
                      <div
                        key={mv.muscleGroupId || mv.code}
                        className="p-3 rounded-2xl bg-[#F8FAF6] border border-[#E1E5DF] space-y-2"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="text-xs sm:text-sm font-black text-[#14181F] truncate">
                              {mv.nameAr}
                            </p>
                            <p className="text-[10px] text-[#5B6470]">
                              {mv.exercisesCount} تمارين · {mv.daysCount}{" "}
                              {mv.daysCount === 1 ? "يوم" : "أيام"}/أسبوع
                            </p>
                          </div>
                          <div className="text-end shrink-0">
                            <span className="text-base font-black text-[#14181F] font-mono">
                              {mv.weeklySets}
                            </span>
                            <span className="text-[10px] font-bold text-[#5B6470] block -mt-1">
                              مجموعة / أسبوع
                            </span>
                          </div>
                        </div>

                        <div className="space-y-1">
                          <div className="h-2 rounded-full bg-[#E1E5DF] overflow-hidden">
                            <div
                              className={`h-full rounded-full transition-all duration-300 ${statusStyle.bar}`}
                              style={{ width: `${barWidth}%` }}
                            />
                          </div>
                          <div className="flex items-center justify-between text-[10px]">
                            <span className="text-[#5B6470] font-mono">
                              النطاق الموصى: {mv.minRecommendedSets}-
                              {mv.maxRecommendedSets}
                            </span>
                            <span
                              className={`px-1.5 py-0.5 rounded-md border font-bold text-[9px] ${statusStyle.badge}`}
                            >
                              {statusStyle.label}
                            </span>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>
            )}

            {/* ==================== ASSIGNED MEMBERS STRIP (FOR TEMPLATES) ==================== */}
            {activePlan.isTemplate && !isEditing && (
              <section className="bg-white border border-[#E1E5DF] rounded-2xl p-4 flex items-center justify-between gap-3 flex-wrap shadow-xs">
                <div className="flex items-center gap-2.5">
                  <div className="h-9 w-9 rounded-xl bg-[#F2F4F1] text-[#14181F] flex items-center justify-center shrink-0">
                    <Users className="h-4 w-4" />
                  </div>
                  <div>
                    <p className="text-xs font-black text-[#14181F]">
                      المتدربون النشطون على هذا القالب (
                      {activePlan.assignedActiveCount || 0})
                    </p>
                    {activePlan.assignedMembers &&
                    activePlan.assignedMembers.length > 0 ? (
                      <div className="flex flex-wrap gap-1.5 mt-1">
                        {activePlan.assignedMembers.map((m) => (
                          <span
                            key={m.id}
                            className="px-2 py-0.5 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-900 text-[10px] font-bold"
                          >
                            {m.name} ({m.code})
                          </span>
                        ))}
                      </div>
                    ) : (
                      <p className="text-[11px] text-[#5B6470]">
                        لم يُسنَد هذا القالب لأي متدرب بعد — اضغط «إسناد
                        لمتدربين» لإرساله فوراً.
                      </p>
                    )}
                  </div>
                </div>
                <Button
                  type="button"
                  variant="lime"
                  size="sm"
                  onClick={() => {
                    setAssignCustomName(activePlan.name);
                    setShowAssignModal(true);
                  }}
                  className="font-black text-xs rounded-xl shrink-0"
                >
                  <UserPlus className="h-3.5 w-3.5 me-1.5" />
                  <span>إسناد لمتدربين</span>
                </Button>
              </section>
            )}

            {/* ==================== VIEW MODE: FULL DAYS DISPLAY ==================== */}
            {!isEditing && kind === "workout" && workoutPlan && (
              <section className="space-y-4">
                {/* Day Filter Bar */}
                <div className="bg-white border border-[#E1E5DF] rounded-2xl p-2 flex items-center gap-1.5 flex-wrap shadow-xs">
                  <button
                    type="button"
                    onClick={() => setSelectedDayIdx(-1)}
                    className={`px-3 py-2 rounded-xl text-xs font-black transition-all cursor-pointer flex items-center gap-1.5 ${
                      selectedDayIdx === -1
                        ? "bg-[#14181F] text-[#C6F24E]"
                        : "bg-[#F2F4F1] text-[#5B6470] hover:text-[#14181F]"
                    }`}
                  >
                    <Layers className="h-3.5 w-3.5" />
                    <span>كل الأيام ({workoutPlan.days.length})</span>
                  </button>
                  {workoutPlan.days.map((d, idx) => (
                    <button
                      key={d.id}
                      type="button"
                      onClick={() => setSelectedDayIdx(idx)}
                      className={`px-3 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                        selectedDayIdx === idx
                          ? "bg-[#14181F] text-[#C6F24E]"
                          : "bg-[#F2F4F1] text-[#5B6470] hover:text-[#14181F]"
                      }`}
                    >
                      {d.name}
                    </button>
                  ))}
                </div>

                {/* Spacious Day Cards */}
                <div className="space-y-4">
                  {workoutPlan.days
                    .filter((_, idx) =>
                      selectedDayIdx === -1 ? true : idx === selectedDayIdx
                    )
                    .map((day) => {
                      const daySets = day.exercises.reduce(
                        (sum, e) => sum + e.sets,
                        0
                      );
                      return (
                        <div
                          key={day.id}
                          className="bg-white border border-[#E1E5DF] rounded-3xl overflow-hidden shadow-xs"
                        >
                          <div className="px-5 py-3.5 bg-[#F8FAF6] border-b border-[#E1E5DF] flex items-center justify-between gap-2 flex-wrap">
                            <div>
                              <h3 className="text-sm sm:text-base font-black text-[#14181F]">
                                {day.name}
                              </h3>
                              {day.targetMuscles &&
                                day.targetMuscles.length > 0 && (
                                  <p className="text-[11px] text-[#5B6470] mt-0.5">
                                    العضلات المستهدفة:{" "}
                                    {day.targetMuscles.join(" · ")}
                                  </p>
                                )}
                            </div>
                            <div className="flex items-center gap-2 text-xs">
                              <Badge variant="default">
                                {day.exercises.length} تمارين
                              </Badge>
                              <Badge variant="lime">{daySets} مجموعة</Badge>
                            </div>
                          </div>

                          <div className="p-4 grid grid-cols-1 md:grid-cols-2 gap-3">
                            {day.exercises.map((ex, eIdx) => {
                              const alts = Array.isArray(ex.alternatives)
                                ? ex.alternatives
                                : [];
                              return (
                                <div
                                  key={ex.id}
                                  className="p-4 rounded-2xl bg-[#F9FAF8] border border-[#E1E5DF] space-y-2.5 flex flex-col justify-between"
                                >
                                  <div className="space-y-2">
                                    <div className="flex items-start justify-between gap-2">
                                      <div className="min-w-0">
                                        <h4 className="text-sm font-black text-[#14181F] leading-snug">
                                          {eIdx + 1}.{" "}
                                          {ex.exerciseNameAr || ex.exerciseName}
                                        </h4>
                                        {ex.exerciseNameAr &&
                                          ex.exerciseName && (
                                            <p className="text-[11px] text-[#5B6470] mt-0.5">
                                              {ex.exerciseName}
                                            </p>
                                          )}
                                      </div>
                                      <span className="px-2.5 py-1 rounded-xl bg-[#14181F] text-[#C6F24E] font-mono font-black text-xs shrink-0">
                                        {ex.sets} × {ex.repsMin}-{ex.repsMax}
                                      </span>
                                    </div>

                                    {/* Metrics Chips */}
                                    <div className="flex flex-wrap gap-1.5 text-[11px]">
                                      {(ex.muscleGroup || ex.targetMuscle) && (
                                        <span className="px-2 py-0.5 rounded-lg bg-[#C6F24E]/25 border border-[#C6F24E] font-black text-[#14181F]">
                                          🎯{" "}
                                          {ex.muscleGroup
                                            ? `${ex.muscleGroup.nameAr} (${ex.muscleGroup.nameEn})`
                                            : ex.targetMuscle}
                                        </span>
                                      )}
                                      {ex.equipment && (
                                        <span className="px-2 py-0.5 rounded-lg bg-white border border-[#E1E5DF] text-[#5B6470] font-semibold">
                                          🏋️ {ex.equipment}
                                        </span>
                                      )}
                                      <span className="px-2 py-0.5 rounded-lg bg-white border border-[#E1E5DF] text-[#5B6470] font-semibold flex items-center gap-1">
                                        <Clock className="h-3 w-3" /> راحة{" "}
                                        {ex.restSeconds}ث
                                      </span>
                                      {ex.rirTarget && (
                                        <span className="px-2 py-0.5 rounded-lg bg-amber-50 border border-amber-200 text-amber-900 font-bold">
                                          {ex.rirTarget}
                                        </span>
                                      )}
                                    </div>

                                    {ex.notes && (
                                      <p className="text-[11px] text-[#5B6470] bg-white p-2 rounded-xl border border-[#E1E5DF]">
                                        💡 {ex.notes}
                                      </p>
                                    )}

                                    {/* Exercise Video Explanation Link / Inline Player */}
                                    {!ex.videoUrl && (
                                      <div className="pt-0.5">
                                        <button
                                          type="button"
                                          onClick={() => setIsEditing(true)}
                                          className="px-2.5 py-1 rounded-xl border border-dashed border-[#D3D9D0] hover:border-[#14181F] bg-white text-[10px] font-bold text-[#5B6470] hover:text-[#14181F] inline-flex items-center gap-1 transition-colors cursor-pointer"
                                        >
                                          <Video className="h-3 w-3" />
                                          <span>+ إضافة رابط فيديو شرح</span>
                                        </button>
                                      </div>
                                    )}
                                    {ex.videoUrl &&
                                      /^https?:\/\//i.test(ex.videoUrl.trim()) &&
                                      (() => {
                                        const embedUrl = getYouTubeEmbedUrl(
                                          ex.videoUrl
                                        );
                                        const directVideo = isDirectVideoFile(
                                          ex.videoUrl
                                        );
                                        const canEmbed =
                                          Boolean(embedUrl) || directVideo;
                                        const isVideoOpen =
                                          openVideoExId === ex.id;
                                        const platformLabel =
                                          getVideoPlatformLabel(ex.videoUrl);

                                        return (
                                          <div className="space-y-2 pt-1">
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
                                                      : `فيديو الشرح (${platformLabel})`}
                                                  </span>
                                                </button>
                                              ) : (
                                                <a
                                                  href={ex.videoUrl}
                                                  target="_blank"
                                                  rel="noopener noreferrer"
                                                  className="px-2.5 py-1.5 rounded-xl bg-red-50 hover:bg-red-100 text-red-700 border border-red-200 text-[11px] font-black inline-flex items-center gap-1.5 transition-colors"
                                                >
                                                  <Video className="h-3.5 w-3.5" />
                                                  <span>
                                                    فيديو الشرح ({platformLabel})
                                                  </span>
                                                  <ExternalLink className="h-3 w-3" />
                                                </a>
                                              )}
                                              {canEmbed && (
                                                <a
                                                  href={ex.videoUrl}
                                                  target="_blank"
                                                  rel="noopener noreferrer"
                                                  className="px-2 py-1.5 rounded-xl bg-white hover:bg-[#F2F4F1] text-[#5B6470] border border-[#E1E5DF] text-[10px] font-bold inline-flex items-center gap-1 transition-colors"
                                                  title="فتح الرابط في نافذة جديدة"
                                                >
                                                  <ExternalLink className="h-3 w-3" />
                                                  <span>فتح الرابط</span>
                                                </a>
                                              )}
                                            </div>

                                            {isVideoOpen && embedUrl && (
                                              <div className="relative w-full aspect-video rounded-2xl overflow-hidden bg-black border border-[#E1E5DF] shadow-xs">
                                                <iframe
                                                  src={embedUrl}
                                                  title={
                                                    ex.exerciseNameAr ||
                                                    ex.exerciseName
                                                  }
                                                  className="w-full h-full"
                                                  allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                                                  allowFullScreen
                                                />
                                              </div>
                                            )}

                                            {isVideoOpen &&
                                              !embedUrl &&
                                              directVideo && (
                                                <video
                                                  controls
                                                  playsInline
                                                  src={ex.videoUrl}
                                                  className="w-full max-h-64 rounded-2xl bg-black border border-[#E1E5DF]"
                                                />
                                              )}
                                          </div>
                                        );
                                      })()}
                                  </div>

                                  {/* Alternatives */}
                                  {alts.length > 0 && (
                                    <div className="pt-2 border-t border-[#E1E5DF] space-y-1.5">
                                      <span className="text-[10px] font-black text-emerald-800 flex items-center gap-1">
                                        <ArrowLeftRight className="h-3 w-3" />
                                        <span>بدائل التمرين:</span>
                                      </span>
                                      <div className="flex flex-wrap gap-1.5">
                                        {alts.map((alt: any, aIdx: number) => (
                                          <span
                                            key={aIdx}
                                            className="px-2 py-1 rounded-lg bg-white border border-emerald-200 text-[11px] font-semibold text-[#14181F]"
                                          >
                                            {alt.nameAr || alt.name}
                                            {alt.equipment
                                              ? ` (${alt.equipment})`
                                              : ""}
                                          </span>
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
              </section>
            )}

            {!isEditing && kind === "nutrition" && nutritionPlan && (
              <section className="space-y-4">
                {nutritionPlan.days.length > 1 && (
                  <div className="bg-white border border-[#E1E5DF] rounded-2xl p-2 flex items-center gap-1.5 flex-wrap shadow-xs">
                    <button
                      type="button"
                      onClick={() => setSelectedDayIdx(-1)}
                      className={`px-3 py-2 rounded-xl text-xs font-black cursor-pointer flex items-center gap-1.5 ${
                        selectedDayIdx === -1
                          ? "bg-emerald-700 text-white"
                          : "bg-[#F2F4F1] text-[#5B6470]"
                      }`}
                    >
                      <Layers className="h-3.5 w-3.5" />
                      <span>كل الأيام ({nutritionPlan.days.length})</span>
                    </button>
                    {nutritionPlan.days.map((d, idx) => (
                      <button
                        key={d.id}
                        type="button"
                        onClick={() => setSelectedDayIdx(idx)}
                        className={`px-3 py-2 rounded-xl text-xs font-bold cursor-pointer ${
                          selectedDayIdx === idx
                            ? "bg-emerald-700 text-white"
                            : "bg-[#F2F4F1] text-[#5B6470]"
                        }`}
                      >
                        {d.name}
                      </button>
                    ))}
                  </div>
                )}

                <div className="space-y-4">
                  {nutritionPlan.days
                    .filter((_, idx) =>
                      selectedDayIdx === -1 ? true : idx === selectedDayIdx
                    )
                    .map((day) => (
                      <div
                        key={day.id}
                        className="bg-white border border-[#E1E5DF] rounded-3xl overflow-hidden shadow-xs"
                      >
                        <div className="px-5 py-3.5 bg-emerald-50/70 border-b border-emerald-100 flex items-center justify-between gap-2">
                          <h3 className="text-sm sm:text-base font-black text-[#14181F]">
                            {day.name}
                          </h3>
                          <Badge variant="g">{day.meals.length} وجبات</Badge>
                        </div>

                        <div className="p-4 space-y-3">
                          {day.meals.map((meal) => {
                            const mealCal = Math.round(
                              meal.foods.reduce(
                                (s, f) => s + (f.calories || 0),
                                0
                              )
                            );
                            const mealPro = Math.round(
                              meal.foods.reduce(
                                (s, f) => s + (f.protein || 0),
                                0
                              )
                            );
                            const mealCarbs = Math.round(
                              meal.foods.reduce((s, f) => s + (f.carbs || 0), 0)
                            );
                            const mealFat = Math.round(
                              meal.foods.reduce((s, f) => s + (f.fat || 0), 0)
                            );

                            return (
                              <div
                                key={meal.id}
                                className="p-4 rounded-2xl bg-[#F9FAF8] border border-[#E1E5DF] space-y-3"
                              >
                                <div className="flex items-center justify-between gap-2 flex-wrap pb-2 border-b border-[#E1E5DF]">
                                  <div className="flex items-center gap-2">
                                    <h4 className="text-sm font-black text-[#14181F]">
                                      {meal.name}
                                    </h4>
                                    {meal.time && (
                                      <span className="px-2 py-0.5 rounded-lg bg-white border border-[#E1E5DF] text-[11px] font-mono text-[#5B6470]">
                                        🕐 {meal.time}
                                      </span>
                                    )}
                                  </div>
                                  <div className="flex items-center gap-1.5 text-[11px] font-mono font-bold">
                                    <span className="px-2 py-0.5 rounded-lg bg-emerald-100 text-emerald-900">
                                      {mealCal} kcal
                                    </span>
                                    <span className="px-2 py-0.5 rounded-lg bg-blue-50 text-blue-900">
                                      P:{mealPro}g
                                    </span>
                                    <span className="px-2 py-0.5 rounded-lg bg-amber-50 text-amber-900">
                                      C:{mealCarbs}g
                                    </span>
                                    <span className="px-2 py-0.5 rounded-lg bg-rose-50 text-rose-900">
                                      F:{mealFat}g
                                    </span>
                                  </div>
                                </div>

                                <div className="space-y-2.5">
                                  {meal.foods.map((f) => {
                                    const alts = Array.isArray(f.alternatives)
                                      ? f.alternatives
                                      : [];
                                    return (
                                      <div
                                        key={f.id}
                                        className="p-3 rounded-xl bg-white border border-[#E1E5DF] space-y-2"
                                      >
                                        <div className="flex items-center justify-between gap-2 flex-wrap">
                                          <div className="min-w-0">
                                            <b className="text-xs sm:text-sm text-[#14181F]">
                                              {f.foodNameAr || f.foodName}
                                            </b>
                                            <span
                                              dir="ltr"
                                              className="ms-2 inline-block px-2 py-0.5 rounded-md bg-[#F2F4F1] text-xs font-mono font-bold text-[#14181F]"
                                            >
                                              {f.quantity} {f.unit}
                                            </span>
                                            {f.notes && (
                                              <span className="block text-[11px] font-semibold text-emerald-800 mt-0.5">
                                                📌 {f.notes}
                                              </span>
                                            )}
                                          </div>
                                          <span
                                            dir="ltr"
                                            className="text-[11px] font-mono text-[#5B6470]"
                                          >
                                            {f.calories} kcal · P:{f.protein}g ·
                                            C:{f.carbs}g · F:{f.fat}g
                                          </span>
                                        </div>

                                        {alts.length > 0 && (
                                          <div className="pt-2 border-t border-[#F0F2EE] flex flex-wrap items-center gap-1.5">
                                            <span className="text-[10px] font-black text-emerald-800 flex items-center gap-1">
                                              <ArrowLeftRight className="h-3 w-3" />
                                              <span>البدائل المكافئة:</span>
                                            </span>
                                            {alts.map(
                                              (alt: any, aIdx: number) => (
                                                <span
                                                  key={aIdx}
                                                  className="px-2 py-0.5 rounded-lg bg-emerald-50 border border-emerald-200 text-[11px] font-semibold text-emerald-950"
                                                >
                                                  {alt.quantity}{" "}
                                                  {alt.unit || "g"}{" "}
                                                  {alt.nameAr || alt.name}
                                                  {alt.protein !== undefined
                                                    ? ` (P:${alt.protein}g)`
                                                    : ""}
                                                </span>
                                              )
                                            )}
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
                      </div>
                    ))}
                </div>
              </section>
            )}

            {/* ==================== EDIT MODE: WORKOUT DAYS & EXERCISES ==================== */}
            {isEditing && kind === "workout" && (
              <section className="space-y-4">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-black text-[#14181F]">
                    أيام وتمارين النظام ({editWorkoutDays.length} أيام)
                  </h3>
                  <Button
                    type="button"
                    variant="lime"
                    size="sm"
                    onClick={() =>
                      setEditWorkoutDays((prev) => [
                        ...prev,
                        {
                          name: `اليوم ${prev.length + 1}`,
                          targetMuscles: [],
                          exercises: [
                            {
                              muscleGroupId: muscleGroups[0]?.id || "",
                              exerciseName: "",
                              exerciseNameAr: "",
                              targetMuscle: muscleGroups[0]?.nameAr || "",
                              equipment: "",
                              sets: 3,
                              repsMin: 8,
                              repsMax: 12,
                              restSeconds: 90,
                              tempo: "",
                              rirTarget: "RIR 1-2",
                              videoUrl: "",
                              notes: "",
                              alternatives: [],
                            },
                          ],
                        },
                      ])
                    }
                    className="font-bold text-xs rounded-xl"
                  >
                    <Plus className="h-3.5 w-3.5 me-1" />
                    <span>إضافة يوم جديد</span>
                  </Button>
                </div>

                {editWorkoutDays.map((day, dIdx) => (
                  <div
                    key={dIdx}
                    className="bg-white border border-[#E1E5DF] rounded-2xl p-4 space-y-3 shadow-xs"
                  >
                    <div className="flex items-center gap-2 flex-wrap pb-2 border-b border-[#E1E5DF]">
                      <input
                        type="text"
                        value={day.name}
                        onChange={(e) => {
                          const val = e.target.value;
                          setEditWorkoutDays((prev) =>
                            prev.map((d, i) =>
                              i === dIdx ? { ...d, name: val } : d
                            )
                          );
                        }}
                        placeholder="اسم اليوم (مثال: Upper Body A)"
                        className="flex-1 min-w-[180px] px-3 py-1.5 rounded-xl bg-[#F6F8F5] border border-[#E1E5DF] text-xs font-black"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          setEditWorkoutDays((prev) =>
                            prev.map((d, i) =>
                              i === dIdx
                                ? {
                                    ...d,
                                    exercises: [
                                      ...d.exercises,
                                      {
                                        muscleGroupId:
                                          muscleGroups[0]?.id || "",
                                        exerciseName: "",
                                        exerciseNameAr: "",
                                        targetMuscle:
                                          muscleGroups[0]?.nameAr || "",
                                        equipment: "",
                                        sets: 3,
                                        repsMin: 8,
                                        repsMax: 12,
                                        restSeconds: 90,
                                        tempo: "",
                                        rirTarget: "RIR 1-2",
                                        videoUrl: "",
                                        notes: "",
                                        alternatives: [],
                                      },
                                    ],
                                  }
                                : d
                            )
                          )
                        }
                        className="px-2.5 py-1.5 rounded-xl bg-[#14181F] text-[#C6F24E] text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                      >
                        <Plus className="h-3 w-3" />
                        <span>إضافة تمرين</span>
                      </button>
                      {editWorkoutDays.length > 1 && (
                        <button
                          type="button"
                          onClick={() =>
                            setEditWorkoutDays((prev) =>
                              prev.filter((_, i) => i !== dIdx)
                            )
                          }
                          className="p-1.5 rounded-xl bg-red-50 text-red-600 hover:bg-red-100 cursor-pointer"
                          title="حذف اليوم"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>

                    <div className="space-y-2.5">
                      {day.exercises.map((ex, eIdx) => (
                        <div
                          key={eIdx}
                          className="p-3 rounded-xl bg-[#F8FAF6] border border-[#E1E5DF] space-y-2 text-xs"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[11px] font-black text-[#14181F]">
                              تمرين #{eIdx + 1}
                            </span>
                            {day.exercises.length > 1 && (
                              <button
                                type="button"
                                onClick={() =>
                                  setEditWorkoutDays((prev) =>
                                    prev.map((d, i) =>
                                      i === dIdx
                                        ? {
                                            ...d,
                                            exercises: d.exercises.filter(
                                              (_, j) => j !== eIdx
                                            ),
                                          }
                                        : d
                                    )
                                  )
                                }
                                className="text-[10px] font-bold text-red-600 hover:underline cursor-pointer"
                              >
                                حذف التمرين
                              </button>
                            )}
                          </div>

                          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                            <div>
                              <label className="text-[10px] font-bold text-[#5B6470] block mb-0.5">
                                العضلة المستهدفة (Muscle Group)
                              </label>
                              <SearchableSelect
                                value={ex.muscleGroupId}
                                onChange={(e) => {
                                  const newId = e.target.value;
                                  const picked = muscleGroups.find(
                                    (m) => m.id === newId
                                  );
                                  setEditWorkoutDays((prev) =>
                                    prev.map((d, i) =>
                                      i === dIdx
                                        ? {
                                            ...d,
                                            exercises: d.exercises.map((x, j) =>
                                              j === eIdx
                                                ? {
                                                    ...x,
                                                    muscleGroupId: newId,
                                                    targetMuscle: picked
                                                      ? `${picked.nameAr} (${picked.nameEn})`
                                                      : "",
                                                  }
                                                : x
                                            ),
                                          }
                                        : d
                                    )
                                  );
                                }}
                                placeholder="اختر العضلة المستهدفة (عربي أو إنجليزي)..."
                                className="w-full px-2.5 py-1.5 rounded-lg bg-white border border-[#E1E5DF] text-xs font-bold"
                              >
                                <option value="">-- اختر العضلة --</option>
                                {muscleGroups.map((mg) => (
                                  <option key={mg.id} value={mg.id}>
                                    {mg.nameAr} ({mg.nameEn})
                                  </option>
                                ))}
                              </SearchableSelect>
                            </div>
                            <div>
                              <label className="text-[10px] font-bold text-[#5B6470] block mb-0.5">
                                اسم التمرين بالعربي
                              </label>
                              <input
                                type="text"
                                value={ex.exerciseNameAr}
                                onChange={(e) => {
                                  const val = e.target.value;
                                  setEditWorkoutDays((prev) =>
                                    prev.map((d, i) =>
                                      i === dIdx
                                        ? {
                                            ...d,
                                            exercises: d.exercises.map((x, j) =>
                                              j === eIdx
                                                ? { ...x, exerciseNameAr: val }
                                                : x
                                            ),
                                          }
                                        : d
                                    )
                                  );
                                }}
                                placeholder="اسم التمرين بالعربي"
                                className="w-full px-2.5 py-1.5 rounded-lg bg-white border border-[#E1E5DF] text-xs font-bold"
                              />
                            </div>
                            <div>
                              <label className="text-[10px] font-bold text-[#5B6470] block mb-0.5">
                                Exercise Name (EN)
                              </label>
                              <input
                                type="text"
                                value={ex.exerciseName}
                                onChange={(e) => {
                                  const val = e.target.value;
                                  setEditWorkoutDays((prev) =>
                                    prev.map((d, i) =>
                                      i === dIdx
                                        ? {
                                            ...d,
                                            exercises: d.exercises.map((x, j) =>
                                              j === eIdx
                                                ? { ...x, exerciseName: val }
                                                : x
                                            ),
                                          }
                                        : d
                                    )
                                  );
                                }}
                                placeholder="Exercise Name (EN)"
                                className="w-full px-2.5 py-1.5 rounded-lg bg-white border border-[#E1E5DF] text-xs"
                              />
                            </div>
                          </div>

                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                            <input
                              type="text"
                              value={ex.equipment}
                              onChange={(e) => {
                                const val = e.target.value;
                                setEditWorkoutDays((prev) =>
                                  prev.map((d, i) =>
                                    i === dIdx
                                      ? {
                                          ...d,
                                          exercises: d.exercises.map((x, j) =>
                                            j === eIdx
                                              ? { ...x, equipment: val }
                                              : x
                                          ),
                                        }
                                      : d
                                  )
                                );
                              }}
                              placeholder="الأداة (Dumbbell / Cable / Machine)"
                              className="px-2.5 py-1.5 rounded-lg bg-white border border-[#E1E5DF] text-xs"
                            />
                            <input
                              type="text"
                              value={ex.rirTarget}
                              onChange={(e) => {
                                const val = e.target.value;
                                setEditWorkoutDays((prev) =>
                                  prev.map((d, i) =>
                                    i === dIdx
                                      ? {
                                          ...d,
                                          exercises: d.exercises.map((x, j) =>
                                            j === eIdx
                                              ? { ...x, rirTarget: val }
                                              : x
                                          ),
                                        }
                                      : d
                                  )
                                );
                              }}
                              placeholder="RIR (مثال: RIR 0-1)"
                              className="px-2.5 py-1.5 rounded-lg bg-white border border-[#E1E5DF] text-xs"
                            />
                          </div>

                          <div className="grid grid-cols-4 gap-2">
                            <div>
                              <label className="text-[10px] text-[#5B6470] block">
                                مجموعات
                              </label>
                              <input
                                type="number"
                                min={1}
                                max={12}
                                value={ex.sets}
                                onChange={(e) => {
                                  const val = Number(e.target.value);
                                  setEditWorkoutDays((prev) =>
                                    prev.map((d, i) =>
                                      i === dIdx
                                        ? {
                                            ...d,
                                            exercises: d.exercises.map((x, j) =>
                                              j === eIdx
                                                ? { ...x, sets: val }
                                                : x
                                            ),
                                          }
                                        : d
                                    )
                                  );
                                }}
                                className="w-full px-2 py-1 rounded-lg bg-white border border-[#E1E5DF] font-mono font-bold text-xs"
                              />
                            </div>
                            <div>
                              <label className="text-[10px] text-[#5B6470] block">
                                أقل عدات
                              </label>
                              <input
                                type="number"
                                min={1}
                                value={ex.repsMin}
                                onChange={(e) => {
                                  const val = Number(e.target.value);
                                  setEditWorkoutDays((prev) =>
                                    prev.map((d, i) =>
                                      i === dIdx
                                        ? {
                                            ...d,
                                            exercises: d.exercises.map((x, j) =>
                                              j === eIdx
                                                ? { ...x, repsMin: val }
                                                : x
                                            ),
                                          }
                                        : d
                                    )
                                  );
                                }}
                                className="w-full px-2 py-1 rounded-lg bg-white border border-[#E1E5DF] font-mono font-bold text-xs"
                              />
                            </div>
                            <div>
                              <label className="text-[10px] text-[#5B6470] block">
                                أقصى عدات
                              </label>
                              <input
                                type="number"
                                min={1}
                                value={ex.repsMax}
                                onChange={(e) => {
                                  const val = Number(e.target.value);
                                  setEditWorkoutDays((prev) =>
                                    prev.map((d, i) =>
                                      i === dIdx
                                        ? {
                                            ...d,
                                            exercises: d.exercises.map((x, j) =>
                                              j === eIdx
                                                ? { ...x, repsMax: val }
                                                : x
                                            ),
                                          }
                                        : d
                                    )
                                  );
                                }}
                                className="w-full px-2 py-1 rounded-lg bg-white border border-[#E1E5DF] font-mono font-bold text-xs"
                              />
                            </div>
                            <div>
                              <label className="text-[10px] text-[#5B6470] block">
                                راحة (ث)
                              </label>
                              <input
                                type="number"
                                min={0}
                                value={ex.restSeconds}
                                onChange={(e) => {
                                  const val = Number(e.target.value);
                                  setEditWorkoutDays((prev) =>
                                    prev.map((d, i) =>
                                      i === dIdx
                                        ? {
                                            ...d,
                                            exercises: d.exercises.map((x, j) =>
                                              j === eIdx
                                                ? { ...x, restSeconds: val }
                                                : x
                                            ),
                                          }
                                        : d
                                    )
                                  );
                                }}
                                className="w-full px-2 py-1 rounded-lg bg-white border border-[#E1E5DF] font-mono font-bold text-xs"
                              />
                            </div>
                          </div>

                          {/* Exercise Video Explanation Link Input */}
                          <div className="pt-1">
                            <div className="flex items-center justify-between gap-2 mb-1">
                              <label className="text-[10px] font-bold text-[#5B6470] flex items-center gap-1">
                                <Video className="h-3 w-3 text-red-600" />
                                <span>
                                  رابط فيديو شرح التمرين (يوتيوب، إنستجرام، تيك
                                  توك، أو رابطك الخاص — اختياري)
                                </span>
                              </label>
                              {ex.videoUrl.trim() &&
                                /^https?:\/\//i.test(
                                  normalizeVideoUrl(ex.videoUrl)
                                ) && (
                                  <span className="text-[10px] font-black text-emerald-700">
                                    ✓ {getVideoPlatformLabel(normalizeVideoUrl(ex.videoUrl))}
                                  </span>
                                )}
                            </div>
                            <div className="flex items-center gap-1.5">
                              <input
                                type="url"
                                dir="ltr"
                                value={ex.videoUrl}
                                onChange={(e) => {
                                  const val = e.target.value;
                                  setEditWorkoutDays((prev) =>
                                    prev.map((d, i) =>
                                      i === dIdx
                                        ? {
                                            ...d,
                                            exercises: d.exercises.map((x, j) =>
                                              j === eIdx
                                                ? { ...x, videoUrl: val }
                                                : x
                                            ),
                                          }
                                        : d
                                    )
                                  );
                                }}
                                onBlur={(e) => {
                                  const normalized = normalizeVideoUrl(
                                    e.target.value
                                  );
                                  if (normalized !== e.target.value) {
                                    setEditWorkoutDays((prev) =>
                                      prev.map((d, i) =>
                                        i === dIdx
                                          ? {
                                              ...d,
                                              exercises: d.exercises.map(
                                                (x, j) =>
                                                  j === eIdx
                                                    ? {
                                                        ...x,
                                                        videoUrl: normalized,
                                                      }
                                                    : x
                                              ),
                                            }
                                          : d
                                      )
                                    );
                                  }
                                }}
                                placeholder="https://www.youtube.com/watch?v=... أو رابط الفيديو الخاص بك"
                                className="flex-1 px-2.5 py-1.5 rounded-lg bg-white border border-[#E1E5DF] text-xs font-mono text-left focus:outline-none focus:border-[#14181F]"
                              />
                              {ex.videoUrl.trim() &&
                                /^https?:\/\//i.test(
                                  normalizeVideoUrl(ex.videoUrl)
                                ) && (
                                  <a
                                    href={normalizeVideoUrl(ex.videoUrl)}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="px-2.5 py-1.5 rounded-lg bg-[#14181F] text-[#C6F24E] text-[10px] font-black inline-flex items-center gap-1 shrink-0 hover:bg-black"
                                    title="تجربة فتح رابط الفيديو"
                                  >
                                    <ExternalLink className="h-3 w-3" />
                                    <span>معاينة</span>
                                  </a>
                                )}
                              {ex.videoUrl.trim() && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setEditWorkoutDays((prev) =>
                                      prev.map((d, i) =>
                                        i === dIdx
                                          ? {
                                              ...d,
                                              exercises: d.exercises.map(
                                                (x, j) =>
                                                  j === eIdx
                                                    ? { ...x, videoUrl: "" }
                                                    : x
                                              ),
                                            }
                                          : d
                                      )
                                    )
                                  }
                                  className="p-1.5 rounded-lg bg-red-50 text-red-600 hover:bg-red-100 cursor-pointer shrink-0"
                                  title="إزالة رابط الفيديو"
                                >
                                  <X className="h-3.5 w-3.5" />
                                </button>
                              )}
                            </div>
                            {ex.videoUrl.trim() &&
                              !/^https?:\/\//i.test(
                                normalizeVideoUrl(ex.videoUrl)
                              ) && (
                                <p className="text-[10px] text-red-600 font-bold mt-1">
                                  ⚠️ يرجى إدخال رابط صحيح يبدأ بـ https:// أو
                                  http://
                                </p>
                              )}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </section>
            )}

            {/* ==================== EDIT MODE: NUTRITION DAYS, MEALS & FOODS ==================== */}
            {isEditing && kind === "nutrition" && (
              <section className="space-y-4">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-black text-[#14181F]">
                    الأيام والوجبات الغذائية ({editNutritionDays.length} يوم)
                  </h3>
                  <Button
                    type="button"
                    variant="lime"
                    size="sm"
                    onClick={() =>
                      setEditNutritionDays((prev) => [
                        ...prev,
                        {
                          name: `اليوم ${prev.length + 1}`,
                          dayType: "moderate",
                          meals: [
                            {
                              name: "الوجبة 1",
                              time: "09:00",
                              foods: [
                                {
                                  foodName: "",
                                  foodNameAr: "",
                                  quantity: 100,
                                  unit: "g",
                                  calories: 0,
                                  protein: 0,
                                  carbs: 0,
                                  fat: 0,
                                  notes: "",
                                  alternatives: [],
                                },
                              ],
                            },
                          ],
                        },
                      ])
                    }
                    className="font-bold text-xs rounded-xl"
                  >
                    <Plus className="h-3.5 w-3.5 me-1" />
                    <span>إضافة يوم</span>
                  </Button>
                </div>

                {editNutritionDays.map((day, dIdx) => (
                  <div
                    key={dIdx}
                    className="bg-white border border-[#E1E5DF] rounded-2xl p-4 space-y-3 shadow-xs"
                  >
                    <div className="flex items-center gap-2 flex-wrap pb-2 border-b border-[#E1E5DF]">
                      <input
                        type="text"
                        value={day.name}
                        onChange={(e) => {
                          const val = e.target.value;
                          setEditNutritionDays((prev) =>
                            prev.map((d, i) =>
                              i === dIdx ? { ...d, name: val } : d
                            )
                          );
                        }}
                        className="flex-1 min-w-[180px] px-3 py-1.5 rounded-xl bg-[#F6F8F5] border border-[#E1E5DF] text-xs font-black"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          setEditNutritionDays((prev) =>
                            prev.map((d, i) =>
                              i === dIdx
                                ? {
                                    ...d,
                                    meals: [
                                      ...d.meals,
                                      {
                                        name: `الوجبة ${d.meals.length + 1}`,
                                        time: "",
                                        foods: [
                                          {
                                            foodName: "",
                                            foodNameAr: "",
                                            quantity: 100,
                                            unit: "g",
                                            calories: 0,
                                            protein: 0,
                                            carbs: 0,
                                            fat: 0,
                                            notes: "",
                                            alternatives: [],
                                          },
                                        ],
                                      },
                                    ],
                                  }
                                : d
                            )
                          )
                        }
                        className="px-2.5 py-1.5 rounded-xl bg-emerald-700 text-white text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                      >
                        <Plus className="h-3 w-3" />
                        <span>إضافة وجبة</span>
                      </button>
                      {editNutritionDays.length > 1 && (
                        <button
                          type="button"
                          onClick={() =>
                            setEditNutritionDays((prev) =>
                              prev.filter((_, i) => i !== dIdx)
                            )
                          }
                          className="p-1.5 rounded-xl bg-red-50 text-red-600 cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>

                    <div className="space-y-3">
                      {day.meals.map((meal, mIdx) => (
                        <div
                          key={mIdx}
                          className="p-3 rounded-xl bg-[#F8FAF6] border border-[#E1E5DF] space-y-2.5"
                        >
                          <div className="flex items-center gap-2 flex-wrap">
                            <input
                              type="text"
                              value={meal.name}
                              onChange={(e) => {
                                const val = e.target.value;
                                setEditNutritionDays((prev) =>
                                  prev.map((d, i) =>
                                    i === dIdx
                                      ? {
                                          ...d,
                                          meals: d.meals.map((m, j) =>
                                            j === mIdx ? { ...m, name: val } : m
                                          ),
                                        }
                                      : d
                                  )
                                );
                              }}
                              placeholder="اسم الوجبة (فطار / غداء...)"
                              className="flex-1 min-w-[140px] px-2.5 py-1.5 rounded-lg bg-white border border-[#E1E5DF] text-xs font-bold"
                            />
                            <input
                              type="text"
                              value={meal.time}
                              onChange={(e) => {
                                const val = e.target.value;
                                setEditNutritionDays((prev) =>
                                  prev.map((d, i) =>
                                    i === dIdx
                                      ? {
                                          ...d,
                                          meals: d.meals.map((m, j) =>
                                            j === mIdx ? { ...m, time: val } : m
                                          ),
                                        }
                                      : d
                                  )
                                );
                              }}
                              placeholder="الوقت (09:00)"
                              className="w-24 px-2.5 py-1.5 rounded-lg bg-white border border-[#E1E5DF] text-xs font-mono"
                            />
                            <button
                              type="button"
                              onClick={() =>
                                setEditNutritionDays((prev) =>
                                  prev.map((d, i) =>
                                    i === dIdx
                                      ? {
                                          ...d,
                                          meals: d.meals.map((m, j) =>
                                            j === mIdx
                                              ? {
                                                  ...m,
                                                  foods: [
                                                    ...m.foods,
                                                    {
                                                      foodName: "",
                                                      foodNameAr: "",
                                                      quantity: 100,
                                                      unit: "g",
                                                      calories: 0,
                                                      protein: 0,
                                                      carbs: 0,
                                                      fat: 0,
                                                      notes: "",
                                                      alternatives: [],
                                                    },
                                                  ],
                                                }
                                              : m
                                          ),
                                        }
                                      : d
                                  )
                                )
                              }
                              className="px-2 py-1 rounded-lg bg-[#14181F] text-[#C6F24E] text-[10px] font-bold cursor-pointer"
                            >
                              + صنف
                            </button>
                            {day.meals.length > 1 && (
                              <button
                                type="button"
                                onClick={() =>
                                  setEditNutritionDays((prev) =>
                                    prev.map((d, i) =>
                                      i === dIdx
                                        ? {
                                            ...d,
                                            meals: d.meals.filter(
                                              (_, j) => j !== mIdx
                                            ),
                                          }
                                        : d
                                    )
                                  )
                                }
                                className="text-[10px] font-bold text-red-600 hover:underline cursor-pointer"
                              >
                                حذف الوجبة
                              </button>
                            )}
                          </div>

                          <div className="space-y-2">
                            {meal.foods.map((food, fIdx) => (
                              <div
                                key={fIdx}
                                className="p-2.5 rounded-lg bg-white border border-[#E1E5DF] space-y-2"
                              >
                                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                                  <input
                                    type="text"
                                    value={food.foodNameAr}
                                    onChange={(e) => {
                                      const val = e.target.value;
                                      setEditNutritionDays((prev) =>
                                        prev.map((d, i) =>
                                          i === dIdx
                                            ? {
                                                ...d,
                                                meals: d.meals.map((m, j) =>
                                                  j === mIdx
                                                    ? {
                                                        ...m,
                                                        foods: m.foods.map(
                                                          (f, k) =>
                                                            k === fIdx
                                                              ? {
                                                                  ...f,
                                                                  foodNameAr:
                                                                    val,
                                                                }
                                                              : f
                                                        ),
                                                      }
                                                    : m
                                                ),
                                              }
                                            : d
                                        )
                                      );
                                    }}
                                    placeholder="الصنف بالعربي (مثال: صدور فراخ)"
                                    className="px-2 py-1 rounded-lg bg-[#F9FAF8] border border-[#E1E5DF] text-xs font-bold"
                                  />
                                  <div className="grid grid-cols-2 gap-1.5">
                                    <input
                                      type="number"
                                      value={food.quantity}
                                      onChange={(e) => {
                                        const val = Number(e.target.value);
                                        setEditNutritionDays((prev) =>
                                          prev.map((d, i) =>
                                            i === dIdx
                                              ? {
                                                  ...d,
                                                  meals: d.meals.map((m, j) =>
                                                    j === mIdx
                                                      ? {
                                                          ...m,
                                                          foods: m.foods.map(
                                                            (f, k) =>
                                                              k === fIdx
                                                                ? {
                                                                    ...f,
                                                                    quantity:
                                                                      val,
                                                                  }
                                                                : f
                                                          ),
                                                        }
                                                      : m
                                                  ),
                                                }
                                              : d
                                          )
                                        );
                                      }}
                                      placeholder="الكمية"
                                      className="px-2 py-1 rounded-lg bg-[#F9FAF8] border border-[#E1E5DF] text-xs font-mono font-bold"
                                    />
                                    <input
                                      type="text"
                                      value={food.unit}
                                      onChange={(e) => {
                                        const val = e.target.value;
                                        setEditNutritionDays((prev) =>
                                          prev.map((d, i) =>
                                            i === dIdx
                                              ? {
                                                  ...d,
                                                  meals: d.meals.map((m, j) =>
                                                    j === mIdx
                                                      ? {
                                                          ...m,
                                                          foods: m.foods.map(
                                                            (f, k) =>
                                                              k === fIdx
                                                                ? {
                                                                    ...f,
                                                                    unit: val,
                                                                  }
                                                                : f
                                                          ),
                                                        }
                                                      : m
                                                  ),
                                                }
                                              : d
                                          )
                                        );
                                      }}
                                      placeholder="الوحدة (g)"
                                      className="px-2 py-1 rounded-lg bg-[#F9FAF8] border border-[#E1E5DF] text-xs font-mono"
                                    />
                                  </div>
                                  <div className="flex items-center justify-end">
                                    {meal.foods.length > 1 && (
                                      <button
                                        type="button"
                                        onClick={() =>
                                          setEditNutritionDays((prev) =>
                                            prev.map((d, i) =>
                                              i === dIdx
                                                ? {
                                                    ...d,
                                                    meals: d.meals.map((m, j) =>
                                                      j === mIdx
                                                        ? {
                                                            ...m,
                                                            foods:
                                                              m.foods.filter(
                                                                (_, k) =>
                                                                  k !== fIdx
                                                              ),
                                                          }
                                                        : m
                                                    ),
                                                  }
                                                : d
                                            )
                                          )
                                        }
                                        className="text-[10px] font-bold text-red-600 hover:underline cursor-pointer"
                                      >
                                        حذف الصنف
                                      </button>
                                    )}
                                  </div>
                                </div>

                                <div className="grid grid-cols-4 gap-1.5 text-[10px]">
                                  {(
                                    [
                                      ["calories", "سعرات"],
                                      ["protein", "بروتين"],
                                      ["carbs", "كارب"],
                                      ["fat", "دهون"],
                                    ] as const
                                  ).map(([field, label]) => (
                                    <div key={field}>
                                      <span className="text-[#5B6470] block">
                                        {label}
                                      </span>
                                      <input
                                        type="number"
                                        value={food[field]}
                                        onChange={(e) => {
                                          const val = Number(e.target.value);
                                          setEditNutritionDays((prev) =>
                                            prev.map((d, i) =>
                                              i === dIdx
                                                ? {
                                                    ...d,
                                                    meals: d.meals.map((m, j) =>
                                                      j === mIdx
                                                        ? {
                                                            ...m,
                                                            foods: m.foods.map(
                                                              (f, k) =>
                                                                k === fIdx
                                                                  ? {
                                                                      ...f,
                                                                      [field]:
                                                                        val,
                                                                    }
                                                                  : f
                                                            ),
                                                          }
                                                        : m
                                                    ),
                                                  }
                                                : d
                                            )
                                          );
                                        }}
                                        className="w-full px-2 py-1 rounded-md bg-[#F9FAF8] border border-[#E1E5DF] font-mono font-bold text-xs"
                                      />
                                    </div>
                                  ))}
                                </div>
                              </div>
                            ))}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </section>
            )}
          </>
        )}
      </main>

      {/* ==================== DELETE CONFIRMATION MODAL ==================== */}
      {showDeleteModal && activePlan && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-[2px] flex items-center justify-center p-4">
          <div
            className="bg-white rounded-2xl border border-[#E1E5DF] w-full max-w-md p-5 space-y-4 shadow-2xl text-start"
            dir="rtl"
          >
            <div className="flex items-start gap-3">
              <div className="h-10 w-10 rounded-xl bg-red-50 text-red-600 flex items-center justify-center shrink-0">
                <Trash2 className="h-5 w-5" />
              </div>
              <div className="space-y-1">
                <h3 className="text-base font-black text-[#14181F]">
                  تأكيد حذف الخطة
                </h3>
                <p className="text-xs text-[#5B6470] leading-relaxed">
                  هل أنت متأكد من حذف{" "}
                  <strong className="text-[#14181F]">"{activePlan.name}"</strong>
                  ؟{" "}
                  {activePlan.isTemplate
                    ? "سيتم حذف القالب من مكتبتك فقط، ولن تتأثر الخطط التي تم إسنادها بالفعل للمتدربين."
                    : "سيتم حذف هذه الخطة من حساب المتدرب نهائياً."}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2 pt-2">
              <Button
                type="button"
                variant="default"
                disabled={isDeleting}
                onClick={handleDeletePlan}
                className="flex-1 bg-red-600 hover:bg-red-700 text-white font-black text-xs rounded-xl"
              >
                {isDeleting ? (
                  <Loader2 className="h-4 w-4 animate-spin me-1.5" />
                ) : (
                  <Trash2 className="h-4 w-4 me-1.5" />
                )}
                <span>نعم، احذف نهائياً</span>
              </Button>
              <Button
                type="button"
                variant="outline"
                disabled={isDeleting}
                onClick={() => setShowDeleteModal(false)}
                className="font-bold text-xs rounded-xl"
              >
                إلغاء
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* ==================== MULTI-ASSIGN MODAL ==================== */}
      {showAssignModal && activePlan && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-[2px] flex items-center justify-center p-4">
          <div
            className="bg-white rounded-2xl border border-[#E1E5DF] w-full max-w-md shadow-2xl overflow-hidden text-start"
            dir="rtl"
          >
            <div className="p-4 bg-[#14181F] text-white flex items-center justify-between">
              <div className="min-w-0">
                <p className="text-[10px] text-[#C6F24E] font-bold">
                  إسناد القالب إلى متدربين
                </p>
                <h4 className="text-sm font-black truncate">
                  {activePlan.name}
                </h4>
              </div>
              <button
                type="button"
                onClick={() => setShowAssignModal(false)}
                className="p-1.5 rounded-lg bg-white/10 hover:bg-white/20 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="p-4 space-y-3">
              <div>
                <label className="text-[11px] font-bold text-[#5B6470] block mb-1">
                  اسم الخطة للمتدربين (اختياري):
                </label>
                <input
                  type="text"
                  value={assignCustomName}
                  onChange={(e) => setAssignCustomName(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-[#F6F8F5] border border-[#E1E5DF] text-xs font-bold"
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
                        ? "إلغاء الكل"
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
                    placeholder="ابحث بالاسم أو الكود..."
                    className="w-full pr-8 pl-3 py-1.5 rounded-xl bg-[#F6F8F5] border border-[#E1E5DF] text-xs"
                  />
                </div>

                <div className="max-h-56 overflow-y-auto space-y-1.5 border border-[#E1E5DF] rounded-xl p-2 bg-[#F9FAF8]">
                  {filteredTraineesForAssign.length === 0 ? (
                    <p className="text-xs text-center text-[#5B6470] py-4">
                      لا يوجد متدربون متاحون
                    </p>
                  ) : (
                    filteredTraineesForAssign.map((t) => {
                      const checked = selectedMemberIds.includes(t.memberId);
                      return (
                        <button
                          key={t.memberId}
                          type="button"
                          onClick={() =>
                            setSelectedMemberIds((prev) =>
                              prev.includes(t.memberId)
                                ? prev.filter((x) => x !== t.memberId)
                                : [...prev, t.memberId]
                            )
                          }
                          className={`w-full p-2.5 rounded-xl border flex items-center justify-between gap-2 text-start cursor-pointer ${
                            checked
                              ? "bg-[#14181F] text-white border-[#14181F]"
                              : "bg-white text-[#14181F] border-[#E1E5DF]"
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
                              كود: {t.member?.code || "—"}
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

              <div className="flex items-center gap-2 pt-1">
                <Button
                  type="button"
                  variant="lime"
                  disabled={isAssigning || selectedMemberIds.length === 0}
                  onClick={handleConfirmAssign}
                  className="flex-1 font-black text-xs rounded-xl"
                >
                  {isAssigning ? (
                    <Loader2 className="h-4 w-4 animate-spin me-1.5" />
                  ) : (
                    <UserPlus className="h-4 w-4 me-1.5" />
                  )}
                  <span>تأكيد الإسناد ({selectedMemberIds.length})</span>
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setShowAssignModal(false)}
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
