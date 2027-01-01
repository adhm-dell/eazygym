"use client";

import React, { useState, useEffect } from "react";
import {
  Dialog,
  Badge,
  Chip,
  Button,
} from "@gym/ui";
import { Dumbbell, Calendar, FileSpreadsheet } from "lucide-react";
import { fetchCoachCommission } from "../api";
import { downloadExcelWorkbook } from "../../../lib/excel-export";

interface CoachMilestonesModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  coach: { id: string; name: string } | null;
  monthStr: string; // "2026-01"
}

export function CoachMilestonesModal({
  open,
  onOpenChange,
  coach,
  monthStr,
}: CoachMilestonesModalProps) {
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!open || !coach) return;
    setLoading(true);
    fetchCoachCommission(coach.id, monthStr)
      .then((res) => setData(res))
      .catch(() => setData(null))
      .finally(() => setLoading(false));
  }, [open, coach, monthStr]);

  if (!coach) return null;

  const getStatusLabel = (status: string) => {
    switch (status) {
      case "PAID":
        return "مدفوع ومقفل (PAID)";
      case "EARNED":
        return "مستحق (EARNED)";
      case "PENDING":
        return "معلق (PENDING)";
      case "VOID":
        return "ملغي (VOID)";
      default:
        return status;
    }
  };

  const handleExportExcel = () => {
    if (!data || !coach) return;

    const entries: any[] = data.entries || [];
    let totalAllocatedBase = 0;
    let totalEstimatedCommission = 0;

    const entryRows = entries.map((entry, idx) => {
      const isClass = entry.entryKind === "CLASS";
      const allocatedBase = Number(entry.allocatedBase ?? 0);
      const appliedPercent = Number(
        entry.appliedPercent ??
          (isClass ? data.classCommissionPercent ?? 50 : data.currentTier?.percent ?? 0)
      );
      const estimatedCommission = Number(entry.estimatedCommission ?? 0);
      const sharePercent = Math.round(((entry.shareBps ?? 10000) / 10000) * 100);

      totalAllocatedBase += allocatedBase;
      totalEstimatedCommission += estimatedCommission;

      const planLabel =
        isClass && entry.className
          ? `${entry.plan?.name || "كلاس"} (${entry.className})`
          : entry.plan?.name || (isClass ? "كلاس" : "PT");

      return [
        idx + 1,
        entry.member?.name || "مشترك",
        entry.member?.code || "—",
        isClass ? "كلاس (CLASS)" : "تدريب خاص (PT)",
        planLabel,
        `#${entry.milestoneIndex}`,
        sharePercent,
        allocatedBase,
        appliedPercent,
        estimatedCommission,
        entry.dueDate ? new Date(entry.dueDate).toISOString().slice(0, 10) : "—",
        getStatusLabel(entry.status),
      ];
    });

    const summaryRows: Array<[string, string | number]> = [
      ["اسم الكابتن", coach.name],
      ["الشهر", monthStr],
      ["الراتب الأساسي (ج.م)", Number(data.coach?.baseSalary ?? 0)],
      ["إيراد PT المحصل في الشهر (ج.م)", Number(data.collectedRevenue ?? 0)],
      ["شريحة عمولة PT (%)", Number(data.currentTier?.percent ?? 0)],
      ["أساس عمولة PT المستحق (ج.م)", Number(data.ptCommissionableBase ?? 0)],
      ["عمولة PT المستحقة (ج.م)", Number(data.ptCommissionAmount ?? 0)],
      ["نسبة عمولة الكلاسيس (%)", Number(data.classCommissionPercent ?? 50)],
      ["عمولة الكلاسيس المستحقة (ج.م)", Number(data.classCommissionAmount ?? 0)],
      ["إجمالي العمولة (ج.م)", Number(data.commissionAmount ?? 0)],
      ["المكافآت (ج.م)", Number(data.bonusesTotal ?? 0)],
      ["الخصومات (ج.م)", Number(data.deductionsTotal ?? 0)],
      ["التسويات (ج.م)", Number(data.adjustmentsTotal ?? 0)],
      ["صافي الدخل المتوقع (ج.م)", Number(data.netExpectedIncome ?? 0)],
    ];

    const safeCoachName = coach.name.replace(/[\\/:*?"<>|]/g, "_").trim();
    downloadExcelWorkbook(`عمولات_${safeCoachName}_${monthStr}.xlsx`, [
      {
        name: "جدول المحطات المستحقة",
        rtl: true,
        columns: [
          { header: "#", width: 6, format: "number" },
          { header: "اسم المشترك", width: 24, format: "text" },
          { header: "كود العضو", width: 14, format: "text" },
          { header: "النوع", width: 16, format: "text" },
          { header: "الباقة", width: 24, format: "text" },
          { header: "المحطة", width: 10, format: "text" },
          { header: "حصة الكابتن %", width: 14, format: "percent" },
          { header: "المحصل (Base)", width: 16, format: "currency" },
          { header: "نسبة العمولة %", width: 15, format: "percent" },
          { header: "العمولة (ج.م)", width: 16, format: "currency" },
          { header: "تاريخ الاستحقاق", width: 16, format: "text" },
          { header: "الحالة", width: 18, format: "text" },
        ],
        rows: entryRows,
        totalsRow: [
          "",
          "الإجمالي",
          "",
          "",
          `${entryRows.length} محطة`,
          "",
          "",
          Number(totalAllocatedBase.toFixed(2)),
          "",
          Number(totalEstimatedCommission.toFixed(2)),
          "",
          "",
        ],
      },
      {
        name: "ملخص الكابتن",
        rtl: true,
        columns: [
          { header: "البند", width: 32, format: "text" },
          { header: "القيمة", width: 22, format: "currency" },
        ],
        rows: summaryRows,
      },
    ]);
  };

  const getStatusBadge = (status: string) => {
    switch (status) {
      case "PAID":
        return <Badge variant="g">مدفوع ومقفل (PAID)</Badge>;
      case "EARNED":
        return <Badge variant="g">مستحق (EARNED)</Badge>;
      case "PENDING":
        return <Badge variant="w">معلق (PENDING)</Badge>;
      case "VOID":
        return <Badge variant="r">ملغي (VOID)</Badge>;
      default:
        return <Badge variant="default">{status}</Badge>;
    }
  };

  return (
    <Dialog
      isOpen={open}
      onClose={() => onOpenChange(false)}
      maxWidth="2xl"
      className="bg-white text-[#14181F] rounded-2xl p-6"
      title={
        <div className="flex items-center justify-between w-full">
          <div className="flex items-center gap-2 text-xl font-bold">
            <Dumbbell className="h-5 w-5 text-[#14181F]" />
            <span>تفاصيل محطات عمولة الكابتن: {coach.name}</span>
          </div>
          <Chip>
            <Calendar className="h-3.5 w-3.5 me-1 text-[#5B6470]" />
            <span>شهر {monthStr}</span>
          </Chip>
        </div>
      }
      footer={
        <div className="flex items-center justify-between gap-3 w-full">
          <Button
            variant="lime"
            onClick={handleExportExcel}
            disabled={loading || !data}
            className="rounded-xl font-black flex items-center gap-2"
          >
            <FileSpreadsheet className="h-4 w-4" />
            <span>تصدير Excel (.xlsx)</span>
          </Button>
          <Button variant="default" onClick={() => onOpenChange(false)} className="rounded-xl font-bold">
            إغلاق
          </Button>
        </div>
      }
    >
      <div className="py-2" dir="rtl">
        {loading ? (
          <div className="py-12 text-center text-sm text-[#5B6470]">جاري تحميل محطات الكابتن...</div>
        ) : !data ? (
          <div className="py-12 text-center text-sm text-[#B3261E]">تعذر تحميل البيانات</div>
        ) : (
          <div className="space-y-4">
            {/* Summary KPI Cards */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="p-3 rounded-xl bg-[#F2F4F1] border border-[#E1E5DF]">
                <span className="text-[11px] text-[#5B6470] block font-medium">الراتب الأساسي</span>
                <span className="text-base font-bold text-[#14181F] tabular-nums">
                  {data.coach?.baseSalary?.toLocaleString() || 0} ج.م
                </span>
              </div>

              <div className="p-3 rounded-xl bg-[#F2F4F1] border border-[#E1E5DF]">
                <span className="text-[11px] text-[#5B6470] block font-medium">عمولة PT (شريحة {data.currentTier?.percent || 0}%)</span>
                <span className="text-base font-bold text-[#14181F] tabular-nums">
                  {(data.ptCommissionAmount ?? data.commissionAmount ?? 0).toLocaleString()} ج.م
                </span>
                <span className="text-[10px] text-[#5B6470] block">
                  محصل: {data.collectedRevenue?.toLocaleString() || 0} ج.م
                </span>
              </div>

              <div className="p-3 rounded-xl bg-amber-50/70 border border-amber-200">
                <span className="text-[11px] text-amber-900 block font-bold">
                  عمولة الكلاسيس ({data.classCommissionPercent ?? 50}%)
                </span>
                <span className="text-base font-bold text-amber-950 tabular-nums">
                  {(data.classCommissionAmount ?? 0).toLocaleString()} ج.م
                </span>
                <span className="text-[10px] text-amber-800 block">
                  {data.classSubscribersCount ?? 0} مشترك · أساس {(data.classCommissionableBase ?? 0).toLocaleString()} ج.م
                </span>
              </div>

              <div className="p-3 rounded-xl bg-[#C6F24E]/20 border border-[#C6F24E] text-[#14181F]">
                <span className="text-[11px] font-bold block opacity-80">إجمالي العمولة</span>
                <span className="text-base font-black tabular-nums">
                  {data.commissionAmount?.toLocaleString() || 0} ج.م
                </span>
              </div>
            </div>

            {/* Next Tier Progress */}
            {data.nextTier && (
              <div className="p-3 rounded-xl bg-[#F9FAF9] border border-[#E1E5DF] text-xs">
                <div className="flex justify-between font-bold mb-1">
                  <span>الشريحة التالية: {data.nextTier.percent}% (عند {data.nextTier.minRevenue?.toLocaleString()} ج.م)</span>
                  <span className="text-[#5B6470]">متبقي {data.nextTier.neededRevenue?.toLocaleString()} ج.م محصل</span>
                </div>
                <div className="h-2 rounded-full bg-[#E1E5DF] overflow-hidden">
                  <div
                    className="h-full bg-[#14181F] rounded-full"
                    style={{
                      width: `${Math.min(100, Math.round((data.collectedRevenue / data.nextTier.minRevenue) * 100))}%`,
                    }}
                  />
                </div>
              </div>
            )}

            {/* Milestones Schedule Table */}
            <div>
              <h4 className="text-sm font-bold text-[#14181F] mb-2">
                جدول المحطات المستحقة (التدريب الشخصي PT والحصص الجماعية Classes)
              </h4>

              {data.entries?.length === 0 ? (
                <div className="p-6 text-center text-xs text-[#5B6470] bg-[#F2F4F1] rounded-xl">
                  لا توجد محطات مستحقة للكابتن في هذا الشهر
                </div>
              ) : (
                <div className="overflow-x-auto border border-[#E1E5DF] rounded-xl">
                  <table className="w-full text-xs text-start border-collapse">
                    <thead className="bg-[#F2F4F1] border-b border-[#E1E5DF] text-[#5B6470] font-semibold">
                      <tr>
                        <th className="py-2 px-3 text-start">المشترك</th>
                        <th className="py-2 px-3 text-start">النوع / الباقة</th>
                        <th className="py-2 px-3 text-center">المحطة</th>
                        <th className="py-2 px-3 text-end">المحصل (Base)</th>
                        <th className="py-2 px-3 text-center">النسبة</th>
                        <th className="py-2 px-3 text-end">العمولة</th>
                        <th className="py-2 px-3 text-start">الاستحقاق</th>
                        <th className="py-2 px-3 text-center">الحالة</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E1E5DF]">
                      {data.entries?.map((entry: any) => {
                        const isClass = entry.entryKind === "CLASS";
                        return (
                          <tr key={entry.id} className="hover:bg-[#F9FAF9]">
                            <td className="py-2 px-3 font-bold text-[#14181F]">
                              {entry.member?.name || "مشترك"}
                              <span className="block text-[10px] text-[#5B6470] font-normal">
                                كود: {entry.member?.code || "—"}
                              </span>
                            </td>
                            <td className="py-2 px-3 text-[#5B6470]">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <Badge variant={isClass ? "w" : "default"} className="text-[10px]">
                                  {isClass ? "كلاس" : "PT"}
                                </Badge>
                                <span className="font-semibold text-[#14181F]">
                                  {entry.plan?.name || (isClass ? "كلاس" : "PT")}
                                </span>
                              </div>
                              {isClass && entry.className && (
                                <span className="block text-[10px] text-amber-800 mt-0.5 font-medium">
                                  الكلاس: {entry.className}
                                </span>
                              )}
                            </td>
                            <td className="py-2 px-3 text-center font-bold text-[#14181F]">
                              #{entry.milestoneIndex}
                              {entry.shareBps < 10000 && (
                                <span className="block text-[10px] text-[#5B6470] font-normal">
                                  ({Math.round(entry.shareBps / 100)}%)
                                </span>
                              )}
                            </td>
                            <td className="py-2 px-3 text-end font-bold text-[#14181F] tabular-nums">
                              {entry.allocatedBase?.toLocaleString()} ج.م
                            </td>
                            <td className="py-2 px-3 text-center font-bold text-[#14181F] tabular-nums">
                              {entry.appliedPercent ?? (isClass ? data.classCommissionPercent ?? 50 : data.currentTier?.percent ?? 0)}%
                            </td>
                            <td className="py-2 px-3 text-end font-black text-emerald-700 tabular-nums">
                              {(entry.estimatedCommission ?? 0).toLocaleString()} ج.م
                            </td>
                            <td className="py-2 px-3 text-start text-[#5B6470] tabular-nums">
                              {new Date(entry.dueDate).toLocaleDateString("ar-EG")}
                            </td>
                            <td className="py-2 px-3 text-center">{getStatusBadge(entry.status)}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </Dialog>
  );
}
