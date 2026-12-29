-- AlterTable
ALTER TABLE "OnlinePaymentOrder" ADD COLUMN     "classSlotIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "coachId" TEXT;
