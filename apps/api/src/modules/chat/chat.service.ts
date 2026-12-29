import {
  Injectable,
  NotFoundException,
  ForbiddenException,
  BadRequestException,
} from "@nestjs/common";
import * as fs from "fs";
import * as path from "path";
import * as crypto from "crypto";
import { PrismaService } from "../../prisma/prisma.service";
import { NotificationsService } from "../notifications/notifications.service";
import { RealtimeGateway } from "../realtime/realtime.gateway";
import { ChatSenderType, NotificationRecipientType } from "@gym/db";
import type {
  ChatConversationItem,
  ChatMessageItem,
  SendChatMessageDto,
  StartChatConversationDto,
} from "@gym/contracts";

interface ChatUserContext {
  id: string;
  role: string;
  gymId: string;
}

@Injectable()
export class ChatService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly notificationsService: NotificationsService,
    private readonly realtimeGateway: RealtimeGateway
  ) {}

  /**
   * Verify that a coach and a member have an active/valid coaching relationship in this gym
   * (via CoachTrainee, active Subscription CoachAssignment, accepted FitnessProfileAssignment,
   * or an existing ChatConversation).
   */
  private async verifyCoachMemberRelationship(
    gymId: string,
    coachId: string,
    memberId: string
  ): Promise<boolean> {
    const [trainee, subAssign, fitAssign, existingConv] = await Promise.all([
      this.prisma.coachTrainee.findFirst({
        where: { gymId, coachId, memberId, isActive: true },
        select: { id: true },
      }),
      this.prisma.coachAssignment.findFirst({
        where: {
          coachId,
          toDate: null,
          subscription: { gymId, memberId },
        },
        select: { id: true },
      }),
      this.prisma.fitnessProfileAssignment.findFirst({
        where: {
          gymId,
          coachId,
          status: "ACCEPTED",
          profile: { memberId },
        },
        select: { id: true },
      }),
      this.prisma.chatConversation.findUnique({
        where: {
          gymId_coachId_memberId: { gymId, coachId, memberId },
        },
        select: { id: true },
      }),
    ]);

    return Boolean(trainee || subAssign || fitAssign || existingConv);
  }

  /**
   * List all conversations + eligible contacts for a COACH or MEMBER,
   * sorted by most recent message, with unread counts per thread and total.
   */
  async listConversations(user: ChatUserContext): Promise<{
    totalUnreadCount: number;
    items: ChatConversationItem[];
  }> {
    const { gymId, id: userId, role } = user;
    const isCoach = role === "COACH";
    const isMember = role === "MEMBER";

    if (!isCoach && !isMember) {
      throw new ForbiddenException("المحادثات متاحة للمدربين والأعضاء فقط");
    }

    const existingConvs = await this.prisma.chatConversation.findMany({
      where: isCoach ? { gymId, coachId: userId } : { gymId, memberId: userId },
      include: {
        coach: { select: { id: true, name: true } },
        member: { select: { id: true, name: true, code: true, phone: true } },
      },
      orderBy: [{ lastMessageAt: "desc" }, { updatedAt: "desc" }],
    });

    // Compute unread counts per conversation (messages sent by the OTHER party where readAt is null)
    const convIds = existingConvs.map((c) => c.id);
    const incomingSenderType = isCoach
      ? ChatSenderType.MEMBER
      : ChatSenderType.COACH;

    const unreadGroups =
      convIds.length > 0
        ? await this.prisma.chatMessage.groupBy({
            by: ["conversationId"],
            where: {
              gymId,
              conversationId: { in: convIds },
              senderType: incomingSenderType,
              readAt: null,
            },
            _count: { id: true },
          })
        : [];

    const unreadMap = new Map<string, number>();
    for (const g of unreadGroups) {
      unreadMap.set(g.conversationId, g._count.id);
    }

    const itemsByPair = new Map<string, ChatConversationItem>();

    for (const c of existingConvs) {
      const pairKey = `${c.coachId}:${c.memberId}`;
      itemsByPair.set(pairKey, {
        id: c.id,
        coachId: c.coachId,
        coachName: c.coach.name,
        memberId: c.memberId,
        memberName: c.member.name,
        memberCode: c.member.code,
        memberPhone: c.member.phone,
        lastMessageAt: c.lastMessageAt ? c.lastMessageAt.toISOString() : null,
        lastMessagePreview: c.lastMessagePreview || null,
        unreadCount: unreadMap.get(c.id) || 0,
      });
    }

    // Merge eligible contacts who haven't sent a first message yet
    if (isCoach) {
      const [coachInfo, trainees, subAssigns, fitAssigns] = await Promise.all([
        this.prisma.staff.findFirst({
          where: { id: userId, gymId },
          select: { id: true, name: true },
        }),
        this.prisma.coachTrainee.findMany({
          where: { gymId, coachId: userId, isActive: true },
          include: {
            member: { select: { id: true, name: true, code: true, phone: true } },
          },
        }),
        this.prisma.coachAssignment.findMany({
          where: { coachId: userId, toDate: null, subscription: { gymId } },
          include: {
            subscription: {
              include: {
                member: { select: { id: true, name: true, code: true, phone: true } },
              },
            },
          },
        }),
        this.prisma.fitnessProfileAssignment.findMany({
          where: { gymId, coachId: userId, status: "ACCEPTED" },
          include: {
            profile: {
              include: {
                member: { select: { id: true, name: true, code: true, phone: true } },
              },
            },
          },
        }),
      ]);

      const coachName = coachInfo?.name || "المدرب";
      const allMembers = [
        ...trainees.map((t) => t.member),
        ...subAssigns.map((a) => a.subscription.member),
        ...fitAssigns.map((f) => f.profile.member),
      ];

      for (const m of allMembers) {
        if (!m) continue;
        const pairKey = `${userId}:${m.id}`;
        if (!itemsByPair.has(pairKey)) {
          itemsByPair.set(pairKey, {
            id: null,
            coachId: userId,
            coachName,
            memberId: m.id,
            memberName: m.name,
            memberCode: m.code,
            memberPhone: m.phone,
            lastMessageAt: null,
            lastMessagePreview: null,
            unreadCount: 0,
          });
        }
      }
    } else if (isMember) {
      const [memberInfo, trainees, subAssigns, fitAssigns] = await Promise.all([
        this.prisma.member.findFirst({
          where: { id: userId, gymId },
          select: { id: true, name: true, code: true, phone: true },
        }),
        this.prisma.coachTrainee.findMany({
          where: { gymId, memberId: userId, isActive: true },
          include: { coach: { select: { id: true, name: true, isActive: true } } },
        }),
        this.prisma.coachAssignment.findMany({
          where: { toDate: null, subscription: { gymId, memberId: userId } },
          include: { coach: { select: { id: true, name: true, isActive: true } } },
        }),
        this.prisma.fitnessProfileAssignment.findMany({
          where: { gymId, status: "ACCEPTED", profile: { memberId: userId } },
          include: { coach: { select: { id: true, name: true, isActive: true } } },
        }),
      ]);

      const allCoaches = [
        ...trainees.map((t) => t.coach),
        ...subAssigns.map((a) => a.coach),
        ...fitAssigns.map((f) => f.coach),
      ];

      for (const coach of allCoaches) {
        if (!coach || !coach.isActive) continue;
        const pairKey = `${coach.id}:${userId}`;
        if (!itemsByPair.has(pairKey)) {
          itemsByPair.set(pairKey, {
            id: null,
            coachId: coach.id,
            coachName: coach.name,
            memberId: userId,
            memberName: memberInfo?.name || "المتدرب",
            memberCode: memberInfo?.code || "",
            memberPhone: memberInfo?.phone,
            lastMessageAt: null,
            lastMessagePreview: null,
            unreadCount: 0,
          });
        }
      }
    }

    const items = Array.from(itemsByPair.values()).sort((a, b) => {
      if (a.unreadCount !== b.unreadCount) return b.unreadCount - a.unreadCount;
      if (a.lastMessageAt && b.lastMessageAt) {
        return new Date(b.lastMessageAt).getTime() - new Date(a.lastMessageAt).getTime();
      }
      if (a.lastMessageAt) return -1;
      if (b.lastMessageAt) return 1;
      return (a.memberName || a.coachName).localeCompare(b.memberName || b.coachName, "ar");
    });

    const totalUnreadCount = items.reduce((sum, i) => sum + i.unreadCount, 0);

    return {
      totalUnreadCount,
      items,
    };
  }

  async getOrCreateConversation(
    user: ChatUserContext,
    dto: StartChatConversationDto
  ): Promise<ChatConversationItem> {
    const { gymId, id: userId, role } = user;
    let coachId = "";
    let memberId = "";

    if (role === "COACH") {
      if (!dto.memberId) {
        throw new BadRequestException("يرجى تحديد المتدرب لبدء المحادثة");
      }
      coachId = userId;
      memberId = dto.memberId;
    } else if (role === "MEMBER") {
      if (!dto.coachId) {
        throw new BadRequestException("يرجى تحديد الكابتن لبدء المحادثة");
      }
      coachId = dto.coachId;
      memberId = userId;
    } else {
      throw new ForbiddenException("المحادثات متاحة للمدربين والأعضاء فقط");
    }

    const allowed = await this.verifyCoachMemberRelationship(gymId, coachId, memberId);
    if (!allowed) {
      throw new ForbiddenException({
        statusCode: 403,
        code: "CHAT_NOT_ALLOWED",
        message: "يمكن المحادثة فقط بين الكابتن والمتدربين المسندين إليه",
      });
    }

    const conv = await this.prisma.chatConversation.upsert({
      where: {
        gymId_coachId_memberId: { gymId, coachId, memberId },
      },
      update: {},
      create: {
        gymId,
        coachId,
        memberId,
      },
      include: {
        coach: { select: { id: true, name: true } },
        member: { select: { id: true, name: true, code: true, phone: true } },
      },
    });

    const incomingSenderType =
      role === "COACH" ? ChatSenderType.MEMBER : ChatSenderType.COACH;
    const unreadCount = await this.prisma.chatMessage.count({
      where: {
        gymId,
        conversationId: conv.id,
        senderType: incomingSenderType,
        readAt: null,
      },
    });

    return {
      id: conv.id,
      coachId: conv.coachId,
      coachName: conv.coach.name,
      memberId: conv.memberId,
      memberName: conv.member.name,
      memberCode: conv.member.code,
      memberPhone: conv.member.phone,
      lastMessageAt: conv.lastMessageAt ? conv.lastMessageAt.toISOString() : null,
      lastMessagePreview: conv.lastMessagePreview || null,
      unreadCount,
    };
  }

  private async getAuthorizedConversation(
    user: ChatUserContext,
    conversationId: string
  ) {
    const conv = await this.prisma.chatConversation.findFirst({
      where: { id: conversationId, gymId: user.gymId },
      include: {
        coach: { select: { id: true, name: true } },
        member: { select: { id: true, name: true, code: true } },
      },
    });

    if (!conv) {
      throw new NotFoundException("المحادثة غير موجودة");
    }

    if (
      (user.role === "COACH" && conv.coachId !== user.id) ||
      (user.role === "MEMBER" && conv.memberId !== user.id) ||
      (user.role !== "COACH" && user.role !== "MEMBER")
    ) {
      throw new ForbiddenException("غير مصرح لك بالوصول لهذه المحادثة");
    }

    return conv;
  }

  async getMessages(
    user: ChatUserContext,
    conversationId: string,
    limit = 60
  ): Promise<{
    conversation: {
      id: string;
      coachId: string;
      coachName: string;
      memberId: string;
      memberName: string;
      memberCode: string;
    };
    messages: ChatMessageItem[];
  }> {
    const conv = await this.getAuthorizedConversation(user, conversationId);

    // Mark incoming unread messages as read automatically when opening thread
    const incomingSenderType =
      user.role === "COACH" ? ChatSenderType.MEMBER : ChatSenderType.COACH;
    const readAt = new Date();
    const markRes = await this.prisma.chatMessage.updateMany({
      where: {
        gymId: user.gymId,
        conversationId: conv.id,
        senderType: incomingSenderType,
        readAt: null,
      },
      data: { readAt },
    });

    if (markRes.count > 0) {
      this.realtimeGateway.emitChatRead(user.gymId, conv.coachId, conv.memberId, {
        conversationId: conv.id,
        readerRole: user.role === "COACH" ? "COACH" : "MEMBER",
        readAt: readAt.toISOString(),
      });
    }

    const rows = await this.prisma.chatMessage.findMany({
      where: { gymId: user.gymId, conversationId: conv.id },
      orderBy: { createdAt: "desc" },
      take: Math.min(100, Math.max(10, limit)),
    });

    // Return oldest -> newest for chat display
    const messages: ChatMessageItem[] = rows.reverse().map((m) => ({
      id: m.id,
      conversationId: m.conversationId,
      senderType: m.senderType,
      senderId: m.senderId,
      body: m.body,
      attachmentUrl: m.attachmentUrl || null,
      attachmentType: (m.attachmentType as "IMAGE" | null) || null,
      readAt: m.readAt ? m.readAt.toISOString() : null,
      createdAt: m.createdAt.toISOString(),
    }));

    return {
      conversation: {
        id: conv.id,
        coachId: conv.coachId,
        coachName: conv.coach.name,
        memberId: conv.memberId,
        memberName: conv.member.name,
        memberCode: conv.member.code,
      },
      messages,
    };
  }

  async uploadImage(
    user: ChatUserContext,
    conversationId: string,
    file?: { mimetype?: string; size?: number; buffer?: Buffer; originalname?: string }
  ): Promise<{ url: string; type: "IMAGE" }> {
    await this.getAuthorizedConversation(user, conversationId);

    if (!file || !file.buffer) {
      throw new BadRequestException("يرجى اختيار صورة للرفع");
    }

    const allowedMimes: Record<string, string> = {
      "image/jpeg": "jpg",
      "image/jpg": "jpg",
      "image/png": "png",
      "image/webp": "webp",
      "image/gif": "gif",
    };

    const ext = file.mimetype ? allowedMimes[file.mimetype.toLowerCase()] : undefined;
    if (!ext) {
      throw new BadRequestException(
        "نوع الملف غير مدعوم. الصيغ المسموحة: JPG, PNG, WEBP, GIF"
      );
    }

    const maxBytes = 5 * 1024 * 1024; // 5MB
    if ((file.size ?? file.buffer.length) > maxBytes) {
      throw new BadRequestException("الحد الأقصى لحجم الصورة هو 5 ميجابايت");
    }

    const safeGymId = user.gymId.replace(/[^a-zA-Z0-9_-]/g, "");
    const dir = path.join(process.cwd(), "uploads", "chat", safeGymId);
    fs.mkdirSync(dir, { recursive: true });

    const filename = `${Date.now()}-${crypto.randomBytes(6).toString("hex")}.${ext}`;
    const fullPath = path.join(dir, filename);
    fs.writeFileSync(fullPath, file.buffer);

    return {
      url: `/api/v1/uploads/chat/${safeGymId}/${filename}`,
      type: "IMAGE",
    };
  }

  async sendMessage(
    user: ChatUserContext,
    conversationId: string,
    dto: SendChatMessageDto
  ): Promise<ChatMessageItem> {
    const conv = await this.getAuthorizedConversation(user, conversationId);
    const body = (dto.body || "").trim();
    const attachmentUrl = dto.attachmentUrl?.trim() || null;
    const attachmentType = attachmentUrl ? dto.attachmentType || "IMAGE" : null;

    if (!body && !attachmentUrl) {
      throw new BadRequestException("يجب كتابة رسالة أو إرفاق صورة");
    }

    const senderType =
      user.role === "COACH" ? ChatSenderType.COACH : ChatSenderType.MEMBER;
    const now = new Date();
    const previewBase = attachmentUrl
      ? body
        ? `📷 ${body}`
        : "📷 صورة"
      : body;
    const preview =
      previewBase.length > 90 ? `${previewBase.slice(0, 90)}...` : previewBase;

    const msg = await this.prisma.$transaction(async (tx) => {
      const created = await tx.chatMessage.create({
        data: {
          conversationId: conv.id,
          gymId: user.gymId,
          senderType,
          senderId: user.id,
          body,
          attachmentUrl,
          attachmentType,
          createdAt: now,
        },
      });

      await tx.chatConversation.update({
        where: { id: conv.id },
        data: {
          lastMessageAt: now,
          lastMessagePreview: preview,
        },
      });

      return created;
    });

    const item: ChatMessageItem = {
      id: msg.id,
      conversationId: msg.conversationId,
      senderType: msg.senderType,
      senderId: msg.senderId,
      body: msg.body,
      attachmentUrl: msg.attachmentUrl || null,
      attachmentType: (msg.attachmentType as "IMAGE" | null) || null,
      readAt: null,
      createdAt: msg.createdAt.toISOString(),
    };

    const senderName =
      senderType === ChatSenderType.COACH
        ? `كابتن ${conv.coach.name}`
        : conv.member.name;

    // Push live over WebSocket to both coach and member immediately
    this.realtimeGateway.emitChatMessage(
      user.gymId,
      conv.coachId,
      conv.memberId,
      {
        conversationId: conv.id,
        message: item,
        senderName,
      }
    );

    // Notify the recipient cleanly
    if (senderType === ChatSenderType.COACH) {
      await this.notificationsService
        .createNotification({
          gymId: user.gymId,
          recipientType: NotificationRecipientType.MEMBER,
          recipientId: conv.memberId,
          type: "CHAT_MESSAGE",
          title: `رسالة جديدة من كابتن ${conv.coach.name} 💬`,
          body: preview,
          dedupeKey: `chat:${msg.id}`,
        })
        .catch(() => {});
    } else {
      await this.notificationsService
        .createNotification({
          gymId: user.gymId,
          recipientType: NotificationRecipientType.STAFF,
          recipientId: conv.coachId,
          type: "CHAT_MESSAGE",
          title: `رسالة جديدة من المتدرب ${conv.member.name} 💬`,
          body: preview,
          dedupeKey: `chat:${msg.id}`,
        })
        .catch(() => {});
    }

    return item;
  }

  async markRead(user: ChatUserContext, conversationId: string) {
    const conv = await this.getAuthorizedConversation(user, conversationId);
    const incomingSenderType =
      user.role === "COACH" ? ChatSenderType.MEMBER : ChatSenderType.COACH;

    const readAt = new Date();
    const result = await this.prisma.chatMessage.updateMany({
      where: {
        gymId: user.gymId,
        conversationId: conv.id,
        senderType: incomingSenderType,
        readAt: null,
      },
      data: { readAt },
    });

    if (result.count > 0) {
      this.realtimeGateway.emitChatRead(user.gymId, conv.coachId, conv.memberId, {
        conversationId: conv.id,
        readerRole: user.role === "COACH" ? "COACH" : "MEMBER",
        readAt: readAt.toISOString(),
      });
    }

    return { success: true, updated: result.count };
  }
}
