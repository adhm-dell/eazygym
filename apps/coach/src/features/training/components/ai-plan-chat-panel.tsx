"use client";

import React, { useState, useRef, useEffect } from "react";
import { Badge, Button, SearchableSelect } from "@gym/ui";
import {
  Sparkles,
  Send,
  Dumbbell,
  Utensils,
  CheckCircle2,
  Loader2,
  RotateCcw,
  Check,
  Flame,
  Clock,
  History,
  Search,
  Trash2,
  MessageSquare,
  X,
  ArrowLeftRight,
  RefreshCw,
  AlertTriangle,
  BookMarked,
} from "lucide-react";
import type {
  AiChatRequestDto,
  AiCoachingMode,
  AiClarifyingQuestion,
  GeneratedWorkoutPlanJson,
  GeneratedNutritionPlanJson,
} from "@gym/contracts";
import type { Trainee } from "../../trainees/api";
import { coachTrainingApi, type AiSessionSummary } from "../api";

interface ChatBubble {
  id: string;
  role: "user" | "assistant";
  content: string;
  questions?: AiClarifyingQuestion[];
  workoutPlan?: GeneratedWorkoutPlanJson | null;
  nutritionPlan?: GeneratedNutritionPlanJson | null;
  failed?: boolean;
}

interface FailedAiRequest {
  bubbleId: string;
  dto: AiChatRequestDto;
}

interface AiPlanChatPanelProps {
  trainees: Trainee[];
  initialMemberId?: string | null;
  initialMode?: AiCoachingMode;
  prefillPrompt?: string;
  onPrefillConsumed?: () => void;
  onPlanSaved?: (msg: string) => void;
  onOpenLibrary?: () => void;
}

export function AiPlanChatPanel({
  trainees,
  initialMemberId,
  initialMode = "BOTH",
  prefillPrompt,
  onPrefillConsumed,
  onPlanSaved,
  onOpenLibrary,
}: AiPlanChatPanelProps) {
  const [selectedMemberId, setSelectedMemberId] = useState<string>(
    initialMemberId || trainees[0]?.memberId || ""
  );
  const [mode, setMode] = useState<AiCoachingMode>(initialMode);
  const [sessionId, setSessionId] = useState<string | undefined>(undefined);
  const [messages, setMessages] = useState<ChatBubble[]>([]);
  const [inputText, setInputText] = useState("");
  const [isSending, setIsSending] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [isSavingTemplate, setIsSavingTemplate] = useState(false);
  const [alsoSaveToLibrary, setAlsoSaveToLibrary] = useState(true);
  const [templateTagsInput, setTemplateTagsInput] = useState("");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [failedRequest, setFailedRequest] = useState<FailedAiRequest | null>(null);
  const [savedSuccess, setSavedSuccess] = useState<string | null>(null);

  // Track clicked option chips + custom free-text answers per questionId on the latest clarifying message
  const [selectedChipMap, setSelectedChipMap] = useState<Record<string, string[]>>({});
  const [customAnswerMap, setCustomAnswerMap] = useState<Record<string, string>>({});
  const [previewDayIdx, setPreviewDayIdx] = useState<number>(0);
  const [previewNutDayIdx, setPreviewNutDayIdx] = useState<number>(0);

  // AI Chat History state
  const [showHistory, setShowHistory] = useState(false);
  const [historyItems, setHistoryItems] = useState<AiSessionSummary[]>([]);
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [loadingSessionId, setLoadingSessionId] = useState<string | null>(null);
  const [historySearch, setHistorySearch] = useState("");
  const [historyFilterMode, setHistoryFilterMode] = useState<"all" | "member">("all");
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [activeSessionTitle, setActiveSessionTitle] = useState<string | null>(null);

  const chatEndRef = useRef<HTMLDivElement>(null);

  const loadHistory = async (silent = false) => {
    if (!silent) setLoadingHistory(true);
    try {
      const items = await coachTrainingApi.listAiSessions();
      setHistoryItems(Array.isArray(items) ? items : []);
    } catch {
      // ignore quietly
    } finally {
      if (!silent) setLoadingHistory(false);
    }
  };

  useEffect(() => {
    loadHistory(true);
  }, []);

  useEffect(() => {
    if (initialMemberId) {
      setSelectedMemberId(initialMemberId);
    } else if (!selectedMemberId && trainees[0]?.memberId) {
      setSelectedMemberId(trainees[0].memberId);
    }
  }, [initialMemberId, trainees]);

  useEffect(() => {
    if (initialMode) {
      setMode(initialMode);
    }
  }, [initialMode]);

  useEffect(() => {
    if (prefillPrompt && prefillPrompt.trim()) {
      setInputText(prefillPrompt);
      onPrefillConsumed?.();
    }
  }, [prefillPrompt]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, isSending]);

  const handleResetChat = () => {
    setSessionId(undefined);
    setActiveSessionTitle(null);
    setMessages([]);
    setSelectedChipMap({});
    setCustomAnswerMap({});
    setErrorMsg(null);
    setFailedRequest(null);
    setSavedSuccess(null);
    setPreviewDayIdx(0);
    setPreviewNutDayIdx(0);
  };

  const handleLoadSession = async (id: string) => {
    setLoadingSessionId(id);
    setErrorMsg(null);
    setSavedSuccess(null);
    try {
      const detail = await coachTrainingApi.getAiSession(id);
      if (!detail) {
        setErrorMsg("تعذر العثور على هذه المحادثة");
        return;
      }
      setSessionId(detail.id);
      setMode(detail.mode || "BOTH");
      setActiveSessionTitle(detail.title || null);
      if (detail.memberId) {
        setSelectedMemberId(detail.memberId);
      }

      const restored: ChatBubble[] = Array.isArray(detail.messages)
        ? detail.messages.map((m, idx) => ({
            id: `hist_${detail.id}_${idx}`,
            role: m.role,
            content: m.content,
            questions: m.questions,
            workoutPlan: m.workoutPlan || null,
            nutritionPlan: m.nutritionPlan || null,
          }))
        : [];

      // Fallback: if lastDraftPlan exists but wasn't attached to any restored bubble
      const hasAnyPlan = restored.some((b) => b.workoutPlan || b.nutritionPlan);
      if (!hasAnyPlan && detail.lastDraftPlan && restored.length > 0) {
        const lastAssistantIdx = [...restored]
          .map((m, i) => ({ m, i }))
          .reverse()
          .find((x) => x.m.role === "assistant")?.i;
        if (lastAssistantIdx !== undefined) {
          restored[lastAssistantIdx] = {
            ...restored[lastAssistantIdx]!,
            workoutPlan: detail.lastDraftPlan.workoutPlan || null,
            nutritionPlan: detail.lastDraftPlan.nutritionPlan || null,
          };
        }
      }

      setMessages(restored);
      setSelectedChipMap({});
      setCustomAnswerMap({});
      setFailedRequest(null);
      setPreviewDayIdx(0);
      setPreviewNutDayIdx(0);
      setShowHistory(false);
    } catch (err: any) {
      setErrorMsg(err?.message || "تعذر تحميل المحادثة المحفوظة");
    } finally {
      setLoadingSessionId(null);
    }
  };

  const handleDeleteSession = async (id: string) => {
    setDeletingId(id);
    try {
      await coachTrainingApi.deleteAiSession(id);
      setHistoryItems((prev) => prev.filter((item) => item.id !== id));
      if (sessionId === id) {
        handleResetChat();
      }
      setConfirmDeleteId(null);
    } catch (err: any) {
      setErrorMsg(err?.message || "تعذر حذف المحادثة");
    } finally {
      setDeletingId(null);
    }
  };

  const filteredHistory = historyItems.filter((item) => {
    if (historyFilterMode === "member" && selectedMemberId) {
      if (item.memberId !== selectedMemberId) return false;
    }
    const q = historySearch.trim().toLowerCase();
    if (!q) return true;
    return (
      (item.title || "").toLowerCase().includes(q) ||
      (item.member?.name || "").toLowerCase().includes(q) ||
      (item.member?.code || "").toLowerCase().includes(q) ||
      (item.workoutPlanName || "").toLowerCase().includes(q) ||
      (item.nutritionPlanName || "").toLowerCase().includes(q)
    );
  });

  const formatSessionDate = (iso: string) => {
    try {
      return new Date(iso).toLocaleString("ar-EG", {
        month: "short",
        day: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      });
    } catch {
      return "";
    }
  };

  const modeBadgeLabel: Record<string, string> = {
    WORKOUT: "🏋️ تمارين",
    NUTRITION: "🥗 تغذية",
    BOTH: "✨ شامل",
  };

  const phaseLabelAr: Record<string, string> = {
    LOW_VOLUME_HIGH_INTENSITY: "حجم منخفض شدة عالية (HIT)",
    HYPERTROPHY: "تضخيم عضلي حديث",
    MAX_STRENGTH: "قوة قصوى",
    POWER: "قوة انفجارية",
    STRENGTH_ENDURANCE: "تحمّل عضلي",
    STABILIZATION: "تأسيس وثبات",
  };

  const toggleChip = (q: AiClarifyingQuestion, opt: string) => {
    setSelectedChipMap((prev) => {
      const current = prev[q.id] || [];
      if (q.multiSelect) {
        const exists = current.includes(opt);
        return {
          ...prev,
          [q.id]: exists ? current.filter((x) => x !== opt) : [...current, opt],
        };
      }
      return { ...prev, [q.id]: [opt] };
    });
  };

  const formatFriendlyAiError = (err: any): string => {
    const rawMsg = String(err?.response?.message || err?.message || "").trim();
    const status = err?.statusCode || err?.response?.statusCode;
    const isGeneric =
      !rawMsg ||
      /^internal server error$/i.test(rawMsg) ||
      /^request failed$/i.test(rawMsg) ||
      /^failed to fetch$/i.test(rawMsg) ||
      /^bad gateway$/i.test(rawMsg) ||
      /^service unavailable$/i.test(rawMsg);

    if (isGeneric) {
      if (status === 503 || status === 502 || status === 504 || status === 500) {
        return "خدمة الذكاء الاصطناعي عليها ضغط عالٍ حالياً. اضغط «إعادة المحاولة» بالأسفل — تم حفظ رسالتك ولن تحتاج لإعادة كتابتها.";
      }
      return "تعذر الاتصال بمساعد الذكاء الاصطناعي حالياً. اضغط «إعادة المحاولة» لإعادة إرسال نفس الطلب.";
    }
    return rawMsg;
  };

  const executeAiCall = async (dto: AiChatRequestDto, userBubbleId: string) => {
    setErrorMsg(null);
    setFailedRequest(null);
    setSavedSuccess(null);
    setIsSending(true);
    setMessages((prev) =>
      prev.map((m) => (m.id === userBubbleId ? { ...m, failed: false } : m))
    );

    try {
      const res = await coachTrainingApi.aiChat(dto);

      setSessionId(res.sessionId);
      setPreviewDayIdx(0);
      setPreviewNutDayIdx(0);
      setMessages((prev) => [
        ...prev,
        {
          id: `a_${Date.now()}`,
          role: "assistant",
          content: res.assistantMessage,
          questions: res.status === "NEEDS_INFO" ? res.questions : undefined,
          workoutPlan: res.workoutPlan || null,
          nutritionPlan: res.nutritionPlan || null,
        },
      ]);
      loadHistory(true);
    } catch (err: any) {
      setErrorMsg(formatFriendlyAiError(err));
      setFailedRequest({ bubbleId: userBubbleId, dto });
      setMessages((prev) =>
        prev.map((m) => (m.id === userBubbleId ? { ...m, failed: true } : m))
      );
    } finally {
      setIsSending(false);
    }
  };

  const handleRetryFailed = async () => {
    if (!failedRequest || isSending) return;
    await executeAiCall(failedRequest.dto, failedRequest.bubbleId);
  };

  const sendMessage = async (opts?: {
    customText?: string;
    questionsToSubmit?: AiClarifyingQuestion[];
    forceGenerate?: boolean;
  }) => {
    const rawText = (opts?.customText ?? inputText).trim();
    const qs = opts?.questionsToSubmit;
    const selectedAnswers = qs
      ? qs
          .map((q) => {
            const chips = selectedChipMap[q.id] || [];
            const custom = (customAnswerMap[q.id] || "").trim();
            const merged = custom ? [...chips, custom] : chips;
            return {
              questionId: q.id,
              question: q.question,
              answers: merged,
            };
          })
          .filter((a) => a.answers.length > 0)
      : undefined;

    const finalMsg =
      rawText ||
      (selectedAnswers && selectedAnswers.length > 0
        ? "إجابات الأسئلة"
        : opts?.forceGenerate
        ? "ولّد الخطة الآن بالبيانات المتاحة وأفضل افتراضيات علمية"
        : "");

    if (!finalMsg || isSending) return;

    const displayUserBubble =
      selectedAnswers && selectedAnswers.length > 0
        ? [
            ...selectedAnswers.map((a) => `• ${a.question}: ${a.answers.join("، ")}`),
            rawText && rawText !== "إجابات الأسئلة" ? rawText : "",
          ]
            .filter(Boolean)
            .join("\n")
        : finalMsg;

    const userBubbleId = `u_${Date.now()}`;
    setMessages((prev) => [
      ...prev,
      {
        id: userBubbleId,
        role: "user",
        content: displayUserBubble,
      },
    ]);
    setInputText("");
    setSelectedChipMap({});
    setCustomAnswerMap({});

    const dto: AiChatRequestDto = {
      sessionId,
      memberId: selectedMemberId || null,
      mode,
      message: finalMsg,
      selectedAnswers,
      forceGenerate: opts?.forceGenerate,
    };

    await executeAiCall(dto, userBubbleId);
  };

  const parseTemplateTags = () =>
    templateTagsInput
      .split(/[,،]/)
      .map((s) => s.trim())
      .filter(Boolean);

  const handleSavePlans = async (
    workoutPlan?: GeneratedWorkoutPlanJson | null,
    nutritionPlan?: GeneratedNutritionPlanJson | null
  ) => {
    if (!selectedMemberId) {
      setErrorMsg("يرجى اختيار المتدرب أولاً أو استخدم زر «حفظ في مكتبتي»");
      return;
    }
    setIsSaving(true);
    setErrorMsg(null);
    setSavedSuccess(null);
    try {
      const tags = parseTemplateTags();
      const savedLabels: string[] = [];
      if (workoutPlan) {
        await coachTrainingApi.saveWorkoutPlan({
          memberId: selectedMemberId,
          isTemplate: false,
          alsoSaveAsTemplate: alsoSaveToLibrary,
          tags,
          ...workoutPlan,
        });
        savedLabels.push("نظام التمرين");
      }
      if (nutritionPlan) {
        await coachTrainingApi.saveNutritionPlan({
          memberId: selectedMemberId,
          isTemplate: false,
          alsoSaveAsTemplate: alsoSaveToLibrary,
          tags,
          ...nutritionPlan,
          days: nutritionPlan.days.map((d) => ({
            ...d,
            dayType: d.dayType || "moderate",
          })),
        });
        savedLabels.push("نظام التغذية");
      }
      const traineeName =
        trainees.find((t) => t.memberId === selectedMemberId)?.member?.name ||
        "المتدرب";
      const msg = `تم اعتماد وحفظ ${savedLabels.join(" و")} بنجاح وإرسال إشعار للمتدرب ${traineeName}${alsoSaveToLibrary ? " (وحفظ نسخة في مكتبتك لإعادة الاستخدام)" : ""}!`;
      setSavedSuccess(msg);
      onPlanSaved?.(msg);
    } catch (err: any) {
      setErrorMsg(err?.message || "حدث خطأ أثناء حفظ الخطة");
    } finally {
      setIsSaving(false);
    }
  };

  const handleSaveToLibraryOnly = async (
    workoutPlan?: GeneratedWorkoutPlanJson | null,
    nutritionPlan?: GeneratedNutritionPlanJson | null
  ) => {
    setIsSavingTemplate(true);
    setErrorMsg(null);
    setSavedSuccess(null);
    try {
      const tags = parseTemplateTags();
      const savedLabels: string[] = [];
      if (workoutPlan) {
        await coachTrainingApi.saveWorkoutPlan({
          memberId: null,
          isTemplate: true,
          alsoSaveAsTemplate: false,
          tags,
          ...workoutPlan,
        });
        savedLabels.push("نظام التمرين");
      }
      if (nutritionPlan) {
        await coachTrainingApi.saveNutritionPlan({
          memberId: null,
          isTemplate: true,
          alsoSaveAsTemplate: false,
          tags,
          ...nutritionPlan,
          days: nutritionPlan.days.map((d) => ({
            ...d,
            dayType: d.dayType || "moderate",
          })),
        });
        savedLabels.push("نظام التغذية");
      }
      const msg = `تم حفظ ${savedLabels.join(" و")} في مكتبتك بنجاح! يمكنك الآن إسناده لأي متدرب في أي وقت من «مكتبتي».`;
      setSavedSuccess(msg);
      onPlanSaved?.(msg);
    } catch (err: any) {
      setErrorMsg(err?.message || "حدث خطأ أثناء الحفظ في المكتبة");
    } finally {
      setIsSavingTemplate(false);
    }
  };

  const quickPrompts = [
    "اعمل نظام تضخيم عضلي 4 أيام في الجيم",
    "نظام تنشيف وحرق دهون مع الحفاظ على العضل",
    "نظام تغذية عالي البروتين ومناسب لأكلنا اليومي",
    "خطة شاملة تمرين + تغذية للمتدرب حسب ملفه",
  ];

  return (
    <div className="space-y-3 text-start">
      {/* Header & Trainee + Mode Controls */}
      <div className="bg-white border border-[#E1E5DF] rounded-2xl p-3.5 space-y-3 shadow-xs">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <div className="h-8 w-8 rounded-xl bg-[#14181F] text-[#C6F24E] flex items-center justify-center shrink-0">
              <Sparkles className="h-4 w-4" />
            </div>
            <div>
              <h3 className="text-xs font-black text-[#14181F]">
                مساعد الكابتن الذكي (AI Plan Studio)
              </h3>
              <p className="text-[10px] text-[#5B6470]">
                أنظمة حديثة (Evidence-Based & HIT) وتغذية بالبدائل المكافئة
              </p>
            </div>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => {
                const next = !showHistory;
                setShowHistory(next);
                if (next) loadHistory();
              }}
              className={`px-2 py-1.5 rounded-lg text-[10px] font-bold flex items-center gap-1 cursor-pointer transition-colors ${
                showHistory
                  ? "bg-[#14181F] text-[#C6F24E]"
                  : "bg-[#F2F4F1] hover:bg-[#E1E5DF] text-[#14181F]"
              }`}
              title="سجل المحادثات والأنظمة السابقة"
            >
              <History className="h-3.5 w-3.5" />
              <span>السجل</span>
              {historyItems.length > 0 && (
                <span
                  className={`px-1 rounded-full text-[9px] font-mono font-black ${
                    showHistory
                      ? "bg-[#C6F24E] text-[#14181F]"
                      : "bg-[#14181F] text-[#C6F24E]"
                  }`}
                >
                  {historyItems.length}
                </span>
              )}
            </button>

            {messages.length > 0 && (
              <button
                type="button"
                onClick={handleResetChat}
                className="px-2 py-1.5 rounded-lg bg-[#F2F4F1] hover:bg-[#E1E5DF] text-[#5B6470] hover:text-[#14181F] text-[10px] font-bold flex items-center gap-1 cursor-pointer"
                title="بدء محادثة جديدة"
              >
                <RotateCcw className="h-3 w-3" />
                <span>جديد</span>
              </button>
            )}
          </div>
        </div>

        {/* Collapsible AI Chat History Drawer */}
        {showHistory && (
          <div className="p-2.5 rounded-xl bg-[#F6F8F5] border border-[#E1E5DF] space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-black text-[#14181F] flex items-center gap-1.5">
                <History className="h-3.5 w-3.5 text-emerald-700" />
                <span>سجل محادثات وأنظمة الـ AI ({filteredHistory.length})</span>
              </span>
              <button
                type="button"
                onClick={() => setShowHistory(false)}
                className="p-1 rounded-md hover:bg-[#E1E5DF] text-[#5B6470] cursor-pointer"
                title="إغلاق السجل"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>

            {/* Search & Filter */}
            <div className="flex items-center gap-1.5">
              <div className="relative flex-1">
                <Search className="h-3.5 w-3.5 text-[#5B6470] absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={historySearch}
                  onChange={(e) => setHistorySearch(e.target.value)}
                  placeholder="ابحث باسم النظام أو المتدرب..."
                  className="w-full pr-8 pl-2.5 py-1.5 text-[11px] bg-white border border-[#E1E5DF] rounded-lg focus:outline-none focus:border-[#14181F]"
                />
              </div>
              {selectedMemberId && (
                <button
                  type="button"
                  onClick={() =>
                    setHistoryFilterMode((prev) => (prev === "all" ? "member" : "all"))
                  }
                  className={`px-2 py-1.5 rounded-lg text-[10px] font-bold border whitespace-nowrap cursor-pointer ${
                    historyFilterMode === "member"
                      ? "bg-[#14181F] text-[#C6F24E] border-[#14181F]"
                      : "bg-white text-[#5B6470] border-[#E1E5DF] hover:text-[#14181F]"
                  }`}
                >
                  {historyFilterMode === "member" ? "هذا المتدرب" : "الكل"}
                </button>
              )}
            </div>

            {/* Sessions List */}
            <div className="max-h-[240px] overflow-y-auto space-y-1.5">
              {loadingHistory ? (
                <div className="py-5 text-center text-[11px] text-[#5B6470] flex items-center justify-center gap-1.5">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  <span>جاري تحميل السجل...</span>
                </div>
              ) : filteredHistory.length === 0 ? (
                <div className="py-5 text-center text-[11px] text-[#5B6470]">
                  لا توجد محادثات سابقة مطابقة.
                </div>
              ) : (
                filteredHistory.map((item) => {
                  const isCurrent = sessionId === item.id;
                  const isLoadingThis = loadingSessionId === item.id;

                  return (
                    <div
                      key={item.id}
                      className={`p-2 rounded-xl border transition-all ${
                        isCurrent
                          ? "bg-[#C6F24E]/15 border-[#14181F]"
                          : "bg-white border-[#E1E5DF] hover:border-[#14181F]/40"
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => handleLoadSession(item.id)}
                          disabled={isLoadingThis}
                          className="flex-1 min-w-0 text-start space-y-1 cursor-pointer"
                        >
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="text-[11px] font-black text-[#14181F] line-clamp-1">
                              {item.title}
                            </span>
                            {isCurrent && (
                              <span className="text-[9px] font-bold bg-[#14181F] text-[#C6F24E] px-1.5 py-0.5 rounded">
                                مفتوحة الآن
                              </span>
                            )}
                          </div>

                          <div className="flex items-center gap-1.5 flex-wrap text-[10px]">
                            <span className="bg-[#F2F4F1] text-[#14181F] px-1.5 py-0.5 rounded font-bold">
                              {modeBadgeLabel[item.mode] || item.mode}
                            </span>
                            {item.hasWorkoutPlan && (
                              <span className="bg-emerald-50 text-emerald-800 border border-emerald-200 px-1.5 py-0.5 rounded font-bold">
                                ✓ تمرين
                              </span>
                            )}
                            {item.hasNutritionPlan && (
                              <span className="bg-amber-50 text-amber-900 border border-amber-200 px-1.5 py-0.5 rounded font-bold">
                                ✓ تغذية
                              </span>
                            )}
                            {item.member?.name && (
                              <span className="text-[#5B6470] font-bold">
                                👤 {item.member.name}
                              </span>
                            )}
                          </div>

                          <div className="flex items-center gap-2 text-[9px] text-[#5B6470]">
                            <span className="flex items-center gap-0.5">
                              <Clock className="h-2.5 w-2.5" />
                              {formatSessionDate(item.updatedAt)}
                            </span>
                            <span className="flex items-center gap-0.5">
                              <MessageSquare className="h-2.5 w-2.5" />
                              {item.messagesCount} رسالة
                            </span>
                            {isLoadingThis && (
                              <span className="text-emerald-700 font-bold flex items-center gap-1">
                                <Loader2 className="h-2.5 w-2.5 animate-spin" />
                                جاري الفتح...
                              </span>
                            )}
                          </div>
                        </button>

                        {/* Delete Button / Inline Confirm */}
                        <div className="shrink-0">
                          {confirmDeleteId === item.id ? (
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => handleDeleteSession(item.id)}
                                disabled={deletingId === item.id}
                                className="px-1.5 py-1 rounded-md bg-red-600 text-white text-[9px] font-bold cursor-pointer"
                              >
                                {deletingId === item.id ? "..." : "حذف"}
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(null)}
                                className="px-1.5 py-1 rounded-md bg-[#F2F4F1] text-[#5B6470] text-[9px] font-bold cursor-pointer"
                              >
                                إلغاء
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(item.id)}
                              className="p-1.5 rounded-lg text-[#5B6470] hover:text-red-600 hover:bg-red-50 transition-colors cursor-pointer"
                              title="حذف المحادثة"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        )}

        {/* Trainee Selector */}
        <div>
          <label className="text-[11px] font-bold text-[#5B6470] block mb-1">
            المتدرب المستهدف (يتم سحب ملفه البدني و InBody تلقائياً):
          </label>
          <SearchableSelect
            value={selectedMemberId}
            onChange={(e) => setSelectedMemberId(e.target.value)}
            placeholder="اختر المتدرب..."
            className="w-full bg-[#F6F8F5] border border-[#E1E5DF] rounded-xl px-3 py-2 text-xs font-bold"
          >
            <option value="">-- بدون متدرب محدد (مسودة عامة) --</option>
            {trainees.map((t) => (
              <option key={t.memberId} value={t.memberId}>
                {t.member?.name || "متدرب"} (كود: {t.member?.code || "—"})
              </option>
            ))}
          </SearchableSelect>
        </div>

        {/* Mode Toggle */}
        <div className="grid grid-cols-3 gap-1.5 bg-[#F2F4F1] p-1 rounded-xl text-[11px] font-bold">
          {[
            { id: "WORKOUT" as const, label: "🏋️ تمارين" },
            { id: "NUTRITION" as const, label: "🥗 تغذية" },
            { id: "BOTH" as const, label: "✨ شامل" },
          ].map((m) => (
            <button
              key={m.id}
              type="button"
              onClick={() => setMode(m.id)}
              className={`py-1.5 rounded-lg transition-all cursor-pointer ${
                mode === m.id
                  ? "bg-[#14181F] text-[#C6F24E] shadow-xs"
                  : "text-[#5B6470] hover:text-[#14181F]"
              }`}
            >
              {m.label}
            </button>
          ))}
        </div>
      </div>

      {/* Error & Success Feedback */}
      {errorMsg && !failedRequest && (
        <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs font-bold flex items-center justify-between gap-2">
          <span>{errorMsg}</span>
          <button
            type="button"
            onClick={() => setErrorMsg(null)}
            className="text-red-700/70 hover:text-red-900 p-0.5 cursor-pointer"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}
      {savedSuccess && (
        <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-bold flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
            <span>{savedSuccess}</span>
          </div>
          {onOpenLibrary && (
            <button
              type="button"
              onClick={onOpenLibrary}
              className="px-2.5 py-1 rounded-lg bg-emerald-700 text-white text-[10px] font-black hover:bg-emerald-800 cursor-pointer shrink-0 flex items-center gap-1"
            >
              <BookMarked className="h-3 w-3" />
              <span>فتح مكتبتي</span>
            </button>
          )}
        </div>
      )}

      {/* Active Restored Session Banner */}
      {sessionId && activeSessionTitle && messages.length > 0 && (
        <div className="px-3 py-2 rounded-xl bg-[#14181F]/5 border border-[#E1E5DF] flex items-center justify-between gap-2 text-[10px]">
          <span className="font-bold text-[#14181F] truncate">
            📂 محادثة محفوظة: {activeSessionTitle}
          </span>
          <span className="text-[#5B6470] shrink-0">
            يمكنك استكمال التعديل أو الحفظ لأي متدرب
          </span>
        </div>
      )}

      {/* Chat Messages Area */}
      <div className="bg-white border border-[#E1E5DF] rounded-2xl p-3 space-y-3 min-h-[260px] max-h-[480px] overflow-y-auto">
        {messages.length === 0 ? (
          <div className="py-4 space-y-3 text-center">
            <p className="text-xs font-bold text-[#14181F]">
              اكتب طلبك بحرية أو اختر بداية سريعة 👇
            </p>
            <p className="text-[11px] text-[#5B6470] leading-relaxed">
              لو الطلب ناقص تفاصيل (مثل عدد الأيام أو الهدف أو الحساسية)، المساعد هيسألك تلقائياً ويعرضلك اختيارات سريعة تختار منها بضغطة واحدة.
            </p>
            <div className="flex flex-wrap gap-1.5 justify-center pt-1">
              {quickPrompts.map((qp) => (
                <button
                  key={qp}
                  type="button"
                  onClick={() => sendMessage({ customText: qp })}
                  className="text-[11px] font-bold px-3 py-1.5 rounded-full bg-[#F2F4F1] hover:bg-[#14181F] hover:text-[#C6F24E] text-[#14181F] border border-[#E1E5DF] transition-colors cursor-pointer"
                >
                  {qp}
                </button>
              ))}
            </div>

            {/* Quick Resume Recent Sessions */}
            {historyItems.length > 0 && (
              <div className="pt-3 mt-2 border-t border-[#F0F2EE] text-start space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-black text-[#5B6470] flex items-center gap-1">
                    <History className="h-3 w-3" />
                    <span>آخر الأنظمة والمحادثات المحفوظة:</span>
                  </span>
                  {historyItems.length > 3 && (
                    <button
                      type="button"
                      onClick={() => setShowHistory(true)}
                      className="text-[10px] font-bold text-emerald-700 hover:underline cursor-pointer"
                    >
                      عرض الكل ({historyItems.length})
                    </button>
                  )}
                </div>
                <div className="space-y-1">
                  {historyItems.slice(0, 3).map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => handleLoadSession(item.id)}
                      disabled={loadingSessionId === item.id}
                      className="w-full p-2 rounded-xl bg-[#F9FAF8] hover:bg-[#F2F4F1] border border-[#E1E5DF] flex items-center justify-between gap-2 text-start transition-colors cursor-pointer"
                    >
                      <div className="min-w-0 flex-1">
                        <span className="text-[11px] font-bold text-[#14181F] block truncate">
                          {item.title}
                        </span>
                        <span className="text-[9px] text-[#5B6470] block">
                          {modeBadgeLabel[item.mode] || item.mode}
                          {item.member?.name ? ` · ${item.member.name}` : ""} ·{" "}
                          {formatSessionDate(item.updatedAt)}
                        </span>
                      </div>
                      <span className="text-[10px] font-bold text-emerald-700 shrink-0">
                        {loadingSessionId === item.id ? "جاري..." : "فتح ↩"}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        ) : (
          messages.map((msg, mIdx) => {
            const isLastMessage = mIdx === messages.length - 1;
            return (
              <div
                key={msg.id}
                className={`flex flex-col gap-2 ${
                  msg.role === "user" ? "items-start" : "items-stretch"
                }`}
              >
                <div
                  className={`rounded-2xl p-3 text-xs leading-relaxed whitespace-pre-line ${
                    msg.role === "user"
                      ? msg.failed
                        ? "bg-[#14181F] text-white max-w-[90%] font-medium ring-2 ring-red-400"
                        : "bg-[#14181F] text-white max-w-[90%] font-medium"
                      : "bg-[#F6F8F5] border border-[#E1E5DF] text-[#14181F]"
                  }`}
                >
                  {msg.content}
                </div>

                {/* Interactive Clarifying Questions with Clickable Option Chips */}
                {msg.questions && msg.questions.length > 0 && isLastMessage && (
                  <div className="p-3 rounded-2xl bg-amber-50/60 border border-amber-200 space-y-3">
                    {msg.questions.map((q) => {
                      const picked = selectedChipMap[q.id] || [];
                      return (
                        <div key={q.id} className="space-y-1.5">
                          <p className="text-xs font-bold text-[#14181F]">
                            {q.question}
                            {q.multiSelect && (
                              <span className="text-[10px] text-[#5B6470] font-normal ms-1">
                                (يمكن اختيار أكثر من إجابة)
                              </span>
                            )}
                          </p>
                          <div className="flex flex-wrap gap-1.5">
                            {q.options.map((opt) => {
                              const isPicked = picked.includes(opt);
                              return (
                                <button
                                  key={opt}
                                  type="button"
                                  onClick={() => toggleChip(q, opt)}
                                  className={`px-2.5 py-1.5 rounded-xl text-[11px] font-bold border transition-all cursor-pointer flex items-center gap-1 ${
                                    isPicked
                                      ? "bg-[#14181F] text-[#C6F24E] border-[#14181F] shadow-xs"
                                      : "bg-white text-[#14181F] border-[#E1E5DF] hover:border-[#14181F]"
                                  }`}
                                >
                                  {isPicked && <Check className="h-3 w-3" />}
                                  <span>{opt}</span>
                                </button>
                              );
                            })}
                          </div>
                          {q.allowCustomInput && (
                            <input
                              type="text"
                              value={customAnswerMap[q.id] || ""}
                              onChange={(e) =>
                                setCustomAnswerMap((prev) => ({
                                  ...prev,
                                  [q.id]: e.target.value,
                                }))
                              }
                              placeholder={
                                q.inputPlaceholder ||
                                "أو اكتب إجابة / أرقام مخصصة هنا..."
                              }
                              className="w-full mt-1 px-2.5 py-1.5 rounded-xl bg-white border border-amber-300 text-[11px] font-medium text-[#14181F] placeholder:text-[#5B6470]/80 focus:outline-none focus:border-[#14181F]"
                            />
                          )}
                        </div>
                      );
                    })}

                    <div className="flex items-center gap-2 pt-2 border-t border-amber-200/80">
                      <Button
                        type="button"
                        variant="lime"
                        size="sm"
                        disabled={isSending}
                        onClick={() =>
                          sendMessage({ questionsToSubmit: msg.questions })
                        }
                        className="flex-1 font-black text-xs rounded-xl"
                      >
                        إرسال اختياراتي وتوليد الخطة
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={isSending}
                        onClick={() => sendMessage({ forceGenerate: true })}
                        className="text-[11px] font-bold rounded-xl"
                      >
                        تخطي وتوليد فوراً
                      </Button>
                    </div>
                  </div>
                )}

                {/* Generated Workout Plan Interactive Preview */}
                {msg.workoutPlan && (() => {
                  const safeDayIdx = Math.min(
                    previewDayIdx,
                    Math.max(0, msg.workoutPlan.days.length - 1)
                  );
                  const activeWorkoutDay = msg.workoutPlan.days[safeDayIdx];
                  return (
                  <div className="p-3 rounded-2xl bg-white border-2 border-[#14181F] space-y-2.5 shadow-xs">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-1.5">
                          <Dumbbell className="h-4 w-4 text-[#14181F]" />
                          <b className="text-xs font-black text-[#14181F]">
                            {msg.workoutPlan.name}
                          </b>
                        </div>
                        <p className="text-[10px] text-[#5B6470] mt-0.5">
                          {msg.workoutPlan.splitName || "برنامج متكامل"} · {msg.workoutPlan.weeks} أسابيع ·{" "}
                          {msg.workoutPlan.days.length} أيام
                        </p>
                      </div>
                      <Badge variant="lime" className="text-[10px] shrink-0">
                        {(msg.workoutPlan.phase && phaseLabelAr[msg.workoutPlan.phase]) ||
                          msg.workoutPlan.phase ||
                          msg.workoutPlan.goal}
                      </Badge>
                    </div>

                    {/* Day Pills */}
                    <div className="flex gap-1 overflow-x-auto pb-1">
                      {msg.workoutPlan.days.map((d, idx) => (
                        <button
                          key={idx}
                          type="button"
                          onClick={() => setPreviewDayIdx(idx)}
                          className={`px-2.5 py-1 rounded-lg text-[10px] font-bold whitespace-nowrap cursor-pointer ${
                            safeDayIdx === idx
                              ? "bg-[#14181F] text-[#C6F24E]"
                              : "bg-[#F2F4F1] text-[#5B6470]"
                          }`}
                        >
                          {d.name}
                        </button>
                      ))}
                    </div>

                    {/* Active Day Exercises */}
                    {activeWorkoutDay && (
                      <div className="space-y-1.5">
                        {activeWorkoutDay.exercises.map((ex, eIdx) => {
                          const alts = Array.isArray(ex.alternatives) ? ex.alternatives : [];
                          return (
                            <div
                              key={eIdx}
                              className="p-2 rounded-xl bg-[#F8FAF6] border border-[#E1E5DF] text-[11px] space-y-1.5"
                            >
                              <div className="flex items-center justify-between gap-2">
                                <b className="text-[#14181F] font-bold">
                                  {eIdx + 1}. {ex.exerciseNameAr || ex.exerciseName}
                                </b>
                                <span className="font-mono font-black text-[10px] px-1.5 py-0.5 rounded bg-[#14181F] text-[#C6F24E] shrink-0">
                                  {ex.sets} × {ex.repsMin}-{ex.repsMax}
                                </span>
                              </div>
                              <div className="flex flex-wrap gap-2 text-[10px] text-[#5B6470]">
                                {ex.exerciseNameAr && <span>{ex.exerciseName}</span>}
                                {ex.equipment && <span>• {ex.equipment}</span>}
                                <span className="flex items-center gap-0.5">
                                  <Clock className="h-2.5 w-2.5" /> {ex.restSeconds}ث
                                </span>
                                {ex.rirTarget && <span>• {ex.rirTarget}</span>}
                              </div>

                              {/* Exercise Alternatives */}
                              {alts.length > 0 && (
                                <div className="pt-1.5 border-t border-[#E1E5DF]/80 space-y-1">
                                  <span className="text-[9px] font-black text-emerald-800 flex items-center gap-1">
                                    <ArrowLeftRight className="h-2.5 w-2.5" />
                                    <span>بدائل التمرين:</span>
                                  </span>
                                  <div className="flex flex-wrap gap-1">
                                    {alts.map((alt, aIdx) => (
                                      <span
                                        key={aIdx}
                                        title={alt.notes || undefined}
                                        className="px-1.5 py-0.5 rounded-md bg-white border border-emerald-200 text-[9px] font-semibold text-[#14181F]"
                                      >
                                        {alt.nameAr || alt.name}
                                        {alt.equipment ? ` (${alt.equipment})` : ""}
                                      </span>
                                    ))}
                                  </div>
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                  );
                })()}

                {/* Generated Nutrition Plan Interactive Preview */}
                {msg.nutritionPlan && (() => {
                  const safeNutIdx = Math.min(
                    previewNutDayIdx,
                    Math.max(0, msg.nutritionPlan.days.length - 1)
                  );
                  const activeNutritionDay = msg.nutritionPlan.days[safeNutIdx];
                  return (
                  <div className="p-3 rounded-2xl bg-white border-2 border-emerald-600 space-y-2.5 shadow-xs">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-1.5">
                          <Utensils className="h-4 w-4 text-emerald-700" />
                          <b className="text-xs font-black text-[#14181F]">
                            {msg.nutritionPlan.name}
                          </b>
                        </div>
                        <p className="text-[10px] text-[#5B6470] mt-0.5">
                          {msg.nutritionPlan.weeks} أسابيع · {msg.nutritionPlan.dietType || "متوازن"}
                        </p>
                      </div>
                      <span className="text-[10px] font-black px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-900 flex items-center gap-1 shrink-0">
                        <Flame className="h-3 w-3" />
                        {msg.nutritionPlan.dailyCalories} سعرة
                      </span>
                    </div>

                    <div className="grid grid-cols-3 gap-1.5 text-center text-[10px]">
                      <div className="p-1.5 rounded-lg bg-blue-50 text-blue-900 font-bold">
                        بروتين: {msg.nutritionPlan.dailyProtein}g
                      </div>
                      <div className="p-1.5 rounded-lg bg-amber-50 text-amber-900 font-bold">
                        كارب: {msg.nutritionPlan.dailyCarbs}g
                      </div>
                      <div className="p-1.5 rounded-lg bg-rose-50 text-rose-900 font-bold">
                        دهون: {msg.nutritionPlan.dailyFat}g
                      </div>
                    </div>

                    {msg.nutritionPlan.days.length > 1 && (
                      <div className="flex gap-1 overflow-x-auto pb-1">
                        {msg.nutritionPlan.days.map((d, idx) => (
                          <button
                            key={idx}
                            type="button"
                            onClick={() => setPreviewNutDayIdx(idx)}
                            className={`px-2.5 py-1 rounded-lg text-[10px] font-bold whitespace-nowrap cursor-pointer ${
                              safeNutIdx === idx
                                ? "bg-emerald-700 text-white"
                                : "bg-[#F2F4F1] text-[#5B6470]"
                            }`}
                          >
                            {d.name}
                          </button>
                        ))}
                      </div>
                    )}

                    {activeNutritionDay && (
                      <div className="space-y-2">
                        {activeNutritionDay.meals.map((meal, idx) => (
                          <div
                            key={idx}
                            className="p-2 rounded-xl bg-[#F8FAF6] border border-[#E1E5DF] text-[11px] space-y-1.5"
                          >
                            <div className="flex items-center justify-between font-bold text-[#14181F]">
                              <span>{meal.name}</span>
                              {meal.time && (
                                <span className="text-[10px] text-[#5B6470] font-mono">
                                  {meal.time}
                                </span>
                              )}
                            </div>
                            <ul className="space-y-1.5 text-[10px] text-[#5B6470]">
                              {meal.foods.map((f, fIdx) => {
                                const alts = Array.isArray(f.alternatives) ? f.alternatives : [];
                                return (
                                  <li
                                    key={fIdx}
                                    className="space-y-1 pb-1 border-b border-[#E1E5DF]/60 last:border-b-0 last:pb-0"
                                  >
                                    <div className="flex items-center justify-between gap-2">
                                      <span className="text-[#14181F] font-bold">
                                        • {f.foodNameAr || f.foodName} ({f.quantity} {f.unit})
                                      </span>
                                      <span className="font-mono shrink-0 text-[9px]">
                                        {f.calories} kcal · P:{f.protein}g · C:{f.carbs}g · F:{f.fat}g
                                      </span>
                                    </div>
                                    {/* Macro-matched Gram-for-Gram Food Alternatives */}
                                    {alts.length > 0 && (
                                      <div className="pr-2.5 flex flex-wrap items-center gap-1">
                                        <span className="text-[9px] font-black text-emerald-800 flex items-center gap-0.5 shrink-0">
                                          <ArrowLeftRight className="h-2.5 w-2.5" />
                                          <span>البدائل:</span>
                                        </span>
                                        {alts.map((alt, aIdx) => (
                                          <span
                                            key={aIdx}
                                            className="px-1.5 py-0.5 rounded-md bg-white border border-emerald-200 text-[9px] font-semibold text-emerald-950"
                                          >
                                            {alt.quantity} {alt.unit || "g"} {alt.nameAr || alt.name}
                                            {alt.protein !== undefined
                                              ? ` (P:${alt.protein}g${alt.calories ? ` · ${alt.calories}kcal` : ""})`
                                              : ""}
                                          </span>
                                        ))}
                                      </div>
                                    )}
                                  </li>
                                );
                              })}
                            </ul>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                  );
                })()}

                {/* Quick Follow-Up Tweak Pills + One-Click Save & Assign Action */}
                {(msg.workoutPlan || msg.nutritionPlan) && (
                  <div className="flex flex-col gap-2">
                    {isLastMessage && (
                      <div className="flex flex-wrap gap-1">
                        {msg.nutritionPlan && (
                          <button
                            type="button"
                            disabled={isSending}
                            onClick={() =>
                              sendMessage({
                                customText:
                                  "أضف 3 بدائل مكافئة بالجرام لكل مصدر بروتين (الفراخ/اللحمة/السمك/التونة) والكارب في النظام الغذائي",
                              })
                            }
                            className="text-[10px] font-bold px-2.5 py-1 rounded-full bg-emerald-50 hover:bg-emerald-100 text-emerald-900 border border-emerald-200 cursor-pointer"
                          >
                            🔄 زوّد بدائل الفراخ والبروتين
                          </button>
                        )}
                        {msg.workoutPlan && (
                          <>
                            <button
                              type="button"
                              disabled={isSending}
                              onClick={() =>
                                sendMessage({
                                  customText:
                                    "حوّل نظام التمرين إلى Low Volume High Intensity (1-2 مجموعة فعلية للفشل 0-1 RIR) مع الحفاظ على البدائل",
                                })
                              }
                              className="text-[10px] font-bold px-2.5 py-1 rounded-full bg-[#F2F4F1] hover:bg-[#14181F] hover:text-[#C6F24E] text-[#14181F] border border-[#E1E5DF] cursor-pointer"
                            >
                              ⚡ حوّله لـ Low Volume HIT
                            </button>
                            <button
                              type="button"
                              disabled={isSending}
                              onClick={() =>
                                sendMessage({
                                  customText:
                                    "زوّد بدائل إضافية لكل تمرين (بديل بالدمبل وبديل على الجهاز/الكابل)",
                                })
                              }
                              className="text-[10px] font-bold px-2.5 py-1 rounded-full bg-[#F2F4F1] hover:bg-[#14181F] hover:text-[#C6F24E] text-[#14181F] border border-[#E1E5DF] cursor-pointer"
                            >
                              🔄 زوّد بدائل التمارين
                            </button>
                          </>
                        )}
                      </div>
                    )}
                    {/* Library Save Options & Dual Action Buttons */}
                    <div className="p-2.5 rounded-xl bg-[#F8FAF6] border border-[#E1E5DF] space-y-2">
                      <div className="flex flex-col sm:flex-row sm:items-center gap-2">
                        <label className="flex items-center gap-1.5 text-[11px] font-bold text-[#14181F] cursor-pointer select-none">
                          <input
                            type="checkbox"
                            checked={alsoSaveToLibrary}
                            onChange={(e) => setAlsoSaveToLibrary(e.target.checked)}
                            className="accent-[#14181F] h-3.5 w-3.5 rounded"
                          />
                          <span>احفظ نسخة تلقائياً في مكتبتي عند الإسناد</span>
                        </label>
                        <input
                          type="text"
                          value={templateTagsInput}
                          onChange={(e) => setTemplateTagsInput(e.target.value)}
                          placeholder="وسوم اختيارية (مثال: تضخيم، 4 أيام)"
                          className="sm:flex-1 px-2.5 py-1 rounded-lg bg-white border border-[#E1E5DF] text-[10px] focus:outline-none focus:border-[#14181F]"
                        />
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <Button
                          type="button"
                          variant="lime"
                          disabled={isSaving || isSavingTemplate || !selectedMemberId}
                          onClick={() => handleSavePlans(msg.workoutPlan, msg.nutritionPlan)}
                          className="w-full font-black text-xs py-2.5 rounded-xl shadow-sm"
                        >
                          {isSaving ? (
                            <Loader2 className="h-4 w-4 animate-spin me-1.5" />
                          ) : (
                            <CheckCircle2 className="h-4 w-4 me-1.5" />
                          )}
                          <span>
                            {selectedMemberId
                              ? "اعتماد وإرسال للمتدرب"
                              : "اختر متدرباً للإرسال المباشر"}
                          </span>
                        </Button>

                        <Button
                          type="button"
                          variant="default"
                          disabled={isSaving || isSavingTemplate}
                          onClick={() =>
                            handleSaveToLibraryOnly(msg.workoutPlan, msg.nutritionPlan)
                          }
                          className="w-full bg-[#14181F] text-[#C6F24E] hover:bg-black font-black text-xs py-2.5 rounded-xl shadow-sm"
                        >
                          {isSavingTemplate ? (
                            <Loader2 className="h-4 w-4 animate-spin me-1.5" />
                          ) : (
                            <BookMarked className="h-4 w-4 me-1.5" />
                          )}
                          <span>حفظ في مكتبتي فقط (قالب)</span>
                        </Button>
                      </div>
                    </div>
                    <p className="text-[10px] text-[#5B6470] text-center">
                      أو اكتب تعديلك بالأسفل (مثلاً: «حط بدائل للفراخ» أو «بدّل السكوات بليج بريس»)
                    </p>
                  </div>
                )}
              </div>
            );
          })
        )}

        {isSending && (
          <div className="p-3 rounded-2xl bg-[#F6F8F5] border border-[#E1E5DF] text-xs font-bold text-[#5B6470] flex items-center gap-2">
            <Loader2 className="h-4 w-4 animate-spin text-[#14181F]" />
            <span>جاري تحليل البيانات وتصميم البرنامج بالذكاء الاصطناعي...</span>
          </div>
        )}

        {/* Inline Actionable Retry Card right below the failed message */}
        {!isSending && failedRequest && errorMsg && (
          <div className="p-3 rounded-2xl bg-red-50/90 border border-red-200 space-y-2.5">
            <div className="flex items-start gap-2 text-xs text-red-900">
              <AlertTriangle className="h-4 w-4 text-red-600 shrink-0 mt-0.5" />
              <div className="space-y-0.5 flex-1">
                <b className="font-black block">تعذر إتمام الطلب مؤقتاً</b>
                <p className="text-[11px] leading-relaxed text-red-800">{errorMsg}</p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="lime"
                size="sm"
                onClick={handleRetryFailed}
                className="flex-1 font-black text-xs rounded-xl flex items-center justify-center gap-1.5"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                <span>إعادة المحاولة الآن (بنفس بياناتك)</span>
              </Button>
              <button
                type="button"
                onClick={() => {
                  setFailedRequest(null);
                  setErrorMsg(null);
                }}
                className="px-3 py-2 rounded-xl bg-white border border-red-200 text-[11px] font-bold text-red-700 hover:bg-red-100 cursor-pointer"
              >
                تجاهل
              </button>
            </div>
          </div>
        )}
        <div ref={chatEndRef} />
      </div>

      {/* Chat Input Form */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          sendMessage();
        }}
        className="flex items-center gap-2 bg-white border border-[#E1E5DF] rounded-2xl p-2 shadow-xs"
      >
        <input
          type="text"
          value={inputText}
          onChange={(e) => setInputText(e.target.value)}
          placeholder="اكتب طلبك أو تعديلك هنا..."
          disabled={isSending}
          className="flex-1 bg-transparent px-2 py-1.5 text-xs text-[#14181F] placeholder:text-[#5B6470] focus:outline-none"
        />
        <button
          type="submit"
          disabled={isSending || !inputText.trim()}
          className="h-9 px-3.5 rounded-xl bg-[#14181F] hover:bg-black disabled:opacity-40 text-[#C6F24E] font-bold text-xs flex items-center gap-1 cursor-pointer transition-colors"
        >
          <Send className="h-3.5 w-3.5" />
          <span>إرسال</span>
        </button>
      </form>
    </div>
  );
}
