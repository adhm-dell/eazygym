-- AlterTable
ALTER TABLE "Gym" ADD COLUMN     "ownerPhone" TEXT,
ADD COLUMN     "saasPlanId" TEXT,
ADD COLUMN     "subscriptionExpiresAt" TIMESTAMP(3),
ADD COLUMN     "subscriptionNotes" TEXT,
ADD COLUMN     "subscriptionStartedAt" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "SaasPlan" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "tagline" TEXT,
    "description" TEXT,
    "price" DECIMAL(12,2) NOT NULL,
    "durationDays" INTEGER NOT NULL DEFAULT 30,
    "maxMembers" INTEGER,
    "maxStaff" INTEGER,
    "features" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "isPopular" BOOLEAN NOT NULL DEFAULT false,
    "allowSelfSignup" BOOLEAN NOT NULL DEFAULT true,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SaasPlan_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PlatformLead" (
    "id" TEXT NOT NULL,
    "gymName" TEXT NOT NULL,
    "contactName" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "email" TEXT,
    "city" TEXT,
    "membersEstimate" TEXT,
    "saasPlanId" TEXT,
    "notes" TEXT,
    "status" TEXT NOT NULL DEFAULT 'NEW',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PlatformLead_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PlatformConfig" (
    "id" TEXT NOT NULL DEFAULT 'default',
    "brandName" TEXT NOT NULL DEFAULT 'EazyGym',
    "supportPhone" TEXT NOT NULL DEFAULT '+20 100 000 0000',
    "supportWhatsapp" TEXT NOT NULL DEFAULT '201000000000',
    "supportEmail" TEXT NOT NULL DEFAULT 'sales@eazygym.app',
    "heroTitle" TEXT NOT NULL DEFAULT 'أقوى نظام متكامل لإدارة الجيمات والمدربين بالذكاء الاصطناعي',
    "heroSubtitle" TEXT NOT NULL DEFAULT 'منظومة سحابية شاملة للاستقبال والباركود، روتيشن الكباتن، العمولات، الدفع الأونلاين عبر Kashier، وبوابة المتدربين والخطط الذكية بالـ AI.',
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PlatformConfig_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "SaasPlan_slug_key" ON "SaasPlan"("slug");

-- CreateIndex
CREATE INDEX "PlatformLead_status_createdAt_idx" ON "PlatformLead"("status", "createdAt");

-- AddForeignKey
ALTER TABLE "Gym" ADD CONSTRAINT "Gym_saasPlanId_fkey" FOREIGN KEY ("saasPlanId") REFERENCES "SaasPlan"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PlatformLead" ADD CONSTRAINT "PlatformLead_saasPlanId_fkey" FOREIGN KEY ("saasPlanId") REFERENCES "SaasPlan"("id") ON DELETE SET NULL ON UPDATE CASCADE;
