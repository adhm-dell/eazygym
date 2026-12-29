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
  ImagePlus,
  X,
} from "lucide-react";
import { memberApi } from "../lib/api";
import { subscribeMemberRealtime } from "../lib/realtime";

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

  // Image attachment state
  const [pendingFile, setPendingFile] = useState<File | null>(null);
  const [pendingPreviewUrl, setPendingPreviewUrl] = useState<string | null>(null);
  const [lightboxUrl, setLightboxUrl] = useState<string | null>(null);

  const endRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const activeConvRef = useRef<any | null>(null);

  useEffect(() => {
    activeConvRef.current = activeConv;
  }, [activeConv]);

  const clearPendingImage = () => {
    if (pendingPreviewUrl) {
      URL.revokeObjectURL(pendingPreviewUrl);
    }
    setPendingFile(null);
    setPendingPreviewUrl(null);
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  const handleSelectImageFile = (file: File | null | undefined) => {
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      setErrorMsg("يرجى اختيار ملف صورة صالح (JPG, PNG, WEBP, GIF)");
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setErrorMsg("الحد الأقصى لحجم الصورة هو 5 ميجابايت");
      return;
    }
    setErrorMsg(null);
    if (pendingPreviewUrl) URL.revokeObjectURL(pendingPreviewUrl);
    setPendingFile(file);
    setPendingPreviewUrl(URL.createObjectURL(file));
  };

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
    clearPendingImage();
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

  // Real-time WebSocket chat messages & read receipts (instant delivery!)
  useEffect(() => {
    const unsubMsg = subscribeMemberRealtime<{
      conversationId: string;
      message: any;
    }>("chat:message", async (evt) => {
      if (!evt?.message) return;
      const cur = activeConvRef.current;
      if (cur?.id && evt.conversationId === cur.id) {
        setMessages((prev) => {
          if (prev.some((m) => m.id === evt.message.id)) return prev;
          return [...prev, evt.message];
        });
        if (evt.message.senderType === "COACH") {
          memberApi.markChatRead(cur.id).catch(() => {});
        }
      }
      await loadConversations(true);
    });

    const unsubRead = subscribeMemberRealtime<{
      conversationId: string;
      readerRole: "COACH" | "MEMBER";
      readAt: string;
    }>("chat:read", (evt) => {
      const cur = activeConvRef.current;
      if (
        cur?.id &&
        evt.conversationId === cur.id &&
        evt.readerRole === "COACH"
      ) {
        setMessages((prev) =>
          prev.map((m) =>
            m.senderType === "MEMBER" && !m.readAt
              ? { ...m, readAt: evt.readAt }
              : m
          )
        );
      }
    });

    return () => {
      unsubMsg();
      unsubRead();
    };
  }, []);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages.length, activeConv?.id]);

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    const body = messageInput.trim();
    if ((!body && !pendingFile) || !activeConv?.id || sending) return;

    setSending(true);
    setErrorMsg(null);
    try {
      let attachmentUrl: string | null = null;
      let attachmentType: "IMAGE" | null = null;

      if (pendingFile) {
        const uploaded = await memberApi.uploadChatImage(
          activeConv.id,
          pendingFile
        );
        attachmentUrl = uploaded.url;
        attachmentType = uploaded.type;
      }

      const created = await memberApi.sendChatMessage(activeConv.id, {
        body,
        attachmentUrl,
        attachmentType,
      });

      setMessages((prev) =>
        prev.some((m) => m.id === created.id) ? prev : [...prev, created]
      );
      setMessageInput("");
      clearPendingImage();
      await loadConversations(true);
    } catch (err: any) {
      setErrorMsg(err?.message || "تعذر إرسال الرسالة");
    } finally {
      setSending(false);
    }
  };

  if (activeConv) {
    return (
      <>
        <div className="bg-white border border-[#E1E5DF] rounded-2xl overflow-hidden flex flex-col h-[560px] shadow-subtle text-start">
          {/* Header */}
          <div className="p-3 bg-[#14181F] text-white flex items-center justify-between gap-2 shrink-0">
            <div className="flex items-center gap-2 min-w-0">
              {conversations.length > 1 && (
                <button
                  type="button"
                  onClick={() => {
                    clearPendingImage();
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
                <span className="text-[10px] text-[#C6F24E] flex items-center gap-1">
                  <span className="h-1.5 w-1.5 rounded-full bg-[#C6F24E] animate-pulse" />
                  محادثة مباشرة بالرسائل والصور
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
                  اسأل عن التمارين أو ابعتله صور وجباتك أو تقرير الـ InBody وسيرد عليك الكابتن فوراً.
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
                      className={`max-w-[82%] rounded-2xl px-3 py-2 text-xs leading-relaxed shadow-2xs space-y-1.5 ${
                        isMine
                          ? "bg-[#14181F] text-white rounded-tr-sm"
                          : "bg-white border border-[#E1E5DF] text-[#14181F] rounded-tl-sm"
                      }`}
                    >
                      {m.attachmentUrl && (
                        <button
                          type="button"
                          onClick={() => setLightboxUrl(m.attachmentUrl)}
                          className="block overflow-hidden rounded-xl border border-black/10 cursor-zoom-in"
                        >
                          <img
                            src={m.attachmentUrl}
                            alt="مرفق المحادثة"
                            className="max-h-64 max-w-full object-cover rounded-xl hover:opacity-95 transition-opacity"
                            loading="lazy"
                          />
                        </button>
                      )}
                      {m.body && <p className="whitespace-pre-line">{m.body}</p>}
                      <div
                        className={`flex items-center justify-end gap-1 text-[9px] ${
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

          {/* Pending Image Preview */}
          {pendingPreviewUrl && (
            <div className="px-3 py-2 bg-[#F8FAF6] border-t border-[#E1E5DF] flex items-center justify-between gap-2 shrink-0">
              <div className="flex items-center gap-2.5 min-w-0">
                <img
                  src={pendingPreviewUrl}
                  alt="معاينة الصورة"
                  className="h-12 w-12 object-cover rounded-xl border border-[#E1E5DF] shrink-0"
                />
                <div className="min-w-0 text-[11px]">
                  <b className="text-[#14181F] block truncate">
                    {pendingFile?.name || "صورة مرفقة"}
                  </b>
                  <span className="text-[#5B6470]">
                    جاهزة للإرسال (يمكنك إضافة تعليق اختياري)
                  </span>
                </div>
              </div>
              <button
                type="button"
                onClick={clearPendingImage}
                className="p-1.5 rounded-lg bg-red-50 hover:bg-red-100 text-red-600 cursor-pointer"
                title="إزالة الصورة"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          )}

          {/* Input */}
          <form
            onSubmit={handleSend}
            className="p-2 bg-white border-t border-[#E1E5DF] flex items-center gap-2 shrink-0"
          >
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => handleSelectImageFile(e.target.files?.[0])}
            />
            <button
              type="button"
              disabled={sending}
              onClick={() => fileInputRef.current?.click()}
              className="h-9 w-9 rounded-xl bg-[#F2F4F1] hover:bg-[#E1E5DF] text-[#14181F] flex items-center justify-center shrink-0 cursor-pointer transition-colors"
              title="إرفاق صورة"
            >
              <ImagePlus className="h-4 w-4" />
            </button>
            <input
              type="text"
              value={messageInput}
              onChange={(e) => setMessageInput(e.target.value)}
              onPaste={(e) => {
                const imgItem = Array.from(e.clipboardData?.items || []).find((i) =>
                  i.type.startsWith("image/")
                );
                if (imgItem) {
                  const pastedFile = imgItem.getAsFile();
                  if (pastedFile) {
                    e.preventDefault();
                    handleSelectImageFile(pastedFile);
                  }
                }
              }}
              placeholder={
                pendingFile
                  ? "اكتب تعليقاً على الصورة (اختياري)..."
                  : "اكتب رسالتك للكابتن أو الصق صورة..."
              }
              disabled={sending}
              className="flex-1 bg-[#F2F4F1] border border-[#E1E5DF] rounded-xl px-3 py-2 text-xs text-[#14181F] focus:outline-none focus:border-[#14181F]"
            />
            <button
              type="submit"
              disabled={sending || (!messageInput.trim() && !pendingFile)}
              className="h-9 px-3 rounded-xl bg-[#14181F] hover:bg-black disabled:opacity-40 text-[#C6F24E] font-bold text-xs flex items-center gap-1 cursor-pointer"
            >
              {sending ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Send className="h-3.5 w-3.5" />
              )}
            </button>
          </form>
        </div>

        {/* Full-Screen Image Lightbox */}
        {lightboxUrl && (
          <div
            onClick={() => setLightboxUrl(null)}
            className="fixed inset-0 z-50 bg-black/85 backdrop-blur-xs flex items-center justify-center p-4"
          >
            <button
              type="button"
              onClick={() => setLightboxUrl(null)}
              className="absolute top-4 end-4 p-2 rounded-full bg-white/15 hover:bg-white/25 text-white cursor-pointer"
            >
              <X className="h-5 w-5" />
            </button>
            <img
              src={lightboxUrl}
              alt="عرض الصورة بالحجم الكامل"
              onClick={(e) => e.stopPropagation()}
              className="max-h-[90vh] max-w-[92vw] rounded-2xl shadow-2xl object-contain"
            />
          </div>
        )}
      </>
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
            اختر مدربك للتواصل المباشر بالرسائل والصور حول التمرين والتغذية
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
