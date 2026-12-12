-- CreateEnum
CREATE TYPE "RotationQueueKind" AS ENUM ('FITNESS_PROFILE', 'PT');

-- DropForeignKey
ALTER TABLE "CommissionEntry" DROP CONSTRAINT "CommissionEntry_subscriptionId_fkey";

-- DropForeignKey
ALTER TABLE "VisitorAttendance" DROP CONSTRAINT "VisitorAttendance_invitedByMemberId_fkey";

-- DropIndex
DROP INDEX "CoachRotationQueue_gymId_position_idx";

-- DropIndex
DROP INDEX "CoachRotationQueue_gymId_coachId_key";

-- AlterTable
ALTER TABLE "Gym" ADD COLUMN     "classCommissionPercent" DECIMAL(5,2) NOT NULL DEFAULT 50;

-- AlterTable
ALTER TABLE "Plan" ADD COLUMN     "commissionBasePrice" DECIMAL(12,2);

-- AlterTable
ALTER TABLE "Invoice" ADD COLUMN     "visitorId" TEXT;

-- AlterTable
ALTER TABLE "InvoiceItem" ADD COLUMN     "coachId" TEXT;

-- AlterTable
ALTER TABLE "Subscription" ADD COLUMN     "commissionBasePrice" DECIMAL(12,2);

-- AlterTable
ALTER TABLE "AccessLog" ADD COLUMN     "visitorId" TEXT;

-- AlterTable
ALTER TABLE "CommissionEntry" ADD COLUMN     "invoiceItemId" TEXT,
ALTER COLUMN "subscriptionId" DROP NOT NULL;

-- AlterTable
ALTER TABLE "CoachRotationQueue" ADD COLUMN     "queueKind" "RotationQueueKind" NOT NULL DEFAULT 'FITNESS_PROFILE';

-- AlterTable
ALTER TABLE "Visitor" ADD COLUMN     "nationalId" TEXT;

-- AlterTable
ALTER TABLE "VisitorAttendance" ADD COLUMN     "invoiceId" TEXT,
ALTER COLUMN "invitedByMemberId" DROP NOT NULL;

-- CreateIndex
CREATE INDEX "Invoice_gymId_visitorId_idx" ON "Invoice"("gymId", "visitorId");

-- CreateIndex
CREATE INDEX "InvoiceItem_coachId_idx" ON "InvoiceItem"("coachId");

-- CreateIndex
CREATE INDEX "AccessLog_visitorId_scannedAt_idx" ON "AccessLog"("visitorId", "scannedAt");

-- CreateIndex
CREATE INDEX "CommissionEntry_invoiceItemId_idx" ON "CommissionEntry"("invoiceItemId");

-- CreateIndex
CREATE INDEX "CoachRotationQueue_gymId_queueKind_position_idx" ON "CoachRotationQueue"("gymId", "queueKind", "position");

-- CreateIndex
CREATE UNIQUE INDEX "CoachRotationQueue_gymId_coachId_queueKind_key" ON "CoachRotationQueue"("gymId", "coachId", "queueKind");

-- CreateIndex
CREATE INDEX "Visitor_gymId_nationalId_idx" ON "Visitor"("gymId", "nationalId");

-- CreateIndex
CREATE INDEX "VisitorAttendance_invoiceId_idx" ON "VisitorAttendance"("invoiceId");

-- AddForeignKey
ALTER TABLE "Invoice" ADD CONSTRAINT "Invoice_visitorId_fkey" FOREIGN KEY ("visitorId") REFERENCES "Visitor"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AccessLog" ADD CONSTRAINT "AccessLog_visitorId_fkey" FOREIGN KEY ("visitorId") REFERENCES "Visitor"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CommissionEntry" ADD CONSTRAINT "CommissionEntry_subscriptionId_fkey" FOREIGN KEY ("subscriptionId") REFERENCES "Subscription"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CommissionEntry" ADD CONSTRAINT "CommissionEntry_invoiceItemId_fkey" FOREIGN KEY ("invoiceItemId") REFERENCES "InvoiceItem"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VisitorAttendance" ADD CONSTRAINT "VisitorAttendance_invitedByMemberId_fkey" FOREIGN KEY ("invitedByMemberId") REFERENCES "Member"("id") ON DELETE SET NULL ON UPDATE CASCADE;

