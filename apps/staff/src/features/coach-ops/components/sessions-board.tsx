"use client";

import React, { useState, useEffect, useRef, useMemo } from "react";
import { coachOpsApi, type CoachSessionItem } from "../api";
import { sellApi } from "../../sell/api";
import { Button, Input, useToast,
  SearchableSelect,
} from "@gym/ui";
import {
  Calendar,
  Plus,
  Check,
  X,
  Users,
  UserCheck,
  AlertCircle,
  Search,
  ChevronsUpDown,
  User,
  Clock,
  Dumbbell,
} from "lucide-react";
import type { Staff } from "@gym/contracts";

export function SessionsBoard() {
  const { toast } = useToast();
  const [sessions, setSessions] = useState<CoachSessionItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  // Coaches & Searchable Select State
  const [allCoaches, setAllCoaches] = useState<Array<{ id: string; name: string; email?: string }>>([]);
  const [onShiftCoachIds, setOnShiftCoachIds] = useState<string[]>([]);
  const [coachSearchQuery, setCoachSearchQuery] = useState("");
  const [isCoachSelectOpen, setIsCoachSelectOpen] = useState(false);
  const coachSelectRef = useRef<HTMLDivElement>(null);

  // Create session modal state
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [coachId, setCoachId] = useState("");
  const [type, setType] = useState<"PRIVATE" | "GROUP">("PRIVATE");
  const [startTime, setStartTime] = useState("");
  const [endTime, setEndTime] = useState("");
  const [capacity, setCapacity] = useState(10);
  const [notes, setNotes] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Add participant modal state
  const [selectedSessionForAdd, setSelectedSessionForAdd] = useState<CoachSessionItem | null>(null);
  const [participantMemberId, setParticipantMemberId] = useState("");
  const [participantSource, setParticipantSource] = useState<"PT_LINKED" | "FREE_GRANT" | "CLASS_LINKED">("PT_LINKED");
  const [isAddingPart, setIsAddingPart] = useState(false);

  // Attendance modal state
  const [selectedSessionForAtt, setSelectedSessionForAtt] = useState<CoachSessionItem | null>(null);
  const [attendedMemberIds, setAttendedMemberIds] = useState<string[]>([]);
  const [isSavingAtt, setIsSavingAtt] = useState(false);

  const loadData = async () => {
    setIsLoading(true);
    try {
      const [sessionsData, onShiftData, coachesList] = await Promise.all([
        coachOpsApi.getSessions().catch(() => []),
        coachOpsApi.getCoachesOnShift().catch(() => ({ onShiftCoachIds: [], coaches: [] })),
        sellApi.listCoaches().catch(() => []),
      ]);
      setSessions(sessionsData || []);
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
    return allCoaches.find((c) => c.id === coachId);
  }, [allCoaches, coachId]);

  const openCreateModal = () => {
    setCoachId("");
    setCoachSearchQuery("");
    setIsCoachSelectOpen(false);
    setType("PRIVATE");
    setCapacity(10);
    setNotes("");

    // Calculate intelligent default times: next upcoming whole hour to +1 hour
    const now = new Date();
    now.setMinutes(0, 0, 0);
    now.setHours(now.getHours() + 1);
    const startIso = new Date(now.getTime() - now.getTimezoneOffset() * 60000)
      .toISOString()
      .slice(0, 16);
    const end = new Date(now.getTime() + 60 * 60000);
    const endIso = new Date(end.getTime() - end.getTimezoneOffset() * 60000)
      .toISOString()
      .slice(0, 16);
    setStartTime(startIso);
    setEndTime(endIso);

    setIsCreateOpen(true);
  };

  const handleCreateSession = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!coachId) {
      toast({ title: "اختر المدرب أولاً", variant: "error" });
      return;
    }
    if (!startTime || !endTime) {
      toast({ title: "حدد موعد بدء وانتهاء الجلسة", variant: "error" });
      return;
    }
    if (new Date(endTime) <= new Date(startTime)) {
      toast({ title: "وقت الانتهاء يجب أن يكون بعد وقت البدء", variant: "error" });
      return;
    }
    setIsSubmitting(true);
    try {
      await coachOpsApi.createSession({
        coachId,
        type,
        startTime: new Date(startTime).toISOString(),
        endTime: new Date(endTime).toISOString(),
        capacity: type === "GROUP" ? capacity : null,
        notes: notes.trim() || undefined,
      });
      toast({
        title: "تم جدولة الجلسة بنجاح",
        description: `جلسة تدريب ${type === "PRIVATE" ? "خاصة (PT)" : "جماعية"} للمدرب ${selectedCoach?.name || ""}`,
        variant: "success",
      });
      setIsCreateOpen(false);
      loadData();
    } catch (err: any) {
      toast({ title: "خطأ", description: err.message, variant: "error" });
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleAddParticipant = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedSessionForAdd || !participantMemberId) return;
    setIsAddingPart(true);
    try {
      await coachOpsApi.addParticipant(selectedSessionForAdd.id, {
        memberId: participantMemberId,
        source: participantSource,
      });
      toast({ title: "تم إضافة المتدرب للجلسة بنجاح", variant: "success" });
      setSelectedSessionForAdd(null);
      setParticipantMemberId("");
      loadData();
    } catch (err: any) {
      toast({ title: "تعذر إضافة المتدرب", description: err.message, variant: "error" });
    } finally {
      setIsAddingPart(false);
    }
  };

  const handleSaveAttendance = async () => {
    if (!selectedSessionForAtt) return;
    setIsSavingAtt(true);
    try {
      const res = await coachOpsApi.recordAttendance(selectedSessionForAtt.id, {
        attendedMemberIds,
      });
      toast({
        title: "تم تسجيل الحضور وإتمام الجلسة",
        description: `تم خصم ${res.ptDeductionsCount} جلسة PT و ${res.freeDeductionsCount} جلسة مجانية. (الغياب لم يتم خصمه)`,
        variant: "success",
      });
      setSelectedSessionForAtt(null);
      loadData();
    } catch (err: any) {
      toast({ title: "خطأ", description: err.message, variant: "error" });
    } finally {
      setIsSavingAtt(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between pb-3 border-b border-[#E1E5DF]">
        <div>
          <h3 className="font-bold text-sm text-[#14181F] flex items-center gap-2">
            <Calendar className="h-5 w-5 text-[#14181F]" />
            <span>جدول جلسات التدريب (PT & Group Sessions)</span>
          </h3>
          <p className="text-xs text-[#5B6470]">
            الخصم المالي للحصص يتم فقط عند تأكيد الحضور الفعلي للمتدرب (الغياب لا يتم خصمه)
          </p>
        </div>

        <Button
          variant="lime"
          size="sm"
          onClick={openCreateModal}
          className="flex items-center gap-1 font-bold"
        >
          <Plus className="h-4 w-4" />
          <span>جلسة جديدة</span>
        </Button>
      </div>

      {isLoading ? (
        <div className="p-12 text-center text-[#5B6470]">
          <div className="animate-spin h-7 w-7 border-2 border-[#14181F] border-t-transparent rounded-full mx-auto mb-2" />
          <p className="text-xs">جاري تحميل الجلسات...</p>
        </div>
      ) : sessions.length === 0 ? (
        <div className="p-10 text-center bg-white rounded-xl border border-[#E1E5DF] text-[#5B6470] space-y-3">
          <Calendar className="h-9 w-9 mx-auto text-[#C6F24E]" />
          <h4 className="font-bold text-sm text-[#14181F]">لا توجد جلسات مجدولة</h4>
          <p className="text-xs">اضغط على &quot;جلسة جديدة&quot; لإضافة جلسة تدريب خاصة أو جماعية.</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {sessions.map((sess) => (
            <div
              key={sess.id}
              className="bg-white rounded-xl border border-[#E1E5DF] p-5 shadow-sm space-y-4"
            >
              <div className="flex items-center justify-between">
                <div>
                  <span
                    className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                      sess.type === "PRIVATE"
                        ? "bg-[#14181F] text-[#C6F24E]"
                        : "bg-blue-100 text-blue-800"
                    }`}
                  >
                    {sess.type === "PRIVATE" ? "برايفت (PT)" : "جماعية (Group)"}
                  </span>
                  <h4 className="font-bold text-sm text-[#14181F] mt-1">
                    المدرب: {sess.coach?.name || sess.coachId}
                  </h4>
                </div>

                <span
                  className={`px-2.5 py-1 rounded text-xs font-bold ${
                    sess.status === "COMPLETED"
                      ? "bg-[#C6F24E] text-[#14181F]"
                      : sess.status === "CANCELLED"
                      ? "bg-red-100 text-red-800"
                      : sess.status === "NO_SHOW"
                      ? "bg-gray-200 text-gray-800"
                      : "bg-amber-100 text-amber-800"
                  }`}
                >
                  {sess.status === "COMPLETED"
                    ? "مكتملة"
                    : sess.status === "CANCELLED"
                    ? "ملغاة"
                    : sess.status === "NO_SHOW"
                    ? "لم يحضر أحد"
                    : "مجدولة"}
                </span>
              </div>

              <div className="text-xs text-[#5B6470] space-y-1">
                <p>
                  📅 الموعد:{" "}
                  {new Date(sess.startTime).toLocaleString("ar-EG", {
                    weekday: "short",
                    month: "short",
                    day: "numeric",
                    hour: "2-digit",
                    minute: "2-digit",
                  })}
                </p>
                {sess.capacity && (
                  <p>👥 السعة القصوى: {sess.capacity} متدربين</p>
                )}
                {sess.notes && <p>📝 ملاحظات: {sess.notes}</p>}
              </div>

              {/* Participants */}
              <div className="pt-2 border-t border-[#E1E5DF] space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-[#14181F]">
                    المتدربون المسجلون ({sess.participants.length})
                  </span>
                  {sess.status === "SCHEDULED" && (
                    <button
                      type="button"
                      onClick={() => setSelectedSessionForAdd(sess)}
                      className="text-[11px] font-bold text-[#14181F] hover:underline cursor-pointer"
                    >
                      + إضافة متدرب
                    </button>
                  )}
                </div>

                {sess.participants.length === 0 ? (
                  <p className="text-[11px] text-[#5B6470] italic">لا يوجد متدربون مضافون</p>
                ) : (
                  <div className="space-y-1">
                    {sess.participants.map((p) => (
                      <div
                        key={p.id}
                        className="flex items-center justify-between p-1.5 rounded bg-[#F2F4F1] text-xs"
                      >
                        <span className="font-medium text-[#14181F]">
                          {p.member?.name || p.memberId}
                        </span>
                        <div className="flex items-center gap-2">
                          <span className="text-[10px] text-[#5B6470]">
                            {p.source === "PT_LINKED"
                              ? "اشتراك PT"
                              : p.source === "FREE_GRANT"
                              ? "حصة مجانية"
                              : "حصة جماعية"}
                          </span>
                          {p.attended && (
                            <span className="px-1.5 py-0.2 rounded text-[10px] font-bold bg-[#C6F24E] text-[#14181F]">
                              حضر ✅
                            </span>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Actions */}
              {sess.status === "SCHEDULED" && (
                <div className="pt-2 flex justify-end gap-2 border-t">
                  <Button
                    variant="lime"
                    size="sm"
                    onClick={() => {
                      setSelectedSessionForAtt(sess);
                      setAttendedMemberIds(sess.participants.map((p) => p.memberId));
                    }}
                    className="font-bold text-xs"
                  >
                    تسجيل الحضور وإتمام الجلسة
                  </Button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {/* Create Session Modal */}
      {isCreateOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
          <div className="relative w-full max-w-md my-auto bg-white rounded-2xl shadow-2xl overflow-visible flex flex-col text-start border border-[#E1E5DF]">
            <div className="p-4 border-b border-[#E1E5DF] shrink-0 bg-white rounded-t-2xl flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="h-9 w-9 rounded-xl bg-[#14181F] text-[#C6F24E] flex items-center justify-center shrink-0 shadow-sm">
                  <Calendar className="h-5 w-5" />
                </div>
                <div>
                  <h3 className="font-bold text-sm text-[#14181F]">جدولة جلسة تدريب جديدة</h3>
                  <p className="text-[11px] text-[#5B6470]">
                    إضافة جلسة برايفت (PT) أو جماعية لحساب الحصص والعمولات
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsCreateOpen(false)}
                className="h-8 w-8 rounded-lg flex items-center justify-center text-[#5B6470] hover:text-[#14181F] hover:bg-gray-100 transition-colors cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleCreateSession} className="p-4 space-y-4 overflow-visible flex-1">
              {/* Searchable Coach Select */}
              <div>
                <label className="text-xs font-bold text-[#14181F] block mb-1">
                  المدرب المسؤول <span className="text-red-500">*</span>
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
                            setCoachId("");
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
                            const isSelected = c.id === coachId;
                            const isOnShift = onShiftCoachIds.includes(c.id);

                            return (
                              <button
                                key={c.id}
                                type="button"
                                onClick={() => {
                                  setCoachId(c.id);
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
                                  {isOnShift ? (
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
              </div>

              {/* Session Type */}
              <div>
                <label className="text-xs font-bold text-[#14181F] block mb-1">نوع الجلسة</label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setType("PRIVATE")}
                    className={`py-2 text-xs font-bold rounded-xl border transition-all cursor-pointer flex items-center justify-center gap-1.5 ${
                      type === "PRIVATE"
                        ? "bg-[#14181F] text-[#C6F24E] border-[#14181F] shadow-sm"
                        : "bg-[#F2F4F1] text-[#5B6470] border-[#E1E5DF] hover:text-[#14181F]"
                    }`}
                  >
                    <User className="h-3.5 w-3.5" />
                    <span>خاصة (PT)</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setType("GROUP")}
                    className={`py-2 text-xs font-bold rounded-xl border transition-all cursor-pointer flex items-center justify-center gap-1.5 ${
                      type === "GROUP"
                        ? "bg-[#14181F] text-[#C6F24E] border-[#14181F] shadow-sm"
                        : "bg-[#F2F4F1] text-[#5B6470] border-[#E1E5DF] hover:text-[#14181F]"
                    }`}
                  >
                    <Users className="h-3.5 w-3.5" />
                    <span>جماعية (Group)</span>
                  </button>
                </div>
              </div>

              {/* Start & End Times */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <Input
                  label="وقت البدء *"
                  type="datetime-local"
                  value={startTime}
                  onChange={(e) => setStartTime(e.target.value)}
                  required
                  className="text-xs"
                />
                <Input
                  label="وقت الانتهاء *"
                  type="datetime-local"
                  value={endTime}
                  onChange={(e) => setEndTime(e.target.value)}
                  required
                  className="text-xs"
                />
              </div>

              {type === "GROUP" && (
                <Input
                  label="السعة القصوى للمتدربين *"
                  type="number"
                  value={capacity.toString()}
                  onChange={(e) => setCapacity(parseInt(e.target.value, 10) || 1)}
                  min="1"
                  required
                  className="text-xs"
                />
              )}

              <Input
                label="ملاحظات الجلسة (اختياري)"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="مثال: تركيز على عضلة الصدر / جلسة تقييم بدني..."
                className="text-xs"
              />

              <div className="flex justify-end gap-2 pt-3 border-t border-[#E1E5DF] shrink-0">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setIsCreateOpen(false)}
                >
                  إلغاء
                </Button>
                <Button
                  type="submit"
                  variant="lime"
                  size="sm"
                  isLoading={isSubmitting}
                  disabled={!coachId || isSubmitting}
                  className="font-bold px-4"
                >
                  حفظ الجلسة
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Add Participant Modal */}
      {selectedSessionForAdd && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
          <div className="relative w-full max-w-sm my-auto max-h-[90vh] bg-white rounded-2xl shadow-xl overflow-hidden flex flex-col text-start">
            <div className="p-4 border-b border-[#E1E5DF] shrink-0 bg-white flex items-center justify-between">
              <h3 className="font-bold text-sm text-[#14181F]">إضافة متدرب للجلسة</h3>
              <button
                type="button"
                onClick={() => setSelectedSessionForAdd(null)}
                className="text-gray-400 hover:text-gray-700 font-bold p-1 rounded-lg"
              >
                ✕
              </button>
            </div>
            <form onSubmit={handleAddParticipant} className="flex flex-col flex-1 min-h-0 overflow-hidden">
              <div className="p-4 space-y-3 overflow-y-auto flex-1 min-h-0">
                <Input
                  label="معرّف العضو (Member ID)"
                  value={participantMemberId}
                  onChange={(e) => setParticipantMemberId(e.target.value)}
                  placeholder="mem_..."
                  required
                />

                <div>
                  <label className="text-xs font-bold text-[#14181F] block mb-1">مصدر الحصة</label>
                  <SearchableSelect
                    value={participantSource}
                    onChange={(e) => setParticipantSource(e.target.value as any)}
                    className="w-full text-xs p-2.5 border rounded-lg bg-white"
                  >
                    <option value="PT_LINKED">اشتراك PT نشط</option>
                    <option value="FREE_GRANT">حصة مجانية (Free PT)</option>
                    <option value="CLASS_LINKED">اشتراك حصص جماعية</option>
                  </SearchableSelect>
                </div>
              </div>

              <div className="flex justify-end gap-2 p-4 border-t border-[#E1E5DF] shrink-0 bg-white">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setSelectedSessionForAdd(null)}
                >
                  إلغاء
                </Button>
                <Button
                  type="submit"
                  variant="lime"
                  size="sm"
                  isLoading={isAddingPart}
                  className="font-bold"
                >
                  إضافة المتدرب
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Attendance Confirmation Modal */}
      {selectedSessionForAtt && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
          <div className="relative w-full max-w-md my-auto max-h-[90vh] bg-white rounded-2xl shadow-xl overflow-hidden flex flex-col text-start">
            <div className="p-4 border-b border-[#E1E5DF] shrink-0 bg-white flex items-center justify-between">
              <h3 className="font-bold text-sm text-[#14181F]">تسجيل الحضور الفعلي للجلسة</h3>
              <button
                type="button"
                onClick={() => setSelectedSessionForAtt(null)}
                className="text-gray-400 hover:text-gray-700 font-bold p-1 rounded-lg"
              >
                ✕
              </button>
            </div>

            <div className="p-4 space-y-3 overflow-y-auto flex-1 min-h-0">
              <p className="text-xs text-[#5B6470]">
                حدد المتدربين الذين حضروا بالفعل. المتدربون غير المحددين يعتبرون غائبين (No-Show) ولن يتم خصم أي حصة من رصيدهم.
              </p>

              <div className="space-y-2 border p-3 rounded-xl max-h-60 overflow-y-auto">
                {selectedSessionForAtt.participants.map((p) => {
                  const isChecked = attendedMemberIds.includes(p.memberId);
                  return (
                    <label
                      key={p.id}
                      className="flex items-center gap-2 p-2 rounded hover:bg-slate-50 cursor-pointer text-xs"
                    >
                      <input
                        type="checkbox"
                        checked={isChecked}
                        onChange={(e) => {
                          if (e.target.checked) {
                            setAttendedMemberIds([...attendedMemberIds, p.memberId]);
                          } else {
                            setAttendedMemberIds(
                              attendedMemberIds.filter((id) => id !== p.memberId)
                            );
                          }
                        }}
                        className="rounded"
                      />
                      <span className="font-bold text-[#14181F]">
                        {p.member?.name || p.memberId}
                      </span>
                      <span className="text-[10px] text-[#5B6470]">
                        ({p.source})
                      </span>
                    </label>
                  );
                })}
              </div>

              <div className="p-3 bg-amber-50 rounded-xl border border-amber-200 text-xs text-amber-900 flex items-center gap-2">
                <AlertCircle className="h-4 w-4 shrink-0" />
                <span>
                  سيتم خصم {attendedMemberIds.length} حصة فقط، ولن يتم خصم حصص الغائبين.
                </span>
              </div>
            </div>

            <div className="flex justify-end gap-2 p-4 border-t border-[#E1E5DF] shrink-0 bg-white">
              <Button
                variant="outline"
                size="sm"
                onClick={() => setSelectedSessionForAtt(null)}
              >
                إلغاء
              </Button>
              <Button
                variant="lime"
                size="sm"
                onClick={handleSaveAttendance}
                isLoading={isSavingAtt}
                className="font-bold"
              >
                تأكيد الحضور وإتمام الجلسة
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

