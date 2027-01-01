import { getStoredToken, refreshAccessToken, clearStoredAuth } from "../../lib/api";

export type LegacyMemberScope = "ALL_MEMBERS" | "ACTIVE_SUBSCRIPTION_MEMBERS_ONLY";
export type LegacySubscriptionScope =
  | "ACTIVE_AND_FROZEN"
  | "ACTIVE_FROZEN_AND_DEBT"
  | "ALL_HISTORY";
export type LegacyPasswordMode = "BARCODE" | "CUSTOM";

export interface LegacyImportOptions {
  memberScope: LegacyMemberScope;
  subscriptionScope: LegacySubscriptionScope;
  passwordMode: LegacyPasswordMode;
  customPassword?: string;
  importCoaches: boolean;
  updateExistingMembers: boolean;
}

export interface LegacyImportPreview {
  fileSizeBytes: number;
  parseTimeMs: number;
  warnings: string[];
  summary: {
    legacyTotalMembers: number;
    walkInSkipped: number;
    membersToCreate: number;
    membersExisting: number;
    membersToUpdate: number;
    duplicatePhonesResolved: number;
    missingPhonesResolved: number;
    plansToCreate: number;
    plansExisting: number;
    coachesToCreate: number;
    coachesExisting: number;
    subscriptionsToImport: number;
    subscriptionsAlreadyImported: number;
    activeSubscriptions: number;
    frozenSubscriptions: number;
    expiredSubscriptions: number;
    subscriptionsWithDebt: number;
    totalRemainingDebtMinor: number;
  };
  sampleMembers: Array<{
    code: string;
    name: string;
    phone: string;
    phoneAdjusted: boolean;
    gender: "MALE" | "FEMALE";
    isBlocked: boolean;
    isExisting: boolean;
    activeSub?: {
      planName: string;
      kind: "GYM" | "PT" | "CLASS";
      status: string;
      startDate: string;
      endDate: string;
      finalMinor: number;
      remainingMinor: number;
      coachName: string | null;
    } | null;
  }>;
}

export interface LegacyImportResult {
  durationMs: number;
  warnings: string[];
  imported: {
    membersCreated: number;
    membersUpdated: number;
    membersSkippedExisting: number;
    walletsCreated: number;
    duplicatePhonesResolved: number;
    plansCreated: number;
    plansReused: number;
    coachesCreated: number;
    coachesMatched: number;
    subscriptionsCreated: number;
    subscriptionsSkippedExisting: number;
    invoicesCreated: number;
    paymentsCreated: number;
    freezesCreated: number;
    coachAssignmentsCreated: number;
    totalRemainingDebtMinor: number;
  };
}

async function uploadSql<T>(
  endpoint: string,
  file: File,
  options: LegacyImportOptions,
  isRetry = false
): Promise<T> {
  let token = getStoredToken();
  if (!token) {
    token = await refreshAccessToken();
  }

  const formData = new FormData();
  formData.append("file", file);
  formData.append("options", JSON.stringify(options));

  const headers: Record<string, string> = {};
  if (token) {
    headers["Authorization"] = `Bearer ${token}`;
  }

  const res = await fetch(`/api/v1${endpoint}`, {
    method: "POST",
    headers,
    credentials: "include",
    body: formData,
  });

  if (res.status === 401 && !isRetry) {
    const refreshed = await refreshAccessToken();
    if (refreshed) {
      return uploadSql<T>(endpoint, file, options, true);
    }
    clearStoredAuth();
    if (typeof window !== "undefined") {
      window.location.href = "/login";
    }
    throw new Error("الجلسة منتهية، يرجى تسجيل الدخول مجدداً");
  }

  if (!res.ok) {
    const err = await res.json().catch(() => ({ message: res.statusText }));
    throw new Error(err.message || "فشل معالجة ملف SQL");
  }

  const json = await res.json();
  return (json && typeof json === "object" && "data" in json ? json.data : json) as T;
}

export const legacyImportApi = {
  preview: (file: File, options: LegacyImportOptions) =>
    uploadSql<LegacyImportPreview>("/legacy-import/preview", file, options),
  execute: (file: File, options: LegacyImportOptions) =>
    uploadSql<LegacyImportResult>("/legacy-import/execute", file, options),
};
