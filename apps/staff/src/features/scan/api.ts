import { http } from "../../lib/api";

export const scanApi = {
  evaluateDoorScan: async (
    code: string,
    opts?: { now?: Date; subscriptionId?: string; confirmDuplicate?: boolean },
  ) => {
    return http
      .post<any>("/access/scan", {
        code,
        timestamp: opts?.now ? opts.now.toISOString() : undefined,
        subscriptionId: opts?.subscriptionId,
        confirmDuplicate: opts?.confirmDuplicate,
      })
      .catch((err) => {
        if (
          err.code === "MEMBER_NOT_FOUND" ||
          err.statusCode === 404 ||
          err.message?.includes("MEMBER_NOT_FOUND") ||
          err.message?.includes("not found")
        ) {
          return {
            allowed: false,
            reason: "MEMBER_NOT_FOUND",
            member: { id: "unknown", name: "عضو غير مسجل", code },
            subscription: null,
            expiringSoon: false,
            nextAction: "SELL",
          };
        }
        throw err;
      });
  },
  listAccessLogs: async (opts?: { date?: string; limit?: number } | number) => {
    let date: string | undefined;
    let limit: number = 50;
    if (typeof opts === "number") {
      limit = opts;
    } else if (opts) {
      date = opts.date;
      limit = opts.limit ?? 50;
    }
    const params = new URLSearchParams();
    if (date) params.set("date", date);
    if (limit) params.set("limit", String(limit));
    const query = params.toString();
    return http.get<any[]>(`/access/logs${query ? `?${query}` : ""}`);
  },
  deleteLog: async (logId: string) => {
    return http.delete<any>(`/access/logs/${logId}`);
  },
  unfreezeSubscription: async (subscriptionId: string) => {
    return http.post<any>(`/subscriptions/${subscriptionId}/unfreeze`);
  },
  listTodayClassSchedules: async () => {
    return http.get<any[]>("/classes/today").catch(() => []);
  },
  startClass: async (classScheduleId: string) => {
    return http.post<any>(`/classes/${classScheduleId}/start`);
  },
  endClass: async (scheduleOrSessionId: string) => {
    return http.post<any>(`/classes/${scheduleOrSessionId}/end`);
  },

  // ---------------------------------------------------------------------------
  // Services & InBody Attendance APIs
  // ---------------------------------------------------------------------------
  getMemberAllowances: async (memberId: string) => {
    return http.get<{
      member: { id: string; name: string; code: string; phone: string };
      activeSubscriptions: Array<{
        subscriptionId: string;
        planId: string;
        planName: string;
        planKind: string;
        status: string;
        startDate: string;
        endDate: string;
        maxInvitations: number;
        usedInvitations: number;
        remainingInvitations: number;
        freePtSessions: number;
        includedServices: Array<{
          serviceId: string;
          serviceName: string;
          totalAllowed: number | null;
          usedCount: number;
          remaining: number | null;
          isActive: boolean;
        }>;
      }>;
      allServices: Array<{
        id: string;
        name: string;
        price: number;
        sellableAtPos: boolean;
      }>;
    }>(`/services/member-allowances/${memberId}`);
  },

  recordServiceUsage: async (data: {
    memberId: string;
    serviceId: string;
    subscriptionId?: string | null;
    usedAt?: string;
  }) => {
    return http.post<any>("/services/record-usage", data);
  },

  listServiceUsages: async (opts?: {
    date?: string;
    memberId?: string;
    serviceId?: string;
  }) => {
    const params = new URLSearchParams();
    if (opts?.date) params.set("date", opts.date);
    if (opts?.memberId) params.set("memberId", opts.memberId);
    if (opts?.serviceId) params.set("serviceId", opts.serviceId);
    const query = params.toString();
    return http.get<any[]>(`/services/usages${query ? `?${query}` : ""}`);
  },

  deleteServiceUsage: async (id: string) => {
    return http.delete<{ success: boolean; message: string }>(
      `/services/usages/${id}`,
    );
  },

  // ---------------------------------------------------------------------------
  // Visitors Registry & Invitations APIs
  // ---------------------------------------------------------------------------
  searchVisitors: async (q?: string) => {
    const params = new URLSearchParams();
    if (q) params.set("q", q);
    const query = params.toString();
    return http.get<
      Array<{
        id: string;
        name: string;
        phone: string;
        nationalId?: string | null;
        notes: string | null;
        createdAt: string;
        _count?: { attendances: number };
      }>
    >(`/visitors${query ? `?${query}` : ""}`);
  },

  createVisitor: async (data: {
    name: string;
    phone: string;
    notes?: string | null;
  }) => {
    return http.post<any>("/visitors", data);
  },

  checkInVisitor: async (data: {
    visitorId?: string | null;
    invitedByMemberId: string;
    subscriptionId?: string | null;
    newVisitor?: { name: string; phone: string; notes?: string | null } | null;
    guestMemberId?: string | null;
  }) => {
    return http.post<any>("/visitors/check-in", data);
  },

  listVisitorAttendances: async (opts?: {
    date?: string;
    memberId?: string;
    visitorId?: string;
  }) => {
    const params = new URLSearchParams();
    if (opts?.date) params.set("date", opts.date);
    if (opts?.memberId) params.set("memberId", opts.memberId);
    if (opts?.visitorId) params.set("visitorId", opts.visitorId);
    const query = params.toString();
    return http.get<any[]>(`/visitors/attendances${query ? `?${query}` : ""}`);
  },

  deleteVisitorAttendance: async (id: string) => {
    return http.delete<{ success: boolean; message: string }>(
      `/visitors/attendances/${id}`,
    );
  },
};
