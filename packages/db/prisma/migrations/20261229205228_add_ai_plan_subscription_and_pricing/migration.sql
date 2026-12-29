-- AlterEnum
ALTER TYPE "OnlinePaymentPurpose" ADD VALUE 'AI_PLAN';

-- AlterTable
ALTER TABLE "FitnessProfile" ADD COLUMN     "aiPreferences" JSONB;

-- AlterTable
ALTER TABLE "Gym" ADD COLUMN     "aiPlanDurationDays" INTEGER NOT NULL DEFAULT 30,
ADD COLUMN     "aiPlanPrice" DECIMAL(12,2) NOT NULL DEFAULT 300,
ADD COLUMN     "aiPlansEnabled" BOOLEAN NOT NULL DEFAULT true;

-- AlterTable
ALTER TABLE "Member" ADD COLUMN     "aiPlanExpiresAt" TIMESTAMP(3);
