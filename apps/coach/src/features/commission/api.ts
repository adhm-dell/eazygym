import { http } from "../../lib/api";

export interface CoachCommissionData {
  coach: {
    id: string;
    name: string;
    baseSalary: number;
  };
  period: {
    year: number;
    month: number;
  };
  collectedRevenue: number;
  currentTier: {
    minRevenue: number;
    percent: number;
  };
  nextTier: {
    minRevenue: number;
    percent: number;
    neededRevenue: number;
  } | null;
  commissionAmount: number;
  payrollStatus?: "DRAFT" | "CLOSED" | null;
  bonusesTotal?: number;
  deductionsTotal?: number;
  adjustmentsTotal?: number;
  netExpectedIncome?: number;
  payrollAdjustments?: Array<{
    id: string;
    kind: "BONUS" | "DEDUCTION" | "ADJUSTMENT";
    amount: number;
    description: string | null;
  }>;
  ptCommissionableBase?: number;
  ptCommissionAmount?: number;
  classCommissionPercent?: number;
  classCollectedRevenue?: number;
  classCommissionableBase?: number;
  classCommissionAmount?: number;
  classSubscribersCount?: number;
  totalEarnedMilestones: number;
  totalPendingMilestones: number;
  entries: Array<{
    id: string;
    entryKind?: "CLASS" | "PT";
    className?: string | null;
    appliedPercent?: number;
    estimatedCommission?: number;
    subscriptionId: string | null;
    invoiceItemId?: string | null;
    milestoneIndex: number;
    dueDate: string;
    baseAmount: number;
    allocatedBase: number;
    shareBps: number;
    status: "PENDING" | "EARNED" | "PAID" | "VOID";
    earnedMonth?: string | null;
    member: {
      id: string;
      code: string;
      name: string;
    } | null;
    plan: {
      id: string;
      name: string;
    } | null;
  }>;
}

export async function fetchMyCommission(year?: number, month?: number): Promise<CoachCommissionData> {
  const params = new URLSearchParams();
  if (year) params.set("year", String(year));
  if (month) params.set("month", String(month));
  const query = params.toString() ? `?${params.toString()}` : "";
  return http.get<CoachCommissionData>(`/me/commission${query}`);
}

export async function fetchMyReviews(year?: number, month?: number): Promise<any> {
  const query =
    year && month ? `?month=${year}-${String(month).padStart(2, "0")}` : "";
  return http.get<any>(`/reviews/coach/my${query}`);
}
