"use client";

import React, { useState, useEffect, useRef } from "react";
import {
  MessageCircle,
  Send,
  Search,
  ArrowRight,
  Check,
  CheckCheck,
  Loader2,
} from "lucide-react";
import type { ChatConversationItem, ChatMessageItem } from "@gym/contracts";
import { coachChatApi } from "../api";

interface CoachChatPanelProps {
  initialMemberId?: string | null;
  onInitialMemberHandled?: () => void;
  onUnreadChange?: (count: number) => void;
}

const QUICK_REPLIES = [
  "عاش يا بطل 💪",
  "ابعتلي أوزانك النهاردة",
  "التزم بالدايت والمياه 💧",
  "مستنيك في التمرين",
];

export function CoachChatPanel({
  initialMemberId,
  onInitialMemberHandled,
  onUnreadChange,
}: CoachChatPanelProps) {
  const [conversations, setConversations] = useState<ChatConversationItem[]>([]);
  const [loadingList, setLoadingList] = useState(true);
  const [search, setSearch] = useState("");

  const [activeConv, setActiveConv] = useState<ChatConversationItem | null>(null);
  const [messages, setMessages] = useState<ChatMessageItem[]>([]);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [messageInput, setMessageInput] = useState("");
  const [sending, setSending] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const endRef = useRef<HTMLDivElement>(null);

  const loadConversations = async (silent = false) => {
    if (!silent) setLoadingList(true);
    try {
      const res = await coachChatApi.listConversations();
      setConversations(res.items || []);
      onUnreadChange?.(res.totalUnreadCount || 0);
      return res.items || [];
    } catch {
      return [];
    } finally {
      if (!silent) setLoadingList(false);
    }
  };

  const openChatWithMember = async (item: ChatConversationItem) => {
    setErrorMsg(null);
    setLoadingMessages(true);
    try {
      let conv = item;
      if (!conv.id) {
        conv = await coachChatApi.startConversation(item.memberId);
      }
      setActiveConv(conv);
      const data = await coachChatApi.getMessages(conv.id!);
      setMessages(data.messages || []);
      await loadConversations(true);
    } catch (err: any) {
      setErrorMsg(err?.message || "تعذر فتح المحادثة");
    } finally {
      setLoadingMessages(false);
    }
  };

  // Initial load & deep-link to a specific trainee
  useEffect(() => {
    (async () => {
      const items = await loadConversations(false);
      if (initialMemberId) {
        const found = items.find((i) => i.memberId === initialMemberId);
        if (found) {
          await openChatWithMember(found);
        } else {
          try {
            const created = await coachChatApi.startConversation(initialMemberId);
            await openChatWithMember(created);
          } catch {
            // ignore
          }
        }
        onInitialMemberHandled?.();
      }
    })();
  }, [initialMemberId]);

  // Live polling (every 4s while chat thread is open, every 12s on list)
  useEffect(() => {
    if (activeConv?.id) {
      const timer = setInterval(async () => {
        try {
          const data = await coachChatApi.getMessages(activeConv.id!);
          setMessages(data.messages || []);
          await loadConversations(true);
        } catch {
          // ignore
        }
      }, 4000);
      return () => clearInterval(timer);
    } else {
      const timer = setInterval(() => {
        loadConversations(true);
      }, 12000);
      return () => clearInterval(timer);
    }
  }, [activeConv?.id]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages.length, activeConv?.id]);

  const handleSend = async (customBody?: string) => {
    const body = (customBody ?? messageInput).trim();
    if (!body || !activeConv?.id || sending) return;
    setSending(true);
    setErrorMsg(null);
    try {
      const created = await coachChatApi.sendMessage(activeConv.id, body);
      setMessages((prev) => [...prev, created]);
      if (!customBody) setMessageInput("");
      await loadConversations(true);
    } catch (err: any) {
      setErrorMsg(err?.message || "تعذر إرسال الرسالة");
    } finally {
      setSending(false);
    }
  };

  const filteredConversations = conversations.filter((c) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      c.memberName.toLowerCase().includes(q) ||
      c.memberCode.toLowerCase().includes(q) ||
      (c.memberPhone || "").includes(q)
    );
  });

  // ─── Active Chat Thread View ───
  if (activeConv) {
    return (
      <div className="bg-white border border-[#E1E5DF] rounded-2xl overflow-hidden flex flex-col h-[560px] shadow-xs text-start">
        {/* Thread Header */}
        <div className="p-3 bg-[#14181F] text-white flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={() => {
                setActiveConv(null);
                setMessages([]);
                loadConversations(true);
              }}
              className="p-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-white cursor-pointer"
              title="العودة للقائمة"
            >
              <ArrowRight className="h-4 w-4" />
            </button>
            <div className="h-8 w-8 rounded-full bg-[#C6F24E] text-[#14181F] font-black text-xs flex items-center justify-center shrink-0">
              {activeConv.memberName.charAt(0)}
            </div>
            <div className="min-w-0">
              <b className="text-xs font-black block truncate">
                {activeConv.memberName}
              </b>
              <span className="text-[10px] text-white/70 font-mono">
                كود: {activeConv.memberCode}
              </span>
            </div>
          </div>
          <span className="text-[10px] text-[#C6F24E] font-bold shrink-0">
            محادثة مباشرة
          </span>
        </div>

        {/* Messages Area */}
        <div className="flex-1 p-3 space-y-2 overflow-y-auto bg-[#F6F8F5]">
          {errorMsg && (
            <div className="p-2 rounded-xl bg-red-50 border border-red-200 text-red-700 text-[11px] font-bold">
              {errorMsg}
            </div>
          )}

          {loadingMessages ? (
            <div className="py-12 text-center text-xs text-[#5B6470] flex flex-col items-center gap-2">
              <Loader2 className="h-5 w-5 animate-spin text-[#14181F]" />
              <span>جاري تحميل الرسائل...</span>
            </div>
          ) : messages.length === 0 ? (
            <div className="py-12 text-center text-xs text-[#5B6470] space-y-1">
              <MessageCircle className="h-8 w-8 mx-auto text-[#5B6470]/40" />
              <p className="font-bold text-[#14181F]">ابدأ المحادثة مع {activeConv.memberName}</p>
              <p className="text-[11px]">
                ابعثله توجيهاتك أو اسأله عن التمرين والالتزام بالدايت.
              </p>
            </div>
          ) : (
            messages.map((m) => {
              const isMine = m.senderType === "COACH";
              return (
                <div
                  key={m.id}
                  className={`flex ${isMine ? "justify-start" : "justify-end"}`}
                >
                  <div
                    className={`max-w-[82%] rounded-2xl px-3 py-2 text-xs leading-relaxed shadow-2xs ${
                      isMine
                        ? "bg-[#14181F] text-white rounded-tr-sm"
                        : "bg-white border border-[#E1E5DF] text-[#14181F] rounded-tl-sm"
                    }`}
                  >
                    <p className="whitespace-pre-line">{m.body}</p>
                    <div
                      className={`mt-1 flex items-center justify-end gap-1 text-[9px] ${
                        isMine ? "text-white/60" : "text-[#5B6470]"
                      }`}
                    >
                      <span>
                        {new Date(m.createdAt).toLocaleTimeString("ar-EG", {
                          hour: "2-digit",
                          minute: "2-digit",
                        })}
                      </span>
                      {isMine &&
                        (m.readAt ? (
                          <CheckCheck className="h-3 w-3 text-[#C6F24E]" />
                        ) : (
                          <Check className="h-3 w-3 text-white/60" />
                        ))}
                    </div>
                  </div>
                </div>
              );
            })
          )}
          <div ref={endRef} />
        </div>

        {/* Quick Replies */}
        <div className="px-2.5 py-1.5 bg-white border-t border-[#E1E5DF] flex gap-1.5 overflow-x-auto shrink-0">
          {QUICK_REPLIES.map((qr) => (
            <button
              key={qr}
              type="button"
              onClick={() => handleSend(qr)}
              disabled={sending}
              className="text-[10px] font-bold px-2.5 py-1 rounded-full bg-[#F2F4F1] hover:bg-[#14181F] hover:text-[#C6F24E] text-[#14181F] whitespace-nowrap cursor-pointer transition-colors"
            >
              {qr}
            </button>
          ))}
        </div>

        {/* Input Form */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            handleSend();
          }}
          className="p-2 bg-white border-t border-[#E1E5DF] flex items-center gap-2 shrink-0"
        >
          <input
            type="text"
            value={messageInput}
            onChange={(e) => setMessageInput(e.target.value)}
            placeholder="اكتب رسالتك للمتدرب..."
            disabled={sending}
            className="flex-1 bg-[#F2F4F1] border border-[#E1E5DF] rounded-xl px-3 py-2 text-xs text-[#14181F] focus:outline-none focus:border-[#14181F]"
          />
          <button
            type="submit"
            disabled={sending || !messageInput.trim()}
            className="h-9 px-3 rounded-xl bg-[#14181F] hover:bg-black disabled:opacity-40 text-[#C6F24E] font-bold text-xs flex items-center gap-1 cursor-pointer"
          >
            <Send className="h-3.5 w-3.5" />
          </button>
        </form>
      </div>
    );
  }

  // ─── Conversation List View ───
  return (
    <div className="bg-white border border-[#E1E5DF] rounded-2xl p-3.5 space-y-3 shadow-xs text-start">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <div className="h-8 w-8 rounded-xl bg-[#14181F] text-[#C6F24E] flex items-center justify-center">
            <MessageCircle className="h-4 w-4" />
          </div>
          <div>
            <h3 className="text-xs font-black text-[#14181F]">
              محادثات المتدربين (Coach Chat)
            </h3>
            <p className="text-[10px] text-[#5B6470]">
              تواصل مباشر مع متدربيك المسندين لك
            </p>
          </div>
        </div>
        <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-[#F2F4F1] text-[#14181F]">
          {conversations.length} متدرب
        </span>
      </div>

      {/* Search */}
      <div className="relative">
        <Search className="h-3.5 w-3.5 text-[#5B6470] absolute start-3 top-1/2 -translate-y-1/2" />
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="ابحث باسم المتدرب أو الكود..."
          className="w-full ps-8 pe-3 py-2 bg-[#F6F8F5] border border-[#E1E5DF] rounded-xl text-xs focus:outline-none focus:border-[#14181F]"
        />
      </div>

      {loadingList ? (
        <div className="py-10 text-center text-xs text-[#5B6470]">
          جاري تحميل قائمة المتدربين...
        </div>
      ) : filteredConversations.length === 0 ? (
        <div className="py-10 text-center text-xs text-[#5B6470] bg-[#F8FAF6] rounded-xl border border-dashed border-[#E1E5DF]">
          لا يوجد متدربون مسندون لك للمحادثة حالياً
        </div>
      ) : (
        <div className="space-y-2 max-h-[420px] overflow-y-auto">
          {filteredConversations.map((c) => (
            <button
              key={`${c.coachId}:${c.memberId}`}
              type="button"
              onClick={() => openChatWithMember(c)}
              className={`w-full p-2.5 rounded-xl border flex items-center justify-between gap-2.5 transition-all cursor-pointer text-start ${
                c.unreadCount > 0
                  ? "bg-[#C6F24E]/15 border-[#14181F]"
                  : "bg-[#F8FAF6] border-[#E1E5DF] hover:border-[#14181F]/40"
              }`}
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="h-9 w-9 rounded-full bg-[#14181F] text-[#C6F24E] font-black text-xs flex items-center justify-center shrink-0">
                  {c.memberName.charAt(0)}
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <b className="text-xs font-bold text-[#14181F] truncate">
                      {c.memberName}
                    </b>
                    <span className="text-[10px] font-mono text-[#5B6470]">
                      #{c.memberCode}
                    </span>
                  </div>
                  <p className="text-[11px] text-[#5B6470] truncate mt-0.5">
                    {c.lastMessagePreview || "اضغط لبدء المحادثة مع المتدرب"}
                  </p>
                </div>
              </div>

              <div className="flex flex-col items-end gap-1 shrink-0">
                {c.lastMessageAt && (
                  <span className="text-[9px] text-[#5B6470]">
                    {new Date(c.lastMessageAt).toLocaleTimeString("ar-EG", {
                      hour: "2-digit",
                      minute: "2-digit",
                    })}
                  </span>
                )}
                {c.unreadCount > 0 && (
                  <span className="min-w-[18px] h-[18px] px-1 rounded-full bg-red-600 text-white text-[10px] font-black flex items-center justify-center">
                    {c.unreadCount}
                  </span>
                )}
              </div>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
