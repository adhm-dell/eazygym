"use client";

import React, { useState, useEffect, useMemo } from "react";
import {
  Clock,
  Printer,
  Plus,
  AlertTriangle,
  Lock,
  Unlock,
  ShieldAlert,
  CreditCard,
  Smartphone,
  Wallet as WalletIcon,
  Users,
  Coins,
  Receipt,
  CheckCircle2,
  Check,
  ShieldCheck,
} from "lucide-react";
import { useToast, Button, Dialog,
  SearchableSelect,
} from "@gym/ui";
import { useShift } from "../../../lib/shift-context";
import { shiftApi } from "../../../features/shift/api";
import { formatMoney } from "../../../lib/money";
import { CloseShiftDialog } from "../../../features/shift/components/close-shift-dialog";
import { ShiftReportModal } from "../../../features/shift/components/shift-report-modal";
import { AddExpenseDialog } from "../../../features/shift/components/add-expense-dialog";
import { AdminSettlementReceiptModal } from "../../../features/shift/components/admin-settlement-receipt-modal";
import type { Shift, ShiftReport, Staff } from "@gym/contracts";

export default function ShiftManagementPage() {
  const { toast } = useToast();
  const {
    shift: currentShift,
    isOpen: isShiftOpen,
    openShiftModal,
    refreshShift,
    currentUser,
  } = useShift();

  const [activeTab, setActiveTab] = useState<"current" | "branch" | "history" | "settlement">("current");
  const [report, setReport] = useState<ShiftReport | null>(null);

  // Modals
  const [isCloseModalOpen, setIsCloseModalOpen] = useState(false);
  const [isReportModalOpen, setIsReportModalOpen] = useState(false);
  const [isAddExpenseOpen, setIsAddExpenseOpen] = useState(false);
  const [isCloseAllModalOpen, setIsCloseAllModalOpen] = useState(false);
  const [closeAllNote, setCloseAllNote] = useState("إقفال نهاية اليوم من الإدارة");
  const [isSubmittingCloseAll, setIsSubmittingCloseAll] = useState(false);

  // Selected shift for viewing report
  const [selectedReport, setSelectedReport] = useState<ShiftReport | null>(null);
  const [isViewPastReportOpen, setIsViewPastReportOpen] = useState(false);

  // Shifts List for Branch & History
  const [allShifts, setAllShifts] = useState<(Shift & { staff?: Staff; closedBy?: Staff | null })[]>([]);
  const [historyStaffFilter, setHistoryStaffFilter] = useState("");
  const [historyVarianceOnly, setHistoryVarianceOnly] = useState(false);
  const [historySettlementFilter, setHistorySettlementFilter] = useState<"all" | "unsettled" | "settled">("all");
  const [allStaffList, setAllStaffList] = useState<Staff[]>([]);

  // Admin Shift Settlement States
  const [settlementSubTab, setSettlementSubTab] = useState<"pending" | "history">("pending");
  const [adminSettlements, setAdminSettlements] = useState<any[]>([]);
  const [isLoadingSettlements, setIsLoadingSettlements] = useState(false);
  const [selectedSettlementForReceipt, setSelectedSettlementForReceipt] = useState<any | null>(null);
  const [isSettlementReceiptOpen, setIsSettlementReceiptOpen] = useState(false);

  const [selectedShiftIds, setSelectedShiftIds] = useState<string[]>([]);
  const [settlementNote, setSettlementNote] = useState("");
  const [isSubmittingSettlement, setIsSubmittingSettlement] = useState(false);
  const [settlementPreview, setSettlementPreview] = useState<{
    shifts: any[];
    totals: any;
    expenses: any[];
    vouchers: any[];
  } | null>(null);
  const [isLoadingPreview, setIsLoadingPreview] = useState(false);

  // Current Shift Transactions Sub-filter
  const [txFilter, setTxFilter] = useState<"all" | "payments" | "expenses" | "vouchers">("all");

  const isAdmin = currentUser?.role === "GYM_ADMIN" || currentUser?.role === "SUPER_ADMIN";

  // Load current shift report
  const loadReport = async () => {
    if (!currentShift) {
      setReport(null);
      return;
    }
    try {
      const rep = await shiftApi.getShiftReport(currentShift.id);
      setReport(rep);
    } catch {
      // shift might be closed or empty
    }
  };

  // Load all shifts and staff
  const loadAllShifts = async () => {
    try {
      const [shifts, staff] = await Promise.all([
        shiftApi.listShifts(),
        shiftApi.listStaff(),
      ]);
      setAllShifts(shifts);
      setAllStaffList(staff);
    } catch (err: any) {
      toast({ title: "خطأ", description: err.message, variant: "error" });
    }
  };

  const loadAdminSettlements = async () => {
    if (!isAdmin) return;
    setIsLoadingSettlements(true);
    try {
      const list = await shiftApi.listAdminSettlements();
      setAdminSettlements(list || []);
    } catch (err: any) {
      console.error("Failed to load admin settlements:", err);
    } finally {
      setIsLoadingSettlements(false);
    }
  };

  const handleViewSettlementReceipt = async (settlement: any) => {
    try {
      const full = await shiftApi.getAdminSettlement(settlement.settlementId || settlement.batchId);
      setSelectedSettlementForReceipt(full);
    } catch {
      setSelectedSettlementForReceipt(settlement);
    }
    setIsSettlementReceiptOpen(true);
  };

  useEffect(() => {
    loadReport();
    loadAllShifts();
    if (isAdmin) {
      loadAdminSettlements();
    }
  }, [currentShift?.id, isShiftOpen, isAdmin]);

  // Fetch admin preview settlement breakdown (totals, expenses, vouchers)
  useEffect(() => {
    if (selectedShiftIds.length === 0) {
      setSettlementPreview(null);
      return;
    }
    let isCancelled = false;
    setIsLoadingPreview(true);
    shiftApi
      .adminPreviewSettlement(selectedShiftIds)
      .then((data) => {
        if (!isCancelled) {
          setSettlementPreview(data);
        }
      })
      .catch((err) => {
        if (!isCancelled) {
          console.error("Failed to load settlement preview", err);
        }
      })
      .finally(() => {
        if (!isCancelled) {
          setIsLoadingPreview(false);
        }
      });
    return () => {
      isCancelled = true;
    };
  }, [selectedShiftIds]);

  // Handle Admin Close All
  const handleConfirmCloseAll = async () => {
    if (!closeAllNote.trim()) {
      toast({ title: "بيانات ناقصة", description: "يرجى كتابة سبب الإقفال الجماعي", variant: "warning" });
      return;
    }
    setIsSubmittingCloseAll(true);
    try {
      const closed = await shiftApi.adminCloseAllShifts(closeAllNote.trim(), currentUser?.id);
      toast({
        title: "تم الإقفال الجماعي بنجاح",
        description: `تم إقفال ${closed.length} وردية مفتوحة بواسطة الإدارة وتجميد كاش الدرج`,
        variant: "success",
      });
      setIsCloseAllModalOpen(false);
      await refreshShift();
      await loadAllShifts();
    } catch (err: any) {
      toast({ title: "خطأ في الإقفال الجماعي", description: err.message, variant: "error" });
    } finally {
      setIsSubmittingCloseAll(false);
    }
  };

  // Open past shift report
  const handleViewShiftReport = async (shiftId: string) => {
    try {
      const rep = await shiftApi.getShiftReport(shiftId);
      setSelectedReport(rep);
      setIsViewPastReportOpen(true);
    } catch (err: any) {
      toast({ title: "تعذر فتح التقرير", description: err.message, variant: "error" });
    }
  };

  // Open Shifts across branch
  const openShiftsList = useMemo(() => {
    return allShifts.filter((s) => s.status === "OPEN");
  }, [allShifts]);

  // Pending Settlement Shifts (Unsettled shifts across branch)
  const pendingSettlementShifts = useMemo(() => {
    return allShifts.filter((s) => !s.isSettled);
  }, [allShifts]);

  // Selected Shifts Summary
  const selectedShiftsSummary = useMemo(() => {
    const selected = allShifts.filter((s) => selectedShiftIds.includes(s.id));
    let totalOpeningCash = 0;
    let totalExpectedCash = 0;
    let totalCountedCash = 0;
    let totalVariance = 0;

    for (const s of selected) {
      totalOpeningCash += s.openingCash || 0;
      const exp = s.expectedCash ?? s.openingCash ?? 0;
      const cnt = s.countedCash !== null ? s.countedCash : exp;
      totalExpectedCash += exp;
      totalCountedCash += cnt;
      totalVariance += (s.variance ?? (cnt - exp));
    }

    return {
      selectedShifts: selected,
      count: selected.length,
      totalOpeningCash,
      totalExpectedCash,
      totalCountedCash,
      totalVariance,
    };
  }, [allShifts, selectedShiftIds]);

  const toggleSelectShift = (id: string) => {
    setSelectedShiftIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const handleToggleSelectAll = () => {
    if (selectedShiftIds.length === pendingSettlementShifts.length) {
      setSelectedShiftIds([]);
    } else {
      setSelectedShiftIds(pendingSettlementShifts.map((s) => s.id));
    }
  };

  const handleConfirmAdminSettlement = async () => {
    if (selectedShiftIds.length === 0) {
      toast({
        title: "تنبيه",
        description: "يرجى تحديد وردية واحدة على الأقل للاستلام والمراجعة",
        variant: "warning",
      });
      return;
    }
    setIsSubmittingSettlement(true);
    try {
      const res = await shiftApi.adminSettleShifts({
        shiftIds: selectedShiftIds,
        note: settlementNote.trim() || undefined,
      });
      toast({
        title: "تم استلام العهدة وتصفير الدرج بنجاح",
        description: `تم إقفال وتسوية ${selectedShiftIds.length} وردية وتوريد المبلغ للخزينة الرئيسية`,
        variant: "success",
      });
      setSelectedShiftIds([]);
      setSettlementNote("");
      await loadAllShifts();
      await refreshShift();
      await loadAdminSettlements();

      if (res?.settlement) {
        setSelectedSettlementForReceipt(res.settlement);
        setIsSettlementReceiptOpen(true);
      }
    } catch (err: any) {
      toast({
        title: "خطأ في التسوية",
        description: err.message,
        variant: "error",
      });
    } finally {
      setIsSubmittingSettlement(false);
    }
  };

  // History filtered
  const filteredHistory = useMemo(() => {
    let list = allShifts.filter((s) => s.status === "CLOSED");
    if (historyStaffFilter) {
      list = list.filter((s) => s.staffId === historyStaffFilter);
    }
    if (historyVarianceOnly) {
      list = list.filter((s) => s.variance !== null && s.variance !== 0);
    }
    if (historySettlementFilter === "unsettled") {
      list = list.filter((s) => !s.isSettled);
    } else if (historySettlementFilter === "settled") {
      list = list.filter((s) => s.isSettled);
    }
    return list;
  }, [allShifts, historyStaffFilter, historyVarianceOnly, historySettlementFilter]);

  // Current Shift Combined Records
  const combinedRecords = useMemo(() => {
    if (!report) return [];
    const list: {
      id: string;
      kind: "PAYMENT" | "EXPENSE" | "RECEIPT_VOUCHER" | "DISBURSEMENT_VOUCHER";
      title: string;
      category?: string;
      amount: number;
      isPositive: boolean;
      method: string;
      timestamp: string;
      actor: string;
    }[] = [];

    // Payments
    (report?.records?.payments || []).forEach((p) => {
      list.push({
        id: p.id,
        kind: "PAYMENT",
        title: p.note || `سداد فاتورة #${p.invoiceId || ""}`,
        amount: p.amount,
        isPositive: true,
        method: p.method,
        timestamp: p.createdAt,
        actor: "الاستقبال",
      });
    });

    // Expenses
    (report?.records?.expenses || []).forEach((e) => {
      list.push({
        id: e.id,
        kind: "EXPENSE",
        title: e.description || e.category,
        category: e.category,
        amount: e.amount,
        isPositive: false,
        method: e.paidFromDrawer ? "الخزينة (درج الكاش)" : "حساب الصالة",
        timestamp: e.createdAt,
        actor: e.createdBy?.name || "المشغل",
      });
    });

    // Vouchers
    (report?.records?.vouchers || []).forEach((v) => {
      const isReceipt = v.type === "RECEIPT";
      list.push({
        id: v.id,
        kind: isReceipt ? "RECEIPT_VOUCHER" : "DISBURSEMENT_VOUCHER",
        title: v.reason,
        amount: v.amount,
        isPositive: isReceipt,
        method: v.method,
        timestamp: v.createdAt,
        actor: "الخزينة",
      });
    });

    list.sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());

    if (txFilter === "payments") return list.filter((x) => x.kind === "PAYMENT");
    if (txFilter === "expenses") return list.filter((x) => x.kind === "EXPENSE");
    if (txFilter === "vouchers")
      return list.filter((x) => x.kind === "RECEIPT_VOUCHER" || x.kind === "DISBURSEMENT_VOUCHER");

    return list;
  }, [report, txFilter]);

  return (
    <div className="flex flex-col min-h-screen bg-[#F2F4F1] text-[#14181F]">
      {/* Top Header */}
      <header className="bg-white border-b border-[#E1E5DF] p-4 md:px-8 flex flex-col md:flex-row items-start md:items-center justify-between gap-4 shrink-0">
        <div className="flex items-center gap-3">
          <div className="h-10 w-10 rounded-xl bg-[#14181F] text-[#C6F24E] flex items-center justify-center font-black">
            <Clock className="h-5 w-5" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-[20px] font-bold tracking-tight">
                إدارة الوردية والخزينة (Shift & Drawer)
              </h1>
              <span
                className={`text-[11px] font-black px-2.5 py-0.5 rounded-full ${
                  isShiftOpen
                    ? "bg-emerald-100 text-emerald-800"
                    : "bg-red-100 text-red-800"
                }`}
              >
                {isShiftOpen ? "الوردية مفتوحة" : "الوردية مغلقة"}
              </span>
            </div>
            <p className="text-[13px] text-[#5B6470]">
              جرد الخزينة النقدية، متابعة المقبوضات والمصروفات، وتسليم العهدة
            </p>
          </div>
        </div>

        {/* User Profile & Main Action Buttons */}
        <div className="flex flex-wrap items-center gap-2.5 w-full md:w-auto">
          {/* Logged in User Profile Info (Display Only) */}
          <div className="flex items-center gap-2.5 bg-[#F2F4F1] px-3.5 py-1.5 rounded-xl border border-[#E1E5DF]">
            <div className="h-7 w-7 rounded-lg bg-[#14181F] text-[#C6F24E] flex items-center justify-center font-bold text-xs shrink-0">
              <Users className="h-3.5 w-3.5" />
            </div>
            <div className="text-[12px] text-start">
              <span className="text-[#5B6470] block text-[10px]">المستخدم الحالي:</span>
              <span className="font-bold text-[#14181F]">
                {currentUser?.name || "—"}
                {currentUser?.role && (
                  <span className="ms-1.5 text-[10px] text-[#5B6470] font-normal">
                    ({currentUser.role})
                  </span>
                )}
              </span>
            </div>
          </div>

          {/* Shift Actions */}
          {isShiftOpen ? (
            <>
              <Button
                variant="outline"
                onClick={() => setIsReportModalOpen(true)}
                className="text-[13px] font-bold border-[#E1E5DF]"
              >
                <Printer className="h-4 w-4 me-1.5" />
                تقرير الوردية
              </Button>

              <Button
                onClick={() => setIsCloseModalOpen(true)}
                className="bg-[#14181F] text-[#C6F24E] hover:bg-[#262D38] text-[13px] font-bold"
              >
                <Lock className="h-4 w-4 me-1.5" />
                إقفال الوردية والتسليم
              </Button>
            </>
          ) : (
            <Button
              onClick={openShiftModal}
              className="bg-[#C6F24E] text-[#14181F] hover:bg-[#b5e03e] text-[13px] font-bold"
            >
              <Unlock className="h-4 w-4 me-1.5" />
              فتح وردية جديدة
            </Button>
          )}

          {isAdmin && openShiftsList.length > 0 && (
            <Button
              variant="outline"
              onClick={() => setIsCloseAllModalOpen(true)}
              className="text-red-700 border-red-300 hover:bg-red-50 text-[13px] font-bold"
            >
              <ShieldAlert className="h-4 w-4 me-1.5" />
              إقفال جميع الورديات (Close All)
            </Button>
          )}
        </div>
      </header>

      {/* Main Container */}
      <main className="p-4 md:p-8 space-y-6 flex-1">
        {/* Closed Shift Alert Banner if applicable */}
        {!isShiftOpen && (
          <div className="p-4 rounded-2xl bg-[#FFF1D6] border border-[#F2C94C] text-[#8A5A00] flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <div className="h-10 w-10 rounded-xl bg-[#8A5A00] text-white flex items-center justify-center font-bold shrink-0">
                <Lock className="h-5 w-5" />
              </div>
              <div>
                <b className="text-[15px] block">لا توجد وردية مفتوحة لهذا الموظف</b>
                <p className="text-[13px] opacity-90">
                  جميع عمليات البيع والتحصيل النقدي وتسجيل المصروفات متوقفة حتى يتم فتح الوردية وتوثيق العهدة
                </p>
              </div>
            </div>
            <Button
              onClick={openShiftModal}
              className="bg-[#14181F] text-[#C6F24E] hover:bg-[#262D38] font-bold text-[13px] shrink-0"
            >
              فتح الوردية الآن
            </Button>
          </div>
        )}

        {/* KPI Cards Grid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {/* Card 1: Expected Cash (الكاش المتوقع بالدرج) */}
          <div className="bg-white rounded-2xl border-2 border-[#14181F] p-5 shadow-card flex flex-col justify-between">
            <div>
              <span className="text-[12px] font-bold text-[#5B6470] block mb-1">
                الكاش المتوقع بدرج الخزينة (Expected Cash)
              </span>
              <div className="text-[28px] font-mono font-black text-[#14181F] tracking-tight">
                {formatMoney(report?.expectedCash || currentShift?.expectedCash || 0)}
              </div>
            </div>
            <p className="text-[11px] text-[#5B6470] mt-3 pt-2 border-t border-[#E1E5DF]">
              العهدة الافتتاحية + المقبوضات - المنصرفات النقدية
            </p>
          </div>

          {/* Card 2: Opening Cash (العهدة الافتتاحية) */}
          <div className="bg-white rounded-2xl border border-[#E1E5DF] p-5 shadow-subtle flex flex-col justify-between">
            <div>
              <span className="text-[12px] font-bold text-[#5B6470] block mb-1">
                العهدة الافتتاحية (Opening Cash)
              </span>
              <div className="text-[24px] font-mono font-bold text-[#14181F]">
                {formatMoney(currentShift?.openingCash || 0)}
              </div>
            </div>
            <p className="text-[11px] text-[#5B6470] mt-3 pt-2 border-t border-[#E1E5DF]">
              المبلغ المسجل في بداية الوردية
            </p>
          </div>

          {/* Card 3: Total Cash In (الوارد النقدي) */}
          <div className="bg-white rounded-2xl border border-[#E1E5DF] p-5 shadow-subtle flex flex-col justify-between">
            <div>
              <span className="text-[12px] font-bold text-[#5B6470] block mb-1">
                إجمالي الوارد النقدي (Cash In)
              </span>
              <div className="text-[24px] font-mono font-bold text-emerald-800">
                +{formatMoney((report?.cashPayments || 0) + (report?.cashReceiptVouchers || 0))}
              </div>
            </div>
            <div className="text-[11px] text-[#5B6470] mt-3 pt-2 border-t border-[#E1E5DF] flex justify-between">
              <span>مبيعات: {formatMoney(report?.cashPayments || 0)}</span>
              <span>سندات: {formatMoney(report?.cashReceiptVouchers || 0)}</span>
            </div>
          </div>

          {/* Card 4: Total Cash Out (المنصرف النقدي) */}
          <div className="bg-white rounded-2xl border border-[#E1E5DF] p-5 shadow-subtle flex flex-col justify-between">
            <div>
              <span className="text-[12px] font-bold text-[#5B6470] block mb-1">
                إجمالي المنصرف النقدي (Cash Out)
              </span>
              <div className="text-[24px] font-mono font-bold text-red-700">
                -{formatMoney((report?.expensesFromDrawer || 0) + (report?.cashDisbursementVouchers || 0))}
              </div>
            </div>
            <div className="text-[11px] text-[#5B6470] mt-3 pt-2 border-t border-[#E1E5DF] flex justify-between">
              <span>مصروفات: {formatMoney(report?.expensesFromDrawer || 0)}</span>
              <span>سندات: {formatMoney(report?.cashDisbursementVouchers || 0)}</span>
            </div>
          </div>
        </div>

        {/* Separate Electronic Payment Rails (Never in drawer) */}
        <div className="p-4 rounded-2xl bg-white border border-[#E1E5DF] flex flex-col md:flex-row items-start md:items-center justify-between gap-4 shadow-subtle">
          <div className="flex items-center gap-3">
            <div className="h-9 w-9 rounded-xl bg-blue-100 text-blue-800 flex items-center justify-center font-bold">
              <CreditCard className="h-4 w-4" />
            </div>
            <div>
              <b className="text-[14px] text-[#14181F] block">
                المدفوعات الإلكترونية المحصلة (خارج درج النقدية)
              </b>
              <p className="text-[11px] text-[#5B6470]">
                مبالغ محولة إلكترونياً لحسابات الصالة البنكية أو المحفظة، لا تدخل في جرد الكاش
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-4 text-[13px]">
            <div className="flex items-center gap-1.5 bg-[#F2F4F1] px-3 py-1.5 rounded-xl">
              <Smartphone className="h-3.5 w-3.5 text-purple-700" />
              <span className="text-[#5B6470]">إنستاباي:</span>
              <b className="font-mono text-[#14181F]">
                {formatMoney(report?.instapayPayments || 0)}
              </b>
            </div>

            <div className="flex items-center gap-1.5 bg-[#F2F4F1] px-3 py-1.5 rounded-xl">
              <CreditCard className="h-3.5 w-3.5 text-blue-700" />
              <span className="text-[#5B6470]">بطاقات فيزا:</span>
              <b className="font-mono text-[#14181F]">
                {formatMoney(report?.cardPayments || 0)}
              </b>
            </div>

            <div className="flex items-center gap-1.5 bg-[#F2F4F1] px-3 py-1.5 rounded-xl">
              <WalletIcon className="h-3.5 w-3.5 text-emerald-700" />
              <span className="text-[#5B6470]">المحفظة:</span>
              <b className="font-mono text-[#14181F]">
                {formatMoney(report?.walletPayments || 0)}
              </b>
            </div>
          </div>
        </div>

        {/* Navigation Tabs between: Current Shift Records / Open Shifts in Branch / Shift History */}
        <div className="flex items-center gap-2 border-b border-[#E1E5DF] pb-3">
          <button
            type="button"
            onClick={() => setActiveTab("current")}
            className={`px-4 py-2 rounded-xl text-[14px] font-bold transition-colors ${
              activeTab === "current"
                ? "bg-[#14181F] text-white"
                : "bg-white text-[#5B6470] hover:bg-[#E1E5DF]/50"
            }`}
          >
            حركات الوردية الحالية
          </button>

          <button
            type="button"
            onClick={() => setActiveTab("branch")}
            className={`px-4 py-2 rounded-xl text-[14px] font-bold transition-colors relative ${
              activeTab === "branch"
                ? "bg-[#14181F] text-white"
                : "bg-white text-[#5B6470] hover:bg-[#E1E5DF]/50"
            }`}
          >
            <span>ورديات الفرع المفتوحة</span>
            {openShiftsList.length > 0 && (
              <span className="ms-1.5 px-2 py-0.2 bg-[#C6F24E] text-[#14181F] text-[11px] font-black rounded-full">
                {openShiftsList.length}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setActiveTab("history")}
            className={`px-4 py-2 rounded-xl text-[14px] font-bold transition-colors ${
              activeTab === "history"
                ? "bg-[#14181F] text-white"
                : "bg-white text-[#5B6470] hover:bg-[#E1E5DF]/50"
            }`}
          >
            سجل الورديات المقفلة
          </button>

          {isAdmin && (
            <button
              type="button"
              onClick={() => setActiveTab("settlement")}
              className={`px-4 py-2 rounded-xl text-[14px] font-bold transition-colors relative flex items-center gap-1.5 ${
                activeTab === "settlement"
                  ? "bg-[#14181F] text-[#C6F24E] shadow-sm"
                  : "bg-white text-[#14181F] hover:bg-amber-50/60 border border-amber-300"
              }`}
            >
              <Coins className="h-4 w-4 text-amber-500" />
              <span>استلام وتصفير الخزينة (الإدارة)</span>
              {pendingSettlementShifts.length > 0 && (
                <span className="ms-1 px-2 py-0.5 bg-amber-400 text-[#14181F] text-[11px] font-black rounded-full">
                  {pendingSettlementShifts.length}
                </span>
              )}
            </button>
          )}
        </div>

        {/* TAB 1: Current Shift Records */}
        {activeTab === "current" && (
          <div className="bg-white rounded-2xl border border-[#E1E5DF] p-6 shadow-subtle space-y-4">
            <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
              <div>
                <h3 className="text-[16px] font-bold text-[#14181F]">
                  سجل المعاملات والمدفوعات الحية على الوردية
                </h3>
                <p className="text-[12px] text-[#5B6470]">
                  عرض تفصيلي لكل حركة مالية مسجلة تؤثر على الخزينة
                </p>
              </div>

              <div className="flex items-center gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setIsAddExpenseOpen(true)}
                  disabled={!isShiftOpen}
                  className="font-bold text-[12px]"
                >
                  <Plus className="h-3.5 w-3.5 me-1" />
                  تسجيل مصروف
                </Button>

                {/* Sub Filters */}
                <div className="flex items-center gap-1 bg-[#F2F4F1] p-1 rounded-xl text-[12px]">
                  <button
                    type="button"
                    onClick={() => setTxFilter("all")}
                    className={`px-2.5 py-1 rounded-lg font-bold ${
                      txFilter === "all" ? "bg-white shadow text-[#14181F]" : "text-[#5B6470]"
                    }`}
                  >
                    الكل
                  </button>
                  <button
                    type="button"
                    onClick={() => setTxFilter("payments")}
                    className={`px-2.5 py-1 rounded-lg font-bold ${
                      txFilter === "payments" ? "bg-white shadow text-[#14181F]" : "text-[#5B6470]"
                    }`}
                  >
                    مبيعات
                  </button>
                  <button
                    type="button"
                    onClick={() => setTxFilter("expenses")}
                    className={`px-2.5 py-1 rounded-lg font-bold ${
                      txFilter === "expenses" ? "bg-white shadow text-[#14181F]" : "text-[#5B6470]"
                    }`}
                  >
                    مصروفات
                  </button>
                  <button
                    type="button"
                    onClick={() => setTxFilter("vouchers")}
                    className={`px-2.5 py-1 rounded-lg font-bold ${
                      txFilter === "vouchers" ? "bg-white shadow text-[#14181F]" : "text-[#5B6470]"
                    }`}
                  >
                    سندات
                  </button>
                </div>
              </div>
            </div>

            {/* Transactions Table */}
            {combinedRecords.length === 0 ? (
              <div className="py-12 text-center text-[#5B6470] text-[13px]">
                لا توجد معاملات مسجلة على هذه الوردية حتى الآن
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-start text-[13px] border-collapse">
                  <thead>
                    <tr className="border-b border-[#E1E5DF] text-[#5B6470] text-[12px]">
                      <th className="py-2.5 text-start">الوقت</th>
                      <th className="py-2.5 text-start">النوع</th>
                      <th className="py-2.5 text-start">البيان / الوصف</th>
                      <th className="py-2.5 text-start">طريقة السداد</th>
                      <th className="py-2.5 text-start">المسؤول</th>
                      <th className="py-2.5 text-end">القيمة</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E1E5DF]">
                    {combinedRecords.map((r) => (
                      <tr key={r.id} className="hover:bg-[#F2F4F1]/40 transition-colors">
                        <td className="py-2.5 text-[#5B6470] font-mono text-[11px]">
                          {new Date(r.timestamp).toLocaleTimeString("ar-EG", {
                            hour: "2-digit",
                            minute: "2-digit",
                          })}
                        </td>
                        <td className="py-2.5">
                          <span
                            className={`inline-block px-2 py-0.5 rounded-lg text-[10px] font-bold ${
                              r.kind === "PAYMENT"
                                ? "bg-emerald-100 text-emerald-800"
                                : r.kind === "EXPENSE"
                                ? "bg-red-100 text-red-800"
                                : r.kind === "RECEIPT_VOUCHER"
                                ? "bg-purple-100 text-purple-800"
                                : "bg-amber-100 text-amber-800"
                            }`}
                          >
                            {r.kind === "PAYMENT"
                              ? "سداد فاتورة"
                              : r.kind === "EXPENSE"
                              ? "مصروف تشغيلي"
                              : r.kind === "RECEIPT_VOUCHER"
                              ? "سند قبض"
                              : "سند صرف"}
                          </span>
                        </td>
                        <td className="py-2.5 font-bold text-[#14181F]">{r.title}</td>
                        <td className="py-2.5 text-[#5B6470] text-[12px]">{r.method}</td>
                        <td className="py-2.5 text-[#5B6470] text-[12px]">{r.actor}</td>
                        <td
                          className={`py-2.5 text-end font-mono font-bold ${
                            r.isPositive ? "text-emerald-800" : "text-red-700"
                          }`}
                        >
                          {r.isPositive ? "+" : "-"}
                          {formatMoney(r.amount)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {/* TAB 2: Open Shifts in Branch */}
        {activeTab === "branch" && (
          <div className="bg-white rounded-2xl border border-[#E1E5DF] p-6 shadow-subtle space-y-4">
            <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
              <div>
                <h3 className="text-[16px] font-bold text-[#14181F]">
                  الورديات المفتوحة حالياً في الفرع
                </h3>
                <p className="text-[12px] text-[#5B6470]">
                  متابعة حالة خزائن الاستقبال والبار والمدفوعات الحية
                </p>
              </div>

              {isAdmin && openShiftsList.length > 0 && (
                <Button
                  onClick={() => setIsCloseAllModalOpen(true)}
                  className="bg-red-600 hover:bg-red-700 text-white font-bold text-[12px]"
                >
                  <ShieldAlert className="h-4 w-4 me-1.5" />
                  إقفال جميع الورديات المفتوحة (Close All)
                </Button>
              )}
            </div>

            {openShiftsList.length === 0 ? (
              <div className="py-12 text-center text-[#5B6470] text-[13px]">
                لا توجد أي وردية مفتوحة حالياً بالفرع
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-start text-[13px] border-collapse">
                  <thead>
                    <tr className="border-b border-[#E1E5DF] text-[#5B6470] text-[12px]">
                      <th className="py-2.5 text-start">الموظف / المشغل</th>
                      <th className="py-2.5 text-start">الدور</th>
                      <th className="py-2.5 text-start">وقت الفتح</th>
                      <th className="py-2.5 text-end">العهدة الافتتاحية</th>
                      <th className="py-2.5 text-end">الكاش المتوقع بالدرج</th>
                      <th className="py-2.5 text-center">الإجراءات</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E1E5DF]">
                    {openShiftsList.map((s) => {
                      const isOwner = currentUser?.id === s.staffId;
                      const canClose = isAdmin || isOwner;

                      return (
                        <tr key={s.id} className="hover:bg-[#F2F4F1]/40 transition-colors">
                          <td className="py-3 font-bold text-[#14181F]">
                            {s.staff?.name || s.staffId}
                          </td>
                          <td className="py-3 text-[#5B6470]">{s.staff?.role || "موظف"}</td>
                          <td className="py-3 text-[#5B6470] font-mono text-[11px]">
                            {new Date(s.openedAt).toLocaleString("ar-EG")}
                          </td>
                          <td className="py-3 text-end font-mono font-bold">
                            {formatMoney(s.openingCash)}
                          </td>
                          <td className="py-3 text-end font-mono font-black text-emerald-800">
                            {formatMoney(s.expectedCash || s.openingCash)}
                          </td>
                          <td className="py-3 text-center">
                            <div className="flex items-center justify-center gap-1.5">
                              <Button
                                variant="outline"
                                size="sm"
                                onClick={() => handleViewShiftReport(s.id)}
                                className="text-[11px] font-bold"
                              >
                                تقرير
                              </Button>
                              <Button
                                size="sm"
                                onClick={async () => {
                                  if (!canClose) {
                                    toast({
                                      title: "غير مصرح",
                                      description: "لا يمكنك إقفال وردية موظف آخر، هذه الصلاحية للمدير فقط",
                                      variant: "error",
                                    });
                                    return;
                                  }
                                  setIsCloseModalOpen(true);
                                }}
                                className={`text-[11px] font-bold ${
                                  canClose
                                    ? "bg-[#14181F] text-[#C6F24E]"
                                    : "bg-gray-100 text-gray-400 cursor-not-allowed"
                                }`}
                              >
                                إقفال وجرد
                              </Button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {/* TAB 3: Shift History */}
        {activeTab === "history" && (
          <div className="bg-white rounded-2xl border border-[#E1E5DF] p-6 shadow-subtle space-y-4">
            <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-3">
              <div>
                <h3 className="text-[16px] font-bold text-[#14181F]">
                  سجل الورديات المقفلة والجرد
                </h3>
                <p className="text-[12px] text-[#5B6470]">
                  أرشيف الورديات السابقة وفروق الجرد النقدية
                </p>
              </div>

              {/* Filters */}
              <div className="flex flex-wrap items-center gap-3">
                <SearchableSelect
                  value={historyStaffFilter}
                  onChange={(e) => setHistoryStaffFilter(e.target.value)}
                  className="px-3 py-1.5 bg-[#F2F4F1] border border-[#E1E5DF] rounded-xl text-[12px] font-bold text-[#14181F]"
                >
                  <option value="">جميع الموظفين</option>
                  {allStaffList.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </SearchableSelect>

                <SearchableSelect
                  value={historySettlementFilter}
                  onChange={(e) => setHistorySettlementFilter(e.target.value as any)}
                  className="px-3 py-1.5 bg-[#F2F4F1] border border-[#E1E5DF] rounded-xl text-[12px] font-bold text-[#14181F]"
                >
                  <option value="all">كل حالات الاستلام والتسوية</option>
                  <option value="unsettled">بانتظار استلام الإدارة</option>
                  <option value="settled">مستلمة ومسواة من الإدارة</option>
                </SearchableSelect>

                <label className="flex items-center gap-2 cursor-pointer text-[12px] font-bold text-[#14181F] bg-[#F2F4F1] px-3 py-1.5 rounded-xl border border-[#E1E5DF]">
                  <input
                    type="checkbox"
                    checked={historyVarianceOnly}
                    onChange={(e) => setHistoryVarianceOnly(e.target.checked)}
                    className="rounded text-[#14181F]"
                  />
                  <span>ورديات بها عجز أو زيادة فقط</span>
                </label>
              </div>
            </div>

            {/* History Table */}
            {filteredHistory.length === 0 ? (
              <div className="py-12 text-center text-[#5B6470] text-[13px]">
                لا توجد ورديات تطابق الفلاتر المحددة
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-start text-[13px] border-collapse">
                  <thead>
                    <tr className="border-b border-[#E1E5DF] text-[#5B6470] text-[12px]">
                      <th className="py-2.5 text-start">كود الوردية</th>
                      <th className="py-2.5 text-start">الموظف</th>
                      <th className="py-2.5 text-start">تاريخ الفتح والإقفال</th>
                      <th className="py-2.5 text-end">المتوقع بالدرج</th>
                      <th className="py-2.5 text-end">الفعلي بعد الجرد</th>
                      <th className="py-2.5 text-end">الفارق (العجز/الزيادة)</th>
                      <th className="py-2.5 text-center">حالة استلام الإدارة</th>
                      <th className="py-2.5 text-start">أقفل بواسطة</th>
                      <th className="py-2.5 text-center">الإجراء</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E1E5DF]">
                    {filteredHistory.map((s) => {
                      const variance = s.variance;
                      const hasCount = s.countedCash !== null;

                      return (
                        <tr key={s.id} className="hover:bg-[#F2F4F1]/40 transition-colors">
                          <td className="py-3 font-mono font-bold text-[12px]">{s.id}</td>
                          <td className="py-3 font-bold text-[#14181F]">
                            {s.staff?.name || s.staffId}
                          </td>
                          <td className="py-3 text-[11px] text-[#5B6470] font-mono">
                            <div>{new Date(s.openedAt).toLocaleDateString("ar-EG")}</div>
                            <div className="opacity-75">
                              {new Date(s.openedAt).toLocaleTimeString("ar-EG", {
                                hour: "2-digit",
                                minute: "2-digit",
                              })}
                              {" - "}
                              {s.closedAt
                                ? new Date(s.closedAt).toLocaleTimeString("ar-EG", {
                                    hour: "2-digit",
                                    minute: "2-digit",
                                  })
                                : ""}
                            </div>
                          </td>
                          <td className="py-3 text-end font-mono font-bold">
                            {formatMoney(s.expectedCash || 0)}
                          </td>
                          <td className="py-3 text-end font-mono">
                            {hasCount ? formatMoney(s.countedCash!) : "لم يُجرد"}
                          </td>
                          <td className="py-3 text-end font-mono">
                            {hasCount && variance !== null ? (
                              <span
                                className={`inline-block px-2 py-0.5 rounded-lg font-bold text-[11px] ${
                                  variance < 0
                                    ? "bg-red-100 text-red-800"
                                    : variance > 0
                                    ? "bg-emerald-100 text-emerald-800"
                                    : "bg-emerald-50 text-emerald-700"
                                }`}
                              >
                                {variance > 0 && "+"}
                                {formatMoney(variance)}
                              </span>
                            ) : (
                              <span className="text-[11px] text-[#5B6470]">إقفال إداري</span>
                            )}
                          </td>
                          <td className="py-3 text-center">
                            {s.isSettled ? (
                              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[11px] font-bold">
                                <CheckCircle2 className="h-3 w-3 text-emerald-700" />
                                <span>مستلمة ومسواة</span>
                                {s.settledByName && <span className="opacity-75 font-normal">({s.settledByName})</span>}
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-amber-100 text-amber-800 text-[11px] font-bold">
                                <Clock className="h-3 w-3 text-amber-700" />
                                <span>بانتظار الإدارة</span>
                              </span>
                            )}
                          </td>
                          <td className="py-3 text-[12px] text-[#5B6470]">
                            {s.closedBy?.name || "نفس المشغل"}
                          </td>
                          <td className="py-3 text-center">
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => handleViewShiftReport(s.id)}
                              className="text-[11px] font-bold"
                            >
                              <Printer className="h-3.5 w-3.5 me-1" />
                              عرض التقرير
                            </Button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {/* TAB 4: Admin Settlement & Drawer Clearance */}
        {activeTab === "settlement" && isAdmin && (
          <div className="space-y-6">
            {/* Sub-tab Switcher: Pending vs Archive/History */}
            <div className="flex items-center gap-2 bg-[#F2F4F1] p-1.5 rounded-2xl w-fit">
              <button
                type="button"
                onClick={() => setSettlementSubTab("pending")}
                className={`px-4 py-2 text-[13px] font-bold rounded-xl transition-colors flex items-center gap-2 ${
                  settlementSubTab === "pending"
                    ? "bg-white shadow text-[#14181F]"
                    : "text-[#5B6470] hover:text-[#14181F]"
                }`}
              >
                <Coins className="h-4 w-4" />
                <span>الورديات المعلقة للاستلام والتصفير</span>
                {pendingSettlementShifts.length > 0 && (
                  <span className="bg-amber-100 text-amber-900 text-[11px] font-black px-2 py-0.5 rounded-full">
                    {pendingSettlementShifts.length}
                  </span>
                )}
              </button>

              <button
                type="button"
                onClick={() => setSettlementSubTab("history")}
                className={`px-4 py-2 text-[13px] font-bold rounded-xl transition-colors flex items-center gap-2 ${
                  settlementSubTab === "history"
                    ? "bg-white shadow text-[#14181F]"
                    : "text-[#5B6470] hover:text-[#14181F]"
                }`}
              >
                <ShieldCheck className="h-4 w-4 text-emerald-600" />
                <span>سجل تقفيلات وتسويات الإدارة (المطبوعة)</span>
                {adminSettlements.length > 0 && (
                  <span className="bg-emerald-100 text-emerald-900 text-[11px] font-black px-2 py-0.5 rounded-full">
                    {adminSettlements.length}
                  </span>
                )}
              </button>
            </div>

            {/* Sub-Tab 1: Pending Shifts for Settlement */}
            {settlementSubTab === "pending" && (
              <>
            <div className="bg-white rounded-2xl border border-[#E1E5DF] p-6 shadow-subtle space-y-4">
              <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-3 border-b border-[#E1E5DF] pb-4">
                <div>
                  <div className="flex items-center gap-2">
                    <div className="h-8 w-8 rounded-lg bg-amber-100 text-amber-800 flex items-center justify-center font-bold">
                      <Coins className="h-4 w-4" />
                    </div>
                    <h3 className="text-[17px] font-bold text-[#14181F]">
                      استلام الإدارة ومراجعة عهدة الورديات وتصفير الدرج
                    </h3>
                  </div>
                  <p className="text-[12px] text-[#5B6470] mt-1">
                    حدد الورديات التي ترغب بمراجعة حساباتها واستلام نقدية عهدتها للخزينة الرئيسية. الورديات المستلمة تختفي تلقائياً بعد التصفير.
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  {pendingSettlementShifts.length > 0 && (
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={handleToggleSelectAll}
                      className="text-[12px] font-bold"
                    >
                      {selectedShiftIds.length === pendingSettlementShifts.length
                        ? "إلغاء تحديد الكل"
                        : "تحديد جميع الورديات المعلقة"}
                    </Button>
                  )}
                </div>
              </div>

              {pendingSettlementShifts.length === 0 ? (
                <div className="py-12 text-center space-y-2">
                  <div className="h-12 w-12 rounded-full bg-emerald-100 text-emerald-700 flex items-center justify-center mx-auto">
                    <CheckCircle2 className="h-6 w-6" />
                  </div>
                  <h4 className="font-bold text-[15px] text-[#14181F]">
                    خزائن الورديات مصفرة ومستلمة بالكامل!
                  </h4>
                  <p className="text-[12px] text-[#5B6470] max-w-md mx-auto">
                    تم استلام وتسوية جميع الورديات وتوريد نقدية العهد للخزينة بواسطة الإدارة. لا توجد أي ورديات معلقة حالياً بانتظار الاستلام.
                  </p>
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-start text-[13px] border-collapse">
                    <thead>
                      <tr className="border-b border-[#E1E5DF] text-[#5B6470] text-[12px]">
                        <th className="py-2.5 px-2 text-start w-10">
                          <input
                            type="checkbox"
                            checked={
                              pendingSettlementShifts.length > 0 &&
                              selectedShiftIds.length === pendingSettlementShifts.length
                            }
                            onChange={handleToggleSelectAll}
                            className="rounded border-[#E1E5DF] text-[#14181F] focus:ring-[#C6F24E]"
                          />
                        </th>
                        <th className="py-2.5 text-start">الموظف / المشغل</th>
                        <th className="py-2.5 text-start">الحالة</th>
                        <th className="py-2.5 text-start">تاريخ ووقت الوردية</th>
                        <th className="py-2.5 text-end">المتوقع بالدرج</th>
                        <th className="py-2.5 text-end">الفعلي المسجل</th>
                        <th className="py-2.5 text-end">الفارق (العجز/الزيادة)</th>
                        <th className="py-2.5 text-center">معاينة التقرير</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E1E5DF]">
                      {pendingSettlementShifts.map((s) => {
                        const isSelected = selectedShiftIds.includes(s.id);
                        const exp = s.expectedCash ?? s.openingCash ?? 0;
                        const cnt = s.countedCash !== null ? s.countedCash : exp;
                        const variance = s.variance !== null ? s.variance : (cnt - exp);

                        return (
                          <tr
                            key={s.id}
                            onClick={() => toggleSelectShift(s.id)}
                            className={`cursor-pointer transition-colors ${
                              isSelected ? "bg-amber-50/70 font-semibold" : "hover:bg-[#F2F4F1]/50"
                            }`}
                          >
                            <td className="py-3 px-2 text-start" onClick={(e) => e.stopPropagation()}>
                              <input
                                type="checkbox"
                                checked={isSelected}
                                onChange={() => toggleSelectShift(s.id)}
                                className="rounded border-[#E1E5DF] text-[#14181F] focus:ring-[#C6F24E]"
                              />
                            </td>
                            <td className="py-3 text-[#14181F]">
                              <div className="font-bold">{s.staff?.name || s.staffId}</div>
                              <div className="text-[11px] text-[#5B6470] font-mono">#{s.id.slice(0, 8)}</div>
                            </td>
                            <td className="py-3">
                              <span
                                className={`inline-block px-2 py-0.5 rounded-full text-[10px] font-black ${
                                  s.status === "OPEN"
                                    ? "bg-amber-100 text-amber-800"
                                    : "bg-blue-100 text-blue-800"
                                }`}
                              >
                                {s.status === "OPEN" ? "مفتوحة بالفرع" : "مقفلة بانتظار الإدارة"}
                              </span>
                            </td>
                            <td className="py-3 text-[11px] text-[#5B6470] font-mono">
                              <div>{new Date(s.openedAt).toLocaleDateString("ar-EG")}</div>
                              <div className="opacity-75">
                                {new Date(s.openedAt).toLocaleTimeString("ar-EG", { hour: "2-digit", minute: "2-digit" })}
                                {s.closedAt && ` - ${new Date(s.closedAt).toLocaleTimeString("ar-EG", { hour: "2-digit", minute: "2-digit" })}`}
                              </div>
                            </td>
                            <td className="py-3 text-end font-mono font-bold text-[#14181F]">
                              {formatMoney(exp)}
                            </td>
                            <td className="py-3 text-end font-mono font-bold">
                              {s.countedCash !== null ? formatMoney(s.countedCash) : "مطابق للمتوقع"}
                            </td>
                            <td className="py-3 text-end font-mono">
                              <span
                                className={`inline-block px-2 py-0.5 rounded-lg text-[11px] font-black ${
                                  variance < 0
                                    ? "bg-red-100 text-red-800"
                                    : variance > 0
                                    ? "bg-emerald-100 text-emerald-800"
                                    : "bg-emerald-50 text-emerald-700"
                                }`}
                              >
                                {variance > 0 && "+"}
                                {formatMoney(variance)}
                              </span>
                            </td>
                            <td className="py-3 text-center" onClick={(e) => e.stopPropagation()}>
                              <Button
                                variant="outline"
                                size="sm"
                                onClick={() => handleViewShiftReport(s.id)}
                                className="text-[11px] font-bold"
                              >
                                <Printer className="h-3.5 w-3.5 me-1" />
                                تقرير
                              </Button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            {/* Reconciliation & Confirmation Panel */}
            {selectedShiftIds.length > 0 && (
              <div className="bg-[#14181F] text-white rounded-2xl p-6 shadow-xl space-y-5 animate-in fade-in slide-in-from-bottom-2 duration-200">
                <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 border-b border-white/10 pb-4">
                  <div>
                    <span className="text-[11px] text-[#C6F24E] font-black tracking-wide uppercase">
                      ملخص مراجعة وتصفير الورديات المحددة
                    </span>
                    <h3 className="text-[18px] font-bold mt-0.5">
                      تم تحديد {selectedShiftsSummary.count} ورديات للمراجعة والاستلام
                    </h3>
                  </div>

                  <span className="text-[12px] bg-white/10 px-3 py-1 rounded-xl text-white font-mono">
                    {selectedShiftsSummary.count} من أصل {pendingSettlementShifts.length} ورديات
                  </span>
                </div>

                {/* 5 Summary Cards */}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
                  <div className="bg-white/5 border border-white/10 p-3.5 rounded-xl">
                    <span className="text-[11px] text-white/60 block mb-1">
                      إجمالي النقدية المتوقعة بالدرج
                    </span>
                    <b className="text-[20px] font-mono text-white">
                      {formatMoney(settlementPreview?.totals?.totalExpectedCash ?? selectedShiftsSummary.totalExpectedCash)}
                    </b>
                    <span className="text-[10px] text-white/50 block mt-0.5">
                      رصيد الأدراج الدفتري
                    </span>
                  </div>

                  <div className="bg-white/5 border border-white/10 p-3.5 rounded-xl">
                    <span className="text-[11px] text-white/60 block mb-1">
                      إجمالي مصروفات الأدراج
                    </span>
                    <b className="text-[20px] font-mono text-rose-400">
                      - {formatMoney((settlementPreview?.totals?.totalExpensesFromDrawer ?? 0) + (settlementPreview?.totals?.totalCashDisbursementVouchers ?? 0))}
                    </b>
                    <span className="text-[10px] text-rose-300/70 block mt-0.5 font-bold">
                      {(settlementPreview?.expenses?.length ?? 0) + (settlementPreview?.vouchers?.filter((v: any) => v.type === "DISBURSEMENT")?.length ?? 0)} بنود منصرفة من الكاش
                    </span>
                  </div>

                  <div className="bg-white/5 border border-white/10 p-3.5 rounded-xl">
                    <span className="text-[11px] text-white/60 block mb-1">
                      إجمالي النقدية المفرزة / الفعلية
                    </span>
                    <b className="text-[20px] font-mono text-[#C6F24E]">
                      {formatMoney(settlementPreview?.totals?.totalCountedCash ?? selectedShiftsSummary.totalCountedCash)}
                    </b>
                    <span className="text-[10px] text-white/50 block mt-0.5">
                      الجرد الفعلي المستلم
                    </span>
                  </div>

                  <div className="bg-white/5 border border-white/10 p-3.5 rounded-xl">
                    <span className="text-[11px] text-white/60 block mb-1">
                      صافي فارق الجرد الكلي
                    </span>
                    <b
                      className={`text-[20px] font-mono ${
                        (settlementPreview?.totals?.totalVariance ?? selectedShiftsSummary.totalVariance) < 0
                          ? "text-red-400"
                          : (settlementPreview?.totals?.totalVariance ?? selectedShiftsSummary.totalVariance) > 0
                          ? "text-emerald-400"
                          : "text-emerald-300"
                      }`}
                    >
                      {(settlementPreview?.totals?.totalVariance ?? selectedShiftsSummary.totalVariance) > 0 && "+"}
                      {formatMoney(settlementPreview?.totals?.totalVariance ?? selectedShiftsSummary.totalVariance)}
                    </b>
                    <span className="text-[10px] text-white/50 block mt-0.5">
                      {(settlementPreview?.totals?.totalVariance ?? selectedShiftsSummary.totalVariance) === 0
                        ? "مطابقة تامة ومضبوطة"
                        : (settlementPreview?.totals?.totalVariance ?? selectedShiftsSummary.totalVariance) < 0
                        ? "يوجد عجز نقدي إجمالي"
                        : "يوجد زيادة نقدية إجمالية"}
                    </span>
                  </div>

                  <div className="bg-white/5 border border-white/10 p-3.5 rounded-xl">
                    <span className="text-[11px] text-white/60 block mb-1">
                      المبلغ المورد للخزينة الرئيسية
                    </span>
                    <b className="text-[20px] font-mono text-[#C6F24E]">
                      {formatMoney(settlementPreview?.totals?.totalCountedCash ?? selectedShiftsSummary.totalCountedCash)}
                    </b>
                    <span className="text-[10px] text-white/50 block mt-0.5">
                      سيتم تصفير أدراج هذه الورديات
                    </span>
                  </div>
                </div>

                {/* تفاصيل المصروفات اليومية على الورديات المحددة */}
                <div className="bg-white/[0.04] border border-white/10 rounded-2xl p-5 space-y-4">
                  <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 border-b border-white/10 pb-3">
                    <div className="flex items-center gap-3">
                      <div className="p-2.5 bg-rose-500/10 border border-rose-500/20 text-rose-400 rounded-xl">
                        <Receipt className="h-5 w-5" />
                      </div>
                      <div>
                        <h4 className="text-[16px] font-bold text-white flex items-center gap-2">
                          <span>المصروفات اليومية وتفاصيلها</span>
                          <span className="text-[11px] font-normal text-[#C6F24E] bg-[#C6F24E]/10 px-2 py-0.5 rounded-full border border-[#C6F24E]/20">
                            على الورديات المحددة
                          </span>
                        </h4>
                        <p className="text-[12px] text-white/60 mt-0.5">
                          بيان تفصيلي بجميع بنود الصرف المسجلة على هذه الورديات والمخصومة من كاش الأدراج
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      <span className="text-[12px] px-3 py-1 rounded-xl bg-rose-500/15 border border-rose-500/30 text-rose-300 font-mono font-bold">
                        {settlementPreview?.expenses?.length ?? 0} بنود مصروفات
                      </span>
                      <span className="text-[12px] px-3 py-1 rounded-xl bg-white/10 border border-white/10 text-white font-mono font-bold">
                        إجمالي المنصرف: {formatMoney(settlementPreview?.totals?.totalExpensesFromDrawer ?? 0)}
                      </span>
                    </div>
                  </div>

                  {isLoadingPreview ? (
                    <div className="py-8 text-center text-white/50 text-[13px] flex items-center justify-center gap-2">
                      <div className="animate-spin h-4 w-4 border-2 border-white/20 border-t-[#C6F24E] rounded-full" />
                      <span>جاري تحميل تفاصيل المصروفات اليومية...</span>
                    </div>
                  ) : !settlementPreview?.expenses || settlementPreview.expenses.length === 0 ? (
                    <div className="py-6 px-4 bg-white/[0.02] border border-white/5 rounded-xl text-center">
                      <p className="text-[13px] text-white/60 font-medium">
                        لا توجد أي مصروفات تشغيلية مسجلة على هذه الورديات (لم يتم خصم أي نقدية لمصروفات من الدرج).
                      </p>
                    </div>
                  ) : (
                    <div className="overflow-x-auto rounded-xl border border-white/10">
                      <table className="w-full text-start text-[12px] border-collapse">
                        <thead className="bg-white/5 text-white/70 text-[11px]">
                          <tr>
                            <th className="py-2.5 px-3.5 text-start font-bold">التاريخ والوقت</th>
                            <th className="py-2.5 px-3.5 text-start font-bold">الموظف / الوردية</th>
                            <th className="py-2.5 px-3.5 text-start font-bold">التصنيف</th>
                            <th className="py-2.5 px-3.5 text-start font-bold">البيان والتفاصيل</th>
                            <th className="py-2.5 px-3.5 text-start font-bold">جهة الصرف</th>
                            <th className="py-2.5 px-3.5 text-end font-bold">المبلغ</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-white/10">
                          {settlementPreview.expenses.map((exp: any) => (
                            <tr key={exp.id} className="hover:bg-white/5 transition-colors">
                              <td className="py-2.5 px-3.5 text-white/70 font-mono text-[11px] whitespace-nowrap">
                                <div>{new Date(exp.createdAt).toLocaleDateString("ar-EG")}</div>
                                <div className="text-[10px] text-white/40">
                                  {new Date(exp.createdAt).toLocaleTimeString("ar-EG", {
                                    hour: "2-digit",
                                    minute: "2-digit",
                                  })}
                                </div>
                              </td>
                              <td className="py-2.5 px-3.5 text-white font-medium whitespace-nowrap">
                                {exp.staffName || exp.createdBy?.name || "موظف الوردية"}
                              </td>
                              <td className="py-2.5 px-3.5 whitespace-nowrap">
                                <span className="inline-block px-2.5 py-0.5 rounded-lg bg-white/10 text-white/90 text-[11px] font-bold">
                                  {exp.category}
                                </span>
                              </td>
                              <td className="py-2.5 px-3.5 text-white/80 max-w-xs break-words">
                                {exp.description || "بدون بيان تفصيلي"}
                              </td>
                              <td className="py-2.5 px-3.5 whitespace-nowrap">
                                {exp.paidFromDrawer ? (
                                  <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-500/20 text-amber-300 border border-amber-500/30">
                                    نقدية من الدرج
                                  </span>
                                ) : (
                                  <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold bg-blue-500/20 text-blue-300 border border-blue-500/30">
                                    خارج الدرج / بنكي
                                  </span>
                                )}
                              </td>
                              <td className="py-2.5 px-3.5 text-end font-mono font-bold text-rose-400 whitespace-nowrap">
                                - {formatMoney(exp.amount)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}

                  {/* Cash Disbursement Vouchers if any */}
                  {settlementPreview?.vouchers &&
                    settlementPreview.vouchers.filter((v: any) => v.type === "DISBURSEMENT").length > 0 && (
                      <div className="pt-3 border-t border-white/10 space-y-2">
                        <div className="flex items-center justify-between">
                          <span className="text-[13px] font-bold text-amber-300">
                            سندات صرف نقدية من الدرج (استردادات / مدفوعات نقدية):
                          </span>
                          <span className="text-[11px] text-white/50 font-mono">
                            {formatMoney(settlementPreview.totals.totalCashDisbursementVouchers || 0)}
                          </span>
                        </div>
                        <div className="overflow-x-auto rounded-xl border border-white/10">
                          <table className="w-full text-start text-[12px] border-collapse">
                            <thead className="bg-white/5 text-white/70 text-[11px]">
                              <tr>
                                <th className="py-2 px-3 text-start">التاريخ والوقت</th>
                                <th className="py-2 px-3 text-start">الموظف</th>
                                <th className="py-2 px-3 text-start">المستفيد / العضو</th>
                                <th className="py-2 px-3 text-start">سبب الصرف</th>
                                <th className="py-2 px-3 text-end">المبلغ</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-white/10">
                              {settlementPreview.vouchers
                                .filter((v: any) => v.type === "DISBURSEMENT")
                                .map((v: any) => (
                                  <tr key={v.id} className="hover:bg-white/5">
                                    <td className="py-2 px-3 text-white/70 font-mono text-[11px]">
                                      {new Date(v.createdAt).toLocaleTimeString("ar-EG", {
                                        hour: "2-digit",
                                        minute: "2-digit",
                                      })}
                                    </td>
                                    <td className="py-2 px-3 text-white">{v.staffName}</td>
                                    <td className="py-2 px-3 text-white/80">
                                      {v.member?.name || "عام / غير محدد"}
                                    </td>
                                    <td className="py-2 px-3 text-white/80">{v.reason}</td>
                                    <td className="py-2 px-3 text-end font-mono font-bold text-rose-400">
                                      - {formatMoney(v.amount)}
                                    </td>
                                  </tr>
                                ))}
                            </tbody>
                          </table>
                        </div>
                      </div>
                    )}
                </div>

                {/* Optional Note & Action */}
                <div className="pt-2 flex flex-col md:flex-row items-center gap-3">
                  <input
                    type="text"
                    value={settlementNote}
                    onChange={(e) => setSettlementNote(e.target.value)}
                    placeholder="ملاحظة الإدارة على الاستلام والتسوية (مثال: تم الجرد والمطابقة وتوريد المبلغ للخزينة الرئيسية)..."
                    className="flex-1 h-11 px-3.5 rounded-xl bg-white/10 border border-white/15 text-white placeholder:text-white/40 text-[13px] focus:outline-none focus:border-[#C6F24E]"
                  />

                  <Button
                    onClick={handleConfirmAdminSettlement}
                    disabled={isSubmittingSettlement}
                    className="h-11 px-6 bg-[#C6F24E] text-[#14181F] hover:bg-[#b5e042] font-black text-[13px] rounded-xl shrink-0 flex items-center gap-2"
                  >
                    <CheckCircle2 className="h-4 w-4" />
                    <span>
                      {isSubmittingSettlement
                        ? "جاري التصفير والاستلام..."
                        : `تأكيد الاستلام وتصفير الدرج (${selectedShiftIds.length} ورديات)`}
                    </span>
                  </Button>
                </div>
              </div>
            )}
              </>
            )}

            {/* Sub-Tab 2: Archive & Historical Printed Admin Settlements */}
            {settlementSubTab === "history" && (
              <div className="bg-white rounded-2xl border border-[#E1E5DF] p-6 shadow-subtle space-y-4">
                <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 border-b border-[#E1E5DF] pb-4">
                  <div>
                    <div className="flex items-center gap-2">
                      <div className="h-8 w-8 rounded-lg bg-emerald-100 text-emerald-800 flex items-center justify-center font-bold">
                        <ShieldCheck className="h-4 w-4" />
                      </div>
                      <h3 className="text-[17px] font-bold text-[#14181F]">
                        أرشيف تقفيلات وتسويات الإدارة المعتمدة
                      </h3>
                    </div>
                    <p className="text-[12px] text-[#5B6470] mt-1">
                      سجل كامل بجميع عمليات استلام العهد وتصفير الأدراج والتوريد للخزينة الرئيسية مع إمكانية إعادة عرض وطباعة أذون الاستلام الرسمية والإيصالات الحرارية في أي وقت.
                    </p>
                  </div>

                  <Button
                    variant="outline"
                    size="sm"
                    onClick={loadAdminSettlements}
                    isLoading={isLoadingSettlements}
                    className="text-[12px] font-bold"
                  >
                    تحديث السجل
                  </Button>
                </div>

                {isLoadingSettlements ? (
                  <div className="py-12 text-center text-[#5B6470] text-sm">
                    جاري تحميل سجل التقفيلات والتسويات...
                  </div>
                ) : adminSettlements.length === 0 ? (
                  <div className="py-12 text-center space-y-2">
                    <div className="h-12 w-12 rounded-full bg-gray-100 text-gray-500 flex items-center justify-center mx-auto">
                      <Receipt className="h-6 w-6" />
                    </div>
                    <h4 className="font-bold text-[15px] text-[#14181F]">
                      لا توجد تسويات إدارة مسجلة حتى الآن
                    </h4>
                    <p className="text-[12px] text-[#5B6470] max-w-md mx-auto">
                      عند قيام الإدارة بمراجعة واستلام عهدة أي ورديات وتصفير الأدراج، سيتم تسجيل إذن الاستلام وتوريد الخزينة هنا تلقائياً لطباعته والرجوع إليه في أي وقت.
                    </p>
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-start text-[13px] border-collapse">
                      <thead>
                        <tr className="border-b border-[#E1E5DF] text-[#5B6470] text-[12px]">
                          <th className="py-2.5 px-3 text-start">رقم إذن التسوية والتاريخ</th>
                          <th className="py-2.5 px-3 text-start">المسؤول المستلم</th>
                          <th className="py-2.5 px-3 text-start">الورديات / الموظفين</th>
                          <th className="py-2.5 px-3 text-end">مصروفات الأدراج</th>
                          <th className="py-2.5 px-3 text-end">المبلغ المورد للخزينة</th>
                          <th className="py-2.5 px-3 text-end">فارق الجرد</th>
                          <th className="py-2.5 px-3 text-center">الإجراءات</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#E1E5DF]">
                        {adminSettlements.map((item: any) => {
                          const id = item.settlementId || item.batchId || item.id;
                          const date = item.settledAt || item.createdAt;
                          const staffList = item.staffNames || [];
                          const totals = item.totals || {};
                          const expenses = totals.totalExpensesFromDrawer || 0;
                          const collected = item.collectedCash ?? totals.collectedCash ?? totals.totalCountedCash ?? totals.totalExpectedCash ?? 0;
                          const variance = totals.totalVariance ?? ((totals.totalCountedCash ?? 0) - (totals.totalExpectedCash ?? 0));

                          return (
                            <tr key={id} className="hover:bg-[#F2F4F1]/50 transition-colors">
                              <td className="py-3 px-3 text-[#14181F]">
                                <div className="font-bold font-mono text-[13px] flex items-center gap-1.5">
                                  <Receipt className="h-4 w-4 text-emerald-600" />
                                  <span>#{id}</span>
                                </div>
                                <div className="text-[11px] text-[#5B6470] mt-0.5">
                                  {date ? new Date(date).toLocaleString("ar-EG", {
                                    year: "numeric",
                                    month: "short",
                                    day: "numeric",
                                    hour: "2-digit",
                                    minute: "2-digit",
                                  }) : "-"}
                                </div>
                              </td>

                              <td className="py-3 px-3">
                                <span className="inline-block px-2.5 py-1 rounded-lg bg-gray-100 text-gray-800 text-[11px] font-bold">
                                  {item.settledByName || "الإدارة"}
                                </span>
                              </td>

                              <td className="py-3 px-3 text-[12px]">
                                <div className="font-bold text-[#14181F]">
                                  {item.shiftsCount || item.shifts?.length || 1} ورديات
                                </div>
                                <div className="text-[11px] text-[#5B6470] truncate max-w-xs">
                                  {staffList.length > 0 ? staffList.join("، ") : "موظفي الفرع"}
                                </div>
                              </td>

                              <td className="py-3 px-3 text-end font-mono font-bold text-red-600">
                                {expenses > 0 ? `-${formatMoney(expenses)}` : formatMoney(0)}
                              </td>

                              <td className="py-3 px-3 text-end font-mono font-bold text-emerald-700 text-[14px]">
                                {formatMoney(collected)}
                              </td>

                              <td className="py-3 px-3 text-end font-mono">
                                <span
                                  className={`inline-block px-2 py-0.5 rounded-lg text-[11px] font-black ${
                                    variance < 0
                                      ? "bg-red-100 text-red-800"
                                      : variance > 0
                                      ? "bg-emerald-100 text-emerald-800"
                                      : "bg-emerald-50 text-emerald-700"
                                  }`}
                                >
                                  {variance > 0 && "+"}
                                  {formatMoney(variance)}
                                </span>
                              </td>

                              <td className="py-3 px-3 text-center">
                                <Button
                                  variant="outline"
                                  size="sm"
                                  onClick={() => handleViewSettlementReceipt(item)}
                                  className="text-[11px] font-bold hover:bg-emerald-50 hover:text-emerald-800 hover:border-emerald-300"
                                >
                                  <Printer className="h-3.5 w-3.5 me-1 text-emerald-600" />
                                  <span>عرض وطباعة السند</span>
                                </Button>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </main>

      {/* CLOSE SHIFT DIALOG */}
      <CloseShiftDialog
        isOpen={isCloseModalOpen}
        onClose={() => setIsCloseModalOpen(false)}
        onSuccess={(closed, rep) => {
          setSelectedReport(rep);
          setIsViewPastReportOpen(true);
        }}
      />

      {/* CURRENT SHIFT REPORT MODAL */}
      <ShiftReportModal
        isOpen={isReportModalOpen}
        onClose={() => setIsReportModalOpen(false)}
        report={report}
      />

      {/* VIEW PAST SHIFT REPORT MODAL */}
      <ShiftReportModal
        isOpen={isViewPastReportOpen}
        onClose={() => {
          setIsViewPastReportOpen(false);
          setSelectedReport(null);
        }}
        report={selectedReport}
      />

      {/* ADD EXPENSE DIALOG */}
      <AddExpenseDialog
        isOpen={isAddExpenseOpen}
        onClose={() => setIsAddExpenseOpen(false)}
        onSuccess={() => {
          toast({ title: "تم تسجيل المصروف بنجاح", variant: "success" });
          loadReport();
        }}
      />

      {/* ADMIN CLOSE ALL CONFIRMATION DIALOG */}
      <Dialog
        isOpen={isCloseAllModalOpen}
        onClose={() => setIsCloseAllModalOpen(false)}
        title="تأكيد الإقفال الجماعي لجميع الورديات (Close All)"
        description="سيتم إقفال وتجميد جميع الورديات المفتوحة في الفرع حالياً دون جرد فعلي"
        maxWidth="md"
      >
        <div className="space-y-4 pt-2">
          <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-red-900 text-[12px] font-bold flex items-center gap-2">
            <AlertTriangle className="h-5 w-5 text-red-600 shrink-0" />
            <span>
              تنبيه: سيتم إقفال {openShiftsList.length} وردية مفتوحة، ولن يُسمح بأي حركات نقدية لاحقة عليها
            </span>
          </div>

          <div>
            <label className="text-[12px] font-bold text-[#14181F] block mb-1">
              ملاحظة الإقفال الإداري (إلزامية):
            </label>
            <input
              type="text"
              value={closeAllNote}
              onChange={(e) => setCloseAllNote(e.target.value)}
              placeholder="مثال: إقفال نهاية اليوم / جرد مسائي من الإدارة..."
              className="w-full px-3.5 py-2.5 bg-[#F2F4F1] border border-[#E1E5DF] rounded-xl text-[13px] font-bold"
              required
            />
          </div>

          <div className="flex items-center justify-end gap-3 pt-3 border-t border-[#E1E5DF]">
            <Button
              variant="outline"
              onClick={() => setIsCloseAllModalOpen(false)}
              disabled={isSubmittingCloseAll}
            >
              إلغاء
            </Button>
            <Button
              onClick={handleConfirmCloseAll}
              isLoading={isSubmittingCloseAll}
              className="bg-red-600 text-white hover:bg-red-700 font-bold"
            >
              تأكيد الإقفال الجماعي
            </Button>
          </div>
        </div>
      </Dialog>

      {/* ADMIN SETTLEMENT RECEIPT MODAL (A4 & 80MM THERMAL) */}
      <AdminSettlementReceiptModal
        isOpen={isSettlementReceiptOpen}
        onClose={() => {
          setIsSettlementReceiptOpen(false);
          setSelectedSettlementForReceipt(null);
        }}
        settlement={selectedSettlementForReceipt}
      />
    </div>
  );
}
