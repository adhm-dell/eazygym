"use client";

import React, { useEffect, useState, useMemo } from "react";
import Link from "next/link";
import {
  Star,
  Trophy,
  Award,
  TrendingUp,
  ShieldCheck,
  AlertTriangle,
  Search,
  RefreshCw,
  Dumbbell,
  Building2,
  MessageSquare,
  AlertCircle,
  EyeOff,
} from "lucide-react";
import { Button, Badge, SearchableSelect } from "@gym/ui";
import { useShift } from "../../../lib/shift-context";
import { formatMoney } from "../../../lib/money";
import { reviewsApi } from "../../../features/reviews/api";
import type {
  AdminReviewsListResponse,
  CoachMonthlyScorecardResponse,
  CoachMonthlyScorecardItem,
} from "@gym/contracts";

const SUB_RATING_LABELS: Record<string, string> = {
  commitment: "الالتزام بالمواعيد",
  knowledge: "الخبرة والشرح",
  motivation: "المتابعة والتحفيز",
  cleanliness: "النظافة",
  equipment: "الأجهزة",
  staff: "الاستقبال والخدمة",
};

function renderStars(rating: number) {
  return (
    <span className="inline-flex items-center gap-0.5" dir="ltr">
      {[1, 2, 3, 4, 5].map((i) => (
        <Star
          key={i}
          className={`h-3.5 w-3.5 ${
            i <= Math.round(rating)
              ? "fill-amber-400 text-amber-400"
              : "fill-transparent text-gray-300"
          }`}
        />
      ))}
    </span>
  );
}

function gradeBadgeClass(grade: CoachMonthlyScorecardItem["grade"]) {
  switch (grade) {
    case "ممتاز":
      return "bg-emerald-100 text-emerald-900 border-emerald-200";
    case "جيد جداً":
      return "bg-lime-100 text-lime-900 border-lime-200";
    case "جيد":
      return "bg-amber-100 text-amber-900 border-amber-200";
    default:
      return "bg-red-100 text-red-800 border-red-200";
  }
}

export default function ReviewsAndPerformancePage() {
  const { currentUser } = useShift();
  const isAdmin =
    currentUser?.role === "GYM_ADMIN" || currentUser?.role === "SUPER_ADMIN";

  const now = new Date();
  // Default to previous month if today is the 1st of the month so end-of-month evaluation is immediately visible
  const defaultDate =
    now.getDate() <= 3
      ? new Date(now.getFullYear(), now.getMonth() - 1, 1)
      : now;

  const [selectedYear, setSelectedYear] = useState<number>(defaultDate.getFullYear());
  const [selectedMonth, setSelectedMonth] = useState<number>(defaultDate.getMonth() + 1);
  const [activeTab, setActiveTab] = useState<"scorecard" | "reviews">("scorecard");

  const [scorecard, setScorecard] = useState<CoachMonthlyScorecardResponse | null>(null);
  const [reviewsData, setReviewsData] = useState<AdminReviewsListResponse | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Reviews filter state
  const [reviewScopeMonth, setReviewScopeMonth] = useState<"MONTH" | "ALL">("ALL");
  const [targetFilter, setTargetFilter] = useState<"ALL" | "GYM" | "COACH">("ALL");
  const [coachFilter, setCoachFilter] = useState<string>("ALL");
  const [ratingFilter, setRatingFilter] = useState<string>("ALL");
  const [searchQuery, setSearchQuery] = useState("");

  const monthKey = `${selectedYear}-${String(selectedMonth).padStart(2, "0")}`;

  const loadData = async () => {
    setIsLoading(true);
    setError(null);
    try {
      const [sc, rev] = await Promise.all([
        reviewsApi.getCoachScorecard(monthKey),
        reviewsApi.listReviews({
          month: reviewScopeMonth === "MONTH" ? monthKey : undefined,
          targetType: targetFilter,
          coachId: coachFilter,
          rating:
            ratingFilter !== "ALL" && ratingFilter !== "LOW"
              ? Number(ratingFilter)
              : undefined,
          maxRating: ratingFilter === "LOW" ? 2 : undefined,
          search: searchQuery || undefined,
        }),
      ]);
      setScorecard(sc);
      setReviewsData(rev);
    } catch (err: any) {
      setError(err?.message || "تعذر تحميل بيانات التقييمات وأداء المدربين");
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    if (!isAdmin && currentUser) return;
    loadData();
  }, [
    selectedYear,
    selectedMonth,
    reviewScopeMonth,
    targetFilter,
    coachFilter,
    ratingFilter,
    isAdmin,
  ]);

  const coachOptions = useMemo(() => {
    const list = scorecard?.coaches || [];
    return [
      { value: "ALL", label: "كل المدربين" },
      ...list.map((c) => ({ value: c.coachId, label: c.coachName })),
    ];
  }, [scorecard]);

  if (currentUser && !isAdmin) {
    return (
      <div className="p-8 max-w-lg mx-auto text-center space-y-4 pt-16" dir="rtl">
        <div className="p-8 bg-red-50 border border-red-200 rounded-3xl space-y-3 shadow-subtle">
          <AlertCircle className="h-12 w-12 text-red-600 mx-auto" />
          <h2 className="text-lg font-black text-red-900">غير مصرح بالدخول</h2>
          <p className="text-xs text-red-700 leading-relaxed font-medium">
            صفحة تقييمات العملاء وأداء المدربين مخصصة لمدير النادي فقط.
          </p>
          <div className="pt-2">
            <Link href="/">
              <Button variant="outline" size="sm" className="text-xs font-bold">
                العودة للرئيسية
              </Button>
            </Link>
          </div>
        </div>
      </div>
    );
  }

  const topCoach = scorecard?.topCoach || null;
  const summary = reviewsData?.summary;

  return (
    <div className="p-6 md:p-8 space-y-6 max-w-7xl mx-auto" dir="rtl">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-4 border-b border-[#E1E5DF]">
        <div>
          <h1 className="text-2xl font-black text-[#14181F] flex items-center gap-2.5">
            <Trophy className="h-7 w-7 text-amber-500" />
            <span>تقييمات العملاء وأداء المدربين</span>
          </h1>
          <p className="text-sm text-[#5B6470] mt-1">
            تقييم تلقائي لأفضل كابتن خلال الشهر (المراجعات 40% · المبيعات 35% · الالتزام وعدم الخصومات 25%) مع سجل مراجعات الجيم والكباتن
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <SearchableSelect
            value={String(selectedMonth)}
            onValueChange={(v) => setSelectedMonth(Number(v))}
            options={Array.from({ length: 12 }, (_, i) => ({
              value: String(i + 1),
              label: `شهر ${i + 1}`,
            }))}
            className="bg-white border border-[#E1E5DF] rounded-xl px-3 py-1.5 text-xs font-bold text-[#14181F]"
          />

          <SearchableSelect
            value={String(selectedYear)}
            onValueChange={(v) => setSelectedYear(Number(v))}
            options={[
              { value: "2025", label: "2025" },
              { value: "2026", label: "2026" },
              { value: "2027", label: "2027" },
            ]}
            className="bg-white border border-[#E1E5DF] rounded-xl px-3 py-1.5 text-xs font-bold text-[#14181F]"
          />

          <Button
            variant="outline"
            size="sm"
            onClick={loadData}
            disabled={isLoading}
            className="rounded-xl text-xs font-bold flex items-center gap-1.5"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${isLoading ? "animate-spin" : ""}`} />
            <span>تحديث</span>
          </Button>
        </div>
      </div>

      {/* Summary KPI Row */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="p-4 bg-white rounded-2xl border border-[#E1E5DF] shadow-subtle">
          <span className="text-[11px] font-bold text-[#5B6470] block">
            إجمالي المراجعات ({reviewScopeMonth === "MONTH" ? monthKey : "الكل"})
          </span>
          <div className="flex items-baseline gap-2 mt-1">
            <b className="text-2xl font-black text-[#14181F] font-mono">
              {summary?.totalReviews ?? 0}
            </b>
            {summary && summary.totalReviews > 0 && (
              <span className="text-xs font-bold text-amber-600 flex items-center gap-0.5">
                <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-400" />
                {summary.avgOverallRating}/5
              </span>
            )}
          </div>
        </div>

        <div className="p-4 bg-white rounded-2xl border border-[#E1E5DF] shadow-subtle">
          <span className="text-[11px] font-bold text-purple-700 block">
            متوسط تقييم المدربين (PT)
          </span>
          <div className="flex items-baseline gap-2 mt-1">
            <b className="text-2xl font-black text-purple-900 font-mono">
              {summary?.avgCoachRating ? `${summary.avgCoachRating}/5` : "—"}
            </b>
            <span className="text-[11px] text-[#5B6470]">
              ({summary?.coachReviewsCount ?? 0} مراجعة)
            </span>
          </div>
        </div>

        <div className="p-4 bg-white rounded-2xl border border-[#E1E5DF] shadow-subtle">
          <span className="text-[11px] font-bold text-emerald-700 block">
            متوسط تقييم الجيم العام
          </span>
          <div className="flex items-baseline gap-2 mt-1">
            <b className="text-2xl font-black text-emerald-900 font-mono">
              {summary?.avgGymRating ? `${summary.avgGymRating}/5` : "—"}
            </b>
            <span className="text-[11px] text-[#5B6470]">
              ({summary?.gymReviewsCount ?? 0} مراجعة)
            </span>
          </div>
        </div>

        <button
          type="button"
          onClick={() => {
            setActiveTab("reviews");
            setRatingFilter("LOW");
          }}
          className="text-start p-4 bg-white rounded-2xl border border-[#E1E5DF] hover:border-red-300 transition-colors shadow-subtle cursor-pointer"
        >
          <span className="text-[11px] font-bold text-red-700 block">
            تقييمات منخفضة (≤ 2 نجوم)
          </span>
          <div className="flex items-baseline gap-2 mt-1">
            <b className="text-2xl font-black text-red-700 font-mono">
              {summary?.lowRatingCount ?? 0}
            </b>
            <span className="text-[11px] text-[#5B6470]">تحتاج متابعة فورية</span>
          </div>
        </button>
      </div>

      {/* Navigation Tabs */}
      <div className="flex items-center gap-2 border-b border-[#E1E5DF] pb-2">
        <button
          type="button"
          onClick={() => setActiveTab("scorecard")}
          className={`flex items-center gap-2 px-4 py-2.5 rounded-xl font-bold text-xs sm:text-sm transition-all cursor-pointer ${
            activeTab === "scorecard"
              ? "bg-[#14181F] text-[#C6F24E] shadow-sm"
              : "text-[#5B6470] hover:bg-[#E1E5DF]/50 hover:text-[#14181F]"
          }`}
        >
          <Trophy className="h-4 w-4" />
          <span>ترتيب وأداء المدربين الشهري ({monthKey})</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab("reviews")}
          className={`flex items-center gap-2 px-4 py-2.5 rounded-xl font-bold text-xs sm:text-sm transition-all cursor-pointer ${
            activeTab === "reviews"
              ? "bg-[#14181F] text-[#C6F24E] shadow-sm"
              : "text-[#5B6470] hover:bg-[#E1E5DF]/50 hover:text-[#14181F]"
          }`}
        >
          <MessageSquare className="h-4 w-4" />
          <span>سجل مراجعات العملاء ({reviewsData?.items.length ?? 0})</span>
        </button>
      </div>

      {error && (
        <div className="p-4 bg-red-50 border border-red-200 rounded-2xl text-red-700 text-xs font-bold flex items-center gap-2">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* ==================== TAB 1: AUTOMATIC MONTHLY COACH SCORECARD ==================== */}
      {activeTab === "scorecard" && (
        <div className="space-y-5">
          {/* Coach of the Month Spotlight */}
          {topCoach && (
            <div className="bg-[#14181F] text-white rounded-3xl p-5 sm:p-6 shadow-md relative overflow-hidden">
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-5">
                <div className="space-y-2.5">
                  <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#C6F24E] text-[#14181F] text-xs font-black">
                    <Trophy className="h-3.5 w-3.5" />
                    <span>أفضل كابتن أداءً لشهر {selectedMonth}/{selectedYear}</span>
                  </div>
                  <div className="flex items-center gap-3">
                    <h2 className="text-2xl sm:text-3xl font-black">
                      كابتن {topCoach.coachName}
                    </h2>
                    <Badge variant="lime" className="font-black text-xs">
                      {topCoach.grade}
                    </Badge>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {topCoach.highlights.map((h, i) => (
                      <span
                        key={i}
                        className="px-2.5 py-1 rounded-xl bg-white/10 text-[#C6F24E] text-[11px] font-bold"
                      >
                        ✓ {h}
                      </span>
                    ))}
                  </div>
                </div>

                {/* Score Ring + 3 Pillar Breakdown */}
                <div className="flex flex-wrap items-center gap-3">
                  <div className="px-5 py-3.5 rounded-2xl bg-[#C6F24E] text-[#14181F] text-center min-w-[120px]">
                    <span className="text-[11px] font-bold block">التقييم الإجمالي</span>
                    <b className="text-3xl font-black font-mono">
                      {topCoach.totalScore}
                    </b>
                    <span className="text-xs font-bold block opacity-75">من 100</span>
                  </div>

                  <div className="grid grid-cols-3 gap-2 text-center">
                    <div className="p-3 rounded-2xl bg-white/8 border border-white/10 min-w-[92px]">
                      <Star className="h-4 w-4 text-amber-400 mx-auto mb-1 fill-amber-400" />
                      <span className="text-[10px] text-[#C9CFD6] block">المراجعات</span>
                      <b className="text-sm font-black font-mono">
                        {topCoach.reviewsScore}/40
                      </b>
                    </div>
                    <div className="p-3 rounded-2xl bg-white/8 border border-white/10 min-w-[92px]">
                      <TrendingUp className="h-4 w-4 text-[#C6F24E] mx-auto mb-1" />
                      <span className="text-[10px] text-[#C9CFD6] block">المبيعات</span>
                      <b className="text-sm font-black font-mono">
                        {topCoach.salesScore}/35
                      </b>
                    </div>
                    <div className="p-3 rounded-2xl bg-white/8 border border-white/10 min-w-[92px]">
                      <ShieldCheck className="h-4 w-4 text-emerald-400 mx-auto mb-1" />
                      <span className="text-[10px] text-[#C9CFD6] block">الالتزام</span>
                      <b className="text-sm font-black font-mono">
                        {topCoach.disciplineScore}/25
                      </b>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Scoring Formula Info Bar */}
          <div className="p-3.5 bg-[#F8FAF6] border border-[#E1E5DF] rounded-2xl text-xs text-[#5B6470] flex flex-wrap items-center justify-between gap-2">
            <div className="font-bold text-[#14181F]">
              معادلة التقييم التلقائي الشهري (100 نقطة):
            </div>
            <div className="flex flex-wrap items-center gap-3 text-[11px] font-bold">
              <span className="text-amber-700">★ مراجعات العملاء: 40 نقطة</span>
              <span className="text-emerald-700">📈 المبيعات والتحصيل الشهري: 35 نقطة</span>
              <span className="text-blue-700">
                🛡️ الالتزام (عدم وجود خصومات / رفض تعيينات / غياب): 25 نقطة
              </span>
            </div>
          </div>

          {/* Coaches Leaderboard Table */}
          <div className="bg-white rounded-2xl border border-[#E1E5DF] overflow-hidden shadow-subtle">
            <div className="overflow-x-auto">
              <table className="w-full text-start text-xs border-collapse">
                <thead>
                  <tr className="bg-[#F8F9F7] border-b border-[#E1E5DF] text-[#5B6470] text-[11px] font-bold">
                    <th className="py-3 px-4 text-center w-14">الترتيب</th>
                    <th className="py-3 px-4 text-start">الكابتن</th>
                    <th className="py-3 px-4 text-start">مراجعات العملاء (40)</th>
                    <th className="py-3 px-4 text-start">المبيعات الشهرية (35)</th>
                    <th className="py-3 px-4 text-start">الالتزام والخصومات (25)</th>
                    <th className="py-3 px-4 text-start">الإجمالي (100)</th>
                    <th className="py-3 px-4 text-start">ملاحظات تلقائية</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E1E5DF]">
                  {isLoading ? (
                    <tr>
                      <td colSpan={7} className="py-12 text-center text-[#5B6470]">
                        جاري احتساب تقييمات وأداء المدربين...
                      </td>
                    </tr>
                  ) : !scorecard || scorecard.coaches.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="py-12 text-center text-[#5B6470]">
                        لا يوجد مدربون نشطون حالياً.
                      </td>
                    </tr>
                  ) : (
                    scorecard.coaches.map((c) => (
                      <tr
                        key={c.coachId}
                        className={`hover:bg-[#F8F9F7] transition-colors ${
                          c.isTopPerformer ? "bg-amber-50/40" : ""
                        }`}
                      >
                        <td className="py-3.5 px-4 text-center">
                          <span
                            className={`inline-flex items-center justify-center w-7 h-7 rounded-full font-mono font-black text-xs ${
                              c.rank === 1
                                ? "bg-amber-400 text-[#14181F]"
                                : c.rank === 2
                                ? "bg-gray-300 text-[#14181F]"
                                : c.rank === 3
                                ? "bg-amber-700 text-white"
                                : "bg-[#F2F4F1] text-[#5B6470]"
                            }`}
                          >
                            #{c.rank}
                          </span>
                        </td>

                        <td className="py-3.5 px-4">
                          <div className="font-black text-[#14181F] flex items-center gap-1.5">
                            <span>{c.coachName}</span>
                            {c.isTopPerformer && (
                              <Award className="h-4 w-4 text-amber-500" />
                            )}
                          </div>
                          <div className="text-[10px] text-[#5B6470]">
                            متدربون نشطون: {c.metrics.activeTraineesCount}
                          </div>
                        </td>

                        <td className="py-3.5 px-4">
                          <div className="font-mono font-black text-[#14181F]">
                            {c.reviewsScore} / 40
                          </div>
                          <div className="text-[11px] text-[#5B6470] flex items-center gap-1 mt-0.5">
                            {c.metrics.reviewsCount > 0 ? (
                              <>
                                {renderStars(c.metrics.avgRating)}
                                <span className="font-bold text-[#14181F]">
                                  {c.metrics.avgRating}
                                </span>
                                <span>({c.metrics.reviewsCount})</span>
                              </>
                            ) : (
                              <span className="text-[10px] text-gray-400">
                                بدون مراجعات (محايد)
                              </span>
                            )}
                          </div>
                        </td>

                        <td className="py-3.5 px-4">
                          <div className="font-mono font-black text-[#14181F]">
                            {c.salesScore} / 35
                          </div>
                          <div className="text-[11px] font-bold text-emerald-700 font-mono">
                            {formatMoney(c.metrics.collectedRevenueMinor)}
                          </div>
                        </td>

                        <td className="py-3.5 px-4">
                          <div className="font-mono font-black text-[#14181F]">
                            {c.disciplineScore} / 25
                          </div>
                          <div className="flex flex-wrap gap-1 mt-0.5 text-[10px]">
                            {c.metrics.deductionsCount > 0 ? (
                              <span className="px-1.5 py-0.5 rounded bg-red-100 text-red-700 font-bold">
                                {c.metrics.deductionsCount} خصم (
                                {formatMoney(c.metrics.deductionsTotalMinor)})
                              </span>
                            ) : (
                              <span className="px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700 font-bold">
                                بدون خصومات
                              </span>
                            )}
                            {c.metrics.bonusesCount > 0 && (
                              <span className="px-1.5 py-0.5 rounded bg-lime-100 text-lime-800 font-bold">
                                +{c.metrics.bonusesCount} مكافأة
                              </span>
                            )}
                          </div>
                        </td>

                        <td className="py-3.5 px-4 min-w-[150px]">
                          <div className="flex items-center justify-between gap-2 mb-1">
                            <b className="text-sm font-black font-mono text-[#14181F]">
                              {c.totalScore}%
                            </b>
                            <span
                              className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${gradeBadgeClass(
                                c.grade
                              )}`}
                            >
                              {c.grade}
                            </span>
                          </div>
                          <div className="w-full h-2 rounded-full bg-[#F2F4F1] overflow-hidden">
                            <div
                              className={`h-full rounded-full ${
                                c.totalScore >= 85
                                  ? "bg-emerald-500"
                                  : c.totalScore >= 70
                                  ? "bg-[#9BD11F]"
                                  : c.totalScore >= 55
                                  ? "bg-amber-400"
                                  : "bg-red-500"
                              }`}
                              style={{ width: `${Math.min(100, c.totalScore)}%` }}
                            />
                          </div>
                        </td>

                        <td className="py-3.5 px-4 max-w-[240px]">
                          <div className="space-y-1">
                            {c.highlights.slice(0, 2).map((h, i) => (
                              <div
                                key={`h-${i}`}
                                className="text-[10px] font-bold text-emerald-800"
                              >
                                ✓ {h}
                              </div>
                            ))}
                            {c.warnings.slice(0, 2).map((w, i) => (
                              <div
                                key={`w-${i}`}
                                className="text-[10px] font-bold text-amber-800 flex items-center gap-1"
                              >
                                <AlertTriangle className="h-3 w-3 shrink-0" />
                                <span>{w}</span>
                              </div>
                            ))}
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ==================== TAB 2: MEMBER REVIEWS FEED ==================== */}
      {activeTab === "reviews" && (
        <div className="space-y-4">
          {/* Filters Toolbar */}
          <div className="p-4 bg-white rounded-2xl border border-[#E1E5DF] shadow-subtle flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-3">
            <div className="relative flex-1 max-w-md">
              <Search className="h-4 w-4 absolute start-3 top-2.5 text-[#5B6470]" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") loadData();
                }}
                placeholder="بحث باسم العضو أو الكابتن أو التعليق..."
                className="w-full ps-9 pe-3 py-2 bg-[#F2F4F1] border border-[#E1E5DF] rounded-xl text-xs font-medium text-[#14181F] focus:outline-none focus:border-[#14181F]"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <SearchableSelect
                value={reviewScopeMonth}
                onValueChange={(v) => setReviewScopeMonth(v as "MONTH" | "ALL")}
                options={[
                  { value: "ALL", label: "كل الفترات" },
                  { value: "MONTH", label: `شهر ${monthKey} فقط` },
                ]}
                className="bg-[#F2F4F1] border border-[#E1E5DF] rounded-xl px-3 py-1.5 text-xs font-bold"
              />

              <SearchableSelect
                value={targetFilter}
                onValueChange={(v) => setTargetFilter(v as "ALL" | "GYM" | "COACH")}
                options={[
                  { value: "ALL", label: "الكل (الجيم + المدربين)" },
                  { value: "COACH", label: "مراجعات المدربين فقط" },
                  { value: "GYM", label: "مراجعات الجيم فقط" },
                ]}
                className="bg-[#F2F4F1] border border-[#E1E5DF] rounded-xl px-3 py-1.5 text-xs font-bold"
              />

              <SearchableSelect
                value={coachFilter}
                onValueChange={(v) => setCoachFilter(v)}
                options={coachOptions}
                className="bg-[#F2F4F1] border border-[#E1E5DF] rounded-xl px-3 py-1.5 text-xs font-bold"
              />

              <SearchableSelect
                value={ratingFilter}
                onValueChange={(v) => setRatingFilter(v)}
                options={[
                  { value: "ALL", label: "كل التقييمات" },
                  { value: "5", label: "5 نجوم فقط" },
                  { value: "4", label: "4 نجوم فقط" },
                  { value: "3", label: "3 نجوم فقط" },
                  { value: "LOW", label: "منخفضة (1 - 2 نجوم)" },
                ]}
                className="bg-[#F2F4F1] border border-[#E1E5DF] rounded-xl px-3 py-1.5 text-xs font-bold"
              />
            </div>
          </div>

          {/* Reviews Cards List */}
          {isLoading ? (
            <div className="p-12 text-center bg-white rounded-2xl border border-[#E1E5DF] text-xs text-[#5B6470]">
              جاري تحميل مراجعات العملاء...
            </div>
          ) : !reviewsData || reviewsData.items.length === 0 ? (
            <div className="p-14 text-center bg-white rounded-2xl border border-[#E1E5DF] space-y-2">
              <MessageSquare className="h-10 w-10 text-gray-300 mx-auto" />
              <p className="text-sm font-black text-[#14181F]">
                لا توجد مراجعات مطابقة للفلتر الحالي بعد
              </p>
              <p className="text-xs text-[#5B6470]">
                تظهر نافذة التقييم تلقائياً لكل متدرب في بوابة الأعضاء بعد مرور 7 أيام من بداية اشتراكه.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {reviewsData.items.map((rev) => {
                const isCoach = rev.targetType === "COACH";
                const isLow = rev.overallRating <= 2;
                return (
                  <div
                    key={rev.id}
                    className={`p-4 rounded-2xl bg-white border shadow-subtle space-y-3 ${
                      isLow ? "border-red-300 bg-red-50/20" : "border-[#E1E5DF]"
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2.5">
                        <div
                          className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                            isCoach
                              ? "bg-purple-100 text-purple-800"
                              : "bg-[#14181F] text-[#C6F24E]"
                          }`}
                        >
                          {isCoach ? (
                            <Dumbbell className="h-4 w-4" />
                          ) : (
                            <Building2 className="h-4 w-4" />
                          )}
                        </div>
                        <div>
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <b className="text-xs font-black text-[#14181F]">
                              {rev.memberName}
                            </b>
                            {rev.memberCode && (
                              <span className="text-[10px] font-mono text-[#5B6470]">
                                #{rev.memberCode}
                              </span>
                            )}
                            {rev.isAnonymous && (
                              <span className="inline-flex items-center gap-0.5 text-[10px] px-1.5 py-0.5 rounded bg-gray-100 text-gray-600 font-bold">
                                <EyeOff className="h-2.5 w-2.5" />
                                سري على الكابتن
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] text-[#5B6470]">
                            {isCoach
                              ? `تقييم الكابتن: ${rev.coachName || "—"} · ${rev.planName}`
                              : `تقييم الجيم العام · ${rev.planName}`}
                          </div>
                        </div>
                      </div>

                      <div className="text-end shrink-0">
                        <div className="flex items-center gap-1 justify-end">
                          {renderStars(rev.overallRating)}
                          <b className="text-xs font-black font-mono text-[#14181F]">
                            {rev.overallRating}/5
                          </b>
                        </div>
                        <span className="text-[10px] text-[#5B6470] font-mono">
                          {new Date(rev.createdAt).toLocaleDateString("ar-EG")}
                        </span>
                      </div>
                    </div>

                    {rev.subRatings && Object.keys(rev.subRatings).length > 0 && (
                      <div className="flex flex-wrap gap-1.5">
                        {Object.entries(rev.subRatings).map(([k, val]) => (
                          <span
                            key={k}
                            className="px-2 py-0.5 rounded-lg bg-[#F2F4F1] border border-[#E1E5DF] text-[10px] font-bold text-[#14181F]"
                          >
                            {SUB_RATING_LABELS[k] || k}: {val}/5 ★
                          </span>
                        ))}
                      </div>
                    )}

                    {rev.comment && (
                      <p className="text-xs text-[#14181F] bg-[#F8FAF6] border border-[#E1E5DF] rounded-xl p-3 leading-relaxed">
                        «{rev.comment}»
                      </p>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
