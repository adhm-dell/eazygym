import { http } from "../../lib/api";
import type {
  AiChatRequestDto,
  AiChatResponse,
  SaveWorkoutPlanDto,
  SaveNutritionPlanDto,
  UpdateWorkoutTemplateDto,
  UpdateNutritionTemplateDto,
  AssignPlanTemplateDto,
  SaveExistingPlanAsTemplateDto,
  CoachDashboardSummary,
  TrainingGoal,
  MuscleGroupItem,
  MuscleWeeklyVolumeItem,
} from "@gym/contracts";

export interface TraineeTrainingOverview {
  workoutPlan: any | null;
  nutritionPlan: any | null;
  workoutLogs: Array<{
    id: string;
    dayName: string;
    startedAt: string;
    finishedAt?: string | null;
    totalVolume: number;
    notes?: string | null;
    exercises: Array<{
      id: string;
      exerciseName: string;
      orderIndex: number;
      sets: Array<{
        id: string;
        setNumber: number;
        reps: number;
        weight: number;
        rir?: number | null;
      }>;
    }>;
  }>;
  exerciseProgress: Record<
    string,
    {
      exerciseName: string;
      sessionsCount: number;
      lastLoggedAt: string;
      latestVolume: number;
      latestMaxWeight: number;
      latestBestReps: number;
      oneRepMax: number;
      volumeDiff: number | null;
      weightDiff: number | null;
      oneRepMaxDiff: number | null;
      lastSets: Array<{ weight: number; reps: number; rir: number | null }>;
      recommendation: {
        action: "INCREASE_WEIGHT" | "INCREASE_REPS" | "HOLD" | "DELOAD";
        suggestedWeight: number;
        suggestedReps: number;
        reasonAr: string;
      };
    }
  >;
  bodyWeightLogs: Array<{
    id: string;
    weight: number;
    smm?: number | null;
    pbf?: number | null;
    notes?: string | null;
    loggedAt: string;
  }>;
  weightSummary: {
    startWeight: number;
    currentWeight: number;
    weightChange: number;
    smmChange: number | null;
    pbfChange: number | null;
    logsCount: number;
  } | null;
}

export interface WorkoutPlanTemplate {
  id: string;
  name: string;
  goal: TrainingGoal;
  weeks: number;
  splitName?: string | null;
  phase?: string | null;
  fitnessLevel?: string | null;
  workoutPlace?: string | null;
  notes?: string | null;
  tags: string[];
  isTemplate: boolean;
  assignedTotalCount?: number;
  assignedActiveCount?: number;
  assignedMembers?: Array<{ id: string; name: string; code: string }>;
  weeklyVolumeByMuscle?: MuscleWeeklyVolumeItem[];
  member?: { id: string; name: string; code: string; phone?: string } | null;
  createdAt: string;
  updatedAt: string;
  coach?: { id: string; name: string };
  days: Array<{
    id: string;
    dayIndex: number;
    name: string;
    targetMuscles: string[];
    exercises: Array<{
      id: string;
      muscleGroupId?: string | null;
      muscleGroup?: MuscleGroupItem | null;
      orderIndex: number;
      exerciseName: string;
      exerciseNameAr?: string | null;
      targetMuscle?: string | null;
      equipment?: string | null;
      sets: number;
      repsMin: number;
      repsMax: number;
      restSeconds: number;
      rirTarget?: string | null;
      alternatives?: any;
      videoUrl?: string | null;
      notes?: string | null;
    }>;
  }>;
}

export interface NutritionPlanTemplate {
  id: string;
  name: string;
  goal: TrainingGoal;
  weeks: number;
  dietType?: string | null;
  dailyCalories: number;
  dailyProtein: number;
  dailyCarbs: number;
  dailyFat: number;
  notes?: string | null;
  tags: string[];
  isTemplate: boolean;
  assignedTotalCount?: number;
  assignedActiveCount?: number;
  assignedMembers?: Array<{ id: string; name: string; code: string }>;
  member?: { id: string; name: string; code: string; phone?: string } | null;
  createdAt: string;
  updatedAt: string;
  coach?: { id: string; name: string };
  days: Array<{
    id: string;
    dayIndex: number;
    name: string;
    dayType: string;
    meals: Array<{
      id: string;
      orderIndex: number;
      name: string;
      time?: string | null;
      foods: Array<{
        id: string;
        orderIndex: number;
        foodName: string;
        foodNameAr?: string | null;
        quantity: number;
        unit: string;
        calories: number;
        protein: number;
        carbs: number;
        fat: number;
        alternatives?: any;
        notes?: string | null;
      }>;
    }>;
  }>;
}

export interface AiSessionSummary {
  id: string;
  title: string;
  mode: "WORKOUT" | "NUTRITION" | "BOTH";
  memberId?: string | null;
  member?: { id: string; name: string; code: string } | null;
  messagesCount: number;
  hasWorkoutPlan: boolean;
  hasNutritionPlan: boolean;
  workoutPlanName?: string | null;
  nutritionPlanName?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AiSessionDetail {
  id: string;
  title?: string | null;
  mode: "WORKOUT" | "NUTRITION" | "BOTH";
  memberId?: string | null;
  member?: { id: string; name: string; code: string } | null;
  messages: Array<{
    role: "user" | "assistant";
    content: string;
    questions?: any[];
    workoutPlan?: any | null;
    nutritionPlan?: any | null;
    timestamp?: string;
  }>;
  lastDraftPlan?: {
    workoutPlan?: any | null;
    nutritionPlan?: any | null;
  } | null;
  createdAt: string;
  updatedAt: string;
}

export const coachTrainingApi = {
  listMuscleGroups: async (): Promise<MuscleGroupItem[]> =>
    http.get<MuscleGroupItem[]>("/training/muscle-groups"),

  aiChat: async (dto: AiChatRequestDto): Promise<AiChatResponse> =>
    http.post<AiChatResponse>("/training/ai/chat", dto),

  listAiSessions: async (memberId?: string): Promise<AiSessionSummary[]> => {
    const query = memberId ? `?memberId=${encodeURIComponent(memberId)}` : "";
    return http.get<AiSessionSummary[]>(`/training/ai/sessions${query}`);
  },

  getAiSession: async (id: string): Promise<AiSessionDetail> =>
    http.get<AiSessionDetail>(`/training/ai/sessions/${id}`),

  deleteAiSession: async (id: string): Promise<{ deleted: boolean; id: string }> =>
    http.delete<{ deleted: boolean; id: string }>(`/training/ai/sessions/${id}`),

  saveWorkoutPlan: async (dto: SaveWorkoutPlanDto) =>
    http.post<any>("/training/workout-plans", dto),

  getWorkoutPlan: async (id: string): Promise<WorkoutPlanTemplate> =>
    http.get<WorkoutPlanTemplate>(`/training/workout-plans/${id}`),

  updateWorkoutPlan: async (id: string, dto: UpdateWorkoutTemplateDto) =>
    http.patch<WorkoutPlanTemplate>(`/training/workout-plans/${id}`, dto),

  deleteWorkoutPlan: async (id: string) =>
    http.delete<{ success: boolean }>(`/training/workout-plans/${id}`),

  saveNutritionPlan: async (dto: SaveNutritionPlanDto) =>
    http.post<any>("/training/nutrition-plans", dto),

  getNutritionPlan: async (id: string): Promise<NutritionPlanTemplate> =>
    http.get<NutritionPlanTemplate>(`/training/nutrition-plans/${id}`),

  updateNutritionPlan: async (id: string, dto: UpdateNutritionTemplateDto) =>
    http.patch<NutritionPlanTemplate>(`/training/nutrition-plans/${id}`, dto),

  deleteNutritionPlan: async (id: string) =>
    http.delete<{ success: boolean }>(`/training/nutrition-plans/${id}`),

  // Saved Plans Library (Templates)
  listWorkoutTemplates: async (params?: {
    q?: string;
    goal?: string;
  }): Promise<WorkoutPlanTemplate[]> => {
    const sp = new URLSearchParams();
    if (params?.q) sp.set("q", params.q);
    if (params?.goal) sp.set("goal", params.goal);
    const qs = sp.toString();
    return http.get<WorkoutPlanTemplate[]>(
      `/training/templates/workout${qs ? `?${qs}` : ""}`
    );
  },

  updateWorkoutTemplate: async (id: string, dto: UpdateWorkoutTemplateDto) =>
    http.patch<WorkoutPlanTemplate>(`/training/templates/workout/${id}`, dto),

  assignWorkoutTemplate: async (id: string, dto: AssignPlanTemplateDto) =>
    http.post<{ assignedCount: number; memberNames: string[]; plans: any[] }>(
      `/training/templates/workout/${id}/assign`,
      dto
    ),

  saveWorkoutPlanAsTemplate: async (
    planId: string,
    dto?: Partial<SaveExistingPlanAsTemplateDto>
  ) =>
    http.post<WorkoutPlanTemplate>(
      `/training/workout-plans/${planId}/save-as-template`,
      dto || {}
    ),

  listNutritionTemplates: async (params?: {
    q?: string;
    goal?: string;
  }): Promise<NutritionPlanTemplate[]> => {
    const sp = new URLSearchParams();
    if (params?.q) sp.set("q", params.q);
    if (params?.goal) sp.set("goal", params.goal);
    const qs = sp.toString();
    return http.get<NutritionPlanTemplate[]>(
      `/training/templates/nutrition${qs ? `?${qs}` : ""}`
    );
  },

  updateNutritionTemplate: async (
    id: string,
    dto: UpdateNutritionTemplateDto
  ) =>
    http.patch<NutritionPlanTemplate>(
      `/training/templates/nutrition/${id}`,
      dto
    ),

  assignNutritionTemplate: async (id: string, dto: AssignPlanTemplateDto) =>
    http.post<{ assignedCount: number; memberNames: string[]; plans: any[] }>(
      `/training/templates/nutrition/${id}/assign`,
      dto
    ),

  saveNutritionPlanAsTemplate: async (
    planId: string,
    dto?: Partial<SaveExistingPlanAsTemplateDto>
  ) =>
    http.post<NutritionPlanTemplate>(
      `/training/nutrition-plans/${planId}/save-as-template`,
      dto || {}
    ),

  getTraineeOverview: async (
    memberId: string
  ): Promise<TraineeTrainingOverview> =>
    http.get<TraineeTrainingOverview>(`/training/members/${memberId}/overview`),

  getCoachDashboardSummary: async (): Promise<CoachDashboardSummary> =>
    http.get<CoachDashboardSummary>("/training/coach/dashboard-summary"),
};
