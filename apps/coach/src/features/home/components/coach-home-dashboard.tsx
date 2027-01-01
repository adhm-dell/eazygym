"use client";

import React from "react";
import { Badge, Button } from "@gym/ui";
import {
  Award,
  BookMarked,
  Calendar,
  Coffee,
  Dumbbell,
  Flame,
  AlertTriangle,
  Users,
  Sparkles,
  MessageCircle,
  Activity,
  Clock,
  RefreshCw,
  Scale,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Utensils,
  ShieldAlert,
} from "lucide-react";
import type { CoachDashboardSummary } from "@gym/contracts";
import type { CoachCommissionData } from "../../commission/api";
import type { CoachNotification } from "../../notifications/api";
import type { CoachBreak } from "../../breaks/api";
import type { FitnessAssignment } from "../../assignments/api";
import type { CoachShift } from "../../shifts/api";
import type { CoachSession } from "../../sessions/api";
import type { Trainee } from "../../trainees/api";
import { WeeklyShiftsCard } from "../../shifts/components/weekly-shifts-card";

interface CoachHomeDashboardProps {
  summary: CoachDashboardSummary | null;
  commData: CoachCommissionData | null;
  commMonth: number;
  commYear: number;
  onPrevCommMonth: () => void;
  onNextCommMonth: () => void;
  trainees: Trainee[];
  classes: any[];
  sessions: CoachSession[];
  shifts: CoachShift[];
  shiftsLoading: boolean;
  currentCoachId: string;
  activeBreak: CoachBreak | null;
  breakTimer: number;
  formatTime: (secs: number) => string;
  assignments: FitnessAssignment[];
  pastAssignments: FitnessAssignment[];
  showPastAssignments: boolean;
  onTogglePastAssignments: () => void;
  isAcceptingId: string | null;
  onAcceptAssignment: (id: string) => void;
  onRejectAssignment: (ass: FitnessAssignment) => void;
  notifications: CoachNotification[];
  onMarkNotificationRead: (id: string) => void;
  onRequestBreak: () => void;
  onEndBreak: () => void;
  onQuickAttendPT: (t: Trainee) => void;
  onOpenSessionAttendance: (s: CoachSession) => void;
  onNavigateTab: (
    tab: "home" | "trainees" | "library" | "tools" | "chat" | "classes" | "breaks" | "commission"
  ) => void;
  onOpenAiForMember: (memberId: string | null) => void;
  onOpenAssignLibraryForMember: (
    memberId: string,
    memberName: string,
    kind: "workout" | "nutrition"
  ) => void;
  onOpenChatForMember: (memberId: string) => void;
  onInspectTrainee: (memberId: string) => void;
  unreadChatCount: number;
}

const ATTENTION_BADGES: Record<
  string,
  { label: string; className: string; actionKind?: "workout" | "nutrition" }
> = {
  NO_WORKOUT: {
    label: "بدون نظام تمرين",
    className: "bg-amber-50 text-amber-900 border-amber-200",
    actionKind: "workout",
  },
  NO_NUTRITION: {
    label: "بدون نظام تغذية",
    className: "bg-orange-50 text-orange-900 border-orange-200",
    actionKind: "nutrition",
  },
  LOW_SESSIONS: {
    label: "جلسات قليلة (≤2)",
    className: "bg-red-50 text-red-800 border-red-200",
  },
  EXPIRING_SOON: {
    label: "اشتراك قرب ينتهي",
    className: "bg-rose-50 text-rose-800 border-rose-200",
  },
  INACTIVE: {
    label: "متوقف +7 أيام",
    className: "bg-slate-100 text-slate-800 border-slate-300",
  },
};

function formatRemainingShift(mins: number): string {
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  if (h === 0) return `متبقي ${m} دقيقة`;
  return `متبقي ${h} س ${m > 0 ? `و ${m} د` : ""}`;
}

function formatRelativeTime(iso: string): string {
  const diffMs = Date.now() - new Date(iso).getTime();
  const mins = Math.floor(diffMs / 60000);
  if (mins < 60) return mins <= 1 ? "الآن" : `منذ ${mins} د`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `منذ ${hrs} س`;
  const days = Math.floor(hrs / 24);
  if (days === 1) return "أمس";
  return `منذ ${days} أيام`;
}

export function CoachHomeDashboard({
  summary,
  commData,
  commMonth,
  commYear,
  onPrevCommMonth,
  onNextCommMonth,
  trainees,
  classes,
  sessions,
  shifts,
  shiftsLoading,
  currentCoachId,
  activeBreak,
  breakTimer,
  formatTime,
  assignments,
  pastAssignments,
  showPastAssignments,
  onTogglePastAssignments,
  isAcceptingId,
  onAcceptAssignment,
  onRejectAssignment,
  notifications,
  onMarkNotificationRead,
  onRequestBreak,
  onEndBreak,
  onQuickAttendPT,
  onOpenSessionAttendance,
  onNavigateTab,
  onOpenAiForMember,
  onOpenAssignLibraryForMember,
  onOpenChatForMember,
  onInspectTrainee,
  unreadChatCount,
}: CoachHomeDashboardProps) {
  const commissionAmount = commData?.commissionAmount ?? 0;
  const ptCommissionAmount = commData?.ptCommissionAmount ?? commissionAmount;
  const classCommissionAmount = commData?.classCommissionAmount ?? 0;
  const classCommissionPercent = commData?.classCommissionPercent ?? 50;
  const classSubscribersCount = commData?.classSubscribersCount ?? 0;
  const collectedRevenue = commData?.collectedRevenue ?? 0;
  const tierPercent = commData?.currentTier?.percent ?? 0;
  const nextTier = commData?.nextTier;
  const baseSalary = commData?.coach?.baseSalary ?? 0;
  const bonusesTotal = commData?.bonusesTotal ?? 0;
  const deductionsTotal = commData?.deductionsTotal ?? 0;
  const adjustmentsTotal = commData?.adjustmentsTotal ?? 0;
  const expectedTotalIncome =
    commData?.netExpectedIncome ??
    baseSalary +
      commissionAmount +
      bonusesTotal -
      deductionsTotal +
      adjustmentsTotal;

  const progressPercent = nextTier
    ? Math.min(
        100,
        Math.round((collectedRevenue / Math.max(1, nextTier.minRevenue)) * 100)
      )
    : 100;

  const kpis = summary?.kpis;
  const activeTraineesCount = kpis?.activeTraineesCount ?? trainees.length;
  const savedTemplatesTotal =
    (kpis?.savedWorkoutTemplatesCount ?? 0) +
    (kpis?.savedNutritionTemplatesCount ?? 0);
  const todayTotalEvents =
    (kpis?.todaySessionsCount ?? sessions.length) +
    (kpis?.todayClassesCount ?? classes.length);

  const radarTrainees = (summary?.traineesStatus || []).filter(
    (t) => t.needsAttentionReasons.length > 0
  );

  const urgentExpiredNotifs = notifications
    .filter(
      (n) =>
        !n.isRead &&
        (n.type === "PT_SUBSCRIPTION_EXPIRED" ||
          n.type === "SUBSCRIPTION_EXPIRED")
    )
    .slice(0, 3);

  return (
    <div className="space-y-4 text-start">
      {/* 1. Urgent Expired PT / Class Trainee Alerts */}
      {urgentExpiredNotifs.length > 0 && (
        <div className="space-y-2">
          {urgentExpiredNotifs.map((n) => (
            <div
              key={n.id}
              className="p-3 rounded-2xl bg-amber-50 border-2 border-amber-400 text-amber-950 text-xs space-y-1 shadow-xs"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-1.5 font-black text-amber-900">
                  <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0" />
                  <span>{n.title}</span>
                </div>
                <button
                  type="button"
                  onClick={() => onMarkNotificationRead(n.id)}
                  className="text-[10px] font-bold text-amber-800 hover:underline shrink-0 cursor-pointer"
                >
                  تم الاطلاع
                </button>
              </div>
              <p className="text-[11px] leading-relaxed text-amber-900">
                {n.body}
              </p>
            </div>
          ))}
        </div>
      )}

      {/* 2. Active Break Live Banner */}
      {activeBreak && (
        <div
          className={`p-3 rounded-2xl border text-xs font-bold flex items-center justify-between gap-2 ${
            activeBreak.status === "ACTIVE"
              ? breakTimer > 20 * 60
                ? "bg-[#FDF2F2] border-[#B3261E] text-[#B3261E] animate-pulse"
                : "bg-[#FFF9E6] border-[#D97706] text-[#D97706]"
              : "bg-white border-[#E1E5DF] text-[#5B6470]"
          }`}
        >
          <div className="flex items-center gap-2">
            <Coffee className="h-4 w-4 shrink-0" />
            <div>
              <span>
                {activeBreak.status === "ACTIVE"
                  ? `أنت في استراحة حالياً (${formatTime(breakTimer)})`
                  : "طلب الاستراحة معلق في انتظار موافقة الإدارة..."}
              </span>
              {activeBreak.status === "ACTIVE" && breakTimer > 20 * 60 && (
                <span className="block text-[10px] font-bold">
                  تجاوزت مدة الاستراحة! يرجى العودة للصالة.
                </span>
              )}
            </div>
          </div>
          {activeBreak.status === "ACTIVE" && (
            <Button
              size="sm"
              variant="default"
              onClick={onEndBreak}
              className="text-xs h-7 rounded-lg shrink-0"
            >
              إنهاء الاستراحة
            </Button>
          )}
        </div>
      )}

      {/* 3. Smart Pending Assignments Inbox (Expanded when > 0, Compact Pill when 0) */}
      {assignments.length > 0 ? (
        <section className="bg-white border-2 border-[#C6F24E] rounded-2xl p-4 space-y-3 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs sm:text-sm font-black text-[#14181F] flex items-center gap-1.5">
              <Flame className="h-4 w-4 text-amber-500" />
              <span>متدربين جدد بحاجة لموافقتك ({assignments.length})</span>
            </span>
            <Badge variant="lime">يتطلب إجراء</Badge>
          </div>
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-2.5">
            {assignments.map((ass) => (
              <div
                key={ass.id}
                className="p-3 rounded-xl bg-[#F8FAF6] border border-[#E1E5DF] space-y-2 text-xs"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="font-bold text-sm text-[#14181F]">
                      {ass.member?.name || "عضو جديد"}
                    </p>
                    <p className="text-[11px] text-[#5B6470]">
                      {ass.member?.phone ? `${ass.member.phone} · ` : ""}
                      الباقة:{" "}
                      <span className="font-bold text-[#14181F]">
                        {ass.planName || "اشتراك جديد"}
                      </span>
                    </p>
                  </div>
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-900 shrink-0">
                    في انتظارك
                  </span>
                </div>

                {(ass.goals ||
                  ass.previousGymExperience ||
                  ass.medicalConditions ||
                  ass.injuries ||
                  ass.notes) && (
                  <div className="p-2 bg-white rounded-lg border border-[#E1E5DF] text-[11px] space-y-1">
                    {ass.goals && (
                      <p className="text-[#14181F]">
                        <strong className="text-[#5B6470]">الهدف:</strong>{" "}
                        {ass.goals}
                      </p>
                    )}
                    {ass.previousGymExperience && (
                      <p className="text-[#14181F]">
                        <strong className="text-[#5B6470]">الخبرة:</strong>{" "}
                        {ass.previousGymExperience}
                      </p>
                    )}
                    {ass.medicalConditions && (
                      <p className="text-amber-800 bg-amber-50 p-1.5 rounded border border-amber-200">
                        <strong>حالة صحية:</strong> {ass.medicalConditions}
                      </p>
                    )}
                    {ass.injuries && (
                      <p className="text-red-700 bg-red-50 p-1.5 rounded border border-red-200">
                        <strong>إصابات:</strong> {ass.injuries}
                      </p>
                    )}
                    {ass.notes && (
                      <p className="text-[#5B6470]">
                        <strong>ملاحظات:</strong> {ass.notes}
                      </p>
                    )}
                  </div>
                )}

                <div className="flex items-center justify-between pt-1 border-t border-[#E1E5DF]/60 gap-2 flex-wrap">
                  <span className="text-[10px] font-bold text-emerald-800 bg-emerald-50 px-2 py-0.5 rounded">
                    🎁 {ass.freeSessionsCount || 1} جلسة توجيه مجانية
                  </span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={isAcceptingId === ass.id}
                      onClick={() => onAcceptAssignment(ass.id)}
                      className="px-3 py-1 bg-[#14181F] text-[#C6F24E] rounded-lg font-bold text-xs hover:bg-black disabled:opacity-50 cursor-pointer"
                    >
                      {isAcceptingId === ass.id ? "جاري..." : "قبول"}
                    </button>
                    <button
                      type="button"
                      disabled={isAcceptingId === ass.id}
                      onClick={() => onRejectAssignment(ass)}
                      className="px-2.5 py-1 bg-white text-[#B3261E] border border-[#E1E5DF] rounded-lg text-xs font-semibold hover:bg-red-50 disabled:opacity-50 cursor-pointer"
                    >
                      اعتذار
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </section>
      ) : (
        <div className="bg-white border border-[#E1E5DF] rounded-2xl px-3.5 py-2.5 flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-2 text-xs">
            <span className="h-2 w-2 rounded-full bg-emerald-500 shrink-0" />
            <span className="font-bold text-[#14181F]">
              طلبات الموافقة الجديدة: 0
            </span>
            <span className="text-[11px] text-[#5B6470] hidden sm:inline">
              · سيصلك تنبيه فوري عند تدوير متدرب جديد إليك
            </span>
          </div>
          {pastAssignments.length > 0 && (
            <button
              type="button"
              onClick={onTogglePastAssignments}
              className="text-[11px] font-bold text-[#5B6470] hover:text-[#14181F] cursor-pointer"
            >
              {showPastAssignments
                ? "إخفاء السجل ▲"
                : `السجل السابق (${pastAssignments.length}) ▼`}
            </button>
          )}
        </div>
      )}

      {showPastAssignments && pastAssignments.length > 0 && (
        <div className="bg-white border border-[#E1E5DF] rounded-2xl p-3 space-y-1.5">
          <p className="text-[11px] font-black text-[#14181F]">
            سجل طلبات التدريب السابقة
          </p>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-1.5 max-h-48 overflow-y-auto">
            {pastAssignments.map((pa) => (
              <div
                key={pa.id}
                className="p-2 rounded-xl bg-[#F8FAF6] border border-[#E1E5DF] flex items-center justify-between text-[11px]"
              >
                <div className="min-w-0">
                  <span className="font-bold text-[#14181F] block truncate">
                    {pa.member?.name || "عضو"}
                  </span>
                  <span className="text-[#5B6470] text-[10px]">
                    {pa.planName} ·{" "}
                    {new Date(pa.createdAt).toLocaleDateString("ar-EG")}
                  </span>
                </div>
                <span
                  className={`px-2 py-0.5 rounded text-[10px] font-bold shrink-0 ${
                    pa.status === "ACCEPTED"
                      ? "bg-emerald-100 text-emerald-800"
                      : pa.status === "REJECTED"
                      ? "bg-red-100 text-red-800"
                      : "bg-gray-200 text-gray-700"
                  }`}
                >
                  {pa.status === "ACCEPTED"
                    ? "مقبول"
                    : pa.status === "REJECTED"
                    ? "معتذر عنه"
                    : "مستبدل"}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 4. Executive KPI Strip (4 Informative Cards) */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
        <button
          type="button"
          onClick={() => onNavigateTab("trainees")}
          className="bg-white border border-[#E1E5DF] hover:border-[#14181F] rounded-2xl p-3.5 text-start transition-all cursor-pointer shadow-xs"
        >
          <div className="flex items-center justify-between text-[#5B6470]">
            <span className="text-[11px] font-bold">المتدربين النشطين</span>
            <Users className="h-4 w-4 text-[#14181F]" />
          </div>
          <p className="text-2xl font-black text-[#14181F] mt-1 tabular-nums">
            {activeTraineesCount}
          </p>
          <p className="text-[10px] text-[#5B6470] mt-0.5 truncate">
            {kpis
              ? `${kpis.ptTraineesCount} PT · ${kpis.classTraineesCount} كلاس`
              : "عرض قائمة المتدربين"}
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigateTab("classes")}
          className="bg-white border border-[#E1E5DF] hover:border-[#14181F] rounded-2xl p-3.5 text-start transition-all cursor-pointer shadow-xs"
        >
          <div className="flex items-center justify-between text-[#5B6470]">
            <span className="text-[11px] font-bold">جدول اليوم</span>
            <Calendar className="h-4 w-4 text-emerald-700" />
          </div>
          <p className="text-2xl font-black text-[#14181F] mt-1 tabular-nums">
            {todayTotalEvents}
          </p>
          <p className="text-[10px] text-[#5B6470] mt-0.5 truncate">
            {kpis?.todaySessionsCount ?? sessions.length} جلسة PT ·{" "}
            {kpis?.todayClassesCount ?? classes.length} كلاس
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigateTab("library")}
          className="bg-white border border-[#E1E5DF] hover:border-[#14181F] rounded-2xl p-3.5 text-start transition-all cursor-pointer shadow-xs"
        >
          <div className="flex items-center justify-between text-[#5B6470]">
            <span className="text-[11px] font-bold">مكتبة الأنظمة</span>
            <BookMarked className="h-4 w-4 text-amber-600" />
          </div>
          <p className="text-2xl font-black text-[#14181F] mt-1 tabular-nums">
            {savedTemplatesTotal}
          </p>
          <p className="text-[10px] text-[#5B6470] mt-0.5 truncate">
            {kpis?.savedWorkoutTemplatesCount ?? 0} تدريب ·{" "}
            {kpis?.savedNutritionTemplatesCount ?? 0} تغذية
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigateTab("commission")}
          className="bg-white border border-[#E1E5DF] hover:border-[#14181F] rounded-2xl p-3.5 text-start transition-all cursor-pointer shadow-xs"
        >
          <div className="flex items-center justify-between text-[#5B6470]">
            <span className="text-[11px] font-bold">الدخل المتوقع</span>
            <Award className="h-4 w-4 text-emerald-700" />
          </div>
          <p className="text-xl sm:text-2xl font-black text-[#14181F] mt-1 tabular-nums">
            {expectedTotalIncome.toLocaleString()}
            <span className="text-xs font-bold text-[#5B6470] ms-1">ج.م</span>
          </p>
          <p className="text-[10px] text-emerald-700 font-bold mt-0.5 truncate">
            عمولة: {commissionAmount.toLocaleString()} ج.م
            {bonusesTotal > 0 ? ` · +${bonusesTotal.toLocaleString()} مكافأة` : ""}
            {deductionsTotal > 0 ? ` · -${deductionsTotal.toLocaleString()} خصم` : ""}
          </p>
        </button>
      </section>

      {/* 5. Quick Actions Bar */}
      <section className="grid grid-cols-2 sm:grid-cols-4 gap-2">
        <button
          type="button"
          onClick={() => onOpenAiForMember(null)}
          className="p-2.5 rounded-xl bg-[#14181F] text-[#C6F24E] hover:bg-black font-black text-xs flex items-center justify-center gap-1.5 cursor-pointer transition-colors shadow-xs"
        >
          <Sparkles className="h-3.5 w-3.5 shrink-0" />
          <span>تصميم خطة بالـ AI</span>
        </button>
        <button
          type="button"
          onClick={() => onNavigateTab("library")}
          className="p-2.5 rounded-xl bg-[#C6F24E] text-[#14181F] hover:bg-[#b5e03e] font-black text-xs flex items-center justify-center gap-1.5 cursor-pointer transition-colors shadow-xs"
        >
          <BookMarked className="h-3.5 w-3.5 shrink-0" />
          <span>مكتبة الأنظمة والإسناد</span>
        </button>
        <button
          type="button"
          onClick={() => onNavigateTab("chat")}
          className="p-2.5 rounded-xl bg-white border border-[#E1E5DF] hover:border-[#14181F] text-[#14181F] font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
        >
          <MessageCircle className="h-3.5 w-3.5 shrink-0" />
          <span>المحادثات</span>
          {unreadChatCount > 0 && (
            <span className="px-1.5 py-0.5 rounded-full bg-red-600 text-white text-[9px] font-black">
              {unreadChatCount}
            </span>
          )}
        </button>
        <button
          type="button"
          onClick={activeBreak ? () => onNavigateTab("breaks") : onRequestBreak}
          className="p-2.5 rounded-xl bg-white border border-[#E1E5DF] hover:border-[#14181F] text-[#14181F] font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
        >
          <Coffee className="h-3.5 w-3.5 text-[#D97706] shrink-0" />
          <span>
            {activeBreak ? "متابعة الاستراحة" : "استراحة سريعة (20 د)"}
          </span>
        </button>
      </section>

      {/* 6. Main 2-Column Pro Dashboard Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        {/* Primary Column (7 cols on lg) */}
        <div className="lg:col-span-7 space-y-4">
          {/* Upgraded Commission Hero Card */}
          <section className="bg-[#14181F] text-white rounded-2xl p-4 sm:p-5 shadow-sm space-y-3">
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className="flex items-center gap-1.5">
                  <span className="text-[11px] text-[#C9CFD6] font-medium">
                    العمولة المستحقة لشهر {commMonth}/{commYear}
                  </span>
                  <div className="inline-flex items-center gap-0.5 bg-white/10 rounded-lg px-1 py-0.5">
                    <button
                      type="button"
                      onClick={onPrevCommMonth}
                      className="p-0.5 hover:bg-white/15 rounded cursor-pointer text-[#C6F24E]"
                      title="الشهر السابق"
                    >
                      <ChevronRight className="h-3 w-3" />
                    </button>
                    <button
                      type="button"
                      onClick={onNextCommMonth}
                      className="p-0.5 hover:bg-white/15 rounded cursor-pointer text-[#C6F24E]"
                      title="الشهر التالي"
                    >
                      <ChevronLeft className="h-3 w-3" />
                    </button>
                  </div>
                </div>
                <b className="text-3xl font-black block mt-0.5 tabular-nums">
                  {commissionAmount.toLocaleString()}{" "}
                  <span className="text-base font-bold text-[#C6F24E]">
                    ج.م
                  </span>
                </b>
              </div>
              <button
                type="button"
                onClick={() => onNavigateTab("commission")}
                className="px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-[11px] font-bold text-[#C6F24E] flex items-center gap-1 cursor-pointer"
              >
                <span>التفاصيل</span>
                <ChevronLeft className="h-3.5 w-3.5" />
              </button>
            </div>

            {/* PT vs Class vs Base Breakdown */}
            <div className="grid grid-cols-3 gap-2 text-[11px]">
              <div className="p-2 rounded-xl bg-white/5 border border-white/10">
                <span className="text-[#C9CFD6] block text-[10px]">
                  عمولة PT ({tierPercent}%)
                </span>
                <b className="font-black text-white tabular-nums">
                  {ptCommissionAmount.toLocaleString()} ج.م
                </b>
              </div>
              <div className="p-2 rounded-xl bg-white/5 border border-white/10">
                <span className="text-[#C9CFD6] block text-[10px]">
                  كلاسيس ({classCommissionPercent}%)
                </span>
                <b className="font-black text-[#C6F24E] tabular-nums">
                  {classCommissionAmount.toLocaleString()} ج.م
                </b>
                <span className="block text-[9px] text-white/60">
                  {classSubscribersCount} مشترك
                </span>
              </div>
              <div className="p-2 rounded-xl bg-white/5 border border-white/10">
                <span className="text-[#C9CFD6] block text-[10px]">
                  صافي الدخل المتوقع
                </span>
                <b className="font-black text-white tabular-nums">
                  {expectedTotalIncome.toLocaleString()} ج.م
                </b>
                {(bonusesTotal > 0 || deductionsTotal > 0) && (
                  <span className="block text-[9px] text-[#C6F24E]">
                    {bonusesTotal > 0 ? `+${bonusesTotal.toLocaleString()} مكافأة ` : ""}
                    {deductionsTotal > 0 ? `-${deductionsTotal.toLocaleString()} خصم` : ""}
                  </span>
                )}
              </div>
            </div>

            {/* Tier Progress */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-[11px]">
                <span className="text-white/85">
                  محصّل PT: <b>{collectedRevenue.toLocaleString()} ج.م</b>
                </span>
                <span className="font-black text-[#C6F24E] font-mono">
                  {progressPercent}%
                </span>
              </div>
              <div className="h-2 bg-[#3A4350] rounded-full overflow-hidden">
                <div
                  className="h-full bg-[#C6F24E] rounded-full transition-all duration-300"
                  style={{ width: `${progressPercent}%` }}
                />
              </div>
              <p className="text-[11px] text-[#C9CFD6]">
                {nextTier
                  ? `متبقي ${nextTier.neededRevenue.toLocaleString()} ج.م للوصول لشريحة ${nextTier.percent}%`
                  : "ممتاز! وصلت لأعلى شريحة عمولة هذا الشهر 🏆"}
              </p>
            </div>
          </section>

          {/* Coach Action Radar ("يحتاج متابعتك اليوم") */}
          <section className="bg-white border border-[#E1E5DF] rounded-2xl p-4 space-y-3 shadow-xs">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <div className="h-8 w-8 rounded-xl bg-amber-50 border border-amber-200 text-amber-600 flex items-center justify-center shrink-0">
                  <ShieldAlert className="h-4 w-4" />
                </div>
                <div>
                  <h3 className="text-xs sm:text-sm font-black text-[#14181F]">
                    رادار المتابعة الذكي (يحتاج اهتمامك اليوم)
                  </h3>
                  <p className="text-[10px] text-[#5B6470]">
                    متدربون بدون خطط، أو قربت جلساتهم/اشتراكاتهم على الانتهاء
                  </p>
                </div>
              </div>
              <Badge variant={radarTrainees.length > 0 ? "w" : "g"}>
                {radarTrainees.length} متدرب
              </Badge>
            </div>

            {radarTrainees.length === 0 ? (
              <div className="p-4 rounded-xl bg-[#F8FAF6] border border-dashed border-[#E1E5DF] text-center space-y-1">
                <CheckCircle2 className="h-5 w-5 text-emerald-600 mx-auto" />
                <p className="text-xs font-bold text-[#14181F]">
                  كل متدربيك في وضع ممتاز حالياً!
                </p>
                <p className="text-[11px] text-[#5B6470]">
                  لا توجد خطط ناقصة أو اشتراكات حرجة تحتاج تدخلك الآن.
                </p>
              </div>
            ) : (
              <div className="space-y-2 max-h-[340px] overflow-y-auto">
                {radarTrainees.slice(0, 6).map((item) => {
                  const needsWorkout = item.needsAttentionReasons.includes(
                    "NO_WORKOUT"
                  );
                  const needsNutrition = item.needsAttentionReasons.includes(
                    "NO_NUTRITION"
                  );

                  return (
                    <div
                      key={item.memberId}
                      className="p-3 rounded-xl bg-[#F8FAF6] border border-[#E1E5DF] hover:border-[#14181F]/30 transition-colors space-y-2"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => onInspectTrainee(item.memberId)}
                          className="text-start min-w-0 cursor-pointer"
                        >
                          <p className="text-xs font-black text-[#14181F] hover:underline truncate">
                            {item.memberName}
                          </p>
                          <p className="text-[10px] text-[#5B6470]">
                            كود {item.memberCode}
                            {item.planName ? ` · ${item.planName}` : ""}
                            {item.sessionsRemaining !== null
                              ? ` · باقي ${item.sessionsRemaining} جلسة`
                              : ""}
                            {item.daysRemaining !== null
                              ? ` · ${item.daysRemaining} يوم`
                              : ""}
                          </p>
                        </button>

                        <div className="flex items-center gap-1 shrink-0">
                          {(needsWorkout || needsNutrition) && (
                            <button
                              type="button"
                              onClick={() =>
                                onOpenAssignLibraryForMember(
                                  item.memberId,
                                  item.memberName,
                                  needsWorkout ? "workout" : "nutrition"
                                )
                              }
                              className="px-2 py-1 rounded-lg bg-[#C6F24E] text-[#14181F] text-[10px] font-black hover:bg-[#b5e03e] flex items-center gap-1 cursor-pointer"
                              title="إسناد خطة محفوظة من مكتبتك"
                            >
                              <BookMarked className="h-3 w-3" />
                              <span>إسناد خطة</span>
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => onOpenAiForMember(item.memberId)}
                            className="px-2 py-1 rounded-lg bg-[#14181F] text-[#C6F24E] text-[10px] font-bold hover:bg-black flex items-center gap-1 cursor-pointer"
                            title="توليد خطة مخصصة بالـ AI"
                          >
                            <Sparkles className="h-3 w-3" />
                            <span>AI</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => onOpenChatForMember(item.memberId)}
                            className="p-1.5 rounded-lg bg-white border border-[#E1E5DF] text-[#14181F] hover:bg-[#F2F4F1] cursor-pointer"
                            title="مراسلة المتدرب"
                          >
                            <MessageCircle className="h-3 w-3" />
                          </button>
                        </div>
                      </div>

                      <div className="flex flex-wrap gap-1">
                        {item.needsAttentionReasons.map((reason) => {
                          const meta = ATTENTION_BADGES[reason];
                          if (!meta) return null;
                          return (
                            <span
                              key={reason}
                              className={`text-[10px] font-bold px-2 py-0.5 rounded-md border ${meta.className}`}
                            >
                              {meta.label}
                            </span>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
                {radarTrainees.length > 6 && (
                  <button
                    type="button"
                    onClick={() => onNavigateTab("trainees")}
                    className="w-full py-2 text-xs font-bold text-[#14181F] bg-[#F2F4F1] hover:bg-[#E1E5DF] rounded-xl cursor-pointer"
                  >
                    عرض باقي المتدربين ({radarTrainees.length - 6} آخرين)
                  </button>
                )}
              </div>
            )}
          </section>

          {/* Recent Trainee Activity Feed (Workouts + Body Weights) */}
          <section className="bg-white border border-[#E1E5DF] rounded-2xl p-4 space-y-3 shadow-xs">
            <div className="flex items-center justify-between">
              <h3 className="text-xs sm:text-sm font-black text-[#14181F] flex items-center gap-1.5">
                <Activity className="h-4 w-4 text-emerald-700" />
                <span>آخر نشاط وتطور المتدربين</span>
              </h3>
              <span className="text-[10px] text-[#5B6470] font-semibold">
                تمارين وأوزان مسجلة
              </span>
            </div>

            {!summary?.recentActivity || summary.recentActivity.length === 0 ? (
              <p className="text-xs text-[#5B6470] text-center py-4 bg-[#F8FAF6] rounded-xl border border-dashed border-[#E1E5DF]">
                لا يوجد نشاط مسجل من المتدربين مؤخراً — سيظهر هنا فور تسجيل أي
                متدرب لتمرينه أو وزنه.
              </p>
            ) : (
              <div className="space-y-1.5">
                {summary.recentActivity.slice(0, 6).map((act) => (
                  <button
                    key={act.id}
                    type="button"
                    onClick={() => onInspectTrainee(act.memberId)}
                    className="w-full p-2.5 rounded-xl bg-[#F8FAF6] hover:bg-[#F2F4F1] border border-[#E1E5DF] flex items-center justify-between gap-2 text-start transition-colors cursor-pointer"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div
                        className={`h-8 w-8 rounded-xl flex items-center justify-center shrink-0 ${
                          act.kind === "WORKOUT_LOG"
                            ? "bg-[#14181F] text-[#C6F24E]"
                            : "bg-emerald-100 text-emerald-800"
                        }`}
                      >
                        {act.kind === "WORKOUT_LOG" ? (
                          <Dumbbell className="h-3.5 w-3.5" />
                        ) : (
                          <Scale className="h-3.5 w-3.5" />
                        )}
                      </div>
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-[#14181F] truncate">
                          {act.memberName} · {act.title}
                        </p>
                        <p className="text-[10px] text-[#5B6470] truncate">
                          {act.subtitle}
                        </p>
                      </div>
                    </div>
                    <span className="text-[10px] text-[#5B6470] font-semibold shrink-0">
                      {formatRelativeTime(act.timestamp)}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </section>
        </div>

        {/* Secondary Column (5 cols on lg) */}
        <div className="lg:col-span-5 space-y-4">
          {/* Live Shift & Rotation Queue Card */}
          <section className="bg-white border border-[#E1E5DF] rounded-2xl p-4 space-y-3 shadow-xs">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-xs sm:text-sm font-black text-[#14181F] flex items-center gap-1.5">
                <RefreshCw className="h-4 w-4 text-[#14181F]" />
                <span>حالة الوردية وطابور التدوير</span>
              </h3>
              {summary?.shiftStatus.isOnShiftNow ? (
                <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-emerald-100 text-emerald-800 flex items-center gap-1">
                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-600 animate-pulse" />
                  في الوردية الآن
                </span>
              ) : (
                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-[#F2F4F1] text-[#5B6470]">
                  خارج الوردية
                </span>
              )}
            </div>

            {/* Live Shift & Breaks Row */}
            <div className="grid grid-cols-2 gap-2 text-xs">
              <div className="p-2.5 rounded-xl bg-[#F8FAF6] border border-[#E1E5DF]">
                <span className="text-[10px] text-[#5B6470] flex items-center gap-1">
                  <Clock className="h-3 w-3" />
                  <span>وردية اليوم</span>
                </span>
                {summary?.shiftStatus.currentSlot ? (
                  <>
                    <b className="font-mono text-xs text-[#14181F] block mt-0.5">
                      {summary.shiftStatus.currentSlot.startTime} -{" "}
                      {summary.shiftStatus.currentSlot.endTime}
                    </b>
                    <span className="text-[10px] text-emerald-700 font-bold">
                      {formatRemainingShift(
                        summary.shiftStatus.currentSlot.remainingMinutes
                      )}
                    </span>
                  </>
                ) : summary?.shiftStatus.todaySlots?.length ? (
                  <b className="font-mono text-xs text-[#14181F] block mt-0.5">
                    {summary.shiftStatus.todaySlots
                      .map((s) => `${s.startTime}-${s.endTime}`)
                      .join(" ، ")}
                  </b>
                ) : (
                  <span className="text-[11px] font-bold text-[#5B6470] block mt-0.5">
                    إجازة اليوم
                  </span>
                )}
              </div>

              <div className="p-2.5 rounded-xl bg-[#F8FAF6] border border-[#E1E5DF]">
                <span className="text-[10px] text-[#5B6470] flex items-center gap-1">
                  <Coffee className="h-3 w-3 text-[#D97706]" />
                  <span>رصيد الاستراحات</span>
                </span>
                <b className="font-mono text-sm text-[#14181F] block mt-0.5">
                  {kpis?.breaksUsedToday ?? 0} / {kpis?.dailyBreakLimit ?? 2}
                </b>
                <span className="text-[10px] text-[#5B6470]">
                  مستخدم اليوم
                </span>
              </div>
            </div>

            {/* Dual Independent Rotation Queue Positions */}
            <div className="grid grid-cols-2 gap-2 text-xs">
              <div
                className={`p-2.5 rounded-xl border ${
                  summary?.rotation.pt?.position === 1
                    ? "bg-[#C6F24E]/20 border-[#C6F24E]"
                    : "bg-[#F8FAF6] border-[#E1E5DF]"
                }`}
              >
                <span className="text-[10px] font-bold text-[#5B6470] block">
                  دورك في طابور PT
                </span>
                {summary?.rotation.pt ? (
                  <div className="flex items-baseline gap-1 mt-0.5">
                    <b className="text-lg font-black text-[#14181F] font-mono">
                      #{summary.rotation.pt.position}
                    </b>
                    <span className="text-[10px] text-[#5B6470]">
                      من {summary.rotation.pt.total}
                    </span>
                    {summary.rotation.pt.position === 1 && (
                      <span className="text-[9px] font-black text-emerald-800 ms-auto">
                        التالي 🔥
                      </span>
                    )}
                  </div>
                ) : (
                  <span className="text-[11px] text-[#5B6470] block mt-1">
                    غير مدرج
                  </span>
                )}
              </div>

              <div
                className={`p-2.5 rounded-xl border ${
                  summary?.rotation.fitnessProfile?.position === 1
                    ? "bg-[#C6F24E]/20 border-[#C6F24E]"
                    : "bg-[#F8FAF6] border-[#E1E5DF]"
                }`}
              >
                <span className="text-[10px] font-bold text-[#5B6470] block">
                  طابور اللياقة (GYM)
                </span>
                {summary?.rotation.fitnessProfile ? (
                  <div className="flex items-baseline gap-1 mt-0.5">
                    <b className="text-lg font-black text-[#14181F] font-mono">
                      #{summary.rotation.fitnessProfile.position}
                    </b>
                    <span className="text-[10px] text-[#5B6470]">
                      من {summary.rotation.fitnessProfile.total}
                    </span>
                    {summary.rotation.fitnessProfile.position === 1 && (
                      <span className="text-[9px] font-black text-emerald-800 ms-auto">
                        التالي 🔥
                      </span>
                    )}
                  </div>
                ) : (
                  <span className="text-[11px] text-[#5B6470] block mt-1">
                    غير مدرج
                  </span>
                )}
              </div>
            </div>
          </section>

          {/* Today's Unified Agenda (Scheduled PT Sessions + Today's Group Classes + Quick PT Check-in) */}
          <section className="bg-white border border-[#E1E5DF] rounded-2xl p-4 space-y-3 shadow-xs">
            <div className="flex items-center justify-between">
              <h3 className="text-xs sm:text-sm font-black text-[#14181F] flex items-center gap-1.5">
                <Dumbbell className="h-4 w-4 text-[#14181F]" />
                <span>جدول اليوم وجلسات الـ PT</span>
              </h3>
              <button
                type="button"
                onClick={() => onNavigateTab("classes")}
                className="text-[11px] font-bold text-emerald-700 hover:underline cursor-pointer"
              >
                عرض الكل
              </button>
            </div>

            {/* Today's real group classes if any */}
            {classes.length > 0 && (
              <div className="space-y-1.5">
                <p className="text-[10px] font-bold text-[#5B6470]">
                  حصص الكلاسيس الجماعية اليوم ({classes.length})
                </p>
                {classes.slice(0, 3).map((cls) => (
                  <div
                    key={cls.id}
                    className="p-2.5 rounded-xl bg-amber-50/70 border border-amber-200 flex items-center justify-between text-xs"
                  >
                    <div className="min-w-0">
                      <b className="text-[#14181F] block truncate">
                        {cls.name || cls.classTemplate?.name || "حصة جماعية"}
                      </b>
                      <span className="text-[10px] text-amber-900">
                        {cls.enrolledMembersCount ?? 0} مشترك مسجل
                      </span>
                    </div>
                    <Badge variant="w" className="font-mono text-[10px]">
                      {cls.effectiveStartTime || cls.startTime || "—"}
                    </Badge>
                  </div>
                ))}
              </div>
            )}

            {/* Today's Scheduled Coach Sessions */}
            {sessions.filter((s) => s.status === "SCHEDULED").length > 0 && (
              <div className="space-y-1.5">
                <p className="text-[10px] font-bold text-[#5B6470]">
                  جلسات مجدولة بانتظار تسجيل الحضور
                </p>
                {sessions
                  .filter((s) => s.status === "SCHEDULED")
                  .slice(0, 3)
                  .map((s) => (
                    <div
                      key={s.id}
                      className="p-2.5 rounded-xl bg-[#F8FAF6] border border-[#E1E5DF] flex items-center justify-between text-xs gap-2"
                    >
                      <div className="min-w-0">
                        <b className="text-[#14181F] block truncate">
                          {s.type === "PRIVATE"
                            ? "جلسة خاصة (PT)"
                            : "تدريب جماعي"}
                        </b>
                        <span className="text-[10px] text-[#5B6470] font-mono">
                          {new Date(s.startTime).toLocaleTimeString("ar-EG", {
                            hour: "2-digit",
                            minute: "2-digit",
                          })}{" "}
                          · {s.participants.length} متدرب
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => onOpenSessionAttendance(s)}
                        className="px-2.5 py-1 bg-[#C6F24E] text-[#14181F] rounded-lg font-bold text-[11px] hover:bg-[#b5e03e] cursor-pointer shrink-0"
                      >
                        تسجيل حضور
                      </button>
                    </div>
                  ))}
              </div>
            )}

            {/* Quick PT Check-in for Active Trainees */}
            {trainees.length > 0 ? (
              <div className="space-y-1.5">
                <p className="text-[10px] font-bold text-[#5B6470]">
                  تحضير سريع لمتدربي الـ PT ({trainees.length})
                </p>
                {trainees.slice(0, 4).map((t) => (
                  <div
                    key={t.id}
                    className="flex items-center justify-between p-2.5 rounded-xl bg-[#F2F4F1] text-xs gap-2"
                  >
                    <button
                      type="button"
                      onClick={() => onInspectTrainee(t.memberId)}
                      className="text-start min-w-0 cursor-pointer"
                    >
                      <p className="font-bold text-[#14181F] truncate hover:underline">
                        {t.member?.name || "متدرب"}
                      </p>
                      <p className="text-[10px] text-[#5B6470]">
                        {t.subscription?.sessionsRemaining !== undefined
                          ? `باقي ${t.subscription.sessionsRemaining} جلسات`
                          : "جلسة توجيه / متابعة"}
                      </p>
                    </button>
                    <button
                      type="button"
                      onClick={() => onQuickAttendPT(t)}
                      className="px-2.5 py-1 bg-[#C6F24E] text-[#14181F] rounded-lg font-bold text-[11px] hover:bg-[#b5e03e] cursor-pointer shrink-0"
                    >
                      تسجيل حضور
                    </button>
                  </div>
                ))}
              </div>
            ) : (
              classes.length === 0 && (
                <div className="p-4 rounded-xl bg-[#F8FAF6] border border-dashed border-[#E1E5DF] text-center space-y-1">
                  <p className="text-xs font-bold text-[#14181F]">
                    لا توجد جلسات PT أو كلاسيس اليوم
                  </p>
                  <p className="text-[10px] text-[#5B6470]">
                    بمجرد قبول متدرب جديد أو إسناد اشتراك PT لك سيظهر هنا
                    للتحضير السريع.
                  </p>
                </div>
              )
            )}
          </section>

          {/* Compact Plans Coverage Summary */}
          {activeTraineesCount > 0 && kpis && (
            <section className="bg-white border border-[#E1E5DF] rounded-2xl p-3.5 space-y-2 shadow-xs">
              <div className="flex items-center justify-between text-xs">
                <span className="font-black text-[#14181F]">
                  تغطية الخطط لمتدربيك
                </span>
                <button
                  type="button"
                  onClick={() => onNavigateTab("library")}
                  className="text-[10px] font-bold text-emerald-700 hover:underline cursor-pointer"
                >
                  إدارة المكتبة
                </button>
              </div>
              <div className="grid grid-cols-2 gap-2 text-[11px]">
                <div className="p-2 rounded-xl bg-[#F8FAF6] border border-[#E1E5DF] flex items-center justify-between">
                  <span className="flex items-center gap-1 text-[#5B6470] font-semibold">
                    <Dumbbell className="h-3 w-3 text-[#14181F]" />
                    <span>تدريب</span>
                  </span>
                  <b className="font-mono text-[#14181F]">
                    {Math.max(
                      0,
                      activeTraineesCount - kpis.traineesWithoutWorkoutCount
                    )}
                    /{activeTraineesCount}
                  </b>
                </div>
                <div className="p-2 rounded-xl bg-[#F8FAF6] border border-[#E1E5DF] flex items-center justify-between">
                  <span className="flex items-center gap-1 text-[#5B6470] font-semibold">
                    <Utensils className="h-3 w-3 text-emerald-700" />
                    <span>تغذية</span>
                  </span>
                  <b className="font-mono text-[#14181F]">
                    {Math.max(
                      0,
                      activeTraineesCount - kpis.traineesWithoutNutritionCount
                    )}
                    /{activeTraineesCount}
                  </b>
                </div>
              </div>
            </section>
          )}

          {/* Weekly Shifts Overview */}
          <WeeklyShiftsCard
            shifts={shifts}
            isLoading={shiftsLoading}
            currentCoachId={currentCoachId}
            defaultExpanded={false}
          />
        </div>
      </div>
    </div>
  );
}
