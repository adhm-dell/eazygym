import { http, setStoredToken } from "../../lib/api";
import type { CreateExpenseDto, ShiftStatus } from "@gym/contracts";

export const shiftApi = {
  getCurrentShift: () => http.get<any>("/shifts/current").catch(() => null),
  listShifts: (filters?: { staffId?: string; status?: ShiftStatus; hasVariance?: boolean; settled?: boolean }) => {
    const params = new URLSearchParams();
    if (filters?.staffId) params.set("staffId", filters.staffId);
    if (filters?.status) params.set("status", filters.status);
    if (filters?.hasVariance !== undefined) params.set("hasVariance", String(filters.hasVariance));
    if (filters?.settled !== undefined) params.set("settled", String(filters.settled));
    const qs = params.toString();
    return http.get<any[]>(`/shifts${qs ? `?${qs}` : ""}`);
  },
  getShiftById: (id: string) => http.get<any>(`/shifts/${id}`),
  getShiftReport: (id: string) => http.get<any>(`/shifts/${id}/report`).catch(() => null),
  adminPreviewSettlement: (shiftIds: string[]) =>
    http.post<any>("/shifts/admin-preview-settlement", { shiftIds }),
  adminSettleShifts: (dto: { shiftIds: string[]; collectedCash?: number; note?: string }) =>
    http.post<any>("/shifts/admin-settle", dto),
  listAdminSettlements: () => http.get<any[]>("/shifts/admin-settlements").catch(() => []),
  getAdminSettlement: (settlementId: string) =>
    http.get<any>(`/shifts/admin-settlements/${settlementId}`),
  openShift: (_staffId: string, openingCash: number) =>
    http.post<any>("/shifts/open", { openingCash }),
  closeShift: (
    shiftId: string,
    countedCash: number,
    note?: string,
    _actorId?: string,
    _actorIsAdmin?: boolean
  ) => http.post<any>(`/shifts/${shiftId}/close`, { countedCash, note }),
  adminCloseAllShifts: (note: string, _adminId?: string) =>
    http.post<any>("/shifts/close-all", { note }),

  // Expenses
  listExpenses: (filters?: { shiftId?: string; category?: string }) => {
    const params = new URLSearchParams();
    if (filters?.shiftId) params.set("shiftId", filters.shiftId);
    if (filters?.category) params.set("category", filters.category);
    return http.get<any[]>(`/expenses${params.toString() ? `?${params.toString()}` : ""}`);
  },
  createExpense: (dto: CreateExpenseDto, _staffId?: string) =>
    http.post<any>("/expenses", dto),
  voidExpense: (expenseId: string, reason: string, _adminId?: string) =>
    http.post<any>(`/expenses/${expenseId}/void`, { reason }),

  // Staff & User
  getCurrentUser: async () => {
    try {
      const res = await http.get<any>("/me");
      return res.user || res;
    } catch {
      return null;
    }
  },
  switchActiveUser: async (staffIdOrEmail: string) => {
    const isEmail = staffIdOrEmail.includes("@");
    const payload = isEmail ? { email: staffIdOrEmail } : { staffId: staffIdOrEmail };
    const res = await http.post<any>("/auth/switch", payload);
    if (res?.accessToken) {
      setStoredToken(res.accessToken, res.user);
    }
    return res.user || res;
  },
  listStaff: () => http.get<any[]>("/staff"),
};
