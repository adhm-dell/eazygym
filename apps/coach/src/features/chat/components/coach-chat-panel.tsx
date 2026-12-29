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
  ImagePlus,
  X,
} from "lucide-react";
import type { ChatConversationItem, ChatMessageItem } from "@gym/contracts";
import { coachChatApi } from "../api";
import { subscribeCoachRealtime } from "../../../lib/realtime";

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

  // Image attachment state
  const [pendingFile, setPendingFile] = useState<File | null>(null);
  const [pendingPreviewUrl, setPendingPreviewUrl] = useState<string | null>(null);
  const [lightboxUrl, setLightboxUrl] = useState<string | null>(null);

  const endRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const activeConvRef = useRef<ChatConversationItem | null>(null);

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
    clearPendingImage();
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

  // Real-time WebSocket chat messages & read receipts (instant delivery!)
  useEffect(() => {
    const unsubMsg = subscribeCoachRealtime<{
      conversationId: string;
      message: ChatMessageItem;
    }>("chat:message", async (evt) => {
      if (!evt?.message) return;
      const cur = activeConvRef.current;
      if (cur?.id && evt.conversationId === cur.id) {
        setMessages((prev) => {
          if (prev.some((m) => m.id === evt.message.id)) return prev;
          return [...prev, evt.message];
        });
        if (evt.message.senderType === "MEMBER") {
          coachChatApi.markRead(cur.id).catch(() => {});
        }
      }
      await loadConversations(true);
    });

    const unsubRead = subscribeCoachRealtime<{
      conversationId: string;
      readerRole: "COACH" | "MEMBER";
      readAt: string;
    }>("chat:read", (evt) => {
      const cur = activeConvRef.current;
      if (
        cur?.id &&
        evt.conversationId === cur.id &&
        evt.readerRole === "MEMBER"
      ) {
        setMessages((prev) =>
          prev.map((m) =>
            m.senderType === "COACH" && !m.readAt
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

  const handleSend = async (customBody?: string) => {
    const body = (customBody ?? messageInput).trim();
    const fileToSend = customBody ? null : pendingFile;
    if ((!body && !fileToSend) || !activeConv?.id || sending) return;

    setSending(true);
    setErrorMsg(null);
    try {
      let attachmentUrl: string | null = null;
      let attachmentType: "IMAGE" | null = null;

      if (fileToSend) {
        const uploaded = await coachChatApi.uploadImage(activeConv.id, fileToSend);
        attachmentUrl = uploaded.url;
        attachmentType = uploaded.type;
      }

      const created = await coachChatApi.sendMessage(activeConv.id, {
        body,
        attachmentUrl,
        attachmentType,
      });

      setMessages((prev) =>
        prev.some((m) => m.id === created.id) ? prev : [...prev, created]
      );
      if (!customBody) {
        setMessageInput("");
        clearPendingImage();
      }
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
      <>
        <div className="bg-white border border-[#E1E5DF] rounded-2xl overflow-hidden flex flex-col h-[580px] shadow-xs text-start">
          {/* Thread Header */}
          <div className="p-3 bg-[#14181F] text-white flex items-center justify-between gap-2 shrink-0">
            <div className="flex items-center gap-2 min-w-0">
              <button
                type="button"
                onClick={() => {
                  clearPendingImage();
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
            <span className="text-[10px] text-[#C6F24E] font-bold shrink-0 flex items-center gap-1">
              <span className="h-1.5 w-1.5 rounded-full bg-[#C6F24E] animate-pulse" />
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
                <p className="font-bold text-[#14181F]">
                  ابدأ المحادثة مع {activeConv.memberName}
                </p>
                <p className="text-[11px]">
                  ابعثله توجيهاتك أو صور التمارين والوجبات وهتوصله فوراً.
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
                      className={`max-w-[82%] rounded-2xl px-3 py-2 text-xs leading-relaxed shadow-2xs space-y-1.5 ${
                        isMine
                          ? "bg-[#14181F] text-white rounded-tr-sm"
                          : "bg-white border border-[#E1E5DF] text-[#14181F] rounded-tl-sm"
                      }`}
                    >
                      {m.attachmentUrl && (
                        <button
                          type="button"
                          onClick={() => setLightboxUrl(m.attachmentUrl || null)}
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

          {/* Pending Image Preview Bar */}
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

          {/* Input Form */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleSend();
            }}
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
              title="إرسال صورة"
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
                  : "اكتب رسالتك للمتدرب أو الصق صورة..."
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
              تواصل مباشر مع متدربيك بالرسائل والصور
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
