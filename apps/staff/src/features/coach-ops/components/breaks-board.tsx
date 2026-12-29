"use client";

import React, { useState, useEffect, useRef, useMemo } from "react";
import { coachOpsApi, type CoachBreakItem } from "../api";
import { sellApi } from "../../sell/api";
import { subscribeStaffRealtime } from "../../../lib/realtime";
import { Button, Input, useToast } from "@gym/ui";
import {
  Coffee,
  AlertTriangle,
  Check,
  X,
  Bell,
  Play,
  Timer,
  UserCheck,
  Search,
  ChevronsUpDown,
  User,
} from "lucide-react";
import type { Staff } from "@gym/contracts";

const ARABIC_DENIAL_MESSAGES: Record<string, string> = {
  ANOTHER_COACH_ON_BREAK: "يوجد مدرب آخر في استراحة حالياً. الحد الأقصى مدرب واحد في نفس الوقت.",
  NOT_ON_SHIFT: "المدرب ليس على الوردية حالياً.",
  DAILY_LIMIT_REACHED: "وصل المدرب للحد الأقصى من الاستراحات اليومية (استراحتان في اليوم).",
  COACH_ALREADY_ON_BREAK: "المدرب لديه استراحة نشطة بالفعل.",
  COACH_CAN_ONLY_REQUEST_FOR_SELF: "يمكن للمدرب طلب استراحة لنفسه فقط.",
  NOT_PENDING: "الطلب لم يعد معلقاً.",
  NOT_ACTIVE: "الاستراحة ليست نشطة.",
};

export function BreaksBoard() {
  const { toast } = useToast();
  const [breaks, setBreaks] = useState<CoachBreakItem[]>([]);
  const [activeBreak, setActiveBreak] = useState<CoachBreakItem | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  // Coaches & Searchable Select State
  const [allCoaches, setAllCoaches] = useState<Array<{ id: string; name: string; email?: string }>>([]);
  const [onShiftCoachIds, setOnShiftCoachIds] = useState<string[]>([]);
  const [coachSearchQuery, setCoachSearchQuery] = useState("");
  const [isCoachSelectOpen, setIsCoachSelectOpen] = useState(false);
  const coachSelectRef = useRef<HTMLDivElement>(null);

  // Reject modal state
  const [rejectingBreakId, setRejectingBreakId] = useState<string | null>(null);
  const [rejectReason, setRejectReason] = useState("");
  const [isRejecting, setIsRejecting] = useState(false);

  // Start break modal state
  const [isStartModalOpen, setIsStartModalOpen] = useState(false);
  const [targetCoachId, setTargetCoachId] = useState("");
  const [startReason, setStartReason] = useState("غداء");
  const [isStarting, setIsStarting] = useState(false);

  // Live timer for active break
  const [elapsedMinutes, setElapsedMinutes] = useState(0);

  const loadData = async () => {
    setIsLoading(true);
    try {
      const [breaksData, onShiftData, coachesList] = await Promise.all([
        coachOpsApi.getBreaks().catch(() => ({ breaks: [], activeBreak: null })),
        coachOpsApi.getCoachesOnShift().catch(() => ({ onShiftCoachIds: [], coaches: [] })),
        sellApi.listCoaches().catch(() => []),
      ]);
      setBreaks(breaksData.breaks || []);
      setActiveBreak(breaksData.activeBreak || null);
      setOnShiftCoachIds(onShiftData?.onShiftCoachIds || []);

      // Build unified coaches list
      const map = new Map<string, { id: string; name: string; email?: string }>();
      for (const c of coachesList || []) {
        map.set(c.id, { id: c.id, name: c.name, email: c.email });
      }
      for (const c of onShiftData?.coaches || []) {
        if (!map.has(c.id)) {
          map.set(c.id, { id: c.id, name: c.name });
        }
      }
      setAllCoaches(Array.from(map.values()));
    } catch (err: any) {
      console.error(err);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    loadData();
    const unsub = subscribeStaffRealtime("staff:updated", () => {
      loadData();
    });
    const interval = setInterval(loadData, 45000); // Safety fallback
    return () => {
      unsub();
      clearInterval(interval);
    };
  }, []);

  // Close dropdown on click outside
  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (coachSelectRef.current && !coachSelectRef.current.contains(event.target as Node)) {
        setIsCoachSelectOpen(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  // Filter and sort coaches
  const filteredCoaches = useMemo(() => {
    const q = coachSearchQuery.trim().toLowerCase();
    const list = allCoaches.filter((c) => {
      if (!q) return true;
      return (
        c.name.toLowerCase().includes(q) ||
        (c.email && c.email.toLowerCase().includes(q))
      );
    });

    // Sort: coaches on-shift first, then alphabetically by name
    return list.sort((a, b) => {
      const aOnShift = onShiftCoachIds.includes(a.id);
      const bOnShift = onShiftCoachIds.includes(b.id);
      if (aOnShift && !bOnShift) return -1;
      if (!aOnShift && bOnShift) return 1;
      return a.name.localeCompare(b.name, "ar");
    });
  }, [allCoaches, coachSearchQuery, onShiftCoachIds]);

  const selectedCoach = useMemo(() => {
    return allCoaches.find((c) => c.id === targetCoachId);
  }, [allCoaches, targetCoachId]);

  const openStartModal = () => {
    setTargetCoachId("");
    setCoachSearchQuery("");
    setIsCoachSelectOpen(false);
    setStartReason("غداء");
    setIsStartModalOpen(true);
  };

  // Update timer every 10s if active break
  useEffect(() => {
    if (!activeBreak?.startedAt) {
      setElapsedMinutes(0);
      return;
    }
    const updateElapsed = () => {
      const started = new Date(activeBreak.startedAt!).getTime();
      const diff = Math.floor((Date.now() - started) / 60000);
      setElapsedMinutes(diff);
    };
    updateElapsed();
    const timer = setInterval(updateElapsed, 5000);
    return () => clearInterval(timer);
  }, [activeBreak]);

  const handleStartBreak = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!targetCoachId) {
      toast({ title: "اختر المدرب أولاً", variant: "error" });
      return;
    }
    setIsStarting(true);
    try {
      await coachOpsApi.requestBreak({
        coachId: targetCoachId,
        reason: startReason,
      });
      toast({
        title: "تم بدء الاستراحة بنجاح",
        description: "أصبح المدرب في استراحة نشطة الآن",
        variant: "success",
      });
      setIsStartModalOpen(false);
      loadData();
    } catch (err: any) {
      const msg = ARABIC_DENIAL_MESSAGES[err.message] || err.message;
      toast({
        title: "تعذر بدء الاستراحة",
        description: msg,
        variant: "error",
      });
    } finally {
      setIsStarting(false);
    }
  };

  const handleApprove = async (breakId: string) => {
    try {
      await coachOpsApi.approveBreak(breakId);
      toast({ title: "تمت الموافقة وبدء الاستراحة", variant: "success" });
      loadData();
    } catch (err: any) {
      const msg = ARABIC_DENIAL_MESSAGES[err.message] || err.message;
      toast({ title: "خطأ", description: msg, variant: "error" });
    }
  };

  const handleReject = async () => {
    if (!rejectingBreakId || !rejectReason.trim()) {
      toast({ title: "سبب الرفض إلزامي", variant: "error" });
      return;
    }
    setIsRejecting(true);
    try {
      await coachOpsApi.rejectBreak(rejectingBreakId, { reason: rejectReason.trim() });
      toast({ title: "تم رفض طلب الاستراحة", variant: "info" });
      setRejectingBreakId(null);
      setRejectReason("");
      loadData();
    } catch (err: any) {
      toast({ title: "خطأ", description: err.message, variant: "error" });
    } finally {
      setIsRejecting(false);
    }
  };

  const handleEndBreak = async (breakId: string) => {
    try {
      await coachOpsApi.endBreak(breakId);
      toast({ title: "تم إنهاء الاستراحة وعودة المدرب", variant: "success" });
      loadData();
    } catch (err: any) {
      toast({ title: "خطأ", description: err.message, variant: "error" });
    }
  };

  const handleNotifyReturn = async (coachId: string) => {
    try {
      await coachOpsApi.notifyReturn(coachId);
      toast({
        title: "تم إرسال إشعار العودة للمدرب بنجاح",
        description: "تم تنبيه المدرب بقطع الاستراحة والعودة للاستقبال",
        variant: "info",
      });
    } catch (err: any) {
      toast({ title: "خطأ", description: err.message, variant: "error" });
    }
  };

  const pendingBreaks = breaks.filter((b) => b.status === "PENDING");
  const isOverdue = elapsedMinutes > 30;

  return (
    <div className="space-y-6">
      {/* Active Break Live Banner */}
      {activeBreak ? (
        <div
          className={`p-5 rounded-2xl border transition-all ${
            isOverdue
              ? "bg-red-50 border-red-300 text-red-950"
              : "bg-[#14181F] text-white border-[#14181F]"
          } shadow-sm flex flex-col md:flex-row items-center justify-between gap-4`}
        >
          <div className="flex items-center gap-4">
            <div
              className={`h-12 w-12 rounded-xl flex items-center justify-center font-bold ${
                isOverdue
                  ? "bg-red-600 text-white animate-pulse"
                  : "bg-[#C6F24E] text-[#14181F]"
              }`}
            >
              <Coffee className="h-6 w-6" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="font-bold text-base">
                  مدرب في استراحة: {activeBreak.coach?.name || activeBreak.coachId}
                </span>
                {isOverdue && (
                  <span className="px-2 py-0.5 rounded text-xs font-bold bg-red-600 text-white">
                    تجاوز الوقت المسموح!
                  </span>
                )}
              </div>
              <p className={`text-xs ${isOverdue ? "text-red-700" : "text-[#C9CFD6]"}`}>
                السبب: {activeBreak.reason || "استراحة عامة"} · مدة الاستراحة المحددة: 30 دقيقة
              </p>
            </div>
          </div>

          {/* Live Timer & Action buttons */}
          <div className="flex items-center gap-3">
            <div
              className={`px-4 py-2 rounded-xl border flex items-center gap-2 font-mono font-bold text-sm ${
                isOverdue
                  ? "bg-red-100 border-red-300 text-red-900"
                  : "bg-[#262D38] border-white/10 text-[#C6F24E]"
              }`}
            >
              <Timer className="h-4 w-4" />
              <span>{elapsedMinutes} دقيقة مستهلكة</span>
            </div>

            <Button
              variant="outline"
              size="sm"
              onClick={() => handleNotifyReturn(activeBreak.coachId)}
              className="flex items-center gap-1.5 border-amber-400 text-amber-700 hover:bg-amber-50 font-bold"
            >
              <Bell className="h-4 w-4" />
              <span>تنبيه بالعودة</span>
            </Button>

            <Button
              variant="lime"
              size="sm"
              onClick={() => handleEndBreak(activeBreak.id)}
              className="font-bold"
            >
              إنهاء الاستراحة
            </Button>
          </div>
        </div>
      ) : (
        <div className="p-4 rounded-xl bg-white border border-[#E1E5DF] flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="h-9 w-9 rounded-lg bg-emerald-100 text-emerald-800 flex items-center justify-center font-bold">
              <Check className="h-5 w-5" />
            </div>
            <div>
              <h4 className="font-bold text-sm text-[#14181F]">
                لا توجد استراحات نشطة حالياً
              </h4>
              <p className="text-xs text-[#5B6470]">
                جميع المدربين متاحون، ويمكن بدء استراحة لمدرب واحد في كل مرة.
              </p>
            </div>
          </div>

          <Button
            variant="lime"
            size="sm"
            onClick={openStartModal}
            className="flex items-center gap-1.5 font-bold"
          >
            <Play className="h-4 w-4" />
            <span>بدء استراحة لمدرب</span>
          </Button>
        </div>
      )}

      {/* Pending Requests List */}
      <div className="bg-white rounded-xl border border-[#E1E5DF] p-5 shadow-sm space-y-4">
        <div className="flex items-center justify-between pb-3 border-b border-[#E1E5DF]">
          <h3 className="font-bold text-sm text-[#14181F] flex items-center gap-2">
            <span>طلبات الاستراحة المعلقة</span>
            {pendingBreaks.length > 0 && (
              <span className="px-2 py-0.5 rounded-full text-xs font-bold bg-amber-500 text-white">
                {pendingBreaks.length}
              </span>
            )}
          </h3>
        </div>

        {pendingBreaks.length === 0 ? (
          <p className="text-xs text-[#5B6470] py-4 text-center">
            لا توجد طلبات استراحة معلقة في انتظار الموافقة.
          </p>
        ) : (
          <div className="space-y-2">
            {pendingBreaks.map((b) => (
              <div
                key={b.id}
                className="flex items-center justify-between p-3 rounded-xl bg-[#F2F4F1] border border-[#E1E5DF]"
              >
                <div>
                  <h4 className="font-bold text-xs text-[#14181F]">
                    {b.coach?.name || b.coachId}
                  </h4>
                  <p className="text-[11px] text-[#5B6470]">
                    السبب: {b.reason || "بدون سبب"} · تم الطلب:{" "}
                    {new Date(b.requestedAt).toLocaleTimeString("ar-EG", {
                      hour: "2-digit",
                      minute: "2-digit",
                    })}
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  <Button
                    variant="lime"
                    size="sm"
                    onClick={() => handleApprove(b.id)}
                    className="flex items-center gap-1 font-bold text-xs h-8"
                  >
                    <Check className="h-3.5 w-3.5" />
                    <span>موافقة</span>
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setRejectingBreakId(b.id)}
                    className="flex items-center gap-1 font-bold text-xs h-8 text-red-600 border-red-200 hover:bg-red-50"
                  >
                    <X className="h-3.5 w-3.5" />
                    <span>رفض</span>
                  </Button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Breaks History Table */}
      <div className="bg-white rounded-xl border border-[#E1E5DF] p-5 shadow-sm space-y-4">
        <h3 className="font-bold text-sm text-[#14181F]">سجل الاستراحات اليومية</h3>
        {breaks.length === 0 ? (
          <p className="text-xs text-[#5B6470] text-center py-4">لا يوجد سجل استراحات</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-start">
              <thead>
                <tr className="border-b border-[#E1E5DF] text-[#5B6470]">
                  <th className="py-2 px-3 text-start">المدرب</th>
                  <th className="py-2 px-3 text-start">الحالة</th>
                  <th className="py-2 px-3 text-start">السبب</th>
                  <th className="py-2 px-3 text-start">وقت البدء</th>
                  <th className="py-2 px-3 text-start">وقت الانتهاء</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E1E5DF]">
                {breaks.map((b) => (
                  <tr key={b.id} className="hover:bg-slate-50">
                    <td className="py-2.5 px-3 font-bold text-[#14181F]">
                      {b.coach?.name || b.coachId}
                    </td>
                    <td className="py-2.5 px-3">
                      <span
                        className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                          b.status === "ACTIVE"
                            ? "bg-[#C6F24E] text-[#14181F]"
                            : b.status === "COMPLETED"
                            ? "bg-slate-200 text-slate-800"
                            : b.status === "REJECTED"
                            ? "bg-red-100 text-red-800"
                            : "bg-amber-100 text-amber-800"
                        }`}
                      >
                        {b.status === "ACTIVE"
                          ? "نشطة"
                          : b.status === "COMPLETED"
                          ? "مكتملة"
                          : b.status === "REJECTED"
                          ? "مرفوضة"
                          : "معلقة"}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 text-[#5B6470]">
                      {b.reason || "-"}
                      {b.rejectionReason && (
                        <span className="text-red-600 block text-[10px]">
                          (الرفض: {b.rejectionReason})
                        </span>
                      )}
                    </td>
                    <td className="py-2.5 px-3 text-[#5B6470]">
                      {b.startedAt
                        ? new Date(b.startedAt).toLocaleTimeString("ar-EG", {
                            hour: "2-digit",
                            minute: "2-digit",
                          })
                        : "-"}
                    </td>
                    <td className="py-2.5 px-3 text-[#5B6470]">
                      {b.endedAt
                        ? new Date(b.endedAt).toLocaleTimeString("ar-EG", {
                            hour: "2-digit",
                            minute: "2-digit",
                          })
                        : "-"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Reject Modal */}
      {rejectingBreakId && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
          <div className="relative w-full max-w-sm my-auto max-h-[90vh] bg-white rounded-2xl p-6 shadow-xl space-y-4 text-start overflow-hidden flex flex-col">
            <h3 className="font-bold text-sm text-[#14181F] shrink-0">سبب رفض الاستراحة</h3>
            <p className="text-xs text-[#5B6470] shrink-0">
              يرجى إدخال سبب الرفض؛ وسيتم إخطار المدرب فوراً (لن تحتسب الاستراحة المرفوضة من الحد اليومي).
            </p>
            <div className="overflow-y-auto flex-1 min-h-0 py-1">
              <Input
                value={rejectReason}
                onChange={(e) => setRejectReason(e.target.value)}
                placeholder="مثال: ضغط عمل أو وقت ذروة"
                required
              />
            </div>
            <div className="flex justify-end gap-2 pt-2 border-t shrink-0">
              <Button
                variant="outline"
                size="sm"
                onClick={() => setRejectingBreakId(null)}
              >
                إلغاء
              </Button>
              <Button
                variant="destructive"
                size="sm"
                onClick={handleReject}
                isLoading={isRejecting}
              >
                تأكيد الرفض
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Start Break Direct Modal */}
      {isStartModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
          <div className="relative w-full max-w-md my-auto bg-white rounded-2xl p-6 shadow-2xl space-y-4 text-start overflow-visible flex flex-col border border-[#E1E5DF]">
            <div className="flex items-center justify-between border-b border-[#E1E5DF] pb-3 shrink-0">
              <div className="flex items-center gap-2.5">
                <div className="h-9 w-9 rounded-xl bg-[#14181F] text-[#C6F24E] flex items-center justify-center shrink-0 shadow-sm">
                  <Coffee className="h-5 w-5" />
                </div>
                <div>
                  <h3 className="font-bold text-sm text-[#14181F]">بدء استراحة مباشرة لمدرب</h3>
                  <p className="text-[11px] text-[#5B6470]">
                    سيتم بدء الاستراحة مباشرة بدون انتظار الموافقة
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsStartModalOpen(false)}
                className="h-8 w-8 rounded-lg flex items-center justify-center text-[#5B6470] hover:text-[#14181F] hover:bg-gray-100 transition-colors cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {activeBreak && (
              <div className="p-3 bg-amber-50 border border-amber-200 rounded-xl flex items-start gap-2.5 text-xs text-amber-800">
                <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600 mt-0.5" />
                <div>
                  <span className="font-bold">تنبيه: يوجد مدرب في استراحة حالياً</span>
                  <p className="text-[11px] text-amber-700 mt-0.5">
                    الكابتن <b>{activeBreak.coach?.name || "المدرب"}</b> في استراحة نشطة. النظام يسمح بمدرب واحد فقط في الاستراحة في نفس الوقت.
                  </p>
                </div>
              </div>
            )}

            <form onSubmit={handleStartBreak} className="space-y-4 overflow-visible flex-1 py-1">
              {/* Searchable Coach Select */}
              <div>
                <label className="text-xs font-bold text-[#14181F] block mb-1">
                  اسم المدرب <span className="text-red-500">*</span>
                </label>
                <div ref={coachSelectRef} className="relative">
                  {/* Selector Trigger Button */}
                  <button
                    type="button"
                    onClick={() => setIsCoachSelectOpen(!isCoachSelectOpen)}
                    className={`w-full flex items-center justify-between p-2.5 rounded-xl border text-xs transition-all text-start cursor-pointer bg-white ${
                      isCoachSelectOpen
                        ? "border-[#14181F] ring-2 ring-[#14181F]/10 shadow-sm"
                        : "border-[#E1E5DF] hover:border-gray-400"
                    }`}
                  >
                    {selectedCoach ? (
                      <div className="flex items-center gap-2 flex-1 min-w-0">
                        <div className="h-7 w-7 rounded-lg bg-[#14181F] text-[#C6F24E] font-bold text-xs flex items-center justify-center shrink-0">
                          {selectedCoach.name.trim().charAt(0)}
                        </div>
                        <div className="flex-1 min-w-0">
                          <span className="font-bold text-xs text-[#14181F] block truncate">
                            {selectedCoach.name}
                          </span>
                        </div>
                        {onShiftCoachIds.includes(selectedCoach.id) ? (
                          <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200 shrink-0 flex items-center gap-1">
                            <span className="h-1.5 w-1.5 rounded-full bg-emerald-500"></span>
                            <span>على الوردية</span>
                          </span>
                        ) : (
                          <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-gray-100 text-gray-600 border border-gray-200 shrink-0">
                            خارج الوردية
                          </span>
                        )}
                      </div>
                    ) : (
                      <div className="flex items-center gap-2 text-[#5B6470]">
                        <User className="h-4 w-4 text-gray-400" />
                        <span>اختر الكابتن من القائمة...</span>
                      </div>
                    )}

                    <div className="flex items-center gap-1 shrink-0 ms-2">
                      {selectedCoach && (
                        <div
                          role="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setTargetCoachId("");
                            setCoachSearchQuery("");
                          }}
                          className="p-1 rounded-md text-gray-400 hover:text-gray-700 hover:bg-gray-100 cursor-pointer"
                          title="إلغاء الاختيار"
                        >
                          <X className="h-3.5 w-3.5" />
                        </div>
                      )}
                      <ChevronsUpDown className="h-4 w-4 text-gray-400" />
                    </div>
                  </button>

                  {/* Dropdown Menu */}
                  {isCoachSelectOpen && (
                    <div className="absolute top-full start-0 end-0 mt-1.5 z-50 bg-white rounded-xl border border-[#E1E5DF] shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-100">
                      {/* Search Box */}
                      <div className="p-2 border-b border-[#E1E5DF] bg-[#FAFBF9]">
                        <div className="relative">
                          <Search className="h-3.5 w-3.5 text-gray-400 absolute start-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                          <input
                            type="text"
                            autoFocus
                            value={coachSearchQuery}
                            onChange={(e) => setCoachSearchQuery(e.target.value)}
                            placeholder="ابحث باسم الكابتن..."
                            className="w-full ps-8 pe-7 py-1.5 text-xs bg-white border border-[#E1E5DF] rounded-lg focus:outline-none focus:border-[#14181F] text-[#14181F] placeholder:text-gray-400 font-medium"
                          />
                          {coachSearchQuery && (
                            <button
                              type="button"
                              onClick={() => setCoachSearchQuery("")}
                              className="absolute end-2 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-700 p-0.5 cursor-pointer"
                            >
                              <X className="h-3 w-3" />
                            </button>
                          )}
                        </div>
                      </div>

                      {/* Coaches List */}
                      <div className="max-h-56 overflow-y-auto p-1 divide-y divide-gray-50">
                        {filteredCoaches.length === 0 ? (
                          <div className="py-6 text-center text-xs text-[#5B6470]">
                            لا يوجد مدرب بهذا الاسم
                          </div>
                        ) : (
                          filteredCoaches.map((c) => {
                            const isSelected = c.id === targetCoachId;
                            const isOnShift = onShiftCoachIds.includes(c.id);
                            const isCurrentBreakCoach = activeBreak?.coachId === c.id;

                            return (
                              <button
                                key={c.id}
                                type="button"
                                onClick={() => {
                                  setTargetCoachId(c.id);
                                  setIsCoachSelectOpen(false);
                                  setCoachSearchQuery("");
                                }}
                                className={`w-full flex items-center justify-between p-2 rounded-lg text-xs transition-colors cursor-pointer text-start ${
                                  isSelected
                                    ? "bg-[#14181F] text-white"
                                    : "hover:bg-[#F2F4F1] text-[#14181F]"
                                }`}
                              >
                                <div className="flex items-center gap-2 flex-1 min-w-0">
                                  <div
                                    className={`h-7 w-7 rounded-lg font-bold text-xs flex items-center justify-center shrink-0 ${
                                      isSelected
                                        ? "bg-[#C6F24E] text-[#14181F]"
                                        : "bg-gray-100 text-[#14181F]"
                                    }`}
                                  >
                                    {c.name.trim().charAt(0)}
                                  </div>
                                  <div className="flex-1 min-w-0">
                                    <p className="font-bold text-xs truncate">
                                      {c.name}
                                    </p>
                                  </div>
                                </div>

                                <div className="flex items-center gap-1.5 shrink-0 ms-2">
                                  {isCurrentBreakCoach ? (
                                    <span
                                      className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                                        isSelected
                                          ? "bg-amber-400/20 text-amber-300"
                                          : "bg-amber-50 text-amber-700 border border-amber-200"
                                      }`}
                                    >
                                      في استراحة
                                    </span>
                                  ) : isOnShift ? (
                                    <span
                                      className={`px-1.5 py-0.5 rounded text-[10px] font-bold flex items-center gap-1 ${
                                        isSelected
                                          ? "bg-emerald-400/20 text-emerald-300"
                                          : "bg-emerald-50 text-emerald-700 border border-emerald-200"
                                      }`}
                                    >
                                      <span className="h-1.5 w-1.5 rounded-full bg-emerald-500"></span>
                                      <span>على الوردية</span>
                                    </span>
                                  ) : (
                                    <span
                                      className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                                        isSelected
                                          ? "bg-white/10 text-gray-300"
                                          : "bg-gray-100 text-gray-500 border border-gray-200"
                                      }`}
                                    >
                                      خارج الوردية
                                    </span>
                                  )}

                                  {isSelected && (
                                    <Check className="h-4 w-4 text-[#C6F24E] shrink-0 ms-1" />
                                  )}
                                </div>
                              </button>
                            );
                          })
                        )}
                      </div>
                    </div>
                  )}
                </div>

                {/* Warning note if selected coach is off-shift */}
                {selectedCoach && !onShiftCoachIds.includes(selectedCoach.id) && (
                  <div className="mt-1.5 p-2 bg-amber-50 border border-amber-200 rounded-lg flex items-center gap-1.5 text-[11px] text-amber-800">
                    <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-600" />
                    <span>تنبيه: الكابتن ليس مسجلاً على وردية اليوم حالياً.</span>
                  </div>
                )}
              </div>

              {/* Reason Input with quick chips */}
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-xs font-bold text-[#14181F]">
                    سبب الاستراحة
                  </label>
                  <span className="text-[10px] text-[#5B6470]">اختياري</span>
                </div>
                <Input
                  value={startReason}
                  onChange={(e) => setStartReason(e.target.value)}
                  placeholder="سبب الاستراحة (مثال: غداء، صلاة...)"
                  className="text-xs"
                />
                {/* Quick Reason Chips */}
                <div className="flex items-center gap-1.5 mt-2 flex-wrap">
                  {["غداء", "صلاة", "راحة قصيرة", "ظرف طارئ"].map((chip) => (
                    <button
                      key={chip}
                      type="button"
                      onClick={() => setStartReason(chip)}
                      className={`px-2 py-0.5 rounded-md text-[11px] font-medium transition-colors cursor-pointer border ${
                        startReason === chip
                          ? "bg-[#14181F] text-[#C6F24E] border-[#14181F]"
                          : "bg-[#F2F4F1] text-[#5B6470] border-[#E1E5DF] hover:text-[#14181F]"
                      }`}
                    >
                      {chip}
                    </button>
                  ))}
                </div>
              </div>

              {/* Action Buttons */}
              <div className="flex justify-end gap-2 pt-3 border-t border-[#E1E5DF] shrink-0">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setIsStartModalOpen(false)}
                >
                  إلغاء
                </Button>
                <Button
                  type="submit"
                  variant="lime"
                  size="sm"
                  isLoading={isStarting}
                  disabled={!targetCoachId || isStarting}
                  className="font-bold px-4"
                >
                  بدء الاستراحة الآن
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
