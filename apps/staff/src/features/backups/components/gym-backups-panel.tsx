"use client";

import React, { useEffect, useState } from "react";
import {
  Database,
  Download,
  RefreshCw,
  Trash2,
  ShieldCheck,
  Clock,
  HardDrive,
  FileJson,
  Archive,
  Save,
  CheckCircle2,
  AlertCircle,
} from "lucide-react";
import { Button, SearchableSelect, useToast } from "@gym/ui";
import {
  backupsApi,
  type GymBackupsResponse,
  type GymBackupItem,
} from "../api";

function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return "0 B";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function GymBackupsPanel() {
  const { toast } = useToast();
  const [data, setData] = useState<GymBackupsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [savingConfig, setSavingConfig] = useState(false);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);

  const [autoEnabled, setAutoEnabled] = useState(true);
  const [retentionDays, setRetentionDays] = useState(14);

  const loadBackups = async () => {
    setLoading(true);
    try {
      const res = await backupsApi.list();
      setData(res);
      setAutoEnabled(res.config.autoBackupEnabled);
      setRetentionDays(res.config.autoBackupRetentionDays);
    } catch (err: any) {
      toast({
        title: "تعذر تحميل النسخ الاحتياطية",
        description: err?.message || "حدث خطأ",
        variant: "error",
      });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadBackups();
  }, []);

  const handleCreateNow = async () => {
    setCreating(true);
    try {
      await backupsApi.createNow();
      toast({
        title: "تم إنشاء النسخة الاحتياطية بنجاح ✓",
        description:
          "تم حفظ نسخة كاملة ومضغوطة لبيانات الجيم، ويمكنك تحميلها على جهازك الآن.",
        variant: "success",
      });
      await loadBackups();
    } catch (err: any) {
      toast({
        title: "فشل إنشاء النسخة الاحتياطية",
        description: err?.message || "حدث خطأ غير متوقع",
        variant: "error",
      });
    } finally {
      setCreating(false);
    }
  };

  const handleSaveConfig = async () => {
    setSavingConfig(true);
    try {
      await backupsApi.updateConfig({
        autoBackupEnabled: autoEnabled,
        autoBackupRetentionDays: retentionDays,
      });
      toast({
        title: "تم حفظ إعدادات النسخ الاحتياطي التلقائي ✓",
        variant: "success",
      });
      await loadBackups();
    } catch (err: any) {
      toast({
        title: "تعذر حفظ الإعدادات",
        description: err?.message,
        variant: "error",
      });
    } finally {
      setSavingConfig(false);
    }
  };

  const handleDownload = async (item: GymBackupItem, format: "json" | "gz") => {
    setDownloadingId(`${item.id}:${format}`);
    try {
      await backupsApi.downloadToDevice(item.id, item.fileName, format);
      toast({
        title: "بدأ تحميل النسخة الاحتياطية على جهازك 💾",
        description:
          format === "json"
            ? "ملف JSON كامل لكل جداول وبيانات الجيم"
            : "ملف مضغوط (.json.gz) للحفظ الآمن",
        variant: "success",
      });
    } catch (err: any) {
      toast({
        title: "تعذر تحميل الملف",
        description: err?.message,
        variant: "error",
      });
    } finally {
      setDownloadingId(null);
    }
  };

  const handleDelete = async (item: GymBackupItem) => {
    if (!confirm(`هل أنت متأكد من حذف النسخة الاحتياطية ${item.fileName}؟`)) {
      return;
    }
    try {
      await backupsApi.deleteBackup(item.id);
      toast({ title: "تم حذف النسخة الاحتياطية", variant: "success" });
      await loadBackups();
    } catch (err: any) {
      toast({
        title: "تعذر حذف النسخة",
        description: err?.message,
        variant: "error",
      });
    }
  };

  return (
    <div className="p-6 bg-white border border-[#E1E5DF] rounded-2xl space-y-5 shadow-xs md:col-span-2">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-[#E1E5DF]">
        <div className="flex items-center gap-2.5">
          <div className="p-2.5 rounded-xl bg-[#14181F] text-[#C6F24E]">
            <Database className="w-5 h-5" />
          </div>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h3 className="font-black text-[#14181F] text-base">
                النسخ الاحتياطي التلقائي وحفظ البيانات (Auto Backup)
              </h3>
              <span className="text-[10px] font-black px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800">
                حماية كاملة لكل جيم
              </span>
            </div>
            <p className="text-xs text-[#5B6470] mt-0.5">
              نسخة احتياطية يومية تلقائية لكل بيانات الجيم (الأعضاء، الاشتراكات، الفواتير، الدفتر المالي، الكباتن، وخطط التمرين) مع إمكانية التحميل المباشر على جهازك
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <Button
            variant="outline"
            size="sm"
            onClick={loadBackups}
            disabled={loading}
            className="flex items-center gap-1.5"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? "animate-spin" : ""}`} />
            <span>تحديث</span>
          </Button>
          <Button
            variant="lime"
            size="sm"
            onClick={handleCreateNow}
            disabled={creating}
            className="font-black flex items-center gap-1.5"
          >
            <ShieldCheck className="w-4 h-4" />
            <span>
              {creating ? "جاري أخذ النسخة..." : "إنشاء نسخة احتياطية الآن"}
            </span>
          </Button>
        </div>
      </div>

      {/* Stats + Auto-Backup Settings Row */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 text-xs">
        <div className="p-4 rounded-xl bg-[#F6F8F5] border border-[#E1E5DF] space-y-2">
          <div className="flex items-center justify-between">
            <span className="font-bold text-[#5B6470]">النسخ المحفوظة</span>
            <HardDrive className="h-4 w-4 text-[#14181F]" />
          </div>
          <div className="flex items-baseline gap-2">
            <b className="text-2xl font-black font-mono text-[#14181F]">
              {data?.stats.totalCount ?? 0}
            </b>
            <span className="text-[11px] font-mono text-[#5B6470]">
              ({formatBytes(data?.stats.totalSizeBytes || 0)})
            </span>
          </div>
          <span className="text-[11px] text-[#5B6470] block">
            آخر نسخة:{" "}
            {data?.stats.lastBackupAt
              ? new Date(data.stats.lastBackupAt).toLocaleString("ar-EG")
              : "لا توجد نسخ بعد"}
          </span>
        </div>

        <div className="lg:col-span-2 p-4 rounded-xl bg-[#F6F8F5] border border-[#E1E5DF] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-2.5 flex-1">
            <label className="inline-flex items-center gap-2.5 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={autoEnabled}
                onChange={(e) => setAutoEnabled(e.target.checked)}
                className="w-4 h-4 accent-[#14181F]"
              />
              <span className="font-black text-[#14181F]">
                تفعيل النسخ الاحتياطي التلقائي اليومي (الساعة 3:00 فجراً)
              </span>
            </label>

            <div className="flex items-center gap-2 flex-wrap">
              <span className="font-bold text-[#5B6470]">
                الاحتفاظ بالنسخ التلقائية لمدة:
              </span>
              <div className="w-40">
                <SearchableSelect
                  value={String(retentionDays)}
                  onChange={(e) => setRetentionDays(Number(e.target.value) || 14)}
                  className="w-full h-9 px-2.5 bg-white border border-[#E1E5DF] rounded-xl text-xs font-bold"
                >
                  <option value="7">7 أيام</option>
                  <option value="14">14 يوم (موصى به)</option>
                  <option value="30">30 يوم</option>
                  <option value="60">60 يوم</option>
                  <option value="90">90 يوم</option>
                </SearchableSelect>
              </div>
            </div>
          </div>

          <Button
            variant="outline"
            size="sm"
            disabled={savingConfig}
            onClick={handleSaveConfig}
            className="font-bold flex items-center gap-1.5 bg-white shrink-0"
          >
            <Save className="h-3.5 w-3.5" />
            <span>{savingConfig ? "جاري الحفظ..." : "حفظ الجدولة"}</span>
          </Button>
        </div>
      </div>

      {/* Backups List */}
      <div className="border border-[#E1E5DF] rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-start text-xs border-collapse">
            <thead className="bg-[#F6F8F5] border-b border-[#E1E5DF] text-[#5B6470] font-bold">
              <tr>
                <th className="p-3 text-start">التاريخ والوقت</th>
                <th className="p-3 text-start">النوع</th>
                <th className="p-3 text-center">إجمالي السجلات</th>
                <th className="p-3 text-center">الحجم</th>
                <th className="p-3 text-start">الحالة</th>
                <th className="p-3 text-center">حفظ على جهازك / حذف</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E1E5DF]">
              {loading ? (
                <tr>
                  <td colSpan={6} className="py-10 text-center text-[#5B6470]">
                    جاري تحميل قائمة النسخ الاحتياطية...
                  </td>
                </tr>
              ) : !data?.items.length ? (
                <tr>
                  <td colSpan={6} className="py-10 text-center text-[#5B6470] space-y-1">
                    <Database className="h-8 w-8 mx-auto text-[#5B6470]/40" />
                    <p className="font-bold text-[#14181F]">
                      لا توجد نسخ احتياطية محفوظة بعد
                    </p>
                    <p className="text-[11px]">
                      اضغط «إنشاء نسخة احتياطية الآن» لأخذ أول نسخة فورية وحفظها على جهازك.
                    </p>
                  </td>
                </tr>
              ) : (
                data.items.map((b) => (
                  <tr key={b.id} className="hover:bg-[#F6F8F5]/60">
                    <td className="p-3">
                      <b className="font-mono text-[#14181F] block">
                        {new Date(b.createdAt).toLocaleString("ar-EG")}
                      </b>
                      <span className="text-[10px] font-mono text-[#5B6470]">
                        {b.fileName}
                      </span>
                    </td>
                    <td className="p-3">
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-black ${
                          b.trigger === "AUTO"
                            ? "bg-blue-50 text-blue-700"
                            : "bg-[#C6F24E]/30 text-[#14181F]"
                        }`}
                      >
                        {b.trigger === "AUTO" ? "⏰ تلقائي يومي" : "👤 يدوي"}
                      </span>
                    </td>
                    <td className="p-3 text-center font-mono font-bold text-[#14181F]">
                      {b.totalRecords.toLocaleString()} سجل
                    </td>
                    <td className="p-3 text-center font-mono font-bold text-[#5B6470]">
                      {formatBytes(b.sizeBytes)}
                    </td>
                    <td className="p-3">
                      {b.status === "COMPLETED" ? (
                        <span className="inline-flex items-center gap-1 text-emerald-700 font-bold text-[11px]">
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          <span>مكتملة</span>
                        </span>
                      ) : (
                        <span
                          className="inline-flex items-center gap-1 text-red-600 font-bold text-[11px]"
                          title={b.errorMessage || ""}
                        >
                          <AlertCircle className="h-3.5 w-3.5" />
                          <span>فشلت</span>
                        </span>
                      )}
                    </td>
                    <td className="p-3">
                      <div className="flex items-center justify-center gap-1.5 flex-wrap">
                        {b.status === "COMPLETED" && b.fileExists && (
                          <>
                            <button
                              type="button"
                              disabled={downloadingId === `${b.id}:json`}
                              onClick={() => handleDownload(b, "json")}
                              className="px-2.5 py-1.5 rounded-lg bg-[#14181F] hover:bg-black text-[#C6F24E] text-[11px] font-black flex items-center gap-1 cursor-pointer disabled:opacity-50"
                              title="تحميل ملف JSON كامل على جهازك"
                            >
                              <FileJson className="h-3.5 w-3.5" />
                              <span>تحميل JSON</span>
                            </button>
                            <button
                              type="button"
                              disabled={downloadingId === `${b.id}:gz`}
                              onClick={() => handleDownload(b, "gz")}
                              className="px-2.5 py-1.5 rounded-lg bg-[#F2F4F1] hover:bg-[#E1E5DF] text-[#14181F] text-[11px] font-bold flex items-center gap-1 cursor-pointer disabled:opacity-50"
                              title="تحميل النسخة المضغوطة (.json.gz)"
                            >
                              <Archive className="h-3.5 w-3.5" />
                              <span>مضغوط (.gz)</span>
                            </button>
                          </>
                        )}
                        <button
                          type="button"
                          onClick={() => handleDelete(b)}
                          className="p-1.5 rounded-lg border border-red-200 text-red-600 hover:bg-red-50 cursor-pointer"
                          title="حذف النسخة"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
