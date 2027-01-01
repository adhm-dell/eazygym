"use client";

import React, { useRef, useState } from "react";
import Link from "next/link";
import {
  Upload,
  FileCode2,
  Search,
  Play,
  CheckCircle2,
  AlertTriangle,
  Users,
  CreditCard,
  Snowflake,
  Dumbbell,
  UserCheck,
  RefreshCw,
  ShieldCheck,
  X,
} from "lucide-react";
import { Button, SearchableSelect, useToast } from "@gym/ui";
import { formatMoney } from "../../../lib/money";
import {
  legacyImportApi,
  type LegacyImportOptions,
  type LegacyImportPreview,
  type LegacyImportResult,
  type LegacyMemberScope,
  type LegacySubscriptionScope,
  type LegacyPasswordMode,
} from "../api";

interface LegacyImportPanelProps {
  compact?: boolean;
  onSuccess?: (result: LegacyImportResult) => void;
}

function formatBytes(bytes: number): string {
  if (!bytes) return "0 B";
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function LegacyImportPanel({ compact = false, onSuccess }: LegacyImportPanelProps) {
  const { toast } = useToast();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [file, setFile] = useState<File | null>(null);
  const [isDragging, setIsDragging] = useState(false);

  const [memberScope, setMemberScope] = useState<LegacyMemberScope>("ALL_MEMBERS");
  const [subscriptionScope, setSubscriptionScope] =
    useState<LegacySubscriptionScope>("ACTIVE_AND_FROZEN");
  const [passwordMode, setPasswordMode] = useState<LegacyPasswordMode>("BARCODE");
  const [customPassword, setCustomPassword] = useState("123456");
  const [importCoaches, setImportCoaches] = useState(true);
  const [updateExistingMembers, setUpdateExistingMembers] = useState(false);

  const [isPreviewing, setIsPreviewing] = useState(false);
  const [isExecuting, setIsExecuting] = useState(false);
  const [preview, setPreview] = useState<LegacyImportPreview | null>(null);
  const [result, setResult] = useState<LegacyImportResult | null>(null);

  const currentOptions: LegacyImportOptions = {
    memberScope,
    subscriptionScope,
    passwordMode,
    customPassword: passwordMode === "CUSTOM" ? customPassword : undefined,
    importCoaches,
    updateExistingMembers,
  };

  const handleSelectFile = (selected: File | null) => {
    if (!selected) return;
    if (!selected.name.toLowerCase().endsWith(".sql")) {
      toast({
        title: "امتداد الملف غير مدعوم",
        description: "يرجى اختيار ملف بامتداد .sql (مثل Gym_db.sql)",
        variant: "error",
      });
      return;
    }
    setFile(selected);
    setPreview(null);
    setResult(null);
  };

  const handlePreview = async () => {
    if (!file) {
      toast({
        title: "لم يتم اختيار ملف",
        description: "اختر ملف Gym_db.sql أولاً ثم اضغط فحص ومعاينة",
        variant: "error",
      });
      return;
    }
    setIsPreviewing(true);
    setResult(null);
    try {
      const data = await legacyImportApi.preview(file, currentOptions);
      setPreview(data);
      toast({
        title: "تم فحص الملف بنجاح ✓",
        description: `تم قراءة ${data.summary.legacyTotalMembers.toLocaleString("ar-EG")} عضو و ${data.summary.subscriptionsToImport.toLocaleString("ar-EG")} اشتراك جاهز للاستيراد`,
        variant: "success",
      });
    } catch (err: any) {
      toast({
        title: "تعذر فحص ملف SQL",
        description: err?.message || "تأكد من أن الملف هو نسخة Gym_db.sql السليمة",
        variant: "error",
      });
    } finally {
      setIsPreviewing(false);
    }
  };

  const handleExecute = async () => {
    if (!file) return;
    setIsExecuting(true);
    try {
      const res = await legacyImportApi.execute(file, currentOptions);
      setResult(res);
      toast({
        title: "تم استيراد بيانات النظام القديم بنجاح 🎉",
        description: `تم إضافة ${res.imported.membersCreated.toLocaleString("ar-EG")} عضو و ${res.imported.subscriptionsCreated.toLocaleString("ar-EG")} اشتراك نشط`,
        variant: "success",
      });
      onSuccess?.(res);
    } catch (err: any) {
      toast({
        title: "فشل تنفيذ الاستيراد",
        description: err?.message || "حدث خطأ أثناء ترحيل البيانات، لم يتم تعديل قاعدة البيانات",
        variant: "error",
      });
    } finally {
      setIsExecuting(false);
    }
  };

  const hasTrialCorruption = preview?.warnings.some((w) => w.includes("***TRIAL***"));

  return (
    <div
      dir="rtl"
      className={
        compact
          ? "space-y-5"
          : "p-6 bg-white border border-[#E1E5DF] rounded-2xl space-y-5 shadow-xs md:col-span-2"
      }
    >
      {/* Header */}
      {!compact && (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-[#E1E5DF]">
          <div className="flex items-center gap-2.5">
            <div className="p-2.5 rounded-xl bg-[#14181F] text-[#C6F24E]">
              <Upload className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="font-black text-[#14181F] text-base">
                  استيراد بيانات النظام القديم (SQL Migration Import)
                </h3>
                <span className="text-[10px] font-black px-2 py-0.5 rounded-full bg-[#C6F24E] text-[#14181F]">
                  Gym_db.sql
                </span>
              </div>
              <p className="text-xs text-[#5B6470] mt-0.5">
                ارفع ملف SQL المحوّل من قاعدة البيانات القديمة لاستيراد الأعضاء، الباركودات، حسابات تطبيق الأعضاء، الباقات، الكباتن، الاشتراكات الحالية، التجميدات، والمديونيات المتبقية تلقائياً بدون التأثير على خزينة شفت اليوم
              </p>
            </div>
          </div>
        </div>
      )}

      {/* Dropzone */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setIsDragging(true);
        }}
        onDragLeave={() => setIsDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setIsDragging(false);
          handleSelectFile(e.dataTransfer.files?.[0] || null);
        }}
        onClick={() => fileInputRef.current?.click()}
        className={`relative border-2 border-dashed rounded-2xl p-6 text-center cursor-pointer transition-all ${
          isDragging
            ? "border-[#14181F] bg-[#C6F24E]/20"
            : file
            ? "border-emerald-400 bg-emerald-50/40"
            : "border-[#D4DAD2] bg-[#F6F8F5] hover:border-[#14181F]"
        }`}
      >
        <input
          ref={fileInputRef}
          type="file"
          accept=".sql"
          className="hidden"
          onChange={(e) => handleSelectFile(e.target.files?.[0] || null)}
        />

        {file ? (
          <div className="flex flex-col sm:flex-row items-center justify-between gap-3 text-right">
            <div className="flex items-center gap-3">
              <div className="p-2.5 rounded-xl bg-emerald-600 text-white shrink-0">
                <FileCode2 className="w-6 h-6" />
              </div>
              <div>
                <p className="text-sm font-black text-[#14181F]">{file.name}</p>
                <p className="text-xs text-[#5B6470] font-mono">
                  {formatBytes(file.size)} — جاهز للفحص والاستيراد
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setFile(null);
                setPreview(null);
                setResult(null);
                if (fileInputRef.current) fileInputRef.current.value = "";
              }}
              className="px-3 py-1.5 rounded-xl bg-white border border-gray-200 hover:bg-red-50 hover:text-red-600 text-xs font-bold flex items-center gap-1"
            >
              <X className="w-3.5 h-3.5" />
              <span>تغيير الملف</span>
            </button>
          </div>
        ) : (
          <div className="space-y-2 py-2">
            <div className="w-12 h-12 rounded-2xl bg-white border border-[#E1E5DF] mx-auto flex items-center justify-center text-[#14181F] shadow-xs">
              <Upload className="w-6 h-6" />
            </div>
            <p className="text-sm font-black text-[#14181F]">
              اسحب ملف <span className="font-mono text-emerald-700">Gym_db.sql</span> هنا أو اضغط لاختياره من جهازك
            </p>
            <p className="text-xs text-[#5B6470]">
              يدعم ملفات PostgreSQL SQL حتى 150 MB — آمن تماماً وقابل لإعادة التشغيل بدون تكرار بيانات
            </p>
          </div>
        )}
      </div>

      {/* Options Grid */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4 p-4 rounded-2xl bg-[#F6F8F5] border border-[#E1E5DF] text-xs">
        <div>
          <label className="font-bold text-[#14181F] block mb-1.5">نطاق الأعضاء</label>
          <SearchableSelect
            value={memberScope}
            onValueChange={(v) => {
              setMemberScope(v as LegacyMemberScope);
              setPreview(null);
            }}
            options={[
              { value: "ALL_MEMBERS", label: "كل الأعضاء المسجلين بالنظام القديم (موصى به)" },
              {
                value: "ACTIVE_SUBSCRIPTION_MEMBERS_ONLY",
                label: "أصحاب الاشتراكات الحالية فقط",
              },
            ]}
          />
        </div>

        <div>
          <label className="font-bold text-[#14181F] block mb-1.5">نطاق الاشتراكات</label>
          <SearchableSelect
            value={subscriptionScope}
            onValueChange={(v) => {
              setSubscriptionScope(v as LegacySubscriptionScope);
              setPreview(null);
            }}
            options={[
              {
                value: "ACTIVE_AND_FROZEN",
                label: "الاشتراكات النشطة والمجمدة الحالية فقط (موصى به)",
              },
              {
                value: "ACTIVE_FROZEN_AND_DEBT",
                label: "الحالية والمجمدة + المنتهية عليها مديونية",
              },
              { value: "ALL_HISTORY", label: "كل الاشتراكات التاريخية بالكامل" },
            ]}
          />
        </div>

        <div>
          <label className="font-bold text-[#14181F] block mb-1.5">
            كلمة مرور حسابات بوابة الأعضاء
          </label>
          <SearchableSelect
            value={passwordMode}
            onValueChange={(v) => {
              setPasswordMode(v as LegacyPasswordMode);
              setPreview(null);
            }}
            options={[
              {
                value: "BARCODE",
                label: "باركود العضو تلقائياً (الافتراضي في EazyGym)",
              },
              { value: "CUSTOM", label: "كلمة مرور موحدة مخصصة" },
            ]}
          />
          {passwordMode === "CUSTOM" && (
            <input
              type="text"
              value={customPassword}
              onChange={(e) => setCustomPassword(e.target.value)}
              placeholder="مثلاً: 123456"
              className="mt-2 w-full h-9 px-3 bg-white border border-[#E1E5DF] rounded-xl text-xs font-bold"
            />
          )}
        </div>

        <div className="md:col-span-3 flex flex-wrap items-center gap-6 pt-2 border-t border-[#E1E5DF]">
          <label className="inline-flex items-center gap-2 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={importCoaches}
              onChange={(e) => {
                setImportCoaches(e.target.checked);
                setPreview(null);
              }}
              className="w-4 h-4 accent-[#14181F]"
            />
            <span className="font-bold text-[#14181F]">
              استيراد الكباتن من النظام القديم وربطهم باشتراكاتهم الحالية تلقائياً
            </span>
          </label>

          <label className="inline-flex items-center gap-2 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={updateExistingMembers}
              onChange={(e) => {
                setUpdateExistingMembers(e.target.checked);
                setPreview(null);
              }}
              className="w-4 h-4 accent-[#14181F]"
            />
            <span className="font-bold text-[#5B6470]">
              تحديث بيانات الأعضاء الموجودين مسبقاً بنفس الباركود
            </span>
          </label>
        </div>
      </div>

      {/* Action Buttons */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2 text-xs text-[#5B6470]">
          <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0" />
          <span>
            كل الفواتير المرحّلة تُحفظ في شفت أرشيف مغلق خاص بالترحيل — خزينة شفت اليوم لا تتأثر نهائياً
          </span>
        </div>

        <div className="flex items-center gap-2.5">
          <Button
            variant="outline"
            size="sm"
            onClick={handlePreview}
            disabled={!file || isPreviewing || isExecuting}
            className="font-bold flex items-center gap-1.5"
          >
            {isPreviewing ? (
              <RefreshCw className="w-4 h-4 animate-spin" />
            ) : (
              <Search className="w-4 h-4" />
            )}
            <span>{isPreviewing ? "جاري فحص الملف..." : "فحص ومعاينة الملف"}</span>
          </Button>

          <Button
            variant="lime"
            size="sm"
            onClick={handleExecute}
            disabled={!file || !preview || isExecuting || isPreviewing || Boolean(hasTrialCorruption)}
            className="font-black flex items-center gap-1.5"
          >
            {isExecuting ? (
              <RefreshCw className="w-4 h-4 animate-spin" />
            ) : (
              <Play className="w-4 h-4" />
            )}
            <span>{isExecuting ? "جاري ترحيل البيانات..." : "تنفيذ الاستيراد الآن"}</span>
          </Button>
        </div>
      </div>

      {/* Warnings */}
      {preview && preview.warnings.length > 0 && (
        <div className="space-y-2">
          {preview.warnings.map((w, idx) => (
            <div
              key={idx}
              className={`p-3 rounded-xl border text-xs font-bold flex items-start gap-2 ${
                w.includes("***TRIAL***")
                  ? "bg-red-50 border-red-300 text-red-800"
                  : "bg-amber-50 border-amber-200 text-amber-900"
              }`}
            >
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{w}</span>
            </div>
          ))}
        </div>
      )}

      {/* Dry-Run Preview Summary */}
      {preview && !result && (
        <div className="space-y-4 pt-2">
          <div className="flex items-center justify-between">
            <h4 className="text-sm font-black text-[#14181F]">
              نتيجة المعاينة قبل التنفيذ (تم الفحص في {preview.parseTimeMs} مللي ثانية)
            </h4>
            <span className="text-[11px] text-[#5B6470]">
              لم يتم تعديل قاعدة البيانات بعد — راجع الأرقام ثم اضغط &quot;تنفيذ الاستيراد الآن&quot;
            </span>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 text-xs">
            <div className="p-3.5 rounded-xl bg-[#F6F8F5] border border-[#E1E5DF]">
              <div className="flex items-center justify-between text-[#5B6470]">
                <span className="font-bold">أعضاء جدد</span>
                <Users className="w-4 h-4 text-[#14181F]" />
              </div>
              <b className="text-xl font-black text-[#14181F] block mt-1">
                {preview.summary.membersToCreate.toLocaleString("ar-EG")}
              </b>
              <span className="text-[10px] text-[#5B6470]">
                موجود مسبقاً: {preview.summary.membersExisting.toLocaleString("ar-EG")}
              </span>
            </div>

            <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200">
              <div className="flex items-center justify-between text-emerald-700">
                <span className="font-bold">اشتراكات نشطة</span>
                <CheckCircle2 className="w-4 h-4" />
              </div>
              <b className="text-xl font-black text-emerald-800 block mt-1">
                {preview.summary.activeSubscriptions.toLocaleString("ar-EG")}
              </b>
              <span className="text-[10px] text-emerald-700">
                إجمالي للاستيراد: {preview.summary.subscriptionsToImport.toLocaleString("ar-EG")}
              </span>
            </div>

            <div className="p-3.5 rounded-xl bg-blue-50 border border-blue-200">
              <div className="flex items-center justify-between text-blue-700">
                <span className="font-bold">اشتراكات مجمدة</span>
                <Snowflake className="w-4 h-4" />
              </div>
              <b className="text-xl font-black text-blue-800 block mt-1">
                {preview.summary.frozenSubscriptions.toLocaleString("ar-EG")}
              </b>
              <span className="text-[10px] text-blue-700">
                مرحلّة مسبقاً: {preview.summary.subscriptionsAlreadyImported.toLocaleString("ar-EG")}
              </span>
            </div>

            <div className="p-3.5 rounded-xl bg-red-50 border border-red-200">
              <div className="flex items-center justify-between text-red-700">
                <span className="font-bold">مديونيات متبقية</span>
                <CreditCard className="w-4 h-4" />
              </div>
              <b className="text-lg font-black text-red-800 block mt-1">
                {formatMoney(preview.summary.totalRemainingDebtMinor)}
              </b>
              <span className="text-[10px] text-red-700">
                على {preview.summary.subscriptionsWithDebt.toLocaleString("ar-EG")} اشتراك
              </span>
            </div>

            <div className="p-3.5 rounded-xl bg-[#F6F8F5] border border-[#E1E5DF]">
              <div className="flex items-center justify-between text-[#5B6470]">
                <span className="font-bold">باقات جديدة</span>
                <Dumbbell className="w-4 h-4 text-[#14181F]" />
              </div>
              <b className="text-xl font-black text-[#14181F] block mt-1">
                {preview.summary.plansToCreate.toLocaleString("ar-EG")}
              </b>
              <span className="text-[10px] text-[#5B6470]">
                مطابقة: {preview.summary.plansExisting.toLocaleString("ar-EG")}
              </span>
            </div>

            <div className="p-3.5 rounded-xl bg-[#F6F8F5] border border-[#E1E5DF]">
              <div className="flex items-center justify-between text-[#5B6470]">
                <span className="font-bold">كباتن جدد</span>
                <UserCheck className="w-4 h-4 text-[#14181F]" />
              </div>
              <b className="text-xl font-black text-[#14181F] block mt-1">
                {preview.summary.coachesToCreate.toLocaleString("ar-EG")}
              </b>
              <span className="text-[10px] text-[#5B6470]">
                مطابق: {preview.summary.coachesExisting.toLocaleString("ar-EG")}
              </span>
            </div>
          </div>

          {/* Sample Preview Table */}
          {preview.sampleMembers.length > 0 && (
            <div className="border border-[#E1E5DF] rounded-xl overflow-hidden">
              <div className="px-4 py-2.5 bg-[#F6F8F5] border-b border-[#E1E5DF] flex items-center justify-between">
                <span className="text-xs font-black text-[#14181F]">
                  عينة من الأعضاء والاشتراكات الحالية الجاهزة للاستيراد (أول {preview.sampleMembers.length} عضو)
                </span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-right">
                  <thead className="bg-white border-b border-[#E1E5DF] text-[#5B6470]">
                    <tr>
                      <th className="py-2 px-3 font-bold">الباركود</th>
                      <th className="py-2 px-3 font-bold">الاسم</th>
                      <th className="py-2 px-3 font-bold">الهاتف</th>
                      <th className="py-2 px-3 font-bold">الباقة الحالية</th>
                      <th className="py-2 px-3 font-bold">ينتهي في</th>
                      <th className="py-2 px-3 font-bold">المتبقي</th>
                      <th className="py-2 px-3 font-bold">الحالة</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EEF1EC] bg-white">
                    {preview.sampleMembers.map((m) => (
                      <tr key={m.code} className="hover:bg-[#F9FAF8]">
                        <td className="py-2 px-3 font-mono font-bold text-[#14181F]">{m.code}</td>
                        <td className="py-2 px-3 font-bold text-[#14181F]">{m.name}</td>
                        <td className="py-2 px-3 font-mono text-[#5B6470]">
                          {m.phone}
                          {m.phoneAdjusted && (
                            <span className="mr-1 px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 text-[10px]">
                              معدّل
                            </span>
                          )}
                        </td>
                        <td className="py-2 px-3">
                          {m.activeSub ? (
                            <span className="font-semibold text-[#14181F]">
                              {m.activeSub.planName}
                              {m.activeSub.coachName ? ` (${m.activeSub.coachName})` : ""}
                            </span>
                          ) : (
                            <span className="text-gray-400">بدون اشتراك حالي</span>
                          )}
                        </td>
                        <td className="py-2 px-3 font-mono text-[#5B6470]">
                          {m.activeSub ? m.activeSub.endDate : "—"}
                        </td>
                        <td className="py-2 px-3 font-mono font-bold">
                          {m.activeSub && m.activeSub.remainingMinor > 0 ? (
                            <span className="text-red-600">
                              {formatMoney(m.activeSub.remainingMinor)}
                            </span>
                          ) : (
                            <span className="text-emerald-700">خالص</span>
                          )}
                        </td>
                        <td className="py-2 px-3">
                          {m.activeSub ? (
                            <span
                              className={`px-2 py-0.5 rounded-full text-[10px] font-black ${
                                m.activeSub.status === "ACTIVE"
                                  ? "bg-emerald-100 text-emerald-800"
                                  : m.activeSub.status === "FROZEN"
                                  ? "bg-blue-100 text-blue-800"
                                  : "bg-gray-100 text-gray-700"
                              }`}
                            >
                              {m.activeSub.status === "ACTIVE"
                                ? "نشط"
                                : m.activeSub.status === "FROZEN"
                                ? "مجمد"
                                : "منتهي"}
                            </span>
                          ) : (
                            <span className="text-[10px] text-gray-400">حساب عضو فقط</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Final Import Result */}
      {result && (
        <div className="p-5 rounded-2xl bg-emerald-50 border border-emerald-300 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <CheckCircle2 className="w-6 h-6 text-emerald-600 shrink-0" />
              <div>
                <h4 className="font-black text-emerald-950 text-sm">
                  تم ترحيل بيانات الجيم بنجاح خلال {(result.durationMs / 1000).toFixed(1)} ثانية ✓
                </h4>
                <p className="text-xs text-emerald-800">
                  أصبح بإمكان الأعضاء الدخول فوراً بالباركود أو عبر بوابة الأعضاء (رقم الهاتف + الباركود)
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <Link href="/members">
                <Button variant="lime" size="sm" className="font-black text-xs">
                  عرض الأعضاء
                </Button>
              </Link>
              <Link href="/subscriptions">
                <Button variant="outline" size="sm" className="font-bold text-xs bg-white">
                  عرض الاشتراكات
                </Button>
              </Link>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
            <div className="p-3 bg-white rounded-xl border border-emerald-200">
              <span className="text-[#5B6470] block">الأعضاء المُضافون</span>
              <b className="text-lg font-black text-[#14181F]">
                {result.imported.membersCreated.toLocaleString("ar-EG")}
              </b>
              {result.imported.membersSkippedExisting > 0 && (
                <span className="text-[10px] text-[#5B6470] block">
                  تم تخطي {result.imported.membersSkippedExisting} موجود مسبقاً
                </span>
              )}
            </div>
            <div className="p-3 bg-white rounded-xl border border-emerald-200">
              <span className="text-[#5B6470] block">الاشتراكات المرحّلة</span>
              <b className="text-lg font-black text-emerald-700">
                {result.imported.subscriptionsCreated.toLocaleString("ar-EG")}
              </b>
              <span className="text-[10px] text-[#5B6470] block">
                تجميدات نشطة: {result.imported.freezesCreated}
              </span>
            </div>
            <div className="p-3 bg-white rounded-xl border border-emerald-200">
              <span className="text-[#5B6470] block">الباقات / الكباتن</span>
              <b className="text-lg font-black text-[#14181F]">
                {result.imported.plansCreated} باقة · {result.imported.coachesCreated} كابتن
              </b>
              <span className="text-[10px] text-[#5B6470] block">
                ربط كباتن: {result.imported.coachAssignmentsCreated}
              </span>
            </div>
            <div className="p-3 bg-white rounded-xl border border-emerald-200">
              <span className="text-[#5B6470] block">إجمالي المديونيات المرحّلة</span>
              <b className="text-lg font-black text-red-700">
                {formatMoney(result.imported.totalRemainingDebtMinor)}
              </b>
              <span className="text-[10px] text-[#5B6470] block">
                قابلة للتحصيل مباشرة من الـ POS
              </span>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
