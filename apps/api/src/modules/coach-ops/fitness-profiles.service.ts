import {
  Injectable,
  BadRequestException,
  ForbiddenException,
  NotFoundException,
} from "@nestjs/common";
import { PrismaService } from "../../prisma/prisma.service";
import { NotificationRecipientType } from "@gym/db";
import { RealtimeGateway } from "../realtime/realtime.gateway";
import { AuditService } from "../audit/audit.service";
import {
  UpdateFitnessProfileDto,
  CreateFitnessAssessmentDto,
  AssignFitnessProfileDto,
  RejectFitnessAssignmentDto,
  UpdateRotationQueueDto,
} from "@gym/contracts";
import {
  recommendCoach,
  moveToBack,
  isOnShift,
  type RotationCoach,
  type QueueEntry,
  type CoachShiftRow,
} from "@gym/domain";

@Injectable()
export class FitnessProfilesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly realtimeGateway: RealtimeGateway,
    private readonly auditService: AuditService
  ) {}

  private async getGymSettings(gymId: string, client: any = this.prisma) {
    const gym = await client.gym.findUnique({
      where: { id: gymId },
      select: {
        id: true,
        timezone: true,
        freeSessionsOnFitnessProfile: true,
      },
    });
    return {
      timezone: gym?.timezone || "Africa/Cairo",
      freeSessions: gym?.freeSessionsOnFitnessProfile ?? 1,
    };
  }

  async createIfFirst(
    gymId: string,
    memberId: string,
    subscriptionId?: string,
    client: any = this.prisma,
    meta?: { memberName?: string; planName?: string },
    overrideNow?: Date
  ) {
    let profile = await client.fitnessProfile.findUnique({
      where: { memberId },
    });

    if (profile) return { isNew: false, profile, rotation: null };

    profile = await client.fitnessProfile.create({
      data: {
        gymId,
        memberId,
        createdBySubscriptionId: subscriptionId || null,
      },
    });

    const rotation = await this.triggerRotation(gymId, profile.id, overrideNow, client, meta);
    return { isNew: true, profile, rotation };
  }

  async triggerRotation(
    gymId: string,
    profileId: string,
    overrideNow?: Date,
    client: any = this.prisma,
    meta?: { memberName?: string; planName?: string }
  ) {
    const now = overrideNow || new Date();
    const settings = await this.getGymSettings(gymId, client);

    const profile = await client.fitnessProfile.findUnique({
      where: { id: profileId },
      include: {
        member: { select: { id: true, name: true, phone: true } },
      },
    });

    if (!profile) return { profileId, status: "NO_COACH_AVAILABLE" as const, reason: "PROFILE_NOT_FOUND" };

    // If member explicitly declined a coach or requested no coach, skip rotation!
    if (
      profile.notes?.includes("[NO_COACH]") ||
      profile.notes?.includes("لا يرغب في كابتن") ||
      profile.notes?.includes("لا يرغب في مدرب")
    ) {
      return {
        profileId,
        status: "DECLINED_BY_MEMBER" as const,
        reason: "MEMBER_DECLINED_COACH",
      };
    }

    const memberName = meta?.memberName || profile?.member?.name || "عضو جديد";
    const planName = meta?.planName;

    // 1. Fetch active coaches
    const coaches = await client.staff.findMany({
      where: { gymId, role: "COACH", isActive: true },
    });

    if (coaches.length === 0) {
      await client.notification.create({
        data: {
          gymId,
          recipientType: "ADMIN_BROADCAST",
          recipientId: gymId,
          type: "NO_COACH_AVAILABLE",
          title: "لا يوجد مدرب متاح",
          body: `تعذر ترشيح مدرب للعضو ${memberName}: لا يوجد مدربين مسجلين في الجيم`,
          dedupeKey: `no-coach:${profileId}:${now.getTime()}`,
        },
      });
      return { profileId, status: "NO_COACH_AVAILABLE" as const, reason: "NO_COACH_ON_SHIFT" };
    }

    // 2. Shifts & breaks
    const [allShifts, activeBreaks] = await Promise.all([
      client.coachShift.findMany({
        where: { gymId, isActive: true },
      }),
      client.coachBreak.findMany({
        where: { gymId, status: "ACTIVE" },
      }),
    ]);

    const activeBreakCoachIds = new Set(activeBreaks.map((b: any) => b.coachId));

    // 2b. Assignment counts per coach (PENDING, ACCEPTED, or REJECTED) for fair least-loaded distribution
    // NOTE: Only assignments distributed via ROTATION count toward rotation turns!
    // Manual assignments by member preference do NOT consume or count as a rotation turn.
    const assignmentCounts = await client.fitnessProfileAssignment.groupBy({
      by: ["coachId"],
      where: {
        gymId,
        source: "ROTATION",
        status: { in: ["PENDING", "ACCEPTED", "REJECTED"] },
      },
      _count: { id: true },
    });
    const countMap = new Map<string, number>(
      assignmentCounts.map((a: any) => [a.coachId, a._count.id])
    );

    const rotationCoaches: RotationCoach[] = coaches.map((c: any) => {
      const coachShifts: CoachShiftRow[] = allShifts
        .filter((s: any) => s.coachId === c.id)
        .map((s: any) => ({
          coachId: s.coachId,
          dayOfWeek: s.dayOfWeek,
          startTime: s.startTime,
          endTime: s.endTime,
          isActive: s.isActive,
        }));

      const onShift = isOnShift(coachShifts, now, settings.timezone);
      const onBreak = activeBreakCoachIds.has(c.id);

      return {
        id: c.id,
        isActive: c.isActive,
        onShift,
        onBreak,
        assignmentsCount: countMap.get(c.id) ?? 0,
      };
    });

    // 3. Rejected coaches for this profile
    const rejectedAssignments = await client.fitnessProfileAssignment.findMany({
      where: { profileId, status: "REJECTED" },
      select: { coachId: true },
    });
    const rejectedCoachIds = rejectedAssignments.map((a: any) => a.coachId);

    // 4. Fitness Profile Queue (strictly isolated from PT rotation queue)
    const queueEntries = await client.coachRotationQueue.findMany({
      where: { gymId, queueKind: "FITNESS_PROFILE" },
      orderBy: { position: "asc" },
    });
    const queue: QueueEntry[] = queueEntries.map((q: any) => ({
      coachId: q.coachId,
      position: q.position,
    }));

    // 5. Domain recommendation
    const recommendation = recommendCoach({
      coaches: rotationCoaches,
      queue,
      rejectedCoachIds,
    });

    if (!recommendation.coachId) {
      const reasonText =
        recommendation.reason === "NO_COACH_ON_SHIFT"
          ? "لا يوجد أي مدرب على الوردية حالياً"
          : "جميع المدربين على الوردية اعتذروا عن تدريب هذا العضو";

      const noCoachNotif = await client.notification.create({
        data: {
          gymId,
          recipientType: "ADMIN_BROADCAST",
          recipientId: gymId,
          type: "NO_COACH_AVAILABLE",
          title: "لا يوجد مدرب متاح للتدريب والمتابعة",
          body: `تعذر ترشيح مدرب للعضو ${memberName} [${recommendation.reason}]: ${reasonText}`,
          dedupeKey: `no-coach:${profileId}:${now.getTime()}`,
        },
      });

      setTimeout(() => {
        this.realtimeGateway.emitNotification(
          gymId,
          NotificationRecipientType.ADMIN_BROADCAST,
          gymId,
          {
            id: noCoachNotif.id,
            type: noCoachNotif.type,
            title: noCoachNotif.title,
            body: noCoachNotif.body,
            createdAt: noCoachNotif.createdAt.toISOString(),
            isRead: false,
          }
        );
        this.realtimeGateway.emitStaffUpdate(gymId, {
          reason: "NO_COACH_AVAILABLE",
          scopes: ["coach-ops", "notifications"],
          title: noCoachNotif.title,
          body: noCoachNotif.body,
        });
      }, 180);

      return {
        profileId,
        status: "NO_COACH_AVAILABLE" as const,
        reason: recommendation.reason,
      };
    }

    const assignedCoachId = recommendation.coachId;
    const assignedCoach = coaches.find((c: any) => c.id === assignedCoachId);

    // 6. Create Assignment & moveToBack in Queue
    const assignment = await client.fitnessProfileAssignment.create({
      data: {
        gymId,
        profileId,
        coachId: assignedCoachId,
        source: "ROTATION",
        countsForRotation: true,
        status: "PENDING",
      },
    });

    const updatedQueue = moveToBack(queue, assignedCoachId);
    for (const q of updatedQueue) {
      await client.coachRotationQueue.upsert({
        where: {
          gymId_coachId_queueKind: {
            gymId,
            coachId: q.coachId,
            queueKind: "FITNESS_PROFILE",
          },
        },
        create: {
          gymId,
          coachId: q.coachId,
          queueKind: "FITNESS_PROFILE",
          position: q.position,
        },
        update: { position: q.position },
      });
    }

    const notifBody = planName
      ? `تم ترشيح العضو الجديد ${memberName} لك (${planName}). يرجى مراجعة الطلب وقبوله أو الاعتذار.`
      : `تم ترشيح العضو الجديد ${memberName} لك في جدول التدريب والمتابعة.`;

    const rotNotif = await client.notification.create({
      data: {
        gymId,
        recipientType: "STAFF",
        recipientId: assignedCoachId,
        type: "NEW_MEMBER_ASSIGNMENT",
        title: "ترشيح عضو جديد (روتيشن) 🔔",
        body: notifBody,
        dedupeKey: `assign:${assignment.id}`,
      },
    });

    setTimeout(() => {
      this.realtimeGateway.emitNotification(
        gymId,
        NotificationRecipientType.STAFF,
        assignedCoachId,
        {
          id: rotNotif.id,
          type: rotNotif.type,
          title: rotNotif.title,
          body: rotNotif.body,
          createdAt: rotNotif.createdAt.toISOString(),
          isRead: false,
        }
      );
      this.realtimeGateway.emitCoachUpdate(gymId, assignedCoachId, {
        reason: "FITNESS_ROTATION_ASSIGNED",
        scopes: ["dashboard", "assignments", "notifications"],
        memberId: profile.memberId,
        title: rotNotif.title,
        body: rotNotif.body,
      });
      this.realtimeGateway.emitStaffUpdate(gymId, {
        reason: "FITNESS_ROTATION_ASSIGNED",
        scopes: ["coach-ops"],
        coachId: assignedCoachId,
        memberId: profile.memberId,
      });
    }, 180);

    return {
      profileId,
      assignmentId: assignment.id,
      coachId: assignedCoachId,
      coachName: assignedCoach?.name || assignedCoachId,
      status: "PENDING" as const,
    };
  }

  async getSummary(gymId: string) {
    const startOfToday = new Date();
    startOfToday.setHours(0, 0, 0, 0);

    const [pending, noCoachAvailable, rejectedToday] = await Promise.all([
      this.prisma.fitnessProfileAssignment.count({
        where: { gymId, status: "PENDING" },
      }),
      this.prisma.fitnessProfile.count({
        where: {
          gymId,
          assignments: {
            none: { status: { in: ["ACCEPTED", "PENDING"] } },
          },
        },
      }),
      this.prisma.fitnessProfileAssignment.count({
        where: {
          gymId,
          status: "REJECTED",
          respondedAt: { gte: startOfToday },
        },
      }),
    ]);

    return {
      pending,
      noCoachAvailable,
      rejectedToday,
    };
  }

  async getAssignments(gymId: string, status?: string, coachId?: string) {
    const where: any = { gymId };
    if (status) where.status = status;
    if (coachId) where.coachId = coachId;

    return this.prisma.fitnessProfileAssignment.findMany({
      where,
      orderBy: { createdAt: "desc" },
      include: {
        coach: { select: { id: true, name: true, email: true } },
        profile: {
          select: {
            id: true,
            memberId: true,
            goals: true,
            medicalConditions: true,
            injuries: true,
            previousGymExperience: true,
            notes: true,
            createdAt: true,
            member: {
              select: {
                id: true,
                name: true,
                phone: true,
                code: true,
                subscriptions: {
                  take: 1,
                  orderBy: { createdAt: "desc" },
                  include: { plan: { select: { id: true, name: true } } },
                },
              },
            },
          },
        },
      },
    });
  }

  async acceptAssignment(gymId: string, assignmentId: string, coachId: string) {
    const assignment = await this.prisma.fitnessProfileAssignment.findFirst({
      where: { id: assignmentId, gymId },
      include: { profile: true },
    });

    if (!assignment) throw new NotFoundException("Assignment not found");
    if (assignment.status !== "PENDING") {
      throw new BadRequestException("NOT_PENDING");
    }
    if (assignment.coachId !== coachId) {
      throw new ForbiddenException("NOT_YOUR_ASSIGNMENT");
    }

    const settings = await this.getGymSettings(gymId);

    return this.prisma.$transaction(async (tx) => {
      // Check if free sessions were already granted for this profile
      const previousAccepted = await tx.fitnessProfileAssignment.findFirst({
        where: {
          profileId: assignment.profileId,
          status: "ACCEPTED",
          id: { not: assignmentId },
        },
      });
      const shouldGrant = !previousAccepted;
      const freeSessionsToGrant = shouldGrant ? settings.freeSessions : 0;

      const updated = await tx.fitnessProfileAssignment.update({
        where: { id: assignmentId },
        data: {
          status: "ACCEPTED",
          respondedAt: new Date(),
        },
      });

      // Upsert CoachTrainee & grant free sessions (only once per profile)
      const existingTrainee = await tx.coachTrainee.findFirst({
        where: {
          gymId,
          coachId,
          memberId: assignment.profile.memberId,
        },
      });

      if (existingTrainee) {
        await tx.coachTrainee.update({
          where: { id: existingTrainee.id },
          data: {
            isActive: true,
            ...(freeSessionsToGrant > 0
              ? { freeSessionsGranted: { increment: freeSessionsToGrant } }
              : {}),
          },
        });
      } else {
        await tx.coachTrainee.create({
          data: {
            gymId,
            coachId,
            memberId: assignment.profile.memberId,
            isActive: true,
            freeSessionsGranted: freeSessionsToGrant,
            freeSessionsUsed: 0,
          },
        });
      }

      const acceptNotif = await tx.notification.create({
        data: {
          gymId,
          recipientType: "ADMIN_BROADCAST",
          recipientId: gymId,
          type: "ASSIGNMENT_ACCEPTED",
          title: "قبول تكليف عضو",
          body: `قبل المدرب تكليف العضو، وتم منح ${settings.freeSessions} جلسات مجانية`,
          dedupeKey: `fit-accept:${assignmentId}`,
        },
      });

      setTimeout(() => {
        this.realtimeGateway.emitNotification(
          gymId,
          NotificationRecipientType.ADMIN_BROADCAST,
          gymId,
          {
            id: acceptNotif.id,
            type: acceptNotif.type,
            title: acceptNotif.title,
            body: acceptNotif.body,
            createdAt: acceptNotif.createdAt.toISOString(),
            isRead: false,
          }
        );
        this.realtimeGateway.emitCoachUpdate(gymId, coachId, {
          reason: "ASSIGNMENT_ACCEPTED",
          scopes: ["dashboard", "assignments", "trainees"],
          memberId: assignment.profile.memberId,
        });
        this.realtimeGateway.emitMemberUpdate(gymId, assignment.profile.memberId, {
          reason: "COACH_ACCEPTED",
          scopes: ["dashboard", "program"],
        });
        this.realtimeGateway.emitStaffUpdate(gymId, {
          reason: "ASSIGNMENT_ACCEPTED",
          scopes: ["coach-ops", "notifications"],
          coachId,
          memberId: assignment.profile.memberId,
        });
      }, 150);

      return updated;
    });
  }

  async rejectAssignment(
    gymId: string,
    assignmentId: string,
    coachId: string,
    dto: RejectFitnessAssignmentDto
  ) {
    const assignment = await this.prisma.fitnessProfileAssignment.findFirst({
      where: { id: assignmentId, gymId },
    });

    if (!assignment) throw new NotFoundException("Assignment not found");
    if (assignment.status !== "PENDING") {
      throw new BadRequestException("NOT_PENDING");
    }
    if (assignment.coachId !== coachId) {
      throw new ForbiddenException("NOT_YOUR_ASSIGNMENT");
    }

    const updated = await this.prisma.fitnessProfileAssignment.update({
      where: { id: assignmentId },
      data: {
        status: "REJECTED",
        rejectionReason: dto.reason,
        respondedAt: new Date(),
      },
    });

    const rejNotif = await this.prisma.notification.create({
      data: {
        gymId,
        recipientType: "ADMIN_BROADCAST",
        recipientId: gymId,
        type: "ASSIGNMENT_REJECTED",
        title: "رفض تكليف عضو",
        body: `اعتذر المدرب عن تكليف العضو لسبب: ${dto.reason}`,
        dedupeKey: `fit-rej:${assignmentId}`,
      },
    });

    this.realtimeGateway.emitNotification(
      gymId,
      NotificationRecipientType.ADMIN_BROADCAST,
      gymId,
      {
        id: rejNotif.id,
        type: rejNotif.type,
        title: rejNotif.title,
        body: rejNotif.body,
        createdAt: rejNotif.createdAt.toISOString(),
        isRead: false,
      }
    );
    this.realtimeGateway.emitCoachUpdate(gymId, coachId, {
      reason: "ASSIGNMENT_REJECTED",
      scopes: ["dashboard", "assignments"],
    });
    this.realtimeGateway.emitStaffUpdate(gymId, {
      reason: "ASSIGNMENT_REJECTED",
      scopes: ["coach-ops", "notifications"],
      coachId,
    });

    // Re-trigger rotation automatically
    await this.triggerRotation(gymId, assignment.profileId);

    return updated;
  }

  async assignManually(
    gymId: string,
    profileId: string,
    dto: AssignFitnessProfileDto,
    actorId: string
  ) {
    const profile = await this.prisma.fitnessProfile.findFirst({
      where: { id: profileId, gymId },
      include: {
        member: true,
      },
    });
    if (!profile) throw new NotFoundException("Profile not found");

    const countInRotation = Boolean(dto.countInRotation);

    const [selectedCoach, prevPending, queueBefore] = await Promise.all([
      this.prisma.staff.findFirst({
        where: { id: dto.coachId, gymId, role: "COACH", isActive: true },
        select: { id: true, name: true },
      }),
      this.prisma.fitnessProfileAssignment.findFirst({
        where: { profileId, status: "PENDING" },
        include: { coach: { select: { id: true, name: true } } },
        orderBy: { createdAt: "desc" },
      }),
      this.prisma.coachRotationQueue.findMany({
        where: { gymId, queueKind: "FITNESS_PROFILE" },
        orderBy: { position: "asc" },
        include: { coach: { select: { id: true, name: true } } },
      }),
    ]);

    if (!selectedCoach) {
      throw new NotFoundException("الكابتن المختار غير موجود أو غير نشط");
    }

    const firstInQueueBefore = queueBefore[0]?.coach || null;

    const assignment = await this.prisma.$transaction(async (tx) => {
      // Mark all pending assignments as SUPERSEDED
      await tx.fitnessProfileAssignment.updateMany({
        where: { profileId, status: "PENDING" },
        data: { status: "SUPERSEDED" },
      });

      // Create MANUAL PENDING assignment (with explicit countsForRotation flag!)
      const createdAssignment = await tx.fitnessProfileAssignment.create({
        data: {
          gymId,
          profileId,
          coachId: dto.coachId,
          source: "MANUAL",
          countsForRotation: countInRotation,
          status: "PENDING",
          createdById: actorId,
        },
      });

      // If counted in rotation (Manual Override INSIDE Rotation), advance coach to back of FITNESS_PROFILE queue ONLY!
      // Never touches the PT rotation queue.
      if (countInRotation) {
        const activeCoaches = await tx.staff.findMany({
          where: { gymId, role: "COACH", isActive: true },
          select: { id: true },
        });
        const queueEntries = await tx.coachRotationQueue.findMany({
          where: { gymId, queueKind: "FITNESS_PROFILE" },
          orderBy: { position: "asc" },
        });
        const queue: QueueEntry[] = queueEntries.map((q) => ({
          coachId: q.coachId,
          position: q.position,
        }));
        const existingIds = new Set(queue.map((q) => q.coachId));
        let maxPos =
          queue.length > 0 ? Math.max(...queue.map((q) => q.position)) : -1;
        for (const c of activeCoaches) {
          if (!existingIds.has(c.id)) {
            maxPos += 1;
            queue.push({ coachId: c.id, position: maxPos });
          }
        }
        const updatedQueue = moveToBack(queue, dto.coachId);
        for (const q of updatedQueue) {
          await tx.coachRotationQueue.upsert({
            where: {
              gymId_coachId_queueKind: {
                gymId,
                coachId: q.coachId,
                queueKind: "FITNESS_PROFILE",
              },
            },
            create: {
              gymId,
              coachId: q.coachId,
              queueKind: "FITNESS_PROFILE",
              position: q.position,
            },
            update: { position: q.position },
          });
        }
      }

      // Send notification to the assigned coach
      const memberName = profile.member?.name || "عضو جديد";
      const notifTitle = countInRotation
        ? "ترشيح عضو جديد (روتيشن — تعيين يدوي) 🎯"
        : "ترشيح عضو جديد (خارج الروتيشن) 🔔";
      const notifBody = countInRotation
        ? `تم تكليف العضو الجديد ${memberName} إليك يدوياً ضمن دور الروتيشن (تم احتساب دور في طابور الفيتنس بروفايل). يرجى مراجعة الطلب وقبوله.`
        : `تم تكليف العضو الجديد ${memberName} إليك يدوياً خارج الروتيشن (لا يُحسب دور في الطابور). يرجى مراجعة الطلب وقبوله.`;

      const manualNotif = await tx.notification.create({
        data: {
          gymId,
          recipientType: "STAFF",
          recipientId: dto.coachId,
          type: "NEW_MEMBER_ASSIGNMENT",
          title: notifTitle,
          body: notifBody,
          dedupeKey: `fit-manual-assign:${createdAssignment.id}`,
        },
      });

      setTimeout(() => {
        this.realtimeGateway.emitNotification(
          gymId,
          NotificationRecipientType.STAFF,
          dto.coachId,
          {
            id: manualNotif.id,
            type: manualNotif.type,
            title: manualNotif.title,
            body: manualNotif.body,
            createdAt: manualNotif.createdAt.toISOString(),
            isRead: false,
          }
        );
        this.realtimeGateway.emitCoachUpdate(gymId, dto.coachId, {
          reason: countInRotation
            ? "FITNESS_ROTATION_OVERRIDE"
            : "FITNESS_MANUAL_ASSIGNED",
          scopes: ["dashboard", "assignments", "notifications"],
          memberId: profile.memberId,
          title: manualNotif.title,
          body: manualNotif.body,
        });
        this.realtimeGateway.emitStaffUpdate(gymId, {
          reason: countInRotation
            ? "FITNESS_ROTATION_OVERRIDE"
            : "FITNESS_MANUAL_ASSIGNED",
          scopes: ["coach-ops"],
          coachId: dto.coachId,
          memberId: profile.memberId,
        });
      }, 150);

      return createdAssignment;
    });

    await this.auditService.logSafe({
      gymId,
      actorId,
      action: countInRotation
        ? "ROTATION_OVERRIDE_FITNESS"
        : "MANUAL_COACH_ASSIGNED_FITNESS",
      entityType: "FitnessProfile",
      entityId: profileId,
      before: {
        previousPendingCoachId: prevPending?.coachId || null,
        previousPendingCoachName: prevPending?.coach?.name || null,
        queueLeaderCoachId: firstInQueueBefore?.id || null,
        queueLeaderCoachName: firstInQueueBefore?.name || null,
      },
      after: {
        memberId: profile.memberId,
        memberName: profile.member?.name || null,
        memberCode: profile.member?.code || null,
        assignedCoachId: selectedCoach.id,
        assignedCoachName: selectedCoach.name,
        queueKind: "FITNESS_PROFILE",
        countInRotation,
        overrideReason: dto.overrideReason?.trim() || null,
      },
    });

    return assignment;
  }

  async getFitnessProfile(gymId: string, memberId: string) {
    return this.prisma.fitnessProfile.findUnique({
      where: { memberId },
      include: {
        member: { select: { id: true, name: true, phone: true } },
        assignments: {
          include: { coach: { select: { id: true, name: true, email: true } } },
          orderBy: { createdAt: "desc" },
        },
      },
    });
  }

  async updateFitnessProfile(gymId: string, memberId: string, dto: UpdateFitnessProfileDto) {
    return this.prisma.fitnessProfile.upsert({
      where: { memberId },
      create: {
        gymId,
        memberId,
        ...dto,
      },
      update: {
        ...dto,
      },
    });
  }

  async getAssessments(gymId: string, memberId: string) {
    return this.prisma.fitnessAssessment.findMany({
      where: { gymId, memberId },
      orderBy: { assessmentDate: "desc" },
    });
  }

  async createAssessment(
    gymId: string,
    memberId: string,
    dto: CreateFitnessAssessmentDto,
    actorId?: string
  ) {
    return this.prisma.fitnessAssessment.create({
      data: {
        gymId,
        memberId,
        metrics: dto.metrics as any,
        assessmentDate: dto.assessmentDate ? new Date(dto.assessmentDate) : new Date(),
        createdById: actorId,
      },
    });
  }

  async getRotationQueue(gymId: string, queueKind: "FITNESS_PROFILE" | "PT" = "FITNESS_PROFILE") {
    const settings = await this.getGymSettings(gymId);
    const now = new Date();

    // 1. Ensure all active coaches are in this specific queueKind
    const activeCoaches = await this.prisma.staff.findMany({
      where: { gymId, role: "COACH", isActive: true },
      select: { id: true },
    });

    const existingQueue = await this.prisma.coachRotationQueue.findMany({
      where: { gymId, queueKind },
      select: { coachId: true, position: true },
    });
    const existingIds = new Set(existingQueue.map((q) => q.coachId));
    let maxPos = existingQueue.reduce((max, q) => Math.max(max, q.position), 0);

    for (const c of activeCoaches) {
      if (!existingIds.has(c.id)) {
        maxPos += 1;
        await this.prisma.coachRotationQueue.upsert({
          where: { gymId_coachId_queueKind: { gymId, coachId: c.id, queueKind } },
          create: { gymId, coachId: c.id, queueKind, position: maxPos },
          update: {},
        });
      }
    }

    const [queue, allShifts, activeBreaks, traineeCounts, fitnessRotCounts, ptRotCounts] =
      await Promise.all([
        this.prisma.coachRotationQueue.findMany({
          where: { gymId, queueKind },
          orderBy: { position: "asc" },
          include: {
            coach: { select: { id: true, name: true, email: true, role: true, isActive: true } },
          },
        }),
        this.prisma.coachShift.findMany({
          where: { gymId, isActive: true },
        }),
        this.prisma.coachBreak.findMany({
          where: { gymId, status: "ACTIVE" },
        }),
        this.prisma.coachTrainee.groupBy({
          by: ["coachId"],
          where: { gymId, isActive: true },
          _count: { id: true },
        }),
        this.prisma.fitnessProfileAssignment.groupBy({
          by: ["coachId"],
          where: {
            gymId,
            source: "ROTATION",
            status: { in: ["PENDING", "ACCEPTED", "REJECTED"] },
          },
          _count: { id: true },
        }),
        this.prisma.coachAssignment.groupBy({
          by: ["coachId"],
          where: {
            subscription: { gymId, status: "ACTIVE" },
            toDate: null,
            reason: "AUTO_ROTATION",
          },
          _count: { id: true },
        }),
      ]);

    const activeBreakCoachIds = new Set(activeBreaks.map((b) => b.coachId));
    const traineeMap = new Map<string, number>(traineeCounts.map((t) => [t.coachId, t._count.id]));
    const fitnessRotMap = new Map<string, number>(
      fitnessRotCounts.map((t) => [t.coachId, t._count.id])
    );
    const ptRotMap = new Map<string, number>(ptRotCounts.map((t) => [t.coachId, t._count.id]));

    return queue.map((item: any) => {
      const coachShifts: CoachShiftRow[] = allShifts
        .filter((s: any) => s.coachId === item.coachId)
        .map((s: any) => ({
          coachId: s.coachId,
          dayOfWeek: s.dayOfWeek,
          startTime: s.startTime,
          endTime: s.endTime,
          isActive: s.isActive,
        }));

      const onShift = isOnShift(coachShifts, now, settings.timezone);
      const onBreak = activeBreakCoachIds.has(item.coachId);
      const activeTraineesCount = traineeMap.get(item.coachId) ?? 0;

      return {
        ...item,
        queueKind,
        onShift,
        onBreak,
        activeTraineesCount,
        fitnessRotationCount: fitnessRotMap.get(item.coachId) ?? 0,
        ptRotationCount: ptRotMap.get(item.coachId) ?? 0,
      };
    });
  }

  /**
   * Suggests the fairest coach for a Private Training (PT) or Premium/Bundle (Gym+PT) subscription
   * using the dedicated PT rotation queue (strictly isolated from the FITNESS_PROFILE queue):
   * 1. Active coaches on-shift and not on break.
   * 2. Lowest PT rotation count gets top priority.
   * 3. PT queue position is used as tie-breaker.
   */
  async suggestCoachForPt(gymId: string, memberId?: string, tx?: any) {
    const prismaClient = tx || this.prisma;
    const settings = await this.getGymSettings(gymId, prismaClient);
    const now = new Date();

    // 1. Get all active coaches for this gym
    const coaches = await prismaClient.staff.findMany({
      where: { gymId, role: "COACH", isActive: true },
      select: { id: true, name: true, email: true, role: true, isActive: true },
    });

    if (coaches.length === 0) {
      return { recommendedCoach: null, candidates: [], reason: "NO_ACTIVE_COACHES" };
    }

    // 2. Ensure all active coaches exist in the dedicated PT queue
    const existingQueue = await prismaClient.coachRotationQueue.findMany({
      where: { gymId, queueKind: "PT" },
      orderBy: { position: "asc" },
    });
    const existingCoachIds = new Set(existingQueue.map((q: any) => q.coachId));
    let maxPos = existingQueue.reduce((max: number, q: any) => Math.max(max, q.position), 0);

    for (const coach of coaches) {
      if (!existingCoachIds.has(coach.id)) {
        maxPos += 1;
        await prismaClient.coachRotationQueue.upsert({
          where: { gymId_coachId_queueKind: { gymId, coachId: coach.id, queueKind: "PT" } },
          create: { gymId, coachId: coach.id, queueKind: "PT", position: maxPos },
          update: {},
        });
      }
    }

    // 3. Fetch shifts, breaks, PT queue, active trainees, and active PT rotation assignments
    const [allShifts, activeBreaks, queueEntries, activeTraineeCounts, ptRotationCounts] = await Promise.all([
      prismaClient.coachShift.findMany({
        where: { gymId, isActive: true },
      }),
      prismaClient.coachBreak.findMany({
        where: { gymId, status: "ACTIVE" },
      }),
      prismaClient.coachRotationQueue.findMany({
        where: { gymId, queueKind: "PT" },
        orderBy: { position: "asc" },
      }),
      prismaClient.coachTrainee.groupBy({
        by: ["coachId"],
        where: { gymId, isActive: true },
        _count: { id: true },
      }),
      prismaClient.coachAssignment.groupBy({
        by: ["coachId"],
        where: {
          subscription: { gymId, status: "ACTIVE" },
          toDate: null,
          reason: "AUTO_ROTATION",
        },
        _count: { id: true },
      }),
    ]);

    const activeBreakCoachIds = new Set(activeBreaks.map((b: any) => b.coachId));
    const traineeCountMap = new Map<string, number>(
      activeTraineeCounts.map((t: any) => [t.coachId, t._count.id])
    );
    const ptRotationCountMap = new Map<string, number>(
      ptRotationCounts.map((t: any) => [t.coachId, t._count.id])
    );

    const rotationCoaches: RotationCoach[] = coaches.map((c: any) => {
      const coachShifts: CoachShiftRow[] = allShifts
        .filter((s: any) => s.coachId === c.id)
        .map((s: any) => ({
          coachId: s.coachId,
          dayOfWeek: s.dayOfWeek,
          startTime: s.startTime,
          endTime: s.endTime,
          isActive: s.isActive,
        }));

      const onShift = isOnShift(coachShifts, now, settings.timezone);
      const onBreak = activeBreakCoachIds.has(c.id);

      return {
        id: c.id,
        isActive: c.isActive,
        onShift,
        onBreak,
        // Fairness: only PT subscriptions assigned via ROTATION count toward rotation turns!
        // Manual assignments requested by members do not consume or count as rotation turns.
        assignmentsCount: ptRotationCountMap.get(c.id) ?? 0,
      };
    });

    const queue: QueueEntry[] = queueEntries.map((q: any) => ({
      coachId: q.coachId,
      position: q.position,
    }));

    // Domain recommendation
    const recommendation = recommendCoach({
      coaches: rotationCoaches,
      queue,
      rejectedCoachIds: [],
    });

    const targetCoachId = recommendation.coachId;
    const reason = recommendation.reason;

    const posMap = new Map(queue.map((q) => [q.coachId, q.position]));
    const candidates = coaches.map((c: any) => {
      const rc = rotationCoaches.find((r) => r.id === c.id);
      return {
        id: c.id,
        name: c.name,
        email: c.email,
        isOnShift: Boolean(rc?.onShift),
        onBreak: Boolean(rc?.onBreak),
        activeTraineesCount: traineeCountMap.get(c.id) ?? 0,
        ptRotationCount: ptRotationCountMap.get(c.id) ?? 0,
        queuePosition: posMap.get(c.id) ?? 999,
        isRecommended: c.id === targetCoachId,
      };
    }).sort((a: any, b: any) => {
      if (a.isRecommended) return -1;
      if (b.isRecommended) return 1;
      if (a.isOnShift !== b.isOnShift) return a.isOnShift ? -1 : 1;
      if (a.ptRotationCount !== b.ptRotationCount) return a.ptRotationCount - b.ptRotationCount;
      return a.queuePosition - b.queuePosition;
    });

    const recCandidate = candidates.find((c: any) => c.id === targetCoachId) || null;

    return {
      recommendedCoach: recCandidate ? { ...recCandidate, reason } : null,
      candidates,
    };
  }

  async updateRotationQueue(
    gymId: string,
    dto: UpdateRotationQueueDto,
    actorId?: string
  ) {
    const queueKind = dto.queueKind === "PT" ? "PT" : "FITNESS_PROFILE";
    const beforeQueue = await this.prisma.coachRotationQueue.findMany({
      where: { gymId, queueKind },
      orderBy: { position: "asc" },
      include: { coach: { select: { id: true, name: true } } },
    });

    for (const item of dto.queue) {
      await this.prisma.coachRotationQueue.upsert({
        where: { gymId_coachId_queueKind: { gymId, coachId: item.coachId, queueKind } },
        create: { gymId, coachId: item.coachId, queueKind, position: item.position },
        update: { position: item.position },
      });
    }

    const updated = await this.getRotationQueue(gymId, queueKind);
    await this.auditService.logSafe({
      gymId,
      actorId: actorId || null,
      action: "ROTATION_QUEUE_UPDATED",
      entityType: "RotationQueue",
      entityId: queueKind,
      before: {
        queueKind,
        order: beforeQueue.map((q) => ({
          coachId: q.coachId,
          coachName: q.coach?.name || null,
          position: q.position,
        })),
      },
      after: {
        queueKind,
        order: updated.map((q: { coachId: string; name?: string; position: number }) => ({
          coachId: q.coachId,
          coachName: q.name || null,
          position: q.position,
        })),
      },
    });

    return updated;
  }
}
