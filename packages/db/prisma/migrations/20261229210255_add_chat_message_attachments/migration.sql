-- AlterTable
ALTER TABLE "ChatMessage" ADD COLUMN     "attachmentType" TEXT,
ADD COLUMN     "attachmentUrl" TEXT,
ALTER COLUMN "body" SET DEFAULT '';
