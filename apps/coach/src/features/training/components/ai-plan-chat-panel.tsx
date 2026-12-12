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
} from "lucide-react";
import type {
  AiCoachingMode,
  AiClarifyingQuestion,
  GeneratedWorkoutPlanJson,
  GeneratedNutritionPlanJson,
} from "@gym/contracts";
import type { Trainee } from "../../trainees/api";
import { coachTrainingApi } from "../api";

interface ChatBubble {
  id: string;
  role: "user" | "assistant";
  content: string;
  questions?: AiClarifyingQuestion[];
  workoutPlan?: GeneratedWorkoutPlanJson | null;
  nutritionPlan?: GeneratedNutritionPlanJson | null;
}

interface AiPlanChatPanelProps {
  trainees: Trainee[];
  initialMemberId?: string | null;
  onPlanSaved?: (msg: string) => void;
}

export function AiPlanChatPanel({
  trainees,
  initialMemberId,
  onPlanSaved,
}: AiPlanChatPanelProps) {
  const [selectedMemberId, setSelectedMemberId] = useState<string>(
    initialMemberId || trainees[0]?.memberId || ""
  );
  const [mode, setMode] = useState<AiCoachingMode>("BOTH");
  const [sessionId, setSessionId] = useState<string | undefined>(undefined);
  const [messages, setMessages] = useState<ChatBubble[]>([]);
  const [inputText, setInputText] = useState("");
  const [isSending, setIsSending] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [savedSuccess, setSavedSuccess] = useState<string | null>(null);

  // Track clicked option chips per questionId on the latest clarifying message
  const [selectedChipMap, setSelectedChipMap] = useState<Record<string, string[]>>({});
  const [previewDayIdx, setPreviewDayIdx] = useState<number>(0);
  const [previewNutDayIdx, setPreviewNutDayIdx] = useState<number>(0);

  const chatEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (initialMemberId) {
      setSelectedMemberId(initialMemberId);
    } else if (!selectedMemberId && trainees[0]?.memberId) {
      setSelectedMemberId(trainees[0].memberId);
    }
  }, [initialMemberId, trainees]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, isSending]);

  const handleResetChat = () => {
    setSessionId(undefined);
    setMessages([]);
    setSelectedChipMap({});
    setErrorMsg(null);
    setSavedSuccess(null);
    setPreviewDayIdx(0);
    setPreviewNutDayIdx(0);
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

  const sendMessage = async (opts?: {
    customText?: string;
    questionsToSubmit?: AiClarifyingQuestion[];
    forceGenerate?: boolean;
  }) => {
    const rawText = (opts?.customText ?? inputText).trim();
    const qs = opts?.questionsToSubmit;
    const selectedAnswers = qs
      ? qs
          .filter((q) => (selectedChipMap[q.id] || []).length > 0)
          .map((q) => ({
            questionId: q.id,
            question: q.question,
            answers: selectedChipMap[q.id] || [],
          }))
      : undefined;

    const finalMsg =
      rawText ||
      (selectedAnswers && selectedAnswers.length > 0
        ? "إجابات الأسئلة"
        : opts?.forceGenerate
        ? "ولّد الخطة الآن بالبيانات المتاحة وأفضل افتراضيات علمية"
        : "");

    if (!finalMsg || isSending) return;

    setErrorMsg(null);
    setSavedSuccess(null);
    setIsSending(true);

    const displayUserBubble =
      selectedAnswers && selectedAnswers.length > 0
        ? [
            ...selectedAnswers.map((a) => `• ${a.question}: ${a.answers.join("، ")}`),
            rawText && rawText !== "إجابات الأسئلة" ? rawText : "",
          ]
            .filter(Boolean)
            .join("\n")
        : finalMsg;

    setMessages((prev) => [
      ...prev,
      {
        id: `u_${Date.now()}`,
        role: "user",
        content: displayUserBubble,
      },
    ]);
    setInputText("");
    setSelectedChipMap({});

    try {
      const res = await coachTrainingApi.aiChat({
        sessionId,
        memberId: selectedMemberId || null,
        mode,
        message: finalMsg,
        selectedAnswers,
        forceGenerate: opts?.forceGenerate,
      });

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
    } catch (err: any) {
      setErrorMsg(
        err?.response?.message ||
          err?.message ||
          "تعذر الاتصال بمساعد الذكاء الاصطناعي، يرجى المحاولة مرة أخرى."
      );
    } finally {
      setIsSending(false);
    }
  };

  const handleSavePlans = async (
    workoutPlan?: GeneratedWorkoutPlanJson | null,
    nutritionPlan?: GeneratedNutritionPlanJson | null
  ) => {
    if (!selectedMemberId) {
      setErrorMsg("يرجى اختيار المتدرب أولاً قبل اعتماد وحفظ الخطة");
      return;
    }
    setIsSaving(true);
    setErrorMsg(null);
    setSavedSuccess(null);
    try {
      const savedLabels: string[] = [];
      if (workoutPlan) {
        await coachTrainingApi.saveWorkoutPlan({
          memberId: selectedMemberId,
          ...workoutPlan,
        });
        savedLabels.push("نظام التمرين");
      }
      if (nutritionPlan) {
        await coachTrainingApi.saveNutritionPlan({
          memberId: selectedMemberId,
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
      const msg = `تم اعتماد وحفظ ${savedLabels.join(" و")} بنجاح وإرسال إشعار للمتدرب ${traineeName}!`;
      setSavedSuccess(msg);
      onPlanSaved?.(msg);
    } catch (err: any) {
      setErrorMsg(err?.message || "حدث خطأ أثناء حفظ الخطة");
    } finally {
      setIsSaving(false);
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
                توليد أنظمة التمرين والتغذية بالشات وفق قواعد NASM OPT
              </p>
            </div>
          </div>
          {messages.length > 0 && (
            <button
              type="button"
              onClick={handleResetChat}
              className="p-1.5 rounded-lg bg-[#F2F4F1] hover:bg-[#E1E5DF] text-[#5B6470] hover:text-[#14181F] text-[10px] font-bold flex items-center gap-1 cursor-pointer"
              title="بدء محادثة جديدة"
            >
              <RotateCcw className="h-3 w-3" />
              <span>جديد</span>
            </button>
          )}
        </div>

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
      {errorMsg && (
        <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs font-bold">
          {errorMsg}
        </div>
      )}
      {savedSuccess && (
        <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-bold flex items-center gap-2">
          <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
          <span>{savedSuccess}</span>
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
                      ? "bg-[#14181F] text-white max-w-[90%] font-medium"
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
                {msg.workoutPlan && (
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
                        {msg.workoutPlan.phase || msg.workoutPlan.goal}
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
                            previewDayIdx === idx
                              ? "bg-[#14181F] text-[#C6F24E]"
                              : "bg-[#F2F4F1] text-[#5B6470]"
                          }`}
                        >
                          {d.name}
                        </button>
                      ))}
                    </div>

                    {/* Active Day Exercises */}
                    {msg.workoutPlan.days[previewDayIdx] && (
                      <div className="space-y-1.5">
                        {msg.workoutPlan.days[previewDayIdx]!.exercises.map((ex, eIdx) => (
                          <div
                            key={eIdx}
                            className="p-2 rounded-xl bg-[#F8FAF6] border border-[#E1E5DF] text-[11px] space-y-1"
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
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {/* Generated Nutrition Plan Interactive Preview */}
                {msg.nutritionPlan && (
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
                              previewNutDayIdx === idx
                                ? "bg-emerald-700 text-white"
                                : "bg-[#F2F4F1] text-[#5B6470]"
                            }`}
                          >
                            {d.name}
                          </button>
                        ))}
                      </div>
                    )}

                    {msg.nutritionPlan.days[previewNutDayIdx] && (
                      <div className="space-y-2">
                        {msg.nutritionPlan.days[previewNutDayIdx]!.meals.map((meal, idx) => (
                          <div
                            key={idx}
                            className="p-2 rounded-xl bg-[#F8FAF6] border border-[#E1E5DF] text-[11px] space-y-1"
                          >
                            <div className="flex items-center justify-between font-bold text-[#14181F]">
                              <span>{meal.name}</span>
                              {meal.time && (
                                <span className="text-[10px] text-[#5B6470] font-mono">
                                  {meal.time}
                                </span>
                              )}
                            </div>
                            <ul className="space-y-0.5 text-[10px] text-[#5B6470]">
                              {meal.foods.map((f, fIdx) => (
                                <li key={fIdx} className="flex items-center justify-between gap-2">
                                  <span className="text-[#14181F] font-medium">
                                    • {f.foodNameAr || f.foodName} ({f.quantity} {f.unit})
                                  </span>
                                  <span className="font-mono shrink-0">
                                    {f.calories} kcal · P:{f.protein}g
                                  </span>
                                </li>
                              ))}
                            </ul>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {/* One-Click Save & Assign Action */}
                {(msg.workoutPlan || msg.nutritionPlan) && (
                  <div className="flex flex-col gap-1.5">
                    <Button
                      type="button"
                      variant="lime"
                      disabled={isSaving || !selectedMemberId}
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
                          ? "اعتماد وحفظ وإرسال للمتدرب الآن"
                          : "اختر متدرباً من الأعلى للاعتماد والحفظ"}
                      </span>
                    </Button>
                    <p className="text-[10px] text-[#5B6470] text-center">
                      أو اكتب تعديلك بالأسفل (مثلاً: «بدّل السكوات بليج بريس» أو «زود وجبة سناك»)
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
