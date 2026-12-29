import {
  Injectable,
  Logger,
  NotFoundException,
  BadRequestException,
} from "@nestjs/common";
import * as fs from "fs";
import * as path from "path";
import * as zlib from "zlib";
import { PrismaService } from "../../prisma/prisma.service";
import type { UpdateBackupConfigDto } from "@gym/contracts";

@Injectable()
export class BackupsService {
  private readonly logger = new Logger(BackupsService.name);

  constructor(private readonly prisma: PrismaService) {}

  private getGymBackupDir(gymId: string): string {
    const safeGymId = gymId.replace(/[^a-zA-Z0-9_-]/g, "");
    const dir = path.join(process.cwd(), "backups", safeGymId);
    fs.mkdirSync(dir, { recursive: true });
    return dir;
  }

  /**
   * Create a complete, gzip-compressed JSON backup strictly scoped to one gymId.
   */
  async createBackup(
    gymId: string,
    trigger: "AUTO" | "MANUAL" = "MANUAL",
    createdById?: string | null
  ) {
    const gym = await this.prisma.gym.findUnique({ where: { id: gymId } });
    if (!gym) {
      throw new NotFoundException("الجيم غير موجود");
    }

    const now = new Date();
    const pad = (n: number) => String(n).padStart(2, "0");
    const stamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
    const safeSlug = gym.slug.replace(/[^a-zA-Z0-9_-]/g, "") || "gym";
    const fileName = `eazygym-${safeSlug}-${stamp}.json.gz`;
    const dir = this.getGymBackupDir(gymId);
    const fullPath = path.join(dir, fileName);

    try {
      const [
        staff,
        members,
        plans,
        services,
        products,
        promotions,
        invoices,
        payments,
        paymentAllocations,
        subscriptions,
        shifts,
        expenses,
        cashVouchers,
        accessLogs,
        classSchedules,
        coachShifts,
        coachBreaks,
        coachRotationQueue,
        fitnessProfiles,
        fitnessAssessments,
        coachTrainees,
        coachSessions,
        workoutPlans,
        nutritionPlans,
        workoutLogSessions,
        bodyWeightLogs,
        chatConversations,
        onlinePaymentOrders,
        commissionTiers,
        commissionEntries,
        payrollRuns,
        visitors,
        notifications,
        memberAiUsageLogs,
      ] = await Promise.all([
        this.prisma.staff.findMany({
          where: { gymId },
          select: {
            id: true,
            name: true,
            email: true,
            role: true,
            baseSalary: true,
            isActive: true,
            lastLoginAt: true,
            createdAt: true,
          },
        }),
        this.prisma.member.findMany({
          where: { gymId },
          include: {
            wallet: { include: { transactions: true } },
          },
        }),
        this.prisma.plan.findMany({ where: { gymId } }),
        this.prisma.service.findMany({ where: { gymId } }),
        this.prisma.product.findMany({ where: { gymId } }),
        this.prisma.promotion.findMany({
          where: { gymId },
          include: { redemptions: true },
        }),
        this.prisma.invoice.findMany({
          where: { gymId },
          include: { items: true },
        }),
        this.prisma.payment.findMany({ where: { gymId } }),
        this.prisma.paymentAllocation.findMany({ where: { gymId } }),
        this.prisma.subscription.findMany({
          where: { gymId },
          include: {
            freezes: true,
            assignments: true,
            classSlots: true,
          },
        }),
        this.prisma.shift.findMany({ where: { gymId } }),
        this.prisma.expense.findMany({ where: { gymId } }),
        this.prisma.cashVoucher.findMany({ where: { gymId } }),
        this.prisma.accessLog.findMany({
          where: { gymId },
          orderBy: { scannedAt: "desc" },
          take: 10000,
        }),
        this.prisma.classSchedule.findMany({
          where: { gymId },
          include: { exceptions: true, sessions: true },
        }),
        this.prisma.coachShift.findMany({ where: { gymId } }),
        this.prisma.coachBreak.findMany({ where: { gymId } }),
        this.prisma.coachRotationQueue.findMany({ where: { gymId } }),
        this.prisma.fitnessProfile.findMany({
          where: { gymId },
          include: { assignments: true },
        }),
        this.prisma.fitnessAssessment.findMany({ where: { gymId } }),
        this.prisma.coachTrainee.findMany({ where: { gymId } }),
        this.prisma.coachSession.findMany({
          where: { gymId },
          include: { participants: true },
        }),
        this.prisma.workoutPlan.findMany({
          where: { gymId },
          include: { days: { include: { exercises: true } } },
        }),
        this.prisma.nutritionPlan.findMany({
          where: { gymId },
          include: { days: { include: { meals: { include: { foods: true } } } } },
        }),
        this.prisma.workoutLogSession.findMany({
          where: { gymId },
          include: { exercises: { include: { sets: true } } },
        }),
        this.prisma.bodyWeightLog.findMany({ where: { gymId } }),
        this.prisma.chatConversation.findMany({
          where: { gymId },
          include: { messages: true },
        }),
        this.prisma.onlinePaymentOrder.findMany({ where: { gymId } }),
        this.prisma.commissionTier.findMany({ where: { gymId } }),
        this.prisma.commissionEntry.findMany({ where: { gymId } }),
        this.prisma.payrollRun.findMany({
          where: { gymId },
          include: { lines: true },
        }),
        this.prisma.visitor.findMany({
          where: { gymId },
          include: { attendances: true },
        }),
        this.prisma.notification.findMany({
          where: { gymId },
          orderBy: { createdAt: "desc" },
          take: 2000,
        }),
        this.prisma.memberAiUsageLog.findMany({ where: { gymId } }),
      ]);

      const tables = {
        gym: {
          id: gym.id,
          name: gym.name,
          slug: gym.slug,
          timezone: gym.timezone,
          currency: gym.currency,
          defaultMinUpfrontPercent: gym.defaultMinUpfrontPercent,
          defaultDueAfterDays: gym.defaultDueAfterDays,
          classEntryMode: gym.classEntryMode,
          classCheckinEarlyMinutes: gym.classCheckinEarlyMinutes,
          classCommissionPercent: gym.classCommissionPercent,
          expiryNotifyDays: gym.expiryNotifyDays,
          maxCoachBreaksPerDay: gym.maxCoachBreaksPerDay,
          coachBreakDurationMinutes: gym.coachBreakDurationMinutes,
          freeSessionsOnFitnessProfile: gym.freeSessionsOnFitnessProfile,
          manualDiscountLimitPercent: gym.manualDiscountLimitPercent,
          aiPlansEnabled: gym.aiPlansEnabled,
          aiPlanPrice: gym.aiPlanPrice,
          aiPlanDurationDays: gym.aiPlanDurationDays,
          aiPlanDailyLimit: gym.aiPlanDailyLimit,
          autoBackupEnabled: gym.autoBackupEnabled,
          autoBackupRetentionDays: gym.autoBackupRetentionDays,
        },
        staff,
        members,
        plans,
        services,
        products,
        promotions,
        invoices,
        payments,
        paymentAllocations,
        subscriptions,
        shifts,
        expenses,
        cashVouchers,
        accessLogs,
        classSchedules,
        coachShifts,
        coachBreaks,
        coachRotationQueue,
        fitnessProfiles,
        fitnessAssessments,
        coachTrainees,
        coachSessions,
        workoutPlans,
        nutritionPlans,
        workoutLogSessions,
        bodyWeightLogs,
        chatConversations,
        onlinePaymentOrders,
        commissionTiers,
        commissionEntries,
        payrollRuns,
        visitors,
        notifications,
        memberAiUsageLogs,
      };

      const tablesSummary: Record<string, number> = {
        members: members.length,
        subscriptions: subscriptions.length,
        invoices: invoices.length,
        payments: payments.length,
        staff: staff.length,
        plans: plans.length,
        workoutPlans: workoutPlans.length,
        nutritionPlans: nutritionPlans.length,
        expenses: expenses.length,
        shifts: shifts.length,
        accessLogs: accessLogs.length,
        chatConversations: chatConversations.length,
      };

      const totalRecords = Object.values(tables).reduce(
        (acc, val) => acc + (Array.isArray(val) ? val.length : 1),
        0
      );

      const snapshot = {
        schemaVersion: "1.0",
        exportedAt: now.toISOString(),
        gymId: gym.id,
        gymSlug: gym.slug,
        gymName: gym.name,
        trigger,
        totalRecords,
        tablesSummary,
        tables,
      };

      const jsonStr = JSON.stringify(snapshot);
      const compressed = zlib.gzipSync(Buffer.from(jsonStr, "utf8"), {
        level: 6,
      });
      fs.writeFileSync(fullPath, compressed);

      const record = await this.prisma.gymBackup.create({
        data: {
          gymId,
          fileName,
          filePath: fullPath,
          sizeBytes: compressed.length,
          trigger,
          status: "COMPLETED",
          totalRecords,
          tablesSummary,
          createdById: createdById || null,
        },
      });

      // Prune expired AUTO backups beyond retention window
      if (trigger === "AUTO") {
        await this.pruneExpiredAutoBackups(gymId, gym.autoBackupRetentionDays);
      }

      return record;
    } catch (err: any) {
      const errMsg = err instanceof Error ? err.message : String(err);
      this.logger.error(`Backup failed for gym ${gymId}: ${errMsg}`);
      await this.prisma.gymBackup
        .create({
          data: {
            gymId,
            fileName,
            filePath: fullPath,
            sizeBytes: 0,
            trigger,
            status: "FAILED",
            totalRecords: 0,
            createdById: createdById || null,
            errorMessage: errMsg.slice(0, 500),
          },
        })
        .catch(() => {});
      throw new BadRequestException(`تعذر إنشاء النسخة الاحتياطية: ${errMsg}`);
    }
  }

  private async pruneExpiredAutoBackups(gymId: string, retentionDays: number) {
    const cutoff = new Date(
      Date.now() - Math.max(1, retentionDays) * 24 * 60 * 60 * 1000
    );
    const oldBackups = await this.prisma.gymBackup.findMany({
      where: {
        gymId,
        trigger: "AUTO",
        createdAt: { lt: cutoff },
      },
    });
    for (const b of oldBackups) {
      try {
        if (b.filePath && fs.existsSync(b.filePath)) {
          fs.unlinkSync(b.filePath);
        }
      } catch {
        // ignore fs delete errors
      }
      await this.prisma.gymBackup
        .delete({ where: { id: b.id } })
        .catch(() => {});
    }
  }

  async listBackups(gymId: string) {
    const [gym, items] = await Promise.all([
      this.prisma.gym.findUnique({
        where: { id: gymId },
        select: {
          autoBackupEnabled: true,
          autoBackupRetentionDays: true,
        },
      }),
      this.prisma.gymBackup.findMany({
        where: { gymId },
        orderBy: { createdAt: "desc" },
        take: 60,
      }),
    ]);

    const completed = items.filter((i) => i.status === "COMPLETED");
    const totalSizeBytes = completed.reduce((s, i) => s + i.sizeBytes, 0);

    return {
      config: {
        autoBackupEnabled: gym?.autoBackupEnabled ?? true,
        autoBackupRetentionDays: gym?.autoBackupRetentionDays ?? 14,
        scheduleLabel: "تلقائياً كل يوم الساعة 3:00 فجراً",
      },
      stats: {
        totalCount: completed.length,
        totalSizeBytes,
        lastBackupAt: completed[0]?.createdAt.toISOString() || null,
      },
      items: items.map((b) => ({
        id: b.id,
        fileName: b.fileName,
        sizeBytes: b.sizeBytes,
        trigger: b.trigger,
        status: b.status,
        totalRecords: b.totalRecords,
        tablesSummary: b.tablesSummary,
        errorMessage: b.errorMessage,
        createdAt: b.createdAt.toISOString(),
        fileExists: Boolean(b.filePath && fs.existsSync(b.filePath)),
      })),
    };
  }

  async getBackupDownload(
    gymId: string,
    backupId: string,
    format: "gz" | "json" = "json"
  ): Promise<{ buffer: Buffer; fileName: string; contentType: string }> {
    const backup = await this.prisma.gymBackup.findFirst({
      where: { id: backupId, gymId },
    });
    if (!backup) {
      throw new NotFoundException("النسخة الاحتياطية غير موجودة");
    }
    if (!backup.filePath || !fs.existsSync(backup.filePath)) {
      throw new NotFoundException("ملف النسخة الاحتياطية غير موجود على الخادم");
    }

    const rawGz = fs.readFileSync(backup.filePath);
    if (format === "gz") {
      return {
        buffer: rawGz,
        fileName: backup.fileName,
        contentType: "application/gzip",
      };
    }

    const jsonBuffer = zlib.gunzipSync(rawGz);
    const jsonFileName = backup.fileName.replace(/\.gz$/i, "");
    return {
      buffer: jsonBuffer,
      fileName: jsonFileName,
      contentType: "application/json; charset=utf-8",
    };
  }

  async deleteBackup(gymId: string, backupId: string) {
    const backup = await this.prisma.gymBackup.findFirst({
      where: { id: backupId, gymId },
    });
    if (!backup) {
      throw new NotFoundException("النسخة الاحتياطية غير موجودة");
    }
    try {
      if (backup.filePath && fs.existsSync(backup.filePath)) {
        fs.unlinkSync(backup.filePath);
      }
    } catch {
      // ignore
    }
    await this.prisma.gymBackup.delete({ where: { id: backup.id } });
    return { deleted: true, id: backup.id };
  }

  async updateConfig(gymId: string, dto: UpdateBackupConfigDto) {
    const data: Record<string, unknown> = {};
    if (dto.autoBackupEnabled !== undefined) {
      data.autoBackupEnabled = Boolean(dto.autoBackupEnabled);
    }
    if (dto.autoBackupRetentionDays !== undefined) {
      data.autoBackupRetentionDays = dto.autoBackupRetentionDays;
    }

    const updated = await this.prisma.gym.update({
      where: { id: gymId },
      data,
      select: {
        autoBackupEnabled: true,
        autoBackupRetentionDays: true,
      },
    });

    return updated;
  }

  /**
   * Called by daily Cron job (03:00 AM) to auto-backup every active gym.
   */
  async runScheduledAutoBackups() {
    const gyms = await this.prisma.gym.findMany({
      where: { isActive: true, autoBackupEnabled: true },
      select: { id: true, name: true },
    });

    let succeeded = 0;
    let failed = 0;
    for (const g of gyms) {
      try {
        await this.createBackup(g.id, "AUTO", null);
        succeeded += 1;
      } catch {
        failed += 1;
      }
    }

    this.logger.log(
      `[backups.auto] Finished daily backups: ${succeeded} succeeded, ${failed} failed`
    );
    return { succeeded, failed };
  }
}
