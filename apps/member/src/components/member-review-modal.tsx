"use client";

import React, { useState, useEffect } from "react";
import { Star, Dumbbell, Building2, X, CheckCircle2, Shield } from "lucide-react";
import type { PendingReviewPrompt } from "@gym/contracts";
import { memberApi } from "../lib/api";

interface MemberReviewModalProps {
  isOpen: boolean;
  prompts: PendingReviewPrompt[];
  onClose: () => void;
  onSubmitted: (count: number) => void;
}

interface DraftReviewState {
  overallRating: number;
  subRatings: Record<string, number>;
  comment: string;
  isAnonymous: boolean;
}

const COACH_SUB_CRITERIA = [
  { key: "commitment", label: "الالتزام بالمواعيد" },
  { key: "knowledge", label: "الخبرة والشرح التدريبي" },
  { key: "motivation", label: "المتابعة والتحفيز" },
];

const GYM_SUB_CRITERIA = [
  { key: "cleanliness", label: "النظافة والترتيب" },
  { key: "equipment", label: "الأجهزة والمعدات" },
  { key: "staff", label: "تعامل الاستقبال والخدمة" },
];

const RATING_LABELS: Record<number, string> = {
  1: "سيء جداً",
  2: "يحتاج تحسين",
  3: "جيد",
  4: "جيد جداً",
  5: "ممتاز!",
};

function StarPicker({
  value,
  onChange,
  size = "md",
}: {
  value: number;
  onChange: (val: number) => void;
  size?: "sm" | "md";
}) {
  const iconCls = size === "sm" ? "h-5 w-5" : "h-7 w-7";
  return (
    <div className="inline-flex items-center gap-1" dir="ltr">
      {[1, 2, 3, 4, 5].map((star) => {
        const active = star <= value;
        return (
          <button
            key={star}
            type="button"
            onClick={() => onChange(star)}
            className="p-0.5 transition-transform hover:scale-110 cursor-pointer"
            aria-label={`${star} نجوم`}
          >
            <Star
              className={`${iconCls} transition-colors ${
                active
                  ? "fill-amber-400 text-amber-400"
                  : "fill-transparent text-gray-300 hover:text-amber-300"
              }`}
            />
          </button>
        );
      })}
    </div>
  );
}

export function MemberReviewModal({
  isOpen,
  prompts,
  onClose,
  onSubmitted,
}: MemberReviewModalProps) {
  const [drafts, setDrafts] = useState<Record<string, DraftReviewState>>({});
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen || prompts.length === 0) return;
    const init: Record<string, DraftReviewState> = {};
    for (const p of prompts) {
      const key = `${p.subscriptionId}:${p.targetType}`;
      init[key] = {
        overallRating: 0,
        subRatings: {},
        comment: "",
        isAnonymous: false,
      };
    }
    setDrafts(init);
    setError(null);
  }, [isOpen, prompts]);

  if (!isOpen || prompts.length === 0) return null;

  const updateDraft = (key: string, patch: Partial<DraftReviewState>) => {
    setDrafts((prev) => ({
      ...prev,
      [key]: {
        ...(prev[key] || {
          overallRating: 0,
          subRatings: {},
          comment: "",
          isAnonymous: false,
        }),
        ...patch,
      },
    }));
  };

  const updateSubRating = (key: string, subKey: string, val: number) => {
    setDrafts((prev) => {
      const cur = prev[key] || {
        overallRating: 0,
        subRatings: {},
        comment: "",
        isAnonymous: false,
      };
      return {
        ...prev,
        [key]: {
          ...cur,
          subRatings: { ...cur.subRatings, [subKey]: val },
        },
      };
    });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const payloadReviews = [];
    for (const p of prompts) {
      const key = `${p.subscriptionId}:${p.targetType}`;
      const d = drafts[key];
      if (!d || d.overallRating < 1 || d.overallRating > 5) {
        setError(
          p.targetType === "COACH"
            ? `يرجى اختيار تقييمك بالنجوم للكابتن ${p.coachName || ""}`
            : "يرجى اختيار تقييمك بالنجوم لتجربتك في الجيم"
        );
        return;
      }
      payloadReviews.push({
        subscriptionId: p.subscriptionId,
        targetType: p.targetType,
        coachId: p.coachId,
        overallRating: d.overallRating,
        subRatings:
          Object.keys(d.subRatings).length > 0 ? d.subRatings : undefined,
        comment: d.comment.trim() || null,
        isAnonymous: d.isAnonymous,
      });
    }

    setIsSubmitting(true);
    try {
      const res = await memberApi.submitReviews({ reviews: payloadReviews });
      onSubmitted(res?.submittedCount ?? payloadReviews.length);
      onClose();
    } catch (err: any) {
      setError(err?.message || "حدث خطأ أثناء إرسال التقييم، يرجى المحاولة مرة أخرى.");
    } finally {
      setIsSubmitting(false);
    }
  };

  const hasBoth =
    prompts.some((p) => p.targetType === "COACH") &&
    prompts.some((p) => p.targetType === "GYM");

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-3 sm:p-4"
      dir="rtl"
    >
      <div className="bg-white rounded-3xl border border-[#E1E5DF] shadow-2xl w-full max-w-xl max-h-[90vh] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="bg-[#14181F] text-white px-5 py-4 flex items-start justify-between gap-3">
          <div>
            <div className="inline-flex items-center gap-1.5 text-[11px] font-bold text-[#C6F24E] mb-1">
              <Star className="h-3.5 w-3.5 fill-[#C6F24E]" />
              <span>رأيك يهمنا · بعد أول أسبوع من اشتراكك</span>
            </div>
            <h2 className="text-base sm:text-lg font-black">
              {hasBoth
                ? "قيّم تجربتك مع الكابتن وتجربتك في الجيم"
                : prompts[0]?.targetType === "COACH"
                ? `قيّم تجربتك مع الكابتن ${prompts[0]?.coachName || ""}`
                : "قيّم تجربتك في الجيم"}
            </h2>
            <p className="text-[11px] text-[#C9CFD6] mt-0.5">
              تقييمك السريع بيساعدنا نطوّر مستوى التدريب والخدمة باستمرار
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isSubmitting}
            className="p-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-white cursor-pointer"
            aria-label="إغلاق"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <form
          onSubmit={handleSubmit}
          className="flex-1 overflow-y-auto p-5 space-y-5"
        >
          {error && (
            <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs font-bold">
              {error}
            </div>
          )}

          {prompts.map((prompt) => {
            const key = `${prompt.subscriptionId}:${prompt.targetType}`;
            const draft = drafts[key] || {
              overallRating: 0,
              subRatings: {},
              comment: "",
              isAnonymous: false,
            };
            const isCoach = prompt.targetType === "COACH";
            const criteria = isCoach ? COACH_SUB_CRITERIA : GYM_SUB_CRITERIA;

            return (
              <div
                key={key}
                className="p-4 rounded-2xl border border-[#E1E5DF] bg-[#F8FAF6] space-y-4"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <div
                      className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                        isCoach
                          ? "bg-purple-100 text-purple-800"
                          : "bg-[#14181F] text-[#C6F24E]"
                      }`}
                    >
                      {isCoach ? (
                        <Dumbbell className="h-5 w-5" />
                      ) : (
                        <Building2 className="h-5 w-5" />
                      )}
                    </div>
                    <div>
                      <h3 className="text-sm font-black text-[#14181F]">
                        {isCoach
                          ? `تجربتك مع الكابتن ${prompt.coachName || ""}`
                          : "تجربتك العامة في الجيم"}
                      </h3>
                      <p className="text-[11px] text-[#5B6470]">
                        الباقة: {prompt.planName} · منذ {prompt.daysSinceStart} يوم
                      </p>
                    </div>
                  </div>
                </div>

                {/* Overall Star Rating */}
                <div className="bg-white rounded-xl border border-[#E1E5DF] p-3.5 text-center space-y-1.5">
                  <span className="text-xs font-bold text-[#14181F] block">
                    {isCoach
                      ? "تقييمك العام للتدريب مع الكابتن *"
                      : "تقييمك العام لمستوى الجيم *"}
                  </span>
                  <StarPicker
                    value={draft.overallRating}
                    onChange={(val) => updateDraft(key, { overallRating: val })}
                    size="md"
                  />
                  <div className="text-xs font-black text-amber-700 h-4">
                    {draft.overallRating > 0
                      ? RATING_LABELS[draft.overallRating]
                      : "اضغط على النجوم للتقييم"}
                  </div>
                </div>

                {/* Sub-criteria */}
                <div className="space-y-2">
                  <span className="text-[11px] font-bold text-[#5B6470] block">
                    تقييم التفاصيل (اختياري):
                  </span>
                  <div className="space-y-1.5">
                    {criteria.map((c) => (
                      <div
                        key={c.key}
                        className="flex items-center justify-between gap-2 bg-white px-3 py-2 rounded-xl border border-[#E1E5DF]"
                      >
                        <span className="text-xs font-bold text-[#14181F]">
                          {c.label}
                        </span>
                        <StarPicker
                          value={draft.subRatings[c.key] || 0}
                          onChange={(val) => updateSubRating(key, c.key, val)}
                          size="sm"
                        />
                      </div>
                    ))}
                  </div>
                </div>

                {/* Comment */}
                <div>
                  <label className="text-xs font-bold text-[#14181F] block mb-1">
                    {isCoach
                      ? "ملاحظاتك أو نصيحتك عن التدريب مع الكابتن (اختياري)"
                      : "ملاحظاتك أو اقتراحاتك لتطوير الجيم (اختياري)"}
                  </label>
                  <textarea
                    rows={2}
                    value={draft.comment}
                    onChange={(e) =>
                      updateDraft(key, { comment: e.target.value })
                    }
                    placeholder={
                      isCoach
                        ? "احكي لنا عن التزام الكابتن، أسلوب التمرين، والنتائج..."
                        : "احكي لنا عن النظافة، الأجهزة، الاستقبال، أو أي اقتراح..."
                    }
                    className="w-full p-3 bg-white border border-[#E1E5DF] rounded-xl text-xs text-[#14181F] focus:outline-none focus:border-[#14181F] resize-none"
                  />
                </div>

                {/* Anonymous toggle for Coach review */}
                {isCoach && (
                  <label className="flex items-center gap-2 text-[11px] font-bold text-[#5B6470] cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={draft.isAnonymous}
                      onChange={(e) =>
                        updateDraft(key, { isAnonymous: e.target.checked })
                      }
                      className="w-4 h-4 rounded accent-[#14181F]"
                    />
                    <Shield className="h-3.5 w-3.5 text-[#5B6470]" />
                    <span>إخفاء اسمي عن الكابتن (تظهر للإدارة فقط)</span>
                  </label>
                )}
              </div>
            );
          })}

          {/* Footer Buttons */}
          <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-[#E1E5DF]">
            <button
              type="button"
              onClick={onClose}
              disabled={isSubmitting}
              className="px-4 py-2.5 rounded-xl border border-[#E1E5DF] text-xs font-bold text-[#5B6470] hover:bg-[#F2F4F1] cursor-pointer"
            >
              لاحقاً
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className="px-5 py-2.5 rounded-xl bg-[#C6F24E] hover:bg-[#b8e442] text-[#14181F] text-xs font-black flex items-center gap-1.5 shadow-sm cursor-pointer disabled:opacity-60"
            >
              <CheckCircle2 className="h-4 w-4" />
              <span>{isSubmitting ? "جاري الإرسال..." : "إرسال التقييم"}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
