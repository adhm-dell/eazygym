-- AlterTable
ALTER TABLE "Plan" ADD COLUMN     "category" TEXT;

-- CreateIndex
CREATE INDEX "Plan_gymId_kind_category_idx" ON "Plan"("gymId", "kind", "category");
