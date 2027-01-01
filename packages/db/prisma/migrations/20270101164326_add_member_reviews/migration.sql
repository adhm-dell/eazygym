-- CreateEnum
CREATE TYPE "ReviewTargetType" AS ENUM ('GYM', 'COACH');

-- CreateTable
CREATE TABLE "MemberReview" (
    "id" TEXT NOT NULL,
    "gymId" TEXT NOT NULL,
    "memberId" TEXT NOT NULL,
    "subscriptionId" TEXT NOT NULL,
    "targetType" "ReviewTargetType" NOT NULL,
    "coachId" TEXT,
    "overallRating" INTEGER NOT NULL,
    "subRatings" JSONB,
    "comment" TEXT,
    "isAnonymous" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MemberReview_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "MemberReview_gymId_targetType_createdAt_idx" ON "MemberReview"("gymId", "targetType", "createdAt");

-- CreateIndex
CREATE INDEX "MemberReview_gymId_coachId_createdAt_idx" ON "MemberReview"("gymId", "coachId", "createdAt");

-- CreateIndex
CREATE INDEX "MemberReview_gymId_memberId_idx" ON "MemberReview"("gymId", "memberId");

-- CreateIndex
CREATE UNIQUE INDEX "MemberReview_subscriptionId_targetType_key" ON "MemberReview"("subscriptionId", "targetType");

-- AddForeignKey
ALTER TABLE "MemberReview" ADD CONSTRAINT "MemberReview_gymId_fkey" FOREIGN KEY ("gymId") REFERENCES "Gym"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MemberReview" ADD CONSTRAINT "MemberReview_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "Member"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MemberReview" ADD CONSTRAINT "MemberReview_subscriptionId_fkey" FOREIGN KEY ("subscriptionId") REFERENCES "Subscription"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MemberReview" ADD CONSTRAINT "MemberReview_coachId_fkey" FOREIGN KEY ("coachId") REFERENCES "Staff"("id") ON DELETE SET NULL ON UPDATE CASCADE;
