-- CreateEnum
CREATE TYPE "TrainingGoal" AS ENUM ('CUT', 'BULK', 'MAINTENANCE', 'STRENGTH', 'BODY_RECOMP');

-- CreateEnum
CREATE TYPE "FitnessLevel" AS ENUM ('BEGINNER', 'INTERMEDIATE', 'ADVANCED');

-- CreateEnum
CREATE TYPE "NasmPhase" AS ENUM ('STABILIZATION', 'STRENGTH_ENDURANCE', 'HYPERTROPHY', 'MAX_STRENGTH', 'POWER', 'LOW_VOLUME_HIGH_INTENSITY');

-- CreateTable
CREATE TABLE "WorkoutPlan" (
    "id" TEXT NOT NULL,
    "gymId" TEXT NOT NULL,
    "coachId" TEXT NOT NULL,
    "memberId" TEXT,
    "name" TEXT NOT NULL,
    "goal" "TrainingGoal" NOT NULL DEFAULT 'BULK',
    "weeks" INTEGER NOT NULL DEFAULT 4,
    "splitName" TEXT,
    "phase" "NasmPhase",
    "fitnessLevel" "FitnessLevel",
    "workoutPlace" TEXT DEFAULT 'gym',
    "notes" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WorkoutPlan_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WorkoutDay" (
    "id" TEXT NOT NULL,
    "planId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "dayIndex" INTEGER NOT NULL,
    "targetMuscles" TEXT[] DEFAULT ARRAY[]::TEXT[],

    CONSTRAINT "WorkoutDay_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WorkoutDayExercise" (
    "id" TEXT NOT NULL,
    "workoutDayId" TEXT NOT NULL,
    "orderIndex" INTEGER NOT NULL,
    "exerciseName" TEXT NOT NULL,
    "exerciseNameAr" TEXT,
    "targetMuscle" TEXT,
    "secondaryMuscles" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "equipment" TEXT,
    "sets" INTEGER NOT NULL DEFAULT 3,
    "repsMin" INTEGER NOT NULL DEFAULT 8,
    "repsMax" INTEGER NOT NULL DEFAULT 12,
    "restSeconds" INTEGER NOT NULL DEFAULT 90,
    "tempo" TEXT,
    "rirTarget" TEXT,
    "instructions" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "alternatives" JSONB,
    "notes" TEXT,

    CONSTRAINT "WorkoutDayExercise_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "NutritionPlan" (
    "id" TEXT NOT NULL,
    "gymId" TEXT NOT NULL,
    "coachId" TEXT NOT NULL,
    "memberId" TEXT,
    "name" TEXT NOT NULL,
    "goal" "TrainingGoal" NOT NULL DEFAULT 'MAINTENANCE',
    "weeks" INTEGER NOT NULL DEFAULT 4,
    "dietType" TEXT DEFAULT 'balanced',
    "dailyCalories" INTEGER NOT NULL DEFAULT 2000,
    "dailyProtein" INTEGER NOT NULL DEFAULT 150,
    "dailyCarbs" INTEGER NOT NULL DEFAULT 200,
    "dailyFat" INTEGER NOT NULL DEFAULT 65,
    "notes" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "NutritionPlan_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "NutritionDay" (
    "id" TEXT NOT NULL,
    "planId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "dayIndex" INTEGER NOT NULL,
    "dayType" TEXT NOT NULL DEFAULT 'moderate',

    CONSTRAINT "NutritionDay_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "NutritionMeal" (
    "id" TEXT NOT NULL,
    "nutritionDayId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "orderIndex" INTEGER NOT NULL,
    "time" TEXT,

    CONSTRAINT "NutritionMeal_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "NutritionDayFood" (
    "id" TEXT NOT NULL,
    "mealId" TEXT NOT NULL,
    "orderIndex" INTEGER NOT NULL,
    "foodName" TEXT NOT NULL,
    "foodNameAr" TEXT,
    "quantity" DOUBLE PRECISION NOT NULL DEFAULT 100,
    "unit" TEXT NOT NULL DEFAULT 'g',
    "calories" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "protein" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "carbs" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "fat" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "alternatives" JSONB,
    "notes" TEXT,

    CONSTRAINT "NutritionDayFood_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WorkoutLogSession" (
    "id" TEXT NOT NULL,
    "gymId" TEXT NOT NULL,
    "memberId" TEXT NOT NULL,
    "workoutDayId" TEXT,
    "dayName" TEXT NOT NULL,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finishedAt" TIMESTAMP(3),
    "totalDuration" INTEGER,
    "totalVolume" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WorkoutLogSession_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WorkoutLogExercise" (
    "id" TEXT NOT NULL,
    "sessionId" TEXT NOT NULL,
    "workoutDayExerciseId" TEXT,
    "exerciseName" TEXT NOT NULL,
    "orderIndex" INTEGER NOT NULL,
    "notes" TEXT,

    CONSTRAINT "WorkoutLogExercise_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WorkoutLogSet" (
    "id" TEXT NOT NULL,
    "workoutLogExerciseId" TEXT NOT NULL,
    "setNumber" INTEGER NOT NULL,
    "reps" INTEGER NOT NULL,
    "weight" DOUBLE PRECISION NOT NULL,
    "rir" DOUBLE PRECISION,
    "restAfter" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WorkoutLogSet_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BodyWeightLog" (
    "id" TEXT NOT NULL,
    "gymId" TEXT NOT NULL,
    "memberId" TEXT NOT NULL,
    "weight" DOUBLE PRECISION NOT NULL,
    "smm" DOUBLE PRECISION,
    "pbf" DOUBLE PRECISION,
    "notes" TEXT,
    "loggedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BodyWeightLog_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AiCoachingSession" (
    "id" TEXT NOT NULL,
    "gymId" TEXT NOT NULL,
    "coachId" TEXT NOT NULL,
    "memberId" TEXT,
    "mode" TEXT NOT NULL DEFAULT 'WORKOUT',
    "title" TEXT,
    "messages" JSONB NOT NULL,
    "lastDraftPlan" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AiCoachingSession_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "WorkoutPlan_gymId_memberId_isActive_idx" ON "WorkoutPlan"("gymId", "memberId", "isActive");

-- CreateIndex
CREATE INDEX "WorkoutPlan_gymId_coachId_idx" ON "WorkoutPlan"("gymId", "coachId");

-- CreateIndex
CREATE UNIQUE INDEX "WorkoutDay_planId_dayIndex_key" ON "WorkoutDay"("planId", "dayIndex");

-- CreateIndex
CREATE INDEX "WorkoutDayExercise_workoutDayId_idx" ON "WorkoutDayExercise"("workoutDayId");

-- CreateIndex
CREATE UNIQUE INDEX "WorkoutDayExercise_workoutDayId_orderIndex_key" ON "WorkoutDayExercise"("workoutDayId", "orderIndex");

-- CreateIndex
CREATE INDEX "NutritionPlan_gymId_memberId_isActive_idx" ON "NutritionPlan"("gymId", "memberId", "isActive");

-- CreateIndex
CREATE INDEX "NutritionPlan_gymId_coachId_idx" ON "NutritionPlan"("gymId", "coachId");

-- CreateIndex
CREATE UNIQUE INDEX "NutritionDay_planId_dayIndex_key" ON "NutritionDay"("planId", "dayIndex");

-- CreateIndex
CREATE INDEX "NutritionMeal_nutritionDayId_idx" ON "NutritionMeal"("nutritionDayId");

-- CreateIndex
CREATE UNIQUE INDEX "NutritionMeal_nutritionDayId_orderIndex_key" ON "NutritionMeal"("nutritionDayId", "orderIndex");

-- CreateIndex
CREATE INDEX "NutritionDayFood_mealId_idx" ON "NutritionDayFood"("mealId");

-- CreateIndex
CREATE UNIQUE INDEX "NutritionDayFood_mealId_orderIndex_key" ON "NutritionDayFood"("mealId", "orderIndex");

-- CreateIndex
CREATE INDEX "WorkoutLogSession_gymId_memberId_startedAt_idx" ON "WorkoutLogSession"("gymId", "memberId", "startedAt");

-- CreateIndex
CREATE INDEX "WorkoutLogSession_workoutDayId_idx" ON "WorkoutLogSession"("workoutDayId");

-- CreateIndex
CREATE INDEX "WorkoutLogExercise_sessionId_idx" ON "WorkoutLogExercise"("sessionId");

-- CreateIndex
CREATE INDEX "WorkoutLogExercise_workoutDayExerciseId_idx" ON "WorkoutLogExercise"("workoutDayExerciseId");

-- CreateIndex
CREATE INDEX "WorkoutLogSet_workoutLogExerciseId_idx" ON "WorkoutLogSet"("workoutLogExerciseId");

-- CreateIndex
CREATE INDEX "BodyWeightLog_gymId_memberId_loggedAt_idx" ON "BodyWeightLog"("gymId", "memberId", "loggedAt");

-- CreateIndex
CREATE INDEX "AiCoachingSession_gymId_coachId_updatedAt_idx" ON "AiCoachingSession"("gymId", "coachId", "updatedAt");

-- CreateIndex
CREATE INDEX "AiCoachingSession_gymId_memberId_idx" ON "AiCoachingSession"("gymId", "memberId");

-- AddForeignKey
ALTER TABLE "WorkoutPlan" ADD CONSTRAINT "WorkoutPlan_gymId_fkey" FOREIGN KEY ("gymId") REFERENCES "Gym"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WorkoutPlan" ADD CONSTRAINT "WorkoutPlan_coachId_fkey" FOREIGN KEY ("coachId") REFERENCES "Staff"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WorkoutPlan" ADD CONSTRAINT "WorkoutPlan_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "Member"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WorkoutDay" ADD CONSTRAINT "WorkoutDay_planId_fkey" FOREIGN KEY ("planId") REFERENCES "WorkoutPlan"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WorkoutDayExercise" ADD CONSTRAINT "WorkoutDayExercise_workoutDayId_fkey" FOREIGN KEY ("workoutDayId") REFERENCES "WorkoutDay"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "NutritionPlan" ADD CONSTRAINT "NutritionPlan_gymId_fkey" FOREIGN KEY ("gymId") REFERENCES "Gym"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "NutritionPlan" ADD CONSTRAINT "NutritionPlan_coachId_fkey" FOREIGN KEY ("coachId") REFERENCES "Staff"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "NutritionPlan" ADD CONSTRAINT "NutritionPlan_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "Member"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "NutritionDay" ADD CONSTRAINT "NutritionDay_planId_fkey" FOREIGN KEY ("planId") REFERENCES "NutritionPlan"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "NutritionMeal" ADD CONSTRAINT "NutritionMeal_nutritionDayId_fkey" FOREIGN KEY ("nutritionDayId") REFERENCES "NutritionDay"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "NutritionDayFood" ADD CONSTRAINT "NutritionDayFood_mealId_fkey" FOREIGN KEY ("mealId") REFERENCES "NutritionMeal"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WorkoutLogSession" ADD CONSTRAINT "WorkoutLogSession_gymId_fkey" FOREIGN KEY ("gymId") REFERENCES "Gym"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WorkoutLogSession" ADD CONSTRAINT "WorkoutLogSession_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "Member"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WorkoutLogSession" ADD CONSTRAINT "WorkoutLogSession_workoutDayId_fkey" FOREIGN KEY ("workoutDayId") REFERENCES "WorkoutDay"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WorkoutLogExercise" ADD CONSTRAINT "WorkoutLogExercise_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "WorkoutLogSession"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WorkoutLogExercise" ADD CONSTRAINT "WorkoutLogExercise_workoutDayExerciseId_fkey" FOREIGN KEY ("workoutDayExerciseId") REFERENCES "WorkoutDayExercise"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WorkoutLogSet" ADD CONSTRAINT "WorkoutLogSet_workoutLogExerciseId_fkey" FOREIGN KEY ("workoutLogExerciseId") REFERENCES "WorkoutLogExercise"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BodyWeightLog" ADD CONSTRAINT "BodyWeightLog_gymId_fkey" FOREIGN KEY ("gymId") REFERENCES "Gym"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BodyWeightLog" ADD CONSTRAINT "BodyWeightLog_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "Member"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AiCoachingSession" ADD CONSTRAINT "AiCoachingSession_gymId_fkey" FOREIGN KEY ("gymId") REFERENCES "Gym"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AiCoachingSession" ADD CONSTRAINT "AiCoachingSession_coachId_fkey" FOREIGN KEY ("coachId") REFERENCES "Staff"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AiCoachingSession" ADD CONSTRAINT "AiCoachingSession_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "Member"("id") ON DELETE SET NULL ON UPDATE CASCADE;

