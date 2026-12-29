import {
  WebSocketGateway,
  WebSocketServer,
  OnGatewayConnection,
  OnGatewayDisconnect,
} from "@nestjs/websockets";
import { Injectable, Logger } from "@nestjs/common";
import { JwtService } from "@nestjs/jwt";
import type { Server, Socket } from "socket.io";
import { NotificationRecipientType } from "@gym/db";
import type { ChatMessageItem } from "@gym/contracts";
import { ENV } from "../../config/env";

export interface RealtimeNotificationPayload {
  id: string;
  type: string;
  title: string;
  body: string;
  createdAt: string;
  isRead: boolean;
}

export type CoachUpdateScope =
  | "dashboard"
  | "trainees"
  | "assignments"
  | "commission"
  | "breaks"
  | "sessions"
  | "notifications";

export type MemberUpdateScope =
  | "dashboard"
  | "subscriptions"
  | "program"
  | "wallet"
  | "notifications";

export type StaffUpdateScope =
  | "coach-ops"
  | "notifications"
  | "dashboard"
  | "checkins"
  | "breaks"
  | "subscriptions";

export interface CoachUpdatedPayload {
  reason: string;
  scopes: CoachUpdateScope[];
  memberId?: string;
  title?: string;
  body?: string;
  timestamp: string;
}

export interface MemberUpdatedPayload {
  reason: string;
  scopes: MemberUpdateScope[];
  title?: string;
  body?: string;
  timestamp: string;
}

export interface StaffUpdatedPayload {
  reason: string;
  scopes: StaffUpdateScope[];
  memberId?: string;
  coachId?: string;
  title?: string;
  body?: string;
  timestamp: string;
}

@Injectable()
@WebSocketGateway({
  namespace: "/realtime",
  cors: {
    origin: true,
    credentials: true,
  },
})
export class RealtimeGateway
  implements OnGatewayConnection, OnGatewayDisconnect
{
  private readonly logger = new Logger(RealtimeGateway.name);

  @WebSocketServer()
  server?: Server;

  constructor(private readonly jwtService: JwtService) {}

  private extractToken(client: Socket): string | null {
    const authToken = client.handshake.auth?.token;
    if (typeof authToken === "string" && authToken.trim()) {
      return authToken.trim();
    }
    const headerAuth = client.handshake.headers?.authorization;
    if (typeof headerAuth === "string" && headerAuth.startsWith("Bearer ")) {
      return headerAuth.slice(7).trim();
    }
    const queryToken = client.handshake.query?.token;
    if (typeof queryToken === "string" && queryToken.trim()) {
      return queryToken.trim();
    }
    return null;
  }

  async handleConnection(client: Socket) {
    try {
      const token = this.extractToken(client);
      if (!token) {
        client.disconnect(true);
        return;
      }

      const payload = await this.jwtService.verifyAsync<{
        sub: string;
        role: string;
        gymId?: string | null;
      }>(token, { secret: ENV.JWT_SECRET });

      if (!payload?.sub || !payload?.role) {
        client.disconnect(true);
        return;
      }

      const gymId = payload.gymId || "global";
      client.data = {
        userId: payload.sub,
        role: payload.role,
        gymId,
      };

      // Strict tenant-scoped rooms
      await client.join(`gym:${gymId}`);
      await client.join(`user:${gymId}:${payload.sub}`);

      if (payload.role === "GYM_ADMIN" || payload.role === "SUPER_ADMIN") {
        await client.join(`gym:${gymId}:admins`);
      }
      if (
        payload.role === "GYM_ADMIN" ||
        payload.role === "SUPER_ADMIN" ||
        payload.role === "RECEPTION" ||
        payload.role === "BAR_CASHIER"
      ) {
        await client.join(`gym:${gymId}:staff`);
      }
      if (payload.role === "COACH") {
        await client.join(`gym:${gymId}:coaches`);
      }

      client.emit("realtime:ready", {
        userId: payload.sub,
        role: payload.role,
        gymId,
        connectedAt: new Date().toISOString(),
      });
    } catch {
      client.disconnect(true);
    }
  }

  handleDisconnect(client: Socket) {
    if (client.data?.userId) {
      this.logger.debug(
        `Disconnected ${client.data.role}:${client.data.userId} (gym ${client.data.gymId})`
      );
    }
  }

  emitNotification(
    gymId: string,
    recipientType: NotificationRecipientType,
    recipientId: string,
    payload: RealtimeNotificationPayload
  ) {
    if (!this.server) return;
    if (recipientType === NotificationRecipientType.ADMIN_BROADCAST) {
      this.server.to(`gym:${gymId}:admins`).emit("notification:new", payload);
      return;
    }
    this.server
      .to(`user:${gymId}:${recipientId}`)
      .emit("notification:new", payload);
  }

  emitCoachUpdate(
    gymId: string,
    coachId: string,
    payload: Omit<CoachUpdatedPayload, "timestamp">
  ) {
    if (!this.server || !coachId) return;
    this.server.to(`user:${gymId}:${coachId}`).emit("coach:updated", {
      ...payload,
      timestamp: new Date().toISOString(),
    });
  }

  emitAllCoachesUpdate(
    gymId: string,
    payload: Omit<CoachUpdatedPayload, "timestamp">
  ) {
    if (!this.server) return;
    this.server.to(`gym:${gymId}:coaches`).emit("coach:updated", {
      ...payload,
      timestamp: new Date().toISOString(),
    });
  }

  emitMemberUpdate(
    gymId: string,
    memberId: string,
    payload: Omit<MemberUpdatedPayload, "timestamp">
  ) {
    if (!this.server || !memberId) return;
    this.server.to(`user:${gymId}:${memberId}`).emit("member:updated", {
      ...payload,
      timestamp: new Date().toISOString(),
    });
  }

  emitStaffUpdate(
    gymId: string,
    payload: Omit<StaffUpdatedPayload, "timestamp">
  ) {
    if (!this.server) return;
    this.server
      .to(`gym:${gymId}:staff`)
      .to(`gym:${gymId}:admins`)
      .emit("staff:updated", {
        ...payload,
        timestamp: new Date().toISOString(),
      });
  }

  emitChatMessage(
    gymId: string,
    coachId: string,
    memberId: string,
    payload: {
      conversationId: string;
      message: ChatMessageItem;
      senderName: string;
    }
  ) {
    if (!this.server) return;
    this.server
      .to(`user:${gymId}:${coachId}`)
      .to(`user:${gymId}:${memberId}`)
      .emit("chat:message", payload);
  }

  emitChatRead(
    gymId: string,
    coachId: string,
    memberId: string,
    payload: {
      conversationId: string;
      readerRole: "COACH" | "MEMBER";
      readAt: string;
    }
  ) {
    if (!this.server) return;
    this.server
      .to(`user:${gymId}:${coachId}`)
      .to(`user:${gymId}:${memberId}`)
      .emit("chat:read", payload);
  }
}
