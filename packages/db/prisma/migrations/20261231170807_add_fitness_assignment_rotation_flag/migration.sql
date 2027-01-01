-- AlterTable
ALTER TABLE "FitnessProfileAssignment" ADD COLUMN     "countsForRotation" BOOLEAN NOT NULL DEFAULT false;

-- Backfill existing automatic rotation assignments
UPDATE "FitnessProfileAssignment" SET "countsForRotation" = true WHERE "source" = 'ROTATION';
