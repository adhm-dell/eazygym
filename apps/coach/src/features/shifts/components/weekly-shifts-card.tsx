"use client";

import React, { useMemo, useState, useEffect } from "react";
import type { CoachShift } from "../api";
import { Calendar, ChevronDown, ChevronUp, Clock, Users } from "lucide-react";
import { Badge, SearchableSelect } from "@gym/ui";

interface WeeklyShiftsCardProps {
  shifts: CoachShift[];
  isLoading?: boolean;
  currentCoachId?: string;
  defaultExpanded?: boolean;
}

const DAY_NAMES = [
  "الأحد",
  "الإثنين",
  "الثلاثاء",
  "الأربعاء",
  "الخميس",
  "الجمعة",
  "السبت",
];

interface GroupedSlot {
  key: string;
  startTime: string;
  endTime: string;
  count: number;
  coachNames: string[];
}

function calcShiftMinutes(startTime: string, endTime: string): number {
  const startParts = startTime.split(":").map(Number);
  const endParts = endTime.split(":").map(Number);
  const startH = startParts[0] ?? 0;
  const startM = startParts[1] ?? 0;
  const endH = endParts[0] ?? 0;
  const endM = endParts[1] ?? 0;
  let diff = endH * 60 + endM - (startH * 60 + startM);
  if (diff < 0) diff += 24 * 60;
  return diff;
}

export function WeeklyShiftsCard({
  shifts,
  isLoading,
  currentCoachId,
  defaultExpanded = false,
}: WeeklyShiftsCardProps) {
  const todayDay = new Date().getDay();
  const [expanded, setExpanded] = useState(defaultExpanded);

  // Detect if multiple coaches exist (e.g. GYM_ADMIN viewing Coach Portal)
  const distinctCoaches = useMemo(() => {
    const map = new Map<string, string>();
    shifts.forEach((s) => {
      if (!s.isActive) return;
      if (!map.has(s.coachId)) {
        map.set(s.coachId, s.coach?.name || "كابتن");
      }
    });
    return Array.from(map.entries()).map(([id, name]) => ({ id, name }));
  }, [shifts]);

  const hasMultipleCoaches = distinctCoaches.length > 1;
  const [selectedCoachFilter, setSelectedCoachFilter] = useState<string>("ALL");

  // Default to current user's shifts if they exist among multiple coaches
  useEffect(() => {
    if (
      hasMultipleCoaches &&
      currentCoachId &&
      distinctCoaches.some((c) => c.id === currentCoachId)
    ) {
      setSelectedCoachFilter(currentCoachId);
    } else if (!hasMultipleCoaches) {
      setSelectedCoachFilter("ALL");
    }
  }, [hasMultipleCoaches, currentCoachId, distinctCoaches]);

  const activeShifts = useMemo(() => {
    return shifts.filter((s) => {
      if (!s.isActive) return false;
      if (
        hasMultipleCoaches &&
        selectedCoachFilter !== "ALL" &&
        s.coachId !== selectedCoachFilter
      ) {
        return false;
      }
      return true;
    });
  }, [shifts, hasMultipleCoaches, selectedCoachFilter]);

  // Group & deduplicate shifts by dayOfWeek -> unique (startTime, endTime) slots
  const slotsByDay = useMemo(() => {
    const map: Record<number, GroupedSlot[]> = {};
    for (let i = 0; i < 7; i++) map[i] = [];

    for (let day = 0; day < 7; day++) {
      const dayRows = activeShifts.filter((s) => s.dayOfWeek === day);
      const slotMap = new Map<string, GroupedSlot>();

      dayRows.forEach((s) => {
        const key = `${s.startTime}-${s.endTime}`;
        const existing = slotMap.get(key);
        const coachName = s.coach?.name || "";
        if (existing) {
          // Deduplicate same coach repeating exact slot
          if (!coachName || !existing.coachNames.includes(coachName)) {
            existing.count += 1;
            if (coachName) existing.coachNames.push(coachName);
          }
        } else {
          slotMap.set(key, {
            key,
            startTime: s.startTime,
            endTime: s.endTime,
            count: 1,
            coachNames: coachName ? [coachName] : [],
          });
        }
      });

      map[day] = Array.from(slotMap.values()).sort((a, b) =>
        a.startTime.localeCompare(b.startTime)
      );
    }

    return map;
  }, [activeShifts]);

  // Compute accurate weekly hours (deduplicated per unique slot for single coach, or per coach when ALL)
  const { totalWeeklyHours, workingDaysCount } = useMemo(() => {
    let totalMinutes = 0;
    let daysWithWork = 0;

    for (let day = 0; day < 7; day++) {
      const slots = slotsByDay[day] || [];
      if (slots.length > 0) daysWithWork += 1;
      slots.forEach((slot) => {
        totalMinutes += calcShiftMinutes(slot.startTime, slot.endTime);
      });
    }

    return {
      totalWeeklyHours: (totalMinutes / 60).toFixed(1),
      workingDaysCount: daysWithWork,
    };
  }, [slotsByDay]);

  const todaySlots = slotsByDay[todayDay] || [];
  const isShowingAllCoaches = hasMultipleCoaches && selectedCoachFilter === "ALL";

  return (
    <div className="bg-white border border-[#E1E5DF] rounded-2xl overflow-hidden shadow-xs">
      {/* Compact Clickable Header (Collapse / Expand Trigger) */}
      <button
        type="button"
        onClick={() => setExpanded((prev) => !prev)}
        className="w-full px-3.5 py-2.5 flex items-center justify-between gap-2 hover:bg-[#F9FAF8] transition-colors cursor-pointer text-start"
        aria-expanded={expanded}
      >
        <div className="flex items-center gap-2 min-w-0">
          <div className="h-7 w-7 rounded-lg bg-amber-50 border border-amber-200 text-amber-600 flex items-center justify-center shrink-0">
            <Calendar className="w-3.5 h-3.5" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="text-xs font-black text-[#14181F]">
                جدول المناوبات الأسبوعية
              </span>
              {!isLoading && activeShifts.length > 0 && (
                <span className="text-[10px] font-mono font-bold bg-[#F2F4F1] text-[#5B6470] px-1.5 py-0.5 rounded-md">
                  {isShowingAllCoaches
                    ? `${distinctCoaches.length} مدربين`
                    : `${workingDaysCount} أيام · ${totalWeeklyHours} س`}
                </span>
              )}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1 text-[11px] font-bold text-[#5B6470] shrink-0">
          <span>{expanded ? "إخفاء" : "عرض"}</span>
          {expanded ? (
            <ChevronUp className="w-4 h-4 text-[#14181F]" />
          ) : (
            <ChevronDown className="w-4 h-4 text-[#14181F]" />
          )}
        </div>
      </button>

      {/* Always-visible 1-line Today Strip (so coach sees today's shift even when collapsed) */}
      {!isLoading && activeShifts.length > 0 && !expanded && (
        <div className="px-3.5 pb-2.5 pt-0.5 border-t border-[#F2F4F1] flex items-center justify-between gap-2 bg-[#F9FAF8]/70">
          <div className="flex items-center gap-1.5 text-[11px] font-bold text-[#14181F] shrink-0">
            <Clock className="w-3 h-3 text-emerald-700" />
            <span>اليوم ({DAY_NAMES[todayDay]}):</span>
          </div>
          <div className="flex flex-wrap justify-end gap-1">
            {todaySlots.length === 0 ? (
              <span className="text-[11px] text-[#5B6470]">إجازة أسبوعية</span>
            ) : (
              todaySlots.map((slot) => (
                <span
                  key={slot.key}
                  title={
                    slot.coachNames.length > 0
                      ? slot.coachNames.join("، ")
                      : undefined
                  }
                  className="font-mono text-[10px] font-bold bg-[#C6F24E]/25 border border-[#C6F24E] text-[#14181F] px-2 py-0.5 rounded-md"
                >
                  {slot.startTime} - {slot.endTime}
                  {isShowingAllCoaches && slot.count > 1 ? ` (×${slot.count})` : ""}
                </span>
              ))
            )}
          </div>
        </div>
      )}

      {/* Expanded Compact Weekly Timetable */}
      {expanded && (
        <div className="px-3.5 pb-3 pt-2 border-t border-[#E1E5DF] space-y-2.5">
          {isLoading ? (
            <div className="text-center py-3 text-xs text-[#5B6470]">
              جاري تحميل جدول المناوبات...
            </div>
          ) : shifts.length === 0 ? (
            <div className="text-center py-3 text-xs text-[#5B6470] bg-[#F2F4F1] rounded-xl">
              لم يتم تعيين أي مناوبات عمل أسبوعية لك بعد.
            </div>
          ) : (
            <>
              {/* Coach Filter (only appears if viewing multiple coaches as Admin) */}
              {hasMultipleCoaches && (
                <div className="flex items-center gap-2 bg-[#F6F8F5] p-2 rounded-xl border border-[#E1E5DF]">
                  <Users className="w-3.5 h-3.5 text-[#5B6470] shrink-0" />
                  <div className="flex-1 min-w-0">
                    <SearchableSelect
                      value={selectedCoachFilter}
                      onChange={(e) => setSelectedCoachFilter(e.target.value)}
                      className="w-full bg-white border border-[#E1E5DF] rounded-lg px-2.5 py-1 text-[11px] font-bold"
                    >
                      <option value="ALL">
                        جميع المدربين ({distinctCoaches.length} مدربين — مجمّع حسب الفترة)
                      </option>
                      {distinctCoaches.map((c) => (
                        <option key={c.id} value={c.id}>
                          كابتن {c.name}
                        </option>
                      ))}
                    </SearchableSelect>
                  </div>
                </div>
              )}

              {/* Compact 7-Day Horizontal Rows */}
              <div className="divide-y divide-[#F0F2EE] border border-[#E1E5DF] rounded-xl overflow-hidden">
                {DAY_NAMES.map((name, dayIndex) => {
                  const daySlots = slotsByDay[dayIndex] || [];
                  const isToday = dayIndex === todayDay;

                  return (
                    <div
                      key={dayIndex}
                      className={`px-2.5 py-1.5 flex items-center justify-between gap-2 text-xs transition-colors ${
                        isToday
                          ? "bg-[#C6F24E]/15 font-bold"
                          : daySlots.length > 0
                          ? "bg-white"
                          : "bg-[#F9FAF8] opacity-65"
                      }`}
                    >
                      <div className="flex items-center gap-1.5 shrink-0 min-w-[74px]">
                        <span
                          className={`text-[11px] ${
                            isToday ? "font-black text-[#14181F]" : "font-bold text-[#5B6470]"
                          }`}
                        >
                          {name}
                        </span>
                        {isToday && (
                          <Badge variant="lime" className="text-[9px] px-1.5 py-0 leading-tight">
                            اليوم
                          </Badge>
                        )}
                      </div>

                      <div className="flex flex-wrap justify-end gap-1 flex-1 min-w-0">
                        {daySlots.length === 0 ? (
                          <span className="text-[10px] text-[#5B6470]/80 bg-[#F2F4F1] px-2 py-0.5 rounded-md">
                            إجازة
                          </span>
                        ) : (
                          daySlots.map((slot) => (
                            <span
                              key={slot.key}
                              title={
                                slot.coachNames.length > 0
                                  ? `المدربون: ${slot.coachNames.join("، ")}`
                                  : undefined
                              }
                              className={`font-mono text-[10px] px-1.5 py-0.5 rounded-md border whitespace-nowrap ${
                                isToday
                                  ? "bg-white border-[#14181F]/25 text-[#14181F] font-bold"
                                  : "bg-[#F6F8F5] border-[#E1E5DF] text-[#14181F]"
                              }`}
                            >
                              {slot.startTime}–{slot.endTime}
                              {isShowingAllCoaches && slot.count > 1 && (
                                <span className="mr-1 text-[9px] font-sans font-bold text-emerald-800 bg-emerald-100 px-1 rounded">
                                  ×{slot.count}
                                </span>
                              )}
                            </span>
                          ))
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Compact Footer Summary */}
              <div className="flex items-center justify-between text-[10px] text-[#5B6470] px-0.5">
                <span>أيام العمل: {workingDaysCount} / 7 أيام</span>
                <span className="font-mono">
                  {isShowingAllCoaches
                    ? `تغطية الصالة: ${totalWeeklyHours} ساعة/أسبوع`
                    : `إجمالي ساعاتك: ${totalWeeklyHours} ساعة/أسبوع`}
                </span>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}
