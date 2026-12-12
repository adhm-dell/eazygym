import type { TrainingGoal, FitnessLevel, NasmPhase } from "@gym/contracts";

export interface PhaseVolumeRule {
  repsMin: number;
  repsMax: number;
  setsMin: number;
  setsMax: number;
  restSecondsMin: number;
  restSecondsMax: number;
  tempo: string;
  weeklySetsMax: number;
  rirTarget: string;
  sessionExercisesMax: number;
  sessionSetsMax: number;
  label: string;
}

export const NASM_PHASE_RULES: Record<NasmPhase, PhaseVolumeRule> = {
  STABILIZATION: {
    label: "Stabilization Endurance (الثبات والتحمل)",
    repsMin: 12,
    repsMax: 20,
    setsMin: 1,
    setsMax: 3,
    restSecondsMin: 30,
    restSecondsMax: 90,
    tempo: "4/2/1",
    weeklySetsMax: 12,
    rirTarget: "3-4 RIR",
    sessionExercisesMax: 8,
    sessionSetsMax: 22,
  },
  STRENGTH_ENDURANCE: {
    label: "Strength Endurance (التحمل العضلي)",
    repsMin: 8,
    repsMax: 12,
    setsMin: 2,
    setsMax: 4,
    restSecondsMin: 45,
    restSecondsMax: 90,
    tempo: "2/0/2",
    weeklySetsMax: 15,
    rirTarget: "2-3 RIR",
    sessionExercisesMax: 8,
    sessionSetsMax: 26,
  },
  HYPERTROPHY: {
    label: "Muscular Development / Hypertrophy (التضخيم العضلي)",
    repsMin: 6,
    repsMax: 12,
    setsMin: 3,
    setsMax: 4,
    restSecondsMin: 90,
    restSecondsMax: 180,
    tempo: "2/0/2",
    weeklySetsMax: 20,
    rirTarget: "1-2 RIR",
    sessionExercisesMax: 8,
    sessionSetsMax: 24,
  },
  MAX_STRENGTH: {
    label: "Maximal Strength (القوة القصوى)",
    repsMin: 1,
    repsMax: 5,
    setsMin: 4,
    setsMax: 6,
    restSecondsMin: 180,
    restSecondsMax: 300,
    tempo: "X/0/X",
    weeklySetsMax: 15,
    rirTarget: "1-2 RIR",
    sessionExercisesMax: 6,
    sessionSetsMax: 22,
  },
  POWER: {
    label: "Power (القوة الانفجارية)",
    repsMin: 1,
    repsMax: 5,
    setsMin: 3,
    setsMax: 5,
    restSecondsMin: 120,
    restSecondsMax: 240,
    tempo: "X/0/X",
    weeklySetsMax: 12,
    rirTarget: "2-3 RIR",
    sessionExercisesMax: 6,
    sessionSetsMax: 22,
  },
  LOW_VOLUME_HIGH_INTENSITY: {
    label: "Low Volume / High Intensity (حجم منخفض وشدة عالية)",
    repsMin: 5,
    repsMax: 10,
    setsMin: 1,
    setsMax: 2,
    restSecondsMin: 120,
    restSecondsMax: 300,
    tempo: "2/0/2",
    weeklySetsMax: 10,
    rirTarget: "0-1 RIR (2 Warm-ups + 1-2 Working Sets to Failure)",
    sessionExercisesMax: 8,
    sessionSetsMax: 15,
  },
};

export const GOAL_OVERLOAD_PROFILE: Record<
  TrainingGoal,
  { maxWeightIncrease: number; minRIR: number; deloadTrigger: number }
> = {
  CUT: {
    maxWeightIncrease: 0.02,
    minRIR: 1,
    deloadTrigger: 2,
  },
  BULK: {
    maxWeightIncrease: 0.05,
    minRIR: 0,
    deloadTrigger: 3,
  },
  MAINTENANCE: {
    maxWeightIncrease: 0.02,
    minRIR: 2,
    deloadTrigger: 2,
  },
  STRENGTH: {
    maxWeightIncrease: 0.07,
    minRIR: 0,
    deloadTrigger: 2,
  },
  BODY_RECOMP: {
    maxWeightIncrease: 0.03,
    minRIR: 1,
    deloadTrigger: 2,
  },
};

export function resolveNasmPhase(goal: TrainingGoal, level: FitnessLevel): NasmPhase {
  const map: Record<TrainingGoal, Record<FitnessLevel, NasmPhase>> = {
    CUT: {
      BEGINNER: "STABILIZATION",
      INTERMEDIATE: "STRENGTH_ENDURANCE",
      ADVANCED: "HYPERTROPHY",
    },
    BULK: {
      BEGINNER: "STRENGTH_ENDURANCE",
      INTERMEDIATE: "HYPERTROPHY",
      ADVANCED: "HYPERTROPHY",
    },
    MAINTENANCE: {
      BEGINNER: "STABILIZATION",
      INTERMEDIATE: "STRENGTH_ENDURANCE",
      ADVANCED: "STRENGTH_ENDURANCE",
    },
    STRENGTH: {
      BEGINNER: "STRENGTH_ENDURANCE",
      INTERMEDIATE: "MAX_STRENGTH",
      ADVANCED: "POWER",
    },
    BODY_RECOMP: {
      BEGINNER: "STABILIZATION",
      INTERMEDIATE: "HYPERTROPHY",
      ADVANCED: "HYPERTROPHY",
    },
  };
  return map[goal]?.[level] ?? "HYPERTROPHY";
}

export function roundWeightToGymIncrement(weight: number): number {
  let increment = 0.5;
  if (weight >= 20) increment = 2.5;
  else if (weight >= 5) increment = 1;
  return parseFloat((Math.round(weight / increment) * increment).toFixed(2));
}

export function computeEpley1RM(weight: number, reps: number): number {
  if (reps <= 1) return Number(weight.toFixed(1));
  return Number((weight * (1 + reps / 30)).toFixed(1));
}
