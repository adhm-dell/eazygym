import {
  Injectable,
  NotFoundException,
  BadRequestException,
  UnprocessableEntityException,
  forwardRef,
  Inject,
} from "@nestjs/common";
import { PrismaService } from "../../prisma/prisma.service";
import { AuditService } from "../audit/audit.service";
import { CommissionsService } from "../commissions/commissions.service";
import { InvoicesService } from "../invoices/invoices.service";
import {
  activationDecision,
  isOverdue,
  canFreeze,
  settleFreeze,
  endDateAfterFreeze,
  splitOnTransfer,
  buildMilestones,
  moveToBack,
  toMinor,
  type HeldMilestone,
  type AccessSubscription,
} from "@gym/domain";
import { decimalToPiasters, piastersToDecimal, NotificationRecipientType } from "@gym/db";
import type {
  FreezeSubscriptionDto,
  UnfreezeSubscriptionDto,
  CancelSubscriptionDto,
  ChangeCoachDto,
  ChangeClassSlotDto,
  LogPtSessionDto,
} from "@gym/contracts";
import { FitnessProfilesService } from "../coach-ops/fitness-profiles.service";
import { RealtimeGateway } from "../realtime/realtime.gateway";

@Injectable()
export class SubscriptionsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
    private readonly commissionsService: CommissionsService,
    @Inject(forwardRef(() => InvoicesService))
    private readonly invoicesService: InvoicesService,
    @Inject(forwardRef(() => FitnessProfilesService))
    private readonly fitnessProfilesService: FitnessProfilesService,
    private readonly realtimeGateway: RealtimeGateway,
  ) {}

  /**
   * Resolves the renewal bucket for a plan/subscription:
   * - GYM: pure gym floor plans
   * - PREMIUM: Gym + PT bundles (kind === "PT" && grantsFloorAccess === true)
   * - PT: pure personal training plans (kind === "PT" && grantsFloorAccess === false)
   * - CLASS: group class plans
   */
  private getRenewalBucket(plan: {
    kind: string;
    grantsFloorAccess?: boolean | null;
  }): "GYM" | "PREMIUM" | "PT" | "CLASS" {
    if (plan.kind === "GYM") return "GYM";
    if (plan.kind === "PT") {
      return plan.grantsFloorAccess ? "PREMIUM" : "PT";
    }
    return "CLASS";
  }

  /**
   * Finds the latest active/queued subscription in the same renewal bucket
   * whose endDate is strictly after `referenceStart` and whose sessions are not exhausted.
   */
  private async findLatestChainableSubscription(
    tx: any,
    params: {
      gymId: string;
      memberId: string;
      plan: {
        kind: string;
        grantsFloorAccess?: boolean | null;
        classScheduleId?: string | null;
      };
      classSlotIds?: string[];
      referenceStart: Date;
      excludeSubscriptionId?: string;
    },
  ) {
    const bucket = this.getRenewalBucket(params.plan);
    const effectiveClassSlotIds = params.plan.classScheduleId
      ? [params.plan.classScheduleId]
      : params.classSlotIds?.length
        ? params.classSlotIds
        : [];

    const where: any = {
      gymId: params.gymId,
      memberId: params.memberId,
      status: { notIn: ["CANCELLED", "EXPIRED"] },
      endDate: { gt: params.referenceStart },
    };

    if (params.excludeSubscriptionId) {
      where.id = { not: params.excludeSubscriptionId };
    }

    if (bucket === "GYM") {
      where.kind = "GYM";
    } else if (bucket === "PREMIUM") {
      where.kind = "PT";
      where.plan = { grantsFloorAccess: true };
    } else if (bucket === "PT") {
      where.kind = "PT";
      where.plan = { grantsFloorAccess: false };
    } else {
      where.kind = "CLASS";
      if (effectiveClassSlotIds.length > 0) {
        where.classSlots = {
          some: { classScheduleId: { in: effectiveClassSlotIds } },
        };
      }
    }

    const candidates = await tx.subscription.findMany({
      where,
      include: {
        plan: { select: { id: true, name: true, kind: true, grantsFloorAccess: true } },
        classSlots: { select: { classScheduleId: true } },
      },
      orderBy: { endDate: "desc" },
    });

    // Exclude subscriptions whose sessions have ALREADY been 100% depleted
    // (e.g. a PT pack where all 12/12 sessions were used early before endDate)
    const validCandidates = candidates.filter(
      (c: any) => c.totalSessions === null || c.usedSessions < c.totalSessions,
    );

    return {
      bucket,
      latest: validCandidates[0] || null,
    };
  }

  /**
   * Public preview helper for POS / Quick Subscribe / Quick Renew UIs
   * so staff immediately see if purchasing a plan triggers automatic Early Renewal chaining.
   */
  async previewEarlyRenewal(
    gymId: string,
    memberId: string,
    planId: string,
    classSlotId?: string,
    requestedStartStr?: string,
  ) {
    const plan = await this.prisma.plan.findFirst({
      where: { id: planId, gymId },
    });
    if (!plan) {
      throw new NotFoundException({
        statusCode: 404,
        code: "PLAN_NOT_FOUND",
        message: "الباقة غير موجودة",
      });
    }

    const now = new Date();
    const referenceStart = requestedStartStr ? new Date(requestedStartStr) : now;
    const { bucket, latest } = await this.findLatestChainableSubscription(
      this.prisma,
      {
        gymId,
        memberId,
        plan,
        classSlotIds: classSlotId ? [classSlotId] : undefined,
        referenceStart,
      },
    );

    const isEarlyRenewal = Boolean(latest);
    const effectiveStartDate = latest
      ? new Date(latest.endDate.getTime() + 1000)
      : referenceStart;
    const effectiveEndDate = new Date(
      effectiveStartDate.getTime() + plan.durationDays * 86400000,
    );

    return {
      isEarlyRenewal,
      bucket,
      durationDays: plan.durationDays,
      effectiveStartDate: effectiveStartDate.toISOString(),
      effectiveEndDate: effectiveEndDate.toISOString(),
      existingSubscription: latest
        ? {
            id: latest.id,
            planName: latest.plan?.name || latest.kind,
            status: latest.status,
            startDate: latest.startDate.toISOString(),
            endDate: latest.endDate.toISOString(),
            daysLeft: Math.max(
              0,
              Math.ceil((latest.endDate.getTime() - now.getTime()) / 86400000),
            ),
            sessionsLeft:
              latest.totalSessions !== null
                ? Math.max(0, latest.totalSessions - latest.usedSessions)
                : null,
          }
        : null,
    };
  }

  /**
   * Helper called inside invoice creation transaction to create a subscription row from a cart item.
   */
  async createFromItem(
    tx: any,
    params: {
      gymId: string;
      invoiceId: string;
      invoiceItemId: string;
      memberId: string;
      plan: any;
      netPricePiasters: number;
      allocatedCollectedPiasters: number;
      options?: {
        startDate?: string;
        coachId?: string;
        classSlotIds?: string[];
        freezeMaxCount?: number;
        freezeMaxTotalDays?: number;
        bundleId?: string;
        skipFitnessRotation?: boolean;
        countInRotation?: boolean;
        overrideReason?: string | null;
      };
      createdById: string;
      now?: Date;
    },
  ) {
    const now = params.now || new Date();
    const gym = await tx.gym.findUnique({ where: { id: params.gymId } });

    let requestedStart = params.options?.startDate
      ? new Date(params.options.startDate)
      : new Date(now);

    // Automatic Early Renewal Chaining across all 4 types (GYM, PREMIUM, PT, CLASS):
    // If the member already has an active/scheduled non-depleted subscription in the same bucket
    // whose endDate is later than requestedStart, chain immediately after its endDate.
    const { latest: latestChainable } = await this.findLatestChainableSubscription(
      tx,
      {
        gymId: params.gymId,
        memberId: params.memberId,
        plan: params.plan,
        classSlotIds: params.options?.classSlotIds,
        referenceStart: requestedStart,
      },
    );

    const isEarlyRenewal = Boolean(latestChainable);
    if (latestChainable) {
      requestedStart = new Date(latestChainable.endDate.getTime() + 1000);
    }

    const durationDays = params.plan.durationDays;
    const endDate = new Date(
      requestedStart.getTime() + durationDays * 86400000,
    );
    const originalEndDate = new Date(endDate);

    const minUpfrontPercent =
      params.plan.minUpfrontPercent !== null
        ? Number(params.plan.minUpfrontPercent)
        : Number(gym.defaultMinUpfrontPercent);

    const dueAfterDays =
      params.plan.dueAfterDays !== null
        ? params.plan.dueAfterDays
        : gym.defaultDueAfterDays;

    const dueAfterPercent =
      params.plan.dueAfterPercent !== null
        ? Number(params.plan.dueAfterPercent)
        : gym.defaultDueAfterPercent !== null
          ? Number(gym.defaultDueAfterPercent)
          : null;

    const activation = activationDecision({
      total: params.netPricePiasters,
      collected: params.allocatedCollectedPiasters,
      minUpfrontPercent,
    });

    const status = activation.canActivate ? "ACTIVE" : "PENDING_PAYMENT";
    const activatedAt = activation.canActivate ? now : null;

    const freezeMaxCount =
      params.options?.freezeMaxCount !== undefined
        ? params.options.freezeMaxCount
        : params.plan.freezeMaxCount;

    const freezeMaxTotalDays =
      params.options?.freezeMaxTotalDays !== undefined
        ? params.options.freezeMaxTotalDays
        : params.plan.freezeMaxTotalDays;

    // Snapshot PT commissionable base for Premium/Bundle (Gym + PT) plans.
    // Example: Bundle price = 1500 EGP (Gym 400 + PT 1100) -> commissionBasePrice = 1100 EGP.
    // Scales proportionally if an extra invoice-level discount reduces netPricePiasters below plan.price.
    let commissionBasePiasters: number | null = null;
    if (
      params.plan.commissionBasePrice !== null &&
      params.plan.commissionBasePrice !== undefined
    ) {
      const planPricePiasters = decimalToPiasters(params.plan.price);
      const planCommBasePiasters = decimalToPiasters(
        params.plan.commissionBasePrice,
      );
      if (
        planPricePiasters > 0 &&
        params.netPricePiasters !== planPricePiasters
      ) {
        commissionBasePiasters = Math.min(
          params.netPricePiasters,
          Math.max(
            0,
            Math.round(
              (planCommBasePiasters / planPricePiasters) *
                params.netPricePiasters,
            ),
          ),
        );
      } else {
        commissionBasePiasters = Math.min(
          params.netPricePiasters,
          Math.max(0, planCommBasePiasters),
        );
      }
    }

    const sub = await tx.subscription.create({
      data: {
        gymId: params.gymId,
        memberId: params.memberId,
        planId: params.plan.id,
        invoiceItemId: params.invoiceItemId,
        bundleId: params.options?.bundleId || null,
        kind: params.plan.kind,
        status,
        price: piastersToDecimal(params.netPricePiasters),
        commissionBasePrice:
          commissionBasePiasters !== null
            ? piastersToDecimal(commissionBasePiasters)
            : null,
        durationDays,
        startDate: requestedStart,
        endDate,
        originalEndDate,
        activatedAt,
        totalSessions: params.plan.totalSessions,
        usedSessions: 0,
        freezeMaxCount,
        freezeMaxTotalDays,
        freezeUsedCount: 0,
        freezeUsedDays: 0,
        minUpfrontPercent,
        dueAfterDays,
        dueAfterPercent,
        commissionMilestones: params.plan.commissionMilestones,
        maxInvitations: params.plan.maxInvitations,
        usedInvitations: 0,
        freePtSessions: params.plan.freePtSessions,
        createdById: params.createdById,
      },
    });

    let resolvedPtCoachId: string | null = null;

    // PT & Premium/Bundle Coach assignment (Auto-Rotation, Manual Override inside Rotation, or Outside Rotation)
    if (params.plan.kind === "PT") {
      let targetCoachId = params.options?.coachId;
      let assignedViaRotation = false;
      let isRotationOverride = false;
      let suggestedRotationCoach: { id: string; name: string } | null = null;

      // Always inspect current PT rotation leader when recording an override so AuditLog captures who was skipped
      if (
        !targetCoachId ||
        targetCoachId === "AUTO" ||
        targetCoachId === "ROTATION"
      ) {
        const suggestion = await this.fitnessProfilesService.suggestCoachForPt(
          params.gymId,
          params.memberId,
          tx,
        );
        if (suggestion?.recommendedCoach?.id) {
          targetCoachId = suggestion.recommendedCoach.id;
          assignedViaRotation = true;
          suggestedRotationCoach = {
            id: suggestion.recommendedCoach.id,
            name: suggestion.recommendedCoach.name,
          };
        }
      } else if (params.options?.countInRotation) {
        assignedViaRotation = true;
        isRotationOverride = true;
        const suggestion = await this.fitnessProfilesService.suggestCoachForPt(
          params.gymId,
          params.memberId,
          tx,
        );
        if (suggestion?.recommendedCoach?.id) {
          suggestedRotationCoach = {
            id: suggestion.recommendedCoach.id,
            name: suggestion.recommendedCoach.name,
          };
        }
      }

      if (targetCoachId) {
        resolvedPtCoachId = targetCoachId;

        let assignmentReason = "MANUAL_ASSIGNMENT";
        if (isRotationOverride) {
          assignmentReason = "ROTATION_OVERRIDE";
        } else if (assignedViaRotation) {
          assignmentReason = "AUTO_ROTATION";
        }

        await tx.coachAssignment.create({
          data: {
            subscriptionId: sub.id,
            coachId: targetCoachId,
            fromDate: requestedStart,
            toDate: null,
            reason: assignmentReason,
          },
        });

        await tx.coachTrainee.upsert({
          where: {
            gymId_coachId_memberId: {
              gymId: params.gymId,
              coachId: targetCoachId,
              memberId: params.memberId,
            },
          },
          update: { isActive: true },
          create: {
            gymId: params.gymId,
            coachId: targetCoachId,
            memberId: params.memberId,
            isActive: true,
            freeSessionsGranted: params.plan.freePtSessions || 0,
          },
        });

        // Generate commission milestones using commissionBasePrice when configured (Bundle/Premium)
        const milestoneBaseDecimal =
          commissionBasePiasters !== null
            ? piastersToDecimal(commissionBasePiasters)
            : sub.price;

        if (
          params.plan.commissionable !== false &&
          Number(milestoneBaseDecimal) > 0
        ) {
          await this.commissionsService.generateMilestones(
            tx,
            params.gymId,
            {
              id: sub.id,
              price: milestoneBaseDecimal,
              commissionMilestones: sub.commissionMilestones || 1,
              startDate: sub.startDate,
              durationDays: sub.durationDays,
            },
            targetCoachId,
          );
        }

        // If counted in rotation (Auto OR Manual Override inside Rotation), move the coach to the back of the DEDICATED PT queue only!
        // Never touches the FITNESS_PROFILE queue.
        if (assignedViaRotation) {
          const activeCoaches = await tx.staff.findMany({
            where: { gymId: params.gymId, role: "COACH", isActive: true },
            select: { id: true },
          });
          const queueEntries = await tx.coachRotationQueue.findMany({
            where: { gymId: params.gymId, queueKind: "PT" },
            orderBy: { position: "asc" },
          });
          const queue = queueEntries.map((q: any) => ({
            coachId: q.coachId,
            position: q.position,
          }));
          const existingIds = new Set(queue.map((q: any) => q.coachId));
          let maxPos =
            queue.length > 0
              ? Math.max(...queue.map((q: any) => q.position))
              : -1;
          for (const c of activeCoaches) {
            if (!existingIds.has(c.id)) {
              maxPos += 1;
              queue.push({ coachId: c.id, position: maxPos });
            }
          }
          const updatedQueue = moveToBack(queue, targetCoachId);
          for (const q of updatedQueue) {
            await tx.coachRotationQueue.upsert({
              where: {
                gymId_coachId_queueKind: {
                  gymId: params.gymId,
                  coachId: q.coachId,
                  queueKind: "PT",
                },
              },
              create: {
                gymId: params.gymId,
                coachId: q.coachId,
                queueKind: "PT",
                position: q.position,
              },
              update: { position: q.position },
            });
          }
        }

        // Send notification to the coach about the PT / Bundle assignment
        const [member, chosenCoach] = await Promise.all([
          tx.member.findUnique({
            where: { id: params.memberId },
            select: { name: true, code: true },
          }),
          tx.staff.findUnique({
            where: { id: targetCoachId },
            select: { name: true },
          }),
        ]);
        let ptNotifTitle = "مشترك خاص جديد (PT) معك 💪";
        let ptNotifBody = `اشترك العضو ${member?.name || ""} معك في باقة التدريب الخاص (${params.plan.name}) — خارج الروتيشن.`;
        if (isRotationOverride) {
          ptNotifTitle = "مشترك خاص جديد (PT — روتيشن يدوي) 🎯";
          ptNotifBody = `تم إسناد العضو ${member?.name || ""} لك في اشتراك تدريب خاص (${params.plan.name}) بتعيين يدوي محسوب ضمن دور روتيشن البرايفت.`;
        } else if (assignedViaRotation) {
          ptNotifTitle = "مشترك خاص جديد (PT) بالدور 🔥";
          ptNotifBody = `تم إسناد العضو ${member?.name || ""} لك في اشتراك تدريب خاص (${params.plan.name}) بنظام روتيشن البرايفت.`;
        }

        // Record AuditLog for Rotation Override or Manual Non-Rotation PT assignment
        if (isRotationOverride || !assignedViaRotation) {
          await tx.auditLog.create({
            data: {
              gymId: params.gymId,
              actorId: params.createdById,
              action: isRotationOverride
                ? "ROTATION_OVERRIDE_PT"
                : "MANUAL_COACH_ASSIGNED_PT",
              entityType: "Subscription",
              entityId: sub.id,
              before: suggestedRotationCoach
                ? {
                    queueLeaderCoachId: suggestedRotationCoach.id,
                    queueLeaderCoachName: suggestedRotationCoach.name,
                  }
                : undefined,
              after: {
                memberId: params.memberId,
                memberName: member?.name || null,
                memberCode: member?.code || null,
                planName: params.plan.name,
                assignedCoachId: targetCoachId,
                assignedCoachName: chosenCoach?.name || null,
                queueKind: "PT",
                countInRotation: isRotationOverride,
                overrideReason: params.options?.overrideReason?.trim() || null,
              },
            },
          });
        }

        const ptNotif = await tx.notification.create({
          data: {
            gymId: params.gymId,
            recipientType: "STAFF",
            recipientId: targetCoachId,
            type: "NEW_MEMBER_ASSIGNMENT",
            title: ptNotifTitle,
            body: ptNotifBody,
            dedupeKey: `pt-assign:${sub.id}:${targetCoachId}`,
          },
        });

        setTimeout(() => {
          this.realtimeGateway.emitNotification(
            params.gymId,
            NotificationRecipientType.STAFF,
            targetCoachId,
            {
              id: ptNotif.id,
              type: ptNotif.type,
              title: ptNotif.title,
              body: ptNotif.body,
              createdAt: ptNotif.createdAt.toISOString(),
              isRead: false,
            },
          );
          this.realtimeGateway.emitCoachUpdate(params.gymId, targetCoachId, {
            reason: assignedViaRotation
              ? "PT_ROTATION_ASSIGNED"
              : "PT_MANUAL_SUBSCRIPTION",
            scopes: ["dashboard", "trainees", "commission", "notifications"],
            memberId: params.memberId,
            title: ptNotifTitle,
            body: ptNotifBody,
          });
          this.realtimeGateway.emitMemberUpdate(params.gymId, params.memberId, {
            reason: "PT_SUBSCRIPTION_CREATED",
            scopes: ["subscriptions", "dashboard", "program"],
          });
          this.realtimeGateway.emitStaffUpdate(params.gymId, {
            reason: "PT_SUBSCRIPTION_CREATED",
            scopes: ["coach-ops", "subscriptions", "dashboard"],
            memberId: params.memberId,
            coachId: targetCoachId,
          });
        }, 180);
      }
    }

    // CLASS Slots assignment + link class subscriber to ClassSchedule coach & generate Class commission entries
    // If the plan is explicitly bound to a specific ClassSchedule, enforce that link automatically.
    const effectiveClassSlots = (params.plan as any).classScheduleId
      ? [(params.plan as any).classScheduleId]
      : params.options?.classSlotIds?.length
        ? params.options.classSlotIds
        : [];

    if (params.plan.kind === "CLASS" && effectiveClassSlots.length) {
      const uniqueSlotIds: string[] = Array.from(new Set(effectiveClassSlots));
      for (const slotId of uniqueSlotIds) {
        await tx.subscriptionClassSlot.create({
          data: {
            subscriptionId: sub.id,
            classScheduleId: slotId,
          },
        });
      }

      const linkedSchedules = await tx.classSchedule.findMany({
        where: { id: { in: uniqueSlotIds }, gymId: params.gymId },
        select: { id: true, coachId: true },
      });

      const coachShares =
        this.commissionsService.computeClassCoachShares(linkedSchedules);
      if (coachShares.length > 0) {
        const primaryClassCoachId = coachShares[0]!.coachId;
        resolvedPtCoachId = primaryClassCoachId;

        await tx.coachAssignment.create({
          data: {
            subscriptionId: sub.id,
            coachId: primaryClassCoachId,
            fromDate: requestedStart,
            toDate: null,
            reason: "CLASS_INSTRUCTOR",
          },
        });

        for (const share of coachShares) {
          await tx.coachTrainee.upsert({
            where: {
              gymId_coachId_memberId: {
                gymId: params.gymId,
                coachId: share.coachId,
                memberId: params.memberId,
              },
            },
            update: { isActive: true },
            create: {
              gymId: params.gymId,
              coachId: share.coachId,
              memberId: params.memberId,
              isActive: true,
              freeSessionsGranted: 0,
            },
          });
        }

        if (Number(sub.price) > 0) {
          await this.commissionsService.generateClassMilestones(
            tx,
            params.gymId,
            {
              id: sub.id,
              price: sub.price,
              commissionMilestones: sub.commissionMilestones || 1,
              startDate: sub.startDate,
              durationDays: sub.durationDays,
            },
            coachShares,
          );
        }

        const classMember = await tx.member.findUnique({
          where: { id: params.memberId },
          select: { name: true },
        });
        for (const share of coachShares) {
          const clsNotif = await tx.notification.create({
            data: {
              gymId: params.gymId,
              recipientType: "STAFF",
              recipientId: share.coachId,
              type: "NEW_CLASS_SUBSCRIBER",
              title: "مشترك جديد في الكلاس الجماعي 🎯",
              body: `اشترك العضو ${classMember?.name || ""} في حصتك (${params.plan.name}).`,
              dedupeKey: `class-assign:${sub.id}:${share.coachId}`,
            },
          });
          setTimeout(() => {
            this.realtimeGateway.emitNotification(
              params.gymId,
              NotificationRecipientType.STAFF,
              share.coachId,
              {
                id: clsNotif.id,
                type: clsNotif.type,
                title: clsNotif.title,
                body: clsNotif.body,
                createdAt: clsNotif.createdAt.toISOString(),
                isRead: false,
              },
            );
            this.realtimeGateway.emitCoachUpdate(params.gymId, share.coachId, {
              reason: "CLASS_SUBSCRIPTION_CREATED",
              scopes: ["dashboard", "trainees", "commission", "notifications"],
              memberId: params.memberId,
              title: clsNotif.title,
              body: clsNotif.body,
            });
          }, 180);
        }
        setTimeout(() => {
          this.realtimeGateway.emitMemberUpdate(params.gymId, params.memberId, {
            reason: "CLASS_SUBSCRIPTION_CREATED",
            scopes: ["subscriptions", "dashboard"],
          });
        }, 180);
      }
    }

    // First-time subscription: trigger fitness profile & coach rotation (ONLY for GYM plans!)
    // Rotation applies strictly to GYM plans. PT has its own assigned coach, and CLASS has dedicated schedule instructors.
    // Also, if the member already had subscriptions before this one, do not re-create profile or re-trigger rotation.
    let existingProfile: any = null;
    let rotationResult: any = null;

    if (params.plan.kind === "GYM" && !params.options?.skipFitnessRotation) {
      const priorSubsCount = await tx.subscription.count({
        where: { memberId: params.memberId, id: { not: sub.id } },
      });

      existingProfile = await tx.fitnessProfile.findUnique({
        where: { memberId: params.memberId },
      });

      const memberDeclinedCoach =
        Boolean(existingProfile?.notes?.includes("[NO_COACH]")) ||
        Boolean(existingProfile?.notes?.includes("لا يرغب في كابتن")) ||
        Boolean(existingProfile?.notes?.includes("لا يرغب في مدرب"));

      if (memberDeclinedCoach) {
        // Member explicitly declined/skipped coach assignment. Do not trigger rotation!
        if (existingProfile && !existingProfile.createdBySubscriptionId) {
          existingProfile = await tx.fitnessProfile.update({
            where: { id: existingProfile.id },
            data: { createdBySubscriptionId: sub.id },
          });
        }
        rotationResult = null;
      } else if (!existingProfile && priorSubsCount === 0) {
        const member = await tx.member.findUnique({
          where: { id: params.memberId },
          select: { name: true },
        });
        const fitRes = await this.fitnessProfilesService.createIfFirst(
          params.gymId,
          params.memberId,
          sub.id,
          tx,
          {
            memberName: member?.name,
            planName: params.plan.name,
          },
          params.now,
        );
        rotationResult = fitRes.rotation;
      } else if (existingProfile) {
        // Profile exists (e.g. created during intake dialog right before invoice checkout)
        if (!existingProfile.createdBySubscriptionId) {
          existingProfile = await tx.fitnessProfile.update({
            where: { id: existingProfile.id },
            data: { createdBySubscriptionId: sub.id },
          });
        }
        const existingAssignment = await tx.fitnessProfileAssignment.findFirst({
          where: { profileId: existingProfile.id },
        });
        if (!existingAssignment && priorSubsCount === 0) {
          const member = await tx.member.findUnique({
            where: { id: params.memberId },
            select: { name: true },
          });
          const rot = await this.fitnessProfilesService.triggerRotation(
            params.gymId,
            existingProfile.id,
            params.now,
            tx,
            {
              memberName: member?.name,
              planName: params.plan.name,
            },
          );
          rotationResult = rot;
        }
      }
    }

    (sub as any).rotation = rotationResult;
    (sub as any).resolvedCoachId = resolvedPtCoachId;
    (sub as any).commissionBasePiasters = commissionBasePiasters;
    (sub as any).isEarlyRenewal = isEarlyRenewal;

    return sub;
  }

  /**
   * Recomputes subscription statuses from current facts in DB.
   */
  async recompute(tx: any, subscriptionIds: string[], now: Date = new Date()) {
    if (subscriptionIds.length === 0) return;

    const subs = await tx.subscription.findMany({
      where: { id: { in: subscriptionIds } },
      include: {
        freezes: { where: { endedAt: null } },
        invoiceItem: {
          include: { allocations: true },
        },
      },
    });

    for (const s of subs) {
      if (s.status === "CANCELLED" || s.cancelledAt) {
        continue;
      }

      const totalAmount = decimalToPiasters(s.price);
      const collected = (s.invoiceItem?.allocations || []).reduce(
        (sum: number, alloc: any) => sum + decimalToPiasters(alloc.amount),
        0,
      );

      const hasActiveFreeze = s.freezes.length > 0;
      const minUpfront = Number(s.minUpfrontPercent);
      const activation = activationDecision({
        total: totalAmount,
        collected,
        minUpfrontPercent: minUpfront,
      });

      let nextStatus = s.status;

      if (!activation.canActivate) {
        nextStatus = "PENDING_PAYMENT";
      } else if (hasActiveFreeze) {
        nextStatus = "FROZEN";
      } else if (now.getTime() > s.endDate.getTime()) {
        nextStatus = "EXPIRED";
      } else {
        const overdue = isOverdue({
          total: totalAmount,
          collected,
          startDate: s.startDate,
          durationDays: s.durationDays,
          now,
          dueAfterDays: s.dueAfterDays,
          dueAfterPercent: s.dueAfterPercent
            ? Number(s.dueAfterPercent)
            : undefined,
        });

        if (overdue) {
          nextStatus = "SUSPENDED_UNPAID";
        } else {
          nextStatus = "ACTIVE";
        }
      }

      if (nextStatus !== s.status) {
        await tx.subscription.update({
          where: { id: s.id },
          data: {
            status: nextStatus,
            activatedAt:
              nextStatus === "ACTIVE" && !s.activatedAt ? now : s.activatedAt,
          },
        });
      }
    }
  }

  async list(gymId: string, filters: any = {}) {
    const where: any = { gymId };
    if (filters.status && filters.status !== "ALL" && filters.status !== "UPCOMING")
      where.status = filters.status;
    if (filters.status === "UPCOMING") {
      where.status = "ACTIVE";
      where.startDate = { gt: new Date() };
    }
    if (filters.kind && filters.kind !== "ALL") {
      if (filters.kind === "PREMIUM") {
        where.kind = "PT";
        where.plan = { grantsFloorAccess: true };
      } else if (filters.kind === "PT") {
        where.kind = "PT";
        where.plan = { grantsFloorAccess: false };
      } else {
        where.kind = filters.kind;
      }
    }
    if (filters.planId && filters.planId !== "ALL")
      where.planId = filters.planId;
    if (filters.memberId) where.memberId = filters.memberId;
    if (filters.coachId && filters.coachId !== "ALL") {
      where.OR = [
        {
          assignments: {
            some: { coachId: filters.coachId, toDate: null },
          },
        },
        {
          classSlots: {
            some: { classSchedule: { coachId: filters.coachId } },
          },
        },
      ];
    }
    if (filters.startDate) {
      where.startDate = { gte: new Date(filters.startDate) };
    }
    if (filters.endDate) {
      where.endDate = { lte: new Date(filters.endDate) };
    }
    if (filters.search && filters.search.trim()) {
      const q = filters.search.trim();
      where.member = {
        OR: [
          { name: { contains: q, mode: "insensitive" } },
          { phone: { contains: q } },
          { code: { contains: q } },
        ],
      };
    }

    const items = await this.prisma.subscription.findMany({
      where,
      orderBy: { createdAt: "desc" },
      include: {
        member: {
          select: {
            id: true,
            name: true,
            phone: true,
            code: true,
            isBlocked: true,
            blockedReason: true,
          },
        },
        plan: {
          select: {
            id: true,
            name: true,
            kind: true,
            grantsFloorAccess: true,
            dueAfterDays: true,
            dueAfterPercent: true,
            freezeMaxCount: true,
            freezeMaxTotalDays: true,
          },
        },
        assignments: {
          where: { toDate: null },
          include: { coach: { select: { id: true, name: true } } },
        },
        classSlots: {
          include: {
            classSchedule: {
              select: {
                id: true,
                name: true,
                dayOfWeek: true,
                startTime: true,
                endTime: true,
                coach: { select: { id: true, name: true } },
              },
            },
          },
        },
        invoiceItem: {
          include: {
            allocations: true,
            invoice: {
              include: {
                payments: true,
                items: true,
              },
            },
          },
        },
        freezes: true,
      },
    });

    const now = new Date();
    const mapped = items.map((s) => {
      const totalAmount = decimalToPiasters(s.price);
      let collected = (s.invoiceItem?.allocations || []).reduce(
        (sum, a) => sum + decimalToPiasters(a.amount),
        0,
      );
      if (collected === 0 && s.invoiceItem?.invoice?.payments?.length) {
        const invPayments = s.invoiceItem.invoice.payments.reduce(
          (sum, p) => sum + decimalToPiasters(p.amount),
          0,
        );
        const invItems = s.invoiceItem.invoice.items || [];
        if (invItems.length <= 1) {
          collected = Math.min(totalAmount, invPayments);
        } else {
          const invTotal = s.invoiceItem.invoice.total
            ? decimalToPiasters(s.invoiceItem.invoice.total)
            : 1;
          collected = Math.min(
            totalAmount,
            Math.round((totalAmount / invTotal) * invPayments),
          );
        }
      }
      const isCancelledOrVoid =
        s.status === "CANCELLED" || s.invoiceItem?.invoice?.status === "VOID";
      const remaining = isCancelledOrVoid
        ? 0
        : Math.max(0, totalAmount - collected);
      const isUpcoming =
        s.status === "ACTIVE" && s.startDate.getTime() > now.getTime();
      const startsInDays = isUpcoming
        ? Math.max(1, Math.ceil((s.startDate.getTime() - now.getTime()) / 86400000))
        : 0;
      const daysLeft = isUpcoming
        ? s.durationDays
        : Math.max(
            0,
            Math.ceil((s.endDate.getTime() - now.getTime()) / 86400000),
          );

      const isFrozen = (s.freezes || []).some(
        (f) => !f.endedAt && f.startedAt <= now,
      );

      const overdueVal = isOverdue({
        total: totalAmount,
        collected,
        startDate: s.startDate,
        durationDays: s.durationDays,
        now,
        dueAfterDays:
          s.dueAfterDays !== null && s.dueAfterDays !== undefined
            ? s.dueAfterDays
            : (s.plan.dueAfterDays ?? undefined),
        dueAfterPercent: s.dueAfterPercent
          ? Number(s.dueAfterPercent)
          : s.plan.dueAfterPercent
            ? Number(s.plan.dueAfterPercent)
            : undefined,
      });

      // Matches scan access rule for PAYMENT_OVERDUE: active, not frozen, currently between start and end dates
      const isSubOverdue =
        s.status === "SUSPENDED_UNPAID" ||
        (overdueVal &&
          s.status === "ACTIVE" &&
          now >= s.startDate &&
          now <= s.endDate &&
          !isFrozen);

      const invoiceDetail = s.invoiceItem?.invoice
        ? {
            id: s.invoiceItem.invoice.id,
            gymId: s.invoiceItem.invoice.gymId,
            number: s.invoiceItem.invoice.number,
            memberId: s.invoiceItem.invoice.memberId,
            status: s.invoiceItem.invoice.status,
            subtotal: decimalToPiasters(s.invoiceItem.invoice.subtotal),
            discount: decimalToPiasters(s.invoiceItem.invoice.discount),
            total: decimalToPiasters(s.invoiceItem.invoice.total),
            note: s.invoiceItem.invoice.note,
            createdById: s.invoiceItem.invoice.createdById,
            shiftId: s.invoiceItem.invoice.shiftId,
            createdAt: s.invoiceItem.invoice.createdAt.toISOString(),
            items: (s.invoiceItem.invoice.items || []).map((i) => ({
              id: i.id,
              invoiceId: i.invoiceId,
              kind: i.kind,
              description: i.description,
              quantity: i.quantity,
              unitPrice: decimalToPiasters(i.unitPrice),
              total: decimalToPiasters(i.total),
              planId: i.planId,
              serviceId: i.serviceId,
              productId: i.productId,
            })),
            payments: (s.invoiceItem.invoice.payments || []).map((p) => ({
              id: p.id,
              invoiceId: p.invoiceId,
              method: p.method,
              amount: decimalToPiasters(p.amount),
              reference: p.reference,
              createdAt: p.createdAt.toISOString(),
            })),
            collectedAmount: collected,
            remainingAmount: remaining,
          }
        : null;

      return {
        id: s.id,
        gymId: s.gymId,
        memberId: s.memberId,
        member: s.member,
        planId: s.planId,
        plan: s.plan,
        kind: s.kind,
        status: s.status,
        price: totalAmount,
        collected,
        remaining,
        startDate: s.startDate.toISOString(),
        endDate: s.endDate.toISOString(),
        durationDays: s.durationDays,
        daysLeft,
        sessionsLeft:
          s.totalSessions !== null
            ? Math.max(0, s.totalSessions - s.usedSessions)
            : null,
        totalSessions: s.totalSessions,
        usedSessions: s.usedSessions,
        freezeRemainingCount: Math.max(0, s.freezeMaxCount - s.freezeUsedCount),
        freezeRemainingDays: Math.max(
          0,
          s.freezeMaxTotalDays - s.freezeUsedDays,
        ),
        freezeMaxCount: s.freezeMaxCount,
        freezeMaxTotalDays: s.freezeMaxTotalDays,
        freezeUsedCount: s.freezeUsedCount,
        freezeUsedDays: s.freezeUsedDays,
        activeCoach:
          s.assignments[0]?.coach ||
          s.classSlots?.[0]?.classSchedule?.coach ||
          null,
        currentCoach:
          s.assignments[0]?.coach ||
          s.classSlots?.[0]?.classSchedule?.coach ||
          null,
        classSlots: (s.classSlots || []).map((cs) => ({
          classScheduleId: cs.classScheduleId,
          name: cs.classSchedule.name,
          dayOfWeek: cs.classSchedule.dayOfWeek,
          startTime: cs.classSchedule.startTime,
          endTime: cs.classSchedule.endTime,
          coach: cs.classSchedule.coach,
        })),
        freezes: s.freezes,
        isOverdue: isSubOverdue,
        hasRemainingBalance: remaining > 0,
        isFrozen,
        isUpcoming,
        startsInDays,
        invoice: invoiceDetail,
        createdAt: s.createdAt.toISOString(),
      };
    });

    // Summary statistics calculated across all items for this gym/filter
    const totalActive = mapped.filter((s) => s.status === "ACTIVE" && !s.isUpcoming).length;
    const totalUpcoming = mapped.filter((s) => s.isUpcoming).length;
    const totalExpiringSoon = mapped.filter(
      (s) => s.status === "ACTIVE" && !s.isUpcoming && s.daysLeft <= 7 && s.daysLeft >= 0,
    ).length;
    const totalWithBalanceCount = mapped.filter((s) => s.remaining > 0).length;
    const totalOverdueAmount = mapped
      .filter((s) => s.remaining > 0)
      .reduce((sum, s) => sum + s.remaining, 0);
    const totalPastDueCount = mapped.filter((s) => s.isOverdue).length;
    const totalPastDueAmount = mapped
      .filter((s) => s.isOverdue)
      .reduce((sum, s) => sum + s.remaining, 0);
    const totalPendingPayment = mapped.filter(
      (s) => s.status === "PENDING_PAYMENT",
    ).length;

    // Filter memory criteria: expiringInDays, overdue
    let filtered = mapped;
    if (filters.expiringInDays !== undefined) {
      filtered = filtered.filter(
        (s) =>
          s.status === "ACTIVE" &&
          !s.isUpcoming &&
          s.daysLeft <= filters.expiringInDays &&
          s.daysLeft >= 0,
      );
    }
    if (filters.overdue) {
      filtered = filtered.filter((s) => s.remaining > 0 || s.isOverdue);
    }

    if (filters.page !== undefined) {
      const pageNum = Math.max(1, filters.page || 1);
      const limitNum = Math.max(1, Math.min(100, filters.limit || 20));
      const total = filtered.length;
      const paginatedItems = filtered.slice(
        (pageNum - 1) * limitNum,
        pageNum * limitNum,
      );
      return {
        items: paginatedItems,
        total,
        page: pageNum,
        limit: limitNum,
        totalPages: Math.ceil(total / limitNum),
        summary: {
          totalActive,
          totalUpcoming,
          totalExpiringSoon,
          totalOverdueAmount,
          totalWithBalanceCount,
          totalPastDueAmount,
          totalPastDueCount,
          totalPendingPayment,
        },
      };
    }

    return filtered;
  }

  async getMemberSubscriptions(gymId: string, memberId: string) {
    return this.list(gymId, { memberId });
  }

  async freeze(
    gymId: string,
    actorId: string,
    id: string,
    dto: FreezeSubscriptionDto,
  ) {
    const sub = await this.prisma.subscription.findFirst({
      where: { id, gymId },
      include: {
        freezes: { where: { endedAt: null } },
        invoiceItem: { include: { allocations: true } },
      },
    });

    if (!sub) {
      throw new NotFoundException({
        statusCode: 404,
        code: "NOT_FOUND",
        message: "Subscription not found",
      });
    }

    const now = new Date();
    const totalAmount = decimalToPiasters(sub.price);
    const collected = (sub.invoiceItem?.allocations || []).reduce(
      (sum, a) => sum + decimalToPiasters(a.amount),
      0,
    );

    const overdue = isOverdue({
      total: totalAmount,
      collected,
      startDate: sub.startDate,
      durationDays: sub.durationDays,
      now,
      dueAfterDays: sub.dueAfterDays,
      dueAfterPercent: sub.dueAfterPercent
        ? Number(sub.dueAfterPercent)
        : undefined,
    });

    const isFrozen = sub.freezes.length > 0 || sub.status === "FROZEN";
    if (sub.startDate.getTime() > now.getTime()) {
      throw new UnprocessableEntityException({
        statusCode: 422,
        code: "SUBSCRIPTION_NOT_STARTED",
        message:
          "لا يمكن تجميد اشتراك مجدول (تجديد مبكر) قبل تاريخ بدئه؛ يمكنك تجميد الاشتراك النشط حالياً وسيتم ترحيل الاشتراك المجدول تلقائياً.",
      });
    }
    const isActive = sub.status === "ACTIVE";

    const decision = canFreeze(
      {
        isFrozen,
        isActive,
        overdue,
        maxCount: sub.freezeMaxCount,
        maxTotalDays: sub.freezeMaxTotalDays,
        usedCount: sub.freezeUsedCount,
        usedDays: sub.freezeUsedDays,
      },
      dto.days,
    );

    if (!decision.ok) {
      throw new UnprocessableEntityException({
        statusCode: 422,
        code: decision.reason,
        message: `Freeze denied: ${decision.reason}`,
      });
    }

    const startedAt = dto.startsAt ? new Date(dto.startsAt) : now;
    const plannedEndAt = dto.days
      ? new Date(startedAt.getTime() + dto.days * 86400000)
      : null;

    const result = await this.prisma.runInTransaction(async (tx) => {
      const freezeRow = await tx.subscriptionFreeze.create({
        data: {
          subscriptionId: sub.id,
          startedAt,
          plannedEndAt,
          endedAt: null,
          reason: dto.reason || null,
          createdById: actorId,
        },
      });

      await tx.subscription.update({
        where: { id: sub.id },
        data: {
          status: "FROZEN",
          freezeUsedCount: sub.freezeUsedCount + 1,
        },
      });

      return freezeRow;
    });

    await this.auditService.log({
      gymId,
      actorId,
      action: "SUBSCRIPTION_FREEZE",
      entityType: "Subscription",
      entityId: sub.id,
      after: result,
    });

    return result;
  }

  async unfreeze(
    gymId: string,
    actorId: string,
    id: string,
    dto: UnfreezeSubscriptionDto,
  ) {
    const sub = await this.prisma.subscription.findFirst({
      where: { id, gymId },
      include: {
        freezes: { where: { endedAt: null }, orderBy: { startedAt: "desc" } },
      },
    });

    if (!sub || sub.freezes.length === 0) {
      throw new UnprocessableEntityException({
        statusCode: 422,
        code: "NOT_FROZEN",
        message: "Subscription does not have an active freeze",
      });
    }

    const activeFreeze = sub.freezes[0];
    if (!activeFreeze) {
      throw new UnprocessableEntityException({
        statusCode: 422,
        code: "NOT_FROZEN",
        message: "Subscription does not have an active freeze",
      });
    }

    const now = new Date();
    const remainingFreezeDays = Math.max(
      0,
      sub.freezeMaxTotalDays - sub.freezeUsedDays,
    );

    const settled = settleFreeze({
      startedAt: activeFreeze.startedAt,
      endedAt: now,
      remainingDays: remainingFreezeDays,
    });

    const newEndDate = endDateAfterFreeze(sub.endDate, settled.days);

    await this.prisma.runInTransaction(async (tx) => {
      await tx.subscriptionFreeze.update({
        where: { id: activeFreeze.id },
        data: {
          endedAt: now,
          days: settled.days,
        },
      });

      await tx.subscription.update({
        where: { id: sub.id },
        data: {
          endDate: newEndDate,
          freezeUsedDays: sub.freezeUsedDays + settled.days,
        },
      });

      await this.recompute(tx, [sub.id], now);

      await this.commissionsService.shiftPendingMilestones(
        tx,
        sub.id,
        settled.days,
        now,
      );

      // Cascade freeze extension to any queued early-renewal subscriptions in the same bucket
      // so the member never loses days on their queued renewal when their active sub is extended.
      if (settled.days > 0) {
        const fullSub = await tx.subscription.findUnique({
          where: { id: sub.id },
          include: {
            plan: { select: { kind: true, grantsFloorAccess: true } },
            classSlots: { select: { classScheduleId: true } },
          },
        });
        if (fullSub) {
          const bucket = this.getRenewalBucket(fullSub.plan);
          const subClassIds = (fullSub.classSlots || []).map(
            (cs: any) => cs.classScheduleId,
          );
          const queuedWhere: any = {
            gymId,
            memberId: sub.memberId,
            id: { not: sub.id },
            status: { notIn: ["CANCELLED", "EXPIRED"] },
            startDate: { gt: now },
          };
          if (bucket === "GYM") {
            queuedWhere.kind = "GYM";
          } else if (bucket === "PREMIUM") {
            queuedWhere.kind = "PT";
            queuedWhere.plan = { grantsFloorAccess: true };
          } else if (bucket === "PT") {
            queuedWhere.kind = "PT";
            queuedWhere.plan = { grantsFloorAccess: false };
          } else {
            queuedWhere.kind = "CLASS";
            if (subClassIds.length > 0) {
              queuedWhere.classSlots = {
                some: { classScheduleId: { in: subClassIds } },
              };
            }
          }

          const queuedSubs = await tx.subscription.findMany({
            where: queuedWhere,
            orderBy: { startDate: "asc" },
          });

          const shiftMs = settled.days * 86400000;
          for (const qSub of queuedSubs) {
            // Only shift future subscriptions that start on/after the old endDate (or overlap with newEndDate)
            if (qSub.startDate.getTime() >= sub.endDate.getTime() - 60_000) {
              const shiftedStart = new Date(qSub.startDate.getTime() + shiftMs);
              const shiftedEnd = new Date(qSub.endDate.getTime() + shiftMs);
              const shiftedOrigEnd = new Date(
                qSub.originalEndDate.getTime() + shiftMs,
              );
              await tx.subscription.update({
                where: { id: qSub.id },
                data: {
                  startDate: shiftedStart,
                  endDate: shiftedEnd,
                  originalEndDate: shiftedOrigEnd,
                },
              });
              await tx.coachAssignment.updateMany({
                where: { subscriptionId: qSub.id, toDate: null },
                data: { fromDate: shiftedStart },
              });
              await this.commissionsService.shiftPendingMilestones(
                tx,
                qSub.id,
                settled.days,
                now,
              );
            }
          }
        }
      }
    });

    await this.auditService.log({
      gymId,
      actorId,
      action: "SUBSCRIPTION_UNFREEZE",
      entityType: "Subscription",
      entityId: sub.id,
      after: { settledDays: settled.days, newEndDate },
    });

    return {
      success: true,
      status: "ACTIVE",
      settledDays: settled.days,
      newEndDate: newEndDate.toISOString(),
    };
  }

  async cancel(
    gymId: string,
    actorId: string,
    id: string,
    dto: CancelSubscriptionDto,
  ) {
    const sub = await this.prisma.subscription.findFirst({
      where: { id, gymId },
    });

    if (!sub) {
      throw new NotFoundException({
        statusCode: 404,
        code: "NOT_FOUND",
        message: "Subscription not found",
      });
    }

    const updated = await this.prisma.subscription.update({
      where: { id },
      data: {
        status: "CANCELLED",
        cancelledAt: new Date(),
      },
    });

    await this.commissionsService.voidUnearned(this.prisma, id);

    await this.auditService.log({
      gymId,
      actorId,
      action: "SUBSCRIPTION_CANCEL",
      entityType: "Subscription",
      entityId: id,
      after: { reason: dto.reason },
    });

    return updated;
  }

  async previewCoachTransfer(
    gymId: string,
    id: string,
    dto: { newCoachId?: string; effectiveAt?: string },
  ) {
    const sub = await this.prisma.subscription.findFirst({
      where: { id, gymId },
      include: {
        plan: { select: { id: true, name: true } },
        member: { select: { id: true, name: true, code: true } },
        assignments: { where: { toDate: null } },
        classSlots: true,
      },
    });

    if (!sub || sub.kind !== "PT") {
      return { milestones: [] };
    }

    const currentAssignment = sub.assignments[0];
    if (!currentAssignment) {
      return { milestones: [] };
    }

    const entries = await this.prisma.commissionEntry.findMany({
      where: {
        subscriptionId: sub.id,
        coachId: currentAssignment.coachId,
        payrollRunId: null,
        status: { not: "VOID" as any },
      },
      orderBy: { milestoneIndex: "asc" },
    });

    const transferAt = dto.effectiveAt ? new Date(dto.effectiveAt) : new Date();

    let heldMilestones: HeldMilestone[] = [];
    let milestoneMeta: Array<{
      index: number;
      periodStart: Date;
      dueDate: Date;
      base: number;
    }> = [];

    if (entries.length > 0) {
      heldMilestones = entries.map((e: any) => ({
        index: e.milestoneIndex,
        periodStart: new Date(e.periodStart),
        dueDate: new Date(e.dueDate),
        heldBps: e.shareBps,
      }));
      milestoneMeta = entries.map((e: any) => ({
        index: e.milestoneIndex,
        periodStart: new Date(e.periodStart),
        dueDate: new Date(e.dueDate),
        base: decimalToPiasters(e.baseAmount),
      }));
    } else {
      // Fallback: Calculate milestones dynamically on-the-fly from subscription parameters
      const priceMinor = toMinor(Number(sub.price));
      const count = sub.commissionMilestones || 1;
      const generated = buildMilestones({
        price: priceMinor,
        milestones: count,
        startDate: new Date(sub.startDate),
        durationDays: sub.durationDays,
      });

      heldMilestones = generated.map((m) => ({
        index: m.index,
        periodStart: m.periodStart,
        dueDate: m.dueDate,
        heldBps: 10_000, // 100% currently held by the assigned coach
      }));

      milestoneMeta = generated.map((m) => ({
        index: m.index,
        periodStart: m.periodStart,
        dueDate: m.dueDate,
        base: m.base,
      }));
    }

    const splits = splitOnTransfer(heldMilestones, transferAt);

    const totalDays = Math.max(
      1,
      Math.round((sub.endDate.getTime() - sub.startDate.getTime()) / 86400000),
    );
    const elapsedDays = Math.min(
      totalDays,
      Math.max(
        0,
        Math.floor((transferAt.getTime() - sub.startDate.getTime()) / 86400000),
      ),
    );
    const remainingDays = Math.max(0, totalDays - elapsedDays);

    const milestones = splits.map((s) => {
      const meta = milestoneMeta.find((m) => m.index === s.index);
      const totalBase = meta?.base || 0;
      const oldAmount = Math.round((totalBase * s.oldKeepsBps) / 10_000);
      const newAmount = totalBase - oldAmount;

      return {
        index: s.index,
        periodStart: meta?.periodStart
          ? meta.periodStart.toISOString()
          : new Date().toISOString(),
        dueDate: meta?.dueDate
          ? meta.dueDate.toISOString()
          : new Date().toISOString(),
        base: totalBase,
        oldCoachPercent: Math.round(s.oldKeepsBps / 100),
        oldCoachShareBps: s.oldKeepsBps,
        oldCoachAmount: oldAmount,
        newCoachPercent: Math.round(s.newGetsBps / 100),
        newCoachShareBps: s.newGetsBps,
        newCoachAmount: newAmount,
        totalDays,
        elapsedDays,
        remainingDays,
      };
    });

    return { milestones, totalDays, elapsedDays, remainingDays };
  }

  async changeCoach(
    gymId: string,
    actorId: string,
    id: string,
    dto: ChangeCoachDto,
  ) {
    const sub = await this.prisma.subscription.findFirst({
      where: { id, gymId },
      include: {
        plan: { select: { id: true, name: true } },
        member: { select: { id: true, name: true, code: true } },
        assignments: { where: { toDate: null } },
        classSlots: true,
      },
    });

    if (!sub || sub.kind !== "PT") {
      throw new BadRequestException({
        statusCode: 400,
        code: "INVALID_SUBSCRIPTION",
        message: "Change coach is only applicable to active PT subscriptions",
      });
    }

    const currentAssignment = sub.assignments[0];
    if (currentAssignment && currentAssignment.coachId === dto.newCoachId) {
      throw new UnprocessableEntityException({
        statusCode: 422,
        code: "INVALID_COACH",
        message: "New coach cannot be the same as current coach",
      });
    }

    const newCoach = await this.prisma.staff.findFirst({
      where: { id: dto.newCoachId, gymId, role: "COACH", isActive: true },
    });

    if (!newCoach) {
      throw new UnprocessableEntityException({
        statusCode: 422,
        code: "INVALID_COACH",
        message: "New coach is not an active coach in this gym",
      });
    }

    const effectiveAt = dto.effectiveAt
      ? new Date(dto.effectiveAt)
      : new Date();

    await this.prisma.runInTransaction(async (tx) => {
      // Close all existing active assignments for this subscription
      await tx.coachAssignment.updateMany({
        where: { subscriptionId: sub.id, toDate: null },
        data: { toDate: effectiveAt },
      });

      await tx.coachAssignment.create({
        data: {
          subscriptionId: sub.id,
          coachId: dto.newCoachId,
          fromDate: effectiveAt,
          toDate: null,
          reason: dto.reason || null,
        },
      });

      await tx.coachTrainee.upsert({
        where: {
          gymId_coachId_memberId: {
            gymId,
            coachId: dto.newCoachId,
            memberId: sub.memberId,
          },
        },
        update: { isActive: true },
        create: {
          gymId,
          coachId: dto.newCoachId,
          memberId: sub.memberId,
          isActive: true,
        },
      });

      if (currentAssignment) {
        await this.commissionsService.handleCoachTransfer(
          tx,
          sub.id,
          currentAssignment.coachId,
          dto.newCoachId,
          effectiveAt,
        );
      }
    });

    await this.auditService.log({
      gymId,
      actorId,
      action: "SUBSCRIPTION_CHANGE_COACH",
      entityType: "Subscription",
      entityId: id,
      after: { newCoachId: dto.newCoachId, reason: dto.reason },
    });

    // Notify & push LIVE WebSocket updates to new coach, previous coach, member, and staff!
    const memberLabel = sub.member?.name || "متدرب";
    const planLabel = sub.plan?.name || "التدريب الخاص";
    const newCoachNotif = await this.prisma.notification.create({
      data: {
        gymId,
        recipientType: "STAFF",
        recipientId: dto.newCoachId,
        type: "COACH_TRANSFER_IN",
        title: "تحويل متدرب جديد إليك 🔄",
        body: `تم تحويل المتدرب ${memberLabel} إليك لمتابعة اشتراك (${planLabel})${dto.reason ? ` — السبب: ${dto.reason}` : ""}.`,
        dedupeKey: `coach-transfer-in:${sub.id}:${dto.newCoachId}:${Date.now()}`,
      },
    });

    this.realtimeGateway.emitNotification(
      gymId,
      NotificationRecipientType.STAFF,
      dto.newCoachId,
      {
        id: newCoachNotif.id,
        type: newCoachNotif.type,
        title: newCoachNotif.title,
        body: newCoachNotif.body,
        createdAt: newCoachNotif.createdAt.toISOString(),
        isRead: false,
      },
    );
    this.realtimeGateway.emitCoachUpdate(gymId, dto.newCoachId, {
      reason: "MEMBER_TRANSFERRED_IN",
      scopes: ["dashboard", "trainees", "commission", "notifications"],
      memberId: sub.memberId,
      title: newCoachNotif.title,
      body: newCoachNotif.body,
    });

    if (currentAssignment?.coachId) {
      const oldCoachNotif = await this.prisma.notification.create({
        data: {
          gymId,
          recipientType: "STAFF",
          recipientId: currentAssignment.coachId,
          type: "COACH_TRANSFER_OUT",
          title: "تحويل متدرب إلى مدرب آخر",
          body: `تم تحويل المتدرب ${memberLabel} (${planLabel}) إلى كابتن ${newCoach.name}.`,
          dedupeKey: `coach-transfer-out:${sub.id}:${currentAssignment.coachId}:${Date.now()}`,
        },
      });
      this.realtimeGateway.emitNotification(
        gymId,
        NotificationRecipientType.STAFF,
        currentAssignment.coachId,
        {
          id: oldCoachNotif.id,
          type: oldCoachNotif.type,
          title: oldCoachNotif.title,
          body: oldCoachNotif.body,
          createdAt: oldCoachNotif.createdAt.toISOString(),
          isRead: false,
        },
      );
      this.realtimeGateway.emitCoachUpdate(gymId, currentAssignment.coachId, {
        reason: "MEMBER_TRANSFERRED_OUT",
        scopes: ["dashboard", "trainees", "commission", "notifications"],
        memberId: sub.memberId,
        title: oldCoachNotif.title,
        body: oldCoachNotif.body,
      });
    }

    const memberNotif = await this.prisma.notification.create({
      data: {
        gymId,
        recipientType: "MEMBER",
        recipientId: sub.memberId,
        type: "COACH_ASSIGNED",
        title: "تحديث الكابتن المسؤول عن اشتراكك 💪",
        body: `تم تعيين كابتن ${newCoach.name} لمتابعة اشتراكك (${planLabel}). يمكنك مراسلته مباشرة من قسم المحادثات.`,
        dedupeKey: `member-coach-change:${sub.id}:${dto.newCoachId}:${Date.now()}`,
      },
    });
    this.realtimeGateway.emitNotification(
      gymId,
      NotificationRecipientType.MEMBER,
      sub.memberId,
      {
        id: memberNotif.id,
        type: memberNotif.type,
        title: memberNotif.title,
        body: memberNotif.body,
        createdAt: memberNotif.createdAt.toISOString(),
        isRead: false,
      },
    );
    this.realtimeGateway.emitMemberUpdate(gymId, sub.memberId, {
      reason: "COACH_CHANGED",
      scopes: ["subscriptions", "program", "dashboard", "notifications"],
      title: memberNotif.title,
      body: memberNotif.body,
    });
    this.realtimeGateway.emitStaffUpdate(gymId, {
      reason: "COACH_CHANGED",
      scopes: ["coach-ops", "subscriptions"],
      memberId: sub.memberId,
      coachId: dto.newCoachId,
    });

    await this.auditService.logSafe({
      gymId,
      actorId,
      action: "SUBSCRIPTION_CHANGE_COACH",
      entityType: "Subscription",
      entityId: sub.id,
      before: {
        coachId: currentAssignment?.coachId || null,
      },
      after: {
        memberId: sub.memberId,
        memberName: memberLabel,
        planName: planLabel,
        newCoachId: dto.newCoachId,
        newCoachName: newCoach.name,
        reason: dto.reason || null,
      },
    });

    return { success: true };
  }

  async changeClassSlots(
    gymId: string,
    actorId: string,
    id: string,
    dto: ChangeClassSlotDto,
  ) {
    const sub = await this.prisma.subscription.findFirst({
      where: { id, gymId },
      include: { plan: true },
    });

    if (!sub || sub.kind !== "CLASS") {
      throw new BadRequestException({
        statusCode: 400,
        code: "INVALID_SUBSCRIPTION",
        message: "Change class slots is only applicable to CLASS subscriptions",
      });
    }

    // Verify all class schedules exist and are active in the gym
    const validSchedules = await this.prisma.classSchedule.findMany({
      where: {
        id: { in: dto.classSlotIds },
        gymId,
        isActive: true,
      },
    });

    if (validSchedules.length !== dto.classSlotIds.length) {
      throw new UnprocessableEntityException({
        statusCode: 422,
        code: "INVALID_CLASS_SCHEDULE",
        message: "One or more class schedules are invalid or inactive",
      });
    }

    await this.prisma.$transaction(async (tx) => {
      // Remove existing slots
      await tx.subscriptionClassSlot.deleteMany({
        where: { subscriptionId: id },
      });

      // Insert new slots
      const uniqueSlotIds = Array.from(new Set(dto.classSlotIds));
      for (const slotId of uniqueSlotIds) {
        await tx.subscriptionClassSlot.create({
          data: {
            subscriptionId: id,
            classScheduleId: slotId,
          },
        });
      }

      // Sync class coach assignment, trainee link, invoice item coach, and unpaid commission entries
      const coachShares =
        this.commissionsService.computeClassCoachShares(validSchedules);
      if (coachShares.length > 0) {
        const primaryCoachId = coachShares[0]!.coachId;
        const now = new Date();
        const existingAssignments = await tx.coachAssignment.findMany({
          where: { subscriptionId: id, toDate: null },
        });
        const alreadyAssignedPrimary = existingAssignments.some(
          (a) => a.coachId === primaryCoachId,
        );

        if (!alreadyAssignedPrimary) {
          await tx.coachAssignment.updateMany({
            where: { subscriptionId: id, toDate: null },
            data: { toDate: now },
          });
          await tx.coachAssignment.create({
            data: {
              subscriptionId: id,
              coachId: primaryCoachId,
              fromDate: now,
              toDate: null,
              reason: dto.reason || "CLASS_INSTRUCTOR",
            },
          });
        }

        for (const share of coachShares) {
          await tx.coachTrainee.upsert({
            where: {
              gymId_coachId_memberId: {
                gymId,
                coachId: share.coachId,
                memberId: sub.memberId,
              },
            },
            update: { isActive: true },
            create: {
              gymId,
              coachId: share.coachId,
              memberId: sub.memberId,
              isActive: true,
              freeSessionsGranted: 0,
            },
          });
        }

        if (sub.invoiceItemId) {
          await tx.invoiceItem.update({
            where: { id: sub.invoiceItemId },
            data: { coachId: primaryCoachId },
          });
        }

        await this.commissionsService.syncClassSubscriptionEntries(
          tx,
          gymId,
          {
            id: sub.id,
            price: sub.price,
            commissionMilestones: sub.commissionMilestones || 1,
            startDate: sub.startDate,
            durationDays: sub.durationDays,
          },
          coachShares,
        );
      }
    });

    await this.auditService.log({
      gymId,
      actorId,
      action: "SUBSCRIPTION_CHANGE_CLASS_SLOTS",
      entityType: "Subscription",
      entityId: id,
      after: { classSlotIds: dto.classSlotIds, reason: dto.reason },
    });

    return {
      success: true,
      count: dto.classSlotIds.length,
      classSlotIds: dto.classSlotIds,
    };
  }

  async logSession(
    gymId: string,
    actorId: string,
    id: string,
    dto: LogPtSessionDto,
  ) {
    const sub = await this.prisma.subscription.findFirst({
      where: { id, gymId },
    });

    if (!sub || sub.kind !== "PT") {
      throw new BadRequestException({
        statusCode: 400,
        code: "INVALID_SUBSCRIPTION",
        message: "Session logging only applicable to PT subscriptions",
      });
    }

    if (sub.totalSessions !== null && sub.usedSessions >= sub.totalSessions) {
      throw new UnprocessableEntityException({
        statusCode: 422,
        code: "NO_SESSIONS_LEFT",
        message: "No sessions left in this subscription",
      });
    }

    const updated = await this.prisma.subscription.update({
      where: { id },
      data: {
        usedSessions: sub.usedSessions + 1,
      },
    });

    return {
      success: true,
      usedSessions: updated.usedSessions,
      sessionsLeft:
        updated.totalSessions !== null
          ? Math.max(0, updated.totalSessions - updated.usedSessions)
          : null,
    };
  }

  async buildAccessInput(
    gymId: string,
    memberId: string,
    now: Date,
  ): Promise<AccessSubscription[]> {
    const todayDate = new Date(
      Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()),
    );

    const subscriptions = await this.prisma.subscription.findMany({
      where: { gymId, memberId },
      include: {
        plan: true,
        freezes: true,
        invoiceItem: {
          include: {
            allocations: true,
          },
        },
        classSlots: {
          include: {
            classSchedule: {
              include: {
                exceptions: {
                  where: { date: todayDate },
                },
                sessions: {
                  where: { date: todayDate },
                },
              },
            },
          },
        },
      },
      orderBy: { createdAt: "desc" },
    });

    return subscriptions.map((sub): AccessSubscription => {
      const isFrozen = sub.freezes.some(
        (f) => !f.endedAt && f.startedAt <= now,
      );

      const totalPiasters = decimalToPiasters(sub.price);
      let collectedPiasters = 0;

      if (sub.invoiceItem) {
        collectedPiasters = sub.invoiceItem.allocations.reduce(
          (sum, a) => sum + decimalToPiasters(a.amount),
          0,
        );
      }

      const durationDays = Math.max(
        1,
        Math.round(
          (sub.endDate.getTime() - sub.startDate.getTime()) / 86400000,
        ),
      );

      const overdue = isOverdue({
        total: totalPiasters,
        collected: collectedPiasters,
        startDate: sub.startDate,
        durationDays,
        now,
        dueAfterDays:
          sub.dueAfterDays !== null && sub.dueAfterDays !== undefined
            ? sub.dueAfterDays
            : (sub.plan.dueAfterDays ?? undefined),
        dueAfterPercent: sub.dueAfterPercent
          ? Number(sub.dueAfterPercent)
          : sub.plan.dueAfterPercent
            ? Number(sub.plan.dueAfterPercent)
            : undefined,
      });

      const classSlots = sub.classSlots.map((cs) => {
        const sched = cs.classSchedule;
        const ex = sched.exceptions[0];
        const run = sched.sessions[0];

        const parseMinutes = (timeStr: string) => {
          const [h, m] = timeStr.split(":").map(Number);
          return (h || 0) * 60 + (m || 0);
        };

        return {
          id: sched.id,
          dayOfWeek: sched.dayOfWeek,
          startMinutes: parseMinutes(sched.startTime),
          endMinutes: parseMinutes(sched.endTime),
          todayCancelled: ex?.isCancelled ?? false,
          todayStartMinutes: ex?.newStartTime
            ? parseMinutes(ex.newStartTime)
            : undefined,
          todayEndMinutes: ex?.newEndTime
            ? parseMinutes(ex.newEndTime)
            : undefined,
          todayRun: run
            ? { startedAt: run.startedAt, endedAt: run.endedAt }
            : null,
        };
      });

      return {
        id: sub.id,
        kind: sub.kind as any,
        grantsFloorAccess: sub.plan.grantsFloorAccess,
        startDate: sub.startDate,
        endDate: sub.endDate,
        cancelled: sub.status === "CANCELLED",
        activated: sub.status !== "PENDING_PAYMENT",
        frozen: isFrozen,
        overdue,
        sessionsLeft:
          sub.totalSessions !== null
            ? Math.max(0, sub.totalSessions - sub.usedSessions)
            : null,
        classSlots,
      };
    });
  }

  async renew(
    gymId: string,
    actorId: string,
    actorRole: string,
    subscriptionId: string,
    dto: {
      planId?: string;
      coachId?: string;
      payments?: {
        method: "CASH" | "CARD" | "INSTAPAY" | "WALLET";
        amount: number;
        reference?: string | null;
        isInternalWallet?: boolean;
      }[];
      notes?: string;
    },
  ) {
    const existing = await this.prisma.subscription.findFirst({
      where: { id: subscriptionId, gymId },
      include: {
        plan: true,
        member: true,
        assignments: { where: { toDate: null } },
        classSlots: true,
      },
    });

    if (!existing) {
      throw new NotFoundException({
        statusCode: 404,
        code: "NOT_FOUND",
        message: "Subscription not found",
      });
    }

    if (existing.status === "CANCELLED") {
      throw new UnprocessableEntityException({
        statusCode: 422,
        code: "SUBSCRIPTION_CANCELLED",
        message: "Cannot renew a cancelled subscription",
      });
    }

    const targetPlanId = dto.planId || existing.planId;
    const plan = await this.prisma.plan.findFirst({
      where: { id: targetPlanId, gymId, isActive: true },
    });

    if (!plan) {
      throw new NotFoundException({
        statusCode: 404,
        code: "PLAN_NOT_FOUND",
        message: "Plan not found or inactive",
      });
    }

    // Let createFromItem's 4-bucket Early Renewal engine automatically chain
    // after the latest active/scheduled non-depleted subscription in the target plan's bucket.
    const now = new Date();
    const startDate = now.toISOString();

    const planPrice = decimalToPiasters(plan.price);
    const payments = dto.payments?.length
      ? dto.payments
      : [{ method: "CASH" as const, amount: planPrice }];

    const invoice = await this.invoicesService.create(
      gymId,
      actorId,
      actorRole,
      {
        memberId: existing.memberId,
        items: [
          {
            kind: "SUBSCRIPTION",
            planId: plan.id,
            quantity: 1,
            subscription: {
              startDate,
              coachId:
                dto.coachId || existing.assignments[0]?.coachId || undefined,
              classSlotIds:
                plan.kind === "CLASS" && (existing as any).classSlots?.length
                  ? (existing as any).classSlots.map(
                      (cs: any) => cs.classScheduleId,
                    )
                  : undefined,
            },
          },
        ],
        payments,
        useWallet: false,
        note: dto.notes || `تجديد اشتراك #${existing.id.slice(0, 8)}`,
      },
    );

    const renewedSub = await this.prisma.subscription.findFirst({
      where: {
        gymId,
        memberId: existing.memberId,
        planId: plan.id,
      },
      orderBy: { createdAt: "desc" },
      include: { plan: true },
    });

    return {
      message: "Subscription renewed successfully",
      invoice,
      subscription: renewedSub,
    };
  }
}
