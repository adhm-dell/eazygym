import { http, getStoredToken, refreshAccessToken } from "../../lib/api";
import type { ChatConversationItem, ChatMessageItem } from "@gym/contracts";

export const coachChatApi = {
  listConversations: async (): Promise<{
    totalUnreadCount: number;
    items: ChatConversationItem[];
  }> => http.get("/chat/conversations"),

  startConversation: async (memberId: string): Promise<ChatConversationItem> =>
    http.post("/chat/conversations", { memberId }),

  getMessages: async (
    conversationId: string
  ): Promise<{
    conversation: {
      id: string;
      coachId: string;
      coachName: string;
      memberId: string;
      memberName: string;
      memberCode: string;
    };
    messages: ChatMessageItem[];
  }> => http.get(`/chat/conversations/${conversationId}/messages`),

  uploadImage: async (
    conversationId: string,
    file: File
  ): Promise<{ url: string; type: "IMAGE" }> => {
    let token = getStoredToken();
    if (!token) token = await refreshAccessToken();

    const formData = new FormData();
    formData.append("file", file);

    const doUpload = (tok: string | null) =>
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
    return (json?.data ?? json) as { url: string; type: "IMAGE" };
  },

  sendMessage: async (
    conversationId: string,
    payload:
      | string
      | {
          body?: string;
          attachmentUrl?: string | null;
          attachmentType?: "IMAGE" | null;
        }
  ): Promise<ChatMessageItem> =>
    http.post(
      `/chat/conversations/${conversationId}/messages`,
      typeof payload === "string" ? { body: payload } : payload
    ),

  markRead: async (conversationId: string) =>
    http.post(`/chat/conversations/${conversationId}/read`, {}),
};
