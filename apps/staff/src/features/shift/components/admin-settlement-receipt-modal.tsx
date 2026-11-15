"use client";

import React, { useState } from "react";
import { Dialog, Button } from "@gym/ui";
import { formatMoney } from "../../../lib/money";
import { Printer, CheckCircle2, AlertTriangle, Receipt, Building2, User, Clock, ShieldCheck } from "lucide-react";
import { useShift } from "../../../lib/shift-context";

interface AdminSettlementReceiptModalProps {
  isOpen: boolean;
  onClose: () => void;
  settlement: any | null;
}

export function AdminSettlementReceiptModal({
  isOpen,
  onClose,
  settlement,
}: AdminSettlementReceiptModalProps) {
  const [printFormat, setPrintFormat] = useState<"a4" | "80mm">("a4");
  const { currentUser } = useShift();

  if (!isOpen || !settlement) return null;

  const gymName =
    (currentUser as any)?.gym?.name ||
    (currentUser as any)?.gymName ||
    "EazyGym - المركز الرئيسي";

  const settlementId = settlement.settlementId || settlement.batchId || "SETTLE-N/A";
  const settledAt = settlement.settledAt || settlement.createdAt || new Date().toISOString();
  const settledByName = settlement.settledByName || "الإدارة";
  const note = settlement.note || "تم استلام الكاش وتصفير الدرج بواسطة الإدارة";
  const staffNames = settlement.staffNames || (settlement.shifts ? Array.from(new Set(settlement.shifts.map((s: any) => s.staffName || s.staff?.name).filter(Boolean))) : []);
  const shiftsCount = settlement.shiftsCount ?? settlement.shifts?.length ?? 1;

  const totals = settlement.totals || {
    totalOpeningCash: settlement.totalOpeningCash ?? 0,
    totalExpensesFromDrawer: settlement.totalExpensesFromDrawer ?? 0,
    totalCashDisbursementVouchers: settlement.totalCashDisbursementVouchers ?? 0,
    totalExpectedCash: settlement.totalExpected ?? 0,
    totalCountedCash: settlement.totalCounted ?? 0,
    totalVariance: settlement.totalVariance ?? 0,
    collectedCash: settlement.collectedCash ?? settlement.totalCounted ?? 0,
  };

  const totalExpenses = (totals.totalExpensesFromDrawer || 0) + (totals.totalCashDisbursementVouchers || 0);
  const variance = totals.totalVariance ?? (totals.totalCountedCash - totals.totalExpectedCash);
  const collectedCash = settlement.collectedCash ?? totals.collectedCash ?? totals.totalCountedCash;

  const expenses = settlement.expenses || [];
  const vouchers = settlement.vouchers || [];
  const shifts = settlement.shifts || [];

  return (
    <Dialog
      isOpen={isOpen}
      onClose={onClose}
      title={
        <div className="flex items-center justify-between w-full pe-6">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-5 w-5 text-emerald-600" />
            <span className="font-bold text-[16px]">
              إذن استلام وتوريد الخزينة الرئيسية #{settlementId}
            </span>
          </div>

          <div className="flex items-center gap-1 bg-[#F2F4F1] p-1 rounded-xl">
            <button
              type="button"
              onClick={() => setPrintFormat("a4")}
              className={`px-3 py-1 text-[12px] font-bold rounded-lg transition-colors ${
                printFormat === "a4"
                  ? "bg-white shadow text-[#14181F]"
                  : "text-[#5B6470]"
              }`}
            >
              سند رسمي A4
            </button>
            <button
              type="button"
              onClick={() => setPrintFormat("80mm")}
              className={`px-3 py-1 text-[12px] font-bold rounded-lg transition-colors ${
                printFormat === "80mm"
                  ? "bg-white shadow text-[#14181F]"
                  : "text-[#5B6470]"
              }`}
            >
              إيصال حراري 80 مم
            </button>
          </div>
        </div>
      }
      maxWidth="xl"
      footer={
        <div className="flex items-center justify-between w-full">
          <span className="text-xs text-gray-400">
            تم تسجيل هذه التقفيلة بنجاح في سجل تسويات الخزينة
          </span>
          <div className="flex items-center gap-2">
            <Button variant="outline" onClick={onClose}>
              إغلاق
            </Button>
            <Button
              onClick={() => window.print()}
              className="bg-[#14181F] text-[#C6F24E] hover:bg-[#262D38] font-bold flex items-center gap-2"
            >
              <Printer className="h-4 w-4" />
              <span>طباعة السند / الإيصال الآن</span>
            </Button>
          </div>
        </div>
      }
    >
      <div className="py-2" dir="rtl">
        {printFormat === "80mm" ? (
          /* =========================================================================
             80mm Thermal Receipt Layout
             ========================================================================= */
          <div className="bg-white border-2 border-dashed border-[#E1E5DF] p-5 rounded-2xl max-w-sm mx-auto font-mono text-[13px] text-center print:border-none print:p-0">
            <div className="font-bold text-[18px] text-[#14181F]">{gymName}</div>
            <div className="text-[12px] font-bold text-gray-700 mt-0.5">
              إذن استلام وتوريد الخزينة الرئيسية
            </div>
            <div className="text-[11px] text-gray-500 font-mono">
              (تسوية وتصفير ورديات الإدارة)
            </div>

            <div className="my-2.5 border-t border-dashed border-[#14181F]" />

            <div className="text-start space-y-1 text-[11px]">
              <div>
                <b>رقم السند:</b> #{settlementId}
              </div>
              <div>
                <b>التاريخ والوقت:</b> {new Date(settledAt).toLocaleString("ar-EG")}
              </div>
              <div>
                <b>المشرف المستلم:</b> {settledByName}
              </div>
              <div>
                <b>عدد الورديات:</b> {shiftsCount} وردية
              </div>
              {staffNames.length > 0 && (
                <div>
                  <b>الموظفين:</b> {staffNames.join("، ")}
                </div>
              )}
            </div>

            <div className="my-2.5 border-t border-dashed border-[#14181F]" />

            {/* Financial Totals */}
            <div className="text-start space-y-1 text-[12px]">
              <div className="font-bold text-[12px] mb-1">ملخص الحسابات النقدية:</div>
              <div className="flex justify-between">
                <span>الرصيد الافتتاحي:</span>
                <span>{formatMoney(totals.totalOpeningCash || 0)}</span>
              </div>
              <div className="flex justify-between text-red-700">
                <span>(-) مصروفات الأدراج:</span>
                <span>-{formatMoney(totalExpenses)}</span>
              </div>
              <div className="flex justify-between font-bold border-t border-dotted border-gray-300 pt-1">
                <span>النقدية المتوقعة:</span>
                <span>{formatMoney(totals.totalExpectedCash || 0)}</span>
              </div>
              <div className="flex justify-between font-bold">
                <span>النقدية الفعلية المفرزة:</span>
                <span>{formatMoney(totals.totalCountedCash || 0)}</span>
              </div>
              <div className="flex justify-between text-xs">
                <span>فارق الجرد:</span>
                <span
                  className={
                    variance < 0
                      ? "text-red-600 font-bold"
                      : variance > 0
                      ? "text-emerald-700 font-bold"
                      : "text-gray-600 font-bold"
                  }
                >
                  {variance > 0 && "+"}
                  {formatMoney(variance)}
                </span>
              </div>
            </div>

            <div className="my-2.5 border-t-2 border-[#14181F]" />

            {/* Main Remittance Amount */}
            <div className="bg-gray-50 p-2.5 rounded-xl border border-gray-200 text-start my-2">
              <span className="text-[11px] block font-bold text-gray-600">
                المبلغ المورد للخزينة الرئيسية:
              </span>
              <span className="text-[18px] font-black font-mono text-[#14181F] block mt-0.5">
                {formatMoney(collectedCash)}
              </span>
              <span className="text-[10px] text-gray-500 block">
                (تم تصفير أدراج الورديات واستلام العهدة)
              </span>
            </div>

            {/* Expenses preview on thermal if any */}
            {expenses.length > 0 && (
              <div className="text-start mt-3 pt-2 border-t border-dashed border-gray-300 text-[11px]">
                <div className="font-bold mb-1">
                  المصروفات المنصرفة ({expenses.length} بنود):
                </div>
                {expenses.map((e: any, idx: number) => (
                  <div key={idx} className="flex justify-between text-[10px] text-gray-600 py-0.5">
                    <span className="truncate max-w-[170px]">
                      {e.category} - {e.description || "مصروف"}
                    </span>
                    <span className="font-mono text-red-600">
                      -{formatMoney(e.amount)}
                    </span>
                  </div>
                ))}
              </div>
            )}

            {note && (
              <div className="text-start mt-3 pt-2 border-t border-dashed border-gray-300 text-[11px] text-gray-600">
                <b>ملاحظة:</b> {note}
              </div>
            )}

            <div className="my-3 border-t border-dashed border-[#14181F]" />

            <div className="text-[10px] text-gray-400 space-y-4 pt-2">
              <div className="flex justify-between">
                <span>توقيع المشرف المستلم: .........</span>
                <span>توقيع الموظف المسلم: .........</span>
              </div>
              <div>نظام EazyGym لإدارة الجيم والأدراج</div>
            </div>
          </div>
        ) : (
          /* =========================================================================
             A4 Formal Official Voucher Layout
             ========================================================================= */
          <div className="bg-white p-6 sm:p-8 rounded-2xl border border-gray-200 shadow-sm text-gray-900 space-y-6 print:border-none print:shadow-none print:p-0">
            {/* Header */}
            <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between border-b-2 border-gray-800 pb-5 gap-4">
              <div>
                <div className="flex items-center gap-2">
                  <div className="w-8 h-8 rounded-lg bg-[#14181F] flex items-center justify-center text-[#C6F24E] font-black text-xs">
                    EG
                  </div>
                  <h2 className="text-2xl font-black text-gray-900 tracking-tight">
                    {gymName}
                  </h2>
                </div>
                <p className="text-xs text-gray-500 mt-1 font-medium">
                  إدارة الحسابات والخزينة العامة &bull; سند تسوية واستلام عهدة نقدية
                </p>
              </div>

              <div className="text-start sm:text-end bg-gray-50 border border-gray-200 px-4 py-2.5 rounded-xl">
                <span className="text-[11px] font-bold text-gray-500 block">
                  رقم إذن التسوية والتوريد
                </span>
                <span className="text-[16px] font-black font-mono text-gray-900">
                  #{settlementId}
                </span>
                <span className="text-[11px] font-mono text-gray-500 block mt-0.5">
                  {new Date(settledAt).toLocaleString("ar-EG")}
                </span>
              </div>
            </div>

            {/* Info Grid */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 bg-gray-50/70 p-4 rounded-xl border border-gray-200 text-xs">
              <div>
                <span className="text-gray-500 block mb-0.5">المسؤول الإداري المستلم:</span>
                <b className="text-gray-900 text-[13px]">{settledByName}</b>
              </div>
              <div>
                <span className="text-gray-500 block mb-0.5">عدد الورديات المشمولة:</span>
                <b className="text-gray-900 text-[13px]">{shiftsCount} ورديات</b>
              </div>
              <div className="col-span-2">
                <span className="text-gray-500 block mb-0.5">الموظفين أصحاب الورديات:</span>
                <b className="text-gray-900 text-[13px]">
                  {staffNames.length > 0 ? staffNames.join("، ") : "جميع الموظفين المحددين"}
                </b>
              </div>
            </div>

            {/* Financial Summary Cards */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3.5">
              <div className="p-3.5 rounded-xl border border-gray-200 bg-white">
                <span className="text-[11px] text-gray-500 block font-medium">
                  الرصيد الافتتاحي للأدراج
                </span>
                <b className="text-[18px] font-mono text-gray-800 block mt-1">
                  {formatMoney(totals.totalOpeningCash || 0)}
                </b>
              </div>

              <div className="p-3.5 rounded-xl border border-red-200 bg-red-50/40">
                <span className="text-[11px] text-red-700 block font-medium">
                  إجمالي المصروفات المنصرفة
                </span>
                <b className="text-[18px] font-mono text-red-600 block mt-1">
                  - {formatMoney(totalExpenses)}
                </b>
                <span className="text-[10px] text-red-500 mt-0.5 block">
                  {expenses.length} بنود مصروفات
                </span>
              </div>

              <div className="p-3.5 rounded-xl border border-gray-200 bg-white">
                <span className="text-[11px] text-gray-500 block font-medium">
                  إجمالي النقدية المتوقعة
                </span>
                <b className="text-[18px] font-mono text-gray-800 block mt-1">
                  {formatMoney(totals.totalExpectedCash || 0)}
                </b>
              </div>

              <div className="p-3.5 rounded-xl border border-gray-200 bg-white">
                <span className="text-[11px] text-gray-500 block font-medium">
                  صافي فارق الجرد الكلي
                </span>
                <b
                  className={`text-[18px] font-mono block mt-1 ${
                    variance < 0
                      ? "text-red-600"
                      : variance > 0
                      ? "text-emerald-600"
                      : "text-emerald-700"
                  }`}
                >
                  {variance > 0 && "+"}
                  {formatMoney(variance)}
                </b>
                <span className="text-[10px] text-gray-500 mt-0.5 block">
                  {variance === 0
                    ? "مطابقة تامة ومضبوطة"
                    : variance < 0
                    ? "يوجد عجز نقدي"
                    : "يوجد زيادة نقدية"}
                </span>
              </div>
            </div>

            {/* Prominent Remittance Banner */}
            <div className="bg-[#14181F] text-white p-5 rounded-2xl flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
              <div>
                <span className="text-[11px] text-[#C6F24E] font-bold uppercase tracking-wider block">
                  المبلغ الفعلي المورد للخزينة الرئيسية
                </span>
                <div className="text-[28px] font-black font-mono text-[#C6F24E] mt-0.5">
                  {formatMoney(collectedCash)}
                </div>
                <p className="text-xs text-white/60 mt-1">
                  تم استلام النقدية المفرزة وإيداعها بالخزينة وتصفير رصيد أدراج الورديات
                </p>
              </div>

              <div className="bg-white/10 px-4 py-2.5 rounded-xl text-xs space-y-1 shrink-0 font-mono">
                <div>النقدية الدفترية: {formatMoney(totals.totalExpectedCash || 0)}</div>
                <div>النقدية الفعلية: {formatMoney(totals.totalCountedCash || 0)}</div>
                <div className="text-[#C6F24E] font-bold">
                  فارق التسوية: {variance > 0 && "+"}{formatMoney(variance)}
                </div>
              </div>
            </div>

            {/* Expenses Table */}
            {expenses.length > 0 && (
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <h4 className="text-[13px] font-bold text-gray-900 flex items-center gap-2">
                    <Receipt className="h-4 w-4 text-red-600" />
                    <span>المصروفات المنصرفة من الأدراج أثناء هذه الورديات ({expenses.length} بنود):</span>
                  </h4>
                  <span className="text-xs font-mono font-bold text-red-600">
                    الإجمالي: -{formatMoney(totals.totalExpensesFromDrawer || 0)}
                  </span>
                </div>

                <div className="overflow-x-auto rounded-xl border border-gray-200">
                  <table className="w-full text-start text-[11px] border-collapse">
                    <thead className="bg-gray-50 text-gray-600 font-bold">
                      <tr>
                        <th className="py-2 px-3 text-start">التاريخ والوقت</th>
                        <th className="py-2 px-3 text-start">الموظف</th>
                        <th className="py-2 px-3 text-start">التصنيف</th>
                        <th className="py-2 px-3 text-start">البيان والتفاصيل</th>
                        <th className="py-2 px-3 text-start">جهة الصرف</th>
                        <th className="py-2 px-3 text-end">المبلغ</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100">
                      {expenses.map((exp: any, idx: number) => (
                        <tr key={exp.id || idx} className="hover:bg-gray-50/50">
                          <td className="py-2 px-3 text-gray-500 font-mono whitespace-nowrap">
                            {new Date(exp.createdAt).toLocaleTimeString("ar-EG", {
                              hour: "2-digit",
                              minute: "2-digit",
                            })}
                          </td>
                          <td className="py-2 px-3 font-medium text-gray-900 whitespace-nowrap">
                            {exp.staffName || "موظف الوردية"}
                          </td>
                          <td className="py-2 px-3 whitespace-nowrap">
                            <span className="bg-gray-100 px-2 py-0.5 rounded text-gray-700 font-bold">
                              {exp.category}
                            </span>
                          </td>
                          <td className="py-2 px-3 text-gray-700 max-w-xs break-words">
                            {exp.description || "بدون بيان تفصيلي"}
                          </td>
                          <td className="py-2 px-3 whitespace-nowrap">
                            {exp.paidFromDrawer ? (
                              <span className="text-amber-800 bg-amber-50 px-1.5 py-0.5 rounded text-[10px] font-bold border border-amber-200">
                                نقدية من الدرج
                              </span>
                            ) : (
                              <span className="text-blue-800 bg-blue-50 px-1.5 py-0.5 rounded text-[10px] font-bold">
                                خارج الدرج
                              </span>
                            )}
                          </td>
                          <td className="py-2 px-3 text-end font-mono font-bold text-red-600 whitespace-nowrap">
                            -{formatMoney(exp.amount)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {/* Vouchers section if any */}
            {vouchers.length > 0 && (
              <div className="space-y-2">
                <h4 className="text-[13px] font-bold text-gray-900">
                  سندات الصرف النقدية المنصرفة للأعضاء:
                </h4>
                <div className="overflow-x-auto rounded-xl border border-gray-200">
                  <table className="w-full text-start text-[11px] border-collapse">
                    <thead className="bg-gray-50 text-gray-600 font-bold">
                      <tr>
                        <th className="py-2 px-3 text-start">الوقت</th>
                        <th className="py-2 px-3 text-start">الموظف</th>
                        <th className="py-2 px-3 text-start">المستفيد</th>
                        <th className="py-2 px-3 text-start">سبب الصرف</th>
                        <th className="py-2 px-3 text-end">المبلغ</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100">
                      {vouchers.map((v: any, idx: number) => (
                        <tr key={v.id || idx}>
                          <td className="py-2 px-3 font-mono text-gray-500">
                            {new Date(v.createdAt).toLocaleTimeString("ar-EG", { hour: "2-digit", minute: "2-digit" })}
                          </td>
                          <td className="py-2 px-3 text-gray-900">{v.staffName}</td>
                          <td className="py-2 px-3 text-gray-700">{v.member?.name || "عام"}</td>
                          <td className="py-2 px-3 text-gray-700">{v.reason}</td>
                          <td className="py-2 px-3 text-end font-mono font-bold text-red-600">
                            -{formatMoney(v.amount)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {/* Included Shifts Summary Table */}
            {shifts.length > 0 && (
              <div className="space-y-2">
                <h4 className="text-[13px] font-bold text-gray-900">
                  تفاصيل الورديات المقفلة في هذه التسوية:
                </h4>
                <div className="overflow-x-auto rounded-xl border border-gray-200">
                  <table className="w-full text-start text-[11px] border-collapse">
                    <thead className="bg-gray-50 text-gray-600 font-bold">
                      <tr>
                        <th className="py-2 px-3 text-start">كود الوردية</th>
                        <th className="py-2 px-3 text-start">الموظف</th>
                        <th className="py-2 px-3 text-end">المتوقع بالدرج</th>
                        <th className="py-2 px-3 text-end">الفعلي المستلم</th>
                        <th className="py-2 px-3 text-end">فارق الجرد</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100">
                      {shifts.map((s: any) => {
                        const shiftVariance = s.variance ?? (s.countedCash - s.expectedCash);
                        return (
                          <tr key={s.id}>
                            <td className="py-2 px-3 font-mono text-gray-600">#{s.id.slice(0, 10)}...</td>
                            <td className="py-2 px-3 font-bold text-gray-900">{s.staffName || s.staff?.name || "موظف"}</td>
                            <td className="py-2 px-3 text-end font-mono">{formatMoney(s.expectedCash || 0)}</td>
                            <td className="py-2 px-3 text-end font-mono font-bold text-emerald-700">{formatMoney(s.countedCash || 0)}</td>
                            <td className={`py-2 px-3 text-end font-mono font-bold ${shiftVariance < 0 ? "text-red-600" : shiftVariance > 0 ? "text-emerald-600" : "text-gray-600"}`}>
                              {shiftVariance > 0 && "+"}{formatMoney(shiftVariance || 0)}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {/* Note */}
            {note && (
              <div className="p-3.5 bg-gray-50 rounded-xl border border-gray-200 text-xs text-gray-700">
                <b className="text-gray-900 block mb-0.5">ملاحظات الإدارة:</b>
                <span>{note}</span>
              </div>
            )}

            {/* Formal Signatures for A4 Print */}
            <div className="pt-8 border-t-2 border-gray-300 grid grid-cols-3 gap-6 text-center text-xs">
              <div className="space-y-6">
                <span className="font-bold text-gray-800 block">توقيع المسؤول الإداري المستلم</span>
                <div className="border-b border-gray-400 w-36 mx-auto" />
                <span className="text-[11px] text-gray-500 font-mono">{settledByName}</span>
              </div>

              <div className="space-y-6">
                <span className="font-bold text-gray-800 block">توقيع موظف الاستقبال المسلّم</span>
                <div className="border-b border-gray-400 w-36 mx-auto" />
                <span className="text-[11px] text-gray-500">
                  {staffNames.length > 0 ? staffNames[0] : "موظف الخزينة"}
                </span>
              </div>

              <div className="space-y-6">
                <span className="font-bold text-gray-800 block">اعتماد الإدارة والختم الرسمي</span>
                <div className="border-b border-gray-400 w-36 mx-auto" />
                <span className="text-[11px] text-gray-400">خاتم الصالة</span>
              </div>
            </div>
          </div>
        )}
      </div>
    </Dialog>
  );
}

