-- AlterTable
ALTER TABLE "Gym" ADD COLUMN     "aiPlanDailyLimit" INTEGER NOT NULL DEFAULT 4;

-- CreateTable
CREATE TABLE "MemberAiUsageLog" (
    "id" TEXT NOT NULL,
    "gymId" TEXT NOT NULL,
    "memberId" TEXT NOT NULL,
    "action" TEXT NOT NULL DEFAULT 'GENERATE_PLAN',
    "mode" TEXT NOT NULL DEFAULT 'BOTH',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MemberAiUsageLog_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "MemberAiUsageLog_gymId_memberId_createdAt_idx" ON "MemberAiUsageLog"("gymId", "memberId", "createdAt");

-- AddForeignKey
ALTER TABLE "MemberAiUsageLog" ADD CONSTRAINT "MemberAiUsageLog_gymId_fkey" FOREIGN KEY ("gymId") REFERENCES "Gym"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MemberAiUsageLog" ADD CONSTRAINT "MemberAiUsageLog_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "Member"("id") ON DELETE CASCADE ON UPDATE CASCADE;
