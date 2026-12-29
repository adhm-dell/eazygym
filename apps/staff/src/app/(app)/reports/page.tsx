"use client";

import React, { useState, useEffect, useMemo } from "react";
import {
  Calendar,
  CalendarDays,
  Clock,
  Printer,
  ChevronDown,
  ChevronUp,
  Search,
  DollarSign,
  TrendingUp,
  CreditCard,
  Smartphone,
  Wallet,
  Coins,
  Receipt,
  Users,
  ArrowDownRight,
  Filter,
  CheckCircle2,
  RefreshCw,
  Building2,
  Dumbbell,
  ShieldCheck,
  Sparkles,
  ShoppingBag,
  PieChart,
} from "lucide-react";
import { useToast, Button,
  SearchableSelect,
} from "@gym/ui";
import { formatMoney } from "../../../lib/money";
import { useShift } from "../../../lib/shift-context";
import {
  fetchComprehensiveStatement,
  type ComprehensiveReportResponse,
} from "../../../features/reports/api";

export default function ComprehensiveReportsPage() {
  const { toast } = useToast();
  const { currentUser } = useShift();

  // Period filters
  const [period, setPeriod] = useState<
    "daily" | "weekly" | "monthly" | "custom"
  >("daily");
  const todayStr = useMemo(() => new Date().toISOString().slice(0, 10), []);
  const [customFrom, setCustomFrom] = useState(todayStr);
  const [customTo, setCustomTo] = useState(todayStr);
  const [dailyDate, setDailyDate] = useState(todayStr);

  // Data state
  const [reportData, setReportData] =
    useState<ComprehensiveReportResponse | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  // Collapsible sections
  const [isSubscriptionsOpen, setIsSubscriptionsOpen] = useState(true);
  const [isExpensesOpen, setIsExpensesOpen] = useState(true);

  // Subscriptions filtering & search
  const [subSearchQuery, setSubSearchQuery] = useState("");
  const [subKindFilter, setSubKindFilter] = useState<string>("ALL");

  // Expenses filtering & search
  const [expSearchQuery, setExpSearchQuery] = useState("");
  const [expCategoryFilter, setExpCategoryFilter] = useState<string>("ALL");
  const [expDrawerFilter, setExpDrawerFilter] = useState<string>("ALL");

  const loadReport = async () => {
    setIsLoading(true);
    try {
      const res = await fetchComprehensiveStatement({
        period,
        from: period === "custom" ? customFrom : undefined,
        to: period === "custom" ? customTo : undefined,
        date: period === "daily" ? dailyDate : undefined,
      });
      setReportData(res);
    } catch (err: any) {
      toast({
        title: "خطأ في تحميل التقرير",
        description: err.message || "فشل الاتصال بالخادم",
        variant: "error",
      });
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    loadReport();
  }, [period, dailyDate]);

  const handleApplyCustomFilter = (e: React.FormEvent) => {
    e.preventDefault();
    if (!customFrom || !customTo) {
      toast({
        title: "تنبيه",
        description: "يرجى تحديد تاريخ البداية والنهاية",
        variant: "warning",
      });
      return;
    }
    loadReport();
  };

  // Filtered subscriptions
  const filteredSubscriptions = useMemo(() => {
    if (!reportData?.subscriptions) return [];
    let list = reportData.subscriptions;

    if (subKindFilter !== "ALL") {
      list = list.filter((s) => s.planKind === subKindFilter);
    }

    if (subSearchQuery.trim()) {
      const q = subSearchQuery.trim().toLowerCase();
      list = list.filter(
        (s) =>
          s.memberName.toLowerCase().includes(q) ||
          s.memberPhone.includes(q) ||
          s.memberCode.toLowerCase().includes(q) ||
          s.planName.toLowerCase().includes(q) ||
          (s.coachName && s.coachName.toLowerCase().includes(q)),
      );
    }

    return list;
  }, [reportData?.subscriptions, subKindFilter, subSearchQuery]);

  // Filtered expenses
  const filteredExpenses = useMemo(() => {
    if (!reportData?.expenses) return [];
    let list = reportData.expenses;

    if (expCategoryFilter !== "ALL") {
      list = list.filter((e) => e.category === expCategoryFilter);
    }

    if (expDrawerFilter === "DRAWER") {
      list = list.filter((e) => e.paidFromDrawer);
    } else if (expDrawerFilter === "NON_DRAWER") {
      list = list.filter((e) => !e.paidFromDrawer);
    }

    if (expSearchQuery.trim()) {
      const q = expSearchQuery.trim().toLowerCase();
      list = list.filter(
        (e) =>
          e.description.toLowerCase().includes(q) ||
          e.category.toLowerCase().includes(q) ||
          e.createdByName.toLowerCase().includes(q),
      );
    }

    return list;
  }, [
    reportData?.expenses,
    expCategoryFilter,
    expDrawerFilter,
    expSearchQuery,
  ]);

  // Unique categories for filter
  const expenseCategories = useMemo(() => {
    if (!reportData?.expenses) return [];
    return Array.from(
      new Set(reportData.expenses.map((e) => e.category).filter(Boolean)),
    );
  }, [reportData?.expenses]);

  const totals = reportData?.totals || {
    totalInflow: 0,
    cash: 0,
    instapay: 0,
    card: 0,
    wallet: 0,
    bankTransfer: 0,
    cashReceiptVouchers: 0,
    cashDisbursementVouchers: 0,
    totalExpenses: 0,
    drawerExpenses: 0,
    nonDrawerExpenses: 0,
    netIncome: 0,
    subscriptionsCount: 0,
    subscriptionsTotalValue: 0,
    subscriptionsTotalCollected: 0,
    expensesCount: 0,
    paymentsCount: 0,
  };

  const gymName =
    (currentUser as any)?.gym?.name ||
    (currentUser as any)?.gymName ||
    "EazyGym - المنظومة المالية";

  return (
    <div className="p-4 md:p-6 space-y-6 max-w-7xl mx-auto pb-16">
      {/* Header & Controls */}
      <div className="bg-white rounded-2xl border border-[#E1E5DF] p-5 md:p-6 shadow-subtle space-y-4 print:border-none print:shadow-none print:p-0">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <div className="h-9 w-9 rounded-xl bg-[#C6F24E] text-[#14181F] flex items-center justify-center font-black">
                <TrendingUp className="h-5 w-5" />
              </div>
              <h1 className="text-[20px] md:text-[22px] font-bold text-[#14181F]">
                تقارير الإيرادات والمصروفات والاشتراكات
              </h1>
            </div>
            <p className="text-[12px] md:text-[13px] text-[#5B6470] mt-1">
              متابعة مالية شاملة للإيرادات بحسب طريقة الدفع، تفاصيل الاشتراكات
              الجديدة، المصروفات التشغيلية وصافي الأرباح.
            </p>
          </div>

          {/* Action buttons */}
          <div className="flex items-center gap-2 print:hidden">
            <Button
              variant="outline"
              size="sm"
              onClick={loadReport}
              disabled={isLoading}
              className="text-[12px] font-bold"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 me-1.5 ${isLoading ? "animate-spin" : ""}`}
              />
              <span>تحديث</span>
            </Button>

            <Button
              variant="default"
              size="sm"
              onClick={() => window.print()}
              className="bg-[#14181F] text-white hover:bg-[#262D38] text-[12px] font-bold rounded-xl"
            >
              <Printer className="h-3.5 w-3.5 me-1.5" />
              <span>طباعة التقرير</span>
            </Button>
          </div>
        </div>

        {/* Period Filter Tabs */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-[#E1E5DF] print:hidden">
          <div className="flex items-center gap-1.5 bg-[#F2F4F1] p-1.5 rounded-2xl">
            <button
              type="button"
              onClick={() => setPeriod("daily")}
              className={`px-4 py-2 text-[12px] md:text-[13px] font-bold rounded-xl transition-colors ${
                period === "daily"
                  ? "bg-white text-[#14181F] shadow-sm"
                  : "text-[#5B6470] hover:text-[#14181F]"
              }`}
            >
              اليوم
            </button>
            <button
              type="button"
              onClick={() => setPeriod("weekly")}
              className={`px-4 py-2 text-[12px] md:text-[13px] font-bold rounded-xl transition-colors ${
                period === "weekly"
                  ? "bg-white text-[#14181F] shadow-sm"
                  : "text-[#5B6470] hover:text-[#14181F]"
              }`}
            >
              هذا الأسبوع
            </button>
            <button
              type="button"
              onClick={() => setPeriod("monthly")}
              className={`px-4 py-2 text-[12px] md:text-[13px] font-bold rounded-xl transition-colors ${
                period === "monthly"
                  ? "bg-white text-[#14181F] shadow-sm"
                  : "text-[#5B6470] hover:text-[#14181F]"
              }`}
            >
              هذا الشهر
            </button>
            <button
              type="button"
              onClick={() => setPeriod("custom")}
              className={`px-4 py-2 text-[12px] md:text-[13px] font-bold rounded-xl transition-colors ${
                period === "custom"
                  ? "bg-white text-[#14181F] shadow-sm"
                  : "text-[#5B6470] hover:text-[#14181F]"
              }`}
            >
              فترة مخصصة
            </button>
          </div>

          {/* Daily Date Selector */}
          {period === "daily" && (
            <div className="flex items-center gap-2">
              <span className="text-[12px] font-bold text-[#5B6470]">
                تاريخ اليوم:
              </span>
              <input
                type="date"
                value={dailyDate}
                onChange={(e) => setDailyDate(e.target.value)}
                className="px-3 py-1.5 bg-[#F2F4F1] border border-[#E1E5DF] rounded-xl text-[12px] font-bold text-[#14181F] focus:outline-none focus:border-[#C6F24E]"
              />
            </div>
          )}

          {/* Custom Date Range Controls */}
          {period === "custom" && (
            <form
              onSubmit={handleApplyCustomFilter}
              className="flex flex-wrap items-center gap-2"
            >
              <div className="flex items-center gap-1.5">
                <span className="text-[12px] font-bold text-[#5B6470]">
                  من:
                </span>
                <input
                  type="date"
                  value={customFrom}
                  onChange={(e) => setCustomFrom(e.target.value)}
                  className="px-3 py-1.5 bg-[#F2F4F1] border border-[#E1E5DF] rounded-xl text-[12px] font-bold text-[#14181F] focus:outline-none focus:border-[#C6F24E]"
                  required
                />
              </div>

              <div className="flex items-center gap-1.5">
                <span className="text-[12px] font-bold text-[#5B6470]">
                  إلى:
                </span>
                <input
                  type="date"
                  value={customTo}
                  onChange={(e) => setCustomTo(e.target.value)}
                  className="px-3 py-1.5 bg-[#F2F4F1] border border-[#E1E5DF] rounded-xl text-[12px] font-bold text-[#14181F] focus:outline-none focus:border-[#C6F24E]"
                  required
                />
              </div>

              <Button
                type="submit"
                size="sm"
                className="bg-[#14181F] text-white hover:bg-[#262D38] text-[12px] font-bold rounded-xl px-4"
              >
                تطبيق
              </Button>
            </form>
          )}

          {/* Date range display */}
          {reportData && (
            <div className="text-[12px] font-mono text-[#5B6470] bg-[#F2F4F1] px-3 py-1.5 rounded-xl">
              <span>الفترة المعروضة: </span>
              <b>
                {new Date(reportData.startDate).toLocaleDateString("ar-EG")}
              </b>
              <span> إلى </span>
              <b>{new Date(reportData.endDate).toLocaleDateString("ar-EG")}</b>
            </div>
          )}
        </div>

        {/* Printable Official Header */}
        <div className="hidden print:block pb-4 mb-2 border-b-2 border-gray-900">
          <div className="flex justify-between items-center">
            <div>
              <h2 className="text-xl font-black text-gray-900">{gymName}</h2>
              <h3 className="text-sm font-bold text-gray-700">
                تقرير الحركة المالية والإيرادات والمصروفات
              </h3>
            </div>
            <div className="text-end text-xs text-gray-600 font-mono">
              <div>
                تاريخ استخراج التقرير: {new Date().toLocaleString("ar-EG")}
              </div>
              <div>
                الفترة:{" "}
                {new Date(
                  reportData?.startDate || new Date(),
                ).toLocaleDateString("ar-EG")}{" "}
                إلى{" "}
                {new Date(reportData?.endDate || new Date()).toLocaleDateString(
                  "ar-EG",
                )}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* 8 State KPI Metric Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
        {/* Card 1: Total Inflow */}
        <div className="bg-[#14181F] text-white p-4 rounded-2xl shadow-sm border border-[#14181F] relative overflow-hidden">
          <div className="flex items-center justify-between mb-2">
            <span className="text-[11px] font-bold text-white/70">
              إجمالي الإيرادات والمقبوضات
            </span>
            <div className="h-7 w-7 rounded-lg bg-[#C6F24E]/20 text-[#C6F24E] flex items-center justify-center font-bold">
              <DollarSign className="h-4 w-4" />
            </div>
          </div>
          <div className="text-[22px] font-black font-mono text-[#C6F24E]">
            {formatMoney(totals.totalInflow)}
          </div>
          <div className="text-[11px] text-white/60 mt-1 flex items-center justify-between">
            <span>{totals.paymentsCount} عمليات دفع مسجلة</span>
            <span className="bg-white/10 px-2 py-0.5 rounded text-[10px]">
              كافة الطرق
            </span>
          </div>
        </div>

        {/* Card 2: Net Profit */}
        <div className="bg-white p-4 rounded-2xl shadow-subtle border border-[#E1E5DF]">
          <div className="flex items-center justify-between mb-2">
            <span className="text-[11px] font-bold text-[#5B6470]">
              صافي الدخل / الأرباح
            </span>
            <div className="h-7 w-7 rounded-lg bg-emerald-100 text-emerald-700 flex items-center justify-center font-bold">
              <TrendingUp className="h-4 w-4" />
            </div>
          </div>
          <div
            className={`text-[22px] font-black font-mono ${
              totals.netIncome >= 0 ? "text-emerald-600" : "text-red-600"
            }`}
          >
            {totals.netIncome > 0 && "+"}
            {formatMoney(totals.netIncome)}
          </div>
          <div className="text-[11px] text-[#5B6470] mt-1">
            <span>الإيرادات المحصلة ناقص المصروفات</span>
          </div>
        </div>

        {/* Card 3: Total Expenses */}
        <div className="bg-white p-4 rounded-2xl shadow-subtle border border-[#E1E5DF]">
          <div className="flex items-center justify-between mb-2">
            <span className="text-[11px] font-bold text-[#5B6470]">
              إجمالي المصروفات التشغيلية
            </span>
            <div className="h-7 w-7 rounded-lg bg-red-100 text-red-600 flex items-center justify-center font-bold">
              <ArrowDownRight className="h-4 w-4" />
            </div>
          </div>
          <div className="text-[22px] font-black font-mono text-red-600">
            - {formatMoney(totals.totalExpenses)}
          </div>
          <div className="text-[11px] text-[#5B6470] mt-1 flex items-center justify-between">
            <span>{totals.expensesCount} بند صرف مسجل</span>
            <span className="text-[10px] text-red-700 bg-red-50 px-1.5 py-0.5 rounded">
              درج: {formatMoney(totals.drawerExpenses)}
            </span>
          </div>
        </div>

        {/* Card 4: Subscriptions Count */}
        <div className="bg-white p-4 rounded-2xl shadow-subtle border border-[#E1E5DF]">
          <div className="flex items-center justify-between mb-2">
            <span className="text-[11px] font-bold text-[#5B6470]">
              الاشتراكات الجديدة والمجددة
            </span>
            <div className="h-7 w-7 rounded-lg bg-blue-100 text-blue-700 flex items-center justify-center font-bold">
              <Users className="h-4 w-4" />
            </div>
          </div>
          <div className="text-[22px] font-black font-mono text-[#14181F]">
            {totals.subscriptionsCount}{" "}
            <span className="text-[13px] font-bold text-[#5B6470]">اشتراك</span>
          </div>
          <div className="text-[11px] text-[#5B6470] mt-1 flex items-center justify-between">
            <span>قيمة العقود:</span>
            <b className="font-mono text-[#14181F]">
              {formatMoney(totals.subscriptionsTotalValue)}
            </b>
          </div>
        </div>

        {/* Card 5: Cash Revenue */}
        <div className="bg-white p-4 rounded-2xl shadow-subtle border border-[#E1E5DF]">
          <div className="flex items-center justify-between mb-2">
            <span className="text-[11px] font-bold text-[#5B6470]">
              المقبوضات النقدية (الكاش)
            </span>
            <div className="h-7 w-7 rounded-lg bg-amber-100 text-amber-800 flex items-center justify-center font-bold">
              <Coins className="h-4 w-4" />
            </div>
          </div>
          <div className="text-[20px] font-black font-mono text-amber-900">
            {formatMoney(totals.cash)}
          </div>
          <div className="text-[11px] text-[#5B6470] mt-1">
            <span>نقدية محصلة بخزائن الورديات</span>
          </div>
        </div>

        {/* Card 6: InstaPay */}
        <div className="bg-white p-4 rounded-2xl shadow-subtle border border-[#E1E5DF]">
          <div className="flex items-center justify-between mb-2">
            <span className="text-[11px] font-bold text-[#5B6470]">
              تحويلات إنستاباي (InstaPay)
            </span>
            <div className="h-7 w-7 rounded-lg bg-indigo-100 text-indigo-700 flex items-center justify-center font-bold">
              <Smartphone className="h-4 w-4" />
            </div>
          </div>
          <div className="text-[20px] font-black font-mono text-indigo-900">
            {formatMoney(totals.instapay)}
          </div>
          <div className="text-[11px] text-[#5B6470] mt-1">
            <span>تحويل مباشر لحساب الصالة</span>
          </div>
        </div>

        {/* Card 7: Cards / POS */}
        <div className="bg-white p-4 rounded-2xl shadow-subtle border border-[#E1E5DF]">
          <div className="flex items-center justify-between mb-2">
            <span className="text-[11px] font-bold text-[#5B6470]">
              البطاقات البنكية / فوري / POS
            </span>
            <div className="h-7 w-7 rounded-lg bg-teal-100 text-teal-800 flex items-center justify-center font-bold">
              <CreditCard className="h-4 w-4" />
            </div>
          </div>
          <div className="text-[20px] font-black font-mono text-teal-900">
            {formatMoney(totals.card)}
          </div>
          <div className="text-[11px] text-[#5B6470] mt-1">
            <span>مكنة الفيزا والدفع الإلكتروني</span>
          </div>
        </div>

        {/* Card 8: Wallets */}
        <div className="bg-white p-4 rounded-2xl shadow-subtle border border-[#E1E5DF]">
          <div className="flex items-center justify-between mb-2">
            <span className="text-[11px] font-bold text-[#5B6470]">
              المحافظ الإلكترونية (Wallets)
            </span>
            <div className="h-7 w-7 rounded-lg bg-purple-100 text-purple-700 flex items-center justify-center font-bold">
              <Wallet className="h-4 w-4" />
            </div>
          </div>
          <div className="text-[20px] font-black font-mono text-purple-900">
            {formatMoney(totals.wallet + totals.bankTransfer)}
          </div>
          <div className="text-[11px] text-[#5B6470] mt-1">
            <span>فودافون كاش ومحافظ المحمول</span>
          </div>
        </div>
      </div>

      {/* ADMIN-ONLY SECTION: Revenue Breakdown by Subscription & Activity Type */}
      {(currentUser?.role === "GYM_ADMIN" ||
        currentUser?.role === "SUPER_ADMIN") &&
        reportData?.revenueByCategory &&
        reportData.revenueByCategory.length > 0 && (
          <div className="bg-white rounded-2xl border border-[#E1E5DF] shadow-subtle p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-[#E1E5DF]">
              <div className="flex items-center gap-2.5">
                <div className="h-9 w-9 rounded-xl bg-[#14181F] text-[#C6F24E] flex items-center justify-center shrink-0">
                  <PieChart className="h-5 w-5" />
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <h2 className="text-[15px] font-black text-[#14181F]">
                      توزيع الإيرادات حسب نوع الاشتراك والنشاط
                    </h2>
                    <span className="text-[10px] font-black px-2 py-0.5 rounded-full bg-[#C6F24E] text-[#14181F]">
                      مدير الجيم فقط
                    </span>
                  </div>
                  <p className="text-[11px] text-[#5B6470]">
                    صافي المقبوضات الفعلية خلال الفترة مقسمة بدقة: الجيم، البرايفت، الكلاسيس، خطط الـ AI، البار، والخدمات (مع فصل حصة الباقات الشاملة)
                  </p>
                </div>
              </div>
              <div className="text-xs font-mono font-black text-[#14181F] bg-[#F2F4F1] px-3 py-1.5 rounded-xl shrink-0">
                الإجمالي: {formatMoney(totals.totalInflow)}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
              {reportData.revenueByCategory.map((cat) => {
                const styleMap: Record<
                  string,
                  { badgeBg: string; barBg: string; icon: any }
                > = {
                  GYM: {
                    badgeBg: "bg-emerald-50 text-emerald-800 border-emerald-200",
                    barBg: "bg-emerald-600",
                    icon: Building2,
                  },
                  PT: {
                    badgeBg: "bg-purple-50 text-purple-800 border-purple-200",
                    barBg: "bg-purple-600",
                    icon: Dumbbell,
                  },
                  CLASS: {
                    badgeBg: "bg-blue-50 text-blue-800 border-blue-200",
                    barBg: "bg-blue-600",
                    icon: Users,
                  },
                  AI_PLAN: {
                    badgeBg: "bg-[#14181F] text-[#C6F24E] border-[#14181F]",
                    barBg: "bg-[#14181F]",
                    icon: Sparkles,
                  },
                  PRODUCT: {
                    badgeBg: "bg-amber-50 text-amber-800 border-amber-200",
                    barBg: "bg-amber-500",
                    icon: ShoppingBag,
                  },
                  SERVICE: {
                    badgeBg: "bg-teal-50 text-teal-800 border-teal-200",
                    barBg: "bg-teal-600",
                    icon: Receipt,
                  },
                  OTHER: {
                    badgeBg: "bg-gray-100 text-gray-700 border-gray-200",
                    barBg: "bg-gray-500",
                    icon: Coins,
                  },
                };
                const st = styleMap[cat.key] || styleMap.OTHER!;
                const Icon = st.icon;
                return (
                  <div
                    key={cat.key}
                    className="p-4 rounded-2xl bg-[#FBFBFA] border border-[#E1E5DF] space-y-2.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className={`inline-flex items-center gap-1.5 text-[11px] font-black px-2.5 py-1 rounded-xl border ${st.badgeBg}`}
                      >
                        <Icon className="h-3.5 w-3.5" />
                        <span>{cat.labelAr}</span>
                      </span>
                      <span className="text-xs font-mono font-black text-[#14181F]">
                        {cat.percent}%
                      </span>
                    </div>

                    <div className="flex items-baseline justify-between gap-2">
                      <b className="text-[20px] font-black font-mono text-[#14181F]">
                        {formatMoney(cat.amount)}
                      </b>
                      <span className="text-[11px] text-[#5B6470] font-semibold">
                        {cat.itemsCount} عملية
                      </span>
                    </div>

                    <div className="h-2 rounded-full bg-[#E8ECE6] overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all duration-500 ${st.barBg}`}
                        style={{
                          width: `${Math.min(100, Math.max(cat.amount > 0 ? 4 : 0, cat.percent))}%`,
                        }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

      {/* SECTION 1: Itemized Subscriptions Table (Collapsible) */}
      <div className="bg-white rounded-2xl border border-[#E1E5DF] shadow-subtle overflow-hidden">
        {/* Section Header with Collapse Toggle */}
        <div
          onClick={() => setIsSubscriptionsOpen((prev) => !prev)}
          className="p-4 md:p-5 flex flex-col md:flex-row md:items-center justify-between gap-3 cursor-pointer bg-[#FBFBFA] hover:bg-[#F2F4F1]/60 transition-colors border-b border-[#E1E5DF]"
        >
          <div className="flex items-center gap-3">
            <div className="h-8 w-8 rounded-xl bg-blue-100 text-blue-800 flex items-center justify-center font-bold">
              <Users className="h-4 w-4" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-[16px] font-bold text-[#14181F]">
                  سجل الاشتراكات التفصيلي خلال الفترة
                </h3>
                <span className="bg-blue-100 text-blue-900 text-[11px] font-black px-2 py-0.5 rounded-full">
                  {reportData?.subscriptions?.length ?? 0} اشتراك
                </span>
                <span className="hidden sm:inline-block bg-emerald-100 text-emerald-900 text-[11px] font-mono font-bold px-2.5 py-0.5 rounded-full">
                  إجمالي العقود: {formatMoney(totals.subscriptionsTotalValue)}
                </span>
              </div>
              <p className="text-[11px] text-[#5B6470] mt-0.5">
                بيان تفصيلي بأسماء المشتركين، الباقات المبيعة، طرق الدفع،
                المبالغ المسددة والمتبقي.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 self-end md:self-center">
            <Button
              variant="outline"
              size="sm"
              className="text-[11px] font-bold rounded-xl pointer-events-none"
            >
              {isSubscriptionsOpen ? (
                <>
                  <ChevronUp className="h-3.5 w-3.5 me-1" />
                  <span>طي الجدول</span>
                </>
              ) : (
                <>
                  <ChevronDown className="h-3.5 w-3.5 me-1" />
                  <span>
                    توسيع وعرض ({reportData?.subscriptions?.length ?? 0})
                  </span>
                </>
              )}
            </Button>
          </div>
        </div>

        {/* Collapsible Content */}
        {isSubscriptionsOpen && (
          <div className="p-4 md:p-5 space-y-4 animate-in fade-in duration-150">
            {/* Search and Filters Bar */}
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 print:hidden">
              <div className="relative flex-1 max-w-md">
                <Search className="h-4 w-4 absolute start-3 top-1/2 -translate-y-1/2 text-[#5B6470]" />
                <input
                  type="text"
                  value={subSearchQuery}
                  onChange={(e) => setSubSearchQuery(e.target.value)}
                  placeholder="ابحث باسم المشترك، رقم الموبايل، الكود، أو الباقة..."
                  className="w-full h-10 ps-9 pe-3.5 rounded-xl bg-[#F2F4F1] border border-[#E1E5DF] text-[12px] font-bold focus:outline-none focus:border-[#C6F24E]"
                />
              </div>

              <div className="flex items-center gap-1.5 overflow-x-auto">
                <button
                  type="button"
                  onClick={() => setSubKindFilter("ALL")}
                  className={`px-3 py-1.5 text-[11px] font-bold rounded-lg transition-colors shrink-0 ${
                    subKindFilter === "ALL"
                      ? "bg-[#14181F] text-white"
                      : "bg-[#F2F4F1] text-[#5B6470] hover:text-[#14181F]"
                  }`}
                >
                  جميع الأنواع ({reportData?.subscriptions?.length ?? 0})
                </button>
                <button
                  type="button"
                  onClick={() => setSubKindFilter("GYM")}
                  className={`px-3 py-1.5 text-[11px] font-bold rounded-lg transition-colors shrink-0 ${
                    subKindFilter === "GYM"
                      ? "bg-[#14181F] text-white"
                      : "bg-[#F2F4F1] text-[#5B6470] hover:text-[#14181F]"
                  }`}
                >
                  جيم عام
                </button>
                <button
                  type="button"
                  onClick={() => setSubKindFilter("PT")}
                  className={`px-3 py-1.5 text-[11px] font-bold rounded-lg transition-colors shrink-0 ${
                    subKindFilter === "PT"
                      ? "bg-[#14181F] text-white"
                      : "bg-[#F2F4F1] text-[#5B6470] hover:text-[#14181F]"
                  }`}
                >
                  تدريب خاص (PT)
                </button>
                <button
                  type="button"
                  onClick={() => setSubKindFilter("CLASS")}
                  className={`px-3 py-1.5 text-[11px] font-bold rounded-lg transition-colors shrink-0 ${
                    subKindFilter === "CLASS"
                      ? "bg-[#14181F] text-white"
                      : "bg-[#F2F4F1] text-[#5B6470] hover:text-[#14181F]"
                  }`}
                >
                  حصص جماعية
                </button>
              </div>
            </div>

            {/* Subscriptions Table */}
            {isLoading ? (
              <div className="py-12 text-center text-[#5B6470] text-xs">
                جاري استخراج بيانات الاشتراكات...
              </div>
            ) : filteredSubscriptions.length === 0 ? (
              <div className="py-10 text-center space-y-1.5">
                <div className="h-10 w-10 rounded-full bg-gray-100 text-gray-500 flex items-center justify-center mx-auto">
                  <Users className="h-5 w-5" />
                </div>
                <h4 className="font-bold text-[14px] text-[#14181F]">
                  لا توجد اشتراكات مسجلة في هذه الفترة
                </h4>
                <p className="text-[11px] text-[#5B6470]">
                  لم يتم تسجيل أي عقود أو مبيعات اشتراكات جديدة وفق الفلاتر
                  المحددة.
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto max-h-[500px] overflow-y-auto">
                <table className="w-full text-start text-[12px] border-collapse">
                  <thead className="sticky top-0 bg-white z-10">
                    <tr className="border-b border-[#E1E5DF] text-[#5B6470] text-[11px]">
                      <th className="py-2.5 px-3 text-start">التاريخ والوقت</th>
                      <th className="py-2.5 px-3 text-start">
                        المشترك (الاسم والكود)
                      </th>
                      <th className="py-2.5 px-3 text-start">الباقة / النوع</th>
                      <th className="py-2.5 px-3 text-start">المدرب المعين</th>
                      <th className="py-2.5 px-3 text-start">طرق السداد</th>
                      <th className="py-2.5 px-3 text-end">قيمة الاشتراك</th>
                      <th className="py-2.5 px-3 text-end">المسدد</th>
                      <th className="py-2.5 px-3 text-end">المتبقي</th>
                      <th className="py-2.5 px-3 text-start">الموظف المسجل</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E1E5DF]">
                    {filteredSubscriptions.map((sub) => (
                      <tr
                        key={sub.id}
                        className="hover:bg-[#F2F4F1]/50 transition-colors"
                      >
                        <td className="py-2.5 px-3 font-mono text-[11px] text-[#5B6470]">
                          <div>
                            {new Date(sub.createdAt).toLocaleDateString(
                              "ar-EG",
                            )}
                          </div>
                          <div className="opacity-75">
                            {new Date(sub.createdAt).toLocaleTimeString(
                              "ar-EG",
                              {
                                hour: "2-digit",
                                minute: "2-digit",
                              },
                            )}
                          </div>
                        </td>

                        <td className="py-2.5 px-3 text-[#14181F]">
                          <div className="font-bold">{sub.memberName}</div>
                          <div className="text-[10px] text-[#5B6470] font-mono">
                            {sub.memberPhone} | #{sub.memberCode}
                          </div>
                        </td>

                        <td className="py-2.5 px-3">
                          <div className="font-bold text-[#14181F]">
                            {sub.planName}
                          </div>
                          <div className="flex items-center gap-1 mt-0.5">
                            <span className="inline-block px-1.5 py-0.5 rounded text-[10px] font-bold bg-[#F2F4F1] text-[#5B6470]">
                              {sub.planKind === "GYM"
                                ? "جيم"
                                : sub.planKind === "PT"
                                  ? "تدريب خاص"
                                  : "حصص"}
                            </span>
                            <span className="text-[10px] text-[#5B6470]">
                              {sub.durationDays} يوم
                            </span>
                          </div>
                        </td>

                        <td className="py-2.5 px-3 text-[11px]">
                          {sub.coachName ? (
                            <span className="inline-flex items-center gap-1 font-bold text-emerald-800 bg-emerald-50 px-2 py-0.5 rounded-md">
                              <Dumbbell className="h-3 w-3" />
                              <span>{sub.coachName}</span>
                            </span>
                          ) : (
                            <span className="text-[#5B6470] opacity-50">—</span>
                          )}
                        </td>

                        <td className="py-2.5 px-3">
                          <div className="flex flex-wrap gap-1">
                            {sub.paymentMethods.length === 0 ? (
                              <span className="text-[10px] text-amber-700 bg-amber-50 px-1.5 py-0.5 rounded">
                                بدون دفعة نقدية
                              </span>
                            ) : (
                              sub.paymentMethods.map((m) => (
                                <span
                                  key={m}
                                  className="inline-block px-1.5 py-0.5 rounded text-[10px] font-bold bg-gray-100 text-gray-800"
                                >
                                  {m === "CASH"
                                    ? "كاش"
                                    : m === "INSTAPAY"
                                      ? "إنستاباي"
                                      : m === "CARD"
                                        ? "فيزا"
                                        : m === "WALLET"
                                          ? "محفظة"
                                          : m}
                                </span>
                              ))
                            )}
                          </div>
                        </td>

                        <td className="py-2.5 px-3 text-end font-mono font-bold text-[#14181F]">
                          {formatMoney(sub.price)}
                        </td>

                        <td className="py-2.5 px-3 text-end font-mono font-bold text-emerald-700">
                          {formatMoney(sub.collected)}
                        </td>

                        <td className="py-2.5 px-3 text-end font-mono font-bold">
                          {sub.remaining > 0 ? (
                            <span className="text-red-600 bg-red-50 px-1.5 py-0.5 rounded">
                              {formatMoney(sub.remaining)}
                            </span>
                          ) : (
                            <span className="text-emerald-700 text-[10px] font-black">
                              خالص بالكامل
                            </span>
                          )}
                        </td>

                        <td className="py-2.5 px-3 text-[11px] text-[#5B6470]">
                          <span className="font-semibold text-gray-800">
                            {sub.createdByName}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </div>

      {/* SECTION 2: Itemized Expenses Table (Collapsible) */}
      <div className="bg-white rounded-2xl border border-[#E1E5DF] shadow-subtle overflow-hidden">
        {/* Section Header with Collapse Toggle */}
        <div
          onClick={() => setIsExpensesOpen((prev) => !prev)}
          className="p-4 md:p-5 flex flex-col md:flex-row md:items-center justify-between gap-3 cursor-pointer bg-[#FBFBFA] hover:bg-[#F2F4F1]/60 transition-colors border-b border-[#E1E5DF]"
        >
          <div className="flex items-center gap-3">
            <div className="h-8 w-8 rounded-xl bg-red-100 text-red-700 flex items-center justify-center font-bold">
              <Receipt className="h-4 w-4" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-[16px] font-bold text-[#14181F]">
                  سجل المصروفات وبنود الصرف التفصيلية
                </h3>
                <span className="bg-red-100 text-red-900 text-[11px] font-black px-2 py-0.5 rounded-full">
                  {reportData?.expenses?.length ?? 0} بنود
                </span>
                <span className="hidden sm:inline-block bg-red-50 text-red-800 text-[11px] font-mono font-bold px-2.5 py-0.5 rounded-full">
                  إجمالي المنصرف: - {formatMoney(totals.totalExpenses)}
                </span>
              </div>
              <p className="text-[11px] text-[#5B6470] mt-0.5">
                بيان تفصيلي بالمصروفات اليومية المسجلة، بنود الصرف، جهة الخصم
                (من الدرج أو البنك) ومسؤولي التسجيل.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 self-end md:self-center">
            <Button
              variant="outline"
              size="sm"
              className="text-[11px] font-bold rounded-xl pointer-events-none"
            >
              {isExpensesOpen ? (
                <>
                  <ChevronUp className="h-3.5 w-3.5 me-1" />
                  <span>طي الجدول</span>
                </>
              ) : (
                <>
                  <ChevronDown className="h-3.5 w-3.5 me-1" />
                  <span>توسيع وعرض ({reportData?.expenses?.length ?? 0})</span>
                </>
              )}
            </Button>
          </div>
        </div>

        {/* Collapsible Content */}
        {isExpensesOpen && (
          <div className="p-4 md:p-5 space-y-4 animate-in fade-in duration-150">
            {/* Search and Filters Bar */}
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 print:hidden">
              <div className="relative flex-1 max-w-md">
                <Search className="h-4 w-4 absolute start-3 top-1/2 -translate-y-1/2 text-[#5B6470]" />
                <input
                  type="text"
                  value={expSearchQuery}
                  onChange={(e) => setExpSearchQuery(e.target.value)}
                  placeholder="ابحث في بيان المصروف، التصنيف، أو اسم الموظف..."
                  className="w-full h-10 ps-9 pe-3.5 rounded-xl bg-[#F2F4F1] border border-[#E1E5DF] text-[12px] font-bold focus:outline-none focus:border-[#C6F24E]"
                />
              </div>

              <div className="flex items-center gap-2">
                {/* Category filter */}
                <SearchableSelect
                  value={expCategoryFilter}
                  onChange={(e) => setExpCategoryFilter(e.target.value)}
                  className="h-10 px-3 rounded-xl bg-[#F2F4F1] border border-[#E1E5DF] text-[12px] font-bold text-[#14181F] focus:outline-none focus:border-[#C6F24E]"
                >
                  <option value="ALL">جميع التصنيفات</option>
                  {expenseCategories.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </SearchableSelect>

                {/* Source filter */}
                <SearchableSelect
                  value={expDrawerFilter}
                  onChange={(e) => setExpDrawerFilter(e.target.value)}
                  className="h-10 px-3 rounded-xl bg-[#F2F4F1] border border-[#E1E5DF] text-[12px] font-bold text-[#14181F] focus:outline-none focus:border-[#C6F24E]"
                >
                  <option value="ALL">كافة جهات الخصم</option>
                  <option value="DRAWER">من كاش الدرج فقط</option>
                  <option value="NON_DRAWER">من حساب الصالة / بنكي</option>
                </SearchableSelect>
              </div>
            </div>

            {/* Expenses Table */}
            {isLoading ? (
              <div className="py-12 text-center text-[#5B6470] text-xs">
                جاري استخراج بيانات المصروفات...
              </div>
            ) : filteredExpenses.length === 0 ? (
              <div className="py-10 text-center space-y-1.5">
                <div className="h-10 w-10 rounded-full bg-gray-100 text-gray-500 flex items-center justify-center mx-auto">
                  <Receipt className="h-5 w-5" />
                </div>
                <h4 className="font-bold text-[14px] text-[#14181F]">
                  لا توجد مصروفات مسجلة في هذه الفترة
                </h4>
                <p className="text-[11px] text-[#5B6470]">
                  لم يتم تسجيل أي بنود صرف أو فواتير خلال الفترة الزمنية
                  المحددة.
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto max-h-[500px] overflow-y-auto">
                <table className="w-full text-start text-[12px] border-collapse">
                  <thead className="sticky top-0 bg-white z-10">
                    <tr className="border-b border-[#E1E5DF] text-[#5B6470] text-[11px]">
                      <th className="py-2.5 px-3 text-start">التاريخ والوقت</th>
                      <th className="py-2.5 px-3 text-start">التصنيف</th>
                      <th className="py-2.5 px-3 text-start">
                        البيان والشرح التفصيلي
                      </th>
                      <th className="py-2.5 px-3 text-start">جهة الصرف</th>
                      <th className="py-2.5 px-3 text-start">
                        المسؤول / الوردية
                      </th>
                      <th className="py-2.5 px-3 text-end">المبلغ المصروف</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E1E5DF]">
                    {filteredExpenses.map((exp) => (
                      <tr
                        key={exp.id}
                        className="hover:bg-[#F2F4F1]/50 transition-colors"
                      >
                        <td className="py-2.5 px-3 font-mono text-[11px] text-[#5B6470]">
                          <div>
                            {new Date(exp.createdAt).toLocaleDateString(
                              "ar-EG",
                            )}
                          </div>
                          <div className="opacity-75">
                            {new Date(exp.createdAt).toLocaleTimeString(
                              "ar-EG",
                              {
                                hour: "2-digit",
                                minute: "2-digit",
                              },
                            )}
                          </div>
                        </td>

                        <td className="py-2.5 px-3">
                          <span className="inline-block px-2 py-0.5 rounded text-[11px] font-bold bg-[#F2F4F1] text-[#14181F]">
                            {exp.category}
                          </span>
                        </td>

                        <td className="py-2.5 px-3 text-[#14181F] font-semibold max-w-sm">
                          {exp.description || "بدون بيان إضافي"}
                        </td>

                        <td className="py-2.5 px-3">
                          {exp.paidFromDrawer ? (
                            <span className="inline-block px-2 py-0.5 rounded text-[10px] font-bold bg-amber-100 text-amber-900">
                              نقدية من الدرج (Drawer)
                            </span>
                          ) : (
                            <span className="inline-block px-2 py-0.5 rounded text-[10px] font-bold bg-blue-100 text-blue-900">
                              حساب الصالة / بنكي (Non-Drawer)
                            </span>
                          )}
                        </td>

                        <td className="py-2.5 px-3 text-[11px] text-[#5B6470]">
                          <div className="font-semibold text-gray-800">
                            {exp.createdByName}
                          </div>
                          <div className="font-mono text-[10px]">
                            #{exp.shiftId.slice(0, 8)}
                          </div>
                        </td>

                        <td className="py-2.5 px-3 text-end font-mono font-bold text-red-600 text-[13px]">
                          - {formatMoney(exp.amount)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Official Signatures Section for Printing */}
      <div className="hidden print:grid grid-cols-3 gap-6 pt-12 text-center text-xs border-t-2 border-gray-900 mt-8">
        <div className="space-y-6">
          <span className="font-bold text-gray-800 block">إعداد الحسابات</span>
          <div className="border-b border-gray-400 w-36 mx-auto" />
          <span className="text-[10px] text-gray-500 font-mono">
            مسؤول المراجعة
          </span>
        </div>

        <div className="space-y-6">
          <span className="font-bold text-gray-800 block">
            اعتماد المدير المالي
          </span>
          <div className="border-b border-gray-400 w-36 mx-auto" />
          <span className="text-[10px] text-gray-500">الإدارة المالية</span>
        </div>

        <div className="space-y-6">
          <span className="font-bold text-gray-800 block">
            خاتم الصالة والاعتماد الرسمي
          </span>
          <div className="border-b border-gray-400 w-36 mx-auto" />
          <span className="text-[10px] text-gray-400">الختم</span>
        </div>
      </div>
    </div>
  );
}
