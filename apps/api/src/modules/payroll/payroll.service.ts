import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ConflictException,
} from "@nestjs/common";
import { PrismaService } from "../../prisma/prisma.service";
import { CommissionsService } from "../commissions/commissions.service";
import {
  toMinor,
  fromMinor,
  pickTier,
  monthlyCommission,
  percentOf,
  bpsOf,
  type Tier,
} from "@gym/domain";
import {
  PayrollStatus,
  PayrollLineKind,
  CommissionEntryStatus,
  StaffRole,
  NotificationRecipientType,
} from "@gym/db";
import type { AddPayrollLineDto } from "@gym/contracts";
import { NotificationsService } from "../notifications/notifications.service";
import { RealtimeGateway } from "../realtime/realtime.gateway";

@Injectable()
export class PayrollService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly commissionsService: CommissionsService,
    private readonly notificationsService: NotificationsService,
    private readonly realtimeGateway: RealtimeGateway
  ) {}

  /**
   * List all payroll runs for a gym.
   */
  async listRuns(gymId: string) {
    return this.prisma.payrollRun.findMany({
      where: { gymId },
      include: {
        lines: true,
        _count: { select: { lines: true, entries: true } },
      },
      orderBy: [{ year: "desc" }, { month: "desc" }],
    });
  }

  /**
   * Get single payroll run with lines grouped by staff.
   */
  async getRun(gymId: string, runId: string) {
    const run = await this.prisma.payrollRun.findFirst({
      where: { id: runId, gymId },
      include: {
        lines: {
          include: {
            staff: { select: { id: true, name: true, role: true, email: true } },
          },
          orderBy: { amount: "desc" },
        },
        entries: {
          include: {
            coach: { select: { id: true, name: true } },
            subscription: {
              include: {
                member: { select: { id: true, name: true, code: true } },
                plan: { select: { id: true, name: true } },
              },
            },
            invoiceItem: {
              select: { id: true, description: true },
            },
          },
        },
      },
    });

    if (!run) {
      throw new NotFoundException({
        statusCode: 404,
        code: "RUN_NOT_FOUND",
        message: `Payroll run ${runId} not found`,
      });
    }

    // Group lines by staff
    const staffMap = new Map<string, { staff: any; lines: any[]; netTotal: number }>();

    for (const line of run.lines) {
      if (!staffMap.has(line.staffId)) {
        staffMap.set(line.staffId, {
          staff: line.staff,
          lines: [],
          netTotal: 0,
        });
      }
      const record = staffMap.get(line.staffId)!;
      record.lines.push(line);
      const val = Number(line.amount);
      if (line.kind === PayrollLineKind.DEDUCTION) {
        record.netTotal -= Math.abs(val);
      } else {
        record.netTotal += val;
      }
    }

    const staffSummary = Array.from(staffMap.values());

    return {
      id: run.id,
      gymId: run.gymId,
      year: run.year,
      month: run.month,
      status: run.status,
      closedAt: run.closedAt?.toISOString() || null,
      closedById: run.closedById,
      createdAt: run.createdAt.toISOString(),
      run,
      staff: staffSummary.map((s) => ({
        staffId: s.staff.id,
        staff: s.staff,
        lines: s.lines.map((l) => ({
          id: l.id,
          kind: l.kind,
          amount: Number(l.amount),
          description: l.description,
          collectedRevenue: l.collectedRevenue !== null ? Number(l.collectedRevenue) : null,
          tierPercent: l.tierPercent !== null ? Number(l.tierPercent) : null,
        })),
        netTotal: s.netTotal,
      })),
      staffSummary,
      totalPayout: staffSummary.reduce((sum, s) => sum + s.netTotal, 0),
    };
  }

  /**
   * Create a new payroll run (draft).
   */
  async createRun(gymId: string, actorId: string, year: number, month: number) {
    const existing = await this.prisma.payrollRun.findUnique({
      where: {
        gymId_year_month: { gymId, year, month },
      },
    });

    if (existing) {
      throw new ConflictException({
        statusCode: 409,
        code: "RUN_EXISTS",
        message: `Payroll run for ${year}/${month} already exists`,
      });
    }

    const run = await this.prisma.payrollRun.create({
      data: {
        gymId,
        year,
        month,
        status: PayrollStatus.DRAFT,
      },
    });

    await this.calculateLines(gymId, run.id);

    return this.getRun(gymId, run.id);
  }

  /**
   * Recalculate draft payroll run.
   */
  async recalculateRun(gymId: string, runId: string) {
    const run = await this.prisma.payrollRun.findFirst({
      where: { id: runId, gymId },
    });

    if (!run) {
      throw new NotFoundException({
        statusCode: 404,
        code: "RUN_NOT_FOUND",
        message: `Payroll run ${runId} not found`,
      });
    }

    if (run.status === PayrollStatus.CLOSED) {
      throw new BadRequestException({
        statusCode: 400,
        code: "RUN_CLOSED",
        message: "Closed payroll runs cannot be recalculated",
      });
    }

    await this.calculateLines(gymId, run.id);

    return this.getRun(gymId, run.id);
  }

  /**
   * Core calculation: lines for active staff.
   */
  private async calculateLines(gymId: string, runId: string) {
    const run = await this.prisma.payrollRun.findUnique({
      where: { id: runId },
    });
    if (!run) return;

    const gym = await this.prisma.gym.findUnique({
      where: { id: gymId },
      select: { classCommissionPercent: true },
    });
    const classCommissionPercent = Number((gym as any)?.classCommissionPercent ?? 50);

    const { year, month } = run;
    const monthStart = new Date(Date.UTC(year, month - 1, 1, 0, 0, 0));
    const monthEnd = new Date(Date.UTC(year, month, 0, 23, 59, 59, 999));

    // Remove old auto lines (BASE_SALARY, COMMISSION, ADJUSTMENT)
    await this.prisma.payrollLine.deleteMany({
      where: {
        payrollRunId: runId,
        kind: { in: [PayrollLineKind.BASE_SALARY, PayrollLineKind.COMMISSION, PayrollLineKind.ADJUSTMENT] },
      },
    });

    // Active staff members (excluding super admin)
    const staffList = await this.prisma.staff.findMany({
      where: {
        gymId,
        isActive: true,
        role: { not: StaffRole.SUPER_ADMIN },
      },
    });

    for (const staff of staffList) {
      // 1. BASE_SALARY
      const baseSalary = Number(staff.baseSalary || 0);
      if (baseSalary > 0) {
        await this.prisma.payrollLine.create({
          data: {
            payrollRunId: runId,
            staffId: staff.id,
            kind: PayrollLineKind.BASE_SALARY,
            amount: baseSalary,
            description: `الراتب الأساسي لشهر ${month}/${year}`,
          },
        });
      }

      // 2. If COACH: calculate PT Commission, Class Commission, and Adjustments
      if (staff.role === StaffRole.COACH) {
        // Eligible entries: dueDate within [monthStart, monthEnd], unpaid (PENDING/EARNED), not yet assigned to a payroll run
        const entries = await this.prisma.commissionEntry.findMany({
          where: {
            gymId,
            coachId: staff.id,
            status: { in: [CommissionEntryStatus.PENDING, CommissionEntryStatus.EARNED] },
            payrollRunId: null,
            dueDate: { gte: monthStart, lte: monthEnd },
          },
          include: {
            subscription: {
              select: { id: true, kind: true, memberId: true },
            },
          },
        });

        const ptEntries = entries.filter((e) => e.subscription?.kind !== "CLASS");
        const classEntries = entries.filter((e) => e.subscription?.kind === "CLASS");

        // Collected revenue in the month (excluding CLASS so PT tiers stay pure)
        const allocations = await this.prisma.paymentAllocation.findMany({
          where: {
            gymId,
            coachId: staff.id,
            createdAt: { gte: monthStart, lte: monthEnd },
          },
          include: {
            invoiceItem: {
              select: {
                subscription: {
                  select: { kind: true },
                },
              },
            },
          },
        });

        const ptCollectedMinor = allocations
          .filter((a) => a.invoiceItem?.subscription?.kind !== "CLASS")
          .reduce((sum, a) => sum + toMinor(Number(a.amount)), 0);

        const rawTiers = await this.commissionsService.getTiers(gymId, staff.id);
        const domainTiers: Tier[] = rawTiers.map((t) => ({
          minRevenue: toMinor(t.minRevenue),
          percent: t.percent,
        }));

        if (domainTiers.length === 0 && ptEntries.length > 0) {
          throw new BadRequestException({
            statusCode: 400,
            code: "NO_TIERS_CONFIGURED",
            message: `No commission tiers configured for gym or coach ${staff.name}`,
          });
        }

        if (ptEntries.length > 0) {
          const tier = pickTier(domainTiers, ptCollectedMinor);
          const ptDomainEntries = ptEntries.map((e) => ({
            allocatedBase: toMinor(Number(e.allocatedBase)),
            shareBps: e.shareBps,
          }));

          const ptResult = monthlyCommission({
            entries: ptDomainEntries,
            tier,
          });

          await this.prisma.payrollLine.create({
            data: {
              payrollRunId: runId,
              staffId: staff.id,
              kind: PayrollLineKind.COMMISSION,
              amount: fromMinor(ptResult.commission),
              collectedRevenue: fromMinor(ptCollectedMinor),
              tierPercent: tier.percent,
              description: `عمولة تدريب شخصي PT (إيراد محصل: ${fromMinor(ptCollectedMinor)} ج.م - شريحة: ${tier.percent}%)`,
            },
          });
        }

        if (classEntries.length > 0) {
          const classDomainEntries = classEntries.map((e) => ({
            allocatedBase: toMinor(Number(e.allocatedBase)),
            shareBps: e.shareBps,
          }));

          const classResult = monthlyCommission({
            entries: classDomainEntries,
            tier: { minRevenue: 0, percent: classCommissionPercent },
          });

          const classSubscribersCount = new Set(
            classEntries.map((e) => e.subscription?.memberId || e.subscriptionId || e.id)
          ).size;

          await this.prisma.payrollLine.create({
            data: {
              payrollRunId: runId,
              staffId: staff.id,
              kind: PayrollLineKind.COMMISSION,
              amount: fromMinor(classResult.commission),
              collectedRevenue: fromMinor(classResult.commissionableBase),
              tierPercent: classCommissionPercent,
              description: `عمولة الحصص الجماعية Classes (${classSubscribersCount} مشترك · نسبة ${classCommissionPercent}%)`,
            },
          });
        }

        // 3. Adjustments for past PAID entries where allocatedBase changed (late payment or refund)
        const pastPaidEntries = await this.prisma.commissionEntry.findMany({
          where: {
            gymId,
            coachId: staff.id,
            status: CommissionEntryStatus.PAID,
            payrollRunId: { not: null, notIn: [runId] },
          },
        });

        for (const pe of pastPaidEntries) {
          if (pe.tierPercent === null || pe.amount === null) continue;
          const currentExpectedMinor = percentOf(
            bpsOf(toMinor(Number(pe.allocatedBase)), pe.shareBps),
            Number(pe.tierPercent)
          );
          const frozenMinor = toMinor(Number(pe.amount));
          const diffMinor = currentExpectedMinor - frozenMinor;

          if (diffMinor !== 0) {
            await this.prisma.payrollLine.create({
              data: {
                payrollRunId: runId,
                staffId: staff.id,
                kind: PayrollLineKind.ADJUSTMENT,
                amount: fromMinor(diffMinor),
                description: pe.subscriptionId
                  ? `تسوية عمولة محصلة لاحقاً/مرتجع لاشتراك #${pe.subscriptionId} (محطة ${pe.milestoneIndex})`
                  : `تسوية عمولة لحصة برايفت فردية #${pe.invoiceItemId || pe.id}`,
              },
            });
          }
        }
      }
    }
  }

  /**
   * Add manual BONUS or DEDUCTION line to draft run.
   */
  async addLine(gymId: string, runId: string, dto: AddPayrollLineDto) {
    const run = await this.prisma.payrollRun.findFirst({
      where: { id: runId, gymId },
    });

    if (!run) {
      throw new NotFoundException({
        statusCode: 404,
        code: "RUN_NOT_FOUND",
        message: `Payroll run ${runId} not found`,
      });
    }

    if (run.status === PayrollStatus.CLOSED) {
      throw new BadRequestException({
        statusCode: 400,
        code: "RUN_CLOSED",
        message: "Cannot add lines to a closed payroll run",
      });
    }

    const created = await this.prisma.payrollLine.create({
      data: {
        payrollRunId: runId,
        staffId: dto.staffId,
        kind: dto.kind === "BONUS" ? PayrollLineKind.BONUS : PayrollLineKind.DEDUCTION,
        amount: dto.amount,
        description: dto.description,
      },
    });

    const isBonus = dto.kind === "BONUS";
    const amountAbs = Math.abs(Number(dto.amount));
    const title = isBonus
      ? `تمت إضافة مكافأة لك (+${amountAbs.toLocaleString()} ج.م) 🎁`
      : `تم تسجيل خصم (-${amountAbs.toLocaleString()} ج.م)`;
    const body = `${dto.description || (isBonus ? "مكافأة مضافة في مسير الرواتب" : "خصم مضاف في مسير الرواتب")} (${run.month}/${run.year}).`;

    await this.notificationsService
      .createNotification({
        gymId,
        recipientType: NotificationRecipientType.STAFF,
        recipientId: dto.staffId,
        type: isBonus ? "PAYROLL_BONUS" : "PAYROLL_DEDUCTION",
        title,
        body,
        dedupeKey: `payroll-line:${created.id}`,
      })
      .catch(() => {});

    this.realtimeGateway.emitCoachUpdate(gymId, dto.staffId, {
      reason: isBonus ? "PAYROLL_BONUS_ADDED" : "PAYROLL_DEDUCTION_ADDED",
      scopes: ["dashboard", "commission", "notifications"],
      title,
      body,
    });

    return created;
  }

  /**
   * Delete manual line from draft run.
   */
  async deleteLine(gymId: string, runId: string, lineId: string) {
    const run = await this.prisma.payrollRun.findFirst({
      where: { id: runId, gymId },
    });

    if (!run || run.status === PayrollStatus.CLOSED) {
      throw new BadRequestException({
        statusCode: 400,
        code: "RUN_CLOSED",
        message: "Cannot delete lines from a closed payroll run",
      });
    }

    const deleted = await this.prisma.payrollLine.delete({
      where: { id: lineId },
    });

    this.realtimeGateway.emitCoachUpdate(gymId, deleted.staffId, {
      reason: "PAYROLL_LINE_REMOVED",
      scopes: ["dashboard", "commission"],
    });

    return deleted;
  }

  /**
   * Close and lock payroll run. Freezes entries.
   */
  async closeRun(gymId: string, actorId: string, runId: string) {
    const run = await this.prisma.payrollRun.findFirst({
      where: { id: runId, gymId },
    });

    if (!run) {
      throw new NotFoundException({
        statusCode: 404,
        code: "RUN_NOT_FOUND",
        message: `Payroll run ${runId} not found`,
      });
    }

    if (run.status === PayrollStatus.CLOSED) {
      throw new BadRequestException({
        statusCode: 400,
        code: "RUN_ALREADY_CLOSED",
        message: "Payroll run is already closed",
      });
    }

    // Check if an earlier month is still DRAFT
    const openEarlier = await this.prisma.payrollRun.findFirst({
      where: {
        gymId,
        status: PayrollStatus.DRAFT,
        OR: [
          { year: { lt: run.year } },
          { year: run.year, month: { lt: run.month } },
        ],
      },
    });

    if (openEarlier) {
      throw new BadRequestException({
        statusCode: 400,
        code: "PREVIOUS_RUN_OPEN",
        message: `Cannot close ${run.year}/${run.month} while earlier month ${openEarlier.year}/${openEarlier.month} is still open`,
      });
    }

    // Recalculate once more to guarantee exact numbers
    await this.calculateLines(gymId, run.id);

    const { year, month } = run;
    const monthStart = new Date(Date.UTC(year, month - 1, 1, 0, 0, 0));
    const monthEnd = new Date(Date.UTC(year, month, 0, 23, 59, 59, 999));

    const gym = await this.prisma.gym.findUnique({
      where: { id: gymId },
      select: { classCommissionPercent: true },
    });
    const classCommissionPercent = Number((gym as any)?.classCommissionPercent ?? 50);

    return this.prisma.$transaction(async (tx) => {
      // Find all coaches with commission lines (a coach may have a PT line and/or a Classes line)
      const commissionLines = await tx.payrollLine.findMany({
        where: { payrollRunId: run.id, kind: PayrollLineKind.COMMISSION },
      });

      const coachPercents = new Map<string, { ptPercent: number; classPercent: number }>();
      for (const line of commissionLines) {
        const current = coachPercents.get(line.staffId) || {
          ptPercent: 0,
          classPercent: classCommissionPercent,
        };
        const isClassLine =
          typeof line.description === "string" &&
          (line.description.includes("الحصص الجماعية") || line.description.includes("Classes"));
        if (isClassLine) {
          current.classPercent = Number(line.tierPercent ?? classCommissionPercent);
        } else {
          current.ptPercent = Number(line.tierPercent ?? 0);
        }
        coachPercents.set(line.staffId, current);
      }

      for (const [coachId, percents] of coachPercents.entries()) {
        // Find entries included (with subscription kind to pick PT vs Class percent accurately)
        const entries = await tx.commissionEntry.findMany({
          where: {
            gymId,
            coachId,
            payrollRunId: null,
            status: { in: [CommissionEntryStatus.PENDING, CommissionEntryStatus.EARNED] },
            dueDate: { gte: monthStart, lte: monthEnd },
          },
          include: {
            subscription: {
              select: { kind: true },
            },
          },
        });

        for (const entry of entries) {
          const isClass = entry.subscription?.kind === "CLASS";
          const appliedPercent = isClass ? percents.classPercent : percents.ptPercent;
          const entryAmountMinor = percentOf(
            bpsOf(toMinor(Number(entry.allocatedBase)), entry.shareBps),
            appliedPercent
          );

          await tx.commissionEntry.update({
            where: { id: entry.id },
            data: {
              status: CommissionEntryStatus.PAID,
              tierPercent: appliedPercent,
              amount: fromMinor(entryAmountMinor),
              payrollRunId: run.id,
            },
          });
        }
      }

      // Update past paid entries that had adjustments
      const adjustmentLines = await tx.payrollLine.findMany({
        where: { payrollRunId: run.id, kind: PayrollLineKind.ADJUSTMENT },
      });

      for (const adj of adjustmentLines) {
        const pastEntries = await tx.commissionEntry.findMany({
          where: {
            gymId,
            coachId: adj.staffId,
            status: CommissionEntryStatus.PAID,
            payrollRunId: { not: null, notIn: [run.id] },
          },
        });

        for (const pe of pastEntries) {
          if (pe.tierPercent === null || pe.amount === null) continue;
          const currentExpectedMinor = percentOf(
            bpsOf(toMinor(Number(pe.allocatedBase)), pe.shareBps),
            Number(pe.tierPercent)
          );
          await tx.commissionEntry.update({
            where: { id: pe.id },
            data: { amount: fromMinor(currentExpectedMinor) },
          });
        }
      }

      // Close the run
      const closed = await tx.payrollRun.update({
        where: { id: run.id },
        data: {
          status: PayrollStatus.CLOSED,
          closedAt: new Date(),
          closedById: actorId,
        },
      });

      return closed;
    });
  }
}
