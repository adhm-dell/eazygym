"use client";

import { SearchableSelect } from "@gym/ui";
import React, { useState, useEffect, useRef } from "react";
import {
  memberApi,
  getOfflineMember,
  saveOfflineMember,
  clearStoredAuth,
  type StoredOfflineMember,
} from "../../lib/api";
import {
  subscribeMemberRealtime,
  disconnectMemberSocket,
} from "../../lib/realtime";
import { formatMoney } from "../../lib/money";
import { MemberTrainingHub } from "../../components/member-training-hub";
import { MemberChatPanel } from "../../components/member-chat-panel";
import {
  MemberHomeDashboard,
  type MemberTab,
} from "../../components/member-home-dashboard";
import { KashierRenewalDialog } from "../../components/kashier-renewal-dialog";
import { MemberReviewModal } from "../../components/member-review-modal";
import type { MemberDashboardSummary, PendingReviewPrompt } from "@gym/contracts";
import {
  QrCode,
  Calendar,
  Snowflake,
  Wallet,
  Dumbbell,
  CheckCircle2,
  Wifi,
  WifiOff,
  LogOut,
  ChevronDown,
  ChevronUp,
  Sparkles,
  RotateCcw,
  Bell,
  Receipt,
  CreditCard,
  Check,
  MessageCircle,
  RefreshCw,
  Home,
} from "lucide-react";

const FREEZE_DENIAL_MESSAGES: Record<string, string> = {
  FREEZE_NOT_ALLOWED: "التجميد غير متاح لهذه الباقة وفقاً للائحة الاشتراك",
  COUNT_EXHAUSTED:
    "استنفذت الحد الأقصى لعدد مرات التجميد المسموح بها في باقتك",
  DAYS_EXHAUSTED: "استنفذت إجمالي عدد أيام التجميد المتاحة في خطتك",
  PAYMENT_OVERDUE:
    "لا يمكن التجميد لوجود أقساط متأخرة مستحقة، يرجى السداد أولاً",
  INSUFFICIENT_DAYS_REMAINING:
    "أيام التجميد المطلوبة تتجاوز الأيام المتبقية في اشتراكك",
  ALREADY_FROZEN: "الاشتراك مجمد بالفعل حالياً",
};

export default function MemberPortalPage() {
  const [activeTab, setActiveTab] = useState<MemberTab>("home");

  // Core Data State
  const [member, setMember] = useState<any>(null);
  const [subscriptions, setSubscriptions] = useState<any[]>([]);
  const [availablePlans, setAvailablePlans] = useState<any[]>([]);
  const [availableCoaches, setAvailableCoaches] = useState<
    Array<{ id: string; name: string }>
  >([]);
  const [storePlanFilter, setStorePlanFilter] = useState<
    "ALL" | "GYM" | "PT" | "CLASS"
  >("ALL");
  const [invoices, setInvoices] = useState<any[]>([]);
  const [notifications, setNotifications] = useState<any[]>([]);
  const [unreadNotifsCount, setUnreadNotifsCount] = useState<number>(0);
  const [unreadChatCount, setUnreadChatCount] = useState<number>(0);
  const [showNotificationsMenu, setShowNotificationsMenu] =
    useState<boolean>(false);
  const [expandedPaymentSubId, setExpandedPaymentSubId] = useState<
    string | null
  >(null);
  const [wallet, setWallet] = useState<{
    balance: number;
    transactions: any[];
  }>({ balance: 0, transactions: [] });
  const [todayClasses, setTodayClasses] = useState<any[]>([]);
  const [classSchedules, setClassSchedules] = useState<any[]>([]);
  const [trainingOverview, setTrainingOverview] = useState<any>(null);
  const [dashboardSummary, setDashboardSummary] =
    useState<MemberDashboardSummary | null>(null);
  const [pendingReviews, setPendingReviews] = useState<PendingReviewPrompt[]>([]);
  const [isReviewModalOpen, setIsReviewModalOpen] = useState(false);
  const hasAutoOpenedReviewRef = useRef(false);

  const [isOffline, setIsOffline] = useState(false);
  const [freezeDays, setFreezeDays] = useState(7);
  const [freezeReason, setFreezeReason] = useState("ظروف سفر");
  const [freezeLoading, setFreezeLoading] = useState(false);
  const [bookingLoadingId, setBookingLoadingId] = useState<string | null>(null);
  const [togglingAutoRenewId, setTogglingAutoRenewId] = useState<string | null>(
    null
  );
  const [actionMessage, setActionMessage] = useState<{
    text: string;
    isError?: boolean;
  } | null>(null);

  // Kashier Renewal Modal State
  const [kashierModal, setKashierModal] = useState<{
    purpose: "RENEWAL" | "NEW_SUBSCRIPTION" | "INSTALLMENT" | "AI_PLAN";
    subscription?: any | null;
    planId?: string | null;
    initialKindFilter?: "ALL" | "GYM" | "PT" | "CLASS";
    aiSubscription?: any | null;
  } | null>(null);

  // Deep-link ?tab=... support (e.g. returning from Kashier /payment/callback)
  useEffect(() => {
    if (typeof window === "undefined") return;
    const sp = new URLSearchParams(window.location.search);
    const tabParam = sp.get("tab") as MemberTab | null;
    const validTabs: MemberTab[] = [
      "home",
      "program",
      "subscriptions",
      "chat",
      "freeze",
      "wallet",
      "classes",
    ];
    if (tabParam && validTabs.includes(tabParam)) {
      setActiveTab(tabParam);
    }
  }, []);

  const showToast = (text: string, isError = false) => {
    setActionMessage({ text, isError });
    setTimeout(() => setActionMessage(null), 5000);
  };

  function getStatusBadgeText(status: string) {
    if (status === "ACTIVE") return "اشتراكك ساري";
    if (status === "FROZEN") return "اشتراك مجمد";
    if (status === "EXPIRED") return "منتهي";
    if (status === "SUSPENDED_UNPAID") return "موقوف لعدم السداد";
    return status;
  }

  const loadMemberData = async () => {
    try {
      const meRes = await memberApi.getMe().catch(() => null);

      if (!meRes || !meRes.member) {
        const cached = getOfflineMember();
        if (cached) {
          setIsOffline(true);
          setMember(cached);
          return;
        }
      }

      setIsOffline(!navigator.onLine);
      const m = meRes.member;
      setMember(m);

      const [
        subs,
        invs,
        notifsRes,
        chatRes,
        wal,
        classes,
        schedules,
        trainingOv,
        summaryRes,
        plansRes,
        coachesRes,
        reviewsRes,
      ] = await Promise.all([
        memberApi.getSubscriptions().catch(() => []),
        memberApi.getInvoices().catch(() => []),
        memberApi
          .getNotifications()
          .catch(() => ({ items: [], unreadCount: 0 })),
        memberApi
          .listChatConversations()
          .catch(() => ({ items: [], totalUnreadCount: 0 })),
        memberApi
          .getWallet(m.id)
          .catch(() => ({ balance: m.walletBalance || 0, transactions: [] })),
        memberApi.getTodayClasses().catch(() => []),
        memberApi.getClassSchedules().catch(() => []),
        memberApi.getTrainingOverview().catch(() => null),
        memberApi.getDashboardSummary().catch(() => null),
        memberApi.getAvailablePlans().catch(() => []),
        memberApi.getAvailableCoaches().catch(() => []),
        memberApi.getPendingReviews().catch(() => ({ pending: [], submitted: [] })),
      ]);

      setSubscriptions(Array.isArray(subs) ? subs : []);
      setInvoices(Array.isArray(invs) ? invs : []);
      setNotifications(notifsRes?.items || []);
      setUnreadNotifsCount(notifsRes?.unreadCount || 0);
      setUnreadChatCount(chatRes?.totalUnreadCount || 0);
      setWallet(wal);
      setTodayClasses(Array.isArray(classes) ? classes : []);
      setClassSchedules(Array.isArray(schedules) ? schedules : []);
      if (trainingOv) setTrainingOverview(trainingOv);
      if (summaryRes) setDashboardSummary(summaryRes);
      setAvailablePlans(Array.isArray(plansRes) ? plansRes : []);
      setAvailableCoaches(Array.isArray(coachesRes) ? coachesRes : []);
      const pendingList: PendingReviewPrompt[] = Array.isArray(reviewsRes?.pending)
        ? reviewsRes.pending
        : [];
      setPendingReviews(pendingList);
      if (pendingList.length > 0 && !hasAutoOpenedReviewRef.current) {
        hasAutoOpenedReviewRef.current = true;
        setIsReviewModalOpen(true);
      }

      const activeSub =
        (Array.isArray(subs) ? subs : []).find((s) => s.status === "ACTIVE") ||
        (Array.isArray(subs) ? subs : [])[0];
      const offlineSnapshot: StoredOfflineMember = {
        id: m.id,
        name: m.name,
        code: m.code,
        phone: m.phone,
        status: (activeSub?.status as any) || "ACTIVE",
        statusTextAr: getStatusBadgeText(activeSub?.status || "ACTIVE"),
        daysLeft: activeSub?.daysLeft ?? 30,
        primaryPlanName: activeSub?.plan?.name || "اشتراك جيم",
        walletBalance: wal.balance,
        lastUpdated: new Date().toISOString(),
      };
      saveOfflineMember(offlineSnapshot);
    } catch {
      const cached = getOfflineMember();
      if (cached) {
        setIsOffline(true);
        setMember(cached);
      }
    }
  };

  const loadMemberDataRef = useRef<() => Promise<void>>(async () => {});
  const activeTabRef = useRef<MemberTab>("home");

  useEffect(() => {
    activeTabRef.current = activeTab;
  }, [activeTab]);

  loadMemberDataRef.current = loadMemberData;

  useEffect(() => {
    loadMemberData();

    const handleOnline = () => setIsOffline(false);
    const handleOffline = () => setIsOffline(true);
    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);

    const unsubNotif = subscribeMemberRealtime<any>(
      "notification:new",
      (notif) => {
        if (!notif?.id) return;
        setNotifications((prev) => {
          if (prev.some((n) => n.id === notif.id)) return prev;
          return [notif, ...prev].slice(0, 50);
        });
        setUnreadNotifsCount((c) => c + 1);
        showToast(`🔔 ${notif.title}${notif.body ? ` — ${notif.body}` : ""}`);
      }
    );

    const unsubMemberUpdate = subscribeMemberRealtime<any>(
      "member:updated",
      () => {
        loadMemberDataRef.current();
      }
    );

    const unsubChat = subscribeMemberRealtime<{
      conversationId: string;
      message: { senderType: string };
    }>("chat:message", (evt) => {
      if (evt?.message?.senderType === "COACH" && activeTabRef.current !== "chat") {
        setUnreadChatCount((c) => c + 1);
      }
    });

    return () => {
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
      unsubNotif();
      unsubMemberUpdate();
      unsubChat();
    };
  }, []);

  const handleToggleAutoRenew = async (sub: any, enabled: boolean) => {
    setTogglingAutoRenewId(sub.id);
    try {
      const res = await memberApi.toggleAutoRenew(sub.id, {
        enabled,
        planId: sub.planId,
      });
      showToast(
        res?.message ||
          (enabled
            ? "تم تفعيل التجديد التلقائي بنجاح"
            : "تم إيقاف التجديد التلقائي")
      );
      await loadMemberData();
    } catch (e: any) {
      showToast(e?.message || "تعذر تحديث إعداد التجديد التلقائي", true);
    } finally {
      setTogglingAutoRenewId(null);
    }
  };

  const handleFreeze = async (subId: string) => {
    setFreezeLoading(true);
    try {
      await memberApi.freezeSubscription(subId, freezeDays, freezeReason);
      showToast(`تم تجميد اشتراكك بنجاح لمدة ${freezeDays} أيام`);
      await loadMemberData();
    } catch (e: any) {
      const denialCode = e.code || e.message;
      const text =
        FREEZE_DENIAL_MESSAGES[denialCode] ||
        e.message ||
        "تعذر تجميد الاشتراك";
      showToast(text, true);
    } finally {
      setFreezeLoading(false);
    }
  };

  const handleUnfreeze = async (subId: string) => {
    setFreezeLoading(true);
    try {
      await memberApi.unfreezeSubscription(subId);
      showToast("تم فك تجميد الاشتراك وإعادة تفعيله بنجاح!");
      await loadMemberData();
    } catch (e: any) {
      const text =
        e.code === "NOT_FROZEN"
          ? "الاشتراك غير مجمد حالياً"
          : e.message || "تعذر فك التجميد";
      showToast(text, true);
    } finally {
      setFreezeLoading(false);
    }
  };

  const handleBookClass = async (scheduleId: string) => {
    setBookingLoadingId(scheduleId);
    try {
      await memberApi.bookClass(scheduleId);
      showToast("تم تسجيلك في الحصة بنجاح! نراك في الموعد المحدد.");
      await loadMemberData();
    } catch (err: any) {
      showToast(err.message || "تعذر التسجيل في الحصة", true);
    } finally {
      setBookingLoadingId(null);
    }
  };

  const handleCancelBooking = async (scheduleId: string) => {
    if (!confirm("هل أنت متأكد من إلغاء حجزك في هذه الحصة؟")) return;
    setBookingLoadingId(scheduleId);
    try {
      await memberApi.cancelClassBooking(scheduleId);
      showToast("تم إلغاء حجز الحصة بنجاح.");
      await loadMemberData();
    } catch (err: any) {
      showToast(err.message || "تعذر إلغاء الحجز", true);
    } finally {
      setBookingLoadingId(null);
    }
  };

  const isSubUpcoming = (s: any) =>
    Boolean(s?.isUpcoming) ||
    (s?.status === "ACTIVE" &&
      s?.startDate &&
      new Date(s.startDate).getTime() > Date.now());

  function getStatusBadge(status: string, isUpcoming = false) {
    if (isUpcoming) {
      return (
        <span className="px-2.5 py-1 text-[11px] font-bold rounded-lg bg-indigo-100 text-indigo-900 border border-indigo-200">
          🔄 مجدول (تجديد مبكر)
        </span>
      );
    }
    switch (status) {
      case "ACTIVE":
        return (
          <span className="px-2.5 py-1 text-[11px] font-bold rounded-lg bg-[#E3F5EA] text-[#1B7F4B]">
            اشتراكك ساري ✓
          </span>
        );
      case "FROZEN":
        return (
          <span className="px-2.5 py-1 text-[11px] font-bold rounded-lg bg-blue-100 text-blue-800">
            اشتراك مجمد
          </span>
        );
      case "EXPIRED":
        return (
          <span className="px-2.5 py-1 text-[11px] font-bold rounded-lg bg-[#FDE7E4] text-[#B3261E]">
            منتهي - جدّد الآن
          </span>
        );
      case "SUSPENDED_UNPAID":
        return (
          <span className="px-2.5 py-1 text-[11px] font-bold rounded-lg bg-[#FDE7E4] text-[#B3261E]">
            موقوف لعدم السداد
          </span>
        );
      default:
        return (
          <span className="px-2.5 py-1 text-[11px] font-bold rounded-lg bg-[#FFF1D6] text-[#8A5A00]">
            {status}
          </span>
        );
    }
  }

  const primarySub =
    subscriptions.find((s) => s.status === "ACTIVE" && !isSubUpcoming(s)) ||
    subscriptions.find((s) => s.status === "FROZEN") ||
    subscriptions.find((s) => s.status === "ACTIVE") ||
    subscriptions[0] ||
    null;
  const upcomingSubs = subscriptions.filter((s) => isSubUpcoming(s));

  const isAutoRenewEnabledFor = (sub: any) => {
    const found = dashboardSummary?.autoRenew.subscriptions.find(
      (r) => r.subscriptionId === sub.id
    );
    return Boolean(found?.autoRenewEnabled ?? sub.autoRenewEnabled);
  };

  const sidebarItems: Array<{
    id: MemberTab;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    badge?: number;
  }> = [
    { id: "home", label: "الرئيسية والدخول", icon: Home },
    { id: "program", label: "برنامجي وتطوري", icon: Sparkles },
    {
      id: "subscriptions",
      label: "اشتراكاتي والتجديد",
      icon: CreditCard,
      badge: subscriptions.length || undefined,
    },
    {
      id: "chat",
      label: "محادثة الكابتن",
      icon: MessageCircle,
      badge: unreadChatCount || undefined,
    },
    { id: "classes", label: "الحصص الجماعية", icon: Calendar },
    { id: "freeze", label: "تجميد الاشتراك", icon: Snowflake },
    { id: "wallet", label: "المحفظة والمدفوعات", icon: Wallet },
  ];

  const mobileNavItems: Array<{
    id: MemberTab;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
  }> = [
    { id: "home", label: "الرئيسية", icon: QrCode },
    { id: "program", label: "برنامجي", icon: Sparkles },
    { id: "subscriptions", label: "التجديد", icon: CreditCard },
    { id: "classes", label: "الحصص", icon: Calendar },
    { id: "freeze", label: "التجميد", icon: Snowflake },
    { id: "wallet", label: "المحفظة", icon: Wallet },
  ];

  return (
    <div
      className="min-h-screen bg-[#F2F4F1] text-[#14181F] selection:bg-[#C6F24E]"
      dir="rtl"
    >
      <div className="min-h-screen flex flex-col lg:flex-row">
        {/* Desktop Sidebar (lg+) */}
        <aside className="hidden lg:flex lg:w-64 xl:w-72 shrink-0 bg-[#14181F] text-white flex-col justify-between p-4 sticky top-0 h-screen">
          <div className="space-y-5 overflow-y-auto">
            {/* Brand + Member Identity */}
            <div className="space-y-2 pb-4 border-b border-white/10">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-black tracking-wide text-[#C6F24E]">
                  EAZYGYM · MEMBER PRO
                </span>
                {isOffline ? (
                  <span className="text-[10px] bg-amber-500/20 text-amber-300 px-2 py-0.5 rounded-full font-bold flex items-center gap-1">
                    <WifiOff className="h-2.5 w-2.5" />
                    Offline
                  </span>
                ) : (
                  <span className="text-[10px] bg-emerald-500/20 text-emerald-300 px-2 py-0.5 rounded-full font-bold flex items-center gap-1">
                    <Wifi className="h-2.5 w-2.5" />
                    متصل
                  </span>
                )}
              </div>
              <h1 className="text-base font-black text-white leading-snug">
                {member?.name || "العضو"}
              </h1>
              <div className="flex items-center gap-2 text-[11px]">
                <span className="font-mono bg-white/10 text-[#C6F24E] px-2 py-0.5 rounded-md font-bold">
                  #{member?.code || "—"}
                </span>
                {primarySub && (
                  <span className="text-white/75 truncate">
                    {getStatusBadgeText(primarySub.status)}
                  </span>
                )}
              </div>
            </div>

            {/* Sidebar Nav */}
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

          <div className="pt-3 border-t border-white/10">
            <button
              type="button"
              onClick={() => {
                disconnectMemberSocket();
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

        {/* Main Content Column */}
        <div className="flex-1 flex flex-col min-w-0 pb-20 lg:pb-6">
          {/* Top Sticky Header */}
          <header className="sticky top-0 z-30 bg-[#F2F4F1]/95 backdrop-blur-sm border-b border-[#E1E5DF] px-4 lg:px-6 py-3">
            <div className="max-w-6xl mx-auto flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="flex items-center gap-2 lg:hidden">
                  <span className="text-[11px] font-black text-[#14181F]">
                    EazyGym · بوابة الأعضاء
                  </span>
                  {isOffline && (
                    <span className="text-[9px] bg-amber-100 text-amber-800 px-1.5 py-0.5 rounded-full font-bold">
                      Offline
                    </span>
                  )}
                </div>
                <h2 className="text-base sm:text-lg font-black text-[#14181F] truncate">
                  <span className="lg:hidden">{member?.name || "العضو"}</span>
                  <span className="hidden lg:inline">
                    {sidebarItems.find((i) => i.id === activeTab)?.label ||
                      "الرئيسية"}
                  </span>
                </h2>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() =>
                    setKashierModal({
                      purpose: primarySub ? "RENEWAL" : "NEW_SUBSCRIPTION",
                      subscription: primarySub,
                    })
                  }
                  className="hidden sm:flex items-center gap-1.5 bg-[#14181F] hover:bg-black text-[#C6F24E] px-3 py-1.5 rounded-full text-xs font-black cursor-pointer transition-colors"
                >
                  <CreditCard className="h-3.5 w-3.5" />
                  <span>تجديد أونلاين</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setShowNotificationsMenu(false);
                    setActiveTab(activeTab === "chat" ? "home" : "chat");
                  }}
                  className={`relative border p-2 rounded-full cursor-pointer transition-colors ${
                    activeTab === "chat"
                      ? "bg-[#14181F] border-[#14181F] text-[#C6F24E]"
                      : "bg-white border-[#E1E5DF] text-[#14181F] hover:bg-[#EAECE8]"
                  }`}
                  title="محادثة الكابتن"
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
                  onClick={() =>
                    setShowNotificationsMenu(!showNotificationsMenu)
                  }
                  className="relative bg-white border border-[#E1E5DF] text-[#14181F] hover:bg-[#EAECE8] p-2 rounded-full cursor-pointer transition-colors"
                  title="الإشعارات والتنبيهات"
                >
                  <Bell className="h-4 w-4" />
                  {unreadNotifsCount > 0 && (
                    <span className="absolute -top-1 -end-1 min-w-[16px] h-4 px-1 rounded-full bg-red-600 text-white text-[9px] font-black flex items-center justify-center">
                      {unreadNotifsCount}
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

          {/* Main Inner Body */}
          <main className="flex-1 px-4 lg:px-6 py-4 max-w-6xl w-full mx-auto space-y-4">
            {/* Notifications Drawer */}
            {showNotificationsMenu && (
              <section className="bg-white border border-[#E1E5DF] rounded-2xl p-3.5 space-y-2 shadow-sm text-start">
                <div className="flex items-center justify-between border-b border-[#E1E5DF] pb-2">
                  <span className="text-xs font-bold text-[#14181F] flex items-center gap-1.5">
                    <Bell className="h-4 w-4 text-[#14181F]" />
                    <span>إشعارات العضوية ({notifications.length})</span>
                  </span>
                  <button
                    type="button"
                    onClick={async () => {
                      await memberApi.markAllNotificationsRead().catch(() => {});
                      setUnreadNotifsCount(0);
                      setNotifications((prev) =>
                        prev.map((n) => ({ ...n, isRead: true }))
                      );
                    }}
                    className="text-[10px] text-emerald-700 hover:underline font-bold cursor-pointer"
                  >
                    تحديد الكل كمقروء
                  </button>
                </div>

                <div className="space-y-1.5 max-h-60 overflow-y-auto">
                  {notifications.length === 0 ? (
                    <p className="text-center py-4 text-xs text-[#5B6470]">
                      لا توجد إشعارات جديدة حالياً.
                    </p>
                  ) : (
                    notifications.map((n) => (
                      <div
                        key={n.id}
                        className={`p-2.5 rounded-xl border text-xs ${
                          n.isRead
                            ? "bg-[#F9FAF8] border-[#E1E5DF] opacity-75"
                            : "bg-emerald-50/60 border-emerald-200 font-medium"
                        }`}
                      >
                        <div className="flex items-center justify-between mb-0.5">
                          <b className="text-[11px] text-[#14181F]">{n.title}</b>
                          <span className="text-[9px] text-[#5B6470]">
                            {new Date(n.createdAt).toLocaleDateString("ar-EG")}
                          </span>
                        </div>
                        <p className="text-[11px] text-[#5B6470]">{n.body}</p>
                      </div>
                    ))
                  )}
                </div>
              </section>
            )}

            {/* Toast Feedback */}
            {actionMessage && (
              <div
                className={`p-3 rounded-2xl text-xs font-bold flex items-center justify-between shadow-xs ${
                  actionMessage.isError
                    ? "bg-[#FDE7E4] border border-red-200 text-[#B3261E]"
                    : "bg-[#E3F5EA] border border-emerald-200 text-[#1B7F4B]"
                }`}
              >
                <span>{actionMessage.text}</span>
                <button
                  type="button"
                  onClick={() => setActionMessage(null)}
                  className="text-xs font-bold px-1.5 py-0.5 rounded hover:bg-black/10 cursor-pointer"
                >
                  ✕
                </button>
              </div>
            )}

            {/* ==================== TAB 1: INFORMATIVE HOME ==================== */}
            {activeTab === "home" && (
              <MemberHomeDashboard
                member={member}
                primarySub={primarySub}
                subscriptions={subscriptions}
                upcomingSubs={upcomingSubs}
                wallet={wallet}
                todayClasses={todayClasses}
                trainingOverview={trainingOverview}
                summary={dashboardSummary}
                isOffline={isOffline}
                unreadChatCount={unreadChatCount}
                togglingAutoRenewId={togglingAutoRenewId}
                onToggleAutoRenew={handleToggleAutoRenew}
                onOpenKashierCheckout={(opts) => setKashierModal(opts)}
                onNavigateTab={(tab) => setActiveTab(tab)}
                getStatusBadge={getStatusBadge}
                pendingReviews={pendingReviews}
                onOpenReviewModal={() => setIsReviewModalOpen(true)}
              />
            )}

            {/* ==================== TAB 2: MY WORKOUT & NUTRITION PROGRAM ==================== */}
            {activeTab === "program" && (
              <MemberTrainingHub
                onFeedback={(text, isError) => showToast(text, isError)}
                onSubscribePt={() => {
                  const firstPtPlan = availablePlans.find(
                    (p) => p.kind === "PT" && p.isActive !== false
                  );
                  setKashierModal({
                    purpose: "NEW_SUBSCRIPTION",
                    planId: firstPtPlan?.id || null,
                    initialKindFilter: "PT",
                  });
                }}
                onSubscribeAi={(aiSub) =>
                  setKashierModal({
                    purpose: "AI_PLAN",
                    aiSubscription: aiSub || null,
                  })
                }
                onOpenCoachChat={() => setActiveTab("chat")}
                onPlanUpdated={() => {
                  loadMemberData();
                }}
              />
            )}

            {/* ==================== TAB 3: COACH CHAT ==================== */}
            {activeTab === "chat" && (
              <MemberChatPanel
                onUnreadChange={(count) => setUnreadChatCount(count)}
              />
            )}

            {/* ==================== TAB 4: SUBSCRIPTIONS, AUTO-RENEW & KASHIER ONLINE PAY ==================== */}
            {activeTab === "subscriptions" && (
              <div className="space-y-5 text-start">
                {/* Online Renewal Header */}
                <div className="bg-[#14181F] text-white rounded-3xl p-5 flex items-center justify-between gap-4 flex-wrap">
                  <div className="space-y-1">
                    <span className="text-[11px] font-black text-[#C6F24E] flex items-center gap-1.5">
                      <CreditCard className="h-3.5 w-3.5" />
                      <span>الدفع والتجديد الأونلاين عبر Kashier</span>
                    </span>
                    <h2 className="text-lg font-black">
                      اشتراكاتي والتجديد التلقائي
                    </h2>
                    <p className="text-xs text-white/75">
                      جدّد اشتراكك بالفيزا أو الميزة أو المحفظة الإلكترونية، أو
                      فعّل التجديد التلقائي بدون زيارة الاستقبال.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      setKashierModal({
                        purpose: primarySub ? "RENEWAL" : "NEW_SUBSCRIPTION",
                        subscription: primarySub,
                      })
                    }
                    className="px-4 py-2.5 rounded-xl bg-[#C6F24E] hover:bg-[#b5e03e] text-[#14181F] font-black text-xs flex items-center gap-1.5 cursor-pointer shrink-0"
                  >
                    <CreditCard className="h-4 w-4" />
                    <span>
                      {primarySub ? "تجديد الآن عبر Kashier" : "اشتراك جديد"}
                    </span>
                  </button>
                </div>

                {/* Member's Subscriptions Grid */}
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                  {subscriptions.length === 0 ? (
                    <div className="lg:col-span-2 bg-white border border-dashed border-[#E1E5DF] rounded-2xl p-8 text-center text-sm text-[#5B6470]">
                      لا توجد اشتراكات مسجلة بعد — يمكنك اختيار باقة بالأسفل
                      والاشتراك أونلاين فوراً عبر Kashier.
                    </div>
                  ) : (
                    subscriptions.map((s) => {
                      const upcoming = isSubUpcoming(s);
                      const autoRenewOn = isAutoRenewEnabledFor(s);
                      return (
                        <div
                          key={s.id}
                          className="bg-white border border-[#E1E5DF] rounded-2xl p-4 shadow-xs space-y-3 flex flex-col justify-between"
                        >
                          <div className="space-y-3">
                            <div className="flex items-start justify-between gap-2">
                              <div>
                                <b className="text-base font-black text-[#14181F] block">
                                  {s.plan?.name}
                                </b>
                                <span className="text-[11px] text-[#5B6470]">
                                  من{" "}
                                  {new Date(s.startDate).toLocaleDateString(
                                    "ar-EG"
                                  )}{" "}
                                  إلى{" "}
                                  {new Date(s.endDate).toLocaleDateString(
                                    "ar-EG"
                                  )}
                                </span>
                              </div>
                              {getStatusBadge(s.status, upcoming)}
                            </div>

                            <div className="grid grid-cols-2 gap-2 text-xs pt-2 border-t border-[#E1E5DF]">
                              <div className="bg-[#F2F4F1] p-2.5 rounded-xl">
                                <span className="text-[10px] text-[#5B6470] block">
                                  {upcoming
                                    ? "يبدأ تلقائياً بعد:"
                                    : "الأيام المتبقية:"}
                                </span>
                                <b className="text-sm font-mono text-[#14181F]">
                                  {upcoming
                                    ? `${s.startsInDays || Math.max(1, Math.ceil((new Date(s.startDate).getTime() - Date.now()) / 86400000))} يوم`
                                    : `${s.daysLeft} يوم`}
                                </b>
                              </div>
                              <div className="bg-[#F2F4F1] p-2.5 rounded-xl">
                                <span className="text-[10px] text-[#5B6470] block">
                                  رصيد التجميد:
                                </span>
                                <b className="text-sm font-mono text-[#14181F]">
                                  {s.freezeRemainingDays} يوم (
                                  {s.freezeRemainingCount} مرات)
                                </b>
                              </div>
                            </div>

                            {s.totalSessions !== null && (
                              <div className="flex items-center justify-between text-xs bg-emerald-50 text-emerald-900 p-2.5 rounded-xl">
                                <span>جلسات التدريب:</span>
                                <b>
                                  {s.sessionsLeft} متبقية من {s.totalSessions}
                                </b>
                              </div>
                            )}

                            {/* Auto-Renew Toggle Box */}
                            {s.status !== "CANCELLED" && (
                              <div
                                className={`p-3 rounded-xl border flex items-center justify-between gap-2 ${
                                  autoRenewOn
                                    ? "bg-[#C6F24E]/20 border-[#C6F24E]"
                                    : "bg-[#F8FAF6] border-[#E1E5DF]"
                                }`}
                              >
                                <div className="min-w-0">
                                  <span className="text-xs font-black text-[#14181F] flex items-center gap-1.5">
                                    <RefreshCw className="h-3.5 w-3.5 text-emerald-700 shrink-0" />
                                    <span>التجديد التلقائي (Kashier)</span>
                                  </span>
                                  <span className="text-[10px] text-[#5B6470] block">
                                    {autoRenewOn
                                      ? "مفعّل — يتم تجهيز رابط التجديد تلقائياً قبل الانتهاء"
                                      : "اضغط للتفعيل التلقائي قبل انتهاء الاشتراك"}
                                  </span>
                                </div>
                                <button
                                  type="button"
                                  disabled={togglingAutoRenewId === s.id}
                                  onClick={() =>
                                    handleToggleAutoRenew(s, !autoRenewOn)
                                  }
                                  className={`px-3 py-1.5 rounded-lg text-[11px] font-black cursor-pointer shrink-0 ${
                                    autoRenewOn
                                      ? "bg-[#14181F] text-[#C6F24E]"
                                      : "bg-white border border-[#14181F] text-[#14181F] hover:bg-[#14181F] hover:text-white"
                                  }`}
                                >
                                  {togglingAutoRenewId === s.id
                                    ? "..."
                                    : autoRenewOn
                                    ? "مفعّل ✓"
                                    : "تفعيل"}
                                </button>
                              </div>
                            )}

                            {/* Price & Balance */}
                            <div className="flex items-center justify-between text-xs">
                              <span className="text-[#5B6470]">
                                سعر الاشتراك: {formatMoney(s.price)}
                              </span>
                              {s.remaining > 0 ? (
                                <b className="text-[#B3261E]">
                                  متبقي: {formatMoney(s.remaining)}
                                </b>
                              ) : (
                                <b className="text-emerald-700">
                                  مدفوع بالكامل ✓
                                </b>
                              )}
                            </div>

                            {/* Payment History Accordion */}
                            <div className="pt-2 border-t border-[#E1E5DF]">
                              <button
                                type="button"
                                onClick={() =>
                                  setExpandedPaymentSubId(
                                    expandedPaymentSubId === s.id ? null : s.id
                                  )
                                }
                                className="text-xs text-[#5B6470] hover:text-[#14181F] font-bold flex items-center justify-between w-full py-1 cursor-pointer"
                              >
                                <span className="flex items-center gap-1.5">
                                  <Receipt className="h-3.5 w-3.5 text-[#14181F]" />
                                  <span>سجل المدفوعات والأقساط</span>
                                </span>
                                {expandedPaymentSubId === s.id ? (
                                  <ChevronUp className="h-3.5 w-3.5" />
                                ) : (
                                  <ChevronDown className="h-3.5 w-3.5" />
                                )}
                              </button>

                              {expandedPaymentSubId === s.id && (
                                <div className="mt-2 space-y-2 bg-[#F9FAF8] p-2.5 rounded-xl border border-[#E1E5DF] text-xs">
                                  {(() => {
                                    const linkedInvoices = invoices.filter(
                                      (inv) =>
                                        inv.items?.some(
                                          (it: any) => it.planId === s.planId
                                        ) || inv.subscriptionId === s.id
                                    );
                                    const allPayments = linkedInvoices.flatMap(
                                      (inv) =>
                                        (inv.payments || []).map((p: any) => ({
                                          ...p,
                                          invoiceNumber: inv.number,
                                        }))
                                    );

                                    if (allPayments.length === 0) {
                                      return (
                                        <p className="text-[11px] text-[#5B6470] text-center py-2">
                                          إجمالي المسدد:{" "}
                                          {formatMoney(s.price - s.remaining)}
                                        </p>
                                      );
                                    }

                                    return (
                                      <div className="space-y-1.5">
                                        {allPayments.map((p: any) => (
                                          <div
                                            key={p.id}
                                            className="flex items-center justify-between p-2 rounded-lg bg-white border border-[#E1E5DF] text-[11px]"
                                          >
                                            <div>
                                              <span className="font-bold text-[#14181F] block">
                                                {formatMoney(p.amount)}
                                              </span>
                                              <span className="text-[10px] text-[#5B6470]">
                                                {p.reference?.startsWith(
                                                  "KASHIER:"
                                                )
                                                  ? "دفع أونلاين (Kashier)"
                                                  : p.method === "CASH"
                                                  ? "نقداً (Cash)"
                                                  : p.method === "CARD"
                                                  ? "بطاقة بنكية"
                                                  : "إنستاباي (InstaPay)"}{" "}
                                                · فاتورة #{p.invoiceNumber}
                                              </span>
                                            </div>
                                            <span className="font-mono text-[10px] text-[#5B6470]">
                                              {new Date(
                                                p.createdAt
                                              ).toLocaleDateString("ar-EG")}
                                            </span>
                                          </div>
                                        ))}
                                      </div>
                                    );
                                  })()}
                                </div>
                              )}
                            </div>
                          </div>

                          {/* Card Bottom Actions */}
                          <div className="flex items-center gap-2 flex-wrap pt-2 border-t border-[#F0F2EE]">
                            {s.remaining > 0 && (
                              <button
                                type="button"
                                onClick={() =>
                                  setKashierModal({
                                    purpose: "INSTALLMENT",
                                    subscription: s,
                                  })
                                }
                                className="flex-1 py-2 px-3 rounded-xl bg-[#B3261E] hover:bg-red-800 text-white text-xs font-black flex items-center justify-center gap-1.5 cursor-pointer"
                              >
                                <CreditCard className="h-3.5 w-3.5" />
                                <span>سداد القسط أونلاين</span>
                              </button>
                            )}

                            {s.status !== "CANCELLED" && (
                              <button
                                type="button"
                                onClick={() =>
                                  setKashierModal({
                                    purpose: "RENEWAL",
                                    subscription: s,
                                  })
                                }
                                className="flex-1 py-2 px-3 rounded-xl bg-[#C6F24E] hover:bg-[#b5e03e] text-[#14181F] text-xs font-black flex items-center justify-center gap-1.5 cursor-pointer"
                              >
                                <CreditCard className="h-3.5 w-3.5" />
                                <span>تجديد عبر Kashier</span>
                              </button>
                            )}

                            {s.status === "ACTIVE" && !upcoming && (
                              <button
                                type="button"
                                onClick={() => setActiveTab("freeze")}
                                className="py-2 px-3 rounded-xl bg-[#14181F] hover:bg-black text-white text-xs font-bold flex items-center gap-1 cursor-pointer"
                              >
                                <Snowflake className="h-3.5 w-3.5 text-[#C6F24E]" />
                                <span>تجميد</span>
                              </button>
                            )}

                            {s.status === "FROZEN" && (
                              <button
                                type="button"
                                onClick={() => handleUnfreeze(s.id)}
                                disabled={freezeLoading}
                                className="py-2 px-3 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold flex items-center gap-1 cursor-pointer"
                              >
                                <RotateCcw className="h-3.5 w-3.5" />
                                <span>فك التجميد</span>
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>

                {/* Browse & Subscribe to Available Gym Plans Online */}
                {availablePlans.length > 0 && (
                  <section className="bg-white border border-[#E1E5DF] rounded-2xl p-4 space-y-3.5 shadow-xs">
                    <div className="flex items-center justify-between gap-3 flex-wrap">
                      <div>
                        <h3 className="text-sm font-black text-[#14181F]">
                          متجر باقات الجيم (اشتراك جديد · تجديد مبكر · PT · كلاسيس)
                        </h3>
                        <p className="text-[11px] text-[#5B6470]">
                          اختر عضوية جيم إضافية أو تجديد مبكر أو باقة تدريب خاص
                          مع اختيار الكابتن أو كلاسيس جماعية عبر Kashier
                        </p>
                      </div>
                      <div className="flex flex-wrap gap-1 text-[11px] font-bold">
                        {[
                          { id: "ALL" as const, label: "الكل" },
                          { id: "GYM" as const, label: "🏋️ الجيم" },
                          { id: "PT" as const, label: "🔥 برايفت (PT)" },
                          { id: "CLASS" as const, label: "🎯 كلاسيس" },
                        ].map((f) => (
                          <button
                            key={f.id}
                            type="button"
                            onClick={() => setStorePlanFilter(f.id)}
                            className={`px-2.5 py-1 rounded-lg border transition-colors cursor-pointer ${
                              storePlanFilter === f.id
                                ? "bg-[#14181F] text-[#C6F24E] border-[#14181F]"
                                : "bg-[#F6F8F5] text-[#5B6470] border-[#E1E5DF] hover:text-[#14181F]"
                            }`}
                          >
                            {f.label}
                          </button>
                        ))}
                      </div>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                      {availablePlans
                        .filter(
                          (p) =>
                            storePlanFilter === "ALL" ||
                            p.kind === storePlanFilter
                        )
                        .map((p) => {
                          const hasSameKindActive = subscriptions.some(
                            (s) => s.status === "ACTIVE" && s.kind === p.kind
                          );
                          return (
                            <div
                              key={p.id}
                              className="p-3.5 rounded-2xl bg-[#F8FAF6] border border-[#E1E5DF] hover:border-[#14181F]/40 transition-all flex flex-col justify-between gap-3"
                            >
                              <div className="space-y-1">
                                <div className="flex items-start justify-between gap-2">
                                  <b className="text-xs font-black text-[#14181F] leading-snug">
                                    {p.name}
                                  </b>
                                  <span
                                    className={`text-[10px] font-black px-2 py-0.5 rounded-md shrink-0 ${
                                      p.kind === "PT"
                                        ? "bg-[#C6F24E]/35 text-[#14181F]"
                                        : p.kind === "CLASS"
                                        ? "bg-amber-100 text-amber-900"
                                        : "bg-white border border-[#E1E5DF] text-[#5B6470]"
                                    }`}
                                  >
                                    {p.kind === "PT"
                                      ? p.grantsFloorAccess
                                        ? "جيم + PT"
                                        : "برايفت PT"
                                      : p.kind === "CLASS"
                                      ? "كلاسيس"
                                      : "عضوية جيم"}
                                  </span>
                                </div>
                                <p className="text-lg font-black font-mono text-[#14181F]">
                                  {formatMoney(p.price)}
                                </p>
                                <p className="text-[10px] text-[#5B6470]">
                                  المدة: {p.durationDays} يوم
                                  {p.sessions ? ` · ${p.sessions} جلسة` : ""}
                                  {p.freezeMaxTotalDays > 0
                                    ? ` · تجميد ${p.freezeMaxTotalDays} يوم`
                                    : ""}
                                </p>
                              </div>
                              <button
                                type="button"
                                onClick={() =>
                                  setKashierModal({
                                    purpose: hasSameKindActive
                                      ? "RENEWAL"
                                      : "NEW_SUBSCRIPTION",
                                    planId: p.id,
                                  })
                                }
                                className="w-full py-2 rounded-xl bg-[#14181F] hover:bg-black text-[#C6F24E] text-xs font-black cursor-pointer transition-colors"
                              >
                                {hasSameKindActive
                                  ? "تجديد مبكر عبر Kashier"
                                  : "اشترك الآن عبر Kashier"}
                              </button>
                            </div>
                          );
                        })}
                    </div>
                  </section>
                )}

                {/* Kashier Online Payment Orders History */}
                {dashboardSummary?.onlineOrders &&
                  dashboardSummary.onlineOrders.length > 0 && (
                    <section className="bg-white border border-[#E1E5DF] rounded-2xl p-4 space-y-3 shadow-xs">
                      <h3 className="text-sm font-black text-[#14181F] flex items-center gap-1.5">
                        <CreditCard className="h-4 w-4 text-emerald-700" />
                        <span>سجل معاملات الدفع الإلكتروني (Kashier)</span>
                      </h3>
                      <div className="space-y-2">
                        {dashboardSummary.onlineOrders.map((o) => (
                          <div
                            key={o.id}
                            className="p-3 rounded-xl bg-[#F8FAF6] border border-[#E1E5DF] flex items-center justify-between gap-2 flex-wrap text-xs"
                          >
                            <div>
                              <b className="text-[#14181F] block">
                                {o.planName || "تجديد اشتراك"} ·{" "}
                                <span className="font-mono">
                                  {formatMoney(o.amount)}
                                </span>
                              </b>
                              <span className="text-[10px] text-[#5B6470] font-mono">
                                {o.merchantOrderId} ·{" "}
                                {new Date(o.createdAt).toLocaleString("ar-EG")}
                              </span>
                            </div>
                            <div className="flex items-center gap-2">
                              <span
                                className={`px-2 py-0.5 rounded-md text-[10px] font-black ${
                                  o.status === "PAID"
                                    ? "bg-emerald-100 text-emerald-800"
                                    : o.status === "PENDING"
                                    ? "bg-amber-100 text-amber-900"
                                    : "bg-red-100 text-red-700"
                                }`}
                              >
                                {o.status === "PAID"
                                  ? "مدفوع ✓"
                                  : o.status === "PENDING"
                                  ? "قيد الانتظار"
                                  : "فشل / ملغي"}
                              </span>
                              {o.status === "PENDING" && o.checkoutUrl && (
                                <a
                                  href={o.checkoutUrl}
                                  className="px-2.5 py-1 rounded-lg bg-[#14181F] text-[#C6F24E] text-[10px] font-black"
                                >
                                  إكمال الدفع
                                </a>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                    </section>
                  )}
              </div>
            )}

            {/* ==================== TAB 5: FREEZE ==================== */}
            {activeTab === "freeze" && (
              <div className="max-w-2xl mx-auto space-y-4 text-start">
                <div className="flex items-center gap-2.5">
                  <div className="h-9 w-9 rounded-xl bg-blue-100 text-blue-800 flex items-center justify-center font-bold">
                    <Snowflake className="h-5 w-5" />
                  </div>
                  <div>
                    <h2 className="text-base font-black text-[#14181F]">
                      تجميد الاشتراك (Freeze)
                    </h2>
                    <p className="text-xs text-[#5B6470]">
                      وقف الاشتراك مؤقتاً وترحيل تاريخ الانتهاء
                    </p>
                  </div>
                </div>

                {primarySub ? (
                  <div className="bg-white border border-[#E1E5DF] rounded-2xl p-5 shadow-xs space-y-4">
                    <div>
                      <b className="text-sm font-black text-[#14181F] block">
                        {primarySub.plan?.name}
                      </b>
                      <span className="text-xs text-[#5B6470]">
                        الرصيد المتاح: {primarySub.freezeRemainingDays} يوم
                        تجميد (متبقي {primarySub.freezeRemainingCount} مرات)
                      </span>
                    </div>

                    {primarySub.status === "FROZEN" ? (
                      <div className="p-4 bg-blue-50 border border-blue-200 rounded-xl text-blue-900 text-xs space-y-2.5">
                        <div className="flex items-center gap-1.5 font-bold">
                          <Snowflake className="h-4 w-4 text-blue-600" />
                          <span>هذا الاشتراك مجمد حالياً!</span>
                        </div>
                        <p className="text-[11px] opacity-80 leading-relaxed">
                          يمكنك فك التجميد واستئناف الاشتراك في أي وقت. وسيتم
                          ترحيل تاريخ نهاية الاشتراك بقدر الأيام المجمدة.
                        </p>
                        <button
                          type="button"
                          onClick={() => handleUnfreeze(primarySub.id)}
                          disabled={freezeLoading}
                          className="w-full bg-blue-600 hover:bg-blue-700 text-white py-2.5 rounded-xl font-bold text-xs cursor-pointer"
                        >
                          {freezeLoading
                            ? "جاري فك التجميد..."
                            : "فك التجميد واستئناف الاشتراك الآن"}
                        </button>
                      </div>
                    ) : primarySub.remaining > 0 ? (
                      <div className="p-4 bg-[#FDE7E4] border border-red-200 rounded-xl text-[#B3261E] text-xs space-y-2">
                        <b className="block">
                          غير متاح للتجميد (يوجد قسط متأخر)
                        </b>
                        <p className="text-[11px]">
                          يوجد قسط متبقي قدره{" "}
                          {formatMoney(primarySub.remaining)}. يمكنك سداده
                          أونلاين الآن عبر Kashier لتتمكن من التجميد فوراً.
                        </p>
                        <button
                          type="button"
                          onClick={() =>
                            setKashierModal({
                              purpose: "INSTALLMENT",
                              subscription: primarySub,
                            })
                          }
                          className="px-4 py-2 rounded-xl bg-[#B3261E] text-white font-black text-xs cursor-pointer"
                        >
                          سداد القسط أونلاين عبر Kashier
                        </button>
                      </div>
                    ) : primarySub.freezeRemainingDays <= 0 ||
                      primarySub.freezeRemainingCount <= 0 ? (
                      <div className="p-3 bg-[#FFF1D6] border border-amber-200 rounded-xl text-[#8A5A00] text-xs">
                        <b>استنفذت الحد الأقصى لأيام التجميد في خطتك.</b>
                      </div>
                    ) : (
                      <div className="space-y-3 pt-2 border-t border-[#E1E5DF]">
                        <div className="space-y-1.5">
                          <label className="text-xs font-bold text-[#14181F] block">
                            اختر عدد أيام التجميد:
                          </label>
                          <div className="flex items-center gap-2">
                            {[3, 7, 14, 21]
                              .filter((d) => d <= primarySub.freezeRemainingDays)
                              .map((days) => (
                                <button
                                  key={days}
                                  type="button"
                                  onClick={() => setFreezeDays(days)}
                                  className={`flex-1 py-2 rounded-xl text-xs font-bold border transition-all cursor-pointer ${
                                    freezeDays === days
                                      ? "bg-[#14181F] text-[#C6F24E] border-[#14181F]"
                                      : "bg-[#F2F4F1] text-[#14181F] border-[#E1E5DF] hover:bg-white"
                                  }`}
                                >
                                  {days} أيام
                                </button>
                              ))}
                          </div>
                        </div>

                        <div className="space-y-1">
                          <label className="text-xs font-bold text-[#5B6470] block">
                            سبب التجميد:
                          </label>
                          <SearchableSelect
                            value={freezeReason}
                            onChange={(e) => setFreezeReason(e.target.value)}
                            className="w-full bg-[#F2F4F1] border border-[#E1E5DF] rounded-xl p-2.5 text-xs text-[#14181F]"
                          >
                            <option value="ظروف سفر">ظروف سفر</option>
                            <option value="وعكة صحية أو إصابة">
                              وعكة صحية أو إصابة
                            </option>
                            <option value="امتحانات أو دراسة">
                              امتحانات أو دراسة
                            </option>
                            <option value="ظروف عمل">ظروف عمل</option>
                          </SearchableSelect>
                        </div>

                        <button
                          type="button"
                          onClick={() => handleFreeze(primarySub.id)}
                          disabled={freezeLoading}
                          className="w-full bg-[#14181F] text-[#C6F24E] hover:bg-black py-3 rounded-xl font-black text-xs transition-all cursor-pointer flex items-center justify-center gap-1.5 disabled:opacity-50"
                        >
                          <Snowflake className="h-4 w-4" />
                          <span>
                            {freezeLoading
                              ? "جاري المعالجة..."
                              : `تأكيد تجميد الاشتراك لـ ${freezeDays} أيام`}
                          </span>
                        </button>
                      </div>
                    )}

                    {primarySub.freezes && primarySub.freezes.length > 0 && (
                      <div className="pt-3 border-t border-[#E1E5DF] space-y-2">
                        <b className="text-xs font-bold text-[#14181F] block">
                          سجل التجميدات السابقة:
                        </b>
                        <div className="space-y-1.5">
                          {primarySub.freezes.map((f: any) => (
                            <div
                              key={f.id}
                              className="p-2.5 rounded-xl bg-[#F2F4F1] text-xs flex items-center justify-between"
                            >
                              <div>
                                <span className="font-bold text-[#14181F] block">
                                  {f.reason || "تجميد اشتراك"}
                                </span>
                                <span className="text-[10px] text-[#5B6470]">
                                  من{" "}
                                  {new Date(f.startedAt).toLocaleDateString(
                                    "ar-EG"
                                  )}
                                </span>
                              </div>
                              <span className="text-[10px] font-bold text-emerald-700">
                                {f.endedAt ? "مكتمل" : "نشط حالياً"}
                              </span>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="bg-white border border-[#E1E5DF] rounded-2xl p-6 text-center text-sm text-[#5B6470]">
                    لا يوجد اشتراك نشط يمكن تجميده حالياً.
                  </div>
                )}
              </div>
            )}

            {/* ==================== TAB 6: WALLET ==================== */}
            {activeTab === "wallet" && (
              <div className="max-w-3xl mx-auto space-y-4 text-start">
                <div className="bg-[#14181F] text-white rounded-3xl p-5 shadow-sm space-y-3">
                  <div className="flex items-center justify-between text-xs text-[#C9CFD6]">
                    <span>رصيد المحفظة المتاح (E-Wallet)</span>
                    <Wallet className="h-4 w-4 text-[#C6F24E]" />
                  </div>
                  <div className="text-3xl font-mono font-black text-[#C6F24E] leading-none">
                    {formatMoney(wallet.balance)}
                  </div>
                  <p className="text-xs text-[#C9CFD6]">
                    يمكنك استخدام رصيد المحفظة لشراء منتجات البار وتجديد
                    الاشتراكات مباشرة.
                  </p>
                </div>

                <div className="bg-white border border-[#E1E5DF] rounded-2xl p-4 shadow-xs space-y-3">
                  <b className="text-sm font-black text-[#14181F] block">
                    سجل الحركات المالية:
                  </b>
                  {wallet.transactions && wallet.transactions.length > 0 ? (
                    <div className="space-y-2">
                      {wallet.transactions.map((tx: any) => (
                        <div
                          key={tx.id}
                          className="p-3 rounded-xl bg-[#F8FAF6] border border-[#E1E5DF] flex items-center justify-between text-xs"
                        >
                          <div>
                            <b className="text-[#14181F] block">
                              {tx.description || tx.type}
                            </b>
                            <span className="text-[10px] text-[#5B6470]">
                              {new Date(tx.createdAt).toLocaleDateString(
                                "ar-EG"
                              )}
                            </span>
                          </div>
                          <span className="font-mono font-black text-emerald-800">
                            {tx.amount >= 0 ? "+" : ""}
                            {formatMoney(tx.amount)}
                          </span>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="text-xs text-[#5B6470] py-4 text-center">
                      لا توجد حركات مالية مسجلة حتى الآن.
                    </p>
                  )}
                </div>
              </div>
            )}

            {/* ==================== TAB 7: CLASSES ==================== */}
            {activeTab === "classes" && (
              <div className="space-y-4 text-start">
                <div className="flex items-center justify-between">
                  <div>
                    <h2 className="text-base font-black text-[#14181F]">
                      جدول الحصص الأسبوعي
                    </h2>
                    <p className="text-xs text-[#5B6470]">
                      مواعيد حصص اللياقة الجماعية بالصالة وحجز الأماكن
                    </p>
                  </div>
                  <Calendar className="h-5 w-5 text-[#14181F]" />
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {classSchedules.length === 0 ? (
                    <div className="md:col-span-2 bg-white border border-[#E1E5DF] rounded-2xl p-8 text-center text-xs text-[#5B6470]">
                      لا توجد حصص جماعية مجدولة حالياً.
                    </div>
                  ) : (
                    classSchedules.map((cs) => {
                      const daysAr = [
                        "الأحد",
                        "الاثنين",
                        "الثلاثاء",
                        "الأربعاء",
                        "الخميس",
                        "الجمعة",
                        "السبت",
                      ];
                      const hasActiveClassSub = subscriptions.some(
                        (s) => s.kind === "CLASS" && s.status === "ACTIVE"
                      );
                      const isBooked = Boolean(
                        cs.members?.some((m: any) => m.id === member?.id) ||
                          subscriptions.some((s: any) =>
                            s.classSlots?.some(
                              (sl: any) =>
                                sl.classScheduleId === cs.id || sl.id === cs.id
                            )
                          )
                      );
                      const currentCount =
                        cs.registeredCount ?? cs.slots?.length ?? 0;
                      const maxCap = cs.capacity || 20;
                      const isFull = currentCount >= maxCap;

                      return (
                        <div
                          key={cs.id}
                          className={`bg-white border rounded-2xl p-4 shadow-xs space-y-3 transition-all ${
                            isBooked
                              ? "border-emerald-500 bg-emerald-50/20"
                              : "border-[#E1E5DF]"
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="space-y-1">
                              <div className="flex items-center gap-2">
                                <b className="text-sm font-black text-[#14181F] block">
                                  {cs.name}
                                </b>
                                {isBooked && (
                                  <span className="inline-flex items-center gap-1 text-[10px] font-bold bg-emerald-600 text-white px-2 py-0.5 rounded-full">
                                    <Check className="h-3 w-3" />
                                    <span>أنت مسجل</span>
                                  </span>
                                )}
                              </div>
                              <div className="text-[11px] text-[#5B6470] flex items-center gap-2 flex-wrap">
                                <span className="font-bold text-emerald-700">
                                  {daysAr[cs.dayOfWeek] || "يومياً"}
                                </span>
                                <span>·</span>
                                <span className="font-mono">
                                  {cs.startTime} - {cs.endTime}
                                </span>
                                {cs.coach?.name && (
                                  <>
                                    <span>·</span>
                                    <span>كابتن: {cs.coach.name}</span>
                                  </>
                                )}
                              </div>
                            </div>

                            <span
                              className={`text-[10px] font-bold px-2 py-1 rounded-lg shrink-0 ${
                                isFull && !isBooked
                                  ? "bg-red-50 text-red-700 border border-red-200"
                                  : "bg-[#E3F5EA] text-[#1B7F4B]"
                              }`}
                            >
                              {isFull && !isBooked
                                ? "مكتملة العدد"
                                : `سعة ${currentCount} / ${maxCap}`}
                            </span>
                          </div>

                          <div className="pt-2 border-t border-[#E1E5DF]/60">
                            {isBooked ? (
                              <div className="flex items-center justify-between w-full">
                                <span className="text-[11px] text-emerald-800 font-bold flex items-center gap-1">
                                  <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                                  <span>مكانك محجوز في هذه الحصة</span>
                                </span>
                                <button
                                  type="button"
                                  disabled={bookingLoadingId === cs.id}
                                  onClick={() => handleCancelBooking(cs.id)}
                                  className="text-[11px] text-red-600 hover:underline font-bold cursor-pointer"
                                >
                                  {bookingLoadingId === cs.id
                                    ? "جاري الإلغاء..."
                                    : "إلغاء الحجز"}
                                </button>
                              </div>
                            ) : hasActiveClassSub ? (
                              <button
                                type="button"
                                disabled={isFull || bookingLoadingId === cs.id}
                                onClick={() => handleBookClass(cs.id)}
                                className="w-full bg-[#14181F] hover:bg-black disabled:bg-gray-200 disabled:text-gray-400 text-[#C6F24E] py-2 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                              >
                                <Calendar className="h-3.5 w-3.5" />
                                <span>
                                  {bookingLoadingId === cs.id
                                    ? "جاري الحجز..."
                                    : isFull
                                    ? "الحصة مكتملة العدد"
                                    : "حجز الحصة الآن"}
                                </span>
                              </button>
                            ) : (
                              <div className="w-full bg-[#F2F4F1] p-2 rounded-xl text-center">
                                <span className="text-[10px] font-bold text-[#5B6470] block">
                                  يتطلب اشتراك كلاسيس نشط لحجز هذه الحصة
                                </span>
                              </div>
                            )}
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            )}
          </main>
        </div>

        {/* Mobile Bottom Navigation Bar (< lg) */}
        <nav className="lg:hidden fixed bottom-0 inset-x-0 z-40 grid grid-cols-6 bg-[#14181F] text-white p-1.5 border-t border-white/10 shadow-2xl">
          {mobileNavItems.map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`flex flex-col items-center gap-1 py-1.5 px-1 rounded-2xl text-[10px] font-bold transition-all cursor-pointer ${
                  isActive
                    ? "bg-[#262D38] text-[#C6F24E]"
                    : "text-[#C9CFD6] hover:text-white"
                }`}
              >
                <Icon className="h-4 w-4" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>
      </div>

      {/* Kashier Online Renewal / Subscription / Installment / AI Plan Dialog */}
      <KashierRenewalDialog
        isOpen={Boolean(kashierModal)}
        onClose={() => setKashierModal(null)}
        purpose={kashierModal?.purpose || "RENEWAL"}
        subscription={kashierModal?.subscription}
        subscriptions={subscriptions}
        plans={availablePlans}
        coaches={availableCoaches}
        classSchedules={classSchedules}
        initialPlanId={kashierModal?.planId}
        initialKindFilter={kashierModal?.initialKindFilter}
        aiSubscription={
          kashierModal?.aiSubscription ||
          dashboardSummary?.aiSubscription ||
          trainingOverview?.aiSubscription ||
          null
        }
        kashierConfigured={dashboardSummary?.kashier.configured ?? false}
        kashierMode={dashboardSummary?.kashier.mode ?? "test"}
      />
      {/* 7-Day Member Feedback & Review Modal */}
      <MemberReviewModal
        isOpen={isReviewModalOpen}
        prompts={pendingReviews}
        onClose={() => setIsReviewModalOpen(false)}
        onSubmitted={() => {
          setPendingReviews([]);
          showToast("شكراً لمشاركتك! تم استلام تقييمك بنجاح ⭐");
          loadMemberData();
        }}
      />
    </div>
  );
}
