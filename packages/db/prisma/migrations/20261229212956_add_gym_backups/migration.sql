-- AlterTable
ALTER TABLE "Gym" ADD COLUMN     "autoBackupEnabled" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "autoBackupRetentionDays" INTEGER NOT NULL DEFAULT 14;

-- CreateTable
CREATE TABLE "GymBackup" (
    "id" TEXT NOT NULL,
    "gymId" TEXT NOT NULL,
    "fileName" TEXT NOT NULL,
    "filePath" TEXT NOT NULL,
    "sizeBytes" INTEGER NOT NULL DEFAULT 0,
    "trigger" TEXT NOT NULL DEFAULT 'MANUAL',
    "status" TEXT NOT NULL DEFAULT 'COMPLETED',
    "totalRecords" INTEGER NOT NULL DEFAULT 0,
    "tablesSummary" JSONB,
    "createdById" TEXT,
    "errorMessage" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "GymBackup_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "GymBackup_gymId_createdAt_idx" ON "GymBackup"("gymId", "createdAt");

-- AddForeignKey
ALTER TABLE "GymBackup" ADD CONSTRAINT "GymBackup_gymId_fkey" FOREIGN KEY ("gymId") REFERENCES "Gym"("id") ON DELETE CASCADE ON UPDATE CASCADE;
