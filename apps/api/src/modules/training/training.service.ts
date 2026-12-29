import {
  Injectable,
  Logger,
  NotFoundException,
  ForbiddenException,
  BadRequestException,
  UnprocessableEntityException,
} from "@nestjs/common";
import { PrismaService } from "../../prisma/prisma.service";
import { NotificationsService } from "../notifications/notifications.service";
import { AiCoachingService } from "./ai-coaching.service";
import { RealtimeGateway } from "../realtime/realtime.gateway";
import {
  NotificationRecipientType,
  RotationQueueKind,
  TrainingGoal as PrismaTrainingGoal,
  NasmPhase as PrismaNasmPhase,
  FitnessLevel as PrismaFitnessLevel,
  decimalToPiasters,
  type MuscleGroup,
  type Prisma,
} from "@gym/db";
import type {
  SaveWorkoutPlanDto,
  SaveNutritionPlanDto,
  UpdateWorkoutTemplateDto,
  UpdateNutritionTemplateDto,
  AssignPlanTemplateDto,
  SaveExistingPlanAsTemplateDto,
  LogWorkoutSessionDto,
  LogBodyWeightDto,
  MemberAiGeneratePlanDto,
  MemberAiChatDto,
  TrainingGoal,
  CoachDashboardSummary,
  MuscleWeeklyVolumeItem,
  GeneratedWorkoutPlanJson,
  GeneratedNutritionPlanJson,
} from "@gym/contracts";
import {
  GOAL_OVERLOAD_PROFILE,
  NASM_PHASE_RULES,
  roundWeightToGymIncrement,
  computeEpley1RM,
} from "./training-rules.constants";

interface ExerciseProgressSummary {
  exerciseName: string;
  sessionsCount: number;
  lastLoggedAt: string;
  latestVolume: number;
  latestMaxWeight: number;
  latestBestReps: number;
  oneRepMax: number;
  volumeDiff: number | null;
  weightDiff: number | null;
  oneRepMaxDiff: number | null;
  lastSets: Array<{ weight: number; reps: number; rir: number | null }>;
  recommendation: {
    action: "INCREASE_WEIGHT" | "INCREASE_REPS" | "HOLD" | "DELOAD";
    suggestedWeight: number;
    suggestedReps: number;
    reasonAr: string;
  };
}

@Injectable()
export class TrainingService {
  private readonly logger = new Logger(TrainingService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly notificationsService: NotificationsService,
    private readonly aiCoachingService: AiCoachingService,
    private readonly realtimeGateway: RealtimeGateway
  ) {}

  private async ensureCoachCanAccessMember(
    gymId: string,
    actorId: string,
    actorRole: string,
    memberId: string
  ) {
    const member = await this.prisma.member.findFirst({
      where: { id: memberId, gymId },
      select: { id: true, name: true, code: true },
    });
    if (!member) {
      throw new NotFoundException({
        statusCode: 404,
        code: "MEMBER_NOT_FOUND",
        message: "العضو غير موجود في هذا الجيم",
      });
    }

    if (actorRole === "GYM_ADMIN" || actorRole === "SUPER_ADMIN") {
      return member;
    }

    const [traineeLink, activeSubAssign] = await Promise.all([
      this.prisma.coachTrainee.findFirst({
        where: { gymId, coachId: actorId, memberId, isActive: true },
      }),
      this.prisma.coachAssignment.findFirst({
        where: {
          coachId: actorId,
          toDate: null,
          subscription: { gymId, memberId },
        },
      }),
    ]);

    if (!traineeLink && !activeSubAssign) {
      throw new ForbiddenException({
        statusCode: 403,
        code: "NOT_ASSIGNED_TRAINEE",
        message: "يمكنك إدارة ومتابعة المتدربين المسندين لك فقط",
      });
    }

    return member;
  }

  private async findPrimaryCoachForMember(
    gymId: string,
    memberId: string
  ): Promise<string | null> {
    const activeAssign = await this.prisma.coachAssignment.findFirst({
      where: {
        toDate: null,
        subscription: { gymId, memberId, status: "ACTIVE" },
      },
      orderBy: { fromDate: "desc" },
      select: { coachId: true },
    });
    if (activeAssign?.coachId) return activeAssign.coachId;

    const traineeLink = await this.prisma.coachTrainee.findFirst({
      where: { gymId, memberId, isActive: true },
      orderBy: { startDate: "desc" },
      select: { coachId: true },
    });
    return traineeLink?.coachId || null;
  }

  // ---------------------------------------------------------------------------
  // Canonical Muscle Groups Catalog & Weekly Volume Calculation
  // ---------------------------------------------------------------------------

  async listMuscleGroups() {
    return this.prisma.muscleGroup.findMany({
      where: { isActive: true },
      orderBy: { sortOrder: "asc" },
    });
  }

  private normalizeMuscleText(value?: string | null): string {
    if (!value) return "";
    return value
      .toLowerCase()
      .replace(/[أإآ]/g, "ا")
      .replace(/ة/g, "ه")
      .replace(/ى/g, "ي")
      .replace(/[\u064B-\u065F]/g, "")
      .replace(/[^\p{L}\p{N}\s-]/gu, " ")
      .replace(/\s+/g, " ")
      .trim();
  }

  private matchTextToMuscleGroup(
    rawText: string | null | undefined,
    muscleGroups: MuscleGroup[]
  ): MuscleGroup | null {
    const normalized = this.normalizeMuscleText(rawText);
    if (!normalized) return null;

    let bestMatch: { group: MuscleGroup; score: number } | null = null;
    for (const mg of muscleGroups) {
      const candidates = [mg.code, mg.nameEn, mg.nameAr, ...(mg.aliases || [])]
        .map((c) => this.normalizeMuscleText(c))
        .filter((c) => c.length > 0);

      for (const cand of candidates) {
        if (normalized === cand) {
          return mg;
        }
        if (normalized.includes(cand) && cand.length >= 2) {
          const score = cand.length;
          if (!bestMatch || score > bestMatch.score) {
            bestMatch = { group: mg, score };
          }
        }
      }
    }
    return bestMatch?.group ?? null;
  }

  private resolveExerciseMuscleGroup(
    ex: {
      muscleGroupId?: string | null;
      targetMuscle?: string | null;
      exerciseNameAr?: string | null;
      exerciseName?: string | null;
    },
    muscleGroups: MuscleGroup[]
  ): MuscleGroup | null {
    if (ex.muscleGroupId) {
      const exact = muscleGroups.find((m) => m.id === ex.muscleGroupId);
      if (exact) return exact;
    }
    const byTarget = this.matchTextToMuscleGroup(ex.targetMuscle, muscleGroups);
    if (byTarget) return byTarget;

    const combinedName = `${ex.exerciseNameAr || ""} ${ex.exerciseName || ""}`;
    return this.matchTextToMuscleGroup(combinedName, muscleGroups);
  }

  private computeWeeklyVolumeByMuscle(
    days: Array<{
      exercises: Array<{
        muscleGroupId?: string | null;
        targetMuscle?: string | null;
        exerciseNameAr?: string | null;
        exerciseName?: string | null;
        sets: number;
      }>;
    }>,
    phase: PrismaNasmPhase | null | undefined,
    muscleGroups: MuscleGroup[]
  ): MuscleWeeklyVolumeItem[] {
    const phaseRule = phase ? NASM_PHASE_RULES[phase] : null;
    const isHit = phase === "LOW_VOLUME_HIGH_INTENSITY";

    const buckets = new Map<
      string,
      {
        muscleGroup: MuscleGroup | null;
        weeklySets: number;
        exercisesCount: number;
        dayIndexes: Set<number>;
      }
    >();

    days.forEach((day, dayIdx) => {
      day.exercises.forEach((ex) => {
        const mg = this.resolveExerciseMuscleGroup(ex, muscleGroups);
        const key = mg ? mg.id : "__UNASSIGNED__";
        const existing = buckets.get(key) || {
          muscleGroup: mg,
          weeklySets: 0,
          exercisesCount: 0,
          dayIndexes: new Set<number>(),
        };
        existing.weeklySets += Math.max(0, Number(ex.sets) || 0);
        existing.exercisesCount += 1;
        existing.dayIndexes.add(dayIdx);
        buckets.set(key, existing);
      });
    });

    const items: MuscleWeeklyVolumeItem[] = [];
    for (const bucket of buckets.values()) {
      const mg = bucket.muscleGroup;
      const baseMin = mg ? mg.minWeeklySets : 8;
      const baseMax = mg ? mg.maxWeeklySets : 18;
      const minRec = isHit
        ? Math.max(3, Math.round(baseMin * 0.45))
        : Math.min(baseMin, phaseRule?.weeklySetsMax ?? baseMin);
      const maxRec = isHit
        ? Math.min(10, Math.max(6, Math.round(baseMax * 0.5)))
        : Math.min(baseMax, phaseRule?.weeklySetsMax ?? baseMax);

      const status: "LOW" | "OPTIMAL" | "HIGH" =
        bucket.weeklySets < minRec
          ? "LOW"
          : bucket.weeklySets > maxRec
          ? "HIGH"
          : "OPTIMAL";

      items.push({
        muscleGroupId: mg?.id ?? null,
        code: mg?.code ?? "OTHER",
        nameAr: mg?.nameAr ?? "عضلات غير مصنفة",
        nameEn: mg?.nameEn ?? "Unassigned",
        bodyRegion: mg?.bodyRegion ?? "OTHER",
        weeklySets: bucket.weeklySets,
        exercisesCount: bucket.exercisesCount,
        daysCount: bucket.dayIndexes.size,
        minRecommendedSets: minRec,
        maxRecommendedSets: maxRec,
        status,
      });
    }

    return items.sort((a, b) => {
      if (a.code === "OTHER") return 1;
      if (b.code === "OTHER") return -1;
      return b.weeklySets - a.weeklySets;
    });
  }

  // ---------------------------------------------------------------------------
  // Workout Plans & Templates
  // ---------------------------------------------------------------------------

  private buildWorkoutDaysCreateInput(
    days: SaveWorkoutPlanDto["days"],
    muscleGroups: MuscleGroup[]
  ) {
    return days.map((d, dIdx) => ({
      name: d.name,
      dayIndex: d.dayIndex ?? dIdx,
      targetMuscles: d.targetMuscles || [],
      exercises: {
        create: d.exercises.map((ex, exIdx) => {
          const resolvedMg = this.resolveExerciseMuscleGroup(ex, muscleGroups);
          return {
            orderIndex: ex.orderIndex || exIdx + 1,
            muscleGroupId: resolvedMg?.id ?? null,
            exerciseName: ex.exerciseName,
            exerciseNameAr: ex.exerciseNameAr || null,
            targetMuscle: resolvedMg
              ? `${resolvedMg.nameAr} (${resolvedMg.nameEn})`
              : ex.targetMuscle || null,
            secondaryMuscles: ex.secondaryMuscles || [],
            equipment: ex.equipment || null,
            sets: ex.sets,
            repsMin: ex.repsMin,
            repsMax: ex.repsMax,
            restSeconds: ex.restSeconds,
            tempo: ex.tempo || null,
            rirTarget: ex.rirTarget || null,
            instructions: ex.instructions || [],
            alternatives: ex.alternatives ?? undefined,
            videoUrl: ex.videoUrl?.trim() || null,
            notes: ex.notes || null,
          };
        }),
      },
    }));
  }

  private buildNutritionDaysCreateInput(days: SaveNutritionPlanDto["days"]) {
    return days.map((d, dIdx) => ({
      name: d.name,
      dayIndex: d.dayIndex ?? dIdx,
      dayType: d.dayType || "moderate",
      meals: {
        create: d.meals.map((m, mIdx) => ({
          name: m.name,
          orderIndex: m.orderIndex ?? mIdx,
          time: m.time || null,
          foods: {
            create: m.foods.map((f, fIdx) => ({
              orderIndex: f.orderIndex ?? fIdx,
              foodName: f.foodName,
              foodNameAr: f.foodNameAr || null,
              quantity: f.quantity,
              unit: f.unit || "g",
              calories: f.calories,
              protein: f.protein,
              carbs: f.carbs,
              fat: f.fat,
              alternatives: f.alternatives ?? undefined,
              notes: f.notes || null,
            })),
          },
        })),
      },
    }));
  }

  private cleanTags(tags?: string[]): string[] {
    if (!Array.isArray(tags)) return [];
    return Array.from(
      new Set(
        tags
          .map((t) => t.trim())
          .filter((t) => t.length > 0)
          .slice(0, 12)
      )
    );
  }

  async saveWorkoutPlan(
    gymId: string,
    coachId: string,
    actorRole: string,
    dto: SaveWorkoutPlanDto
  ) {
    const isTemplateOnly = Boolean(dto.isTemplate);
    const cleanedTags = this.cleanTags(dto.tags);
    const muscleGroups = await this.listMuscleGroups();

    if (isTemplateOnly) {
      return this.prisma.workoutPlan.create({
        data: {
          gymId,
          coachId,
          memberId: null,
          name: dto.templateName?.trim() || dto.name,
          goal: dto.goal as PrismaTrainingGoal,
          weeks: dto.weeks,
          splitName: dto.splitName || null,
          phase: (dto.phase as PrismaNasmPhase) || null,
          fitnessLevel: (dto.fitnessLevel as PrismaFitnessLevel) || null,
          workoutPlace: dto.workoutPlace || "gym",
          notes: dto.notes || null,
          isActive: true,
          isTemplate: true,
          tags: cleanedTags,
          days: {
            create: this.buildWorkoutDaysCreateInput(dto.days, muscleGroups),
          },
        },
        include: {
          coach: { select: { id: true, name: true } },
          days: {
            orderBy: { dayIndex: "asc" },
            include: {
              exercises: {
                orderBy: { orderIndex: "asc" },
                include: { muscleGroup: true },
              },
            },
          },
        },
      });
    }

    const targetMemberId = dto.memberId;
    if (!targetMemberId) {
      throw new BadRequestException("يجب تحديد المتدرب أو الحفظ كقالب في المكتبة");
    }

    const member = await this.ensureCoachCanAccessMember(
      gymId,
      coachId,
      actorRole,
      targetMemberId
    );

    const { created, savedTemplate } = await this.prisma.$transaction(
      async (tx) => {
        let templateRecord: { id: string; name: string } | null = null;
        if (dto.alsoSaveAsTemplate) {
          templateRecord = await tx.workoutPlan.create({
            data: {
              gymId,
              coachId,
              memberId: null,
              name: dto.templateName?.trim() || dto.name,
              goal: dto.goal as PrismaTrainingGoal,
              weeks: dto.weeks,
              splitName: dto.splitName || null,
              phase: (dto.phase as PrismaNasmPhase) || null,
              fitnessLevel: (dto.fitnessLevel as PrismaFitnessLevel) || null,
              workoutPlace: dto.workoutPlace || "gym",
              notes: dto.notes || null,
              isActive: true,
              isTemplate: true,
              tags: cleanedTags,
              days: {
                create: this.buildWorkoutDaysCreateInput(dto.days, muscleGroups),
              },
            },
            select: { id: true, name: true },
          });
        }

        // Deactivate previous active coach workout plans (preserve member's self-generated AI plan if any)
        await tx.workoutPlan.updateMany({
          where: {
            gymId,
            memberId: targetMemberId,
            isActive: true,
            isTemplate: false,
            NOT: { tags: { has: "MEMBER_SELF" } },
          },
          data: { isActive: false },
        });

        const memberPlan = await tx.workoutPlan.create({
          data: {
            gymId,
            coachId,
            memberId: targetMemberId,
            name: dto.name,
            goal: dto.goal as PrismaTrainingGoal,
            weeks: dto.weeks,
            splitName: dto.splitName || null,
            phase: (dto.phase as PrismaNasmPhase) || null,
            fitnessLevel: (dto.fitnessLevel as PrismaFitnessLevel) || null,
            workoutPlace: dto.workoutPlace || "gym",
            notes: dto.notes || null,
            isActive: true,
            isTemplate: false,
            tags: cleanedTags,
            sourceTemplateId:
              dto.sourceTemplateId || templateRecord?.id || null,
            days: {
              create: this.buildWorkoutDaysCreateInput(dto.days, muscleGroups),
            },
          },
          include: {
            coach: { select: { id: true, name: true } },
            days: {
              orderBy: { dayIndex: "asc" },
              include: {
                exercises: {
                  orderBy: { orderIndex: "asc" },
                  include: { muscleGroup: true },
                },
              },
            },
          },
        });

        return { created: memberPlan, savedTemplate: templateRecord };
      }
    );

    await this.notificationsService
      .createNotification({
        gymId,
        recipientType: NotificationRecipientType.MEMBER,
        recipientId: member.id,
        type: "NEW_WORKOUT_PLAN",
        title: "نظام تمرين جديد جاهز لك 🏋️‍♂️",
        body: `قام الكابتن ${created.coach.name} بإعداد نظام التمرين "${created.name}" (${created.days.length} أيام). افتح قسم برنامجي لبدء التمرين وتسجيل أوزانك.`,
        dedupeKey: `workout-plan:${created.id}`,
      })
      .catch((err: unknown) => {
        this.logger.warn(
          `Failed to send workout plan notification: ${err instanceof Error ? err.message : String(err)}`
        );
      });

    this.realtimeGateway.emitMemberUpdate(gymId, member.id, {
      reason: "WORKOUT_PLAN_ASSIGNED",
      scopes: ["program", "dashboard", "notifications"],
    });
    this.realtimeGateway.emitCoachUpdate(gymId, coachId, {
      reason: "WORKOUT_PLAN_SAVED",
      scopes: ["dashboard", "trainees"],
      memberId: member.id,
    });

    return { ...created, savedTemplate };
  }

  async listWorkoutTemplates(
    gymId: string,
    actorId: string,
    actorRole: string,
    filters?: { q?: string; goal?: string; scope?: string }
  ) {
    const isAdmin = actorRole === "GYM_ADMIN" || actorRole === "SUPER_ADMIN";
    const where: Prisma.WorkoutPlanWhereInput = {
      gymId,
      isTemplate: true,
    };
    if (!isAdmin || filters?.scope !== "gym") {
      where.coachId = actorId;
    }
    if (filters?.goal) {
      where.goal = filters.goal as PrismaTrainingGoal;
    }

    const templates = await this.prisma.workoutPlan.findMany({
      where,
      orderBy: { updatedAt: "desc" },
      include: {
        coach: { select: { id: true, name: true } },
        days: {
          orderBy: { dayIndex: "asc" },
          include: {
            exercises: { orderBy: { orderIndex: "asc" } },
          },
        },
      },
    });

    const templateIds = templates.map((t) => t.id);
    const usageCounts =
      templateIds.length > 0
        ? await this.prisma.workoutPlan.groupBy({
            by: ["sourceTemplateId"],
            where: {
              gymId,
              isTemplate: false,
              sourceTemplateId: { in: templateIds },
            },
            _count: { _all: true },
          })
        : [];
    const activeUsageCounts =
      templateIds.length > 0
        ? await this.prisma.workoutPlan.groupBy({
            by: ["sourceTemplateId"],
            where: {
              gymId,
              isTemplate: false,
              isActive: true,
              sourceTemplateId: { in: templateIds },
            },
            _count: { _all: true },
          })
        : [];

    const totalMap = new Map(
      usageCounts.map((u) => [u.sourceTemplateId || "", u._count._all])
    );
    const activeMap = new Map(
      activeUsageCounts.map((u) => [u.sourceTemplateId || "", u._count._all])
    );

    const q = (filters?.q || "").trim().toLowerCase();
    return templates
      .filter((t) => {
        if (!q) return true;
        return (
          t.name.toLowerCase().includes(q) ||
          (t.splitName || "").toLowerCase().includes(q) ||
          (t.notes || "").toLowerCase().includes(q) ||
          t.tags.some((tag) => tag.toLowerCase().includes(q))
        );
      })
      .map((t) => ({
        ...t,
        assignedTotalCount: totalMap.get(t.id) || 0,
        assignedActiveCount: activeMap.get(t.id) || 0,
      }));
  }

  async getWorkoutPlanById(
    gymId: string,
    actorId: string,
    actorRole: string,
    planId: string
  ) {
    const [plan, muscleGroups] = await Promise.all([
      this.prisma.workoutPlan.findFirst({
        where: { id: planId, gymId },
        include: {
          coach: { select: { id: true, name: true } },
          member: { select: { id: true, name: true, code: true, phone: true } },
          days: {
            orderBy: { dayIndex: "asc" },
            include: {
              exercises: {
                orderBy: { orderIndex: "asc" },
                include: { muscleGroup: true },
              },
            },
          },
        },
      }),
      this.listMuscleGroups(),
    ]);
    if (!plan) {
      throw new NotFoundException({
        statusCode: 404,
        code: "PLAN_NOT_FOUND",
        message: "خطة التمرين غير موجودة",
      });
    }
    if (
      actorRole !== "GYM_ADMIN" &&
      actorRole !== "SUPER_ADMIN" &&
      plan.coachId !== actorId
    ) {
      throw new ForbiddenException("غير مصرح لك بعرض هذه الخطة");
    }

    const enrichedDays = plan.days.map((d) => ({
      ...d,
      exercises: d.exercises.map((ex) => {
        const resolvedMg =
          ex.muscleGroup || this.resolveExerciseMuscleGroup(ex, muscleGroups);
        return {
          ...ex,
          muscleGroupId: ex.muscleGroupId || resolvedMg?.id || null,
          muscleGroup: resolvedMg || null,
          targetMuscle: resolvedMg
            ? `${resolvedMg.nameAr} (${resolvedMg.nameEn})`
            : ex.targetMuscle,
        };
      }),
    }));

    const weeklyVolumeByMuscle = this.computeWeeklyVolumeByMuscle(
      enrichedDays,
      plan.phase,
      muscleGroups
    );

    let assignedMembers: Array<{ id: string; name: string; code: string }> = [];
    let assignedTotalCount = 0;
    if (plan.isTemplate) {
      const [activeClones, totalClones] = await Promise.all([
        this.prisma.workoutPlan.findMany({
          where: {
            gymId,
            isTemplate: false,
            isActive: true,
            sourceTemplateId: plan.id,
          },
          select: {
            member: { select: { id: true, name: true, code: true } },
          },
        }),
        this.prisma.workoutPlan.count({
          where: { gymId, isTemplate: false, sourceTemplateId: plan.id },
        }),
      ]);
      assignedMembers = activeClones
        .map((c) => c.member)
        .filter((m): m is { id: string; name: string; code: string } =>
          Boolean(m)
        );
      assignedTotalCount = totalClones;
    }

    return {
      ...plan,
      days: enrichedDays,
      weeklyVolumeByMuscle,
      assignedMembers,
      assignedActiveCount: assignedMembers.length,
      assignedTotalCount,
    };
  }

  async updateWorkoutTemplate(
    gymId: string,
    actorId: string,
    actorRole: string,
    templateId: string,
    dto: UpdateWorkoutTemplateDto
  ) {
    return this.updateWorkoutPlan(gymId, actorId, actorRole, templateId, dto);
  }

  async updateWorkoutPlan(
    gymId: string,
    actorId: string,
    actorRole: string,
    planId: string,
    dto: UpdateWorkoutTemplateDto
  ) {
    const existing = await this.prisma.workoutPlan.findFirst({
      where: { id: planId, gymId },
    });
    if (!existing) {
      throw new NotFoundException({
        statusCode: 404,
        code: "PLAN_NOT_FOUND",
        message: "خطة التمرين غير موجودة",
      });
    }
    if (
      actorRole !== "GYM_ADMIN" &&
      actorRole !== "SUPER_ADMIN" &&
      existing.coachId !== actorId
    ) {
      throw new ForbiddenException("غير مصرح لك بتعديل هذه الخطة");
    }

    const muscleGroups =
      dto.days && dto.days.length > 0 ? await this.listMuscleGroups() : [];

    await this.prisma.$transaction(async (tx) => {
      if (dto.days && dto.days.length > 0) {
        await tx.workoutDay.deleteMany({ where: { planId } });
      }

      await tx.workoutPlan.update({
        where: { id: planId },
        data: {
          ...(dto.name !== undefined ? { name: dto.name.trim() } : {}),
          ...(dto.goal !== undefined
            ? { goal: dto.goal as PrismaTrainingGoal }
            : {}),
          ...(dto.weeks !== undefined ? { weeks: dto.weeks } : {}),
          ...(dto.splitName !== undefined ? { splitName: dto.splitName } : {}),
          ...(dto.phase !== undefined
            ? { phase: (dto.phase as PrismaNasmPhase) || null }
            : {}),
          ...(dto.fitnessLevel !== undefined
            ? { fitnessLevel: (dto.fitnessLevel as PrismaFitnessLevel) || null }
            : {}),
          ...(dto.workoutPlace !== undefined
            ? { workoutPlace: dto.workoutPlace }
            : {}),
          ...(dto.notes !== undefined ? { notes: dto.notes } : {}),
          ...(dto.tags !== undefined ? { tags: this.cleanTags(dto.tags) } : {}),
          ...(dto.days && dto.days.length > 0
            ? {
                days: {
                  create: this.buildWorkoutDaysCreateInput(
                    dto.days,
                    muscleGroups
                  ),
                },
              }
            : {}),
        },
      });
    });

    if (existing.memberId) {
      this.realtimeGateway.emitMemberUpdate(gymId, existing.memberId, {
        reason: "WORKOUT_PLAN_UPDATED",
        scopes: ["program"],
      });
    }

    return this.getWorkoutPlanById(gymId, actorId, actorRole, planId);
  }

  async assignWorkoutTemplate(
    gymId: string,
    coachId: string,
    actorRole: string,
    templateId: string,
    dto: AssignPlanTemplateDto
  ) {
    const template = await this.prisma.workoutPlan.findFirst({
      where: { id: templateId, gymId, isTemplate: true },
      include: {
        days: {
          orderBy: { dayIndex: "asc" },
          include: { exercises: { orderBy: { orderIndex: "asc" } } },
        },
      },
    });
    if (!template) {
      throw new NotFoundException({
        statusCode: 404,
        code: "TEMPLATE_NOT_FOUND",
        message: "قالب التمرين غير موجود",
      });
    }
    if (
      actorRole !== "GYM_ADMIN" &&
      actorRole !== "SUPER_ADMIN" &&
      template.coachId !== coachId
    ) {
      throw new ForbiddenException("غير مصرح لك بإسناد هذا القالب");
    }

    const uniqueMemberIds = Array.from(new Set(dto.memberIds));
    const members: Array<{ id: string; name: string; code: string }> = [];
    for (const memberId of uniqueMemberIds) {
      const m = await this.ensureCoachCanAccessMember(
        gymId,
        coachId,
        actorRole,
        memberId
      );
      members.push(m);
    }

    const coach = await this.prisma.staff.findFirst({
      where: { id: coachId },
      select: { name: true },
    });
    const planName = dto.customName?.trim() || template.name;
    const planNotes =
      dto.notes !== undefined ? dto.notes : template.notes;

    const createdPlans = await this.prisma.$transaction(async (tx) => {
      const results = [];
      for (const m of members) {
        await tx.workoutPlan.updateMany({
          where: {
            gymId,
            memberId: m.id,
            isActive: true,
            isTemplate: false,
            NOT: { tags: { has: "MEMBER_SELF" } },
          },
          data: { isActive: false },
        });
        const cloned = await tx.workoutPlan.create({
          data: {
            gymId,
            coachId,
            memberId: m.id,
            name: planName,
            goal: template.goal,
            weeks: template.weeks,
            splitName: template.splitName,
            phase: template.phase,
            fitnessLevel: template.fitnessLevel,
            workoutPlace: template.workoutPlace,
            notes: planNotes,
            isActive: true,
            isTemplate: false,
            tags: template.tags,
            sourceTemplateId: template.id,
            days: {
              create: template.days.map((d) => ({
                name: d.name,
                dayIndex: d.dayIndex,
                targetMuscles: d.targetMuscles,
                exercises: {
                  create: d.exercises.map((ex) => ({
                    orderIndex: ex.orderIndex,
                    muscleGroupId: ex.muscleGroupId,
                    exerciseName: ex.exerciseName,
                    exerciseNameAr: ex.exerciseNameAr,
                    targetMuscle: ex.targetMuscle,
                    secondaryMuscles: ex.secondaryMuscles,
                    equipment: ex.equipment,
                    sets: ex.sets,
                    repsMin: ex.repsMin,
                    repsMax: ex.repsMax,
                    restSeconds: ex.restSeconds,
                    tempo: ex.tempo,
                    rirTarget: ex.rirTarget,
                    instructions: ex.instructions,
                    alternatives: ex.alternatives ?? undefined,
                    videoUrl: ex.videoUrl ?? null,
                    notes: ex.notes,
                  })),
                },
              })),
            },
          },
          select: { id: true, memberId: true, name: true },
        });
        results.push(cloned);
      }
      return results;
    });

    await Promise.all(
      createdPlans.map((p) => {
        if (!p.memberId) return Promise.resolve();
        this.realtimeGateway.emitMemberUpdate(gymId, p.memberId, {
          reason: "WORKOUT_PLAN_ASSIGNED",
          scopes: ["program", "dashboard", "notifications"],
        });
        return this.notificationsService
          .createNotification({
            gymId,
            recipientType: NotificationRecipientType.MEMBER,
            recipientId: p.memberId,
            type: "NEW_WORKOUT_PLAN",
            title: "نظام تمرين جديد جاهز لك 🏋️‍♂️",
            body: `قام الكابتن ${coach?.name || "المدرب"} بإسناد نظام التمرين "${p.name}" (${template.days.length} أيام). افتح قسم برنامجي لبدء التمرين.`,
            dedupeKey: `workout-plan:${p.id}`,
          })
          .catch((err: unknown) => {
            this.logger.warn(
              `Failed to send assigned workout notification: ${err instanceof Error ? err.message : String(err)}`
            );
          });
      })
    );

    this.realtimeGateway.emitCoachUpdate(gymId, coachId, {
      reason: "WORKOUT_TEMPLATE_ASSIGNED",
      scopes: ["dashboard", "trainees"],
    });

    return {
      assignedCount: createdPlans.length,
      memberNames: members.map((m) => m.name),
      plans: createdPlans,
    };
  }

  async saveWorkoutPlanAsTemplate(
    gymId: string,
    coachId: string,
    actorRole: string,
    planId: string,
    dto?: SaveExistingPlanAsTemplateDto
  ) {
    const source = await this.prisma.workoutPlan.findFirst({
      where: { id: planId, gymId },
      include: {
        days: {
          orderBy: { dayIndex: "asc" },
          include: { exercises: { orderBy: { orderIndex: "asc" } } },
        },
      },
    });
    if (!source) {
      throw new NotFoundException("خطة التمرين غير موجودة");
    }
    if (
      actorRole !== "GYM_ADMIN" &&
      actorRole !== "SUPER_ADMIN" &&
      source.coachId !== coachId
    ) {
      throw new ForbiddenException("غير مصرح لك بنسخ هذه الخطة");
    }

    return this.prisma.workoutPlan.create({
      data: {
        gymId,
        coachId,
        memberId: null,
        name: dto?.name?.trim() || `${source.name}`,
        goal: source.goal,
        weeks: source.weeks,
        splitName: source.splitName,
        phase: source.phase,
        fitnessLevel: source.fitnessLevel,
        workoutPlace: source.workoutPlace,
        notes: source.notes,
        isActive: true,
        isTemplate: true,
        tags: this.cleanTags(dto?.tags?.length ? dto.tags : source.tags),
        days: {
          create: source.days.map((d) => ({
            name: d.name,
            dayIndex: d.dayIndex,
            targetMuscles: d.targetMuscles,
            exercises: {
              create: d.exercises.map((ex) => ({
                orderIndex: ex.orderIndex,
                muscleGroupId: ex.muscleGroupId,
                exerciseName: ex.exerciseName,
                exerciseNameAr: ex.exerciseNameAr,
                targetMuscle: ex.targetMuscle,
                secondaryMuscles: ex.secondaryMuscles,
                equipment: ex.equipment,
                sets: ex.sets,
                repsMin: ex.repsMin,
                repsMax: ex.repsMax,
                restSeconds: ex.restSeconds,
                tempo: ex.tempo,
                rirTarget: ex.rirTarget,
                instructions: ex.instructions,
                alternatives: ex.alternatives ?? undefined,
                videoUrl: ex.videoUrl ?? null,
                notes: ex.notes,
              })),
            },
          })),
        },
      },
      include: {
        coach: { select: { id: true, name: true } },
        days: {
          orderBy: { dayIndex: "asc" },
          include: { exercises: { orderBy: { orderIndex: "asc" } } },
        },
      },
    });
  }

  async deleteWorkoutPlan(
    gymId: string,
    actorId: string,
    actorRole: string,
    planId: string
  ) {
    const plan = await this.prisma.workoutPlan.findFirst({
      where: { id: planId, gymId },
    });
    if (!plan) {
      throw new NotFoundException({
        statusCode: 404,
        code: "PLAN_NOT_FOUND",
        message: "خطة التمرين غير موجودة",
      });
    }
    if (
      actorRole !== "GYM_ADMIN" &&
      actorRole !== "SUPER_ADMIN" &&
      plan.coachId !== actorId
    ) {
      throw new ForbiddenException("غير مصرح لك بحذف هذه الخطة");
    }
    await this.prisma.workoutPlan.delete({ where: { id: planId } });
    return { success: true };
  }

  // ---------------------------------------------------------------------------
  // Nutrition Plans & Templates
  // ---------------------------------------------------------------------------

  async saveNutritionPlan(
    gymId: string,
    coachId: string,
    actorRole: string,
    dto: SaveNutritionPlanDto
  ) {
    const isTemplateOnly = Boolean(dto.isTemplate);
    const cleanedTags = this.cleanTags(dto.tags);

    if (isTemplateOnly) {
      return this.prisma.nutritionPlan.create({
        data: {
          gymId,
          coachId,
          memberId: null,
          name: dto.templateName?.trim() || dto.name,
          goal: dto.goal as PrismaTrainingGoal,
          weeks: dto.weeks,
          dietType: dto.dietType || "balanced",
          dailyCalories: dto.dailyCalories,
          dailyProtein: dto.dailyProtein,
          dailyCarbs: dto.dailyCarbs,
          dailyFat: dto.dailyFat,
          notes: dto.notes || null,
          isActive: true,
          isTemplate: true,
          tags: cleanedTags,
          days: {
            create: this.buildNutritionDaysCreateInput(dto.days),
          },
        },
        include: {
          coach: { select: { id: true, name: true } },
          days: {
            orderBy: { dayIndex: "asc" },
            include: {
              meals: {
                orderBy: { orderIndex: "asc" },
                include: {
                  foods: { orderBy: { orderIndex: "asc" } },
                },
              },
            },
          },
        },
      });
    }

    if (!dto.memberId) {
      throw new BadRequestException("يجب تحديد المتدرب أو الحفظ كقالب في المكتبة");
    }

    const member = await this.ensureCoachCanAccessMember(
      gymId,
      coachId,
      actorRole,
      dto.memberId
    );

    const { created, savedTemplate } = await this.prisma.$transaction(
      async (tx) => {
        let templateRecord: { id: string; name: string } | null = null;
        if (dto.alsoSaveAsTemplate) {
          templateRecord = await tx.nutritionPlan.create({
            data: {
              gymId,
              coachId,
              memberId: null,
              name: dto.templateName?.trim() || dto.name,
              goal: dto.goal as PrismaTrainingGoal,
              weeks: dto.weeks,
              dietType: dto.dietType || "balanced",
              dailyCalories: dto.dailyCalories,
              dailyProtein: dto.dailyProtein,
              dailyCarbs: dto.dailyCarbs,
              dailyFat: dto.dailyFat,
              notes: dto.notes || null,
              isActive: true,
              isTemplate: true,
              tags: cleanedTags,
              days: {
                create: this.buildNutritionDaysCreateInput(dto.days),
              },
            },
            select: { id: true, name: true },
          });
        }

        await tx.nutritionPlan.updateMany({
          where: {
            gymId,
            memberId: member.id,
            isActive: true,
            isTemplate: false,
            NOT: { tags: { has: "MEMBER_SELF" } },
          },
          data: { isActive: false },
        });

        const memberPlan = await tx.nutritionPlan.create({
          data: {
            gymId,
            coachId,
            memberId: member.id,
            name: dto.name,
            goal: dto.goal as PrismaTrainingGoal,
            weeks: dto.weeks,
            dietType: dto.dietType || "balanced",
            dailyCalories: dto.dailyCalories,
            dailyProtein: dto.dailyProtein,
            dailyCarbs: dto.dailyCarbs,
            dailyFat: dto.dailyFat,
            notes: dto.notes || null,
            isActive: true,
            isTemplate: false,
            tags: cleanedTags,
            sourceTemplateId:
              dto.sourceTemplateId || templateRecord?.id || null,
            days: {
              create: this.buildNutritionDaysCreateInput(dto.days),
            },
          },
          include: {
            coach: { select: { id: true, name: true } },
            days: {
              orderBy: { dayIndex: "asc" },
              include: {
                meals: {
                  orderBy: { orderIndex: "asc" },
                  include: {
                    foods: { orderBy: { orderIndex: "asc" } },
                  },
                },
              },
            },
          },
        });

        return { created: memberPlan, savedTemplate: templateRecord };
      }
    );

    await this.notificationsService
      .createNotification({
        gymId,
        recipientType: NotificationRecipientType.MEMBER,
        recipientId: member.id,
        type: "NEW_NUTRITION_PLAN",
        title: "نظام تغذية جديد جاهز لك 🥗",
        body: `قام الكابتن ${created.coach.name} بإعداد نظام التغذية "${created.name}" (${created.dailyCalories} سعرة · بروتين ${created.dailyProtein} جم).`,
        dedupeKey: `nutrition-plan:${created.id}`,
      })
      .catch((err: unknown) => {
        this.logger.warn(
          `Failed to send nutrition plan notification: ${err instanceof Error ? err.message : String(err)}`
        );
      });

    this.realtimeGateway.emitMemberUpdate(gymId, member.id, {
      reason: "NUTRITION_PLAN_ASSIGNED",
      scopes: ["program", "dashboard", "notifications"],
    });
    this.realtimeGateway.emitCoachUpdate(gymId, coachId, {
      reason: "NUTRITION_PLAN_SAVED",
      scopes: ["dashboard", "trainees"],
      memberId: member.id,
    });

    return { ...created, savedTemplate };
  }

  async listNutritionTemplates(
    gymId: string,
    actorId: string,
    actorRole: string,
    filters?: { q?: string; goal?: string; scope?: string }
  ) {
    const isAdmin = actorRole === "GYM_ADMIN" || actorRole === "SUPER_ADMIN";
    const where: Prisma.NutritionPlanWhereInput = {
      gymId,
      isTemplate: true,
    };
    if (!isAdmin || filters?.scope !== "gym") {
      where.coachId = actorId;
    }
    if (filters?.goal) {
      where.goal = filters.goal as PrismaTrainingGoal;
    }

    const templates = await this.prisma.nutritionPlan.findMany({
      where,
      orderBy: { updatedAt: "desc" },
      include: {
        coach: { select: { id: true, name: true } },
        days: {
          orderBy: { dayIndex: "asc" },
          include: {
            meals: {
              orderBy: { orderIndex: "asc" },
              include: {
                foods: { orderBy: { orderIndex: "asc" } },
              },
            },
          },
        },
      },
    });

    const templateIds = templates.map((t) => t.id);
    const usageCounts =
      templateIds.length > 0
        ? await this.prisma.nutritionPlan.groupBy({
            by: ["sourceTemplateId"],
            where: {
              gymId,
              isTemplate: false,
              sourceTemplateId: { in: templateIds },
            },
            _count: { _all: true },
          })
        : [];
    const activeUsageCounts =
      templateIds.length > 0
        ? await this.prisma.nutritionPlan.groupBy({
            by: ["sourceTemplateId"],
            where: {
              gymId,
              isTemplate: false,
              isActive: true,
              sourceTemplateId: { in: templateIds },
            },
            _count: { _all: true },
          })
        : [];

    const totalMap = new Map(
      usageCounts.map((u) => [u.sourceTemplateId || "", u._count._all])
    );
    const activeMap = new Map(
      activeUsageCounts.map((u) => [u.sourceTemplateId || "", u._count._all])
    );

    const q = (filters?.q || "").trim().toLowerCase();
    return templates
      .filter((t) => {
        if (!q) return true;
        return (
          t.name.toLowerCase().includes(q) ||
          (t.dietType || "").toLowerCase().includes(q) ||
          (t.notes || "").toLowerCase().includes(q) ||
          String(t.dailyCalories).includes(q) ||
          t.tags.some((tag) => tag.toLowerCase().includes(q))
        );
      })
      .map((t) => ({
        ...t,
        assignedTotalCount: totalMap.get(t.id) || 0,
        assignedActiveCount: activeMap.get(t.id) || 0,
      }));
  }

  async getNutritionPlanById(
    gymId: string,
    actorId: string,
    actorRole: string,
    planId: string
  ) {
    const plan = await this.prisma.nutritionPlan.findFirst({
      where: { id: planId, gymId },
      include: {
        coach: { select: { id: true, name: true } },
        member: { select: { id: true, name: true, code: true, phone: true } },
        days: {
          orderBy: { dayIndex: "asc" },
          include: {
            meals: {
              orderBy: { orderIndex: "asc" },
              include: { foods: { orderBy: { orderIndex: "asc" } } },
            },
          },
        },
      },
    });
    if (!plan) {
      throw new NotFoundException({
        statusCode: 404,
        code: "PLAN_NOT_FOUND",
        message: "خطة التغذية غير موجودة",
      });
    }
    if (
      actorRole !== "GYM_ADMIN" &&
      actorRole !== "SUPER_ADMIN" &&
      plan.coachId !== actorId
    ) {
      throw new ForbiddenException("غير مصرح لك بعرض هذه الخطة");
    }

    let assignedMembers: Array<{ id: string; name: string; code: string }> = [];
    let assignedTotalCount = 0;
    if (plan.isTemplate) {
      const [activeClones, totalClones] = await Promise.all([
        this.prisma.nutritionPlan.findMany({
          where: {
            gymId,
            isTemplate: false,
            isActive: true,
            sourceTemplateId: plan.id,
          },
          select: {
            member: { select: { id: true, name: true, code: true } },
          },
        }),
        this.prisma.nutritionPlan.count({
          where: { gymId, isTemplate: false, sourceTemplateId: plan.id },
        }),
      ]);
      assignedMembers = activeClones
        .map((c) => c.member)
        .filter((m): m is { id: string; name: string; code: string } =>
          Boolean(m)
        );
      assignedTotalCount = totalClones;
    }

    return {
      ...plan,
      assignedMembers,
      assignedActiveCount: assignedMembers.length,
      assignedTotalCount,
    };
  }

  async updateNutritionTemplate(
    gymId: string,
    actorId: string,
    actorRole: string,
    templateId: string,
    dto: UpdateNutritionTemplateDto
  ) {
    return this.updateNutritionPlan(gymId, actorId, actorRole, templateId, dto);
  }

  async updateNutritionPlan(
    gymId: string,
    actorId: string,
    actorRole: string,
    planId: string,
    dto: UpdateNutritionTemplateDto
  ) {
    const existing = await this.prisma.nutritionPlan.findFirst({
      where: { id: planId, gymId },
    });
    if (!existing) {
      throw new NotFoundException({
        statusCode: 404,
        code: "PLAN_NOT_FOUND",
        message: "خطة التغذية غير موجودة",
      });
    }
    if (
      actorRole !== "GYM_ADMIN" &&
      actorRole !== "SUPER_ADMIN" &&
      existing.coachId !== actorId
    ) {
      throw new ForbiddenException("غير مصرح لك بتعديل هذه الخطة");
    }

    await this.prisma.$transaction(async (tx) => {
      if (dto.days && dto.days.length > 0) {
        await tx.nutritionDay.deleteMany({ where: { planId } });
      }

      await tx.nutritionPlan.update({
        where: { id: planId },
        data: {
          ...(dto.name !== undefined ? { name: dto.name.trim() } : {}),
          ...(dto.goal !== undefined
            ? { goal: dto.goal as PrismaTrainingGoal }
            : {}),
          ...(dto.weeks !== undefined ? { weeks: dto.weeks } : {}),
          ...(dto.dietType !== undefined ? { dietType: dto.dietType } : {}),
          ...(dto.dailyCalories !== undefined
            ? { dailyCalories: dto.dailyCalories }
            : {}),
          ...(dto.dailyProtein !== undefined
            ? { dailyProtein: dto.dailyProtein }
            : {}),
          ...(dto.dailyCarbs !== undefined ? { dailyCarbs: dto.dailyCarbs } : {}),
          ...(dto.dailyFat !== undefined ? { dailyFat: dto.dailyFat } : {}),
          ...(dto.notes !== undefined ? { notes: dto.notes } : {}),
          ...(dto.tags !== undefined ? { tags: this.cleanTags(dto.tags) } : {}),
          ...(dto.days && dto.days.length > 0
            ? { days: { create: this.buildNutritionDaysCreateInput(dto.days) } }
            : {}),
        },
      });
    });

    return this.getNutritionPlanById(gymId, actorId, actorRole, planId);
  }

  async assignNutritionTemplate(
    gymId: string,
    coachId: string,
    actorRole: string,
    templateId: string,
    dto: AssignPlanTemplateDto
  ) {
    const template = await this.prisma.nutritionPlan.findFirst({
      where: { id: templateId, gymId, isTemplate: true },
      include: {
        days: {
          orderBy: { dayIndex: "asc" },
          include: {
            meals: {
              orderBy: { orderIndex: "asc" },
              include: { foods: { orderBy: { orderIndex: "asc" } } },
            },
          },
        },
      },
    });
    if (!template) {
      throw new NotFoundException({
        statusCode: 404,
        code: "TEMPLATE_NOT_FOUND",
        message: "قالب التغذية غير موجود",
      });
    }
    if (
      actorRole !== "GYM_ADMIN" &&
      actorRole !== "SUPER_ADMIN" &&
      template.coachId !== coachId
    ) {
      throw new ForbiddenException("غير مصرح لك بإسناد هذا القالب");
    }

    const uniqueMemberIds = Array.from(new Set(dto.memberIds));
    const members: Array<{ id: string; name: string; code: string }> = [];
    for (const memberId of uniqueMemberIds) {
      const m = await this.ensureCoachCanAccessMember(
        gymId,
        coachId,
        actorRole,
        memberId
      );
      members.push(m);
    }

    const coach = await this.prisma.staff.findFirst({
      where: { id: coachId },
      select: { name: true },
    });
    const planName = dto.customName?.trim() || template.name;
    const planNotes =
      dto.notes !== undefined ? dto.notes : template.notes;

    const createdPlans = await this.prisma.$transaction(async (tx) => {
      const results = [];
      for (const m of members) {
        await tx.nutritionPlan.updateMany({
          where: {
            gymId,
            memberId: m.id,
            isActive: true,
            isTemplate: false,
            NOT: { tags: { has: "MEMBER_SELF" } },
          },
          data: { isActive: false },
        });
        const cloned = await tx.nutritionPlan.create({
          data: {
            gymId,
            coachId,
            memberId: m.id,
            name: planName,
            goal: template.goal,
            weeks: template.weeks,
            dietType: template.dietType,
            dailyCalories: template.dailyCalories,
            dailyProtein: template.dailyProtein,
            dailyCarbs: template.dailyCarbs,
            dailyFat: template.dailyFat,
            notes: planNotes,
            isActive: true,
            isTemplate: false,
            tags: template.tags,
            sourceTemplateId: template.id,
            days: {
              create: template.days.map((d) => ({
                name: d.name,
                dayIndex: d.dayIndex,
                dayType: d.dayType,
                meals: {
                  create: d.meals.map((meal) => ({
                    name: meal.name,
                    orderIndex: meal.orderIndex,
                    time: meal.time,
                    foods: {
                      create: meal.foods.map((f) => ({
                        orderIndex: f.orderIndex,
                        foodName: f.foodName,
                        foodNameAr: f.foodNameAr,
                        quantity: f.quantity,
                        unit: f.unit,
                        calories: f.calories,
                        protein: f.protein,
                        carbs: f.carbs,
                        fat: f.fat,
                        alternatives: f.alternatives ?? undefined,
                        notes: f.notes,
                      })),
                    },
                  })),
                },
              })),
            },
          },
          select: { id: true, memberId: true, name: true },
        });
        results.push(cloned);
      }
      return results;
    });

    await Promise.all(
      createdPlans.map((p) => {
        if (!p.memberId) return Promise.resolve();
        this.realtimeGateway.emitMemberUpdate(gymId, p.memberId, {
          reason: "NUTRITION_PLAN_ASSIGNED",
          scopes: ["program", "dashboard", "notifications"],
        });
        return this.notificationsService
          .createNotification({
            gymId,
            recipientType: NotificationRecipientType.MEMBER,
            recipientId: p.memberId,
            type: "NEW_NUTRITION_PLAN",
            title: "نظام تغذية جديد جاهز لك 🥗",
            body: `قام الكابتن ${coach?.name || "المدرب"} بإسناد نظام التغذية "${p.name}" (${template.dailyCalories} سعرة · بروتين ${template.dailyProtein} جم).`,
            dedupeKey: `nutrition-plan:${p.id}`,
          })
          .catch((err: unknown) => {
            this.logger.warn(
              `Failed to send assigned nutrition notification: ${err instanceof Error ? err.message : String(err)}`
            );
          });
      })
    );

    this.realtimeGateway.emitCoachUpdate(gymId, coachId, {
      reason: "NUTRITION_TEMPLATE_ASSIGNED",
      scopes: ["dashboard", "trainees"],
    });

    return {
      assignedCount: createdPlans.length,
      memberNames: members.map((m) => m.name),
      plans: createdPlans,
    };
  }

  async saveNutritionPlanAsTemplate(
    gymId: string,
    coachId: string,
    actorRole: string,
    planId: string,
    dto?: SaveExistingPlanAsTemplateDto
  ) {
    const source = await this.prisma.nutritionPlan.findFirst({
      where: { id: planId, gymId },
      include: {
        days: {
          orderBy: { dayIndex: "asc" },
          include: {
            meals: {
              orderBy: { orderIndex: "asc" },
              include: { foods: { orderBy: { orderIndex: "asc" } } },
            },
          },
        },
      },
    });
    if (!source) {
      throw new NotFoundException("خطة التغذية غير موجودة");
    }
    if (
      actorRole !== "GYM_ADMIN" &&
      actorRole !== "SUPER_ADMIN" &&
      source.coachId !== coachId
    ) {
      throw new ForbiddenException("غير مصرح لك بنسخ هذه الخطة");
    }

    return this.prisma.nutritionPlan.create({
      data: {
        gymId,
        coachId,
        memberId: null,
        name: dto?.name?.trim() || `${source.name}`,
        goal: source.goal,
        weeks: source.weeks,
        dietType: source.dietType,
        dailyCalories: source.dailyCalories,
        dailyProtein: source.dailyProtein,
        dailyCarbs: source.dailyCarbs,
        dailyFat: source.dailyFat,
        notes: source.notes,
        isActive: true,
        isTemplate: true,
        tags: this.cleanTags(dto?.tags?.length ? dto.tags : source.tags),
        days: {
          create: source.days.map((d) => ({
            name: d.name,
            dayIndex: d.dayIndex,
            dayType: d.dayType,
            meals: {
              create: d.meals.map((meal) => ({
                name: meal.name,
                orderIndex: meal.orderIndex,
                time: meal.time,
                foods: {
                  create: meal.foods.map((f) => ({
                    orderIndex: f.orderIndex,
                    foodName: f.foodName,
                    foodNameAr: f.foodNameAr,
                    quantity: f.quantity,
                    unit: f.unit,
                    calories: f.calories,
                    protein: f.protein,
                    carbs: f.carbs,
                    fat: f.fat,
                    alternatives: f.alternatives ?? undefined,
                    notes: f.notes,
                  })),
                },
              })),
            },
          })),
        },
      },
      include: {
        coach: { select: { id: true, name: true } },
        days: {
          orderBy: { dayIndex: "asc" },
          include: {
            meals: {
              orderBy: { orderIndex: "asc" },
              include: { foods: { orderBy: { orderIndex: "asc" } } },
            },
          },
        },
      },
    });
  }

  async deleteNutritionPlan(
    gymId: string,
    actorId: string,
    actorRole: string,
    planId: string
  ) {
    const plan = await this.prisma.nutritionPlan.findFirst({
      where: { id: planId, gymId },
    });
    if (!plan) {
      throw new NotFoundException({
        statusCode: 404,
        code: "PLAN_NOT_FOUND",
        message: "خطة التغذية غير موجودة",
      });
    }
    if (
      actorRole !== "GYM_ADMIN" &&
      actorRole !== "SUPER_ADMIN" &&
      plan.coachId !== actorId
    ) {
      throw new ForbiddenException("غير مصرح لك بحذف هذه الخطة");
    }
    await this.prisma.nutritionPlan.delete({ where: { id: planId } });
    return { success: true };
  }

  // ---------------------------------------------------------------------------
  // Member Workout Logging + Smart Recommendations + Progressive Overload
  // ---------------------------------------------------------------------------

  async logWorkoutSession(
    gymId: string,
    memberId: string,
    dto: LogWorkoutSessionDto
  ) {
    const member = await this.prisma.member.findFirst({
      where: { id: memberId, gymId },
      select: { id: true, name: true, code: true },
    });
    if (!member) {
      throw new NotFoundException("العضو غير موجود");
    }

    let totalVolume = 0;
    let totalSets = 0;
    for (const ex of dto.exercises) {
      for (const s of ex.sets) {
        totalVolume += Number(s.weight) * Number(s.reps);
        totalSets += 1;
      }
    }
    totalVolume = Math.round(totalVolume * 10) / 10;

    const startedAt = dto.startedAt ? new Date(dto.startedAt) : new Date();
    const finishedAt = dto.finishedAt ? new Date(dto.finishedAt) : new Date();

    const session = await this.prisma.workoutLogSession.create({
      data: {
        gymId,
        memberId,
        workoutDayId: dto.workoutDayId || null,
        dayName: dto.dayName,
        startedAt,
        finishedAt,
        totalDuration: dto.totalDuration ?? null,
        totalVolume,
        notes: dto.notes || null,
        exercises: {
          create: dto.exercises.map((ex, idx) => ({
            workoutDayExerciseId: ex.workoutDayExerciseId || null,
            exerciseName: ex.exerciseName,
            orderIndex: ex.orderIndex || idx + 1,
            notes: ex.notes || null,
            sets: {
              create: ex.sets.map((s, sIdx) => ({
                setNumber: s.setNumber || sIdx + 1,
                reps: s.reps,
                weight: s.weight,
                rir: s.rir ?? null,
                restAfter: s.restAfter ?? null,
              })),
            },
          })),
        },
      },
      include: {
        exercises: {
          orderBy: { orderIndex: "asc" },
          include: {
            sets: { orderBy: { setNumber: "asc" } },
          },
        },
      },
    });

    // Notify primary coach about completed workout
    const primaryCoachId = await this.findPrimaryCoachForMember(gymId, memberId);
    if (primaryCoachId) {
      await this.notificationsService
        .createNotification({
          gymId,
          recipientType: NotificationRecipientType.STAFF,
          recipientId: primaryCoachId,
          type: "WORKOUT_LOGGED",
          title: `أنهى المتدرب ${member.name} تمرين ${dto.dayName} 💪`,
          body: `سجّل ${dto.exercises.length} تمارين (${totalSets} مجموعات) بإجمالي حمل ${totalVolume.toLocaleString()} كجم. يمكنك مراجعة أرقامه من صفحة المتدربين.`,
          dedupeKey: `workout-log:${session.id}`,
        })
        .catch((err: unknown) => {
          this.logger.warn(
            `Failed to send workout log notification: ${err instanceof Error ? err.message : String(err)}`
          );
        });

      this.realtimeGateway.emitCoachUpdate(gymId, primaryCoachId, {
        reason: "MEMBER_WORKOUT_LOGGED",
        scopes: ["dashboard", "trainees", "notifications"],
        memberId,
      });
    }

    return session;
  }

  async logBodyWeight(
    gymId: string,
    memberId: string,
    dto: LogBodyWeightDto
  ) {
    const member = await this.prisma.member.findFirst({
      where: { id: memberId, gymId },
      select: { id: true, name: true },
    });
    if (!member) {
      throw new NotFoundException("العضو غير موجود");
    }

    const log = await this.prisma.bodyWeightLog.create({
      data: {
        gymId,
        memberId,
        weight: dto.weight,
        smm: dto.smm ?? null,
        pbf: dto.pbf ?? null,
        notes: dto.notes || null,
        loggedAt: dto.loggedAt ? new Date(dto.loggedAt) : new Date(),
      },
    });

    const primaryCoachId = await this.findPrimaryCoachForMember(gymId, memberId);
    if (primaryCoachId) {
      await this.notificationsService
        .createNotification({
          gymId,
          recipientType: NotificationRecipientType.STAFF,
          recipientId: primaryCoachId,
          type: "WEIGHT_LOGGED",
          title: `تسجيل وزن جديد للمتدرب ${member.name}`,
          body: `سجّل ${member.name} وزنه الحالي: ${dto.weight} كجم${dto.pbf ? ` · نسبة دهون ${dto.pbf}%` : ""}${dto.smm ? ` · عضلات ${dto.smm} كجم` : ""}.`,
          dedupeKey: `weight-log:${log.id}`,
        })
        .catch((err: unknown) => {
          this.logger.warn(
            `Failed to send weight log notification: ${err instanceof Error ? err.message : String(err)}`
          );
        });

      this.realtimeGateway.emitCoachUpdate(gymId, primaryCoachId, {
        reason: "MEMBER_WEIGHT_LOGGED",
        scopes: ["dashboard", "trainees", "notifications"],
        memberId,
      });
    }

    return log;
  }

  // ---------------------------------------------------------------------------
  // Combined Overview (Member Self-View & Coach Trainee-Monitoring View)
  // ---------------------------------------------------------------------------

  async getMemberTrainingOverview(
    gymId: string,
    memberId: string,
    requester?: { id: string; role: string }
  ) {
    if (requester && requester.role !== "MEMBER") {
      await this.ensureCoachCanAccessMember(
        gymId,
        requester.id,
        requester.role,
        memberId
      );
    }

    const [
      allActiveWorkouts,
      allActiveNutritions,
      workoutLogs,
      bodyWeightLogs,
      gymInfo,
      memberDetails,
      activePtSub,
    ] = await Promise.all([
      this.prisma.workoutPlan.findMany({
        where: { gymId, memberId, isActive: true, isTemplate: false },
        orderBy: { createdAt: "desc" },
        take: 4,
        include: {
          coach: { select: { id: true, name: true } },
          days: {
            orderBy: { dayIndex: "asc" },
            include: {
              exercises: { orderBy: { orderIndex: "asc" } },
            },
          },
        },
      }),
      this.prisma.nutritionPlan.findMany({
        where: { gymId, memberId, isActive: true, isTemplate: false },
        orderBy: { createdAt: "desc" },
        take: 4,
        include: {
          coach: { select: { id: true, name: true } },
          days: {
            orderBy: { dayIndex: "asc" },
            include: {
              meals: {
                orderBy: { orderIndex: "asc" },
                include: {
                  foods: { orderBy: { orderIndex: "asc" } },
                },
              },
            },
          },
        },
      }),
      this.prisma.workoutLogSession.findMany({
        where: { gymId, memberId },
        orderBy: { startedAt: "desc" },
        take: 25,
        include: {
          exercises: {
            orderBy: { orderIndex: "asc" },
            include: {
              sets: { orderBy: { setNumber: "asc" } },
            },
          },
        },
      }),
      this.prisma.bodyWeightLog.findMany({
        where: { gymId, memberId },
        orderBy: { loggedAt: "desc" },
        take: 30,
      }),
      this.prisma.gym.findUnique({
        where: { id: gymId },
        select: {
          aiPlansEnabled: true,
          aiPlanPrice: true,
          aiPlanDurationDays: true,
          aiPlanDailyLimit: true,
        },
      }),
      this.prisma.member.findFirst({
        where: { id: memberId, gymId },
        select: {
          id: true,
          name: true,
          gender: true,
          birthDate: true,
          aiPlanExpiresAt: true,
          fitnessProfile: true,
          assessments: {
            orderBy: { assessmentDate: "desc" },
            take: 1,
          },
        },
      }),
      this.prisma.subscription.findFirst({
        where: {
          gymId,
          memberId,
          kind: "PT",
          status: "ACTIVE",
        },
        orderBy: { endDate: "desc" },
        include: {
          plan: { select: { id: true, name: true } },
          assignments: {
            where: { toDate: null },
            orderBy: { fromDate: "desc" },
            take: 1,
            include: { coach: { select: { id: true, name: true } } },
          },
        },
      }),
    ]);

    const coachWorkoutPlan =
      allActiveWorkouts.find((p) => !p.tags.includes("MEMBER_SELF")) || null;
    const aiWorkoutPlan =
      allActiveWorkouts.find((p) => p.tags.includes("MEMBER_SELF")) || null;
    const coachNutritionPlan =
      allActiveNutritions.find((p) => !p.tags.includes("MEMBER_SELF")) || null;
    const aiNutritionPlan =
      allActiveNutritions.find((p) => p.tags.includes("MEMBER_SELF")) || null;

    // Primary displayed plans: prefer Coach PT plan if member has an active Coach plan, otherwise AI plan
    const workoutPlan = coachWorkoutPlan || aiWorkoutPlan || null;
    const nutritionPlan = coachNutritionPlan || aiNutritionPlan || null;

    const goal: TrainingGoal = (workoutPlan?.goal as TrainingGoal) || "BULK";
    const profile = GOAL_OVERLOAD_PROFILE[goal] || GOAL_OVERLOAD_PROFILE.BULK;

    // Group logged exercises by normalized exercise name to compute Progressive Overload, 1RM, and Smart Weight Recommendations
    const exerciseHistory = new Map<
      string,
      Array<{
        loggedAt: Date;
        exerciseName: string;
        volume: number;
        maxWeight: number;
        bestReps: number;
        avgRir: number | null;
        sets: Array<{ weight: number; reps: number; rir: number | null }>;
      }>
    >();

    for (const session of workoutLogs) {
      for (const ex of session.exercises) {
        const firstSet = ex.sets[0];
        if (!firstSet) continue;
        const key = ex.exerciseName.trim().toLowerCase();
        let volume = 0;
        let bestSet = firstSet;
        const rirs: number[] = [];

        for (const s of ex.sets) {
          volume += s.weight * s.reps;
          if (
            s.weight > bestSet.weight ||
            (s.weight === bestSet.weight && s.reps > bestSet.reps)
          ) {
            bestSet = s;
          }
          if (s.rir !== null && s.rir !== undefined) rirs.push(s.rir);
        }

        const entry = {
          loggedAt: session.startedAt,
          exerciseName: ex.exerciseName,
          volume: Math.round(volume * 10) / 10,
          maxWeight: bestSet.weight,
          bestReps: bestSet.reps,
          avgRir:
            rirs.length > 0
              ? Math.round((rirs.reduce((a, b) => a + b, 0) / rirs.length) * 10) / 10
              : null,
          sets: ex.sets.map((s) => ({
            weight: s.weight,
            reps: s.reps,
            rir: s.rir,
          })),
        };

        const list = exerciseHistory.get(key) || [];
        list.push(entry);
        exerciseHistory.set(key, list);
      }
    }

    // Build per-exercise progressive overload + 1RM + smart recommendation map
    const exerciseProgress: Record<string, ExerciseProgressSummary> = {};
    const plannedExerciseRanges = new Map<string, { repsMin: number; repsMax: number }>();
    if (workoutPlan) {
      for (const day of workoutPlan.days) {
        for (const ex of day.exercises) {
          plannedExerciseRanges.set(ex.exerciseName.trim().toLowerCase(), {
            repsMin: ex.repsMin,
            repsMax: ex.repsMax,
          });
        }
      }
    }

    for (const [key, hist] of exerciseHistory.entries()) {
      const latest = hist[0];
      if (!latest) continue;
      const prev = hist[1] || null;
      const oneRepMax = computeEpley1RM(latest.maxWeight, latest.bestReps);
      const prev1RM = prev ? computeEpley1RM(prev.maxWeight, prev.bestReps) : null;

      const range = plannedExerciseRanges.get(key) || { repsMin: 8, repsMax: 12 };
      const latestRir = latest.avgRir ?? 1;

      // Smart weight recommendation ported from Fr3on Fit GOAL_PROFILE logic
      let recommendation: {
        action: "INCREASE_WEIGHT" | "INCREASE_REPS" | "HOLD" | "DELOAD";
        suggestedWeight: number;
        suggestedReps: number;
        reasonAr: string;
      };

      // Check stalled grinding streak
      let stalledStreak = 0;
      for (let i = 0; i < Math.min(hist.length - 1, 3); i++) {
        const cur = hist[i];
        const old = hist[i + 1];
        if (!cur || !old) break;
        if (cur.volume <= old.volume && (cur.avgRir ?? 1) <= 1) {
          stalledStreak++;
        } else {
          break;
        }
      }

      if (stalledStreak >= profile.deloadTrigger) {
        const deloadWeight = roundWeightToGymIncrement(latest.maxWeight * 0.85);
        recommendation = {
          action: "DELOAD",
          suggestedWeight: deloadWeight,
          suggestedReps: range.repsMin,
          reasonAr: `توقف التقدم لـ ${stalledStreak} جلسات مع إجهاد عالٍ — يُنصح بجلسة تخفيف (Deload) بوزن ${deloadWeight} كجم`,
        };
      } else if (latest.bestReps >= range.repsMax && latestRir >= profile.minRIR) {
        const nextWeight = roundWeightToGymIncrement(
          latest.maxWeight * (1 + profile.maxWeightIncrease)
        );
        const bumped = nextWeight > latest.maxWeight ? nextWeight : roundWeightToGymIncrement(latest.maxWeight + 2.5);
        recommendation = {
          action: "INCREASE_WEIGHT",
          suggestedWeight: bumped,
          suggestedReps: range.repsMin,
          reasonAr: `وصلت للحد الأعلى من العدات (${latest.bestReps}) — جاهز لزيادة الوزن إلى ${bumped} كجم`,
        };
      } else if (latest.bestReps < range.repsMax) {
        recommendation = {
          action: "INCREASE_REPS",
          suggestedWeight: latest.maxWeight,
          suggestedReps: Math.min(range.repsMax, latest.bestReps + 1),
          reasonAr: `ثبّت الوزن (${latest.maxWeight} كجم) وحاول الوصول إلى ${Math.min(range.repsMax, latest.bestReps + 1)} عدة`,
        };
      } else {
        recommendation = {
          action: "HOLD",
          suggestedWeight: latest.maxWeight,
          suggestedReps: latest.bestReps,
          reasonAr: `حافظ على نفس الوزن (${latest.maxWeight} كجم) مع تحسين التحكم والأداء`,
        };
      }

      exerciseProgress[key] = {
        exerciseName: latest.exerciseName,
        sessionsCount: hist.length,
        lastLoggedAt: latest.loggedAt.toISOString(),
        latestVolume: latest.volume,
        latestMaxWeight: latest.maxWeight,
        latestBestReps: latest.bestReps,
        oneRepMax,
        volumeDiff: prev ? Math.round((latest.volume - prev.volume) * 10) / 10 : null,
        weightDiff: prev ? Math.round((latest.maxWeight - prev.maxWeight) * 10) / 10 : null,
        oneRepMaxDiff: prev1RM ? Math.round((oneRepMax - prev1RM) * 10) / 10 : null,
        lastSets: latest.sets,
        recommendation,
      };
    }

    // Weight trend summary (ascending for chart/deltas)
    const chronoWeights = [...bodyWeightLogs].reverse();
    let weightSummary: {
      startWeight: number;
      currentWeight: number;
      weightChange: number;
      smmChange: number | null;
      pbfChange: number | null;
      logsCount: number;
    } | null = null;
    const firstWeight = chronoWeights[0];
    const lastWeight = chronoWeights[chronoWeights.length - 1];
    if (firstWeight && lastWeight) {
      weightSummary = {
        startWeight: firstWeight.weight,
        currentWeight: lastWeight.weight,
        weightChange: Math.round((lastWeight.weight - firstWeight.weight) * 10) / 10,
        smmChange:
          lastWeight.smm !== null && firstWeight.smm !== null
            ? Math.round((lastWeight.smm - firstWeight.smm) * 10) / 10
            : null,
        pbfChange:
          lastWeight.pbf !== null && firstWeight.pbf !== null
            ? Math.round((lastWeight.pbf - firstWeight.pbf) * 10) / 10
            : null,
        logsCount: chronoWeights.length,
      };
    }

    const now = new Date();
    const aiPrefs =
      memberDetails?.fitnessProfile?.aiPreferences &&
      typeof memberDetails.fitnessProfile.aiPreferences === "object"
        ? (memberDetails.fitnessProfile.aiPreferences as Record<string, unknown>)
        : {};
    const latestMetrics =
      memberDetails?.assessments?.[0]?.metrics &&
      typeof memberDetails.assessments[0].metrics === "object"
        ? (memberDetails.assessments[0].metrics as Record<string, unknown>)
        : {};

    const calculatedAge = memberDetails?.birthDate
      ? Math.floor(
          (now.getTime() - memberDetails.birthDate.getTime()) / (365.25 * 86400000)
        )
      : typeof aiPrefs.age === "number"
      ? aiPrefs.age
      : null;

    const latestWeightKg =
      bodyWeightLogs[0]?.weight ??
      (typeof latestMetrics.weight === "number" ? latestMetrics.weight : null) ??
      (typeof aiPrefs.weightKg === "number" ? aiPrefs.weightKg : null);

    const heightCm =
      (typeof aiPrefs.heightCm === "number" ? aiPrefs.heightCm : null) ??
      (typeof latestMetrics.height === "number" ? latestMetrics.height : null);

    const memberProfile = {
      weightKg: latestWeightKg,
      heightCm,
      age: calculatedAge,
      gender:
        (memberDetails?.gender as "MALE" | "FEMALE" | null) ??
        (aiPrefs.gender === "MALE" || aiPrefs.gender === "FEMALE"
          ? aiPrefs.gender
          : null),
      goals: memberDetails?.fitnessProfile?.goals || null,
      injuries: memberDetails?.fitnessProfile?.injuries || null,
      medicalConditions: memberDetails?.fitnessProfile?.medicalConditions || null,
      previousGymExperience:
        memberDetails?.fitnessProfile?.previousGymExperience || null,
      aiPreferences: aiPrefs,
    };

    const hasActivePtSessionsLeft =
      activePtSub &&
      (activePtSub.totalSessions === null ||
        activePtSub.totalSessions - activePtSub.usedSessions > 0);
    const activePtCoach = activePtSub?.assignments?.[0]?.coach || null;
    const ptStatus = {
      hasActivePt: Boolean(hasActivePtSessionsLeft),
      coachId: activePtCoach?.id || null,
      coachName: activePtCoach?.name || null,
      planName: activePtSub?.plan?.name || null,
    };

    const aiExpiresAt = memberDetails?.aiPlanExpiresAt ?? null;
    const hasActiveAiSub = Boolean(aiExpiresAt && aiExpiresAt > now);
    const aiDaysLeft =
      aiExpiresAt && aiExpiresAt > now
        ? Math.max(
            1,
            Math.ceil((aiExpiresAt.getTime() - now.getTime()) / (1000 * 60 * 60 * 24))
          )
        : 0;
    const startOfToday = new Date(now);
    startOfToday.setHours(0, 0, 0, 0);
    const aiDailyLimit = gymInfo?.aiPlanDailyLimit ?? 4;
    const aiUsedToday = await this.prisma.memberAiUsageLog.count({
      where: {
        gymId,
        memberId,
        createdAt: { gte: startOfToday },
      },
    });
    const aiRemainingToday =
      aiDailyLimit > 0 ? Math.max(0, aiDailyLimit - aiUsedToday) : null;

    const aiSubscription = {
      enabledByGym: Boolean(gymInfo?.aiPlansEnabled),
      price: decimalToPiasters(gymInfo?.aiPlanPrice ?? 300),
      durationDays: gymInfo?.aiPlanDurationDays ?? 30,
      dailyLimit: aiDailyLimit,
      usedToday: aiUsedToday,
      remainingToday: aiRemainingToday,
      hasActiveSubscription: hasActiveAiSub,
      expiresAt: aiExpiresAt ? aiExpiresAt.toISOString() : null,
      daysLeft: aiDaysLeft,
    };

    return {
      workoutPlan,
      nutritionPlan,
      coachWorkoutPlan,
      aiWorkoutPlan,
      coachNutritionPlan,
      aiNutritionPlan,
      workoutLogs,
      exerciseProgress,
      bodyWeightLogs,
      weightSummary,
      memberProfile,
      ptStatus,
      aiSubscription,
    };
  }

  // ---------------------------------------------------------------------------
  // Member Self-Service AI Plan Generation (Requires Active AI Subscription)
  // ---------------------------------------------------------------------------

  async generateMemberAiPlan(
    gymId: string,
    memberId: string,
    dto: MemberAiGeneratePlanDto
  ) {
    const member = await this.prisma.member.findFirst({
      where: { id: memberId, gymId },
      include: {
        fitnessProfile: true,
        bodyWeightLogs: { orderBy: { loggedAt: "desc" }, take: 1 },
      },
    });
    if (!member) {
      throw new NotFoundException("العضو غير موجود");
    }

    const now = new Date();
    if (!member.aiPlanExpiresAt || member.aiPlanExpiresAt <= now) {
      throw new ForbiddenException({
        statusCode: 403,
        code: "AI_SUBSCRIPTION_REQUIRED",
        message:
          "يجب تفعيل اشتراك خطط الذكاء الاصطناعي أولاً لتتمكن من إنشاء وتحديث خطتك التلقائية.",
      });
    }

    // Enforce admin-configured daily AI usage limit per member
    const gymAi = await this.prisma.gym.findUnique({
      where: { id: gymId },
      select: { aiPlanDailyLimit: true },
    });
    const dailyLimit = gymAi?.aiPlanDailyLimit ?? 4;
    const startOfToday = new Date(now);
    startOfToday.setHours(0, 0, 0, 0);
    const usedToday = await this.prisma.memberAiUsageLog.count({
      where: {
        gymId,
        memberId,
        createdAt: { gte: startOfToday },
      },
    });
    if (dailyLimit > 0 && usedToday >= dailyLimit) {
      throw new UnprocessableEntityException({
        statusCode: 422,
        code: "AI_DAILY_LIMIT_REACHED",
        message: `لقد وصلت للحد اليومي المسموح لاستخدام الذكاء الاصطناعي (${dailyLimit} محاولات/رسائل في اليوم). يتجدد رصيدك تلقائياً غداً!`,
      });
    }

    const goalLabelsAr: Record<string, string> = {
      BULK: "تضخيم وبناء عضلي",
      CUT: "تنشيف وحرق دهون",
      RECOMP: "إعادة تشكيل الجسم (حرق دهون وبناء عضل)",
      STRENGTH: "زيادة القوة البدنية",
      ENDURANCE: "لياقة وتحمل بدني",
      MAINTAIN: "الحفاظ على الوزن والشكل الحالي",
    };

    const levelLabelsAr: Record<string, string> = {
      BEGINNER: "مبتدئ",
      INTERMEDIATE: "متوسط",
      ADVANCED: "متقدم",
    };

    const existingPrefs =
      member.fitnessProfile?.aiPreferences &&
      typeof member.fitnessProfile.aiPreferences === "object"
        ? (member.fitnessProfile.aiPreferences as Record<string, unknown>)
        : {};

    const mergedPrefs = {
      ...existingPrefs,
      goal: dto.goal,
      weightKg: dto.weightKg ?? existingPrefs.weightKg ?? null,
      heightCm: dto.heightCm ?? existingPrefs.heightCm ?? null,
      age: dto.age ?? existingPrefs.age ?? null,
      gender: dto.gender ?? member.gender ?? existingPrefs.gender ?? null,
      fitnessLevel: dto.fitnessLevel ?? existingPrefs.fitnessLevel ?? "INTERMEDIATE",
      trainingDaysPerWeek:
        dto.trainingDaysPerWeek ?? existingPrefs.trainingDaysPerWeek ?? 4,
      workoutPlace: dto.workoutPlace ?? existingPrefs.workoutPlace ?? "GYM",
      trainingStyle: dto.trainingStyle ?? existingPrefs.trainingStyle ?? null,
      preferredMealsCount:
        dto.preferredMealsCount ?? existingPrefs.preferredMealsCount ?? 4,
      favoriteFoods: dto.favoriteFoods ?? [],
      dislikedFoods: dto.dislikedFoods ?? [],
      allergies: dto.allergies ?? existingPrefs.allergies ?? null,
      extraNotes: dto.extraNotes ?? existingPrefs.extraNotes ?? null,
      updatedAt: now.toISOString(),
    };

    // Persist member profile & missing physical details
    await this.prisma.fitnessProfile.upsert({
      where: { memberId },
      create: {
        gymId,
        memberId,
        goals: goalLabelsAr[dto.goal] || dto.goal,
        injuries: dto.injuries?.trim() || null,
        medicalConditions: dto.medicalConditions?.trim() || null,
        previousGymExperience: dto.fitnessLevel
          ? levelLabelsAr[dto.fitnessLevel] || dto.fitnessLevel
          : null,
        aiPreferences: mergedPrefs as Prisma.InputJsonValue,
      },
      update: {
        goals: goalLabelsAr[dto.goal] || dto.goal,
        ...(dto.injuries !== undefined
          ? { injuries: dto.injuries?.trim() || null }
          : {}),
        ...(dto.medicalConditions !== undefined
          ? { medicalConditions: dto.medicalConditions?.trim() || null }
          : {}),
        ...(dto.fitnessLevel
          ? { previousGymExperience: levelLabelsAr[dto.fitnessLevel] || dto.fitnessLevel }
          : {}),
        aiPreferences: mergedPrefs as Prisma.InputJsonValue,
      },
    });

    if (dto.gender && !member.gender) {
      await this.prisma.member.update({
        where: { id: memberId },
        data: { gender: dto.gender },
      });
    }

    if (
      dto.weightKg &&
      (!member.bodyWeightLogs[0] ||
        Math.abs(member.bodyWeightLogs[0].weight - dto.weightKg) >= 0.1)
    ) {
      await this.prisma.bodyWeightLog.create({
        data: {
          gymId,
          memberId,
          weight: dto.weightKg,
          notes: "تم التسجيل تلقائياً من نموذج إعداد خطة الذكاء الاصطناعي",
        },
      });
    }

    // Resolve staff owner for DB foreign key on WorkoutPlan / NutritionPlan
    const primaryCoachId = await this.findPrimaryCoachForMember(gymId, memberId);
    const fallbackStaff =
      primaryCoachId ||
      (
        await this.prisma.staff.findFirst({
          where: { gymId, role: "GYM_ADMIN", isActive: true },
          select: { id: true },
        })
      )?.id ||
      (
        await this.prisma.staff.findFirst({
          where: { gymId, isActive: true },
          select: { id: true },
        })
      )?.id;

    if (!fallbackStaff) {
      throw new UnprocessableEntityException(
        "لا يوجد حساب إدارة نشط لربط الخطة داخل الجيم"
      );
    }

    let requestedPlanLabel = "تغذية متكاملة";
    if (dto.mode === "BOTH") {
      requestedPlanLabel = "تدريب وتغذية شاملة";
    } else if (dto.mode === "WORKOUT") {
      requestedPlanLabel = "تدريب متكاملة";
    }

    const promptLines = [
      `أرجو تصميم خطة ${requestedPlanLabel} مخصصة لي بناءً على بياناتي وتفضيلاتي التالية:`,
      `- الهدف الأساسي: ${goalLabelsAr[dto.goal] || dto.goal} (${dto.goal})`,
      mergedPrefs.weightKg ? `- الوزن الحالي: ${mergedPrefs.weightKg} كجم` : null,
      mergedPrefs.heightCm ? `- الطول: ${mergedPrefs.heightCm} سم` : null,
      mergedPrefs.age ? `- العمر: ${mergedPrefs.age} سنة` : null,
      mergedPrefs.gender
        ? `- النوع: ${mergedPrefs.gender === "MALE" ? "ذكر" : "أنثى"}`
        : null,
      mergedPrefs.fitnessLevel
        ? `- المستوى التدريبي: ${levelLabelsAr[String(mergedPrefs.fitnessLevel)] || mergedPrefs.fitnessLevel}`
        : null,
      mergedPrefs.trainingDaysPerWeek
        ? `- عدد أيام التمرين أسبوعياً: ${mergedPrefs.trainingDaysPerWeek} أيام`
        : null,
      mergedPrefs.workoutPlace
        ? `- مكان التمرين: ${mergedPrefs.workoutPlace === "HOME" ? "في المنزل (Home)" : "في الجيم (Gym)"}`
        : null,
      mergedPrefs.trainingStyle
        ? `- أسلوب التمرين المفضل: ${mergedPrefs.trainingStyle}`
        : null,
      mergedPrefs.preferredMealsCount
        ? `- عدد الوجبات اليومي المفضل: ${mergedPrefs.preferredMealsCount} وجبات`
        : null,
      dto.favoriteFoods && dto.favoriteFoods.length > 0
        ? `- الأكلات المفضلة (يُرجى إدراجها ضمن الوجبات): ${dto.favoriteFoods.join("، ")}`
        : null,
      dto.dislikedFoods && dto.dislikedFoods.length > 0
        ? `- أكلات لا أحبها (يُرجى استبعادها تماماً): ${dto.dislikedFoods.join("، ")}`
        : null,
      dto.allergies?.trim()
        ? `- حساسية غذائية يجب تجنبها تماماً: ${dto.allergies.trim()}`
        : null,
      dto.injuries?.trim()
        ? `- إصابات حالية أو سابقة يجب مراعاتها: ${dto.injuries.trim()}`
        : null,
      dto.medicalConditions?.trim()
        ? `- حالات صحية: ${dto.medicalConditions.trim()}`
        : null,
      dto.extraNotes?.trim()
        ? `- ملاحظات إضافية من المتدرب: ${dto.extraNotes.trim()}`
        : null,
      "يرجى توليد الخطة الكاملة الجاهزة فوراً بصيغة JSON القياسية دون أسئلة إضافية، مع احترام تفضيلات الأكل والمجموعات العضلية المعتمدة، وتفصيل كل مكون غذائي في سطر مستقل تماماً بوزنه بالجرام أو الملي وحالته (نيئ/مطبوخ) ومقداره المنزلي (مثل عدد البيض الكامل منفصلاً عن عدد بياض البيض، والشوفان منفصلاً عن اللبن والعسل والموز).",
    ].filter(Boolean);

    // When generating BOTH workout + nutrition, run them in parallel so each JSON response is
    // compact and finishes in ~10-15s instead of a single massive slow response.
    let aiResponse: {
      assistantMessage: string;
      provider?: string;
      workoutPlan?: GeneratedWorkoutPlanJson | null;
      nutritionPlan?: GeneratedNutritionPlanJson | null;
    };

    if (dto.mode === "BOTH") {
      const [workoutRes, nutritionRes] = await Promise.all([
        this.aiCoachingService.chat(gymId, fallbackStaff, {
          memberId,
          mode: "WORKOUT",
          message: promptLines.join("\n"),
          forceGenerate: true,
        }),
        this.aiCoachingService.chat(gymId, fallbackStaff, {
          memberId,
          mode: "NUTRITION",
          message: promptLines.join("\n"),
          forceGenerate: true,
        }),
      ]);
      aiResponse = {
        assistantMessage:
          workoutRes.assistantMessage || nutritionRes.assistantMessage,
        provider: workoutRes.provider || nutritionRes.provider,
        workoutPlan: workoutRes.workoutPlan ?? null,
        nutritionPlan: nutritionRes.nutritionPlan ?? null,
      };
    } else {
      aiResponse = await this.aiCoachingService.chat(gymId, fallbackStaff, {
        memberId,
        mode: dto.mode,
        message: promptLines.join("\n"),
        forceGenerate: true,
      });
    }

    if (!aiResponse.workoutPlan && !aiResponse.nutritionPlan) {
      throw new UnprocessableEntityException(
        "لم يتمكن الذكاء الاصطناعي من إنشاء الخطة الآن. يرجى المحاولة مرة أخرى."
      );
    }

    const muscleGroups = await this.listMuscleGroups();

    const saved = await this.prisma.$transaction(async (tx) => {
      let savedWorkout = null;
      let savedNutrition = null;

      if (aiResponse.workoutPlan && aiResponse.workoutPlan.days?.length > 0) {
        const wp = aiResponse.workoutPlan;
        // Only deactivate previous self-generated AI plans so a Coach's PT plan stays accessible too!
        await tx.workoutPlan.updateMany({
          where: {
            gymId,
            memberId,
            isActive: true,
            isTemplate: false,
            tags: { has: "MEMBER_SELF" },
          },
          data: { isActive: false },
        });
        savedWorkout = await tx.workoutPlan.create({
          data: {
            gymId,
            coachId: fallbackStaff,
            memberId,
            name: wp.name || "خطة التمرين الذكية (AI)",
            goal: (wp.goal || dto.goal) as PrismaTrainingGoal,
            weeks: wp.weeks || 4,
            splitName: wp.splitName || null,
            phase: (wp.phase as PrismaNasmPhase) || null,
            fitnessLevel:
              ((wp.fitnessLevel || dto.fitnessLevel) as PrismaFitnessLevel) ||
              null,
            workoutPlace:
              wp.workoutPlace ||
              (dto.workoutPlace === "HOME" ? "home" : "gym"),
            notes: wp.notes || null,
            isActive: true,
            isTemplate: false,
            tags: ["AI_PLAN", "MEMBER_SELF"],
            days: {
              create: this.buildWorkoutDaysCreateInput(
                wp.days as SaveWorkoutPlanDto["days"],
                muscleGroups
              ),
            },
          },
          include: {
            coach: { select: { id: true, name: true } },
            days: {
              orderBy: { dayIndex: "asc" },
              include: {
                exercises: {
                  orderBy: { orderIndex: "asc" },
                  include: { muscleGroup: true },
                },
              },
            },
          },
        });
      }

      if (aiResponse.nutritionPlan && aiResponse.nutritionPlan.days?.length > 0) {
        const np = aiResponse.nutritionPlan;
        // Only deactivate previous self-generated AI nutrition plans so Coach's PT plan stays accessible too!
        await tx.nutritionPlan.updateMany({
          where: {
            gymId,
            memberId,
            isActive: true,
            isTemplate: false,
            tags: { has: "MEMBER_SELF" },
          },
          data: { isActive: false },
        });
        savedNutrition = await tx.nutritionPlan.create({
          data: {
            gymId,
            coachId: fallbackStaff,
            memberId,
            name: np.name || "خطة التغذية الذكية (AI)",
            goal: (np.goal || dto.goal) as PrismaTrainingGoal,
            dailyCalories: np.dailyCalories || 2000,
            dailyProtein: np.dailyProtein || 140,
            dailyCarbs: np.dailyCarbs || 200,
            dailyFat: np.dailyFat || 65,
            notes: np.notes || null,
            isActive: true,
            isTemplate: false,
            tags: ["AI_PLAN", "MEMBER_SELF"],
            days: {
              create: this.buildNutritionDaysCreateInput(
                np.days as SaveNutritionPlanDto["days"]
              ),
            },
          },
          include: {
            coach: { select: { id: true, name: true } },
            days: {
              orderBy: { dayIndex: "asc" },
              include: {
                meals: {
                  orderBy: { orderIndex: "asc" },
                  include: {
                    foods: { orderBy: { orderIndex: "asc" } },
                  },
                },
              },
            },
          },
        });
      }

      return { savedWorkout, savedNutrition };
    });

    await this.prisma.memberAiUsageLog.create({
      data: {
        gymId,
        memberId,
        action: "GENERATE_PLAN",
        mode: dto.mode,
      },
    });

    let generatedPlanSummary = "نظام التغذية";
    if (saved.savedWorkout && saved.savedNutrition) {
      generatedPlanSummary = "نظام التمرين والتغذية";
    } else if (saved.savedWorkout) {
      generatedPlanSummary = "نظام التمرين";
    }

    await this.notificationsService
      .createNotification({
        gymId,
        recipientType: NotificationRecipientType.MEMBER,
        recipientId: memberId,
        type: "AI_PLAN_GENERATED",
        title: "خطتك الذكية جاهزة ومفعّلة الآن 🤖🔥",
        body: `تم تصميم وتفعيل ${generatedPlanSummary} المخصص لهدفك وأكلاتك المفضلة بنجاح.`,
        dedupeKey: `member-ai-plan:${memberId}:${Date.now()}`,
      })
      .catch((err: unknown) => {
        this.logger.warn(
          `Failed to send AI plan generated notification: ${err instanceof Error ? err.message : String(err)}`
        );
      });

    const nextUsedToday = usedToday + 1;

    return {
      assistantMessage: aiResponse.assistantMessage,
      provider: aiResponse.provider,
      workoutPlan: saved.savedWorkout,
      nutritionPlan: saved.savedNutrition,
      quota: {
        dailyLimit,
        usedToday: nextUsedToday,
        remainingToday:
          dailyLimit > 0 ? Math.max(0, dailyLimit - nextUsedToday) : null,
      },
    };
  }

  /**
   * Free-form AI Coach Chat for subscribed members (shares the same admin-configured daily AI limit).
   */
  async memberAiChat(
    gymId: string,
    memberId: string,
    dto: MemberAiChatDto
  ) {
    const member = await this.prisma.member.findFirst({
      where: { id: memberId, gymId },
      select: { id: true, aiPlanExpiresAt: true },
    });
    if (!member) {
      throw new NotFoundException("العضو غير موجود");
    }

    const now = new Date();
    if (!member.aiPlanExpiresAt || member.aiPlanExpiresAt <= now) {
      throw new ForbiddenException({
        statusCode: 403,
        code: "AI_SUBSCRIPTION_REQUIRED",
        message:
          "يجب تفعيل اشتراك خطط الذكاء الاصطناعي أولاً لاستخدام محادثة المدرب الذكي.",
      });
    }

    const gymAi = await this.prisma.gym.findUnique({
      where: { id: gymId },
      select: { aiPlanDailyLimit: true },
    });
    const dailyLimit = gymAi?.aiPlanDailyLimit ?? 4;
    const startOfToday = new Date(now);
    startOfToday.setHours(0, 0, 0, 0);
    const usedToday = await this.prisma.memberAiUsageLog.count({
      where: {
        gymId,
        memberId,
        createdAt: { gte: startOfToday },
      },
    });

    if (dailyLimit > 0 && usedToday >= dailyLimit) {
      throw new UnprocessableEntityException({
        statusCode: 422,
        code: "AI_DAILY_LIMIT_REACHED",
        message: `لقد وصلت للحد اليومي المسموح لاستخدام الذكاء الاصطناعي (${dailyLimit} رسائل في اليوم). يتجدد رصيدك تلقائياً غداً!`,
      });
    }

    const { reply, provider } = await this.aiCoachingService.answerMemberQuestion(
      gymId,
      memberId,
      dto.message,
      dto.history || []
    );

    await this.prisma.memberAiUsageLog.create({
      data: {
        gymId,
        memberId,
        action: "AI_CHAT",
        mode: "CHAT",
      },
    });

    const nextUsedToday = usedToday + 1;
    return {
      reply,
      provider,
      quota: {
        dailyLimit,
        usedToday: nextUsedToday,
        remainingToday:
          dailyLimit > 0 ? Math.max(0, dailyLimit - nextUsedToday) : null,
      },
    };
  }

  // ---------------------------------------------------------------------------
  // Coach Smart Dashboard Summary (KPIs, Action Radar, Rotation, Shift, Activity)
  // ---------------------------------------------------------------------------

  async getCoachDashboardSummary(
    gymId: string,
    coachId: string
  ): Promise<CoachDashboardSummary> {
    const now = new Date();
    const startOfToday = new Date(now);
    startOfToday.setHours(0, 0, 0, 0);
    const endOfToday = new Date(now);
    endOfToday.setHours(23, 59, 59, 999);
    const todayDow = now.getDay();

    const [
      gym,
      traineeRows,
      activeSubAssignments,
      todaySessionsCount,
      todayClassesCount,
      pendingAssignmentsCount,
      unreadNotificationsCount,
      unreadMessagesCount,
      savedWorkoutTemplatesCount,
      savedNutritionTemplatesCount,
      ptQueue,
      fpQueue,
      todayShifts,
      breaksUsedToday,
    ] = await Promise.all([
      this.prisma.gym.findUnique({
        where: { id: gymId },
        select: { maxCoachBreaksPerDay: true },
      }),
      this.prisma.coachTrainee.findMany({
        where: { gymId, coachId, isActive: true },
        include: {
          member: {
            select: {
              id: true,
              name: true,
              code: true,
              phone: true,
              subscriptions: {
                where: { gymId, status: "ACTIVE" },
                orderBy: { endDate: "desc" },
                include: { plan: { select: { name: true, kind: true } } },
              },
            },
          },
        },
      }),
      this.prisma.coachAssignment.findMany({
        where: {
          coachId,
          toDate: null,
          subscription: { gymId, status: "ACTIVE" },
        },
        include: {
          subscription: {
            include: {
              plan: { select: { name: true, kind: true } },
              member: {
                select: { id: true, name: true, code: true, phone: true },
              },
            },
          },
        },
      }),
      this.prisma.coachSession.count({
        where: {
          gymId,
          coachId,
          startTime: { gte: startOfToday, lte: endOfToday },
          status: { in: ["SCHEDULED", "COMPLETED"] },
        },
      }),
      this.prisma.classSchedule.count({
        where: { gymId, coachId, dayOfWeek: todayDow, isActive: true },
      }),
      this.prisma.fitnessProfileAssignment.count({
        where: { gymId, coachId, status: "PENDING" },
      }),
      this.prisma.notification.count({
        where: {
          gymId,
          recipientType: NotificationRecipientType.STAFF,
          recipientId: coachId,
          readAt: null,
        },
      }),
      this.prisma.chatMessage.count({
        where: {
          gymId,
          senderType: "MEMBER",
          readAt: null,
          conversation: { coachId },
        },
      }),
      this.prisma.workoutPlan.count({
        where: { gymId, coachId, isTemplate: true },
      }),
      this.prisma.nutritionPlan.count({
        where: { gymId, coachId, isTemplate: true },
      }),
      this.prisma.coachRotationQueue.findMany({
        where: { gymId, queueKind: RotationQueueKind.PT },
        orderBy: { position: "asc" },
        select: { coachId: true },
      }),
      this.prisma.coachRotationQueue.findMany({
        where: { gymId, queueKind: RotationQueueKind.FITNESS_PROFILE },
        orderBy: { position: "asc" },
        select: { coachId: true },
      }),
      this.prisma.coachShift.findMany({
        where: { gymId, coachId, dayOfWeek: todayDow, isActive: true },
        orderBy: { startTime: "asc" },
        select: { startTime: true, endTime: true },
      }),
      this.prisma.coachBreak.count({
        where: {
          gymId,
          coachId,
          requestedAt: { gte: startOfToday, lte: endOfToday },
          status: { in: ["PENDING", "ACTIVE", "COMPLETED"] },
        },
      }),
    ]);

    // Merge unique trainees across CoachTrainee + active CoachAssignment
    const memberMap = new Map<
      string,
      {
        memberId: string;
        memberName: string;
        memberCode: string;
        memberPhone: string;
        planName: string | null;
        planKind: string | null;
        sessionsRemaining: number | null;
        daysRemaining: number | null;
      }
    >();

    for (const row of traineeRows) {
      const m = row.member;
      const primarySub =
        m.subscriptions.find((s) => s.plan.kind === "PT") ||
        m.subscriptions.find((s) => s.plan.kind === "CLASS") ||
        m.subscriptions[0] ||
        null;
      let sessionsRem: number | null = null;
      if (primarySub?.totalSessions != null) {
        sessionsRem = Math.max(
          0,
          primarySub.totalSessions - primarySub.usedSessions
        );
      } else if (row.freeSessionsGranted > row.freeSessionsUsed) {
        sessionsRem = row.freeSessionsGranted - row.freeSessionsUsed;
      }
      const daysRem = primarySub?.endDate
        ? Math.max(
            0,
            Math.ceil(
              (new Date(primarySub.endDate).getTime() - now.getTime()) /
                (1000 * 60 * 60 * 24)
            )
          )
        : null;

      memberMap.set(m.id, {
        memberId: m.id,
        memberName: m.name,
        memberCode: m.code,
        memberPhone: m.phone,
        planName: primarySub?.plan.name || null,
        planKind: primarySub?.plan.kind || null,
        sessionsRemaining: sessionsRem,
        daysRemaining: daysRem,
      });
    }

    for (const assign of activeSubAssignments) {
      const sub = assign.subscription;
      const m = sub.member;
      const sessionsRem =
        sub.totalSessions != null
          ? Math.max(0, sub.totalSessions - sub.usedSessions)
          : null;
      const daysRem = sub.endDate
        ? Math.max(
            0,
            Math.ceil(
              (new Date(sub.endDate).getTime() - now.getTime()) /
                (1000 * 60 * 60 * 24)
            )
          )
        : null;
      if (!memberMap.has(m.id) || sub.plan.kind === "PT") {
        memberMap.set(m.id, {
          memberId: m.id,
          memberName: m.name,
          memberCode: m.code,
          memberPhone: m.phone,
          planName: sub.plan.name,
          planKind: sub.plan.kind,
          sessionsRemaining: sessionsRem,
          daysRemaining: daysRem,
        });
      }
    }

    const memberIds = Array.from(memberMap.keys());

    const [activeWorkouts, activeNutritions, recentWorkoutLogs, recentWeightLogs] =
      memberIds.length > 0
        ? await Promise.all([
            this.prisma.workoutPlan.findMany({
              where: {
                gymId,
                memberId: { in: memberIds },
                isActive: true,
                isTemplate: false,
              },
              orderBy: { createdAt: "desc" },
              select: { memberId: true, name: true },
            }),
            this.prisma.nutritionPlan.findMany({
              where: {
                gymId,
                memberId: { in: memberIds },
                isActive: true,
                isTemplate: false,
              },
              orderBy: { createdAt: "desc" },
              select: { memberId: true, name: true },
            }),
            this.prisma.workoutLogSession.findMany({
              where: { gymId, memberId: { in: memberIds } },
              orderBy: { startedAt: "desc" },
              take: 40,
              select: {
                id: true,
                memberId: true,
                dayName: true,
                totalVolume: true,
                startedAt: true,
              },
            }),
            this.prisma.bodyWeightLog.findMany({
              where: { gymId, memberId: { in: memberIds } },
              orderBy: { loggedAt: "desc" },
              take: 40,
              select: {
                id: true,
                memberId: true,
                weight: true,
                pbf: true,
                smm: true,
                loggedAt: true,
              },
            }),
          ])
        : [[], [], [], []];

    const workoutByMember = new Map<string, string>();
    for (const w of activeWorkouts) {
      if (w.memberId && !workoutByMember.has(w.memberId)) {
        workoutByMember.set(w.memberId, w.name);
      }
    }

    const nutritionByMember = new Map<string, string>();
    for (const n of activeNutritions) {
      if (n.memberId && !nutritionByMember.has(n.memberId)) {
        nutritionByMember.set(n.memberId, n.name);
      }
    }

    const lastWorkoutByMember = new Map<string, Date>();
    for (const wl of recentWorkoutLogs) {
      if (!lastWorkoutByMember.has(wl.memberId)) {
        lastWorkoutByMember.set(wl.memberId, new Date(wl.startedAt));
      }
    }

    const lastWeightByMember = new Map<
      string,
      { weight: number; loggedAt: Date }
    >();
    for (const bw of recentWeightLogs) {
      if (!lastWeightByMember.has(bw.memberId)) {
        lastWeightByMember.set(bw.memberId, {
          weight: bw.weight,
          loggedAt: new Date(bw.loggedAt),
        });
      }
    }

    let ptTraineesCount = 0;
    let classTraineesCount = 0;
    let traineesWithoutWorkoutCount = 0;
    let traineesWithoutNutritionCount = 0;
    let expiringSoonCount = 0;
    let lowSessionsCount = 0;
    let inactiveTraineesCount = 0;

    const traineesStatus: CoachDashboardSummary["traineesStatus"] = [];

    for (const m of memberMap.values()) {
      if (m.planKind === "CLASS") classTraineesCount += 1;
      else ptTraineesCount += 1;

      const workoutName = workoutByMember.get(m.memberId) || null;
      const nutritionName = nutritionByMember.get(m.memberId) || null;
      const lastWorkoutDate = lastWorkoutByMember.get(m.memberId) || null;
      const lastWeight = lastWeightByMember.get(m.memberId) || null;

      const daysSinceLastWorkout = lastWorkoutDate
        ? Math.floor(
            (now.getTime() - lastWorkoutDate.getTime()) / (1000 * 60 * 60 * 24)
          )
        : null;

      const reasons: CoachDashboardSummary["traineesStatus"][number]["needsAttentionReasons"] =
        [];

      if (!workoutName) {
        traineesWithoutWorkoutCount += 1;
        reasons.push("NO_WORKOUT");
      }
      if (!nutritionName) {
        traineesWithoutNutritionCount += 1;
        reasons.push("NO_NUTRITION");
      }
      if (m.sessionsRemaining !== null && m.sessionsRemaining <= 2) {
        lowSessionsCount += 1;
        reasons.push("LOW_SESSIONS");
      }
      if (m.daysRemaining !== null && m.daysRemaining <= 5) {
        expiringSoonCount += 1;
        reasons.push("EXPIRING_SOON");
      }
      if (
        workoutName &&
        daysSinceLastWorkout !== null &&
        daysSinceLastWorkout >= 7
      ) {
        inactiveTraineesCount += 1;
        reasons.push("INACTIVE");
      }

      traineesStatus.push({
        ...m,
        hasWorkoutPlan: Boolean(workoutName),
        workoutPlanName: workoutName,
        hasNutritionPlan: Boolean(nutritionName),
        nutritionPlanName: nutritionName,
        lastWorkoutAt: lastWorkoutDate ? lastWorkoutDate.toISOString() : null,
        daysSinceLastWorkout,
        latestWeight: lastWeight ? lastWeight.weight : null,
        latestWeightAt: lastWeight ? lastWeight.loggedAt.toISOString() : null,
        needsAttentionReasons: reasons,
      });
    }

    // Sort trainees needing most urgent attention first
    traineesStatus.sort(
      (a, b) => b.needsAttentionReasons.length - a.needsAttentionReasons.length
    );

    // Recent activity feed across trainees
    const recentActivity: CoachDashboardSummary["recentActivity"] = [
      ...recentWorkoutLogs.slice(0, 8).map((wl) => ({
        id: `wl_${wl.id}`,
        kind: "WORKOUT_LOG" as const,
        memberId: wl.memberId,
        memberName: memberMap.get(wl.memberId)?.memberName || "متدرب",
        title: `أنهى تمرين ${wl.dayName}`,
        subtitle: `إجمالي الحمل: ${Math.round(wl.totalVolume).toLocaleString()} كجم`,
        timestamp: new Date(wl.startedAt).toISOString(),
      })),
      ...recentWeightLogs.slice(0, 8).map((bw) => ({
        id: `bw_${bw.id}`,
        kind: "BODY_WEIGHT" as const,
        memberId: bw.memberId,
        memberName: memberMap.get(bw.memberId)?.memberName || "متدرب",
        title: `سجّل وزنه: ${bw.weight} كجم`,
        subtitle: [
          bw.pbf !== null ? `دهون ${bw.pbf}%` : null,
          bw.smm !== null ? `عضلات ${bw.smm} كجم` : null,
        ]
          .filter(Boolean)
          .join(" · ") || "تحديث وزن دوري",
        timestamp: new Date(bw.loggedAt).toISOString(),
      })),
    ]
      .sort(
        (a, b) =>
          new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime()
      )
      .slice(0, 8);

    // Rotation queue positions
    const ptIdx = ptQueue.findIndex((q) => q.coachId === coachId);
    const fpIdx = fpQueue.findIndex((q) => q.coachId === coachId);

    // Shift status right now
    const nowMinutes = now.getHours() * 60 + now.getMinutes();
    let currentSlot: CoachDashboardSummary["shiftStatus"]["currentSlot"] = null;
    for (const s of todayShifts) {
      const [sh = 0, sm = 0] = s.startTime.split(":").map(Number);
      const [eh = 0, em = 0] = s.endTime.split(":").map(Number);
      const startMin = sh * 60 + sm;
      let endMin = eh * 60 + em;
      if (endMin <= startMin) endMin += 24 * 60;
      const checkNow = nowMinutes < startMin && endMin > 24 * 60 ? nowMinutes + 24 * 60 : nowMinutes;
      if (checkNow >= startMin && checkNow <= endMin) {
        currentSlot = {
          startTime: s.startTime,
          endTime: s.endTime,
          remainingMinutes: Math.max(0, endMin - checkNow),
        };
        break;
      }
    }

    return {
      kpis: {
        activeTraineesCount: memberMap.size,
        ptTraineesCount,
        classTraineesCount,
        todaySessionsCount,
        todayClassesCount,
        pendingAssignmentsCount,
        unreadMessagesCount,
        unreadNotificationsCount,
        savedWorkoutTemplatesCount,
        savedNutritionTemplatesCount,
        traineesWithoutWorkoutCount,
        traineesWithoutNutritionCount,
        expiringSoonCount,
        lowSessionsCount,
        inactiveTraineesCount,
        breaksUsedToday,
        dailyBreakLimit: gym?.maxCoachBreaksPerDay ?? 2,
      },
      rotation: {
        pt:
          ptIdx >= 0
            ? { position: ptIdx + 1, total: ptQueue.length }
            : null,
        fitnessProfile:
          fpIdx >= 0
            ? { position: fpIdx + 1, total: fpQueue.length }
            : null,
      },
      shiftStatus: {
        isOnShiftNow: Boolean(currentSlot),
        todaySlots: todayShifts,
        currentSlot,
      },
      traineesStatus,
      recentActivity,
    };
  }
}
