"use client";

import React, { useState, useEffect, useRef } from "react";
import {
  MessageCircle,
  Send,
  ArrowRight,
  Check,
  CheckCheck,
  Loader2,
  Dumbbell,
} from "lucide-react";
import { memberApi } from "../lib/api";

interface MemberChatPanelProps {
  onUnreadChange?: (count: number) => void;
}

export function MemberChatPanel({ onUnreadChange }: MemberChatPanelProps) {
  const [conversations, setConversations] = useState<any[]>([]);
  const [loadingList, setLoadingList] = useState(true);
  const [activeConv, setActiveConv] = useState<any | null>(null);
  const [messages, setMessages] = useState<any[]>([]);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [messageInput, setMessageInput] = useState("");
  const [sending, setSending] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const endRef = useRef<HTMLDivElement>(null);

  const loadConversations = async (silent = false) => {
    if (!silent) setLoadingList(true);
    try {
      const res = await memberApi.listChatConversations();
      const items = res?.items || [];
      setConversations(items);
      onUnreadChange?.(res?.totalUnreadCount || 0);
      return items;
    } catch {
      return [];
    } finally {
      if (!silent) setLoadingList(false);
    }
  };

  const openChatWithCoach = async (item: any) => {
    setErrorMsg(null);
    setLoadingMessages(true);
    try {
      let conv = item;
      if (!conv.id) {
        conv = await memberApi.startChatWithCoach(item.coachId);
      }
      setActiveConv(conv);
      const data = await memberApi.getChatMessages(conv.id);
      setMessages(data?.messages || []);
      await loadConversations(true);
    } catch (err: any) {
      setErrorMsg(err?.message || "تعذر فتح المحادثة مع الكابتن");
    } finally {
      setLoadingMessages(false);
    }
  };

  useEffect(() => {
    (async () => {
      const items = await loadConversations(false);
      // If the member has exactly 1 assigned coach, open their chat immediately!
      if (items.length === 1 && items[0]) {
        await openChatWithCoach(items[0]);
      }
    })();
  }, []);

  // Live 4-second polling while thread is open
  useEffect(() => {
    if (!activeConv?.id) return;
    const timer = setInterval(async () => {
      try {
        const data = await memberApi.getChatMessages(activeConv.id);
        setMessages(data?.messages || []);
        await loadConversations(true);
      } catch {
        // ignore
      }
    }, 4000);
    return () => clearInterval(timer);
  }, [activeConv?.id]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages.length, activeConv?.id]);

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    const body = messageInput.trim();
    if (!body || !activeConv?.id || sending) return;
    setSending(true);
    setErrorMsg(null);
    try {
      const created = await memberApi.sendChatMessage(activeConv.id, body);
      setMessages((prev) => [...prev, created]);
      setMessageInput("");
      await loadConversations(true);
    } catch (err: any) {
      setErrorMsg(err?.message || "تعذر إرسال الرسالة");
    } finally {
      setSending(false);
    }
  };

  if (activeConv) {
    return (
      <div className="bg-white border border-[#E1E5DF] rounded-2xl overflow-hidden flex flex-col h-[540px] shadow-subtle text-start">
        {/* Header */}
        <div className="p-3 bg-[#14181F] text-white flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            {conversations.length > 1 && (
              <button
                type="button"
                onClick={() => {
                  setActiveConv(null);
                  setMessages([]);
                  loadConversations(true);
                }}
                className="p-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-white cursor-pointer"
                title="العودة لقائمة المدربين"
              >
                <ArrowRight className="h-4 w-4" />
              </button>
            )}
            <div className="h-8 w-8 rounded-full bg-[#C6F24E] text-[#14181F] font-black text-xs flex items-center justify-center shrink-0">
              <Dumbbell className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <b className="text-xs font-black block truncate">
                كابتن {activeConv.coachName}
              </b>
              <span className="text-[10px] text-[#C6F24E]">
                محادثة مباشرة مع مدربك
              </span>
            </div>
          </div>
        </div>

        {/* Messages */}
        <div className="flex-1 p-3 space-y-2 overflow-y-auto bg-[#F6F8F5]">
          {errorMsg && (
            <div className="p-2 rounded-xl bg-red-50 border border-red-200 text-red-700 text-[11px] font-bold">
              {errorMsg}
            </div>
          )}

          {loadingMessages ? (
            <div className="py-12 text-center text-xs text-[#5B6470] flex flex-col items-center gap-2">
              <Loader2 className="h-5 w-5 animate-spin text-[#14181F]" />
              <span>جاري تحميل المحادثة...</span>
            </div>
          ) : messages.length === 0 ? (
            <div className="py-12 text-center text-xs text-[#5B6470] space-y-1">
              <MessageCircle className="h-8 w-8 mx-auto text-[#5B6470]/40" />
              <p className="font-bold text-[#14181F]">
                تواصل مع كابتن {activeConv.coachName}
              </p>
              <p className="text-[11px]">
                اسأل عن التمارين، التغذية، أو مواعيد جلساتك وسيرد عليك الكابتن هنا.
              </p>
            </div>
          ) : (
            messages.map((m) => {
              const isMine = m.senderType === "MEMBER";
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

        {/* Input */}
        <form
          onSubmit={handleSend}
          className="p-2 bg-white border-t border-[#E1E5DF] flex items-center gap-2 shrink-0"
        >
          <input
            type="text"
            value={messageInput}
            onChange={(e) => setMessageInput(e.target.value)}
            placeholder="اكتب رسالتك للكابتن..."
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

  return (
    <div className="bg-white border border-[#E1E5DF] rounded-2xl p-4 space-y-3 shadow-subtle text-start">
      <div className="flex items-center gap-2">
        <div className="h-8 w-8 rounded-xl bg-[#14181F] text-[#C6F24E] flex items-center justify-center">
          <MessageCircle className="h-4 w-4" />
        </div>
        <div>
          <h3 className="text-sm font-black text-[#14181F]">محادثة الكابتن</h3>
          <p className="text-[11px] text-[#5B6470]">
            اختر مدربك للتواصل المباشر حول التمرين والتغذية
          </p>
        </div>
      </div>

      {loadingList ? (
        <div className="py-10 text-center text-xs text-[#5B6470]">
          جاري تحميل قائمة المدربين...
        </div>
      ) : conversations.length === 0 ? (
        <div className="py-10 text-center text-xs text-[#5B6470] bg-[#F8FAF6] rounded-xl border border-dashed border-[#E1E5DF] space-y-1">
          <MessageCircle className="h-8 w-8 mx-auto text-[#5B6470]/40" />
          <p className="font-bold text-[#14181F]">لا يوجد مدرب معين لك حالياً</p>
          <p className="text-[11px]">
            بمجرد تعيين كابتن لك في اشتراك الجيم أو البرايفت أو الكلاس، ستتمكن من مراسلته مباشرة من هنا.
          </p>
        </div>
      ) : (
        <div className="space-y-2">
          {conversations.map((c) => (
            <button
              key={`${c.coachId}:${c.memberId}`}
              type="button"
              onClick={() => openChatWithCoach(c)}
              className={`w-full p-3 rounded-xl border flex items-center justify-between gap-2.5 transition-all cursor-pointer text-start ${
                c.unreadCount > 0
                  ? "bg-[#C6F24E]/15 border-[#14181F]"
                  : "bg-[#F8FAF6] border-[#E1E5DF] hover:border-[#14181F]/40"
              }`}
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="h-9 w-9 rounded-full bg-[#14181F] text-[#C6F24E] flex items-center justify-center shrink-0">
                  <Dumbbell className="h-4 w-4" />
                </div>
                <div className="min-w-0">
                  <b className="text-xs font-bold text-[#14181F] block truncate">
                    كابتن {c.coachName}
                  </b>
                  <p className="text-[11px] text-[#5B6470] truncate mt-0.5">
                    {c.lastMessagePreview || "اضغط لبدء المحادثة مع الكابتن"}
                  </p>
                </div>
              </div>
              {c.unreadCount > 0 && (
                <span className="min-w-[20px] h-5 px-1.5 rounded-full bg-red-600 text-white text-[10px] font-black flex items-center justify-center shrink-0">
                  {c.unreadCount}
                </span>
              )}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
