"use client";

import React, { useState, useEffect, useMemo } from "react";
import {
  Layers,
  Search,
  Plus,
  Archive,
  RotateCcw,
  Edit2,
  Eye,
  AlertCircle,
  Trash2,
  CheckCircle2,
  Users,
} from "lucide-react";
import { formatMoney } from "../../../lib/money";
import { plansApi } from "../../../features/plans/api";
import { PlanFormSheet } from "../../../features/plans/components/plan-form-sheet";
import { PlanDetailDrawer } from "../../../features/plans/components/plan-detail-drawer";
import { ArchivePlanDialog } from "../../../features/plans/components/archive-plan-dialog";
import { RestorePlanDialog } from "../../../features/plans/components/restore-plan-dialog";
import { DeleteUnusedPlansDialog } from "../../../features/plans/components/delete-unused-plans-dialog";
import { Button,
  SearchableSelect,
} from "@gym/ui";
import { useShift } from "../../../lib/shift-context";
import Link from "next/link";
import type { Plan } from "@gym/contracts";

export default function PlansPage() {
  const { currentUser } = useShift();
  const isAdmin = currentUser?.role === "GYM_ADMIN" || currentUser?.role === "SUPER_ADMIN";
  const [plans, setPlans] = useState<Plan[]>([]);
  const [gymDefaultUpfront, setGymDefaultUpfront] = useState<number>(30);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Filters state
  const [searchQuery, setSearchQuery] = useState("");
  const [kindFilter, setKindFilter] = useState<string>("ALL");
  const [categoryFilter, setCategoryFilter] = useState<string>("ALL");
  const [statusFilter, setStatusFilter] = useState<string>("ACTIVE");
  const [usageFilter, setUsageFilter] = useState<"ALL" | "USED" | "UNUSED">("ALL");
  const [successNotice, setSuccessNotice] = useState<string | null>(null);

  // Modals state
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [selectedPlanForEdit, setSelectedPlanForEdit] = useState<Plan | null>(null);
  const [selectedPlanForDetail, setSelectedPlanForDetail] = useState<Plan | null>(null);
  const [selectedPlanForArchive, setSelectedPlanForArchive] = useState<Plan | null>(null);
  const [selectedPlanForRestore, setSelectedPlanForRestore] = useState<Plan | null>(null);
  const [isBulkCleanupOpen, setIsBulkCleanupOpen] = useState(false);
  const [selectedPlanForDelete, setSelectedPlanForDelete] = useState<Plan | null>(null);

  const fetchPlans = async () => {
    setIsLoading(true);
    setError(null);
    try {
      const data = await plansApi.listPlans();
      setPlans(data);
    } catch (err: any) {
      console.error("Error fetching plans:", err);
      setError(err?.message || "فشل في تحميل الباقات");
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    plansApi.getGymSettings().then((s) => {
      if (s?.defaultMinUpfrontPercent !== undefined) {
        setGymDefaultUpfront(Number(s.defaultMinUpfrontPercent));
      }
    });
    fetchPlans();
  }, []);

  // Plans matching statusFilter + kindFilter + usageFilter (used to compute sub-category counts)
  const scopedPlans = useMemo(() => {
    return plans.filter((p) => {
      if (statusFilter === "ACTIVE" && !p.isActive) return false;
      if (statusFilter === "ARCHIVED" && p.isActive) return false;
      if (kindFilter === "GYM" && p.kind !== "GYM") return false;
      if (kindFilter === "CLASS" && p.kind !== "CLASS") return false;
      if (kindFilter === "PREMIUM" && !(p.kind === "PT" && Boolean(p.grantsFloorAccess))) return false;
      if (kindFilter === "PT" && !(p.kind === "PT" && !p.grantsFloorAccess)) return false;
      const activeCount = p.activeSubscribersCount || 0;
      if (usageFilter === "USED" && activeCount === 0) return false;
      if (usageFilter === "UNUSED" && activeCount > 0) return false;
      return true;
    });
  }, [plans, statusFilter, kindFilter, usageFilter]);

  const availableCategories = useMemo(() => {
    const counts = new Map<string, number>();
    for (const p of scopedPlans) {
      const cat = p.category?.trim();
      if (cat) counts.set(cat, (counts.get(cat) || 0) + 1);
    }
    return Array.from(counts.entries())
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, "ar"));
  }, [scopedPlans]);

  const allCategoryNames = useMemo(() => {
    const set = new Set<string>();
    for (const p of plans) {
      if (p.category?.trim()) set.add(p.category.trim());
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, "ar"));
  }, [plans]);

  useEffect(() => {
    setCategoryFilter("ALL");
  }, [kindFilter, statusFilter, usageFilter]);

  // Client search + Sub-Category filter
  const filteredPlans = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return scopedPlans.filter((p) => {
      if (categoryFilter !== "ALL") {
        if (categoryFilter === "__UNCATEGORIZED__") {
          if (p.category?.trim()) return false;
        } else if ((p.category?.trim() || "") !== categoryFilter) {
          return false;
        }
      }
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        (p.category || "").toLowerCase().includes(q)
      );
    });
  }, [scopedPlans, searchQuery, categoryFilter]);

  // Group plans by kind (separating Premium/Bundle Gym+PT from pure PT)
  const groupedPlans = useMemo(() => {
    const gym = filteredPlans.filter((p) => p.kind === "GYM");
    const premium = filteredPlans.filter((p) => p.kind === "PT" && Boolean(p.grantsFloorAccess));
    const pt = filteredPlans.filter((p) => p.kind === "PT" && !p.grantsFloorAccess);
    const cls = filteredPlans.filter((p) => p.kind === "CLASS");
    return { GYM: gym, PREMIUM: premium, PT: pt, CLASS: cls };
  }, [filteredPlans]);

  // Summary statistics
  const stats = useMemo(() => {
    const total = plans.length;
    const active = plans.filter((p) => p.isActive).length;
    const archived = plans.filter((p) => !p.isActive).length;
    const usedCount = plans.filter((p) => (p.activeSubscribersCount || 0) > 0).length;
    const unusedActiveOrHardDeletable = plans.filter((p) => {
      const activeSubs = p.activeSubscribersCount || 0;
      if (activeSubs > 0) return false;
      const totalSubs = p.totalSubscribersCount ?? 0;
      return totalSubs === 0 || p.isActive;
    }).length;
    const gymCount = plans.filter((p) => p.kind === "GYM").length;
    const ptCount = plans.filter((p) => p.kind === "PT").length;
    const classCount = plans.filter((p) => p.kind === "CLASS").length;
    const totalActiveSubscribers = plans.reduce(
      (sum, p) => sum + (p.activeSubscribersCount || 0),
      0
    );
    return {
      total,
      active,
      archived,
      usedCount,
      unusedActiveOrHardDeletable,
      gymCount,
      ptCount,
      classCount,
      totalActiveSubscribers,
    };
  }, [plans]);

  const handleCreateNew = () => {
    setSelectedPlanForEdit(null);
    setIsFormOpen(true);
  };

  const handleEdit = (plan: Plan) => {
    setSelectedPlanForEdit(plan);
    setIsFormOpen(true);
  };

  const handleDetail = (plan: Plan) => {
    setSelectedPlanForDetail(plan);
  };

  const handleArchiveClick = (plan: Plan) => {
    setSelectedPlanForArchive(plan);
  };

  const handleRestoreClick = (plan: Plan) => {
    setSelectedPlanForRestore(plan);
  };

  const renderKindBadge = (kind: string) => {
    switch (kind) {
      case "GYM":
        return (
          <span className="px-2.5 py-1 rounded-lg text-xs font-bold bg-[#14181F] text-[#C6F24E]">
            صالة جيم (GYM)
          </span>
        );
      case "PREMIUM":
        return (
          <span className="px-2.5 py-1 rounded-lg text-xs font-bold bg-amber-100 text-amber-900">
            بريميوم · جيم + برايفت
          </span>
        );
      case "PT":
        return (
          <span className="px-2.5 py-1 rounded-lg text-xs font-bold bg-purple-100 text-purple-800">
            تدريب خاص (PT)
          </span>
        );
      case "CLASS":
        return (
          <span className="px-2.5 py-1 rounded-lg text-xs font-bold bg-blue-100 text-blue-800">
            حصص جماعية (CLASS)
          </span>
        );
      default:
        return (
          <span className="px-2.5 py-1 rounded-lg text-xs font-bold bg-gray-100 text-gray-800">
            {kind}
          </span>
        );
    }
  };

  const renderStatusBadge = (isActive: boolean) => {
    return isActive ? (
      <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-bold bg-emerald-100 text-emerald-800">
        <span className="w-1.5 h-1.5 rounded-full bg-emerald-500"></span>
        نشطة
      </span>
    ) : (
      <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-bold bg-gray-200 text-gray-700">
        <span className="w-1.5 h-1.5 rounded-full bg-gray-500"></span>
        مؤرشفة
      </span>
    );
  };

  const renderPlansTable = (items: Plan[], sectionTitle: string, kindCode: string) => {
    if (items.length === 0) return null;

    return (
      <div className="bg-white rounded-2xl border border-[#E1E5DF] overflow-hidden shadow-subtle mb-6">
        <div className="p-4 bg-[#F8F9F7] border-b border-[#E1E5DF] flex items-center justify-between">
          <div className="flex items-center gap-2">
            {renderKindBadge(kindCode)}
            <h2 className="text-sm font-bold text-[#14181F]">{sectionTitle}</h2>
            <span className="text-xs text-[#5B6470] font-mono font-bold">({items.length})</span>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-start text-xs border-collapse">
            <thead>
              <tr className="border-b border-[#E1E5DF] bg-white text-[#5B6470] text-[11px] font-bold">
                <th className="py-3 px-4 text-start">اسم الباقة</th>
                <th className="py-3 px-4 text-start">التصنيف الفرعي</th>
                <th className="py-3 px-4 text-start">السعر</th>
                <th className="py-3 px-4 text-start">المدة</th>
                <th className="py-3 px-4 text-start">الجلسات / الحصص</th>
                <th className="py-3 px-4 text-start">سياسة التجميد</th>
                <th className="py-3 px-4 text-start">الدفعة الأولى</th>
                <th className="py-3 px-4 text-start">المشتركون النشطون</th>
                <th className="py-3 px-4 text-start">الحالة</th>
                <th className="py-3 px-4 text-center">الإجراءات</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E1E5DF]">
              {items.map((plan) => {
                const freezeSummary =
                  plan.freezeMaxCount > 0 && plan.freezeMaxTotalDays > 0
                    ? `${plan.freezeMaxTotalDays} يوم على ${plan.freezeMaxCount} مرات`
                    : "غير متاح";

                const upfrontSummary =
                  plan.minUpfrontPercent !== null
                    ? `${plan.minUpfrontPercent}%`
                    : `افتراضي (${gymDefaultUpfront}%)`;

                const sessionsSummary =
                  plan.kind === "CLASS"
                    ? `${plan.sessionsPerWeek || 1}/أسبوع ${
                        plan.totalSessions ? `(إجمالي ${plan.totalSessions})` : ""
                      }`
                    : plan.totalSessions
                    ? `${plan.totalSessions} جلسة`
                    : "غير محدود";

                return (
                  <tr
                    key={plan.id}
                    className={`hover:bg-[#F8F9F7] transition-colors ${
                      !plan.isActive ? "opacity-75 bg-gray-50/50" : ""
                    }`}
                  >
                    <td className="py-3.5 px-4 font-bold text-[#14181F]">
                      <div className="flex items-center gap-2">
                        <span>{plan.name}</span>
                        {plan.grantsFloorAccess && plan.kind === "PT" && (
                          <span
                            className="text-[10px] bg-emerald-50 text-emerald-700 px-1.5 py-0.5 rounded font-medium"
                            title="تتيح دخول صالة الجيم العامة"
                          >
                            + دخول الصالة
                          </span>
                        )}
                      </div>
                    </td>

                    <td className="py-3.5 px-4">
                      {plan.category ? (
                        <button
                          type="button"
                          onClick={() => setCategoryFilter(plan.category!)}
                          className="inline-flex items-center px-2.5 py-1 rounded-lg text-[11px] font-bold bg-[#F2F4F1] hover:bg-[#C6F24E] text-[#14181F] border border-[#E1E5DF] transition-colors"
                        >
                          {plan.category}
                        </button>
                      ) : (
                        <span className="text-[11px] text-gray-400">عام</span>
                      )}
                    </td>

                    <td className="py-3.5 px-4 font-black font-mono text-[#14181F] text-sm">
                      <div>{formatMoney(plan.price)}</div>
                      {plan.kind === "PT" &&
                        plan.commissionBasePrice !== null &&
                        plan.commissionBasePrice !== undefined && (
                          <div className="text-[10px] font-bold text-purple-700 mt-0.5">
                            وعاء العمولة: {formatMoney(plan.commissionBasePrice)}
                          </div>
                        )}
                    </td>

                    <td className="py-3.5 px-4 font-bold text-[#14181F] font-mono">
                      {plan.durationDays} يوم
                    </td>

                    <td className="py-3.5 px-4 text-[#5B6470] font-medium">
                      {sessionsSummary}
                    </td>

                    <td className="py-3.5 px-4 text-[#5B6470] font-medium">
                      {freezeSummary}
                    </td>

                    <td className="py-3.5 px-4 text-[#5B6470] font-medium">
                      {upfrontSummary}
                    </td>

                    <td className="py-3.5 px-4">
                      <div className="flex flex-col gap-0.5">
                        <span
                          className={`inline-flex w-fit font-mono font-bold text-xs px-2.5 py-1 rounded-lg ${
                            (plan.activeSubscribersCount || 0) > 0
                              ? "bg-emerald-50 text-emerald-800 border border-emerald-200"
                              : "bg-[#F2F4F1] text-[#5B6470]"
                          }`}
                        >
                          {plan.activeSubscribersCount || 0} مشترك
                        </span>
                        {plan.totalSubscribersCount !== undefined &&
                          plan.totalSubscribersCount > (plan.activeSubscribersCount || 0) && (
                            <span className="text-[10px] text-[#5B6470] font-mono px-1">
                              تاريخي: {plan.totalSubscribersCount}
                            </span>
                          )}
                      </div>
                    </td>

                    <td className="py-3.5 px-4">{renderStatusBadge(plan.isActive)}</td>

                    <td className="py-3.5 px-4">
                      <div className="flex items-center justify-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => handleDetail(plan)}
                          title="عرض تفاصيل الباقة والمشتركين"
                          className="p-1.5 rounded-lg text-[#5B6470] hover:text-[#14181F] hover:bg-white border border-transparent hover:border-[#E1E5DF] transition-all"
                        >
                          <Eye className="h-4 w-4" />
                        </button>

                        <button
                          type="button"
                          onClick={() => handleEdit(plan)}
                          title="تعديل الباقة"
                          className="p-1.5 rounded-lg text-[#5B6470] hover:text-[#14181F] hover:bg-white border border-transparent hover:border-[#E1E5DF] transition-all"
                        >
                          <Edit2 className="h-4 w-4" />
                        </button>

                        {(plan.activeSubscribersCount || 0) === 0 &&
                          ((plan.totalSubscribersCount ?? 0) === 0 || plan.isActive) && (
                            <button
                              type="button"
                              onClick={() => setSelectedPlanForDelete(plan)}
                              title={
                                (plan.totalSubscribersCount ?? 0) === 0
                                  ? "حذف الباقة نهائياً (غير مستخدمة)"
                                  : "إزالة وإخفاء الباقة (بدون مشتركين نشطين)"
                              }
                              className="p-1.5 rounded-lg text-red-600 hover:text-red-800 hover:bg-red-50 transition-all"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          )}

                        {plan.isActive ? (
                          <button
                            type="button"
                            onClick={() => handleArchiveClick(plan)}
                            title="أرشفة الباقة (إخفاؤها من شاشة البيع)"
                            className="p-1.5 rounded-lg text-amber-600 hover:text-amber-800 hover:bg-amber-50 transition-all"
                          >
                            <Archive className="h-4 w-4" />
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => handleRestoreClick(plan)}
                            title="استعادة وتفعيل الباقة"
                            className="p-1.5 rounded-lg text-emerald-600 hover:text-emerald-800 hover:bg-emerald-50 transition-all"
                          >
                            <RotateCcw className="h-4 w-4" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    );
  };

  if (currentUser && !isAdmin) {
    return (
      <div className="p-8 max-w-lg mx-auto text-center space-y-4 pt-16" dir="rtl">
        <div className="p-8 bg-red-50 border border-red-200 rounded-3xl space-y-3 shadow-subtle">
          <AlertCircle className="h-12 w-12 text-red-600 mx-auto" />
          <h2 className="text-lg font-black text-red-900">غير مصرح بالدخول</h2>
          <p className="text-xs text-red-700 leading-relaxed font-medium">
            صفحة إدارة الباقات والاشتراكات مخصصة لمدير النادي فقط (GYM_ADMIN / SUPER_ADMIN). ليس لحساب الاستقبال صلاحية الوصول أو تعديل الباقات.
          </p>
          <div className="pt-2">
            <Link href="/">
              <Button variant="outline" size="sm" className="text-xs font-bold border-red-300 hover:bg-red-100">
                العودة لشاشة الدخول الرئيسية
              </Button>
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="p-6 md:p-8 space-y-6 max-w-7xl mx-auto" dir="rtl">
      {/* Top Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-black text-[#14181F] flex items-center gap-2.5">
            <Layers className="h-7 w-7 text-[#14181F]" />
            <span>إدارة الباقات والاشتراكات</span>
          </h1>
          <p className="text-sm text-[#5B6470] mt-1">
            إعداد أسعار وخطط العضوية، التدريب الخاص، الحصص الجماعية وسياسات السداد والتجميد
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {stats.unusedActiveOrHardDeletable > 0 && (
            <Button
              variant="outline"
              onClick={() => setIsBulkCleanupOpen(true)}
              className="rounded-xl font-bold flex items-center gap-2 text-sm border-red-200 text-red-700 hover:bg-red-50 hover:border-red-300"
            >
              <Trash2 className="h-4 w-4" />
              <span>مسح الباقات غير المستخدمة ({stats.unusedActiveOrHardDeletable})</span>
            </Button>
          )}
          <Button
            variant="lime"
            onClick={handleCreateNew}
            className="rounded-xl font-bold flex items-center gap-2 shadow-sm text-sm"
          >
            <Plus className="h-4 w-4" />
            <span>إنشاء باقة جديدة</span>
          </Button>
        </div>
      </div>

      {successNotice && (
        <div className="p-3.5 bg-emerald-50 border border-emerald-200 rounded-2xl flex items-center justify-between gap-3 text-xs font-bold text-emerald-900">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
            <span>{successNotice}</span>
          </div>
          <button
            type="button"
            onClick={() => setSuccessNotice(null)}
            className="text-emerald-700 hover:text-emerald-950 px-2 py-0.5 rounded-lg hover:bg-emerald-100"
          >
            إغلاق
          </button>
        </div>
      )}

      {/* Top Stats Counters */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        <button
          type="button"
          onClick={() => {
            setStatusFilter("ALL");
            setUsageFilter("ALL");
          }}
          className="text-start p-3.5 bg-white rounded-2xl border border-[#E1E5DF] hover:border-[#14181F] transition-colors shadow-subtle"
        >
          <span className="text-[11px] font-bold text-[#5B6470] block">إجمالي الباقات</span>
          <b className="text-xl font-black text-[#14181F] font-mono mt-1 block">{stats.total}</b>
        </button>

        <button
          type="button"
          onClick={() => {
            setStatusFilter("ACTIVE");
            setUsageFilter("USED");
          }}
          className={`text-start p-3.5 rounded-2xl border transition-colors shadow-subtle ${
            usageFilter === "USED"
              ? "bg-[#14181F] border-[#14181F] text-white"
              : "bg-white border-[#E1E5DF] hover:border-emerald-500"
          }`}
        >
          <span
            className={`text-[11px] font-bold block ${
              usageFilter === "USED" ? "text-[#C6F24E]" : "text-emerald-700"
            }`}
          >
            مستخدمة حالياً
          </span>
          <b
            className={`text-xl font-black font-mono mt-1 block ${
              usageFilter === "USED" ? "text-white" : "text-emerald-800"
            }`}
          >
            {stats.usedCount}
          </b>
        </button>

        <button
          type="button"
          onClick={() => {
            setStatusFilter("ACTIVE");
            setUsageFilter("UNUSED");
          }}
          className={`text-start p-3.5 rounded-2xl border transition-colors shadow-subtle ${
            usageFilter === "UNUSED"
              ? "bg-red-700 border-red-700 text-white"
              : "bg-white border-[#E1E5DF] hover:border-red-400"
          }`}
        >
          <span
            className={`text-[11px] font-bold block ${
              usageFilter === "UNUSED" ? "text-red-100" : "text-red-600"
            }`}
          >
            غير مستخدمة (نشطة)
          </span>
          <b
            className={`text-xl font-black font-mono mt-1 block ${
              usageFilter === "UNUSED" ? "text-white" : "text-red-700"
            }`}
          >
            {stats.unusedActiveOrHardDeletable}
          </b>
        </button>

        <button
          type="button"
          onClick={() => {
            setStatusFilter("ACTIVE");
            setUsageFilter("ALL");
          }}
          className="text-start p-3.5 bg-white rounded-2xl border border-[#E1E5DF] hover:border-[#14181F] transition-colors shadow-subtle"
        >
          <span className="text-[11px] font-bold text-[#14181F] block">باقات نشطة</span>
          <b className="text-xl font-black text-[#14181F] font-mono mt-1 block">{stats.active}</b>
        </button>

        <button
          type="button"
          onClick={() => {
            setStatusFilter("ARCHIVED");
            setUsageFilter("ALL");
          }}
          className="text-start p-3.5 bg-white rounded-2xl border border-[#E1E5DF] hover:border-[#14181F] transition-colors shadow-subtle"
        >
          <span className="text-[11px] font-bold text-gray-500 block">باقات مؤرشفة</span>
          <b className="text-xl font-black text-gray-600 font-mono mt-1 block">{stats.archived}</b>
        </button>

        <div className="p-3.5 bg-white rounded-2xl border border-[#E1E5DF] shadow-subtle">
          <span className="text-[11px] font-bold text-purple-700 block">اشتراكات نشطة/مجمدة</span>
          <b className="text-xl font-black text-purple-800 font-mono mt-1 block">
            {stats.totalActiveSubscribers}
          </b>
        </div>
      </div>

      {/* Filters & Search Toolbar */}
      <div className="p-4 bg-white rounded-2xl border border-[#E1E5DF] shadow-subtle space-y-3">
        <div className="flex flex-col md:flex-row items-stretch md:items-center justify-between gap-3">
          <div className="relative flex-1 max-w-md">
            <Search className="h-4 w-4 absolute start-3.5 top-3 text-[#5B6470]" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="بحث باسم الباقة أو التصنيف الفرعي..."
              className="w-full ps-10 pe-3.5 py-2 bg-[#F2F4F1] border border-[#E1E5DF] rounded-xl text-sm font-medium text-[#14181F] focus:outline-none focus:border-[#14181F]"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <div className="flex items-center gap-1.5">
              <span className="text-xs font-bold text-[#5B6470]">النوع:</span>
              <SearchableSelect
                value={kindFilter}
                onChange={(e) => setKindFilter(e.target.value)}
                className="px-3 py-1.5 bg-[#F2F4F1] border border-[#E1E5DF] rounded-xl text-xs font-bold text-[#14181F] focus:outline-none"
              >
                <option value="ALL">جميع الأنواع</option>
                <option value="GYM">صالة جيم (GYM)</option>
                <option value="PREMIUM">بريميوم / Bundle (جيم + برايفت)</option>
                <option value="PT">تدريب خاص (PT)</option>
                <option value="CLASS">حصص جماعية (CLASS)</option>
              </SearchableSelect>
            </div>

            {availableCategories.length > 0 && (
              <div className="flex items-center gap-1.5">
                <span className="text-xs font-bold text-[#5B6470]">التصنيف الفرعي:</span>
                <SearchableSelect
                  value={categoryFilter}
                  onValueChange={(val) => setCategoryFilter(val)}
                  options={[
                    { value: "ALL", label: `كل التصنيفات (${scopedPlans.length})` },
                    ...availableCategories.map((c) => ({
                      value: c.name,
                      label: `${c.name} (${c.count})`,
                    })),
                  ]}
                  className="px-3 py-1.5 bg-[#F2F4F1] border border-[#E1E5DF] rounded-xl text-xs font-bold text-[#14181F] focus:outline-none"
                />
              </div>
            )}

            <div className="flex items-center gap-1.5">
              <span className="text-xs font-bold text-[#5B6470]">الاستخدام:</span>
              <SearchableSelect
                value={usageFilter}
                onValueChange={(val) => setUsageFilter(val as "ALL" | "USED" | "UNUSED")}
                options={[
                  { value: "ALL", label: "جميع الباقات" },
                  { value: "USED", label: `المستخدمة فقط (${stats.usedCount})` },
                  { value: "UNUSED", label: "غير المستخدمة (0 مشترك)" },
                ]}
                className="px-3 py-1.5 bg-[#F2F4F1] border border-[#E1E5DF] rounded-xl text-xs font-bold text-[#14181F] focus:outline-none"
              />
            </div>

            <div className="flex items-center gap-1.5">
              <span className="text-xs font-bold text-[#5B6470]">الحالة:</span>
              <SearchableSelect
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="px-3 py-1.5 bg-[#F2F4F1] border border-[#E1E5DF] rounded-xl text-xs font-bold text-[#14181F] focus:outline-none"
              >
                <option value="ACTIVE">النشطة فقط</option>
                <option value="ALL">الكل (نشطة + مؤرشفة)</option>
                <option value="ARCHIVED">المؤرشفة فقط</option>
              </SearchableSelect>
            </div>
          </div>
        </div>

        {/* Quick usage filter bar */}
        <div className="pt-2.5 border-t border-[#E1E5DF] flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] font-bold text-[#5B6470] me-1 inline-flex items-center gap-1">
              <Users className="h-3.5 w-3.5" />
              فلتر الاستخدام:
            </span>
            {(
              [
                { value: "ALL", label: "الكل" },
                { value: "USED", label: `الباقات المستخدمة فقط (${stats.usedCount})` },
                { value: "UNUSED", label: "غير المستخدمة (0 مشترك)" },
              ] as const
            ).map((opt) => {
              const active = usageFilter === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => setUsageFilter(opt.value)}
                  className={`px-3 py-1 rounded-xl text-xs font-bold border transition-all ${
                    active
                      ? "bg-[#14181F] text-[#C6F24E] border-[#14181F]"
                      : "bg-[#F6F8F5] text-[#5B6470] border-[#E1E5DF] hover:border-[#14181F]/40 hover:text-[#14181F]"
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>

          {usageFilter === "UNUSED" && stats.unusedActiveOrHardDeletable > 0 && (
            <button
              type="button"
              onClick={() => setIsBulkCleanupOpen(true)}
              className="inline-flex items-center gap-1.5 px-3 py-1 rounded-xl text-xs font-bold bg-red-50 text-red-700 border border-red-200 hover:bg-red-100 transition-colors"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>مسح كل الباقات غير المستخدمة ({stats.unusedActiveOrHardDeletable})</span>
            </button>
          )}
        </div>

        {/* Sub-category quick pills bar (matches legacy AllSect sections) */}
        {availableCategories.length > 0 && (
          <div className="pt-2.5 border-t border-[#E1E5DF] flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] font-bold text-[#5B6470] me-1">التصنيفات الفرعية:</span>
            <button
              type="button"
              onClick={() => setCategoryFilter("ALL")}
              className={`px-3 py-1 rounded-xl text-xs font-bold border transition-all ${
                categoryFilter === "ALL"
                  ? "bg-[#14181F] text-[#C6F24E] border-[#14181F]"
                  : "bg-[#F6F8F5] text-[#5B6470] border-[#E1E5DF] hover:border-[#14181F]/40 hover:text-[#14181F]"
              }`}
            >
              الكل ({scopedPlans.length})
            </button>
            {availableCategories.map((cat) => {
              const active = categoryFilter === cat.name;
              return (
                <button
                  key={cat.name}
                  type="button"
                  onClick={() => setCategoryFilter(active ? "ALL" : cat.name)}
                  className={`px-3 py-1 rounded-xl text-xs font-bold border transition-all flex items-center gap-1.5 ${
                    active
                      ? "bg-[#14181F] text-[#C6F24E] border-[#14181F] shadow-xs"
                      : "bg-white text-[#14181F] border-[#E1E5DF] hover:border-[#14181F]"
                  }`}
                >
                  <span>{cat.name}</span>
                  <span
                    className={`text-[10px] font-mono px-1.5 py-0.2 rounded-md ${
                      active ? "bg-white/20 text-[#C6F24E]" : "bg-[#F2F4F1] text-[#5B6470]"
                    }`}
                  >
                    {cat.count}
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Main Content: Grouped Plans Tables */}
      {isLoading ? (
        <div className="p-16 text-center text-[#5B6470] bg-white rounded-2xl border border-[#E1E5DF] space-y-3">
          <div className="w-8 h-8 border-3 border-[#14181F] border-t-transparent rounded-full animate-spin mx-auto"></div>
          <p className="text-sm font-bold">جاري تحميل قائمة الباقات...</p>
        </div>
      ) : error ? (
        <div className="p-8 text-center text-red-700 bg-red-50 rounded-2xl border border-red-200 space-y-2">
          <AlertCircle className="h-6 w-6 text-red-500 mx-auto" />
          <p className="text-sm font-bold">{error}</p>
          <Button variant="outline" onClick={fetchPlans} className="mt-2 text-xs">
            إعادة المحاولة
          </Button>
        </div>
      ) : filteredPlans.length === 0 ? (
        <div className="p-12 text-center text-[#5B6470] bg-white rounded-2xl border border-[#E1E5DF] space-y-3">
          <Layers className="h-10 w-10 text-gray-300 mx-auto" />
          <p className="text-base font-bold text-[#14181F]">لم يتم العثور على أي باقات</p>
          <p className="text-xs text-[#5B6470]">
            لا توجد باقات تطابق معايير البحث أو التصفية الحالية.
          </p>
          <Button variant="lime" onClick={handleCreateNew} className="text-xs font-bold rounded-xl mt-2">
            إنشاء أول باقة
          </Button>
        </div>
      ) : (
        <div className="space-y-2">
          {renderPlansTable(groupedPlans.GYM, "باقات صالة الجيم العامة (GYM)", "GYM")}
          {renderPlansTable(groupedPlans.PREMIUM, "باقات البريميوم الشاملة — جيم + برايفت (Bundle)", "PREMIUM")}
          {renderPlansTable(groupedPlans.PT, "باقات التدريب الخاص (PT)", "PT")}
          {renderPlansTable(groupedPlans.CLASS, "باقات الحصص الجماعية (CLASS)", "CLASS")}
        </div>
      )}

      {/* Modals & Drawers */}
      <PlanFormSheet
        isOpen={isFormOpen}
        onClose={() => {
          setIsFormOpen(false);
          setSelectedPlanForEdit(null);
        }}
        onSuccess={() => {
          fetchPlans();
        }}
        planToEdit={selectedPlanForEdit}
        existingCategories={allCategoryNames}
      />

      <PlanDetailDrawer
        isOpen={Boolean(selectedPlanForDetail)}
        onClose={() => setSelectedPlanForDetail(null)}
        plan={selectedPlanForDetail}
      />

      <ArchivePlanDialog
        isOpen={Boolean(selectedPlanForArchive)}
        onClose={() => setSelectedPlanForArchive(null)}
        onSuccess={() => {
          fetchPlans();
        }}
        plan={selectedPlanForArchive}
      />

      <RestorePlanDialog
        isOpen={Boolean(selectedPlanForRestore)}
        onClose={() => setSelectedPlanForRestore(null)}
        onSuccess={() => {
          fetchPlans();
        }}
        plan={selectedPlanForRestore}
      />

      <DeleteUnusedPlansDialog
        isOpen={isBulkCleanupOpen || Boolean(selectedPlanForDelete)}
        onClose={() => {
          setIsBulkCleanupOpen(false);
          setSelectedPlanForDelete(null);
        }}
        onSuccess={(message) => {
          setSuccessNotice(message);
          fetchPlans();
        }}
        singlePlan={selectedPlanForDelete}
        allPlans={plans}
      />
    </div>
  );
}
