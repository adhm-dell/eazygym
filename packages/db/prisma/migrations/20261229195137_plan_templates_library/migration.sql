-- AlterTable
ALTER TABLE "NutritionPlan" ADD COLUMN     "isTemplate" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "sourceTemplateId" TEXT,
ADD COLUMN     "tags" TEXT[] DEFAULT ARRAY[]::TEXT[];

-- AlterTable
ALTER TABLE "WorkoutPlan" ADD COLUMN     "isTemplate" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "sourceTemplateId" TEXT,
ADD COLUMN     "tags" TEXT[] DEFAULT ARRAY[]::TEXT[];

-- CreateIndex
CREATE INDEX "NutritionPlan_gymId_coachId_isTemplate_idx" ON "NutritionPlan"("gymId", "coachId", "isTemplate");

-- CreateIndex
CREATE INDEX "NutritionPlan_sourceTemplateId_idx" ON "NutritionPlan"("sourceTemplateId");

-- CreateIndex
CREATE INDEX "WorkoutPlan_gymId_coachId_isTemplate_idx" ON "WorkoutPlan"("gymId", "coachId", "isTemplate");

-- CreateIndex
CREATE INDEX "WorkoutPlan_sourceTemplateId_idx" ON "WorkoutPlan"("sourceTemplateId");
