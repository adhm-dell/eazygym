import { http } from "../../lib/api";
import type { AuditLogListResponse, Staff } from "@gym/contracts";

export const auditApi = {
  list: (params: {
    category?: string;
    action?: string;
    entityType?: string;
    actorId?: string;
    fromDate?: string;
    toDate?: string;
    q?: string;
    page?: number;
    limit?: number;
  }) => {
    const qs = new URLSearchParams();
    if (params.category && params.category !== "ALL") qs.set("category", params.category);
    if (params.action) qs.set("action", params.action);
    if (params.entityType) qs.set("entityType", params.entityType);
    if (params.actorId) qs.set("actorId", params.actorId);
    if (params.fromDate) qs.set("fromDate", params.fromDate);
    if (params.toDate) qs.set("toDate", params.toDate);
    if (params.q?.trim()) qs.set("q", params.q.trim());
    if (params.page) qs.set("page", String(params.page));
    if (params.limit) qs.set("limit", String(params.limit));
    return http.get<AuditLogListResponse>(`/audit?${qs.toString()}`);
  },
  listStaff: () => http.get<Staff[]>("/staff"),
};
