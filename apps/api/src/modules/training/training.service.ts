import {
  Injectable,
  NotFoundException,
  ForbiddenException,
} from "@nestjs/common";
import { PrismaService } from "../../prisma/prisma.service";
import { NotificationsService } from "../notifications/notifications.service";
import { NotificationRecipientType } from "@gym/db";
import type {
  SaveWorkoutPlanDto,
  SaveNutritionPlanDto,
  LogWorkoutSessionDto,
  LogBodyWeightDto,
  TrainingGoal,
} from "@gym/contracts";
import {
  GOAL_OVERLOAD_PROFILE,
  roundWeightToGymIncrement,
  computeEpley1RM,
} from "./training-rules.constants";

@Injectable()
export class TrainingService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly notificationsService: NotificationsService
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
  // Workout Plans
  // ---------------------------------------------------------------------------

  async saveWorkoutPlan(
    gymId: string,
    coachId: string,
    actorRole: string,
    dto: SaveWorkoutPlanDto
  ) {
    const member = await this.ensureCoachCanAccessMember(
      gymId,
      coachId,
      actorRole,
      dto.memberId
    );

    const created = await this.prisma.$transaction(async (tx) => {
      // Deactivate previous active workout plans for this member
      await tx.workoutPlan.updateMany({
        where: { gymId, memberId: dto.memberId, isActive: true },
        data: { isActive: false },
      });

      return tx.workoutPlan.create({
        data: {
          gymId,
          coachId,
          memberId: dto.memberId,
          name: dto.name,
          goal: dto.goal as any,
          weeks: dto.weeks,
          splitName: dto.splitName || null,
          phase: (dto.phase as any) || null,
          fitnessLevel: (dto.fitnessLevel as any) || null,
          workoutPlace: dto.workoutPlace || "gym",
          notes: dto.notes || null,
          isActive: true,
          days: {
            create: dto.days.map((d, dIdx) => ({
              name: d.name,
              dayIndex: d.dayIndex ?? dIdx,
              targetMuscles: d.targetMuscles || [],
              exercises: {
                create: d.exercises.map((ex, exIdx) => ({
                  orderIndex: ex.orderIndex || exIdx + 1,
                  exerciseName: ex.exerciseName,
                  exerciseNameAr: ex.exerciseNameAr || null,
                  targetMuscle: ex.targetMuscle || null,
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
                  notes: ex.notes || null,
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
              exercises: { orderBy: { orderIndex: "asc" } },
            },
          },
        },
      });
    });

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
      .catch(() => {});

    return created;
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
  // Nutrition Plans
  // ---------------------------------------------------------------------------

  async saveNutritionPlan(
    gymId: string,
    coachId: string,
    actorRole: string,
    dto: SaveNutritionPlanDto
  ) {
    const member = await this.ensureCoachCanAccessMember(
      gymId,
      coachId,
      actorRole,
      dto.memberId
    );

    const created = await this.prisma.$transaction(async (tx) => {
      await tx.nutritionPlan.updateMany({
        where: { gymId, memberId: dto.memberId, isActive: true },
        data: { isActive: false },
      });

      return tx.nutritionPlan.create({
        data: {
          gymId,
          coachId,
          memberId: dto.memberId,
          name: dto.name,
          goal: dto.goal as any,
          weeks: dto.weeks,
          dietType: dto.dietType || "balanced",
          dailyCalories: dto.dailyCalories,
          dailyProtein: dto.dailyProtein,
          dailyCarbs: dto.dailyCarbs,
          dailyFat: dto.dailyFat,
          notes: dto.notes || null,
          isActive: true,
          days: {
            create: dto.days.map((d, dIdx) => ({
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
                include: {
                  foods: { orderBy: { orderIndex: "asc" } },
                },
              },
            },
          },
        },
      });
    });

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
      .catch(() => {});

    return created;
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
        .catch(() => {});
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
        .catch(() => {});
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

    const [workoutPlan, nutritionPlan, workoutLogs, bodyWeightLogs] =
      await Promise.all([
        this.prisma.workoutPlan.findFirst({
          where: { gymId, memberId, isActive: true },
          orderBy: { createdAt: "desc" },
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
        this.prisma.nutritionPlan.findFirst({
          where: { gymId, memberId, isActive: true },
          orderBy: { createdAt: "desc" },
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
      ]);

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
        if (!ex.sets.length) continue;
        const key = ex.exerciseName.trim().toLowerCase();
        let volume = 0;
        let bestSet = ex.sets[0]!;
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
    const exerciseProgress: Record<string, any> = {};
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
      const latest = hist[0]!;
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
        const cur = hist[i]!;
        const old = hist[i + 1]!;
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
    let weightSummary: any = null;
    if (chronoWeights.length >= 1) {
      const first = chronoWeights[0]!;
      const last = chronoWeights[chronoWeights.length - 1]!;
      weightSummary = {
        startWeight: first.weight,
        currentWeight: last.weight,
        weightChange: Math.round((last.weight - first.weight) * 10) / 10,
        smmChange:
          last.smm !== null && first.smm !== null
            ? Math.round((last.smm - first.smm) * 10) / 10
            : null,
        pbfChange:
          last.pbf !== null && first.pbf !== null
            ? Math.round((last.pbf - first.pbf) * 10) / 10
            : null,
        logsCount: chronoWeights.length,
      };
    }

    return {
      workoutPlan,
      nutritionPlan,
      workoutLogs,
      exerciseProgress,
      bodyWeightLogs,
      weightSummary,
    };
  }
}
