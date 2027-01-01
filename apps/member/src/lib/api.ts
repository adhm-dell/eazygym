const MEMBER_DATA_KEY = "eazygym_member_data";
const MEMBER_OFFLINE_QR_KEY = "eazygym_member_offline_qr";

export interface StoredOfflineMember {
  id: string;
  name: string;
  code: string;
  phone: string;
  status: "ACTIVE" | "FROZEN" | "EXPIRED" | "SUSPENDED_UNPAID";
  statusTextAr: string;
  daysLeft: number;
  primaryPlanName: string;
  walletBalance: number;
  lastUpdated: string;
}

// In-memory short-lived access token as per B00_BACKEND_RULES.md
let memoryAccessToken: string | null = null;
let refreshPromise: Promise<string | null> | null = null;

export function getStoredToken(): string | null {
  return memoryAccessToken;
}

export function setStoredToken(token: string, member?: any) {
  memoryAccessToken = token;
  if (typeof window !== "undefined" && member) {
    try {
      localStorage.setItem(MEMBER_DATA_KEY, JSON.stringify(member));
    } catch {
      // ignore
    }
  }
}

export function clearStoredAuth() {
  memoryAccessToken = null;
  if (typeof window !== "undefined") {
    localStorage.removeItem(MEMBER_DATA_KEY);
    fetch("/api/v1/auth/logout", {
      method: "POST",
      headers: { "X-Portal": "member" },
      credentials: "include",
    }).catch(() => {});
  }
}

export function getOfflineMember(): StoredOfflineMember | null {
  if (typeof window !== "undefined") {
    const raw = localStorage.getItem(MEMBER_OFFLINE_QR_KEY);
    if (raw) {
      try {
        return JSON.parse(raw);
      } catch {
        return null;
      }
    }
  }
  return null;
}

export function saveOfflineMember(data: StoredOfflineMember) {
  if (typeof window !== "undefined") {
    try {
      localStorage.setItem(MEMBER_OFFLINE_QR_KEY, JSON.stringify(data));
    } catch {
      // ignore
    }
  }
}

export async function loginMember(phone: string, password: string) {
  const res = await fetch("/api/v1/auth/member/login", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Portal": "member",
    },
    credentials: "include",
    body: JSON.stringify({ phone, password }),
  });

  if (!res.ok) {
    const err = await res.json().catch(() => ({ message: res.statusText }));
    throw new Error(err.message || "فشل تسجيل دخول العضو");
  }

  const json = await res.json();
  const data = json.data || json;
  setStoredToken(data.accessToken, data.member);
  return data;
}

export async function switchMember(memberPhone: string) {
  const res = await fetch("/api/v1/auth/switch", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Portal": "member",
    },
    credentials: "include",
    body: JSON.stringify({ memberPhone }),
  });

  if (!res.ok) {
    const err = await res.json().catch(() => ({ message: res.statusText }));
    throw new Error(err.message || "فشل التبديل لحساب العضو");
  }

  const json = await res.json();
  const data = json.data || json;
  setStoredToken(data.accessToken, data.user);
  return data;
}

/**
 * Silently refresh short-lived access token using httpOnly refresh cookie.
 */
export async function refreshAccessToken(): Promise<string | null> {
  if (refreshPromise) {
    return refreshPromise;
  }

  refreshPromise = (async () => {
    try {
      const res = await fetch("/api/v1/auth/refresh", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Portal": "member",
        },
        credentials: "include",
      });

      if (!res.ok) {
        memoryAccessToken = null;
        return null;
      }

      const json = await res.json();
      const role = json.role || json.data?.role;
      if (role && role !== "MEMBER") {
        clearStoredAuth();
        return null;
      }
      const token = json.accessToken || json.data?.accessToken;
      if (token) {
        memoryAccessToken = token;
        return token;
      }
      return null;
    } catch {
      memoryAccessToken = null;
      return null;
    } finally {
      refreshPromise = null;
    }
  })();

  return refreshPromise;
}

async function ensureToken(): Promise<string> {
  if (memoryAccessToken) return memoryAccessToken;

  const refreshed = await refreshAccessToken();
  if (refreshed) return refreshed;

  if (
    typeof window !== "undefined" &&
    !window.location.pathname.startsWith("/login")
  ) {
    window.location.href = "/login";
  }
  return "";
}

export async function memberRequest<T = any>(
  path: string,
  options: RequestInit = {},
  isRetry = false
): Promise<T> {
  const token = await ensureToken();

  const url = path.startsWith("http")
    ? path
    : `/api/v1${path.startsWith("/") ? path : `/${path}`}`;
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    ...(options.headers as Record<string, string>),
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const res = await fetch(url, {
    ...options,
    credentials: "include",
    headers,
  });

  // Handle automatic refresh on 401
  if (res.status === 401) {
    if (!isRetry) {
      const refreshedToken = await refreshAccessToken();
      if (refreshedToken) {
        return memberRequest<T>(path, options, true);
      }
    }

    clearStoredAuth();
    if (
      typeof window !== "undefined" &&
      !window.location.pathname.startsWith("/login")
    ) {
      window.location.href = "/login";
    }
    throw new Error("انتهت جلسة تسجيل الدخول، يرجى الدخول مرة أخرى");
  }

  if (!res.ok) {
    const err = await res.json().catch(() => ({ message: res.statusText }));
    const error: any = new Error(err.message || `Request failed: ${res.status}`);
    error.statusCode = res.status;
    error.code = err.code || err.message;
    error.response = err;
    throw error;
  }

  const json = await res.json();
  return (json.data !== undefined ? json.data : json) as T;
}

export const memberApi = {
  getMe: () => memberRequest<any>("/auth/me"),
  getSubscriptions: () => memberRequest<any[]>("/subscriptions"),
  getInvoices: () => memberRequest<any[]>("/invoices"),
  getNotifications: () => memberRequest<{ items: any[]; unreadCount: number }>("/notifications"),
  markNotificationRead: (id: string) => memberRequest(`/notifications/${id}/read`, { method: "POST" }),
  markAllNotificationsRead: () => memberRequest("/notifications/read-all", { method: "POST" }),
  getWallet: (memberId: string) =>
    memberRequest<{ balance: number; transactions: any[] }>(
      `/members/${memberId}/wallet`,
    ),
  getTodayClasses: () => memberRequest<any[]>("/classes/today"),
  getClassSchedules: () => memberRequest<any[]>("/class-schedules"),
  bookClass: (scheduleId: string) =>
    memberRequest(`/class-schedules/${scheduleId}/book`, { method: "POST" }),
  cancelClassBooking: (scheduleId: string) =>
    memberRequest(`/class-schedules/${scheduleId}/cancel-booking`, { method: "POST" }),

  freezeSubscription: (subscriptionId: string, days: number, reason: string) =>
    memberRequest(`/subscriptions/${subscriptionId}/freeze`, {
      method: "POST",
      body: JSON.stringify({ days, reason }),
    }),

  unfreezeSubscription: (subscriptionId: string, note?: string) =>
    memberRequest(`/subscriptions/${subscriptionId}/unfreeze`, {
      method: "POST",
      body: JSON.stringify({
        note: note || "فك التجميد بواسطة العضو عبر البوابة",
      }),
    }),

  getTrainingOverview: () => memberRequest<any>("/training/my/overview"),

  generateMyAiPlan: (payload: {
    mode: "WORKOUT" | "NUTRITION" | "BOTH";
    goal: "BULK" | "CUT" | "RECOMP" | "STRENGTH" | "ENDURANCE" | "MAINTAIN";
    weightKg?: number | null;
    heightCm?: number | null;
    age?: number | null;
    gender?: "MALE" | "FEMALE" | null;
    fitnessLevel?: "BEGINNER" | "INTERMEDIATE" | "ADVANCED" | null;
    trainingDaysPerWeek?: number | null;
    workoutPlace?: "GYM" | "HOME" | null;
    trainingStyle?: string | null;
    preferredMealsCount?: number | null;
    favoriteFoods?: string[];
    dislikedFoods?: string[];
    allergies?: string | null;
    injuries?: string | null;
    medicalConditions?: string | null;
    extraNotes?: string | null;
  }) =>
    memberRequest<any>("/training/my/ai-generate", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  chatWithMyAiCoach: (payload: {
    message: string;
    history?: Array<{ role: "user" | "assistant"; content: string }>;
  }) =>
    memberRequest<{
      reply: string;
      provider: string;
      quota: {
        dailyLimit: number;
        usedToday: number;
        remainingToday: number | null;
      };
    }>("/training/my/ai-chat", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  logWorkoutSession: (payload: {
    workoutDayId?: string | null;
    dayName: string;
    startedAt?: string;
    finishedAt?: string;
    totalDuration?: number;
    notes?: string | null;
    exercises: Array<{
      workoutDayExerciseId?: string | null;
      exerciseName: string;
      orderIndex: number;
      sets: Array<{
        setNumber: number;
        reps: number;
        weight: number;
        rir?: number | null;
      }>;
    }>;
  }) =>
    memberRequest<any>("/training/my/workout-logs", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  logBodyWeight: (payload: {
    weight: number;
    smm?: number | null;
    pbf?: number | null;
    notes?: string | null;
  }) =>
    memberRequest<any>("/training/my/body-weight", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  listChatConversations: () =>
    memberRequest<{ totalUnreadCount: number; items: any[] }>("/chat/conversations"),
  startChatWithCoach: (coachId: string) =>
    memberRequest<any>("/chat/conversations", {
      method: "POST",
      body: JSON.stringify({ coachId }),
    }),
  getChatMessages: (conversationId: string) =>
    memberRequest<{ conversation: any; messages: any[] }>(
      `/chat/conversations/${conversationId}/messages`
    ),
  uploadChatImage: async (
    conversationId: string,
    file: File
  ): Promise<{ url: string; type: "IMAGE" }> => {
    const token = await ensureToken();
    const formData = new FormData();
    formData.append("file", file);

    const doUpload = (tok: string) =>
      fetch(`/api/v1/chat/conversations/${conversationId}/upload-image`, {
        method: "POST",
        headers: tok ? { Authorization: `Bearer ${tok}` } : {},
        credentials: "include",
        body: formData,
      });

    let res = await doUpload(token);
    if (res.status === 401) {
      const fresh = await refreshAccessToken();
      if (fresh) res = await doUpload(fresh);
    }

    if (!res.ok) {
      const err = await res.json().catch(() => ({ message: res.statusText }));
      throw new Error(err.message || "تعذر رفع الصورة");
    }
    const json = await res.json();
    return (json.data !== undefined ? json.data : json) as {
      url: string;
      type: "IMAGE";
    };
  },
  sendChatMessage: (
    conversationId: string,
    payload:
      | string
      | {
          body?: string;
          attachmentUrl?: string | null;
          attachmentType?: "IMAGE" | null;
        }
  ) =>
    memberRequest<any>(`/chat/conversations/${conversationId}/messages`, {
      method: "POST",
      body: JSON.stringify(
        typeof payload === "string" ? { body: payload } : payload
      ),
    }),
  markChatRead: (conversationId: string) =>
    memberRequest<any>(`/chat/conversations/${conversationId}/read`, {
      method: "POST",
      body: JSON.stringify({}),
    }),

  // Plans, Informative Member Summary & Kashier Online Payments / Auto-Renew
  getAvailablePlans: () => memberRequest<any[]>("/plans?active=true"),
  getAvailableCoaches: () =>
    memberRequest<Array<{ id: string; name: string }>>(
      "/online-payments/my/coaches"
    ),
  getDashboardSummary: () =>
    memberRequest<any>("/online-payments/my/summary"),
  createKashierCheckout: (payload: {
    purpose: "RENEWAL" | "NEW_SUBSCRIPTION" | "INSTALLMENT" | "AI_PLAN";
    subscriptionId?: string | null;
    planId?: string | null;
    coachId?: string | null;
    classSlotIds?: string[];
    enableAutoRenew?: boolean;
    returnOrigin?: string | null;
  }) =>
    memberRequest<any>("/online-payments/kashier/checkout", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  verifyKashierPayment: (payload: {
    merchantOrderId: string;
    paymentStatus?: string | null;
    transactionId?: string | null;
    signature?: string | null;
    amount?: string | null;
    currency?: string | null;
    rawParams?: Record<string, unknown>;
    simulateSandboxSuccess?: boolean;
  }) =>
    memberRequest<any>("/online-payments/kashier/verify", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  toggleAutoRenew: (
    subscriptionId: string,
    payload: { enabled: boolean; planId?: string | null }
  ) =>
    memberRequest<any>(
      `/online-payments/subscriptions/${subscriptionId}/auto-renew`,
      {
        method: "PATCH",
        body: JSON.stringify(payload),
      }
    ),

  // Member 7-Day Feedback & Reviews
  getPendingReviews: () => memberRequest<any>("/reviews/my/pending"),
  submitReviews: (payload: {
    reviews: Array<{
      subscriptionId: string;
      targetType: "GYM" | "COACH";
      coachId?: string | null;
      overallRating: number;
      subRatings?: Record<string, number>;
      comment?: string | null;
      isAnonymous?: boolean;
    }>;
  }) =>
    memberRequest<any>("/reviews/my", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
};

export const apiClient = memberApi;
