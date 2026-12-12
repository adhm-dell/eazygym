"use client";

import React, {
  useState,
  useEffect,
  useRef,
  useCallback,
  useMemo,
} from "react";
import { useRouter } from "next/navigation";
import { useToast, Button, Chip, Badge, Dialog } from "@gym/ui";
import {
  type AccessLog,
  type ClassScheduleWithDetails,
  type ScanResult,
} from "@gym/contracts";
import { scanApi } from "../../features/scan/api";
import { membersApi } from "../../features/members/api";
import { useShift } from "../../lib/shift-context";
import { http } from "../../lib/api";
import { QuickSubscribeDialog } from "../../features/scan/components/quick-subscribe-dialog";
import { CreateMemberDialog } from "../../features/members/components/create-member-dialog";
import { CollectBalanceDialog } from "../../features/members/components/collect-balance-dialog";
import { ServiceAttendanceDialog } from "../../features/scan/components/service-attendance-dialog";
import { SingleSessionDialog } from "../../features/scan/components/single-session-dialog";
import { CashVoucherDialog } from "../../features/shift/components/cash-voucher-dialog";
import {
  Search,
  Play,
  Square,
  AlertTriangle,
  X,
  CheckCircle2,
  XCircle,
  Lock,
  QrCode,
  Dumbbell,
  Users,
  User,
  Target,
  Clock,
  ArrowRight,
  Sparkles,
  Trash2,
  Calendar,
  UserPlus,
  ArrowDownLeft,
  ArrowUpRight,
  CreditCard,
  Zap,
  Barcode,
  Loader2,
  Ticket,
} from "lucide-react";

// Table of exact Arabic messages & next action mappings per Phase 2 specification
const REASON_CONFIG: Record<
  string,
  {
    message: string;
    actionLabel: string | null;
    actionType:
      | "none"
      | "viewReason"
      | "sellSubscription"
      | "collectPayment"
      | "collectBalance"
      | "unfreeze"
      | "renew"
      | "renewPt"
      | "showStartDate"
      | "sellGymSubscription"
      | "showClassDays"
      | "startClass"
      | "showTimes";
  }
> = {
  ACTIVE: { message: "تفضل بالدخول", actionLabel: null, actionType: "none" },
  DAY_PASS: {
    message: "دخول يومي · سيشن واحدة",
    actionLabel: null,
    actionType: "none",
  },
  MEMBER_NOT_FOUND: {
    message: "العضو غير مسجل في النظام",
    actionLabel: "تسجيل عضو جديد",
    actionType: "sellSubscription",
  },
  BLOCKED: {
    message: "العضو محظور",
    actionLabel: "عرض سبب الحظر",
    actionType: "viewReason",
  },
  NO_SUBSCRIPTION: {
    message: "لا يوجد اشتراك",
    actionLabel: "بيع اشتراك جديد",
    actionType: "sellSubscription",
  },
  PENDING_PAYMENT: {
    message: "لم يتم دفع الحد الأدنى",
    actionLabel: "تحصيل الدفعة المقدمة",
    actionType: "collectPayment",
  },
  PAYMENT_OVERDUE: {
    message: "الاشتراك متوقف لوجود متبقي مستحق",
    actionLabel: "تحصيل المتبقي",
    actionType: "collectBalance",
  },
  FROZEN: {
    message: "الاشتراك مجمّد",
    actionLabel: "إلغاء التجميد",
    actionType: "unfreeze",
  },
  EXPIRED: {
    message: "الاشتراك منتهي",
    actionLabel: "تجديد الاشتراك",
    actionType: "renew",
  },
  PT_EXPIRED: {
    message: "اشتراك البرايفت منتهي",
    actionLabel: "تجديد البرايفت",
    actionType: "renewPt",
  },
  NOT_STARTED: {
    message: "الاشتراك لم يبدأ بعد",
    actionLabel: "عرض موعد البدء",
    actionType: "showStartDate",
  },
  CANCELLED: {
    message: "الاشتراك ملغي",
    actionLabel: "بيع اشتراك جديد",
    actionType: "sellSubscription",
  },
  NO_SESSIONS_LEFT: {
    message: "انتهت الجلسات",
    actionLabel: "تجديد الجلسات",
    actionType: "renew",
  },
  NO_FLOOR_ACCESS: {
    message: "هذا الاشتراك لا يتيح دخول الجيم",
    actionLabel: "ترقية لاشتراك جيم",
    actionType: "sellGymSubscription",
  },
  CLASS_NOT_TODAY: {
    message: "ليس يوم الحصة",
    actionLabel: "عرض مواعيد الحصة",
    actionType: "showClassDays",
  },
  CLASS_NOT_STARTED: {
    message: "الحصة لم تبدأ بعد",
    actionLabel: "بدء الحصة الآن",
    actionType: "startClass",
  },
  CLASS_ENDED: {
    message: "انتهت الحصة",
    actionLabel: "إغلاق",
    actionType: "none",
  },
  CLASS_CANCELLED: {
    message: "الحصة ملغية اليوم",
    actionLabel: "إغلاق",
    actionType: "none",
  },
  CLASS_OUT_OF_TIME: {
    message: "خارج وقت الحصة",
    actionLabel: "عرض المواعيد",
    actionType: "showTimes",
  },
};

export default function ReceptionScanPage() {
  const router = useRouter();
  const { toast } = useToast();
  const {
    shift,
    isOpen: isShiftOpen,
    openShiftModal,
    currentUser,
    isLoading: isShiftLoading,
  } = useShift();

  useEffect(() => {
    if (!isShiftLoading && currentUser?.role === "SUPER_ADMIN") {
      router.replace("/platform");
    }
  }, [currentUser, isShiftLoading, router]);

  // Always focused input ref
  const inputRef = useRef<HTMLInputElement>(null);
  const memberDropdownRef = useRef<HTMLDivElement>(null);
  const searchRequestIdRef = useRef(0);
  const hasLoadedInitialMembersRef = useRef(false);
  const [scanQuery, setScanQuery] = useState("");
  const [isEvaluating, setIsEvaluating] = useState(false);

  // Paginated member search dropdown state (matching POS UX & performance)
  const [dropdownMembers, setDropdownMembers] = useState<any[]>([]);
  const [isLoadingInitialMembers, setIsLoadingInitialMembers] = useState(false);
  const [membersPage, setMembersPage] = useState(1);
  const [membersTotal, setMembersTotal] = useState(0);
  const [hasMoreMembers, setHasMoreMembers] = useState(false);
  const [isLoadingMoreMembers, setIsLoadingMoreMembers] = useState(false);

  const [memberSearchResults, setMemberSearchResults] = useState<any[]>([]);
  const [settledSearchQuery, setSettledSearchQuery] = useState("");
  const [isSearchingMember, setIsSearchingMember] = useState(false);
  const [searchPage, setSearchPage] = useState(1);
  const [searchTotal, setSearchTotal] = useState(0);
  const [hasMoreSearchMembers, setHasMoreSearchMembers] = useState(false);
  const [isLoadingMoreSearch, setIsLoadingMoreSearch] = useState(false);

  const [showMemberDropdown, setShowMemberDropdown] = useState(false);
  const [highlightedIndex, setHighlightedIndex] = useState(-1);

  // Full Screen / Interactive Result Overlay state
  const [activeResult, setActiveResult] = useState<ScanResult | null>(null);
  const [zoomedPhoto, setZoomedPhoto] = useState<string | null>(null);
  const autoDismissTimerRef = useRef<NodeJS.Timeout | null>(null);

  // Multi-subscription disambiguation modal
  const [disambiguationData, setDisambiguationData] = useState<{
    query: string;
    result: ScanResult;
    confirmDuplicate?: boolean;
  } | null>(null);

  // Same-Day duplicate entry confirmation modal
  const [duplicateConfirmData, setDuplicateConfirmData] = useState<{
    query: string;
    specificSubId?: string;
    result: ScanResult;
  } | null>(null);

  // Reason modal dialog for BLOCKED member
  const [blockedReasonDialog, setBlockedReasonDialog] = useState<string | null>(
    null,
  );

  // Quick Subscribe Dialog state
  const [isSubscribeDialogOpen, setIsSubscribeDialogOpen] = useState(false);
  const [selectedMemberForSubscribe, setSelectedMemberForSubscribe] = useState<
    any | null
  >(null);

  // Collect Balance Dialog state
  const [isCollectBalanceOpen, setIsCollectBalanceOpen] = useState(false);
  const [collectInvoice, setCollectInvoice] = useState<any | null>(null);
  const [collectMember, setCollectMember] = useState<any | null>(null);

  // Create Member Dialog state
  const [isCreateMemberOpen, setIsCreateMemberOpen] = useState(false);

  // Cash Voucher Dialog state
  const [isVoucherDialogOpen, setIsVoucherDialogOpen] = useState(false);
  const [voucherDialogType, setVoucherDialogType] = useState<
    "RECEIPT" | "DISBURSEMENT"
  >("RECEIPT");
  const [voucherDialogMember, setVoucherDialogMember] = useState<any | null>(
    null,
  );

  // Info Details Dialog state
  const [infoDialog, setInfoDialog] = useState<{
    title: string;
    message: string;
  } | null>(null);

  // Data lists & Date filter
  const todayDateStr = new Date().toISOString().slice(0, 10);
  const [selectedDate, setSelectedDate] = useState<string>(todayDateStr);
  const [accessLogs, setAccessLogs] = useState<AccessLog[]>([]);
  const [logToDelete, setLogToDelete] = useState<any | null>(null);
  const [isDeletingLog, setIsDeletingLog] = useState(false);
  const [todayClasses, setTodayClasses] = useState<ClassScheduleWithDetails[]>(
    [],
  );
  const [isLoadingClasses, setIsLoadingClasses] = useState(true);
  const [collectTriggeredFromDeniedScan, setCollectTriggeredFromDeniedScan] =
    useState(false);

  // Service & Invitation attendance states
  const [attendanceLogTab, setAttendanceLogTab] = useState<
    "access" | "services"
  >("access");
  const [serviceUsages, setServiceUsages] = useState<any[]>([]);
  const [visitorAttendances, setVisitorAttendances] = useState<any[]>([]);
  const [isServiceAttendanceDialogOpen, setIsServiceAttendanceDialogOpen] =
    useState(false);
  const [isSingleSessionOpen, setIsSingleSessionOpen] = useState(false);
  const [serviceAttendanceInitialMember, setServiceAttendanceInitialMember] =
    useState<any | null>(null);
  const [serviceAttendanceInitialTab, setServiceAttendanceInitialTab] =
    useState<"services" | "invitations">("services");

  // Helper to ensure shift is open before financial or attendance actions
  const requireOpenShift = (actionName: string): boolean => {
    if (!isShiftOpen || !shift) {
      toast({
        title: "الوردية مغلقة",
        description: `لا يمكن ${actionName} إلا بعد فتح وردية الكاشير أولاً`,
        variant: "warning",
      });
      openShiftModal();
      return false;
    }
    return true;
  };

  const handleCollectForMemberId = async (
    memberId: string,
    memberName?: string,
    shouldRescanOnSuccess = false,
  ) => {
    try {
      const member = await membersApi.getMemberById(memberId);
      const invoices = await http.get<any[]>(`/invoices?memberId=${memberId}`);
      const unpaid = invoices.find(
        (inv) =>
          inv.status === "OPEN" &&
          (inv.remainingAmount ?? inv.remaining ?? 0) > 0,
      );
      if (unpaid && member) {
        const remainingVal = unpaid.remainingAmount ?? unpaid.remaining ?? 0;
        const invForDialog = {
          ...unpaid,
          remainingAmount: remainingVal,
          collectedAmount: unpaid.collectedAmount ?? unpaid.collected ?? 0,
        };
        setCollectTriggeredFromDeniedScan(shouldRescanOnSuccess);
        setCollectInvoice(invForDialog);
        setCollectMember(member);
        setIsCollectBalanceOpen(true);
      } else {
        toast({
          title: "لا توجد مستحقات معلقة",
          description: `العضو (${memberName || member?.name || "المحدد"}) لا توجد عليه أي فواتير معلقة حالياً، الحساب خالص بالكامل.`,
          variant: "info",
        });
      }
    } catch (err: any) {
      toast({
        title: "تعذر فتح نافذة التحصيل",
        description: err?.message || "حدث خطأ أثناء فحص فواتير العضو",
        variant: "error",
      });
    }
  };

  const handleRenewForMemberId = async (memberId: string) => {
    try {
      const member = await membersApi.getMemberById(memberId);
      if (member) {
        setSelectedMemberForSubscribe(member);
        setIsSubscribeDialogOpen(true);
      } else {
        router.push(`/pos?memberId=${memberId}`);
      }
    } catch {
      router.push("/subscriptions");
    }
  };

  const handleConfirmDeleteLog = async () => {
    if (!logToDelete) return;
    setIsDeletingLog(true);
    try {
      if (logToDelete.type === "service") {
        await scanApi.deleteServiceUsage(logToDelete.id);
        toast({
          title: "تم حذف سجل حضور الخدمة",
          description: "تم حذف العملية واستعادة رصيد الخدمة بنجاح",
          variant: "success",
        });
        const updatedServices = await scanApi.listServiceUsages({
          date: selectedDate,
        });
        setServiceUsages(updatedServices);
      } else if (logToDelete.type === "visitor") {
        await scanApi.deleteVisitorAttendance(logToDelete.id);
        toast({
          title: "تم حذف سجل حضور الزائر",
          description: "تم حذف العملية واستعادة رصيد الدعوة للعضو بنجاح",
          variant: "success",
        });
        const updatedVisitors = await scanApi.listVisitorAttendances({
          date: selectedDate,
        });
        setVisitorAttendances(updatedVisitors);
      } else {
        await scanApi.deleteLog(logToDelete.id);
        toast({
          title: "تم حذف سجل الدخول",
          description: "تم حذف العملية بنجاح وتحديث السجلات",
          variant: "success",
        });
        const updatedLogs = await scanApi.listAccessLogs({
          date: selectedDate,
        });
        setAccessLogs(updatedLogs);
      }
      setLogToDelete(null);
    } catch (err: any) {
      toast({
        title: "تعذر حذف السجل",
        description: err.message || "حدث خطأ أثناء محاولة حذف السجل",
        variant: "error",
      });
    } finally {
      setIsDeletingLog(false);
    }
  };

  // Keep focus on input
  const focusInput = useCallback(() => {
    setTimeout(() => {
      inputRef.current?.focus();
    }, 50);
  }, []);

  useEffect(() => {
    focusInput();
  }, [focusInput, activeResult]);

  // Load data on mount & when date filter changes
  const loadData = useCallback(
    async (dateFilter?: string) => {
      try {
        const targetDate = dateFilter || selectedDate;
        const [logs, classes, services, visitors] = await Promise.all([
          scanApi.listAccessLogs({ date: targetDate }),
          scanApi.listTodayClassSchedules(),
          scanApi.listServiceUsages({ date: targetDate }).catch(() => []),
          scanApi.listVisitorAttendances({ date: targetDate }).catch(() => []),
        ]);
        setAccessLogs(logs);
        setTodayClasses(classes);
        setServiceUsages(services);
        setVisitorAttendances(visitors);
      } catch {
        // ignore
      } finally {
        setIsLoadingClasses(false);
      }
    },
    [selectedDate],
  );

  useEffect(() => {
    loadData(selectedDate);
  }, [selectedDate, loadData]);

  // Lazy-load first page of members (20 compact rows) on first dropdown open
  const ensureInitialMembersLoaded = useCallback(async () => {
    if (hasLoadedInitialMembersRef.current) return;
    hasLoadedInitialMembersRef.current = true;
    setIsLoadingInitialMembers(true);
    try {
      const res = await membersApi.listMembersPage({
        page: 1,
        limit: 20,
        compact: true,
      });
      setDropdownMembers(res.items);
      setMembersPage(res.page);
      setMembersTotal(res.total);
      setHasMoreMembers(res.hasMore);
    } catch {
      hasLoadedInitialMembersRef.current = false;
    } finally {
      setIsLoadingInitialMembers(false);
    }
  }, []);

  // Debounced server-side paginated search when typing name, code, or phone
  useEffect(() => {
    const q = scanQuery.trim();
    if (!q) {
      searchRequestIdRef.current += 1;
      setMemberSearchResults([]);
      setSettledSearchQuery("");
      setSearchPage(1);
      setSearchTotal(0);
      setHasMoreSearchMembers(false);
      setIsSearchingMember(false);
      return;
    }

    const requestId = ++searchRequestIdRef.current;
    const timer = setTimeout(async () => {
      setIsSearchingMember(true);
      try {
        const res = await membersApi.listMembersPage({
          page: 1,
          limit: 20,
          query: q,
          compact: true,
        });
        if (searchRequestIdRef.current !== requestId) return;
        setMemberSearchResults(res.items);
        setSettledSearchQuery(q);
        setSearchPage(res.page);
        setSearchTotal(res.total);
        setHasMoreSearchMembers(res.hasMore);
      } catch {
        // ignore transient search network errors
      } finally {
        if (searchRequestIdRef.current === requestId) {
          setIsSearchingMember(false);
        }
      }
    }, 220);

    return () => clearTimeout(timer);
  }, [scanQuery]);

  // Infinite scroll loader for dropdown (20 per page)
  const loadMoreDropdownMembers = useCallback(async () => {
    const q = scanQuery.trim();
    if (q) {
      if (
        isLoadingMoreSearch ||
        !hasMoreSearchMembers ||
        settledSearchQuery !== q
      )
        return;
      setIsLoadingMoreSearch(true);
      const requestId = searchRequestIdRef.current;
      try {
        const nextPage = searchPage + 1;
        const res = await membersApi.listMembersPage({
          page: nextPage,
          limit: 20,
          query: q,
          compact: true,
        });
        if (searchRequestIdRef.current !== requestId) return;
        setMemberSearchResults((prev) => {
          const seen = new Set(prev.map((m) => m.id));
          return [...prev, ...res.items.filter((m: any) => !seen.has(m.id))];
        });
        setSearchPage(res.page);
        setSearchTotal(res.total);
        setHasMoreSearchMembers(res.hasMore);
      } catch {
        // ignore
      } finally {
        setIsLoadingMoreSearch(false);
      }
      return;
    }

    if (isLoadingMoreMembers || !hasMoreMembers) return;
    setIsLoadingMoreMembers(true);
    try {
      const nextPage = membersPage + 1;
      const res = await membersApi.listMembersPage({
        page: nextPage,
        limit: 20,
        compact: true,
      });
      setDropdownMembers((prev) => {
        const seen = new Set(prev.map((m) => m.id));
        return [...prev, ...res.items.filter((m: any) => !seen.has(m.id))];
      });
      setMembersPage(res.page);
      setMembersTotal(res.total);
      setHasMoreMembers(res.hasMore);
    } catch {
      // ignore
    } finally {
      setIsLoadingMoreMembers(false);
    }
  }, [
    scanQuery,
    isLoadingMoreSearch,
    hasMoreSearchMembers,
    settledSearchQuery,
    searchPage,
    isLoadingMoreMembers,
    hasMoreMembers,
    membersPage,
  ]);

  // Options to render in dropdown: exact server page when settled, instant local filter while debouncing
  const displayMemberOptions = useMemo(() => {
    const raw = scanQuery.trim();
    if (!raw) {
      return dropdownMembers;
    }
    if (settledSearchQuery === raw) {
      return memberSearchResults;
    }
    const q = raw.toLowerCase();
    const matched = dropdownMembers.filter(
      (m) =>
        m.code?.toLowerCase().includes(q) ||
        m.name?.toLowerCase().includes(q) ||
        (m.phone && m.phone.includes(raw)),
    );
    const merged = [...matched];
    for (const item of memberSearchResults) {
      if (
        !merged.some((m) => m.id === item.id) &&
        (item.code?.toLowerCase().includes(q) ||
          item.name?.toLowerCase().includes(q) ||
          (item.phone && item.phone.includes(raw)))
      ) {
        merged.push(item);
      }
    }
    return merged;
  }, [dropdownMembers, memberSearchResults, scanQuery, settledSearchQuery]);

  const activeTotalCount = useMemo(() => {
    const raw = scanQuery.trim();
    if (!raw) return membersTotal;
    if (settledSearchQuery === raw) return searchTotal;
    return displayMemberOptions.length;
  }, [
    scanQuery,
    membersTotal,
    settledSearchQuery,
    searchTotal,
    displayMemberOptions.length,
  ]);

  const hasMoreActiveDropdown = useMemo(() => {
    const raw = scanQuery.trim();
    if (!raw) return hasMoreMembers;
    if (settledSearchQuery === raw) return hasMoreSearchMembers;
    return false;
  }, [scanQuery, hasMoreMembers, settledSearchQuery, hasMoreSearchMembers]);

  // Click-outside listener to dismiss member suggestions dropdown
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (
        memberDropdownRef.current &&
        !memberDropdownRef.current.contains(e.target as Node) &&
        inputRef.current &&
        !inputRef.current.contains(e.target as Node)
      ) {
        setShowMemberDropdown(false);
        setHighlightedIndex(-1);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  // Handle Door Scan
  const handleScanSubmit = async (
    queryToScan?: string,
    specificSubId?: string,
    confirmDuplicate?: boolean,
  ) => {
    const raw = queryToScan || scanQuery;
    const query = raw.trim();
    if (!query) return;

    setShowMemberDropdown(false);
    setHighlightedIndex(-1);

    // Shift check
    if (!isShiftOpen) {
      toast({
        title: "تنبيه: الوردية غير مفتوحة",
        description: "يرجى فتح وردية الاستقبال لتسجيل ومتابعة حركات الدخول",
        variant: "warning",
      });
      openShiftModal();
      return;
    }

    setIsEvaluating(true);
    if (autoDismissTimerRef.current) {
      clearTimeout(autoDismissTimerRef.current);
    }

    try {
      const result = await scanApi.evaluateDoorScan(query, {
        subscriptionId: specificSubId,
        confirmDuplicate,
      });

      // 1. If member already entered today and receptionist hasn't confirmed yet: show duplicate confirmation dialog!
      if (result.requiresDuplicateConfirmation) {
        setDuplicateConfirmData({ query, specificSubId, result });
        setIsEvaluating(false);
        return;
      }

      // 2. If member has multiple active subscriptions and none chosen yet: prompt receptionist!
      if (
        !specificSubId &&
        result.allowed &&
        result.hasMultipleSubscriptions &&
        result.activeSubscriptions &&
        result.activeSubscriptions.length > 1
      ) {
        setDisambiguationData({ query, result, confirmDuplicate });
        setIsEvaluating(false);
        return;
      }

      setActiveResult(result);
      setScanQuery("");

      // Refresh logs
      const updatedLogs = await scanApi.listAccessLogs({ date: selectedDate });
      setAccessLogs(updatedLogs);

      // Auto-dismiss on allowed (3 minutes retention as requested)
      if (result.allowed) {
        const dismissDelay = 180000; // 3 minutes
        autoDismissTimerRef.current = setTimeout(() => {
          setActiveResult(null);
          focusInput();
        }, dismissDelay);
      }
    } catch {
      toast({
        title: "خطأ في عملية المسح",
        description: "تعذر تقييم صلاحية الدخول",
        variant: "error",
      });
    } finally {
      setIsEvaluating(false);
    }
  };

  // Pick a member from the dropdown and evaluate check-in immediately
  const handleSelectDropdownMember = async (member: any) => {
    setShowMemberDropdown(false);
    setHighlightedIndex(-1);
    setScanQuery(member.code);
    await handleScanSubmit(member.code);
  };

  // Handle Form Submit / Enter / Barcode Scanner safely for both barcodes & name searches
  const handleSearchOrScanSubmit = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (isEvaluating) return;

    // If user explicitly navigated to an option via Arrow keys, scan that member directly
    if (
      showMemberDropdown &&
      highlightedIndex >= 0 &&
      displayMemberOptions[highlightedIndex]
    ) {
      await handleSelectDropdownMember(displayMemberOptions[highlightedIndex]);
      return;
    }

    const raw = scanQuery.trim();
    if (!raw) return;

    // 1. Fast path: exact code or exact phone in loaded memory
    const lower = raw.toLowerCase();
    const cachedPool = [...dropdownMembers, ...memberSearchResults];
    const exactInMemory = cachedPool.find(
      (m) => m.code?.toLowerCase() === lower || m.phone === raw,
    );
    if (exactInMemory) {
      await handleScanSubmit(exactInMemory.code);
      return;
    }

    // 2. Paginated compact API lookup so name searches show disambiguation dropdown
    //    instead of logging a false MEMBER_NOT_FOUND, while exact barcodes/single matches scan immediately
    setIsSearchingMember(true);
    const requestId = ++searchRequestIdRef.current;
    try {
      const res = await membersApi.listMembersPage({
        page: 1,
        limit: 20,
        query: raw,
        compact: true,
      });

      if (searchRequestIdRef.current === requestId) {
        setMemberSearchResults(res.items);
        setSettledSearchQuery(raw);
        setSearchPage(res.page);
        setSearchTotal(res.total);
        setHasMoreSearchMembers(res.hasMore);
      }

      const exactInApi = res.items.find(
        (m: any) => m.code?.toLowerCase() === lower || m.phone === raw,
      );
      if (exactInApi) {
        await handleScanSubmit(exactInApi.code);
        return;
      }

      if (res.items.length === 1 && res.total === 1 && res.items[0]) {
        await handleScanSubmit(res.items[0].code);
        return;
      }

      if (res.items.length > 1) {
        setShowMemberDropdown(true);
        setHighlightedIndex(0);
        return;
      }

      // 0 matches: run normal door scan so the standard MEMBER_NOT_FOUND card & create-member action appear
      await handleScanSubmit(raw);
    } catch {
      await handleScanSubmit(raw);
    } finally {
      if (searchRequestIdRef.current === requestId) {
        setIsSearchingMember(false);
      }
    }
  };

  const handleSelectSubscription = async (
    query: string,
    subscriptionId: string,
    confirmDuplicate?: boolean,
  ) => {
    setDisambiguationData(null);
    await handleScanSubmit(query, subscriptionId, confirmDuplicate);
  };

  const dismissResult = () => {
    if (autoDismissTimerRef.current) {
      clearTimeout(autoDismissTimerRef.current);
    }
    setActiveResult(null);
    focusInput();
  };

  // Keyboard shortcut listener for hands-free workflow
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (!activeResult) return;
      if (e.key === "Escape") {
        if (showMemberDropdown) {
          setShowMemberDropdown(false);
          setHighlightedIndex(-1);
          return;
        }
        e.preventDefault();
        dismissResult();
      } else if (e.key === "Enter") {
        // Never intercept Enter when user is typing a query or selecting from the dropdown
        if (
          scanQuery.trim().length > 0 ||
          (showMemberDropdown && highlightedIndex >= 0)
        ) {
          return;
        }
        e.preventDefault();
        dismissResult();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [activeResult, showMemberDropdown, scanQuery, highlightedIndex]);

  // Execute Action from Next Action Table
  const handleNextAction = async (actionType: string) => {
    if (!activeResult) return;
    const member = activeResult.member;

    switch (actionType) {
      case "viewReason":
        setBlockedReasonDialog(
          member?.blockedReason || "مخالفة اللائحة العامة للجيم",
        );
        break;

      case "unfreeze":
        if (activeResult.subscriptionId) {
          await scanApi.unfreezeSubscription(activeResult.subscriptionId);
          toast({
            title: "تم إلغاء التجميد بنجاح",
            description: `تم استئناف اشتراك العضو ${member?.name}`,
            variant: "success",
          });
          // Re-evaluate scan: now active!
          if (member?.code) {
            handleScanSubmit(member.code);
          }
        }
        break;

      case "startClass":
        try {
          await scanApi.startClass("cs_kickboxing");
          toast({
            title: "تم بدء الكلاس بنجاح",
            description: "تم بدء تسجيل حضور كيك بوكس",
            variant: "success",
          });
          await loadData();
          // Re-evaluate scan: now allowed!
          if (member?.code) {
            handleScanSubmit(member.code);
          }
        } catch (err: any) {
          toast({
            title: "تعذر بدء الكلاس",
            description: err.message,
            variant: "error",
          });
        }
        break;

      case "collectBalance":
      case "collectPayment":
        if (!requireOpenShift("تحصيل المديونية")) return;
        if (member?.id) {
          await handleCollectForMemberId(
            member.id,
            member.name,
            !activeResult.allowed,
          );
        }
        break;

      case "renew":
      case "renewPt":
      case "sellSubscription":
      case "sellGymSubscription":
        if (activeResult.reason === "MEMBER_NOT_FOUND") {
          setIsCreateMemberOpen(true);
        } else if (member?.id) {
          if (!requireOpenShift("تجديد أو بيع الاشتراك")) return;
          setSelectedMemberForSubscribe(member);
          setIsSubscribeDialogOpen(true);
        }
        break;

      case "showStartDate":
        setInfoDialog({
          title: "موعد بدء سريان الاشتراك",
          message: activeResult.subscription?.startDate
            ? `يبدأ هذا الاشتراك رسمياً في: ${new Date(activeResult.subscription.startDate).toLocaleDateString("ar-EG", { weekday: "long", year: "numeric", month: "long", day: "numeric" })}`
            : "تاريخ بدء الاشتراك محدد في تاريخ لاحق.",
        });
        break;

      case "showClassDays":
      case "showTimes":
        setInfoDialog({
          title: "جدول ومواعيد الحصة",
          message: (activeResult as any)?.classDetails
            ? `مواعيد الحصة: ${(activeResult as any).classDetails}`
            : "العضو مسجل في هذه الحصة ولكن موعدها أو يومها ليس الآن.",
        });
        break;

      default:
        dismissResult();
    }
  };

  // Start Class handler from Today's Classes panel
  const handleStartClass = async (classScheduleId: string) => {
    try {
      await scanApi.startClass(classScheduleId);
      setTodayClasses((prev) =>
        prev.map((c) =>
          c.id === classScheduleId
            ? {
                ...c,
                status: "IN_PROGRESS",
                todaySession: {
                  id: "active",
                  startedAt: new Date().toISOString(),
                  endedAt: null,
                } as any,
              }
            : c,
        ),
      );
      toast({
        title: "تم بدء الحصة بنجاح",
        description: "تم فتح نافذة الدخول للحصة ومسموح للمشتركين بالدخول",
        variant: "success",
      });
      await loadData();
    } catch (err: any) {
      toast({
        title: "تعذر بدء الحصة",
        description: err.message || "حدث خطأ أثناء بدء الحصة",
        variant: "error",
      });
    }
  };

  // End Class handler from Today's Classes panel
  const handleEndClass = async (scheduleOrSessionId: string) => {
    try {
      await scanApi.endClass(scheduleOrSessionId);
      // Immediately update local state so badge switches to "منتهية" and button hides
      setTodayClasses((prev) =>
        prev.map((c) =>
          c.id === scheduleOrSessionId ||
          c.todaySession?.id === scheduleOrSessionId ||
          (c as any).session?.id === scheduleOrSessionId
            ? {
                ...c,
                status: "ENDED",
                todaySession: c.todaySession
                  ? { ...c.todaySession, endedAt: new Date().toISOString() }
                  : null,
              }
            : c,
        ),
      );
      toast({
        title: "تم إنهاء الحصة بنجاح",
        description: "تم إغلاق نافذة الحضور وحفظ السجل",
        variant: "info",
      });
      await loadData();
    } catch (err: any) {
      toast({
        title: "تعذر إنهاء الحصة",
        description: err.message || "حدث خطأ أثناء إنهاء الحصة",
        variant: "error",
      });
    }
  };

  const todayFormatted = new Intl.DateTimeFormat("ar-EG", {
    weekday: "long",
    day: "numeric",
    month: "long",
  }).format(new Date());

  return (
    <div className="grid grid-cols-1 lg:grid-cols-[1fr_340px] xl:grid-cols-[1fr_360px] h-full lg:h-[calc(100vh-3.5rem)] lg:overflow-hidden relative">
      {/* Center Main Scan Area */}
      <main className="p-6 md:p-[26px_30px] flex flex-col gap-[18px] lg:h-full lg:overflow-y-auto min-h-0">
        {/* Header Row with Shift Gate Chip */}
        <header className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <h1 className="text-[28px] font-bold tracking-tight text-[#14181F]">
              مسح الدخول
            </h1>
          </div>

          {isShiftOpen && shift ? (
            <Chip>
              <span className="tabular-nums">
                وردية {shift.staffId === "staff_reception" ? "سارة" : "الموظف"}{" "}
                مفتوحة منذ{" "}
                {new Date(shift.openedAt).toLocaleTimeString("ar-EG", {
                  hour: "2-digit",
                  minute: "2-digit",
                })}{" "}
                · الكاش المتوقع{" "}
                {((shift.expectedCash ?? shift.openingCash) / 100).toFixed(2)}{" "}
                ج.م
              </span>
            </Chip>
          ) : (
            <button
              type="button"
              onClick={openShiftModal}
              className="inline-flex items-center gap-2 bg-[#B3261E] text-white rounded-full px-4 py-2 text-sm font-bold animate-pulse hover:bg-[#971f18] transition-colors cursor-pointer"
            >
              <Lock className="h-4 w-4" />
              <span>الوردية مغلقة · اضغط لفتح الوردية</span>
            </button>
          )}
        </header>

        {/* Quick Reception Actions Bar */}
        <div className="flex flex-wrap items-center gap-2 p-2 bg-white border border-[#E1E5DF] rounded-2xl shadow-sm">
          <span className="text-xs font-bold text-[#5B6470] px-2 flex items-center gap-1.5 border-e border-[#E1E5DF]">
            <Zap className="h-3.5 w-3.5 text-[#14181F]" />
            <span>إجراءات سريعة:</span>
          </span>

          <Button
            variant="outline"
            size="sm"
            onClick={() => setIsCreateMemberOpen(true)}
            className="text-xs font-bold flex items-center gap-1.5 h-8 px-3 border-[#E1E5DF] hover:bg-[#F2F4F1] hover:border-[#14181F] text-[#14181F]"
          >
            <UserPlus className="h-3.5 w-3.5 text-[#14181F]" />
            <span>تسجيل عضو جديد</span>
          </Button>

          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              if (!requireOpenShift("إنشاء أو تجديد اشتراك")) return;
              setSelectedMemberForSubscribe(
                activeResult?.member && activeResult.member.id !== "unknown"
                  ? activeResult.member
                  : null,
              );
              setIsSubscribeDialogOpen(true);
            }}
            className="text-xs font-bold flex items-center gap-1.5 h-8 px-3 border-[#E1E5DF] hover:bg-[#F2F4F1] hover:border-[#14181F] text-[#14181F]"
          >
            <CreditCard className="h-3.5 w-3.5 text-[#14181F]" />
            <span>اشتراك / تجديد</span>
          </Button>

          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              if (!requireOpenShift("إصدار سند قبض")) return;
              setVoucherDialogType("RECEIPT");
              setVoucherDialogMember(
                activeResult?.member && activeResult.member.id !== "unknown"
                  ? activeResult.member
                  : null,
              );
              setIsVoucherDialogOpen(true);
            }}
            className="text-xs font-bold flex items-center gap-1.5 h-8 px-3 border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100 hover:border-emerald-500"
          >
            <ArrowDownLeft className="h-3.5 w-3.5 text-emerald-600" />
            <span>سند قبض</span>
          </Button>

          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              if (!requireOpenShift("إصدار سند صرف")) return;
              setVoucherDialogType("DISBURSEMENT");
              setVoucherDialogMember(
                activeResult?.member && activeResult.member.id !== "unknown"
                  ? activeResult.member
                  : null,
              );
              setIsVoucherDialogOpen(true);
            }}
            className="text-xs font-bold flex items-center gap-1.5 h-8 px-3 border-red-300 bg-red-50 text-red-800 hover:bg-red-100 hover:border-red-500"
          >
            <ArrowUpRight className="h-3.5 w-3.5 text-red-600" />
            <span>سند صرف</span>
          </Button>

          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              if (!requireOpenShift("تحصيل سيشن واحدة وتسجيل دخول زائر"))
                return;
              setIsSingleSessionOpen(true);
            }}
            className="text-xs font-black flex items-center gap-1.5 h-8 px-3 border-[#14181F] bg-[#C6F24E]/35 text-[#14181F] hover:bg-[#C6F24E]/60"
          >
            <Ticket className="h-3.5 w-3.5 text-[#14181F]" />
            <span>سيشن واحدة (زائر)</span>
          </Button>

          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              if (!requireOpenShift("تسجيل الخدمات ودعوات الزوار")) return;
              setServiceAttendanceInitialMember(
                activeResult?.member && activeResult.member.id !== "unknown"
                  ? activeResult.member
                  : null,
              );
              setServiceAttendanceInitialTab("services");
              setIsServiceAttendanceDialogOpen(true);
            }}
            className="text-xs font-bold flex items-center gap-1.5 h-8 px-3 border-[#62734b]/40 bg-[#A2C76A]/15 text-[#3d492d] hover:bg-[#A2C76A]/30 ms-auto"
          >
            <Sparkles className="h-3.5 w-3.5 text-[#62734b]" />
            <span>تسجيل خدمة / دعوة زائر</span>
          </Button>
        </div>

        {/* Scan Input Form (Keyboard / Barcode Scanner + Paginated Name/Code/Phone Autocomplete) */}
        <div className="flex flex-col gap-1.5 relative">
          <div className="flex items-center justify-between">
            <label
              htmlFor="scan-input"
              className="text-[13px] text-[#5B6470] font-medium"
            >
              امسح الباركود أو اكتب الاسم أو كود العضو أو رقم الهاتف (جاهز للمسح
              دائماً)
            </label>
          </div>

          <form
            onSubmit={handleSearchOrScanSubmit}
            className="relative flex items-center"
          >
            <Barcode className="absolute start-4 top-1/2 -translate-y-1/2 h-6 w-6 text-[#14181F] pointer-events-none" />
            <input
              id="scan-input"
              ref={inputRef}
              type="text"
              value={scanQuery}
              onClick={() => {
                setShowMemberDropdown(true);
                ensureInitialMembersLoaded();
              }}
              onChange={(e) => {
                const nextVal = e.target.value;
                setScanQuery(nextVal);
                setShowMemberDropdown(true);
                setHighlightedIndex(-1);
                if (!nextVal.trim()) {
                  ensureInitialMembersLoaded();
                }
              }}
              onKeyDown={(e) => {
                if (e.key === "ArrowDown") {
                  e.preventDefault();
                  if (!showMemberDropdown) {
                    setShowMemberDropdown(true);
                    ensureInitialMembersLoaded();
                    setHighlightedIndex(0);
                  } else if (displayMemberOptions.length > 0) {
                    setHighlightedIndex((prev) =>
                      Math.min(prev + 1, displayMemberOptions.length - 1),
                    );
                  }
                } else if (e.key === "ArrowUp") {
                  e.preventDefault();
                  setHighlightedIndex((prev) => Math.max(prev - 1, -1));
                } else if (e.key === "Escape") {
                  if (showMemberDropdown) {
                    e.preventDefault();
                    setShowMemberDropdown(false);
                    setHighlightedIndex(-1);
                  }
                }
              }}
              placeholder="امسح الباركود بجهاز القارئ، أو اكتب الاسم / الكود / الهاتف..."
              disabled={isEvaluating}
              className="w-full text-[18px] sm:text-[21px] font-medium py-[14px] ps-12 pe-28 border-2 border-[#14181F] rounded-[12px] bg-white text-[#14181F] placeholder:text-[#5B6470]/70 outline-none transition-all focus:ring-4 focus:ring-[#C6F24E]/40"
              autoFocus
              autoComplete="off"
            />
            <div className="absolute end-2.5 flex items-center gap-1">
              {(isSearchingMember || isEvaluating) && (
                <Loader2 className="h-5 w-5 text-[#5B6470] animate-spin me-1" />
              )}
              {scanQuery && !isEvaluating && (
                <button
                  type="button"
                  onClick={() => {
                    setScanQuery("");
                    setHighlightedIndex(-1);
                    inputRef.current?.focus();
                  }}
                  className="p-1.5 hover:bg-[#F2F4F1] rounded-full text-[#5B6470] transition-colors cursor-pointer"
                  title="مسح النص"
                >
                  <X className="h-4 w-4" />
                </button>
              )}
              <button
                type="submit"
                disabled={isEvaluating}
                className="text-[#14181F] p-2 hover:bg-[#F2F4F1] rounded-lg transition-colors cursor-pointer"
                title="بحث أو مسح دخول"
              >
                <Search className="h-6 w-6" />
              </button>
            </div>
          </form>

          {/* Paginated Live Member Suggestions Dropdown (matching POS) */}
          {showMemberDropdown && (
            <div
              ref={memberDropdownRef}
              onScroll={(e) => {
                const el = e.currentTarget;
                if (el.scrollTop + el.clientHeight >= el.scrollHeight - 48) {
                  loadMoreDropdownMembers();
                }
              }}
              className="absolute top-full start-0 end-0 mt-1.5 bg-white border border-[#E1E5DF] rounded-xl shadow-2xl z-50 max-h-80 overflow-y-auto"
            >
              {isLoadingInitialMembers && displayMemberOptions.length === 0 ? (
                <div className="p-5 flex items-center justify-center gap-2 text-sm text-[#5B6470]">
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>جاري تحميل الأعضاء...</span>
                </div>
              ) : displayMemberOptions.length > 0 ? (
                <div className="p-1.5">
                  <div className="px-3 py-1.5 text-[11px] font-bold text-[#5B6470] bg-[#F2F4F1] rounded-lg mb-1 flex items-center justify-between">
                    <span>امسح الباركود أو اختر العضو (Enter للتأكيد)</span>
                    <span className="tabular-nums">
                      {displayMemberOptions.length}
                      {activeTotalCount > displayMemberOptions.length
                        ? ` / ${activeTotalCount}`
                        : ""}{" "}
                      عضو
                    </span>
                  </div>

                  {displayMemberOptions.map((m, idx) => (
                    <button
                      key={m.id}
                      type="button"
                      onMouseEnter={() => setHighlightedIndex(idx)}
                      onClick={() => handleSelectDropdownMember(m)}
                      className={`w-full text-start p-2.5 rounded-lg flex items-center justify-between gap-3 transition-colors cursor-pointer ${
                        idx === highlightedIndex
                          ? "bg-[#14181F] text-white"
                          : "hover:bg-[#F2F4F1] text-[#14181F]"
                      }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        {m.photoUrl ? (
                          <img
                            src={m.photoUrl}
                            alt={m.name}
                            className="h-9 w-9 rounded-full object-cover shrink-0 border border-black/10"
                          />
                        ) : (
                          <div
                            className={`h-9 w-9 rounded-full flex items-center justify-center font-bold text-xs shrink-0 ${
                              idx === highlightedIndex
                                ? "bg-white/20 text-white"
                                : "bg-[#F2F4F1] text-[#14181F]"
                            }`}
                          >
                            {m.name?.charAt(0) || "?"}
                          </div>
                        )}
                        <div className="min-w-0">
                          <b className="text-sm block truncate">{m.name}</b>
                          <span
                            className={`text-xs block font-mono ${
                              idx === highlightedIndex
                                ? "text-white/80"
                                : "text-[#5B6470]"
                            }`}
                          >
                            {m.phone || "بدون هاتف"}
                          </span>
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <span
                          className={`font-mono text-xs font-bold px-2.5 py-0.5 rounded flex items-center gap-1 ${
                            idx === highlightedIndex
                              ? "bg-white/20 text-[#C6F24E]"
                              : "bg-[#14181F] text-[#C6F24E]"
                          }`}
                        >
                          <Barcode className="h-3 w-3" />
                          {m.code}
                        </span>
                      </div>
                    </button>
                  ))}

                  {(isLoadingMoreMembers || isLoadingMoreSearch) && (
                    <div className="py-2.5 flex items-center justify-center gap-2 text-xs text-[#5B6470]">
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      <span>جاري تحميل المزيد...</span>
                    </div>
                  )}

                  {!isLoadingMoreMembers &&
                    !isLoadingMoreSearch &&
                    hasMoreActiveDropdown && (
                      <button
                        type="button"
                        onClick={loadMoreDropdownMembers}
                        className="w-full py-2 mt-1 text-xs font-bold text-[#5B6470] hover:text-[#14181F] hover:bg-[#F2F4F1] rounded-lg transition-colors cursor-pointer"
                      >
                        عرض المزيد من الأعضاء (
                        {activeTotalCount - displayMemberOptions.length} متبقي)
                      </button>
                    )}
                </div>
              ) : isSearchingMember ? (
                <div className="p-5 flex items-center justify-center gap-2 text-sm text-[#5B6470]">
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>جاري البحث...</span>
                </div>
              ) : (
                <div className="p-4 text-center">
                  <p className="text-sm text-[#5B6470] mb-2.5 font-medium">
                    لم يتم العثور على عضو بهذا الاسم أو الكود أو الهاتف
                  </p>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      setShowMemberDropdown(false);
                      setIsCreateMemberOpen(true);
                    }}
                    className="text-xs font-bold"
                  >
                    <UserPlus className="h-3.5 w-3.5 me-1" />
                    تسجيل عضو جديد
                  </Button>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Real-time Result Overlay / Card Display */}
        {activeResult ? (
          <div
            className={`rounded-[18px] p-7 md:p-[28px_32px] text-white shadow-xl animate-in zoom-in-95 duration-150 relative ${
              activeResult.allowed
                ? activeResult.expiringSoon
                  ? "bg-[#1B7F4B] border-4 border-[#C6F24E]"
                  : "bg-[#1B7F4B]"
                : "bg-[#B3261E]"
            }`}
          >
            {/* Close / Dismiss button */}
            <button
              type="button"
              onClick={dismissResult}
              className="absolute top-4 end-4 text-white/80 hover:text-white p-1 rounded-full hover:bg-black/20 transition-colors cursor-pointer"
              title="إغلاق (Esc)"
            >
              <X className="h-6 w-6" />
            </button>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-y-4 gap-x-6">
              <div>
                <p className="text-[15px] font-bold opacity-85 uppercase tracking-wider flex items-center gap-2">
                  {activeResult.allowed ? (
                    <>
                      <CheckCircle2 className="h-5 w-5 text-[#C6F24E]" />
                      <span>
                        {activeResult.expiringSoon
                          ? "ACTIVE · EXPIRING SOON"
                          : "ACTIVE"}
                      </span>
                    </>
                  ) : (
                    <>
                      <XCircle className="h-5 w-5 text-white" />
                      <span>DENIED · {activeResult.reason}</span>
                    </>
                  )}
                </p>
                <h2 className="text-[40px] md:text-[46px] font-black leading-[1.1] mt-1">
                  {REASON_CONFIG[activeResult.reason]?.message ||
                    (activeResult.allowed ? "تفضل بالدخول" : "ممنوع الدخول")}
                </h2>
              </div>

              <div className="flex items-center gap-4 sm:flex-row-reverse sm:text-end">
                {activeResult.member?.photoUrl ? (
                  <div className="relative group shrink-0">
                    <img
                      src={activeResult.member.photoUrl}
                      alt={activeResult.member.name}
                      onClick={() =>
                        setZoomedPhoto(activeResult.member?.photoUrl || null)
                      }
                      className="h-28 w-28 sm:h-36 sm:w-36 md:h-40 md:w-40 rounded-3xl object-cover border-4 border-white/60 shadow-2xl bg-white/10 ring-4 ring-black/15 cursor-pointer hover:scale-105 transition-all"
                      title="انقر لتكبير صورة العضو"
                    />
                    <div className="absolute -bottom-2 inset-x-0 mx-auto w-fit px-2.5 py-0.5 rounded-full bg-black/80 backdrop-blur-xs text-[10px] sm:text-[11px] text-[#C6F24E] font-black border border-white/30 whitespace-nowrap pointer-events-none shadow-md">
                      مطابقة الوجه
                    </div>
                  </div>
                ) : (
                  <div className="h-28 w-28 sm:h-36 sm:w-36 md:h-40 md:w-40 rounded-3xl bg-white/15 border-4 border-white/25 flex flex-col items-center justify-center text-white/60 shrink-0">
                    <User className="h-12 w-12 sm:h-14 sm:w-14 text-white/70" />
                    <span className="text-[10px] text-white/70 mt-1 font-bold">
                      بدون صورة
                    </span>
                  </div>
                )}
                <div className="flex-1 min-w-0">
                  <p className="text-[26px] sm:text-[32px] md:text-[36px] font-black leading-tight">
                    {activeResult.member?.name || "عضو غير مسجل"}
                  </p>
                  <p className="text-base sm:text-lg opacity-95 font-mono font-bold mt-1">
                    كود {activeResult.member?.code || "---"}
                  </p>
                  {activeResult.member?.phone && (
                    <p className="text-xs sm:text-sm opacity-80 dir-ltr sm:text-end font-mono mt-0.5">
                      {activeResult.member.phone}
                    </p>
                  )}
                </div>
              </div>

              {/* Same-Day Duplicate Scan Warning Alert */}
              {activeResult.hasPreviousScanToday && (
                <div className="col-span-full bg-black/40 border-2 border-amber-400 rounded-xl p-3 flex flex-col sm:flex-row items-center justify-between gap-2.5 text-xs font-bold text-white shadow-md animate-in slide-in-from-top-1">
                  <div className="flex items-center gap-2.5">
                    <div className="h-8 w-8 rounded-lg bg-amber-400 text-amber-950 flex items-center justify-center shrink-0 font-bold">
                      <AlertTriangle className="h-5 w-5" />
                    </div>
                    <div>
                      <div className="text-amber-300 font-extrabold text-sm flex items-center gap-2">
                        <span>⚠️ تنبيه: مسح دخول مكرر اليوم</span>
                        <span className="bg-amber-400 text-amber-950 px-2 py-0.5 rounded-full text-[11px] font-black">
                          المرة {(activeResult.scansCountToday || 0) + 1} اليوم
                        </span>
                      </div>
                      <p className="text-white/90 text-xs mt-0.5 font-normal">
                        تم تسجيل مسح دخول هذا العضو مسبقاً اليوم
                        {activeResult.lastScanTimeToday
                          ? ` (آخر دخول في تمام الساعة ${new Date(activeResult.lastScanTimeToday).toLocaleTimeString("ar-EG", { hour: "2-digit", minute: "2-digit" })})`
                          : ""}
                        . يرجى التأكد من هوية العضو وسبب تكرار الدخول.
                      </p>
                    </div>
                  </div>
                </div>
              )}

              {/* Expired / Depleted Secondary Subscription Warnings (e.g., PT or Class expired while Gym is still active) */}
              {activeResult.subscriptionWarnings &&
                activeResult.subscriptionWarnings.length > 0 && (
                  <div className="col-span-full space-y-2">
                    {activeResult.subscriptionWarnings.map((warn) => {
                      const headline =
                        warn.kind === "PT"
                          ? warn.status === "NO_SESSIONS_LEFT"
                            ? "⚠️ تنبيه هام: نفدت جلسات البرايفت (PT) لهذا العضو!"
                            : warn.status === "PAYMENT_OVERDUE"
                              ? "⚠️ تنبيه هام: اشتراك البرايفت (PT) متأخر السداد!"
                              : "⚠️ تنبيه هام: اشتراك البرايفت (PT) لهذا العضو منتهي!"
                          : warn.kind === "CLASS"
                            ? warn.status === "NO_SESSIONS_LEFT"
                              ? "⚠️ تنبيه: نفدت حصص الكلاس لهذا العضو!"
                              : "⚠️ تنبيه: اشتراك الكلاس لهذا العضو منتهي!"
                            : "⚠️ تنبيه: يوجد اشتراك منتهي أو معلق للعضو!";
                      return (
                        <div
                          key={warn.subscriptionId}
                          className="bg-[#FFF1D6] border-2 border-amber-400 text-[#4A2C00] rounded-xl p-3.5 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 shadow-lg animate-in slide-in-from-top-1"
                        >
                          <div className="flex items-start gap-2.5">
                            <div className="h-9 w-9 rounded-xl bg-amber-500 text-white flex items-center justify-center shrink-0 shadow-xs">
                              <AlertTriangle className="h-5 w-5" />
                            </div>
                            <div>
                              <div className="font-black text-sm text-[#7A2E00]">
                                {headline}
                              </div>
                              <p className="text-xs font-bold text-[#4A2C00] mt-0.5">
                                {warn.message}
                              </p>
                              <p className="text-[11px] text-[#7A4B00] mt-0.5 font-medium">
                                🔔 تم إرسال إشعار تلقائي للعضو
                                {warn.coachName
                                  ? ` وللكابتن (${warn.coachName})`
                                  : ""}{" "}
                                — يرجى إبلاغ العضو بالتجديد الآن.
                              </p>
                            </div>
                          </div>
                          {activeResult.member &&
                            activeResult.member.id !== "unknown" && (
                              <button
                                type="button"
                                onClick={() => {
                                  if (!requireOpenShift("تجديد الاشتراك"))
                                    return;
                                  setSelectedMemberForSubscribe(
                                    activeResult.member,
                                  );
                                  setIsSubscribeDialogOpen(true);
                                }}
                                className="px-3.5 py-2 bg-[#14181F] hover:bg-black text-[#C6F24E] rounded-xl text-xs font-black transition-all shadow-sm shrink-0 cursor-pointer"
                              >
                                تجديد الاشتراك الآن
                              </button>
                            )}
                        </div>
                      );
                    })}
                  </div>
                )}

              {/* Debt Alert on Banner if member owes debt */}
              {(activeResult.member?.remainingDebt ?? 0) > 0 && (
                <div className="col-span-full bg-black/35 border border-white/20 rounded-xl p-3 flex flex-col sm:flex-row items-center justify-between gap-2 text-xs font-bold text-white shadow-sm">
                  <div className="flex items-center gap-2">
                    <AlertTriangle className="h-4 w-4 text-amber-300 shrink-0" />
                    <span>
                      تنبيه: مديونية مستحقة على العضو قدرها{" "}
                      {(
                        (activeResult.member?.remainingDebt || 0) / 100
                      ).toFixed(2)}{" "}
                      ج.م
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      if (activeResult.member?.id) {
                        handleCollectForMemberId(
                          activeResult.member.id,
                          activeResult.member.name,
                          !activeResult.allowed,
                        );
                      }
                    }}
                    className="px-3 py-1.5 bg-white text-[#B3261E] hover:bg-white/90 rounded-lg text-xs font-bold transition-all shadow-sm cursor-pointer"
                  >
                    تحصيل المتبقي الآن
                  </button>
                </div>
              )}

              {/* Subscription details */}
              <div className="mt-1 space-y-1">
                <div className="flex items-center gap-2">
                  <span className="text-xs px-2.5 py-0.5 rounded-full font-bold bg-white/20 text-white">
                    {activeResult.planKind === "CLASS" ||
                    activeResult.subscription?.kind === "CLASS"
                      ? "حصة كلاس جماعي"
                      : activeResult.planKind === "PT" ||
                          activeResult.subscription?.kind === "PT"
                        ? "تدريب خاص PT"
                        : "اشتراك جيم عام"}
                  </span>
                  <span className="text-base font-bold text-white">
                    {activeResult.planName ||
                      activeResult.subscription?.planName ||
                      "بدون باقة نشطة"}
                  </span>
                </div>

                <div className="text-xs text-white/90 font-medium space-y-0.5">
                  {(activeResult.className ||
                    activeResult.subscription?.className) && (
                    <p className="font-bold text-[#C6F24E]">
                      الحصة:{" "}
                      {activeResult.className ||
                        activeResult.subscription?.className}{" "}
                      (
                      {activeResult.classTime ||
                        activeResult.subscription?.classTime}
                      )
                    </p>
                  )}
                  {(activeResult.coachName ||
                    activeResult.subscription?.coachName) && (
                    <p>
                      الكابتن:{" "}
                      {activeResult.coachName ||
                        activeResult.subscription?.coachName}
                    </p>
                  )}
                  <p>
                    {activeResult.daysLeft !== undefined ||
                    activeResult.subscription?.daysLeft !== undefined
                      ? `متبقي ${activeResult.daysLeft ?? activeResult.subscription?.daysLeft} يوم`
                      : ""}
                    {(activeResult.sessionsLeft !== undefined &&
                      activeResult.sessionsLeft !== null) ||
                    (activeResult.subscription?.sessionsLeft !== undefined &&
                      activeResult.subscription?.sessionsLeft !== null)
                      ? ` · متبقي ${activeResult.sessionsLeft ?? activeResult.subscription?.sessionsLeft} جلسة`
                      : ""}
                    {activeResult.subscription?.endDate && (
                      <span className="opacity-75 ps-2">
                        (ينتهي:{" "}
                        {new Date(
                          activeResult.subscription.endDate,
                        ).toLocaleDateString("ar-EG")}
                        )
                      </span>
                    )}
                  </p>
                </div>

                {activeResult.allowed && (
                  <div className="h-[10px] bg-white/25 rounded-full mt-2 overflow-hidden">
                    <div
                      className="h-full bg-white rounded-full transition-all duration-500"
                      style={{
                        width: `${Math.min(
                          100,
                          Math.max(
                            15,
                            (activeResult.daysLeft ??
                              activeResult.subscription?.daysLeft ??
                              1) * 3,
                          ),
                        )}%`,
                      }}
                    />
                  </div>
                )}
              </div>

              {/* Expiring soon callout or action prompt */}
              <div className="sm:text-end mt-1 flex flex-col justify-end">
                {activeResult.allowed ? (
                  <p className="text-xs text-white/80 font-medium">
                    سيتم إغلاق النافذة تلقائياً بعد 3 دقائق · اضغط Esc أو Enter
                    للإغلاق
                  </p>
                ) : (
                  <p className="text-xs text-white/90 font-bold">
                    إجراء مطلوب قبل السماح بالدخول
                  </p>
                )}
              </div>

              {/* Other Active Subscriptions Chips */}
              {activeResult.activeSubscriptions &&
                activeResult.activeSubscriptions.length > 1 && (
                  <div className="col-span-full pt-2.5 border-t border-white/20 flex flex-wrap items-center gap-1.5 text-xs">
                    <span className="text-[11px] opacity-80">
                      عضويات أخرى نشطة للعضو:
                    </span>
                    {activeResult.activeSubscriptions
                      .filter(
                        (s) =>
                          s.id !==
                          (activeResult.subscriptionId ||
                            activeResult.subscription?.id),
                      )
                      .map((s) => (
                        <span
                          key={s.id}
                          className="px-2.5 py-1 rounded-full bg-white/15 border border-white/25 text-[11px] font-bold flex items-center gap-1"
                        >
                          <span>
                            {s.kind === "CLASS"
                              ? "🥊 كلاس:"
                              : s.kind === "PT"
                                ? "🎯 برايفت:"
                                : "🏋️‍♂️ جيم:"}
                          </span>
                          <span>{s.className || s.planName}</span>
                        </span>
                      ))}
                  </div>
                )}

              {/* Quick Actions on Scanned Member Banner */}
              {activeResult.member && activeResult.member.id !== "unknown" && (
                <div className="col-span-full pt-2 border-t border-white/20 flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      if (!requireOpenShift("إنشاء أو تجديد اشتراك")) return;
                      setSelectedMemberForSubscribe(activeResult.member);
                      setIsSubscribeDialogOpen(true);
                    }}
                    className="px-3 py-1.5 rounded-lg bg-white/20 hover:bg-white/30 text-white text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer"
                  >
                    <CreditCard className="h-3.5 w-3.5" />
                    <span>اشتراك / تجديد</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (!requireOpenShift("إصدار سند قبض")) return;
                      setVoucherDialogType("RECEIPT");
                      setVoucherDialogMember(activeResult.member);
                      setIsVoucherDialogOpen(true);
                    }}
                    className="px-3 py-1.5 rounded-lg bg-emerald-600/40 hover:bg-emerald-600/60 text-white text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer border border-emerald-400/50"
                  >
                    <ArrowDownLeft className="h-3.5 w-3.5" />
                    <span>سند قبض</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (!requireOpenShift("إصدار سند صرف")) return;
                      setVoucherDialogType("DISBURSEMENT");
                      setVoucherDialogMember(activeResult.member);
                      setIsVoucherDialogOpen(true);
                    }}
                    className="px-3 py-1.5 rounded-lg bg-red-600/40 hover:bg-red-600/60 text-white text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer border border-red-400/50"
                  >
                    <ArrowUpRight className="h-3.5 w-3.5" />
                    <span>سند صرف</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (!requireOpenShift("تسجيل خدمة")) return;
                      setServiceAttendanceInitialMember(activeResult.member);
                      setServiceAttendanceInitialTab("services");
                      setIsServiceAttendanceDialogOpen(true);
                    }}
                    className="px-3 py-1.5 rounded-lg bg-white/20 hover:bg-white/30 text-white text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer"
                  >
                    <Sparkles className="h-3.5 w-3.5" />
                    <span>تسجيل خدمة (InBody / سبا)</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (!requireOpenShift("تسجيل دعوة زائر")) return;
                      setServiceAttendanceInitialMember(activeResult.member);
                      setServiceAttendanceInitialTab("invitations");
                      setIsServiceAttendanceDialogOpen(true);
                    }}
                    className="px-3 py-1.5 rounded-lg bg-white/20 hover:bg-white/30 text-white text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer"
                  >
                    <Users className="h-3.5 w-3.5" />
                    <span>تسجيل دعوة زائر</span>
                  </button>
                </div>
              )}

              {/* Expiring Soon Banner */}
              {activeResult.expiringSoon && (
                <div className="col-span-full mt-1 bg-[#FFF1D6] text-[#6B4400] rounded-[10px] p-[10px_14px] font-bold text-sm flex items-center justify-between gap-2 shadow-sm">
                  <div className="flex items-center gap-2">
                    <AlertTriangle className="h-4 w-4 shrink-0 text-[#8A5A00]" />
                    <span>
                      الاشتراك ينتهي خلال{" "}
                      {activeResult.daysLeft ??
                        activeResult.subscription?.daysLeft ??
                        0}{" "}
                      أيام. اعرض التجديد على العضو الآن.
                    </span>
                  </div>
                  <Button
                    size="sm"
                    variant="default"
                    onClick={() => handleNextAction("renew")}
                  >
                    تجديد الاشتراك
                  </Button>
                </div>
              )}

              {/* Next Action Button (for Denied Scans) */}
              {!activeResult.allowed &&
                REASON_CONFIG[activeResult.reason]?.actionLabel && (
                  <div className="col-span-full mt-2 pt-3 border-t border-white/20 flex flex-col sm:flex-row items-center justify-between gap-3">
                    <span className="text-sm text-white/90">
                      السبب: {REASON_CONFIG[activeResult.reason]?.message}
                    </span>
                    <div className="flex items-center gap-2 w-full sm:w-auto">
                      <Button
                        variant="lime"
                        className="w-full sm:w-auto font-bold px-6 shadow-md"
                        onClick={() =>
                          handleNextAction(
                            REASON_CONFIG[activeResult.reason]!.actionType,
                          )
                        }
                      >
                        {REASON_CONFIG[activeResult.reason]!.actionLabel}
                      </Button>
                      <Button
                        variant="outline"
                        className="bg-transparent text-white border-white/40 hover:bg-white/10"
                        onClick={dismissResult}
                      >
                        إغلاق (Esc)
                      </Button>
                    </div>
                  </div>
                )}
            </div>
          </div>
        ) : (
          <section className="bg-white border-2 border-dashed border-[#E1E5DF] rounded-[18px] p-8 text-center flex flex-col items-center justify-center gap-2 text-[#5B6470] shadow-sm min-h-[160px]">
            <QrCode className="h-10 w-10 text-[#5B6470]/50" />
            <p className="text-base font-bold text-[#14181F]">
              جاهز لمسح الباركود
            </p>
            <p className="text-xs">
              امسح باركود العضو بجهاز المسح أو ابحث بالاسم أو الكود أو رقم
              الهاتف في الحقل أعلاه
            </p>
          </section>
        )}

        {/* Recent Check-ins Card (Dynamic from Mock Data AccessLog) */}
        <section className="bg-white border border-[#E1E5DF] rounded-[14px] p-[18px]">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-3">
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center bg-gray-100 p-0.5 rounded-lg border border-gray-200">
                <button
                  type="button"
                  onClick={() => setAttendanceLogTab("access")}
                  className={`px-3 py-1.5 rounded-md text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer ${
                    attendanceLogTab === "access"
                      ? "bg-white text-gray-900 shadow-sm"
                      : "text-gray-500 hover:text-gray-900"
                  }`}
                >
                  <QrCode className="h-3.5 w-3.5" />
                  <span>سجل دخول الصالة</span>
                  <span className="bg-gray-200 text-gray-700 text-[10px] px-1.5 py-0.2 rounded-full font-bold">
                    {accessLogs.length}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => setAttendanceLogTab("services")}
                  className={`px-3 py-1.5 rounded-md text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer ${
                    attendanceLogTab === "services"
                      ? "bg-white text-gray-900 shadow-sm"
                      : "text-gray-500 hover:text-gray-900"
                  }`}
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  <span>سجل الخدمات والدعوات</span>
                  <span className="bg-[#A2C76A] text-[#14181F] text-[10px] px-1.5 py-0.2 rounded-full font-black">
                    {serviceUsages.length + visitorAttendances.length}
                  </span>
                </button>
              </div>

              <span className="text-xs text-[#5B6470] font-medium hidden sm:inline">
                {selectedDate === todayDateStr
                  ? "سجل اليوم المباشر"
                  : `سجل حضور يوم (${selectedDate})`}
              </span>
            </div>

            {/* Date filter & Today quick button */}
            <div className="flex items-center gap-2">
              <div className="flex items-center gap-1.5 bg-gray-50 border border-gray-200 rounded-lg px-2.5 py-1 text-xs">
                <Calendar className="h-3.5 w-3.5 text-gray-500 shrink-0" />
                <span className="text-gray-500 font-medium">التاريخ:</span>
                <input
                  type="date"
                  value={selectedDate}
                  onChange={(e) => {
                    const newDate = e.target.value;
                    setSelectedDate(newDate);
                  }}
                  className="bg-transparent border-0 text-xs font-semibold text-gray-800 focus:outline-none cursor-pointer"
                />
              </div>
              {selectedDate !== todayDateStr && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setSelectedDate(todayDateStr)}
                  className="text-xs h-7 px-2.5 font-bold"
                >
                  اليوم
                </Button>
              )}
            </div>
          </div>

          {attendanceLogTab === "access" ? (
            accessLogs.length === 0 ? (
              <div className="py-8 text-center text-sm text-[#5B6470] border-t border-[#E1E5DF]">
                لا توجد عمليات حضور مسجلة في هذا التاريخ ({selectedDate})
              </div>
            ) : (
              <div className="flex flex-col">
                {accessLogs.map((log) => {
                  const timeStr = new Date(log.scannedAt).toLocaleTimeString(
                    "ar-EG",
                    {
                      hour: "2-digit",
                      minute: "2-digit",
                    },
                  );

                  const memberName =
                    log.memberName ||
                    (log as any).member?.name ||
                    (log as any).visitor?.name ||
                    "عضو غير مسجل";
                  const memberCode =
                    (log as any).memberCode || (log as any).member?.code;
                  const isVisitorLog = Boolean(
                    (log as any).isVisitor || log.reason === "DAY_PASS",
                  );
                  const visitorPhone =
                    (log as any).memberPhone || (log as any).visitor?.phone;
                  const visitorNationalId =
                    (log as any).visitorNationalId ||
                    (log as any).visitor?.nationalId;
                  const planName =
                    log.planName || (log as any).subscription?.plan?.name;
                  const hasDebt = ((log as any).memberRemainingDebt ?? 0) > 0;

                  return (
                    <div
                      key={log.id}
                      className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 py-3 border-t border-[#E1E5DF]"
                    >
                      <div className="flex flex-wrap items-center gap-2 flex-1 min-w-0">
                        <span className="font-bold text-[#14181F] text-sm">
                          {memberName}
                        </span>
                        {memberCode && (
                          <span className="text-[11px] text-[#5B6470] font-mono">
                            (كود: {memberCode})
                          </span>
                        )}
                        {isVisitorLog && (
                          <span className="inline-flex items-center gap-1 text-[11px] font-bold text-[#14181F] bg-[#C6F24E]/40 border border-[#14181F]/15 px-2 py-0.5 rounded-full shrink-0">
                            <Ticket className="h-3 w-3" />
                            <span>زائر · سيشن واحدة</span>
                          </span>
                        )}
                        {isVisitorLog && visitorPhone && (
                          <span className="text-[11px] text-[#5B6470] font-mono">
                            {visitorPhone}
                          </span>
                        )}
                        {isVisitorLog && visitorNationalId && (
                          <span className="text-[11px] text-[#5B6470] font-mono hidden sm:inline">
                            · قومي: {visitorNationalId}
                          </span>
                        )}
                        {planName && !isVisitorLog && (
                          <span className="text-xs text-[#5B6470] hidden sm:inline">
                            · {planName}
                          </span>
                        )}
                        {(log as any).isDuplicateToday && (
                          <span
                            className="inline-flex items-center gap-1 text-[11px] font-bold text-amber-800 bg-amber-50 border border-amber-300 px-2 py-0.5 rounded-full shrink-0"
                            title={`العضو لديه ${(log as any).scansCountToday || 2} عمليات دخول مسجلة اليوم`}
                          >
                            <AlertTriangle className="h-3 w-3 text-amber-600 shrink-0" />
                            <span>دخول مكرر اليوم</span>
                          </span>
                        )}
                        {hasDebt && (
                          <span
                            className="inline-flex items-center gap-1 text-[11px] font-bold text-red-700 bg-red-50 border border-red-200 px-2 py-0.5 rounded-full shrink-0"
                            title={`مديونية مستحقة على العضو: ${(((log as any).memberRemainingDebt || 0) / 100).toFixed(2)} ج.م`}
                          >
                            <span>
                              متبقي:{" "}
                              {(
                                ((log as any).memberRemainingDebt || 0) / 100
                              ).toFixed(2)}{" "}
                              ج.م
                            </span>
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <Badge
                          variant={
                            log.allowed
                              ? "g"
                              : log.reason === "CLASS_NOT_STARTED"
                                ? "w"
                                : "r"
                          }
                        >
                          {REASON_CONFIG[log.reason]?.message || log.reason}
                        </Badge>

                        {/* Action button: Show collect if member currently owes debt */}
                        {log.memberId && hasDebt && (
                          <Button
                            variant="lime"
                            size="sm"
                            onClick={() =>
                              handleCollectForMemberId(
                                log.memberId!,
                                memberName,
                              )
                            }
                            title={`تحصيل المبلغ المتبقي (${(((log as any).memberRemainingDebt || 0) / 100).toFixed(2)} ج.م)`}
                          >
                            تحصيل المتبقي
                          </Button>
                        )}

                        {!log.allowed &&
                          log.reason === "EXPIRED" &&
                          log.memberId && (
                            <Button
                              variant="default"
                              size="sm"
                              onClick={() =>
                                handleRenewForMemberId(log.memberId!)
                              }
                            >
                              تجديد
                            </Button>
                          )}

                        <span className="text-[13px] text-[#5B6470] tabular-nums ps-1">
                          {timeStr}
                        </span>

                        {/* Delete scan record / session recorder */}
                        <button
                          type="button"
                          onClick={() =>
                            setLogToDelete({ ...log, type: "access" })
                          }
                          className="text-gray-400 hover:text-red-600 p-1.5 rounded-lg hover:bg-red-50 transition-colors shrink-0 cursor-pointer"
                          title="حذف عملية الدخول"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )
          ) : (
            /* Services & Invitations Log Tab */
            (() => {
              const combinedItems = [
                ...serviceUsages.map((s) => ({
                  type: "service" as const,
                  id: s.id,
                  time: s.usedAt,
                  memberName: s.member?.name || "عضو",
                  memberCode: s.member?.code,
                  badgeLabel: s.service?.name || "خدمة",
                  badgeVariant: "g" as const,
                  detail: s.subscription
                    ? `مشمول باشتراك: ${s.subscription.planName}`
                    : "خدمة مباشرة بالنادي",
                })),
                ...visitorAttendances.map((v) => ({
                  type: "visitor" as const,
                  id: v.id,
                  time: v.checkInAt,
                  memberName: `الزائر: ${v.visitor?.name || "زائر"}`,
                  memberCode: v.visitor?.phone,
                  badgeLabel: v.invitedBy ? "دعوة زائر" : "سيشن واحدة (مدفوعة)",
                  badgeVariant: v.invitedBy ? ("w" as const) : ("g" as const),
                  detail: v.invitedBy
                    ? `بدعوة من: ${v.invitedBy?.name || "عضو"} (كود: ${v.invitedBy?.code || "---"}) · ${v.subscription?.plan?.name || "اشتراك العضو"}`
                    : `دخول يومي مدفوع${v.visitor?.nationalId ? ` · رقم قومي: ${v.visitor.nationalId}` : ""}`,
                })),
              ].sort(
                (a, b) =>
                  new Date(b.time).getTime() - new Date(a.time).getTime(),
              );

              if (combinedItems.length === 0) {
                return (
                  <div className="py-8 text-center text-sm text-[#5B6470] border-t border-[#E1E5DF]">
                    لا توجد خدمات أو دعوات مسجلة في هذا التاريخ ({selectedDate})
                  </div>
                );
              }

              return (
                <div className="flex flex-col">
                  {combinedItems.map((item) => {
                    const timeStr = new Date(item.time).toLocaleTimeString(
                      "ar-EG",
                      {
                        hour: "2-digit",
                        minute: "2-digit",
                      },
                    );

                    return (
                      <div
                        key={`${item.type}-${item.id}`}
                        className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 py-3 border-t border-[#E1E5DF]"
                      >
                        <div className="flex flex-wrap items-center gap-2 flex-1 min-w-0">
                          <div className="h-7 w-7 rounded-lg bg-gray-100 flex items-center justify-center shrink-0">
                            {item.type === "service" ? (
                              <Sparkles className="h-4 w-4 text-[#62734b]" />
                            ) : (
                              <Users className="h-4 w-4 text-purple-600" />
                            )}
                          </div>
                          <span className="font-bold text-[#14181F] text-sm">
                            {item.memberName}
                          </span>
                          {item.memberCode && (
                            <span className="text-[11px] text-[#5B6470] font-mono">
                              ({item.memberCode})
                            </span>
                          )}
                          <span className="text-xs text-[#5B6470]">
                            · {item.detail}
                          </span>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          <Badge variant={item.badgeVariant}>
                            {item.badgeLabel}
                          </Badge>

                          <span className="text-[13px] text-[#5B6470] tabular-nums ps-1">
                            {timeStr}
                          </span>

                          <button
                            type="button"
                            onClick={() =>
                              setLogToDelete({
                                id: item.id,
                                type: item.type,
                                memberName: item.memberName,
                                scannedAt: item.time,
                              })
                            }
                            className="text-gray-400 hover:text-red-600 p-1.5 rounded-lg hover:bg-red-50 transition-colors shrink-0 cursor-pointer"
                            title="حذف هذا السجل واستعادة الرصيد"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              );
            })()
          )}
        </section>
      </main>

      {/* Right Column: Today's Classes Panel (340px) with Independent Scroll */}
      <aside className="p-6 md:p-[26px_22px] flex flex-col gap-[14px] border-inline-start border-[#E1E5DF] bg-white lg:h-full lg:overflow-y-auto min-h-0 shrink-0">
        <div className="flex items-center justify-between pb-2 border-b border-[#E1E5DF]">
          <h3 className="text-base font-bold text-[#14181F]">حصص اليوم</h3>
          <span className="text-xs text-[#5B6470] font-medium">
            {todayFormatted}
          </span>
        </div>

        {isLoadingClasses ? (
          <div className="p-6 text-center text-sm text-[#5B6470]">
            جاري تحميل الحصص...
          </div>
        ) : todayClasses.length === 0 ? (
          <div className="p-6 text-center text-sm text-[#5B6470]">
            لا توجد حصص مجدولة اليوم
          </div>
        ) : (
          todayClasses.map((cls) => {
            const isStarted =
              cls.status === "IN_PROGRESS" ||
              (cls.status as string) === "RUNNING";
            const isEnded = cls.status === "ENDED";
            const isCancelled = cls.status === "CANCELLED";
            const coachDisplayName =
              cls.coachName || (cls as any).coach?.name || "بدون مدرب";
            const enrolledCount =
              cls.enrolledMembersCount ?? (cls as any).registeredCount ?? 0;
            const startTimeStr = cls.effectiveStartTime || cls.startTime || "";

            return (
              <div
                key={cls.id}
                className="bg-white border border-[#E1E5DF] rounded-[14px] p-[18px] flex flex-col gap-1 transition-shadow hover:shadow-subtle"
              >
                <div className="flex items-center justify-between gap-2">
                  <b className="text-[15px] font-bold text-[#14181F]">
                    {cls.name}
                  </b>
                  <Badge
                    variant={
                      isCancelled
                        ? "r"
                        : isStarted
                          ? "g"
                          : isEnded
                            ? "default"
                            : "w"
                    }
                  >
                    {isCancelled
                      ? "ملغاة"
                      : isStarted
                        ? "جارية"
                        : isEnded
                          ? "منتهية"
                          : "لم تبدأ"}
                  </Badge>
                </div>

                <p className="text-[13px] text-[#5B6470] my-1.5">
                  {isCancelled
                    ? "تم إلغاء الحصة اليوم"
                    : isStarted
                      ? `بدأت ${startTimeStr} · مسجل ${enrolledCount}`
                      : isEnded
                        ? "انتهت الحصة وأُغلق الحضور"
                        : `المدرب: ${coachDisplayName} · ${enrolledCount} مسجل`}
                </p>

                {/* Class Control Buttons */}
                {!isCancelled && !isEnded && (
                  <div>
                    {!isStarted ? (
                      <Button
                        variant="lime"
                        className="w-full mt-1 font-bold"
                        onClick={() => handleStartClass(cls.id)}
                      >
                        <Play className="h-4 w-4 me-1.5 fill-current" />
                        <span>ابدأ الكلاس</span>
                      </Button>
                    ) : (
                      <Button
                        variant="default"
                        className="w-full mt-1 font-bold"
                        onClick={() => handleEndClass(cls.id)}
                      >
                        <Square className="h-4 w-4 me-1.5 fill-current" />
                        <span>إنهاء الكلاس</span>
                      </Button>
                    )}
                  </div>
                )}
              </div>
            );
          })
        )}
      </aside>

      {/* Blocked Member Reason Dialog */}
      <Dialog
        isOpen={!!blockedReasonDialog}
        onClose={() => {
          setBlockedReasonDialog(null);
          focusInput();
        }}
        title="تفاصيل قرار حظر العضو"
        description="سجل المخالفة الإدارية الصادرة بحق هذا العضو"
      >
        <div className="space-y-4 pt-2">
          <div className="p-4 rounded-xl bg-[#FDE7E4] text-[#8F1F18] border border-[#B3261E]/30 space-y-1">
            <b className="text-sm font-bold block">سبب الحظر المسجل:</b>
            <p className="text-sm">{blockedReasonDialog}</p>
          </div>
          <div className="flex justify-end pt-2">
            <Button
              variant="default"
              onClick={() => {
                setBlockedReasonDialog(null);
                focusInput();
              }}
            >
              إغلاق
            </Button>
          </div>
        </div>
      </Dialog>

      {/* Quick Subscribe & Renew Dialog */}
      <QuickSubscribeDialog
        isOpen={isSubscribeDialogOpen}
        onClose={() => {
          setIsSubscribeDialogOpen(false);
          focusInput();
        }}
        member={selectedMemberForSubscribe}
        onSuccess={async () => {
          setIsSubscribeDialogOpen(false);
          if (selectedMemberForSubscribe?.code) {
            await handleScanSubmit(selectedMemberForSubscribe.code);
          }
        }}
        onOpenPos={(memberId) => {
          setIsSubscribeDialogOpen(false);
          router.push(`/pos?memberId=${memberId}`);
        }}
      />

      {/* Collect Balance Dialog */}
      {collectInvoice && collectMember && (
        <CollectBalanceDialog
          isOpen={isCollectBalanceOpen}
          onClose={() => {
            setIsCollectBalanceOpen(false);
            setCollectInvoice(null);
            setCollectMember(null);
            focusInput();
          }}
          invoice={collectInvoice}
          member={collectMember}
          onSuccess={async () => {
            setIsCollectBalanceOpen(false);
            const savedMemberCode = collectMember?.code;
            const savedMemberId = collectMember?.id;
            const shouldRescan = collectTriggeredFromDeniedScan;

            setCollectInvoice(null);
            setCollectMember(null);
            setCollectTriggeredFromDeniedScan(false);

            toast({
              title: "تم تحصيل المبلغ بنجاح",
              description: "تم سداد المستحقات وتحديث حالة العضو بنجاح",
              variant: "success",
            });

            // 1. Immediately reload access logs so debt badge & collect button disappear on the spot without refresh
            try {
              const updatedLogs = await scanApi.listAccessLogs({
                date: selectedDate,
              });
              setAccessLogs(updatedLogs);
            } catch {
              // fallback
            }

            // 2. Clear debt indicator on activeResult if activeResult is showing this member
            if (activeResult && activeResult.member?.id === savedMemberId) {
              setActiveResult((prev) =>
                prev
                  ? {
                      ...prev,
                      member: prev.member
                        ? { ...prev.member, remainingDebt: 0 }
                        : prev.member,
                    }
                  : null,
              );
            }

            // 3. ONLY re-scan if collection was initiated from a denied scan banner!
            if (shouldRescan && savedMemberCode) {
              await handleScanSubmit(savedMemberCode);
            } else {
              focusInput();
            }
          }}
        />
      )}

      {/* Create Member Dialog */}
      <CreateMemberDialog
        isOpen={isCreateMemberOpen}
        onClose={() => {
          setIsCreateMemberOpen(false);
          focusInput();
        }}
        onSuccess={(newMember) => {
          setIsCreateMemberOpen(false);
          setDropdownMembers((prev) =>
            prev.some((m) => m.id === newMember.id)
              ? prev
              : [newMember, ...prev],
          );
          setMembersTotal((prev) =>
            hasLoadedInitialMembersRef.current ? prev + 1 : prev,
          );
          toast({
            title: "تم تسجيل العضو بنجاح",
            description: `كود العضو الجديد: ${newMember.code}`,
            variant: "success",
          });
          setSelectedMemberForSubscribe(newMember);
          setIsSubscribeDialogOpen(true);
        }}
      />

      {/* Cash & Electronic Voucher Dialog (سند قبض / صرف نقدي وإلكتروني) */}
      <CashVoucherDialog
        isOpen={isVoucherDialogOpen}
        onClose={() => {
          setIsVoucherDialogOpen(false);
          focusInput();
        }}
        initialType={voucherDialogType}
        initialMember={voucherDialogMember}
        onSuccess={() => {
          setIsVoucherDialogOpen(false);
          focusInput();
          loadData();
        }}
      />

      {/* Info Details Dialog */}
      <Dialog
        isOpen={!!infoDialog}
        onClose={() => {
          setInfoDialog(null);
          focusInput();
        }}
        title={infoDialog?.title || "تنبيه"}
        description="تفاصيل اشتراك ومواعيد العضو"
      >
        <div className="space-y-4 pt-2">
          <div className="p-4 rounded-xl bg-[#F6F8F5] text-[#14181F] border border-[#E1E5DF] text-sm font-medium">
            {infoDialog?.message}
          </div>
          <div className="flex justify-end pt-2">
            <Button
              variant="default"
              onClick={() => {
                setInfoDialog(null);
                focusInput();
              }}
            >
              إغلاق
            </Button>
          </div>
        </div>
      </Dialog>

      {/* Multi-Subscription Selection Disambiguation Dialog */}
      {disambiguationData && (
        <Dialog
          isOpen={Boolean(disambiguationData)}
          onClose={() => {
            const r = disambiguationData.result;
            setDisambiguationData(null);
            setActiveResult(r);
            setScanQuery("");
          }}
          title={`تسجيل الدخول: ${disambiguationData.result.member?.name || "العضو"}`}
          description="العضو لديه أكثر من اشتراك ساري الآن. اختر نوع الحضور لتسجيله في تقرير الوردية:"
        >
          <div className="space-y-3 pt-2">
            <div className="p-3 bg-amber-50 border border-amber-200 rounded-2xl flex items-center gap-2.5 text-xs text-amber-900 font-medium">
              <Sparkles className="h-5 w-5 text-amber-600 shrink-0" />
              <span>
                يمتلك العضو عضويات متعددة نشطة في نفس الوقت (مثل الجيم والكلاس).
                يرجى الضغط على النشاط المطلوب لتسجيل الحضور به:
              </span>
            </div>

            <div className="space-y-2.5">
              {disambiguationData.result.activeSubscriptions?.map((sub) => {
                const isClass = sub.kind === "CLASS";
                const isPt = sub.kind === "PT";

                return (
                  <button
                    key={sub.id}
                    type="button"
                    onClick={() =>
                      handleSelectSubscription(
                        disambiguationData.query,
                        sub.id,
                        disambiguationData.confirmDuplicate,
                      )
                    }
                    className={`w-full text-right p-4 rounded-2xl border-2 transition-all flex items-center justify-between group cursor-pointer ${
                      isClass
                        ? "border-emerald-200 bg-emerald-50/30 hover:border-emerald-500 hover:bg-emerald-50"
                        : isPt
                          ? "border-blue-200 bg-blue-50/30 hover:border-blue-500 hover:bg-blue-50"
                          : "border-[#E1E5DF] bg-white hover:border-[#14181F] hover:bg-[#F2F4F1]"
                    }`}
                  >
                    <div className="flex items-center gap-3">
                      <div
                        className={`h-11 w-11 rounded-2xl flex items-center justify-center font-bold shrink-0 ${
                          isClass
                            ? "bg-emerald-600 text-white"
                            : isPt
                              ? "bg-blue-600 text-white"
                              : "bg-[#14181F] text-[#C6F24E]"
                        }`}
                      >
                        {isClass ? (
                          <Users className="h-5 w-5" />
                        ) : isPt ? (
                          <Target className="h-5 w-5" />
                        ) : (
                          <Dumbbell className="h-5 w-5" />
                        )}
                      </div>
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="font-bold text-sm text-[#14181F]">
                            {isClass
                              ? `حضور كلاس: ${sub.className || sub.planName}`
                              : isPt
                                ? `جلسة تدريب خاص (PT)`
                                : `دخول صالة الجيم (عام)`}
                          </span>
                          <span
                            className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                              isClass
                                ? "bg-emerald-100 text-emerald-800"
                                : isPt
                                  ? "bg-blue-100 text-blue-800"
                                  : "bg-gray-100 text-gray-800"
                            }`}
                          >
                            {sub.planName}
                          </span>
                        </div>

                        <div className="text-xs text-[#5B6470] mt-1 flex flex-wrap items-center gap-2">
                          {isClass && sub.classTime && (
                            <span className="font-bold text-emerald-700 flex items-center gap-1">
                              <Clock className="h-3 w-3" />
                              <span>الموعد: {sub.classTime}</span>
                            </span>
                          )}
                          {sub.coachName && (
                            <span>الكابتن: {sub.coachName}</span>
                          )}
                          {sub.sessionsLeft !== undefined &&
                            sub.sessionsLeft !== null && (
                              <span>متبقي {sub.sessionsLeft} جلسة</span>
                            )}
                          {sub.daysLeft !== undefined && (
                            <span>متبقي {sub.daysLeft} يوم</span>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-1 text-xs font-bold text-emerald-700 shrink-0">
                      <span>تسجيل</span>
                      <ArrowRight className="h-3.5 w-3.5 rotate-180" />
                    </div>
                  </button>
                );
              })}
            </div>

            <div className="flex items-center justify-between pt-3 border-t border-[#E1E5DF]">
              <span className="text-xs text-[#5B6470]">
                أو المتابعة بالحساب الافتراضي التلقائي:
              </span>
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  const r = disambiguationData.result;
                  setDisambiguationData(null);
                  setActiveResult(r);
                  setScanQuery("");
                }}
              >
                الدخول التلقائي
              </Button>
            </div>
          </div>
        </Dialog>
      )}

      {/* Same-Day Duplicate Entry Confirmation Dialog */}
      {duplicateConfirmData && (
        <Dialog
          isOpen={Boolean(duplicateConfirmData)}
          onClose={() => {
            setDuplicateConfirmData(null);
            setScanQuery("");
            focusInput();
          }}
          title="تأكيد تسجيل دخول مكرر اليوم"
          description="تنبيه تكرار الدخول لنفس العضو في نفس اليوم"
        >
          <div className="space-y-4 pt-2" dir="rtl">
            <div className="p-4 bg-amber-50 border-2 border-amber-300 rounded-2xl flex items-start gap-3.5 text-amber-950">
              <div className="h-10 w-10 rounded-xl bg-amber-400 text-amber-950 flex items-center justify-center shrink-0 font-bold mt-0.5 shadow-sm">
                <AlertTriangle className="h-6 w-6" />
              </div>
              <div className="flex-1 space-y-1.5">
                <div className="flex items-center gap-2 flex-wrap">
                  <h4 className="font-extrabold text-base text-amber-950">
                    العضو قام بالدخول مسبقاً اليوم!
                  </h4>
                  <span className="bg-amber-400 text-amber-950 text-xs font-black px-2.5 py-0.5 rounded-full">
                    دخل {duplicateConfirmData.result.scansCountToday || 1} مرات
                    اليوم
                  </span>
                </div>
                <p className="text-xs text-amber-900/90 leading-relaxed">
                  العضو:{" "}
                  <span className="font-bold text-amber-950">
                    {duplicateConfirmData.result.member?.name}
                  </span>{" "}
                  (كود:{" "}
                  <span className="font-mono font-bold">
                    {duplicateConfirmData.result.member?.code}
                  </span>
                  )
                </p>
                {duplicateConfirmData.result.lastScanTimeToday && (
                  <p className="text-xs text-amber-900/80 font-medium">
                    آخر تسجيل دخول له كان في تمام الساعة:{" "}
                    <span className="font-bold text-amber-950 font-mono">
                      {new Date(
                        duplicateConfirmData.result.lastScanTimeToday,
                      ).toLocaleTimeString("ar-EG", {
                        hour: "2-digit",
                        minute: "2-digit",
                      })}
                    </span>
                  </p>
                )}
                {duplicateConfirmData.result.planName && (
                  <p className="text-xs text-amber-900/80">
                    نوع الاشتراك:{" "}
                    <span className="font-bold text-amber-950">
                      {duplicateConfirmData.result.planName}
                    </span>
                  </p>
                )}
              </div>
            </div>

            <div className="p-3 bg-gray-50 border border-gray-200 rounded-xl text-xs text-gray-600 leading-relaxed">
              💡 <b>ملاحظة:</b> لم يتم تسجيل حركة الحضور حتى الآن ولم يتم خصم أي
              جلسات من اشتراك العضو. يمكنك تأكيد تسجيل حركة دخول إضافية، أو
              إلغاء العملية لمنع تكرار الدخول.
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-[#E1E5DF]">
              <Button
                variant="outline"
                onClick={() => {
                  setDuplicateConfirmData(null);
                  setScanQuery("");
                  focusInput();
                  toast({
                    title: "تم إلغاء عملية الدخول",
                    description: "لم يتم تسجيل أي حركة حضور أو خصم أي حصة",
                    variant: "info",
                  });
                }}
                className="font-medium"
              >
                إلغاء / عدم التسجيل
              </Button>

              <Button
                variant="lime"
                onClick={async () => {
                  const data = duplicateConfirmData;
                  setDuplicateConfirmData(null);
                  await handleScanSubmit(data.query, data.specificSubId, true);
                }}
                className="font-bold flex items-center gap-1.5 shadow-sm"
              >
                <CheckCircle2 className="h-4 w-4" />
                <span>تسجيل الدخول على أي حال</span>
              </Button>
            </div>
          </div>
        </Dialog>
      )}

      {/* Delete Access / Service / Visitor Log Confirmation Dialog */}
      {logToDelete && (
        <Dialog
          isOpen={Boolean(logToDelete)}
          onClose={() => setLogToDelete(null)}
          title={
            logToDelete.type === "service"
              ? "إلغاء تسجيل حضور الخدمة"
              : logToDelete.type === "visitor"
                ? "إلغاء تسجيل حضور الزائر (الدعوة)"
                : "حذف سجل الدخول"
          }
          description="تأكيد حذف العملية واستعادة الرصيد"
        >
          <div className="space-y-4 pt-2" dir="rtl">
            <div className="p-3.5 bg-red-50 border border-red-200 rounded-2xl flex items-center gap-3 text-red-900 text-xs font-medium">
              <AlertTriangle className="h-5 w-5 text-red-600 shrink-0" />
              <div>
                <p className="font-bold text-red-950 text-sm">
                  هل أنت متأكد من حذف هذا السجل؟
                </p>
                <p className="text-red-800/90 mt-0.5">
                  البيان:{" "}
                  <span className="font-bold text-red-950">
                    {logToDelete.memberName || "سجل غير محدد"}
                  </span>{" "}
                  · الوقت:{" "}
                  <span className="font-mono">
                    {new Date(
                      logToDelete.scannedAt || logToDelete.time || Date.now(),
                    ).toLocaleTimeString("ar-EG", {
                      hour: "2-digit",
                      minute: "2-digit",
                    })}
                  </span>
                </p>
              </div>
            </div>

            <p className="text-xs text-[#5B6470] leading-relaxed">
              {logToDelete.type === "service"
                ? "سيتم إزالة تسجيل حضور الخدمة واستعادة رصيد الخدمة المشمول في الباقة تلقائياً إلى رصيد العضو."
                : logToDelete.type === "visitor"
                  ? "سيتم إزالة تسجيل حضور الزائر واستعادة رصيد الدعوة تلقائياً إلى رصيد العضو الداعي."
                  : "سيتم إزالة هذا السجل نهائياً من سجلات الحضور. إذا كانت هذه العملية قد خصمت حصة من اشتراك العضو، فسيتم استعادة الحصة تلقائياً إلى رصيده."}
            </p>

            <div className="flex items-center justify-end gap-2 pt-3 border-t border-[#E1E5DF]">
              <Button
                variant="outline"
                size="sm"
                onClick={() => setLogToDelete(null)}
                disabled={isDeletingLog}
              >
                إلغاء
              </Button>
              <Button
                variant="destructive"
                size="sm"
                onClick={handleConfirmDeleteLog}
                disabled={isDeletingLog}
                className="bg-[#B3261E] hover:bg-[#971f18] text-white font-bold"
              >
                {isDeletingLog ? "جاري الحذف..." : "تأكيد الحذف"}
              </Button>
            </div>
          </div>
        </Dialog>
      )}

      {/* Single Session / Walk-in Day Pass Dialog */}
      <SingleSessionDialog
        isOpen={isSingleSessionOpen}
        onClose={() => {
          setIsSingleSessionOpen(false);
          focusInput();
        }}
        onSuccess={async () => {
          await loadData();
          focusInput();
        }}
      />

      {/* Service Attendance & Visitor Invitations Dialog */}
      <ServiceAttendanceDialog
        isOpen={isServiceAttendanceDialogOpen}
        onClose={() => {
          setIsServiceAttendanceDialogOpen(false);
          focusInput();
        }}
        initialMember={serviceAttendanceInitialMember}
        initialTab={serviceAttendanceInitialTab}
        onSuccess={async () => {
          await loadData();
        }}
      />

      {/* Zoomed Member Photo Modal for Reception Face ID Check */}
      {zoomedPhoto && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/85 backdrop-blur-sm animate-in fade-in duration-150"
          onClick={() => setZoomedPhoto(null)}
          dir="rtl"
        >
          <div
            className="relative max-w-md w-full bg-white rounded-3xl p-4 shadow-2xl overflow-hidden flex flex-col items-center"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="w-full flex items-center justify-between pb-3 border-b border-gray-100 mb-3">
              <span className="text-sm font-bold text-gray-900 flex items-center gap-2">
                <span>📸 مطابقة وجه العضو (التحقق الأمني)</span>
              </span>
              <button
                onClick={() => setZoomedPhoto(null)}
                className="text-gray-400 hover:text-black p-1.5 rounded-full hover:bg-gray-100 transition-colors"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <img
              src={zoomedPhoto}
              alt="صورة العضو مكبرة"
              className="w-full max-h-[70vh] object-cover rounded-2xl border border-gray-200 shadow-md"
            />
            <p className="mt-3 text-xs text-gray-500 font-medium text-center">
              تأكد من مطابقة ملامح المشترك الحاضر أمامك مع الصورة المسجلة
              بالنظام قبل السماح بالدخول.
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
