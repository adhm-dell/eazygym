import { http } from "../../lib/api";

export interface CoachNotification {
  id: string;
  type: string;
  title: string;
  body: string;
  createdAt: string;
  isRead: boolean;
}

export const coachNotificationsApi = {
  list: async (): Promise<{ unreadCount: number; items: CoachNotification[] }> =>
    http.get<{ unreadCount: number; items: CoachNotification[] }>("/notifications"),
  markRead: async (id: string) => http.post(`/notifications/${id}/read`, {}),
  markAllRead: async () => http.post("/notifications/read-all", {}),
};
