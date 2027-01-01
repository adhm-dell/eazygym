"use client";

import React, { useMemo, useState } from "react";
import { Trash2, Archive, AlertTriangle } from "lucide-react";
import { Dialog, Button } from "@gym/ui";
import { plansApi } from "../api";
import type { Plan } from "@gym/contracts";

interface DeleteUnusedPlansDialogProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: (message: string) => void;
  /** When set, deletes/cleans a single unused plan; otherwise runs bulk cleanup on all unused plans. */
  singlePlan?: Plan | null;
  /** Full list of gym plans used to compute exact preview counts in bulk mode. */
  allPlans?: Plan[];
}

export function DeleteUnusedPlansDialog({
  isOpen,
  onClose,
  onSuccess,
  singlePlan = null,
  allPlans = [],
}: DeleteUnusedPlansDialogProps) {
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const { hardDeleteList, archiveList } = useMemo(() => {
    if (singlePlan) {
      const total = singlePlan.totalSubscribersCount ?? 0;
      if (total === 0) {
        return { hardDeleteList: [singlePlan], archiveList: [] as Plan[] };
      }
      return {
        hardDeleteList: [] as Plan[],
        archiveList: singlePlan.isActive ? [singlePlan] : [],
      };
    }

    const hard: Plan[] = [];
    const arch: Plan[] = [];
    for (const p of allPlans) {
      const active = p.activeSubscribersCount ?? 0;
      if (active > 0) continue;
      const total = p.totalSubscribersCount ?? 0;
      if (total === 0) {
        hard.push(p);
      } else if (p.isActive) {
        arch.push(p);
      }
    }
    return { hardDeleteList: hard, archiveList: arch };
  }, [singlePlan, allPlans]);

  const totalAffected = hardDeleteList.length + archiveList.length;

  const handleConfirm = async () => {
    setIsSubmitting(true);
    setError(null);
    try {
      if (singlePlan) {
        const res = await plansApi.deletePlan(singlePlan.id);
        const msg =
          res.mode === "HARD_DELETED"
            ? `تم حذف الباقة "${singlePlan.name}" نهائياً.`
            : `تم أرشفة وإخفاء الباقة "${singlePlan.name}" من شاشة البيع (لوجود ${res.historicalCount} اشتراك منتهي سابق بالسجل المالي).`;
        onSuccess(msg);
        onClose();
      } else {
        const res = await plansApi.cleanupUnusedPlans();
        const parts: string[] = [];
        if (res.hardDeletedCount > 0) {
          parts.push(`حذف نهائي لـ ${res.hardDeletedCount} باقة`);
        }
        if (res.archivedCount > 0) {
          parts.push(`أرشفة وإخفاء ${res.archivedCount} باقة قديمة`);
        }
        const msg =
          parts.length > 0
            ? `تم تنظيف الباقات غير المستخدمة بنجاح: ${parts.join(" و ")}.`
            : "لا توجد باقات غير مستخدمة تحتاج إلى مسح حالياً.";
        onSuccess(msg);
        onClose();
      }
    } catch (err: any) {
      setError(err?.message || "حدث خطأ أثناء حذف الباقات غير المستخدمة.");
    } finally {
      setIsSubmitting(false);
    }
  };

  const titleText = singlePlan
    ? (singlePlan.totalSubscribersCount ?? 0) === 0
      ? `حذف الباقة نهائياً: ${singlePlan.name}`
      : `إزالة باقة غير مستخدمة: ${singlePlan.name}`
    : "مسح الباقات غير المستخدمة";

  return (
    <Dialog
      isOpen={isOpen}
      onClose={onClose}
      title={
        <div className="flex items-center gap-2 text-red-700">
          <Trash2 className="h-5 w-5 shrink-0" />
          <span>{titleText}</span>
        </div>
      }
      description={
        singlePlan
          ? "تأكيد تنظيف الباقة التي لا تحتوي على مشتركين نشطين"
          : "تنظيف كافة الباقات التي لا تحتوي على أي مشتركين نشطين أو مجمدين حالياً"
      }
      footer={
        <div className="flex items-center justify-end gap-2 pt-2">
          <Button variant="outline" onClick={onClose} disabled={isSubmitting}>
            إلغاء
          </Button>
          <Button
            variant="destructive"
            onClick={handleConfirm}
            isLoading={isSubmitting}
            disabled={isSubmitting || totalAffected === 0}
            className="font-bold"
          >
            {singlePlan
              ? (singlePlan.totalSubscribersCount ?? 0) === 0
                ? "تأكيد الحذف النهائي"
                : "تأكيد الإخفاء والأرشفة"
              : `تأكيد المسح (${totalAffected} باقة)`}
          </Button>
        </div>
      }
    >
      <div className="space-y-3 pt-2 text-start text-xs leading-relaxed text-[#5B6470]" dir="rtl">
        {error && (
          <div className="p-3 bg-red-50 text-red-700 rounded-xl border border-red-200 font-bold">
            {error}
          </div>
        )}

        {totalAffected === 0 ? (
          <div className="p-4 bg-[#F2F4F1] border border-[#E1E5DF] rounded-xl text-[#14181F] font-bold text-center">
            لا توجد باقات نشطة غير مستخدمة لمسحها حالياً.
          </div>
        ) : (
          <>
            <div className="p-3.5 bg-red-50/70 border border-red-200 rounded-xl text-red-950 space-y-2">
              <div className="flex items-center gap-1.5 font-black text-sm text-red-900">
                <AlertTriangle className="h-4 w-4 shrink-0" />
                <span>ملخص الإجراء على {totalAffected} باقة غير مستخدمة:</span>
              </div>
              <ul className="space-y-1.5 text-xs">
                {hardDeleteList.length > 0 && (
                  <li className="flex items-start gap-2">
                    <Trash2 className="h-3.5 w-3.5 text-red-600 mt-0.5 shrink-0" />
                    <span>
                      <b>حذف نهائي ({hardDeleteList.length} باقة):</b> باقات لم يُسجّل عليها أي
                      اشتراك من قبل — سيتم حذفها نهائياً من قاعدة البيانات.
                    </span>
                  </li>
                )}
                {archiveList.length > 0 && (
                  <li className="flex items-start gap-2">
                    <Archive className="h-3.5 w-3.5 text-amber-700 mt-0.5 shrink-0" />
                    <span>
                      <b>أرشفة وإخفاء ({archiveList.length} باقة):</b> باقات ليس عليها أي مشترك
                      نشط أو مجمد حالياً، لكن لها اشتراكات منتهية سابقة — سيتم إخفاؤها فوراً من
                      الباقات النشطة وشاشة البيع (POS) مع الحفاظ على سجل الاشتراكات والتقارير المالية.
                    </span>
                  </li>
                )}
              </ul>
            </div>

            {!singlePlan && totalAffected > 0 && (
              <div className="border border-[#E1E5DF] rounded-xl overflow-hidden">
                <div className="px-3 py-2 bg-[#F8F9F7] border-b border-[#E1E5DF] text-[11px] font-bold text-[#14181F]">
                  الباقات المشمولة ({totalAffected}):
                </div>
                <div className="max-h-48 overflow-y-auto divide-y divide-[#E1E5DF] bg-white">
                  {[...hardDeleteList, ...archiveList].map((p) => {
                    const isHard = (p.totalSubscribersCount ?? 0) === 0;
                    return (
                      <div
                        key={p.id}
                        className="px-3 py-2 flex items-center justify-between gap-2 text-[11px]"
                      >
                        <div className="font-bold text-[#14181F] truncate">
                          {p.name}
                          {p.category && (
                            <span className="text-[#5B6470] font-normal ms-1.5">
                              ({p.category})
                            </span>
                          )}
                        </div>
                        <span
                          className={`shrink-0 px-2 py-0.5 rounded-md font-bold text-[10px] ${
                            isHard
                              ? "bg-red-100 text-red-700"
                              : "bg-amber-100 text-amber-800"
                          }`}
                        >
                          {isHard
                            ? "حذف نهائي"
                            : `إخفاء (${p.totalSubscribersCount} منتهي)`}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </Dialog>
  );
}
