import { http } from "../../lib/api";
import type {
  AiChatRequestDto,
  AiChatResponse,
  SaveWorkoutPlanDto,
  SaveNutritionPlanDto,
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

  saveNutritionPlan: async (dto: SaveNutritionPlanDto) =>
    http.post<any>("/training/nutrition-plans", dto),

  getTraineeOverview: async (memberId: string): Promise<TraineeTrainingOverview> =>
    http.get<TraineeTrainingOverview>(`/training/members/${memberId}/overview`),
};
