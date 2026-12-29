"use client";

import React, { useState, useRef, useEffect } from "react";
import {
  Sparkles,
  Send,
  Loader2,
  AlertCircle,
  Bot,
  Trash2,
} from "lucide-react";
import { memberApi } from "../lib/api";

interface AiMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  createdAt: string;
}

interface MemberAiChatProps {
  dailyQuota: {
    dailyLimit: number;
    usedToday: number;
    remainingToday: number | null;
  };
  onQuotaChange?: (quota: {
    dailyLimit: number;
    usedToday: number;
    remainingToday: number | null;
  }) => void;
  onFeedback?: (msg: string, isError?: boolean) => void;
}

const QUICK_QUESTIONS = [
  "إيه بديل الشوفان في الفطار بنفس السعرات؟ 🥗",
  "إزاي أزود أوزاني في التمرين بدون إصابة؟ 🏋️",
  "أفضل وقت وجرعة للكرياتين والواي بروتين؟ 💊",
  "أفضل روتين إحماء قبل تمرين الصدر والكتف؟ 🔥",
  "لو فوتّ يوم تمرين أعمل إيه؟ 🤔",
];

export function MemberAiChat({
  dailyQuota,
  onQuotaChange,
  onFeedback,
}: MemberAiChatProps) {
  const [messages, setMessages] = useState<AiMessage[]>([]);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [localQuota, setLocalQuota] = useState(dailyQuota);

  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setLocalQuota(dailyQuota);
  }, [dailyQuota]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages.length, sending]);

  const isLimitReached =
    localQuota.dailyLimit > 0 && (localQuota.remainingToday ?? 0) <= 0;

  const handleAsk = async (customQuestion?: string) => {
    const q = (customQuestion ?? input).trim();
    if (!q || sending || isLimitReached) return;

    setErrorMsg(null);
    const userMsg: AiMessage = {
      id: `u_${Date.now()}`,
      role: "user",
      content: q,
      createdAt: new Date().toISOString(),
    };

    const nextHistory = [...messages, userMsg];
    setMessages(nextHistory);
    if (!customQuestion) setInput("");
    setSending(true);

    try {
      const res = await memberApi.chatWithMyAiCoach({
        message: q,
        history: messages.slice(-10).map((m) => ({
          role: m.role,
          content: m.content,
        })),
      });

      const assistantMsg: AiMessage = {
        id: `a_${Date.now()}`,
        role: "assistant",
        content: res.reply,
        createdAt: new Date().toISOString(),
      };
      setMessages((prev) => [...prev, assistantMsg]);

      if (res.quota) {
        setLocalQuota(res.quota);
        onQuotaChange?.(res.quota);
      }
    } catch (err: any) {
      const msg =
        err?.response?.message ||
        err?.message ||
        "تعذر الحصول على رد من المدرب الذكي الآن.";
      setErrorMsg(msg);
      onFeedback?.(msg, true);
      // Roll back the unsent user bubble so they can retry without losing their text
      setMessages((prev) => prev.filter((m) => m.id !== userMsg.id));
      if (!customQuestion) setInput(q);
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="bg-white border border-[#E1E5DF] rounded-3xl overflow-hidden flex flex-col h-[560px] shadow-xs text-start">
      {/* Header */}
      <div className="p-4 bg-[#14181F] text-white flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="h-9 w-9 rounded-xl bg-[#C6F24E] text-[#14181F] flex items-center justify-center shrink-0">
            <Bot className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <b className="text-sm font-black text-white">
                اسأل المدرب الذكي (AI Coach Chat)
              </b>
              {localQuota.dailyLimit > 0 ? (
                <span
                  className={`px-2 py-0.5 rounded-full text-[10px] font-black font-mono ${
                    isLimitReached
                      ? "bg-red-500/20 text-red-200 border border-red-400/40"
                      : "bg-[#C6F24E]/20 text-[#C6F24E] border border-[#C6F24E]/30"
                  }`}
                >
                  المتبقي اليوم: {localQuota.remainingToday ?? 0} /{" "}
                  {localQuota.dailyLimit} رسائل
                </span>
              ) : (
                <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-[#C6F24E]/20 text-[#C6F24E]">
                  غير محدود
                </span>
              )}
            </div>
            <span className="text-[11px] text-white/70 block truncate">
              اسأل عن أي تمرين، بديل أكل، مكملات، أو نصيحة سريعة بدون إنشاء خطة كاملة
            </span>
          </div>
        </div>

        {messages.length > 0 && (
          <button
            type="button"
            onClick={() => setMessages([])}
            className="p-2 rounded-xl bg-white/10 hover:bg-white/20 text-white/80 hover:text-white cursor-pointer shrink-0"
            title="محادثة جديدة"
          >
            <Trash2 className="h-4 w-4" />
          </button>
        )}
      </div>

      {/* Messages Area */}
      <div className="flex-1 p-4 space-y-3 overflow-y-auto bg-[#F6F8F5]">
        {errorMsg && (
          <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs font-bold flex items-center gap-2">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}

        {isLimitReached && (
          <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs font-bold flex items-center gap-2">
            <AlertCircle className="h-4 w-4 text-amber-600 shrink-0" />
            <span>
              وصلت للحد اليومي ({localQuota.dailyLimit} رسائل في اليوم). سيتجدد
              رصيدك تلقائياً غداً!
            </span>
          </div>
        )}

        {messages.length === 0 ? (
          <div className="py-6 text-center space-y-4">
            <div className="h-14 w-14 rounded-2xl bg-[#14181F] text-[#C6F24E] flex items-center justify-center mx-auto shadow-sm">
              <Sparkles className="h-7 w-7" />
            </div>
            <div className="space-y-1 max-w-md mx-auto">
              <h4 className="text-sm font-black text-[#14181F]">
                أهلاً بك! اسألني أي سؤال في التمرين أو التغذية 💪
              </h4>
              <p className="text-xs text-[#5B6470] leading-relaxed">
                أعرف بياناتك وخطتك الحالية وأقدر أساعدك فوراً في بدائل الأكل،
                طريقة أداء التمارين، المكملات، أو التعامل مع التعب والإصابات.
              </p>
            </div>

            <div className="flex flex-wrap justify-center gap-2 pt-2">
              {QUICK_QUESTIONS.map((q) => (
                <button
                  key={q}
                  type="button"
                  disabled={sending || isLimitReached}
                  onClick={() => handleAsk(q)}
                  className="px-3 py-2 rounded-xl bg-white border border-[#E1E5DF] hover:border-[#14181F] disabled:opacity-40 text-xs font-bold text-[#14181F] cursor-pointer transition-all shadow-2xs"
                >
                  {q}
                </button>
              ))}
            </div>
          </div>
        ) : (
          messages.map((m) => {
            const isMine = m.role === "user";
            return (
              <div
                key={m.id}
                className={`flex ${isMine ? "justify-start" : "justify-end"}`}
              >
                <div
                  className={`max-w-[85%] rounded-2xl px-3.5 py-2.5 text-xs leading-relaxed shadow-2xs ${
                    isMine
                      ? "bg-[#14181F] text-white rounded-tr-sm"
                      : "bg-white border border-[#E1E5DF] text-[#14181F] rounded-tl-sm"
                  }`}
                >
                  {!isMine && (
                    <span className="text-[10px] font-black text-emerald-700 flex items-center gap-1 mb-1">
                      <Sparkles className="h-3 w-3" />
                      <span>المدرب الذكي (AI)</span>
                    </span>
                  )}
                  <p className="whitespace-pre-line">{m.content}</p>
                </div>
              </div>
            );
          })
        )}

        {sending && (
          <div className="flex justify-end">
            <div className="bg-white border border-[#E1E5DF] rounded-2xl px-3.5 py-2.5 text-xs text-[#5B6470] flex items-center gap-2">
              <Loader2 className="h-3.5 w-3.5 animate-spin text-[#14181F]" />
              <span>المدرب الذكي يكتب الرد...</span>
            </div>
          </div>
        )}
        <div ref={endRef} />
      </div>

      {/* Input Form */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          handleAsk();
        }}
        className="p-2.5 bg-white border-t border-[#E1E5DF] flex items-center gap-2 shrink-0"
      >
        <input
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          disabled={sending || isLimitReached}
          placeholder={
            isLimitReached
              ? "وصلت للحد اليومي للرسائل — يتجدد غداً"
              : "اسأل المدرب الذكي أي سؤال عشوائي في التمرين أو التغذية..."
          }
          className="flex-1 bg-[#F2F4F1] border border-[#E1E5DF] rounded-xl px-3.5 py-2.5 text-xs text-[#14181F] focus:outline-none focus:border-[#14181F] disabled:opacity-60"
        />
        <button
          type="submit"
          disabled={sending || isLimitReached || !input.trim()}
          className="h-10 px-4 rounded-xl bg-[#14181F] hover:bg-black disabled:opacity-40 text-[#C6F24E] font-black text-xs flex items-center gap-1.5 cursor-pointer"
        >
          {sending ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <Send className="h-4 w-4" />
          )}
          <span>إرسال</span>
        </button>
      </form>
    </div>
  );
}
