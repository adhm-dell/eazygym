import { http, getStoredToken, refreshAccessToken } from "../../lib/api";

export interface GymBackupItem {
  id: string;
  fileName: string;
  sizeBytes: number;
  trigger: "AUTO" | "MANUAL";
  status: "COMPLETED" | "FAILED";
  totalRecords: number;
  tablesSummary: Record<string, number> | null;
  errorMessage: string | null;
  createdAt: string;
  fileExists: boolean;
}

export interface GymBackupsResponse {
  config: {
    autoBackupEnabled: boolean;
    autoBackupRetentionDays: number;
    scheduleLabel: string;
  };
  stats: {
    totalCount: number;
    totalSizeBytes: number;
    lastBackupAt: string | null;
  };
  items: GymBackupItem[];
}

export const backupsApi = {
  list: (): Promise<GymBackupsResponse> =>
    http.get<GymBackupsResponse>("/backups"),

  createNow: (): Promise<any> => http.post<any>("/backups/create", {}),

  updateConfig: (dto: {
    autoBackupEnabled?: boolean;
    autoBackupRetentionDays?: number;
  }): Promise<any> => http.patch<any>("/backups/config", dto),

  deleteBackup: (id: string): Promise<any> =>
    http.delete<any>(`/backups/${id}`),

  downloadToDevice: async (
    id: string,
    defaultFileName: string,
    format: "json" | "gz" = "json"
  ): Promise<void> => {
    let token = getStoredToken();
    if (!token) token = await refreshAccessToken();

    const doFetch = (tok: string | null) =>
      fetch(`/api/v1/backups/${id}/download?format=${format}`, {
        method: "GET",
        headers: tok ? { Authorization: `Bearer ${tok}` } : {},
        credentials: "include",
      });

    let res = await doFetch(token);
    if (res.status === 401) {
      const fresh = await refreshAccessToken();
      if (fresh) res = await doFetch(fresh);
    }

    if (!res.ok) {
      const err = await res.json().catch(() => ({ message: res.statusText }));
      throw new Error(err.message || "تعذر تحميل ملف النسخة الاحتياطية");
    }

    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download =
      format === "json"
        ? defaultFileName.replace(/\.gz$/i, "")
        : defaultFileName;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  },
};
