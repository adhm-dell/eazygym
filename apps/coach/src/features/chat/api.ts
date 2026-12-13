import { http } from "../../lib/api";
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

  sendMessage: async (
    conversationId: string,
    body: string
  ): Promise<ChatMessageItem> =>
    http.post(`/chat/conversations/${conversationId}/messages`, { body }),

  markRead: async (conversationId: string) =>
    http.post(`/chat/conversations/${conversationId}/read`, {}),
};
