"use client";

import React, { useState, useEffect, useMemo, useRef } from "react";
import { Badge, Button } from "@gym/ui";
import {
  Award,
  Calendar,
  Users,
  Home,
  Coffee,
  ChevronLeft,
  ChevronRight,
  AlertCircle,
  Dumbbell,
  CheckCircle,
  LogOut,
  Bell,
  Wrench,
  MessageCircle,
  BookMarked,
  Search,
  Sparkles,
  Utensils,
} from "lucide-react";
import type { CoachDashboardSummary } from "@gym/contracts";
import { clearStoredAuth, getStoredUser } from "../../lib/api";
import {
  subscribeCoachRealtime,
  subscribeCoachConnectionStatus,
  disconnectCoachSocket,
} from "../../lib/realtime";
import {
  fetchMyCommission,
  fetchMyReviews,
  type CoachCommissionData,
} from "../../features/commission/api";
import {
  coachNotificationsApi,
  type CoachNotification,
} from "../../features/notifications/api";
import {
  coachTrainingApi,
  type TraineeTrainingOverview,
} from "../../features/training/api";
import {
  CoachToolsHub,
  type CoachToolTab,
} from "../../features/training/components/coach-tools-hub";
import { SavedPlansLibrary } from "../../features/training/components/saved-plans-library";
import { AssignSavedPlanDialog } from "../../features/training/components/assign-saved-plan-dialog";
import { TraineeTrainingProgressCard } from "../../features/training/components/trainee-training-progress-card";
import { CoachHomeDashboard } from "../../features/home/components/coach-home-dashboard";
import { coachChatApi } from "../../features/chat/api";
import { CoachChatPanel } from "../../features/chat/components/coach-chat-panel";
import { traineesApi, type Trainee } from "../../features/trainees/api";
import { classesApi } from "../../features/classes/api";
import { breaksApi, type CoachBreak } from "../../features/breaks/api";
import {
  assignmentsApi,
  type FitnessAssignment,
} from "../../features/assignments/api";
import { shiftsApi, type CoachShift } from "../../features/shifts/api";
import { sessionsApi, type CoachSession } from "../../features/sessions/api";
import {
  assessmentsApi,
  type FitnessAssessment,
} from "../../features/assessments/api";
import { WeeklyShiftsCard } from "../../features/shifts/components/weekly-shifts-card";
import { SessionAttendanceDialog } from "../../features/sessions/components/session-attendance-dialog";
import { InBodyTrendChart } from "../../features/assessments/components/inbody-trend-chart";
import { AddAssessmentDialog } from "../../features/assessments/components/add-assessment-dialog";
import { RejectAssignmentDialog } from "../../features/assignments/components/reject-assignment-dialog";

type CoachTab =
  | "home"
  | "trainees"
  | "library"
  | "tools"
  | "chat"
  | "classes"
  | "breaks"
  | "commission";

type TraineeFilter =
  | "ALL"
  | "ATTENTION"
  | "NO_WORKOUT"
  | "NO_NUTRITION"
  | "EXPIRING";

export default function CoachHomePage() {
  const [activeTab, setActiveTab] = useState<CoachTab>("home");

  // Support deep linking back from Plan Details page (e.g. /?tab=library or /?tab=trainees)
  useEffect(() => {
    if (typeof window === "undefined") return;
    const sp = new URLSearchParams(window.location.search);
    const tabParam = sp.get("tab") as CoachTab | null;
    const validTabs: CoachTab[] = [
      "home",
      "trainees",
      "library",
      "tools",
      "chat",
      "classes",
      "breaks",
      "commission",
    ];
    if (tabParam && validTabs.includes(tabParam)) {
      setActiveTab(tabParam);
    }
  }, []);
  const [toolsSubTab, setToolsSubTab] = useState<CoachToolTab>("ai");
  const [aiMemberId, setAiMemberId] = useState<string | null>(null);
  const [chatMemberId, setChatMemberId] = useState<string | null>(null);
  const [unreadChatCount, setUnreadChatCount] = useState<number>(0);

  // Smart Dashboard Summary
  const [dashboardSummary, setDashboardSummary] =
    useState<CoachDashboardSummary | null>(null);

  // Quick Assign Saved Plan Modal (from Dashboard Radar or Trainee Card)
  const [quickAssignModal, setQuickAssignModal] = useState<{
    memberId: string;
    memberName: string;
    initialKind: "workout" | "nutrition";
  } | null>(null);

  // Live Commission
  const currentDate = new Date();
  const [commYear, setCommYear] = useState<number>(currentDate.getFullYear());
  const [commMonth, setCommMonth] = useState<number>(
    currentDate.getMonth() + 1
  );
  const handlePrevCommMonth = () => {
    if (commMonth === 1) {
      setCommMonth(12);
      setCommYear((y) => y - 1);
    } else {
      setCommMonth((m) => m - 1);
    }
  };

  const handleNextCommMonth = () => {
    if (commMonth === 12) {
      setCommMonth(1);
      setCommYear((y) => y + 1);
    } else {
      setCommMonth((m) => m + 1);
    }
  };

  const [commData, setCommData] = useState<CoachCommissionData | null>(null);
  const [coachReviewsData, setCoachReviewsData] = useState<any>(null);

  // Live Trainees & CRM Filters
  const [trainees, setTrainees] = useState<Trainee[]>([]);
  const [traineeSearch, setTraineeSearch] = useState("");
  const [traineeFilter, setTraineeFilter] = useState<TraineeFilter>("ALL");
  const [selectedTrainee, setSelectedTrainee] = useState<Trainee | null>(null);
  const [traineeProfile, setTraineeProfile] = useState<any>(null);
  const [traineeOverview, setTraineeOverview] =
    useState<TraineeTrainingOverview | null>(null);
  const [traineeOverviewLoading, setTraineeOverviewLoading] = useState(false);

  // Trainee InBody Assessments
  const [traineeAssessments, setTraineeAssessments] = useState<
    FitnessAssessment[]
  >([]);
  const [isAddAssessmentOpen, setIsAddAssessmentOpen] = useState(false);

  // Live Classes & Coach Sessions
  const [classes, setClasses] = useState<any[]>([]);
  const [sessions, setSessions] = useState<CoachSession[]>([]);
  const [selectedSession, setSelectedSession] = useState<CoachSession | null>(
    null
  );
  const [isAttendanceOpen, setIsAttendanceOpen] = useState(false);

  // Live Shifts
  const [shifts, setShifts] = useState<CoachShift[]>([]);
  const [shiftsLoading] = useState(false);

  // Live Breaks
  const [activeBreak, setActiveBreak] = useState<CoachBreak | null>(null);
  const [breakTimer, setBreakTimer] = useState<number>(0);
  const [breakReasonInput, setBreakReasonInput] =
    useState<string>("استراحة صلاة وغداء");

  // Live Assignments (Fitness Profile)
  const [assignments, setAssignments] = useState<FitnessAssignment[]>([]);
  const [pastAssignments, setPastAssignments] = useState<FitnessAssignment[]>(
    []
  );
  const [rejectingAssignment, setRejectingAssignment] =
    useState<FitnessAssignment | null>(null);
  const [isAcceptingId, setIsAcceptingId] = useState<string | null>(null);
  const [showPastAssignments, setShowPastAssignments] = useState(false);

  // Live Notifications & WebSocket Status
  const [notifications, setNotifications] = useState<CoachNotification[]>([]);
  const [unreadNotifsCount, setUnreadNotifsCount] = useState<number>(0);
  const [showNotifsPanel, setShowNotifsPanel] = useState<boolean>(false);
  const [wsConnected, setWsConnected] = useState<boolean>(false);

  // Action status message
  const [actionSuccess, setActionSuccess] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const loadInitialDataRef = useRef<() => Promise<void>>(async () => {});
  const selectedTraineeRef = useRef<Trainee | null>(null);
  const activeTabRef = useRef<CoachTab>("home");

  useEffect(() => {
    selectedTraineeRef.current = selectedTrainee;
  }, [selectedTrainee]);

  useEffect(() => {
    activeTabRef.current = activeTab;
  }, [activeTab]);

  const showFeedback = (msg: string, isError = false) => {
    if (isError) {
      setActionError(msg);
      setTimeout(() => setActionError(null), 4500);
    } else {
      setActionSuccess(msg);
      setTimeout(() => setActionSuccess(null), 4500);
    }
  };

  const storedUser = typeof window !== "undefined" ? getStoredUser() : null;
  const currentCoachId = storedUser?.id || commData?.coach?.id || "staff_coach";

  // Load live data
  const loadInitialData = async () => {
    try {
      const [
        comm,
        trList,
        clsList,
        brkRes,
        assList,
        allAssList,
        sessList,
        shfList,
        notifRes,
        chatRes,
        summaryRes,
        reviewsRes,
      ] = await Promise.all([
        fetchMyCommission(commYear, commMonth).catch(() => null),
        traineesApi.getMyTrainees().catch(() => []),
        classesApi.getTodayClasses().catch(() => []),
        breaksApi.getBreaks().catch(() => ({ breaks: [], activeBreak: null })),
        assignmentsApi.getAssignments("PENDING").catch(() => []),
        assignmentsApi.getAllAssignments().catch(() => []),
        sessionsApi.getMySessions().catch(() => []),
        shiftsApi.getMyShifts().catch(() => []),
        coachNotificationsApi
          .list()
          .catch(() => ({ unreadCount: 0, items: [] })),
        coachChatApi
          .listConversations()
          .catch(() => ({ totalUnreadCount: 0, items: [] })),
        coachTrainingApi.getCoachDashboardSummary().catch(() => null),
        fetchMyReviews(commYear, commMonth).catch(() => null),
      ]);

      if (comm) setCommData(comm);
      if (reviewsRes) setCoachReviewsData(reviewsRes);
      if (Array.isArray(trList)) setTrainees(trList);
      if (clsList) setClasses(clsList);
      if (brkRes) {
        setActiveBreak(brkRes.activeBreak || null);
      }
      if (assList) setAssignments(assList);
      if (allAssList) {
        setPastAssignments(allAssList.filter((a) => a.status !== "PENDING"));
      }
      if (sessList) setSessions(sessList);
      if (shfList) setShifts(shfList);
      if (notifRes) {
        setNotifications(notifRes.items || []);
        setUnreadNotifsCount(notifRes.unreadCount || 0);
      }
      if (chatRes) {
        setUnreadChatCount(chatRes.totalUnreadCount || 0);
      }
      if (summaryRes) {
        setDashboardSummary(summaryRes);
      }
    } catch {
      // ignore
    }
  };

  loadInitialDataRef.current = loadInitialData;

  useEffect(() => {
    loadInitialData();
    // Lightweight safety fallback polling every 60s (primary updates arrive live via WebSocket!)
    const interval = setInterval(() => loadInitialDataRef.current(), 60000);
    return () => clearInterval(interval);
  }, [commYear, commMonth]);

  // Real-time WebSocket subscription for live notifications, stat cards, rotation & trainees!
  useEffect(() => {
    const unsubStatus = subscribeCoachConnectionStatus(setWsConnected);

    const unsubNotif = subscribeCoachRealtime<CoachNotification>(
      "notification:new",
      (notif) => {
        if (!notif?.id) return;
        setNotifications((prev) => {
          if (prev.some((n) => n.id === notif.id)) return prev;
          return [notif, ...prev].slice(0, 50);
        });
        setUnreadNotifsCount((c) => c + 1);
        showFeedback(`🔔 ${notif.title}${notif.body ? ` — ${notif.body}` : ""}`);
      }
    );

    const unsubCoachUpdate = subscribeCoachRealtime<{
      reason?: string;
      scopes?: string[];
      memberId?: string;
    }>("coach:updated", async (evt) => {
      await loadInitialDataRef.current();
      const curTrainee = selectedTraineeRef.current;
      if (curTrainee && (!evt?.memberId || evt.memberId === curTrainee.memberId)) {
        try {
          const [items, prof, ov] = await Promise.all([
            assessmentsApi.getAssessments(curTrainee.memberId).catch(() => null),
            assessmentsApi.getFitnessProfile(curTrainee.memberId).catch(() => null),
            coachTrainingApi.getTraineeOverview(curTrainee.memberId).catch(() => null),
          ]);
          if (items) setTraineeAssessments(items);
          if (prof) setTraineeProfile(prof);
          if (ov) setTraineeOverview(ov);
        } catch {
          // ignore
        }
      }
    });

    const unsubChat = subscribeCoachRealtime<{
      conversationId: string;
      message: { senderType: string };
    }>("chat:message", (evt) => {
      if (evt?.message?.senderType === "MEMBER" && activeTabRef.current !== "chat") {
        setUnreadChatCount((c) => c + 1);
      }
    });

    return () => {
      unsubStatus();
      unsubNotif();
      unsubCoachUpdate();
      unsubChat();
    };
  }, []);

  // Quick lookup map for trainee plan/attention status from dashboard summary
  const traineeStatusByMemberId = useMemo(() => {
    const map = new Map<
      string,
      CoachDashboardSummary["traineesStatus"][number]
    >();
    (dashboardSummary?.traineesStatus || []).forEach((s) => {
      map.set(s.memberId, s);
    });
    return map;
  }, [dashboardSummary]);

  // Filtered trainees for CRM tab
  const filteredTrainees = useMemo(() => {
    const q = traineeSearch.trim().toLowerCase();
    return trainees.filter((t) => {
      const status = traineeStatusByMemberId.get(t.memberId);
      if (traineeFilter === "ATTENTION") {
        if (!status || status.needsAttentionReasons.length === 0) return false;
      } else if (traineeFilter === "NO_WORKOUT") {
        if (status?.hasWorkoutPlan) return false;
      } else if (traineeFilter === "NO_NUTRITION") {
        if (status?.hasNutritionPlan) return false;
      } else if (traineeFilter === "EXPIRING") {
        const isLow =
          status?.needsAttentionReasons.includes("LOW_SESSIONS") ||
          status?.needsAttentionReasons.includes("EXPIRING_SOON");
        if (!isLow) return false;
      }

      if (!q) return true;
      return (
        (t.member?.name || "").toLowerCase().includes(q) ||
        (t.member?.code || "").toLowerCase().includes(q) ||
        (t.member?.phone || "").includes(q)
      );
    });
  }, [trainees, traineeSearch, traineeFilter, traineeStatusByMemberId]);

  const handleSelectTrainee = async (t: Trainee, forceOpen = false) => {
    if (!forceOpen && selectedTrainee?.id === t.id) {
      setSelectedTrainee(null);
      setTraineeAssessments([]);
      setTraineeProfile(null);
      setTraineeOverview(null);
      return;
    }
    setSelectedTrainee(t);
    setTraineeOverviewLoading(true);
    try {
      const [items, prof, ov] = await Promise.all([
        assessmentsApi.getAssessments(t.memberId).catch(() => []),
        assessmentsApi.getFitnessProfile(t.memberId).catch(() => null),
        coachTrainingApi.getTraineeOverview(t.memberId).catch(() => null),
      ]);
      setTraineeAssessments(items || []);
      setTraineeProfile(prof);
      setTraineeOverview(ov);
    } catch {
      setTraineeAssessments([]);
      setTraineeProfile(null);
      setTraineeOverview(null);
    } finally {
      setTraineeOverviewLoading(false);
    }
  };

  const handleInspectTraineeByMemberId = (memberId: string) => {
    setActiveTab("trainees");
    setTraineeFilter("ALL");
    setTraineeSearch("");
    const found = trainees.find((t) => t.memberId === memberId);
    if (found) {
      handleSelectTrainee(found, true);
    }
  };

  const refreshTraineeAssessments = async () => {
    if (!selectedTrainee) return;
    try {
      const items = await assessmentsApi.getAssessments(
        selectedTrainee.memberId
      );
      setTraineeAssessments(items || []);
      showFeedback("تم تحديث سجل القياسات البدنية بنجاح");
    } catch (err: any) {
      showFeedback(err.message || "فشل جلب القياسات", true);
    }
  };

  const refreshSelectedTraineeOverview = async () => {
    if (!selectedTrainee) return;
    const ov = await coachTrainingApi
      .getTraineeOverview(selectedTrainee.memberId)
      .catch(() => null);
    if (ov) setTraineeOverview(ov);
  };

  // Break Timer Tick
  useEffect(() => {
    if (
      !activeBreak ||
      activeBreak.status !== "ACTIVE" ||
      !activeBreak.startedAt
    ) {
      setBreakTimer(0);
      return;
    }
    const startMs = new Date(activeBreak.startedAt).getTime();
    const interval = setInterval(() => {
      const elapsedSec = Math.floor((Date.now() - startMs) / 1000);
      setBreakTimer(elapsedSec);
    }, 1000);
    return () => clearInterval(interval);
  }, [activeBreak]);

  // Handlers
  const handleRequestBreak = async () => {
    try {
      const res = await breaksApi.requestBreak(
        currentCoachId,
        breakReasonInput
      );
      setActiveBreak(res);
      showFeedback(
        "تم إرسال طلب الاستراحة إلى الإدارة بنجاح وفي انتظار الاعتماد"
      );
      await loadInitialData();
    } catch (err: any) {
      const msg = err.response?.message || err.message || "تعذر طلب الاستراحة";
      let translated = msg;
      if (msg.includes("ANOTHER_COACH_ON_BREAK"))
        translated =
          "يوجد مدرب آخر في استراحة حالياً، لا يسمح بخروج أكثر من مدرب في نفس الوقت";
      else if (msg.includes("NOT_ON_SHIFT"))
        translated = "أنت لست في مناوبة عمل نشطة الآن حسب جدول الورديات";
      else if (msg.includes("DAILY_LIMIT_REACHED"))
        translated = "تم استهلاك الحد الأقصى للاستراحات اليومية المسموح بها";
      else if (msg.includes("COACH_ALREADY_ON_BREAK"))
        translated = "لديك استراحة جارية بالفعل";
      showFeedback(translated, true);
    }
  };

  const handleEndBreak = async () => {
    if (!activeBreak) return;
    try {
      await breaksApi.endBreak(activeBreak.id);
      setActiveBreak(null);
      showFeedback("تم إنهاء الاستراحة والعودة للعمل بنجاح");
      await loadInitialData();
    } catch (err: any) {
      showFeedback(err.message || "تعذر إنهاء الاستراحة", true);
    }
  };

  const handleAcceptAssignment = async (id: string) => {
    setIsAcceptingId(id);
    try {
      await assignmentsApi.acceptAssignment(id);
      showFeedback(
        "تم قبول المتدرب الجديد بنجاح وإضافته إلى قائمتك ومنح حصة التوجيه المجانية"
      );
      await loadInitialData();
    } catch (err: any) {
      showFeedback(err.message || "تعذر قبول المتدرب", true);
    } finally {
      setIsAcceptingId(null);
    }
  };

  const handleQuickCreateAndAttendPTSession = async (trainee: Trainee) => {
    try {
      const now = new Date();
      const end = new Date(now.getTime() + 60 * 60 * 1000);
      const session = await sessionsApi.createSession({
        coachId: currentCoachId,
        type: "PRIVATE",
        startTime: now.toISOString(),
        endTime: end.toISOString(),
        notes: `جلسة خاصة للمتدرب: ${trainee.member?.name || "متدرب"}`,
      });

      await sessionsApi.addParticipant(session.id, {
        memberId: trainee.memberId,
        source: trainee.subscription ? "PT_LINKED" : "FREE_GRANT",
        subscriptionId: trainee.subscription?.id || null,
      });

      setSelectedSession({
        ...session,
        participants: [
          {
            id: `p-${Date.now()}`,
            sessionId: session.id,
            memberId: trainee.memberId,
            source: trainee.subscription ? "PT_LINKED" : "FREE_GRANT",
            subscriptionId: trainee.subscription?.id || null,
            attended: true,
            member: trainee.member,
          },
        ],
      });
      setIsAttendanceOpen(true);
    } catch (err: any) {
      showFeedback(err.message || "فشل تجهيز الجلسة", true);
    }
  };

  const coachName = commData?.coach?.name || storedUser?.name || "المدرب";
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
  const netExpectedIncome =
    commData?.netExpectedIncome ??
    baseSalary + commissionAmount + bonusesTotal - deductionsTotal + adjustmentsTotal;
  const payrollAdjustments = commData?.payrollAdjustments ?? [];

  const savedTemplatesCount =
    (dashboardSummary?.kpis.savedWorkoutTemplatesCount ?? 0) +
    (dashboardSummary?.kpis.savedNutritionTemplatesCount ?? 0);

  const formatTime = (secs: number) => {
    const m = Math.floor(secs / 60);
    const s = secs % 60;
    return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  };

  const sidebarItems: Array<{
    id: CoachTab;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    badge?: number;
  }> = [
    {
      id: "home",
      label: "الرئيسية",
      icon: Home,
      badge: assignments.length || undefined,
    },
    {
      id: "trainees",
      label: "متدربيني",
      icon: Users,
      badge: trainees.length || undefined,
    },
    {
      id: "library",
      label: "مكتبة الأنظمة",
      icon: BookMarked,
      badge: savedTemplatesCount || undefined,
    },
    { id: "tools", label: "AI والأدوات", icon: Wrench },
    {
      id: "chat",
      label: "المحادثات",
      icon: MessageCircle,
      badge: unreadChatCount || undefined,
    },
    { id: "classes", label: "الجلسات والحصص", icon: Calendar },
    { id: "breaks", label: "الاستراحة والمناوبات", icon: Coffee },
    { id: "commission", label: "عمولتي والدخل", icon: Award },
  ];

  const mobileNavItems: Array<{
    id: CoachTab;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    badge?: number;
  }> = [
    { id: "home", label: "الرئيسية", icon: Home },
    { id: "trainees", label: "متدربيني", icon: Users },
    { id: "library", label: "مكتبتي", icon: BookMarked },
    { id: "tools", label: "AI وأدوات", icon: Wrench },
    { id: "classes", label: "الجلسات", icon: Calendar },
    { id: "commission", label: "عمولتي", icon: Award },
  ];

  return (
    <div className="min-h-screen bg-[#F2F4F1] text-[#14181F]" dir="rtl">
      <div className="min-h-screen flex flex-col lg:flex-row">
        {/* Desktop Sidebar (lg+) */}
        <aside className="hidden lg:flex lg:w-64 xl:w-72 shrink-0 bg-[#14181F] text-white flex-col justify-between p-4 sticky top-0 h-screen">
          <div className="space-y-5 overflow-y-auto">
            {/* Brand + Coach Identity */}
            <div className="space-y-2 pb-4 border-b border-white/10">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-black tracking-wide text-[#C6F24E]">
                  EAZYGYM · COACH PRO
                </span>
                <span className="text-[10px] font-mono bg-white/10 px-2 py-0.5 rounded-full text-white/80">
                  {commMonth}/{commYear}
                </span>
              </div>
              <h1 className="text-base font-black text-white leading-snug">
                {coachName}
              </h1>
              <div className="flex items-center gap-1.5 text-[11px] flex-wrap">
                {dashboardSummary?.shiftStatus.isOnShiftNow ? (
                  <span className="px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 font-bold flex items-center gap-1.5">
                    <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse" />
                    في الوردية الآن
                  </span>
                ) : (
                  <span className="px-2 py-0.5 rounded-full bg-white/10 text-white/70 font-medium">
                    خارج الوردية حالياً
                  </span>
                )}
                {wsConnected && (
                  <span
                    className="px-2 py-0.5 rounded-full bg-[#C6F24E]/20 text-[#C6F24E] font-bold flex items-center gap-1 text-[10px]"
                    title="متصل بالتحديثات الفورية (WebSocket Live)"
                  >
                    <span className="h-1.5 w-1.5 rounded-full bg-[#C6F24E] animate-pulse" />
                    مباشر
                  </span>
                )}
              </div>
            </div>

            {/* Navigation */}
            <nav className="space-y-1">
              {sidebarItems.map((item) => {
                const Icon = item.icon;
                const isActive = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setActiveTab(item.id)}
                    className={`w-full px-3 py-2.5 rounded-xl flex items-center justify-between gap-2 text-xs font-bold transition-all cursor-pointer ${
                      isActive
                        ? "bg-[#C6F24E] text-[#14181F] font-black shadow-xs"
                        : "text-white/80 hover:bg-white/10 hover:text-white"
                    }`}
                  >
                    <span className="flex items-center gap-2.5">
                      <Icon className="h-4 w-4 shrink-0" />
                      <span>{item.label}</span>
                    </span>
                    {item.badge !== undefined && item.badge > 0 && (
                      <span
                        className={`px-1.5 py-0.5 rounded-full text-[10px] font-mono font-black ${
                          isActive
                            ? "bg-[#14181F] text-[#C6F24E]"
                            : item.id === "chat"
                            ? "bg-red-600 text-white"
                            : "bg-white/15 text-white"
                        }`}
                      >
                        {item.badge > 99 ? "99+" : item.badge}
                      </span>
                    )}
                  </button>
                );
              })}
            </nav>
          </div>

          {/* Sidebar Footer */}
          <div className="pt-3 border-t border-white/10 space-y-2">
            <button
              type="button"
              onClick={() => {
                disconnectCoachSocket();
                clearStoredAuth();
                window.location.href = "/login";
              }}
              className="w-full px-3 py-2 rounded-xl bg-white/5 hover:bg-red-500/20 text-red-300 text-xs font-bold flex items-center justify-center gap-2 cursor-pointer transition-colors"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span>تسجيل الخروج</span>
            </button>
          </div>
        </aside>

        {/* Main Content Area */}
        <div className="flex-1 flex flex-col min-w-0 pb-20 lg:pb-6">
          {/* Top Header Bar */}
          <header className="sticky top-0 z-30 bg-[#F2F4F1]/95 backdrop-blur-sm border-b border-[#E1E5DF] px-4 lg:px-6 py-3">
            <div className="max-w-6xl mx-auto flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <p className="text-[11px] text-[#5B6470] font-semibold lg:hidden">
                    بوابة المدرب · EazyGym
                  </p>
                  {dashboardSummary?.shiftStatus.isOnShiftNow && (
                    <span className="lg:hidden px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[9px] font-black flex items-center gap-1">
                      <span className="h-1.5 w-1.5 rounded-full bg-emerald-600 animate-pulse" />
                      في الوردية
                    </span>
                  )}
                </div>
                <h2 className="text-base sm:text-lg font-black text-[#14181F] truncate">
                  <span className="lg:hidden">{coachName}</span>
                  <span className="hidden lg:inline">
                    {sidebarItems.find((i) => i.id === activeTab)?.label ||
                      "الرئيسية"}
                  </span>
                </h2>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <div className="hidden sm:flex items-center gap-1.5 bg-white border border-[#E1E5DF] px-3 py-1.5 rounded-full text-xs font-bold text-[#14181F]">
                  <Calendar className="h-3.5 w-3.5 text-[#5B6470]" />
                  <span>
                    شهر {commMonth} / {commYear}
                  </span>
                </div>

                <button
                  type="button"
                  onClick={() => setActiveTab("breaks")}
                  className={`lg:hidden border p-2 rounded-full cursor-pointer transition-colors ${
                    activeTab === "breaks"
                      ? "bg-[#14181F] border-[#14181F] text-[#C6F24E]"
                      : "bg-white border-[#E1E5DF] text-[#14181F]"
                  }`}
                  title="الاستراحة والمناوبات"
                >
                  <Coffee className="h-4 w-4" />
                </button>

                <button
                  type="button"
                  onClick={() => setActiveTab("chat")}
                  className={`relative border p-2 rounded-full cursor-pointer transition-colors ${
                    activeTab === "chat"
                      ? "bg-[#14181F] border-[#14181F] text-[#C6F24E]"
                      : "bg-white border-[#E1E5DF] text-[#14181F] hover:bg-[#EAECE8]"
                  }`}
                  title="محادثات المتدربين"
                >
                  <MessageCircle className="h-4 w-4" />
                  {unreadChatCount > 0 && (
                    <span className="absolute -top-1 -end-1 min-w-[16px] h-4 px-1 rounded-full bg-red-600 text-white text-[9px] font-black flex items-center justify-center">
                      {unreadChatCount > 9 ? "9+" : unreadChatCount}
                    </span>
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => setShowNotifsPanel((v) => !v)}
                  className="relative bg-white border border-[#E1E5DF] text-[#14181F] hover:bg-[#EAECE8] p-2 rounded-full cursor-pointer transition-colors"
                  title="الإشعارات والتنبيهات"
                >
                  <Bell className="h-4 w-4" />
                  {unreadNotifsCount > 0 && (
                    <span className="absolute -top-1 -end-1 min-w-[16px] h-4 px-1 rounded-full bg-red-600 text-white text-[9px] font-black flex items-center justify-center">
                      {unreadNotifsCount > 9 ? "9+" : unreadNotifsCount}
                    </span>
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => {
                    clearStoredAuth();
                    window.location.href = "/login";
                  }}
                  className="lg:hidden bg-white border border-red-200 text-red-600 hover:bg-red-50 p-2 rounded-full cursor-pointer transition-colors"
                  title="تسجيل الخروج"
                >
                  <LogOut className="h-4 w-4" />
                </button>
              </div>
            </div>
          </header>

          {/* Main Inner Container */}
          <main className="flex-1 px-4 lg:px-6 py-4 max-w-6xl w-full mx-auto space-y-4">
            {/* Notifications Drawer Panel */}
            {showNotifsPanel && (
              <section className="bg-white border border-[#E1E5DF] rounded-2xl p-3.5 space-y-2 shadow-sm text-start">
                <div className="flex items-center justify-between pb-1.5 border-b border-[#E1E5DF]">
                  <span className="text-xs font-bold text-[#14181F] flex items-center gap-1.5">
                    <Bell className="h-3.5 w-3.5 text-[#14181F]" />
                    <span>
                      التنبيهات والإشعارات ({unreadNotifsCount} غير مقروء)
                    </span>
                  </span>
                  {unreadNotifsCount > 0 && (
                    <button
                      type="button"
                      onClick={async () => {
                        await coachNotificationsApi
                          .markAllRead()
                          .catch(() => {});
                        await loadInitialData();
                      }}
                      className="text-[10px] font-bold text-blue-600 hover:underline cursor-pointer"
                    >
                      تحديد الكل كمقروء
                    </button>
                  )}
                </div>
                {notifications.length === 0 ? (
                  <p className="text-[11px] text-[#5B6470] text-center py-3">
                    لا توجد إشعارات حالياً
                  </p>
                ) : (
                  <div className="space-y-1.5 max-h-56 overflow-y-auto">
                    {notifications.slice(0, 15).map((n) => (
                      <div
                        key={n.id}
                        onClick={async () => {
                          if (!n.isRead) {
                            await coachNotificationsApi
                              .markRead(n.id)
                              .catch(() => {});
                            await loadInitialData();
                          }
                        }}
                        className={`p-2.5 rounded-xl border text-[11px] cursor-pointer transition-colors ${
                          n.isRead
                            ? "bg-[#F8FAF6] border-[#E1E5DF] text-[#5B6470]"
                            : n.type === "PT_SUBSCRIPTION_EXPIRED" ||
                              n.type === "SUBSCRIPTION_EXPIRED"
                            ? "bg-amber-50 border-amber-300 text-amber-950"
                            : "bg-white border-[#14181F] text-[#14181F]"
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <b className="font-bold text-[#14181F]">{n.title}</b>
                          {!n.isRead && (
                            <span className="h-2 w-2 rounded-full bg-red-600 shrink-0" />
                          )}
                        </div>
                        <p className="mt-0.5 leading-relaxed">{n.body}</p>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            )}

            {/* Feedback Toasts */}
            {actionSuccess && (
              <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-bold flex items-center gap-2">
                <CheckCircle className="h-4 w-4 text-emerald-600 shrink-0" />
                <span>{actionSuccess}</span>
              </div>
            )}

            {actionError && (
              <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs font-bold flex items-center gap-2">
                <AlertCircle className="h-4 w-4 text-red-600 shrink-0" />
                <span>{actionError}</span>
              </div>
            )}

            {/* ==================== TAB 1: HOME ==================== */}
            {activeTab === "home" && (
              <CoachHomeDashboard
                summary={dashboardSummary}
                commData={commData}
                commMonth={commMonth}
                commYear={commYear}
                onPrevCommMonth={handlePrevCommMonth}
                onNextCommMonth={handleNextCommMonth}
                trainees={trainees}
                classes={classes}
                sessions={sessions}
                shifts={shifts}
                shiftsLoading={shiftsLoading}
                currentCoachId={currentCoachId}
                activeBreak={activeBreak}
                breakTimer={breakTimer}
                formatTime={formatTime}
                assignments={assignments}
                pastAssignments={pastAssignments}
                showPastAssignments={showPastAssignments}
                onTogglePastAssignments={() =>
                  setShowPastAssignments((v) => !v)
                }
                isAcceptingId={isAcceptingId}
                onAcceptAssignment={handleAcceptAssignment}
                onRejectAssignment={(ass) => setRejectingAssignment(ass)}
                notifications={notifications}
                onMarkNotificationRead={async (id) => {
                  await coachNotificationsApi.markRead(id).catch(() => {});
                  await loadInitialData();
                }}
                onRequestBreak={handleRequestBreak}
                onEndBreak={handleEndBreak}
                onQuickAttendPT={handleQuickCreateAndAttendPTSession}
                onOpenSessionAttendance={(s) => {
                  setSelectedSession(s);
                  setIsAttendanceOpen(true);
                }}
                onNavigateTab={(tab) => setActiveTab(tab)}
                onOpenAiForMember={(memberId) => {
                  setAiMemberId(memberId);
                  setToolsSubTab("ai");
                  setActiveTab("tools");
                }}
                onOpenAssignLibraryForMember={(memberId, memberName, kind) => {
                  setQuickAssignModal({
                    memberId,
                    memberName,
                    initialKind: kind,
                  });
                }}
                onOpenChatForMember={(memberId) => {
                  setChatMemberId(memberId);
                  setActiveTab("chat");
                }}
                onInspectTrainee={handleInspectTraineeByMemberId}
                unreadChatCount={unreadChatCount}
              />
            )}

            {/* ==================== TAB 2: TRAINEES CRM ==================== */}
            {activeTab === "trainees" && (
              <div className="space-y-3 text-start">
                <div className="bg-white border border-[#E1E5DF] rounded-2xl p-4 space-y-3 shadow-xs">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <div>
                      <h3 className="text-sm font-black text-[#14181F]">
                        قائمة المتدربين المخصصين لك
                      </h3>
                      <p className="text-[11px] text-[#5B6470]">
                        متابعة الخطط التدريبية والغذائية، أرقام الـ 1RM، وقياسات
                        InBody
                      </p>
                    </div>
                    <Badge
                      variant="default"
                      className="text-xs font-bold bg-[#14181F] text-[#C6F24E]"
                    >
                      {filteredTrainees.length} / {trainees.length} متدرب
                    </Badge>
                  </div>

                  {/* Search & Smart Filter Chips */}
                  <div className="space-y-2">
                    <div className="relative">
                      <Search className="h-3.5 w-3.5 text-[#5B6470] absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        type="text"
                        value={traineeSearch}
                        onChange={(e) => setTraineeSearch(e.target.value)}
                        placeholder="ابحث باسم المتدرب، الكود، أو رقم الهاتف..."
                        className="w-full pr-9 pl-3 py-2 text-xs bg-[#F6F8F5] border border-[#E1E5DF] rounded-xl focus:outline-none focus:border-[#14181F]"
                      />
                    </div>
                    <div className="flex flex-wrap gap-1.5 text-[11px] font-bold">
                      {[
                        { id: "ALL" as const, label: `الكل (${trainees.length})` },
                        {
                          id: "ATTENTION" as const,
                          label: "يحتاج متابعة",
                        },
                        {
                          id: "NO_WORKOUT" as const,
                          label: `بدون تمرين (${dashboardSummary?.kpis.traineesWithoutWorkoutCount ?? 0})`,
                        },
                        {
                          id: "NO_NUTRITION" as const,
                          label: `بدون تغذية (${dashboardSummary?.kpis.traineesWithoutNutritionCount ?? 0})`,
                        },
                        {
                          id: "EXPIRING" as const,
                          label: "قرب ينتهي / جلسات قليلة",
                        },
                      ].map((f) => (
                        <button
                          key={f.id}
                          type="button"
                          onClick={() => setTraineeFilter(f.id)}
                          className={`px-2.5 py-1 rounded-lg border transition-colors cursor-pointer ${
                            traineeFilter === f.id
                              ? "bg-[#14181F] text-[#C6F24E] border-[#14181F]"
                              : "bg-[#F6F8F5] text-[#5B6470] border-[#E1E5DF] hover:text-[#14181F]"
                          }`}
                        >
                          {f.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Trainees List */}
                  <div className="space-y-2.5">
                    {filteredTrainees.length === 0 ? (
                      <p className="text-xs text-center text-[#5B6470] py-8 bg-[#F8FAF6] rounded-xl border border-dashed border-[#E1E5DF]">
                        {trainees.length === 0
                          ? "لا يوجد متدربون مخصصون لك حالياً"
                          : "لا يوجد متدربون مطابقون لفلتر البحث الحالي"}
                      </p>
                    ) : (
                      filteredTrainees.map((t) => {
                        const isExpanded = selectedTrainee?.id === t.id;
                        const status = traineeStatusByMemberId.get(t.memberId);
                        const sessionsRem =
                          status?.sessionsRemaining ??
                          t.subscription?.sessionsRemaining ??
                          null;
                        const daysRem =
                          status?.daysRemaining ??
                          t.subscription?.daysRemaining ??
                          null;

                        return (
                          <div
                            key={t.id}
                            className={`p-3.5 rounded-2xl border transition-all ${
                              isExpanded
                                ? "bg-white border-[#14181F] shadow-sm"
                                : "bg-[#F8FAF6] border-[#E1E5DF] hover:border-[#14181F]/40"
                            }`}
                          >
                            <div
                              onClick={() => handleSelectTrainee(t)}
                              className="cursor-pointer space-y-2"
                            >
                              <div className="flex items-start justify-between gap-2">
                                <div className="min-w-0">
                                  <p className="text-sm font-black text-[#14181F] truncate">
                                    {t.member?.name || "متدرب"}
                                  </p>
                                  <p className="text-[11px] text-[#5B6470]">
                                    كود: {t.member?.code || "-"} · هاتف:{" "}
                                    {t.member?.phone || "-"}
                                  </p>
                                </div>
                                <div className="flex items-center gap-1.5 shrink-0">
                                  {sessionsRem !== null && (
                                    <Badge
                                      variant={
                                        sessionsRem <= 2
                                          ? "r"
                                          : isExpanded
                                          ? "lime"
                                          : "g"
                                      }
                                    >
                                      {sessionsRem} جلسات
                                    </Badge>
                                  )}
                                </div>
                              </div>

                              {/* Quick Status Pills BEFORE Expanding */}
                              <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-bold">
                                {status?.hasWorkoutPlan ? (
                                  <span className="px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-800 border border-emerald-200 flex items-center gap-1">
                                    <Dumbbell className="h-2.5 w-2.5" />
                                    <span>تمرين ✓</span>
                                  </span>
                                ) : (
                                  <span className="px-2 py-0.5 rounded-md bg-amber-50 text-amber-900 border border-amber-200">
                                    ⚠️ بدون تمرين
                                  </span>
                                )}

                                {status?.hasNutritionPlan ? (
                                  <span className="px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-800 border border-emerald-200 flex items-center gap-1">
                                    <Utensils className="h-2.5 w-2.5" />
                                    <span>تغذية ✓</span>
                                  </span>
                                ) : (
                                  <span className="px-2 py-0.5 rounded-md bg-orange-50 text-orange-900 border border-orange-200">
                                    ⚠️ بدون تغذية
                                  </span>
                                )}

                                {daysRem !== null && (
                                  <span
                                    className={`px-2 py-0.5 rounded-md border ${
                                      daysRem <= 5
                                        ? "bg-rose-50 text-rose-800 border-rose-200"
                                        : "bg-white text-[#5B6470] border-[#E1E5DF]"
                                    }`}
                                  >
                                    متبقي {daysRem} يوم
                                  </span>
                                )}

                                {status?.latestWeight && (
                                  <span className="px-2 py-0.5 rounded-md bg-white text-[#14181F] border border-[#E1E5DF] font-mono">
                                    الوزن: {status.latestWeight} كجم
                                  </span>
                                )}
                              </div>
                            </div>

                            {/* Expanded Trainee Details */}
                            {isExpanded && (
                              <div className="mt-3 pt-3 border-t border-[#E1E5DF] text-xs space-y-3">
                                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px] bg-[#F2F4F1] p-2.5 rounded-xl">
                                  <div>
                                    <span className="text-[#5B6470] block">
                                      الباقة:
                                    </span>
                                    <span className="font-bold">
                                      {t.subscription?.planName ||
                                        status?.planName ||
                                        "متابعة تدريب"}
                                    </span>
                                  </div>
                                  <div>
                                    <span className="text-[#5B6470] block">
                                      الأيام المتبقية:
                                    </span>
                                    <span className="font-bold">
                                      {daysRem !== null ? `${daysRem} يوم` : "—"}
                                    </span>
                                  </div>
                                  <div>
                                    <span className="text-[#5B6470] block">
                                      الجلسات المتبقية:
                                    </span>
                                    <span className="font-bold">
                                      {sessionsRem !== null
                                        ? `${sessionsRem} جلسة`
                                        : "—"}
                                    </span>
                                  </div>
                                  <div>
                                    <span className="text-[#5B6470] block">
                                      آخر تمرين مسجل:
                                    </span>
                                    <span className="font-bold">
                                      {status?.lastWorkoutAt
                                        ? new Date(
                                            status.lastWorkoutAt
                                          ).toLocaleDateString("ar-EG")
                                        : "لم يسجل بعد"}
                                    </span>
                                  </div>
                                </div>

                                {/* Fitness & Health Profile Card */}
                                <div className="bg-[#F8FAF6] border border-[#E1E5DF] rounded-xl p-3 text-xs space-y-2 text-start">
                                  <div className="flex items-center justify-between pb-1.5 border-b border-[#E1E5DF]">
                                    <span className="font-bold text-[#14181F]">
                                      الملف البدني والصحي للمتدرب
                                    </span>
                                    {traineeProfile?.createdAt && (
                                      <span className="text-[10px] text-[#5B6470]">
                                        مسجل منذ:{" "}
                                        {new Date(
                                          traineeProfile.createdAt
                                        ).toLocaleDateString("ar-EG")}
                                      </span>
                                    )}
                                  </div>

                                  {traineeProfile &&
                                  (traineeProfile.goals ||
                                    traineeProfile.previousGymExperience ||
                                    traineeProfile.medicalConditions ||
                                    traineeProfile.injuries ||
                                    traineeProfile.notes) ? (
                                    <div className="space-y-1.5 text-[11px]">
                                      {traineeProfile.goals && (
                                        <p className="text-[#14181F]">
                                          <strong className="text-[#5B6470]">
                                            الهدف الرئيسي:{" "}
                                          </strong>
                                          {traineeProfile.goals}
                                        </p>
                                      )}
                                      {traineeProfile.previousGymExperience && (
                                        <p className="text-[#14181F]">
                                          <strong className="text-[#5B6470]">
                                            الخبرة السابقة:{" "}
                                          </strong>
                                          {traineeProfile.previousGymExperience}
                                        </p>
                                      )}
                                      {traineeProfile.medicalConditions && (
                                        <p className="text-amber-800 bg-amber-50 p-1.5 rounded-lg border border-amber-200">
                                          <strong>حالة صحية / موانع: </strong>
                                          {traineeProfile.medicalConditions}
                                        </p>
                                      )}
                                      {traineeProfile.injuries && (
                                        <p className="text-red-800 bg-red-50 p-1.5 rounded-lg border border-red-200">
                                          <strong>إصابات وآلام سابقة: </strong>
                                          {traineeProfile.injuries}
                                        </p>
                                      )}
                                      {traineeProfile.notes && (
                                        <p className="text-[#5B6470]">
                                          <strong>توجيهات وملاحظات: </strong>
                                          {traineeProfile.notes}
                                        </p>
                                      )}
                                    </div>
                                  ) : (
                                    <p className="text-[11px] text-[#5B6470] py-1 text-center">
                                      لم يتم تسجيل تفاصيل إضافية في الملف البدني
                                      للعضو بعد
                                    </p>
                                  )}
                                </div>

                                {/* Workout Plan, Nutrition Plan, Library Assign & 1RM Progress */}
                                <TraineeTrainingProgressCard
                                  overview={traineeOverview}
                                  loading={traineeOverviewLoading}
                                  onOpenAiBuilder={() => {
                                    setAiMemberId(t.memberId);
                                    setToolsSubTab("ai");
                                    setActiveTab("tools");
                                  }}
                                  onOpenAssignLibrary={(kind) => {
                                    setQuickAssignModal({
                                      memberId: t.memberId,
                                      memberName: t.member?.name || "المتدرب",
                                      initialKind: kind,
                                    });
                                  }}
                                  onTemplateSaved={(msg) => {
                                    showFeedback(msg);
                                    loadInitialData();
                                  }}
                                />

                                {/* InBody Trend & Metrics */}
                                <InBodyTrendChart
                                  assessments={traineeAssessments}
                                  onOpenAddModal={() =>
                                    setIsAddAssessmentOpen(true)
                                  }
                                />

                                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      handleQuickCreateAndAttendPTSession(t)
                                    }
                                    className="py-2 px-3 bg-[#14181F] text-[#C6F24E] font-bold rounded-xl hover:bg-black transition-colors cursor-pointer"
                                  >
                                    بدء جلسة وحضور
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setQuickAssignModal({
                                        memberId: t.memberId,
                                        memberName: t.member?.name || "المتدرب",
                                        initialKind: "workout",
                                      })
                                    }
                                    className="py-2 px-3 bg-[#C6F24E] text-[#14181F] font-black rounded-xl hover:bg-[#b5e03e] transition-colors flex items-center justify-center gap-1 cursor-pointer"
                                  >
                                    <BookMarked className="h-3.5 w-3.5" />
                                    <span>إسناد من مكتبتي</span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setAiMemberId(t.memberId);
                                      setToolsSubTab("ai");
                                      setActiveTab("tools");
                                    }}
                                    className="py-2 px-3 bg-amber-50 border border-amber-200 text-amber-900 font-bold rounded-xl hover:bg-amber-100 transition-colors flex items-center justify-center gap-1 cursor-pointer"
                                  >
                                    <Sparkles className="h-3.5 w-3.5" />
                                    <span>خطة بالـ AI</span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setChatMemberId(t.memberId);
                                      setActiveTab("chat");
                                    }}
                                    className="py-2 px-3 bg-white border border-[#14181F] text-[#14181F] font-bold rounded-xl hover:bg-[#F2F4F1] transition-colors flex items-center justify-center gap-1 cursor-pointer"
                                  >
                                    <MessageCircle className="h-3.5 w-3.5" />
                                    <span>مراسلة</span>
                                  </button>
                                </div>
                              </div>
                            )}
                          </div>
                        );
                      })
                    )}
                  </div>
                </div>
              </div>
            )}

            {/* ==================== TAB: SAVED PLANS LIBRARY ==================== */}
            {activeTab === "library" && (
              <SavedPlansLibrary
                trainees={trainees}
                preselectedMemberId={aiMemberId}
                onAssigned={(msg) => {
                  showFeedback(msg);
                  loadInitialData();
                  refreshSelectedTraineeOverview();
                }}
                onOpenAiWithPrompt={({ memberId }) => {
                  if (memberId !== undefined) setAiMemberId(memberId);
                  setToolsSubTab("ai");
                  setActiveTab("tools");
                }}
              />
            )}

            {/* ==================== TAB: TOOLS (AI CHAT + LIBRARY + BMR + MACROS) ==================== */}
            {activeTab === "tools" && (
              <CoachToolsHub
                trainees={trainees}
                initialMemberId={aiMemberId}
                initialSubTool={toolsSubTab}
                onPlanSaved={(msg) => {
                  showFeedback(msg);
                  loadInitialData();
                  refreshSelectedTraineeOverview();
                }}
              />
            )}

            {/* ==================== TAB: COACH CHAT ==================== */}
            {activeTab === "chat" && (
              <CoachChatPanel
                initialMemberId={chatMemberId}
                onInitialMemberHandled={() => setChatMemberId(null)}
                onUnreadChange={(c) => setUnreadChatCount(c)}
              />
            )}

            {/* ==================== TAB: CLASSES & SESSIONS ==================== */}
            {activeTab === "classes" && (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 text-start">
                {/* Scheduled Coach Sessions */}
                <div className="bg-white border border-[#E1E5DF] rounded-2xl p-4 space-y-3 shadow-xs">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-black text-[#14181F] flex items-center gap-1.5">
                      <Dumbbell className="w-4 h-4 text-[#14181F]" />
                      <span>جلسات اليوم وسجل الحضور (PT)</span>
                    </h3>
                    <Badge variant="lime">{sessions.length} جلسة</Badge>
                  </div>

                  <div className="space-y-2">
                    {sessions.length === 0 ? (
                      <div className="text-center py-8 text-xs text-[#5B6470] bg-[#F8FAF6] rounded-xl border border-dashed border-[#E1E5DF]">
                        لا توجد جلسات مجدولة مسجلة لك اليوم. يمكنك بدء جلسة
                        وتسجيل الحضور مباشرة من «متدربيني» أو «الرئيسية».
                      </div>
                    ) : (
                      sessions.map((s) => (
                        <div
                          key={s.id}
                          className="p-3 bg-[#F9FAF8] rounded-xl border border-[#E1E5DF] flex items-center justify-between text-xs gap-2"
                        >
                          <div>
                            <div className="flex items-center gap-2">
                              <span className="font-bold text-[#14181F]">
                                {s.type === "PRIVATE"
                                  ? "جلسة خاصة (PT)"
                                  : "حصة تدريب جماعي"}
                              </span>
                              <Badge
                                variant={
                                  s.status === "COMPLETED"
                                    ? "g"
                                    : s.status === "NO_SHOW"
                                    ? "w"
                                    : s.status === "CANCELLED"
                                    ? "r"
                                    : "default"
                                }
                              >
                                {s.status === "SCHEDULED"
                                  ? "مجدولة"
                                  : s.status === "COMPLETED"
                                  ? "مكتملة"
                                  : s.status === "NO_SHOW"
                                  ? "غياب (No-Show)"
                                  : "ملغية"}
                              </Badge>
                            </div>
                            <p className="text-[11px] text-[#5B6470] mt-1 font-mono">
                              {new Date(s.startTime).toLocaleTimeString(
                                "ar-EG",
                                {
                                  hour: "2-digit",
                                  minute: "2-digit",
                                }
                              )}
                              {" - "}
                              {new Date(s.endTime).toLocaleTimeString("ar-EG", {
                                hour: "2-digit",
                                minute: "2-digit",
                              })}
                              {" · "}
                              {s.participants.length} مشتركين
                            </p>
                          </div>

                          {s.status === "SCHEDULED" && (
                            <Button
                              variant="lime"
                              size="sm"
                              onClick={() => {
                                setSelectedSession(s);
                                setIsAttendanceOpen(true);
                              }}
                              className="font-bold text-xs shrink-0"
                            >
                              تسجيل الحضور
                            </Button>
                          )}
                        </div>
                      ))
                    )}
                  </div>
                </div>

                {/* Group Fitness Classes (Real data only, zero hardcoded fakes) */}
                <div className="bg-white border border-[#E1E5DF] rounded-2xl p-4 space-y-3 shadow-xs">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-black text-[#14181F] flex items-center gap-1.5">
                      <Calendar className="w-4 h-4 text-[#5B6470]" />
                      <span>حصص اللياقة الجماعية اليوم</span>
                    </h3>
                    <Badge variant="default">{classes.length} حصة</Badge>
                  </div>
                  <div className="space-y-2">
                    {classes.length === 0 ? (
                      <div className="text-center py-8 text-xs text-[#5B6470] bg-[#F8FAF6] rounded-xl border border-dashed border-[#E1E5DF]">
                        لا توجد حصص جماعية مجدولة اليوم في جدول الجيم.
                      </div>
                    ) : (
                      classes.map((cls) => (
                        <div
                          key={cls.id}
                          className="p-3 bg-[#F8FAF6] rounded-xl border border-[#E1E5DF]"
                        >
                          <div className="flex items-center justify-between">
                            <span className="text-xs font-black text-[#14181F]">
                              {cls.name ||
                                cls.classTemplate?.name ||
                                "حصة جماعية"}
                            </span>
                            <Badge variant="lime" className="font-mono">
                              {cls.effectiveStartTime || cls.startTime}
                            </Badge>
                          </div>
                          <p className="text-[11px] text-[#5B6470] mt-1">
                            {cls.coachName ? `المدرب: ${cls.coachName} · ` : ""}
                            {cls.enrolledMembersCount !== undefined
                              ? `${cls.enrolledMembersCount} مشترك · `
                              : ""}
                            الحالة: {cls.status || "مجدولة"}
                          </p>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              </div>
            )}

            {/* ==================== TAB: BREAKS & SHIFTS ==================== */}
            {activeTab === "breaks" && (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-start text-start">
                <div className="bg-white border border-[#E1E5DF] rounded-2xl p-4 space-y-3 shadow-xs">
                  <h3 className="text-sm font-black text-[#14181F] flex items-center gap-1.5">
                    <Coffee className="h-4 w-4 text-[#D97706]" />
                    <span>إدارة الاستراحات اليومية</span>
                  </h3>

                  {activeBreak ? (
                    <div className="p-3 bg-[#FFF9E6] border border-[#D97706] rounded-xl text-xs space-y-2">
                      <div className="flex items-center justify-between font-bold text-[#D97706]">
                        <span>
                          الحالة:{" "}
                          {activeBreak.status === "ACTIVE"
                            ? "في استراحة حالياً"
                            : "طلب الاستراحة معلق"}
                        </span>
                        {activeBreak.status === "ACTIVE" && (
                          <span className="font-mono text-sm">
                            {formatTime(breakTimer)}
                          </span>
                        )}
                      </div>
                      {activeBreak.status === "ACTIVE" && (
                        <Button
                          onClick={handleEndBreak}
                          variant="default"
                          className="w-full font-bold"
                        >
                          إنهاء الاستراحة والعودة للعمل
                        </Button>
                      )}
                    </div>
                  ) : (
                    <div className="space-y-2">
                      <div>
                        <label className="text-[11px] text-[#5B6470] block mb-1">
                          سبب الاستراحة
                        </label>
                        <input
                          type="text"
                          value={breakReasonInput}
                          onChange={(e) => setBreakReasonInput(e.target.value)}
                          placeholder="سبب الاستراحة..."
                          className="w-full px-3 py-2 bg-[#F2F4F1] border border-[#E1E5DF] rounded-xl text-xs focus:outline-none focus:border-[#14181F]"
                        />
                      </div>
                      <button
                        type="button"
                        onClick={handleRequestBreak}
                        className="w-full bg-[#14181F] text-[#C6F24E] font-bold text-xs p-3 rounded-xl hover:bg-black transition-colors cursor-pointer"
                      >
                        طلب استراحة (20 دقيقة)
                      </button>
                    </div>
                  )}

                  <div className="text-[11px] text-[#5B6470] leading-relaxed bg-[#F2F4F1] p-2.5 rounded-xl">
                    <b>قواعد الاستراحة:</b> حد أقصى{" "}
                    {dashboardSummary?.kpis.dailyBreakLimit ?? 2} استراحة
                    يومياً، ولا يمكن خروج مدربين في نفس الوقت. (المستخدم اليوم:{" "}
                    {dashboardSummary?.kpis.breaksUsedToday ?? 0})
                  </div>
                </div>

                <WeeklyShiftsCard
                  shifts={shifts}
                  isLoading={shiftsLoading}
                  currentCoachId={currentCoachId}
                  defaultExpanded={true}
                />
              </div>
            )}

            {/* ==================== TAB: COMMISSION ==================== */}
            {activeTab === "commission" && (
              <div className="max-w-3xl mx-auto space-y-3 text-start">
                <section className="bg-white border border-[#E1E5DF] rounded-2xl p-4 space-y-4 shadow-xs">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-black text-[#14181F]">
                      حسابات العمولة والتارجت
                    </h3>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={handlePrevCommMonth}
                        className="p-1.5 hover:bg-[#F2F4F1] rounded-lg cursor-pointer"
                        title="الشهر السابق"
                      >
                        <ChevronRight className="h-4 w-4" />
                      </button>
                      <span className="text-xs font-bold px-2">
                        شهر {commMonth} / {commYear}
                      </span>
                      <button
                        type="button"
                        onClick={handleNextCommMonth}
                        className="p-1.5 hover:bg-[#F2F4F1] rounded-lg cursor-pointer"
                        title="الشهر التالي"
                      >
                        <ChevronLeft className="h-4 w-4" />
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 text-center text-xs">
                    <div className="p-3 bg-[#F2F4F1] rounded-xl">
                      <span className="text-[11px] text-[#5B6470] block">
                        الراتب الأساسي
                      </span>
                      <b className="text-sm font-black text-[#14181F] tabular-nums">
                        {baseSalary.toLocaleString()} ج.م
                      </b>
                    </div>
                    <div className="p-3 bg-[#F8FAF6] border border-[#E1E5DF] rounded-xl">
                      <span className="text-[10px] text-[#5B6470] block font-semibold">
                        عمولة PT ({tierPercent}%)
                      </span>
                      <b className="text-sm font-black text-[#14181F] tabular-nums">
                        {ptCommissionAmount.toLocaleString()} ج.م
                      </b>
                    </div>
                    <div className="p-3 bg-amber-50/70 border border-amber-200 rounded-xl">
                      <span className="text-[10px] text-amber-900 block font-bold">
                        عمولة الكلاسيس ({classCommissionPercent}%)
                      </span>
                      <b className="text-sm font-black text-amber-950 tabular-nums">
                        {classCommissionAmount.toLocaleString()} ج.م
                      </b>
                      <span className="text-[9px] text-amber-800 block">
                        {classSubscribersCount} مشترك
                      </span>
                    </div>
                    <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-xl">
                      <span className="text-[11px] text-emerald-900 block font-bold">
                        المكافآت (+)
                      </span>
                      <b className="text-sm font-black text-emerald-700 tabular-nums">
                        +{bonusesTotal.toLocaleString()} ج.م
                      </b>
                    </div>
                    <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl">
                      <span className="text-[11px] text-rose-900 block font-bold">
                        الخصومات (-)
                      </span>
                      <b className="text-sm font-black text-rose-700 tabular-nums">
                        {deductionsTotal > 0
                          ? `-${deductionsTotal.toLocaleString()}`
                          : "0"}{" "}
                        ج.م
                      </b>
                    </div>
                    <div className="p-3 bg-[#C6F24E]/30 border-2 border-[#C6F24E] rounded-xl">
                      <span className="text-[11px] text-[#14181F] block font-black">
                        صافي الدخل المتوقع
                      </span>
                      <b className="text-base font-black text-[#14181F] tabular-nums">
                        {netExpectedIncome.toLocaleString()} ج.م
                      </b>
                    </div>
                  </div>

                  {/* Bonuses, Deductions & Payroll Adjustments List */}
                  <div className="pt-2 border-t border-[#E1E5DF] space-y-2">
                    <div className="flex items-center justify-between">
                      <h4 className="text-xs font-black text-[#14181F]">
                        المكافآت والخصومات والتسويات ({payrollAdjustments.length})
                      </h4>
                      {commData?.payrollStatus && (
                        <Badge
                          variant={
                            commData.payrollStatus === "CLOSED" ? "g" : "w"
                          }
                          className="text-[10px]"
                        >
                          {commData.payrollStatus === "CLOSED"
                            ? "كشف رواتب معتمد"
                            : "كشف رواتب جاري"}
                        </Badge>
                      )}
                    </div>
                    {payrollAdjustments.length === 0 ? (
                      <p className="text-[11px] text-[#5B6470] bg-[#F8FAF6] border border-dashed border-[#E1E5DF] rounded-xl py-3 text-center">
                        لا توجد مكافآت أو خصومات مسجلة لك في شهر {commMonth} حتى
                        الآن.
                      </p>
                    ) : (
                      <div className="space-y-1.5">
                        {payrollAdjustments.map((adj) => {
                          const isBonus = adj.kind === "BONUS";
                          const isDeduction = adj.kind === "DEDUCTION";
                          return (
                            <div
                              key={adj.id}
                              className={`p-3 rounded-xl border flex items-center justify-between gap-2 text-xs ${
                                isBonus
                                  ? "bg-emerald-50/70 border-emerald-200"
                                  : isDeduction
                                  ? "bg-rose-50/70 border-rose-200"
                                  : "bg-[#F8FAF6] border-[#E1E5DF]"
                              }`}
                            >
                              <div className="min-w-0">
                                <div className="flex items-center gap-1.5">
                                  <span
                                    className={`px-2 py-0.5 rounded-md text-[10px] font-black ${
                                      isBonus
                                        ? "bg-emerald-600 text-white"
                                        : isDeduction
                                        ? "bg-rose-600 text-white"
                                        : "bg-[#14181F] text-[#C6F24E]"
                                    }`}
                                  >
                                    {isBonus
                                      ? "🎁 مكافأة"
                                      : isDeduction
                                      ? "⚠️ خصم"
                                      : "تسوية"}
                                  </span>
                                  <span className="font-bold text-[#14181F] truncate">
                                    {adj.description ||
                                      (isBonus
                                        ? "مكافأة أداء"
                                        : isDeduction
                                        ? "خصم إداري"
                                        : "تسوية مالية")}
                                  </span>
                                </div>
                              </div>
                              <b
                                className={`font-mono font-black shrink-0 ${
                                  adj.amount >= 0
                                    ? "text-emerald-700"
                                    : "text-rose-700"
                                }`}
                              >
                                {adj.amount >= 0 ? "+" : ""}
                                {adj.amount.toLocaleString()} ج.م
                              </b>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  {nextTier && (
                    <div className="p-3 bg-[#F2F4F1] rounded-xl text-xs space-y-1.5">
                      <div className="flex justify-between font-bold text-[#14181F]">
                        <span>الشريحة التالية (PT): {nextTier.percent}%</span>
                        <span className="text-[#5B6470]">
                          متبقي {nextTier.neededRevenue.toLocaleString()} ج.م
                        </span>
                      </div>
                      <div className="h-2 rounded-full bg-[#E1E5DF] overflow-hidden">
                        <div
                          className="h-full bg-[#14181F] rounded-full"
                          style={{
                            width: `${Math.min(
                              100,
                              Math.round(
                                (collectedRevenue /
                                  Math.max(1, nextTier.minRevenue)) *
                                  100
                              )
                            )}%`,
                          }}
                        />
                      </div>
                    </div>
                  )}

                  {commData?.entries && commData.entries.length > 0 && (
                    <div className="pt-2 border-t border-[#E1E5DF] space-y-2">
                      <h4 className="text-xs font-bold text-[#5B6470]">
                        تفاصيل عمولات الشهر ({commData.entries.length})
                      </h4>
                      <div className="space-y-1.5 max-h-80 overflow-y-auto">
                        {commData.entries.map((entry) => {
                          const isClass = entry.entryKind === "CLASS";
                          return (
                            <div
                              key={entry.id}
                              className="p-2.5 rounded-xl bg-[#F8FAF6] border border-[#E1E5DF] flex items-center justify-between gap-2 text-xs"
                            >
                              <div className="min-w-0">
                                <div className="flex items-center gap-1.5">
                                  <Badge
                                    variant={isClass ? "w" : "default"}
                                    className="text-[9px]"
                                  >
                                    {isClass
                                      ? `كلاس ${entry.appliedPercent ?? classCommissionPercent}%`
                                      : `PT ${entry.appliedPercent ?? tierPercent}%`}
                                  </Badge>
                                  <span className="font-bold text-[#14181F] truncate">
                                    {entry.member?.name || "مشترك"}
                                  </span>
                                </div>
                                <p className="text-[10px] text-[#5B6470] truncate mt-0.5">
                                  {entry.className
                                    ? `${entry.className} · `
                                    : ""}
                                  {entry.plan?.name || ""}
                                </p>
                              </div>
                              <div className="text-end shrink-0">
                                <b className="text-emerald-700 font-black block">
                                  {(
                                    entry.estimatedCommission ?? 0
                                  ).toLocaleString()}{" "}
                                  ج.م
                                </b>
                                <span className="text-[9px] text-[#5B6470]">
                                  من {entry.allocatedBase.toLocaleString()} ج.م
                                </span>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}
                  {/* Coach Performance Scorecard & Client Reviews */}
                  {coachReviewsData && (
                    <div className="pt-3 border-t border-[#E1E5DF] space-y-3">
                      <div className="flex items-center justify-between gap-2">
                        <h4 className="text-xs font-black text-[#14181F]">
                          تقييم أدائك ومراجعات المتدربين ({coachReviewsData.totalReviews || 0})
                        </h4>
                        {coachReviewsData.monthlyScorecard && (
                          <Badge variant="lime" className="text-[10px] font-black">
                            تقييمك الشهري: {coachReviewsData.monthlyScorecard.totalScore}/100 (
                            {coachReviewsData.monthlyScorecard.grade})
                          </Badge>
                        )}
                      </div>

                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center text-xs">
                        <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-200">
                          <span className="text-[10px] text-amber-800 block font-bold">
                            متوسط تقييم المتدربين
                          </span>
                          <b className="text-sm font-black text-amber-950 font-mono">
                            {coachReviewsData.avgRating ? `${coachReviewsData.avgRating}/5 ⭐` : "—"}
                          </b>
                        </div>
                        <div className="p-2.5 rounded-xl bg-[#F8FAF6] border border-[#E1E5DF]">
                          <span className="text-[10px] text-[#5B6470] block font-bold">
                            نقاط المراجعات
                          </span>
                          <b className="text-sm font-black text-[#14181F] font-mono">
                            {coachReviewsData.monthlyScorecard?.reviewsScore ?? "—"}/40
                          </b>
                        </div>
                        <div className="p-2.5 rounded-xl bg-[#F8FAF6] border border-[#E1E5DF]">
                          <span className="text-[10px] text-[#5B6470] block font-bold">
                            نقاط المبيعات
                          </span>
                          <b className="text-sm font-black text-[#14181F] font-mono">
                            {coachReviewsData.monthlyScorecard?.salesScore ?? "—"}/35
                          </b>
                        </div>
                        <div className="p-2.5 rounded-xl bg-[#F8FAF6] border border-[#E1E5DF]">
                          <span className="text-[10px] text-[#5B6470] block font-bold">
                            نقاط الالتزام
                          </span>
                          <b className="text-sm font-black text-[#14181F] font-mono">
                            {coachReviewsData.monthlyScorecard?.disciplineScore ?? "—"}/25
                          </b>
                        </div>
                      </div>

                      {Array.isArray(coachReviewsData.recentReviews) &&
                      coachReviewsData.recentReviews.length > 0 ? (
                        <div className="space-y-1.5 max-h-64 overflow-y-auto">
                          {coachReviewsData.recentReviews.slice(0, 8).map((r: any) => (
                            <div
                              key={r.id}
                              className="p-2.5 rounded-xl bg-[#F8FAF6] border border-[#E1E5DF] space-y-1 text-xs"
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span className="font-bold text-[#14181F]">
                                  {r.memberName} ·{" "}
                                  <span className="text-[10px] text-[#5B6470] font-normal">
                                    {r.planName}
                                  </span>
                                </span>
                                <span className="font-mono font-black text-amber-600">
                                  {r.overallRating}/5 ⭐
                                </span>
                              </div>
                              {r.comment && (
                                <p className="text-[11px] text-[#5B6470]">«{r.comment}»</p>
                              )}
                            </div>
                          ))}
                        </div>
                      ) : (
                        <p className="text-[11px] text-[#5B6470] bg-[#F8FAF6] border border-dashed border-[#E1E5DF] rounded-xl py-3 text-center">
                          لا توجد مراجعات من المتدربين بعد — تظهر استمارة التقييم تلقائياً بعد أول 7 أيام من اشتراك المتدرب.
                        </p>
                      )}
                    </div>
                  )}
                </section>
              </div>
            )}
          </main>
        </div>

        {/* Mobile Bottom Navigation Bar (< lg) */}
        <nav className="lg:hidden fixed bottom-0 inset-x-0 z-40 grid grid-cols-6 bg-white border-t border-[#E1E5DF] shadow-lg">
          {mobileNavItems.map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`py-2.5 px-1 text-center text-[10px] min-h-[54px] flex flex-col items-center justify-center gap-0.5 transition-colors cursor-pointer ${
                  isActive
                    ? "text-[#14181F] font-black bg-[#C6F24E]/25 border-t-2 border-[#14181F]"
                    : "text-[#5B6470]"
                }`}
              >
                <Icon className="h-4 w-4" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>
      </div>

      {/* Quick Assign Saved Plan Modal */}
      {quickAssignModal && (
        <AssignSavedPlanDialog
          isOpen={true}
          onClose={() => setQuickAssignModal(null)}
          memberId={quickAssignModal.memberId}
          memberName={quickAssignModal.memberName}
          initialKind={quickAssignModal.initialKind}
          onSuccess={(msg) => {
            showFeedback(msg);
            loadInitialData();
            refreshSelectedTraineeOverview();
          }}
          onOpenAiBuilder={() => {
            setAiMemberId(quickAssignModal.memberId);
            setToolsSubTab("ai");
            setActiveTab("tools");
          }}
        />
      )}

      {/* Session Attendance Dialog */}
      <SessionAttendanceDialog
        isOpen={isAttendanceOpen}
        onClose={() => {
          setIsAttendanceOpen(false);
          setSelectedSession(null);
        }}
        session={selectedSession}
        onSuccess={(msg) => {
          showFeedback(msg);
          loadInitialData();
        }}
      />

      {/* Add Assessment Dialog */}
      {selectedTrainee && (
        <AddAssessmentDialog
          isOpen={isAddAssessmentOpen}
          onClose={() => setIsAddAssessmentOpen(false)}
          memberId={selectedTrainee.memberId}
          memberName={selectedTrainee.member?.name || "المتدرب"}
          onSuccess={refreshTraineeAssessments}
        />
      )}

      {/* Reject Assignment Modal */}
      <RejectAssignmentDialog
        isOpen={!!rejectingAssignment}
        onClose={() => setRejectingAssignment(null)}
        assignment={rejectingAssignment}
        onSuccess={(msg) => {
          showFeedback(msg);
          loadInitialData();
        }}
      />
    </div>
  );
}
