import { http } from "../../lib/api";
import type {
  CreateSaasPlanDto,
  UpdateSaasPlanDto,
  UpdateGymPlatformSubscriptionDto,
  UpdatePlatformLeadDto,
  UpdatePlatformConfigDto,
  PublicGymSubscribeDto,
  CreatePlatformLeadDto,
} from "@gym/contracts";

export interface PlatformSaasPlan {
  id: string;
  name: string;
  slug: string;
  tagline: string | null;
  description: string | null;
  price: number; // integer piasters
  durationDays: number;
  maxMembers: number | null;
  maxStaff: number | null;
  features: string[];
  isPopular: boolean;
  allowSelfSignup: boolean;
  isActive: boolean;
  sortOrder: number;
  gymsCount: number;
  leadsCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface PlatformGym {
  id: string;
  name: string;
  slug: string;
  timezone: string;
  currency: string;
  isActive: boolean;
  ownerPhone: string | null;
  subscriptionNotes: string | null;
  adminName: string | null;
  adminEmail: string | null;
  saasPlanId: string | null;
  saasPlan: {
    id: string;
    name: string;
    price: number;
    durationDays: number;
    maxMembers: number | null;
    maxStaff: number | null;
  } | null;
  subscriptionStartedAt: string | null;
  subscriptionExpiresAt: string | null;
  daysLeft: number | null;
  subscriptionState:
    | "ACTIVE"
    | "EXPIRING_SOON"
    | "EXPIRED"
    | "UNASSIGNED"
    | "SUSPENDED";
  membersCount: number;
  staffCount: number;
  subscriptionsCount: number;
  activeSubscriptionsCount: number;
  thisMonthCheckIns: number;
  createdAt: string;
}

export interface PlatformLead {
  id: string;
  gymName: string;
  contactName: string;
  phone: string;
  email: string | null;
  city: string | null;
  membersEstimate: string | null;
  saasPlanId: string | null;
  saasPlanName: string | null;
  notes: string | null;
  status: "NEW" | "CONTACTED" | "CONVERTED" | "CLOSED";
  createdAt: string;
  updatedAt: string;
}

export interface PlatformConfig {
  id: string;
  brandName: string;
  supportPhone: string;
  supportWhatsapp: string;
  supportEmail: string;
  heroTitle: string;
  heroSubtitle: string;
}

export interface PlatformOverview {
  kpis: {
    totalGyms: number;
    activeGyms: number;
    expiringSoonGyms: number;
    expiredGyms: number;
    suspendedGyms: number;
    totalMembers: number;
    totalStaff: number;
    totalActiveSubscriptions: number;
    estimatedMonthlyRevenue: number;
    newLeadsCount: number;
    totalLeadsCount: number;
    activePlansCount: number;
  };
  gyms: PlatformGym[];
  plans: PlatformSaasPlan[];
  leads: PlatformLead[];
  config: PlatformConfig;
}

export interface CreateGymDto {
  name: string;
  slug: string;
  timezone?: string;
  saasPlanId?: string | null;
  subscriptionExpiresAt?: string | null;
  ownerPhone?: string | null;
  subscriptionNotes?: string | null;
  admin: {
    name: string;
    email: string;
    password?: string;
  };
}

export const platformApi = {
  getOverview: (): Promise<PlatformOverview> =>
    http.get<PlatformOverview>("/admin/platform/overview"),
  listGyms: (): Promise<PlatformGym[]> => http.get<PlatformGym[]>("/admin/gyms"),
  createGym: (dto: CreateGymDto): Promise<any> =>
    http.post<any>("/admin/gyms", dto),
  toggleGymStatus: (id: string, isActive: boolean): Promise<any> =>
    http.patch<any>(`/admin/gyms/${id}/status`, { isActive }),
  updateGymSubscription: (
    id: string,
    dto: UpdateGymPlatformSubscriptionDto
  ): Promise<any> =>
    http.patch<any>(`/admin/platform/gyms/${id}/subscription`, dto),

  createPlan: (dto: CreateSaasPlanDto): Promise<PlatformSaasPlan> =>
    http.post<PlatformSaasPlan>("/admin/platform/plans", dto),
  updatePlan: (
    id: string,
    dto: UpdateSaasPlanDto
  ): Promise<PlatformSaasPlan> =>
    http.patch<PlatformSaasPlan>(`/admin/platform/plans/${id}`, dto),
  deletePlan: (id: string): Promise<any> =>
    http.delete<any>(`/admin/platform/plans/${id}`),

  updateLead: (id: string, dto: UpdatePlatformLeadDto): Promise<any> =>
    http.patch<any>(`/admin/platform/leads/${id}`, dto),
  deleteLead: (id: string): Promise<any> =>
    http.delete<any>(`/admin/platform/leads/${id}`),

  updateConfig: (dto: UpdatePlatformConfigDto): Promise<PlatformConfig> =>
    http.patch<PlatformConfig>("/admin/platform/config", dto),
};

export interface PublicLandingData {
  config: PlatformConfig;
  plans: PlatformSaasPlan[];
  stats: {
    gymsCount: number;
    membersCount: number;
    coachesCount: number;
  };
}

export const publicPlatformApi = {
  getLanding: async (): Promise<PublicLandingData> => {
    const res = await fetch("/api/v1/public/platform/landing", {
      cache: "no-store",
    });
    if (!res.ok) throw new Error("تعذر تحميل باقات المنصة");
    const json = await res.json();
    return (json?.data ?? json) as PublicLandingData;
  },

  subscribeGym: async (dto: PublicGymSubscribeDto): Promise<any> => {
    const res = await fetch("/api/v1/public/platform/subscribe", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(dto),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      const err: any = new Error(json?.message || "تعذر إتمام الاشتراك");
      err.code = json?.code;
      throw err;
    }
    return json?.data ?? json;
  },

  submitLead: async (dto: CreatePlatformLeadDto): Promise<any> => {
    const res = await fetch("/api/v1/public/platform/leads", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(dto),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(json?.message || "تعذر إرسال طلب التواصل");
    }
    return json?.data ?? json;
  },
};
