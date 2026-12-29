-- CreateEnum
CREATE TYPE "OnlinePaymentStatus" AS ENUM ('PENDING', 'PAID', 'FAILED', 'CANCELLED', 'EXPIRED');

-- CreateEnum
CREATE TYPE "OnlinePaymentPurpose" AS ENUM ('RENEWAL', 'NEW_SUBSCRIPTION', 'INSTALLMENT');

-- AlterTable
ALTER TABLE "Gym" ADD COLUMN     "kashierApiKey" TEXT,
ADD COLUMN     "kashierMerchantId" TEXT,
ADD COLUMN     "kashierMode" TEXT NOT NULL DEFAULT 'test';

-- AlterTable
ALTER TABLE "Subscription" ADD COLUMN     "autoRenewEnabled" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "autoRenewPlanId" TEXT,
ADD COLUMN     "autoRenewUpdatedAt" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "OnlinePaymentOrder" (
    "id" TEXT NOT NULL,
    "gymId" TEXT NOT NULL,
    "memberId" TEXT NOT NULL,
    "planId" TEXT,
    "subscriptionId" TEXT,
    "purpose" "OnlinePaymentPurpose" NOT NULL DEFAULT 'RENEWAL',
    "provider" TEXT NOT NULL DEFAULT 'KASHIER',
    "merchantOrderId" TEXT NOT NULL,
    "providerTransactionId" TEXT,
    "amount" DECIMAL(12,2) NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'EGP',
    "status" "OnlinePaymentStatus" NOT NULL DEFAULT 'PENDING',
    "enableAutoRenew" BOOLEAN NOT NULL DEFAULT false,
    "checkoutUrl" TEXT,
    "rawCallback" JSONB,
    "invoiceId" TEXT,
    "createdSubscriptionId" TEXT,
    "paidAt" TIMESTAMP(3),
    "failedReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "OnlinePaymentOrder_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "OnlinePaymentOrder_merchantOrderId_key" ON "OnlinePaymentOrder"("merchantOrderId");

-- CreateIndex
CREATE INDEX "OnlinePaymentOrder_gymId_memberId_createdAt_idx" ON "OnlinePaymentOrder"("gymId", "memberId", "createdAt");

-- CreateIndex
CREATE INDEX "OnlinePaymentOrder_gymId_status_idx" ON "OnlinePaymentOrder"("gymId", "status");

-- AddForeignKey
ALTER TABLE "OnlinePaymentOrder" ADD CONSTRAINT "OnlinePaymentOrder_gymId_fkey" FOREIGN KEY ("gymId") REFERENCES "Gym"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OnlinePaymentOrder" ADD CONSTRAINT "OnlinePaymentOrder_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "Member"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OnlinePaymentOrder" ADD CONSTRAINT "OnlinePaymentOrder_planId_fkey" FOREIGN KEY ("planId") REFERENCES "Plan"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OnlinePaymentOrder" ADD CONSTRAINT "OnlinePaymentOrder_subscriptionId_fkey" FOREIGN KEY ("subscriptionId") REFERENCES "Subscription"("id") ON DELETE SET NULL ON UPDATE CASCADE;
