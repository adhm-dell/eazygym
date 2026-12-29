import { http } from "../../lib/api";
import type {
  CreateInvoiceDto,
  CollectPaymentDto,
  CreateVoucherDto,
  PromotionPreviewDto,
  InvoiceDetail,
  Product,
  Service,
  Plan,
  Promotion,
  Member,
  Wallet,
  CashVoucher,
  Staff,
  ClassScheduleWithDetails,
} from "@gym/contracts";

export const sellApi = {
  listPlans: async (): Promise<Plan[]> => http.get<Plan[]>("/plans?active=true"),
  listServices: async (): Promise<Service[]> => http.get<Service[]>("/services?active=true"),
  listProducts: async (): Promise<Product[]> => http.get<Product[]>("/products?active=true"),
  getAiPlanOffer: async (): Promise<{
    enabled: boolean;
    price: number;
    durationDays: number;
    dailyLimit: number;
  } | null> => http.get<any>("/gym/ai-plan-offer").catch(() => null),
  listPromotions: async (): Promise<Promotion[]> =>
    http.get<Promotion[]>("/promotions").catch(() => []),
  previewPromotion: async (dto: PromotionPreviewDto): Promise<{
    applicable: boolean;
    promotionId: string;
    promotionName: string;
    discount: number;
    perItem: { id: string; discount: number }[];
  }> => http.post("/promotions/preview", dto),
  listMembersPage: async (
    page = 1,
    limit = 20,
    search?: string,
    compact = false
  ): Promise<{ items: Member[]; total: number; page: number; limit: number; hasMore: boolean }> => {
    const params = new URLSearchParams();
    params.set("page", String(page));
    params.set("limit", String(limit));
    if (search && search.trim()) {
      params.set("search", search.trim());
    }
    if (compact) {
      params.set("compact", "true");
    }
    const res = await http.get<any>(`/members?${params.toString()}`);
    const rawItems = Array.isArray(res) ? res : (res?.items || []);
    const total = typeof res?.total === "number" ? res.total : rawItems.length;
    const items: Member[] = rawItems.map((m: any) => ({
      ...m,
      derivedStatus: m.status || m.derivedStatus || "NO_SUBSCRIPTION",
      totalRemainingDebt: m.totalRemainingDebt ?? 0,
    }));
    return {
      items,
      total,
      page,
      limit,
      hasMore: Array.isArray(res) ? false : page * limit < total,
    };
  },
  listMembers: async (): Promise<Member[]> => {
    const res = await http.get<any>("/members?limit=100");
    const items = Array.isArray(res) ? res : (res?.items || []);
    return items.map((m: any) => ({
      ...m,
      derivedStatus: m.status || m.derivedStatus || "NO_SUBSCRIPTION",
      totalRemainingDebt: m.totalRemainingDebt ?? 0,
    }));
  },
  searchMembers: async (query: string): Promise<Member[]> => {
    const res = await http.get<any>(`/members?search=${encodeURIComponent(query)}&limit=25`);
    const items = Array.isArray(res) ? res : (res?.items || []);
    return items.map((m: any) => ({
      ...m,
      derivedStatus: m.status || m.derivedStatus || "NO_SUBSCRIPTION",
      totalRemainingDebt: m.totalRemainingDebt ?? 0,
    }));
  },
  getMember: async (id: string): Promise<Member | null> =>
    http.get<Member>(`/members/${id}`).catch(() => null),
  getMemberWallet: async (memberId: string): Promise<Wallet> => {
    const mem = await http.get<any>(`/members/${memberId}`).catch(() => null);
    return {
      id: `wallet_${memberId}`,
      gymId: "gym_cairo_01",
      memberId,
      balance: mem?.walletBalance ? Number(mem.walletBalance) : 0,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    } as Wallet;
  },
  listCoaches: async (): Promise<Staff[]> => {
    const staff = await http.get<Staff[]>("/staff");
    return staff.filter((s) => s.role === "COACH" && s.isActive);
  },
  listClassSchedules: async (): Promise<ClassScheduleWithDetails[]> => {
    try {
      const data = await http.get<any[]>("/class-schedules");
      const days = ["الأحد", "الاثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت"];
      return data.map((cs) => ({
        id: cs.id,
        name: cs.name,
        coachId: cs.coachId,
        coachName: cs.coach?.name || "غير محدد",
        effectiveStartTime: cs.startTime,
        effectiveEndTime: cs.endTime,
        capacity: cs.capacity,
        dayOfWeek: cs.dayOfWeek,
        dayName: days[cs.dayOfWeek] || "",
        registeredCount: cs.registeredCount || 0,
        isCancelled: false,
        isActive: cs.isActive,
      } as any));
    } catch {
      return http.get<ClassScheduleWithDetails[]>("/classes/today").catch(() => []);
    }
  },
  createInvoice: async (dto: CreateInvoiceDto, idempotencyKey?: string): Promise<InvoiceDetail> => {
    const key = idempotencyKey || (typeof crypto !== "undefined" && crypto.randomUUID ? crypto.randomUUID() : undefined);
    return http.post<InvoiceDetail>("/invoices", dto, key ? { "idempotency-key": key } : undefined);
  },
  listInvoices: async (): Promise<InvoiceDetail[]> => http.get<InvoiceDetail[]>("/invoices"),
  getInvoice: async (id: string): Promise<InvoiceDetail | null> =>
    http.get<InvoiceDetail>(`/invoices/${id}`).catch(() => null),
  collectPayment: async (
    invoiceId: string,
    dto: CollectPaymentDto,
    idempotencyKey?: string
  ): Promise<InvoiceDetail> => {
    const key = idempotencyKey || (typeof crypto !== "undefined" && crypto.randomUUID ? crypto.randomUUID() : undefined);
    return http.post<InvoiceDetail>(`/invoices/${invoiceId}/payments`, dto, key ? { "idempotency-key": key } : undefined);
  },
  approveDiscount: async (invoiceId: string): Promise<InvoiceDetail> =>
    http.post<InvoiceDetail>(`/invoices/${invoiceId}/approve-discount`, {}),
  voidInvoice: async (invoiceId: string, reason: string): Promise<InvoiceDetail> =>
    http.post<InvoiceDetail>(`/invoices/${invoiceId}/void`, { reason }),
  previewEarlyRenewal: async (params: {
    memberId: string;
    planId: string;
    classSlotId?: string;
    startDate?: string;
  }): Promise<{
    isEarlyRenewal: boolean;
    bucket: "GYM" | "PREMIUM" | "PT" | "CLASS";
    durationDays: number;
    effectiveStartDate: string;
    effectiveEndDate: string;
    existingSubscription: {
      id: string;
      planName: string;
      status: string;
      startDate: string;
      endDate: string;
      daysLeft: number;
      sessionsLeft: number | null;
    } | null;
  }> => {
    const q = new URLSearchParams();
    q.set("memberId", params.memberId);
    q.set("planId", params.planId);
    if (params.classSlotId) q.set("classSlotId", params.classSlotId);
    if (params.startDate) q.set("startDate", params.startDate);
    return http.get(`/subscriptions/early-renewal-preview?${q.toString()}`);
  },
  createVoucher: async (dto: CreateVoucherDto, idempotencyKey?: string): Promise<CashVoucher> => {
    const key = idempotencyKey || (typeof crypto !== "undefined" && crypto.randomUUID ? crypto.randomUUID() : undefined);
    return http.post<CashVoucher>("/vouchers", dto, key ? { "idempotency-key": key } : undefined);
  },
};
