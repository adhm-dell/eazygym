"use client";

import { SearchableSelect } from "@gym/ui";
import React, { useState, useEffect, useMemo, useRef, useCallback } from "react";
import Link from "next/link";
import {
  Users,
  Search,
  UserPlus,
  Snowflake,
  ShieldAlert,
  ShieldCheck,
  AlertTriangle,
  ShoppingCart,
  Phone,
  CheckCircle2,
  Clock,
  Edit3,
  Upload,
  X,
} from "lucide-react";
import { formatMoney } from "../../../lib/money";
import { membersApi } from "../../../features/members/api";
import { CreateMemberDialog } from "../../../features/members/components/create-member-dialog";
import { EditMemberDialog } from "../../../features/members/components/edit-member-dialog";
import { BlockMemberDialog } from "../../../features/members/components/block-member-dialog";
import { FreezeDialog } from "../../../features/members/components/freeze-dialog";
import { UnfreezeDialog } from "../../../features/members/components/unfreeze-dialog";
import { LegacyImportPanel } from "../../../features/legacy-import/components/legacy-import-panel";
import { useShift } from "../../../lib/shift-context";
import type { Member, Staff, Subscription } from "@gym/contracts";

export default function MembersListPage() {
  const [members, setMembers] = useState<Member[]>([]);
  const [coaches, setCoaches] = useState<Staff[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [page, setPage] = useState(1);
  const [totalMembers, setTotalMembers] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const loadMoreRef = useRef<HTMLDivElement>(null);
  const PAGE_SIZE = 25;

  // Filters state
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [planKindFilter, setPlanKindFilter] = useState("ALL");
  const [coachFilter, setCoachFilter] = useState("ALL");
  const [expiringInDays, setExpiringInDays] = useState<string>("ALL");
  const [onlyOverdue, setOnlyOverdue] = useState(false);
  const [onlyExpiredUnrenewed, setOnlyExpiredUnrenewed] = useState(false);

  // Modal states
  const { currentUser } = useShift();
  const isAdmin =
    currentUser?.role === "GYM_ADMIN" || currentUser?.role === "SUPER_ADMIN";
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [isImportOpen, setIsImportOpen] = useState(false);
  const [selectedMemberForEdit, setSelectedMemberForEdit] = useState<Member | null>(null);
  const [selectedMemberForBlock, setSelectedMemberForBlock] = useState<Member | null>(null);
  const [selectedSubForFreeze, setSelectedSubForFreeze] = useState<{ sub: Subscription; member: Member } | null>(null);
  const [selectedSubForUnfreeze, setSelectedSubForUnfreeze] = useState<{ sub: Subscription; member: Member } | null>(null);

  // Overview stats across all members
  const [overviewStats, setOverviewStats] = useState({
    total: 0,
    active: 0,
    expired: 0,
    overdue: 0,
    frozen: 0,
    blocked: 0,
  });

  const loadOverviewStats = async () => {
    try {
      const stats = await membersApi.getStats();
      setOverviewStats({
        total: stats.total ?? 0,
        active: stats.active ?? 0,
        expired: stats.expired ?? 0,
        overdue: stats.overdue ?? 0,
        frozen: stats.frozen ?? 0,
        blocked: stats.blocked ?? 0,
      });
    } catch (e) {
      console.error(e);
    }
  };

  const fetchMembers = useCallback(async (targetPage = 1, append = false) => {
    if (append) {
      setIsLoadingMore(true);
    } else {
      setIsLoading(true);
    }
    try {
      const isExpiredFilter =
        onlyExpiredUnrenewed || statusFilter === "EXPIRED" || expiringInDays === "EXPIRED";

      const res = await membersApi.listMembersPage({
        query: searchQuery || undefined,
        status: statusFilter !== "ALL" && statusFilter !== "EXPIRED" ? statusFilter : undefined,
        planKind: planKindFilter !== "ALL" ? planKindFilter : undefined,
        coachId: coachFilter !== "ALL" ? coachFilter : undefined,
        expiringInDays:
          expiringInDays !== "ALL" && expiringInDays !== "EXPIRED"
            ? parseInt(expiringInDays, 10)
            : undefined,
        overdue: onlyOverdue ? true : undefined,
        expiredUnrenewed: isExpiredFilter ? true : undefined,
        page: targetPage,
        limit: PAGE_SIZE,
      });

      setMembers((prev) => {
        if (!append) return res.items;
        const seen = new Set(prev.map((m) => m.id));
        return [...prev, ...res.items.filter((m: Member) => !seen.has(m.id))];
      });
      setPage(res.page);
      setTotalMembers(res.total);
      setHasMore(res.hasMore);
    } catch (err) {
      console.error("Error fetching members:", err);
    } finally {
      setIsLoading(false);
      setIsLoadingMore(false);
    }
  }, [
    searchQuery,
    statusFilter,
    planKindFilter,
    coachFilter,
    expiringInDays,
    onlyOverdue,
    onlyExpiredUnrenewed,
  ]);

  useEffect(() => {
    membersApi.listStaff().then((s) => setCoaches(s.filter((st) => st.role === "COACH")));
    loadOverviewStats();
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => {
      fetchMembers(1, false);
    }, 150);
    return () => clearTimeout(timer);
  }, [fetchMembers]);

  useEffect(() => {
    const el = loadMoreRef.current;
    if (!el || !hasMore || isLoading || isLoadingMore) return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          fetchMembers(page + 1, true);
        }
      },
      { rootMargin: "200px" }
    );

    observer.observe(el);
    return () => observer.disconnect();
  }, [hasMore, isLoading, isLoadingMore, page, fetchMembers]);

  // Overall counters
  const currentFilteredStats = useMemo(() => {
    const total = members.length;
    const active = members.filter((m) => m.derivedStatus === "ACTIVE").length;
    const overdue = members.filter(
      (m) => (m.totalRemainingDebt ?? 0) > 0 || m.derivedStatus === "PAYMENT_OVERDUE"
    ).length;
    const frozen = members.filter((m) => m.derivedStatus === "FROZEN").length;
    const blocked = members.filter((m) => m.isBlocked).length;
    const expired = members.filter(
      (m: any) =>
        m.isExpiredUnrenewed || m.derivedStatus === "EXPIRED" || m.derivedStatus === "PT_EXPIRED"
    ).length;
    return { total, active, overdue, frozen, blocked, expired };
  }, [members]);

  const displayStats = overviewStats.total > 0 ? overviewStats : currentFilteredStats;

  const handleMemberFreezeClick = async (member: Member) => {
    try {
      const subs = await membersApi.getMemberSubscriptions(member.id);
      const active = subs.find((s) => s.status === "ACTIVE" || s.status === "FROZEN");
      if (active) {
        if (active.status === "FROZEN") {
          setSelectedSubForUnfreeze({ sub: active, member });
        } else {
          setSelectedSubForFreeze({ sub: active, member });
        }
      }
    } catch (e) {
      console.error(e);
    }
  };

  return (
    <div className="p-6 md:p-8 space-y-6" dir="rtl">
      {/* Top Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-black text-gray-900 flex items-center gap-2.5">
            <Users className="h-7 w-7 text-[#14181F]" />
            <span>إدارة المشتركين والملفات</span>
          </h1>
          <p className="text-sm text-gray-500 mt-1">
            دليل الأعضاء، تتبع الاشتراكات، تجميد الباقات، وتحصيل المديونيات
          </p>
        </div>

        <div className="flex items-center gap-3">
          {isAdmin && (
            <button
              onClick={() => setIsImportOpen(true)}
              className="px-4 py-2.5 rounded-xl bg-white hover:bg-[#F6F8F5] text-[#14181F] border border-[#E1E5DF] text-sm font-bold shadow-xs transition-all flex items-center gap-2"
            >
              <Upload className="h-4 w-4 text-emerald-700" />
              <span>استيراد من SQL</span>
            </button>
          )}
          <button
            onClick={() => setIsCreateOpen(true)}
            className="px-5 py-2.5 rounded-xl bg-[#C6F24E] hover:bg-[#b5e03f] text-[#14181F] text-sm font-bold shadow-sm transition-all flex items-center gap-2"
          >
            <UserPlus className="h-4 w-4" />
            <span>تسجيل عضو جديد</span>
          </button>
        </div>
      </div>

      {/* KPI Stats Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3.5">
        <div
          onClick={() => {
            setStatusFilter("ALL");
            setOnlyOverdue(false);
            setOnlyExpiredUnrenewed(false);
            setExpiringInDays("ALL");
          }}
          className={`p-4 rounded-2xl border transition-all cursor-pointer ${
            statusFilter === "ALL" && !onlyOverdue && !onlyExpiredUnrenewed && expiringInDays === "ALL"
              ? "bg-[#14181F] text-white border-[#14181F] shadow-md"
              : "bg-white text-gray-800 border-gray-200 hover:border-gray-300"
          }`}
        >
          <span className="text-xs opacity-75 block font-medium">إجمالي المشتركين</span>
          <span className="text-2xl font-black block mt-1">{displayStats.total.toLocaleString("ar-EG")}</span>
        </div>

        <div
          onClick={() => {
            setStatusFilter("ACTIVE");
            setOnlyOverdue(false);
            setOnlyExpiredUnrenewed(false);
            setExpiringInDays("ALL");
          }}
          className={`p-4 rounded-2xl border transition-all cursor-pointer ${
            statusFilter === "ACTIVE" && !onlyOverdue && !onlyExpiredUnrenewed
              ? "bg-emerald-600 text-white border-emerald-600 shadow-md"
              : "bg-white text-gray-800 border-gray-200 hover:border-gray-300"
          }`}
        >
          <span className="text-xs opacity-75 block font-medium">النشطين حالياً</span>
          <span className={`text-2xl font-black block mt-1 ${statusFilter === "ACTIVE" && !onlyOverdue && !onlyExpiredUnrenewed ? "text-white" : "text-emerald-600"}`}>{displayStats.active.toLocaleString("ar-EG")}</span>
        </div>

        <div
          onClick={() => {
            setOnlyExpiredUnrenewed(true);
            setStatusFilter("EXPIRED");
            setOnlyOverdue(false);
            setExpiringInDays("ALL");
          }}
          className={`p-4 rounded-2xl border transition-all cursor-pointer ${
            onlyExpiredUnrenewed || statusFilter === "EXPIRED"
              ? "bg-amber-600 text-white border-amber-600 shadow-md"
              : "bg-white text-gray-800 border-gray-200 hover:border-gray-300"
          }`}
        >
          <span className="text-xs opacity-75 block font-medium">منتهية لم تُجدد</span>
          <span className={`text-2xl font-black block mt-1 ${onlyExpiredUnrenewed || statusFilter === "EXPIRED" ? "text-white" : "text-amber-600"}`}>{displayStats.expired.toLocaleString("ar-EG")}</span>
        </div>

        <div
          onClick={() => {
            setOnlyOverdue(true);
            setStatusFilter("ALL");
            setOnlyExpiredUnrenewed(false);
            setExpiringInDays("ALL");
          }}
          className={`p-4 rounded-2xl border transition-all cursor-pointer ${
            onlyOverdue
              ? "bg-red-600 text-white border-red-600 shadow-md"
              : "bg-white text-gray-800 border-gray-200 hover:border-gray-300"
          }`}
        >
          <span className="text-xs opacity-75 block font-medium">مديونيات مستحقة</span>
          <span className={`text-2xl font-black block mt-1 ${onlyOverdue ? "text-white" : "text-red-600"}`}>{displayStats.overdue.toLocaleString("ar-EG")}</span>
        </div>

        <div
          onClick={() => {
            setStatusFilter("FROZEN");
            setOnlyOverdue(false);
            setOnlyExpiredUnrenewed(false);
            setExpiringInDays("ALL");
          }}
          className={`p-4 rounded-2xl border transition-all cursor-pointer ${
            statusFilter === "FROZEN"
              ? "bg-blue-600 text-white border-blue-600 shadow-md"
              : "bg-white text-gray-800 border-gray-200 hover:border-gray-300"
          }`}
        >
          <span className="text-xs opacity-75 block font-medium">الاشتراكات المجمدة</span>
          <span className={`text-2xl font-black block mt-1 ${statusFilter === "FROZEN" ? "text-white" : "text-blue-600"}`}>{displayStats.frozen.toLocaleString("ar-EG")}</span>
        </div>

        <div
          onClick={() => {
            setStatusFilter("BLOCKED");
            setOnlyOverdue(false);
            setOnlyExpiredUnrenewed(false);
            setExpiringInDays("ALL");
          }}
          className={`p-4 rounded-2xl border transition-all cursor-pointer ${
            statusFilter === "BLOCKED"
              ? "bg-gray-800 text-white border-gray-800 shadow-md"
              : "bg-white text-gray-800 border-gray-200 hover:border-gray-300"
          }`}
        >
          <span className="text-xs opacity-75 block font-medium">المحظورين إدارياً</span>
          <span className={`text-2xl font-black block mt-1 ${statusFilter === "BLOCKED" ? "text-white" : "text-gray-700"}`}>{displayStats.blocked.toLocaleString("ar-EG")}</span>
        </div>
      </div>

      {/* Search and Filters Bar */}
      <div className="bg-white p-4 rounded-2xl border border-gray-200 shadow-sm space-y-3">
        <div className="flex flex-col md:flex-row items-stretch md:items-center gap-3">
          {/* Search Box */}
          <div className="relative flex-1">
            <Search className="absolute right-3.5 top-3 h-4 w-4 text-gray-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="ابحث باسم العضو، كود الباركود، رقم الموبايل..."
              className="w-full pr-10 pl-4 py-2.5 rounded-xl border border-gray-200 text-sm focus:outline-none focus:ring-2 focus:ring-[#C6F24E] focus:border-black bg-gray-50/50"
            />
          </div>

          {/* Plan Kind Filter */}
          <SearchableSelect
            value={planKindFilter}
            onChange={(e) => setPlanKindFilter(e.target.value)}
            className="px-3.5 py-2.5 rounded-xl border border-gray-200 text-sm font-medium focus:outline-none focus:ring-2 focus:ring-[#C6F24E] focus:border-black bg-white"
          >
            <option value="ALL">كل أنواع الباقات</option>
            <option value="GYM">جيم (Floor Access)</option>
            <option value="PT">تدريب خاص (PT)</option>
            <option value="CLASS">حصص جماعية (Classes)</option>
          </SearchableSelect>

          {/* Coach Filter */}
          <SearchableSelect
            value={coachFilter}
            onChange={(e) => setCoachFilter(e.target.value)}
            className="px-3.5 py-2.5 rounded-xl border border-gray-200 text-sm font-medium focus:outline-none focus:ring-2 focus:ring-[#C6F24E] focus:border-black bg-white"
          >
            <option value="ALL">كل المدربين</option>
            {coaches.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </SearchableSelect>

          {/* Expiring In Days Filter */}
          <SearchableSelect
            value={onlyExpiredUnrenewed || statusFilter === "EXPIRED" ? "EXPIRED" : expiringInDays}
            onChange={(e) => {
              const val = e.target.value;
              if (val === "EXPIRED") {
                setOnlyExpiredUnrenewed(true);
                setStatusFilter("EXPIRED");
                setExpiringInDays("ALL");
              } else {
                setOnlyExpiredUnrenewed(false);
                if (statusFilter === "EXPIRED") setStatusFilter("ALL");
                setExpiringInDays(val);
              }
            }}
            className="px-3.5 py-2.5 rounded-xl border border-gray-200 text-sm font-medium focus:outline-none focus:ring-2 focus:ring-[#C6F24E] focus:border-black bg-white"
          >
            <option value="ALL">فترة الانتهاء</option>
            <option value="EXPIRED">اشتراكات منتهية (لم تُجدد)</option>
            <option value="7">ينتهي خلال 7 أيام</option>
            <option value="14">ينتهي خلال 14 يوم</option>
            <option value="30">ينتهي خلال 30 يوم</option>
          </SearchableSelect>

          {/* Quick Filter: منتهية لم تُجدد */}
          <button
            type="button"
            onClick={() => {
              const next = !onlyExpiredUnrenewed && statusFilter !== "EXPIRED";
              setOnlyExpiredUnrenewed(next);
              if (next) {
                setStatusFilter("EXPIRED");
                setOnlyOverdue(false);
                setExpiringInDays("ALL");
              } else {
                setStatusFilter("ALL");
              }
            }}
            className={`px-3.5 py-2.5 rounded-xl text-xs font-bold border transition-colors flex items-center gap-1.5 whitespace-nowrap ${
              onlyExpiredUnrenewed || statusFilter === "EXPIRED"
                ? "bg-amber-50 border-amber-300 text-amber-800 font-black shadow-sm"
                : "border-gray-200 text-gray-600 hover:bg-gray-50"
            }`}
          >
            <Clock className="h-4 w-4 text-amber-500" />
            <span>منتهية لم تُجدد</span>
          </button>

          {/* Overdue shortcut button */}
          <button
            type="button"
            onClick={() => {
              const next = !onlyOverdue;
              setOnlyOverdue(next);
              if (next) {
                setOnlyExpiredUnrenewed(false);
                if (statusFilter === "EXPIRED") setStatusFilter("ALL");
              }
            }}
            className={`px-3.5 py-2.5 rounded-xl text-xs font-bold border transition-colors flex items-center gap-1.5 whitespace-nowrap ${
              onlyOverdue
                ? "bg-red-50 border-red-300 text-red-700 font-black shadow-sm"
                : "border-gray-200 text-gray-600 hover:bg-gray-50"
            }`}
          >
            <AlertTriangle className="h-4 w-4 text-red-500" />
            <span>المتأخرات المالية</span>
          </button>
        </div>
      </div>

      {/* Members Table */}
      <div className="bg-white rounded-2xl border border-gray-200 shadow-sm overflow-hidden">
        {isLoading ? (
          <div className="p-12 text-center text-gray-400">
            <div className="animate-spin h-8 w-8 border-4 border-gray-200 border-t-[#14181F] rounded-full mx-auto mb-3" />
            <p className="text-sm">جاري تحميل قائمة المشتركين...</p>
          </div>
        ) : members.length === 0 ? (
          <div className="p-16 text-center text-gray-500">
            <Users className="h-12 w-12 mx-auto text-gray-300 mb-3" />
            <h3 className="text-base font-bold text-gray-800">لا يوجد أعضاء مطابقين للبحث</h3>
            <p className="text-xs text-gray-400 mt-1">
              جرب تغيير معايير البحث أو الفلاتر، أو قم بتسجيل عضو جديد.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-right text-sm">
              <thead className="bg-gray-50/80 border-b border-gray-200 text-gray-600 font-bold text-xs">
                <tr>
                  <th className="p-4">العضو</th>
                  <th className="p-4">الباقة والمدرب</th>
                  <th className="p-4">حالة الاشتراك والدخول</th>
                  <th className="p-4">المدة / الجلسات</th>
                  <th className="p-4">المحفظة / المديونية</th>
                  <th className="p-4 text-center">الإجراءات السريعة</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {members.map((member) => {
                  const isBlocked = member.isBlocked;
                  const isOverdueMember = (member.totalRemainingDebt ?? 0) > 0 || member.derivedStatus === "PAYMENT_OVERDUE";
                  const status = member.derivedStatus || "NO_SUBSCRIPTION";

                  return (
                    <tr key={member.id} className="hover:bg-gray-50/70 transition-colors">
                      {/* Member Info */}
                      <td className="p-4">
                        <div className="flex items-center gap-3">
                          {member.photoUrl ? (
                            <img
                              src={member.photoUrl}
                              alt={member.name}
                              className="h-10 w-10 rounded-xl object-cover border border-gray-200 shadow-xs shrink-0"
                            />
                          ) : (
                            <div className="h-10 w-10 rounded-xl bg-gray-100 text-gray-700 font-bold flex items-center justify-center shrink-0 border border-gray-200">
                              {member.name.slice(0, 2)}
                            </div>
                          )}
                          <div>
                            <Link
                              href={`/members/${member.id}`}
                              className="font-bold text-gray-900 hover:text-black hover:underline text-sm block"
                            >
                              {member.name}
                            </Link>
                            <div className="flex items-center gap-2 text-xs text-gray-400 mt-0.5">
                              <span className="font-mono bg-gray-100 px-1.5 py-0.5 rounded text-gray-700">
                                {member.code}
                              </span>
                              <span>·</span>
                              <span className="flex items-center gap-1 font-mono">
                                <Phone className="h-3 w-3" />
                                {member.phone}
                              </span>
                            </div>
                          </div>
                        </div>
                      </td>

                      {/* Plan & Coach */}
                      <td className="p-4">
                        {member.activeSubscriptions && member.activeSubscriptions.length > 0 ? (
                          <div className="space-y-2">
                            {member.activeSubscriptions.map((sub: any) => {
                              const isPT = sub.kind === "PT";
                              const isClass = sub.kind === "CLASS";
                              const isFuture = sub.isFutureRenewal || new Date(sub.startDate) > new Date();

                              return (
                                <div key={sub.id} className="text-xs">
                                  <div className="flex items-center gap-1.5 flex-wrap">
                                    <span
                                      className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                                        isPT
                                          ? "bg-purple-100 text-purple-800"
                                          : isClass
                                          ? "bg-emerald-100 text-emerald-800"
                                          : "bg-blue-100 text-blue-800"
                                      }`}
                                    >
                                      {isPT ? "برايفت" : isClass ? "كلاس" : "جيم"}
                                    </span>
                                    <span className="font-semibold text-gray-800">
                                      {sub.planName}
                                    </span>
                                    {isFuture && (
                                      <span className="bg-amber-100 text-amber-800 text-[10px] font-bold px-1.5 py-0.5 rounded">
                                        تجديد مسبق
                                      </span>
                                    )}
                                  </div>
                                  {sub.coachName && (
                                    <span className="text-[10px] text-purple-700 bg-purple-50 px-1.5 py-0.5 rounded inline-block mt-0.5 font-medium">
                                      كابتن: {sub.coachName}
                                    </span>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        ) : member.activePlanName ? (
                          <div>
                            <span className="font-semibold text-gray-800 text-xs block">
                              {member.activePlanName}
                            </span>
                            {member.currentCoachName && (
                              <span className="text-[11px] text-purple-700 bg-purple-50 px-2 py-0.5 rounded-full inline-block mt-1 font-medium">
                                كابتن: {member.currentCoachName}
                              </span>
                            )}
                          </div>
                        ) : (member as any).lastPlanName ? (
                          <div>
                            <span className="font-semibold text-gray-700 text-xs block">
                              آخر باقة: {(member as any).lastPlanName}
                            </span>
                            <div className="flex items-center gap-1.5 mt-0.5">
                              <span className="text-[10px] text-amber-700 bg-amber-50 px-1.5 py-0.5 rounded border border-amber-200 font-medium">
                                منتهية
                              </span>
                              {(member as any).lastEndedAt && (
                                <span className="text-[10px] text-gray-400 font-mono">
                                  انتهت: {new Date((member as any).lastEndedAt).toLocaleDateString("ar-EG")}
                                </span>
                              )}
                            </div>
                          </div>
                        ) : (
                          <span className="text-xs text-gray-400">لا يوجد اشتراك نشط</span>
                        )}
                      </td>

                      {/* Status Badge */}
                      <td className="p-4">
                        {isBlocked ? (
                          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-bold bg-red-100 text-red-800 border border-red-200">
                            <ShieldAlert className="h-3 w-3" />
                            محظور إدارياً
                          </span>
                        ) : status === "ACTIVE" ? (
                          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-bold bg-emerald-100 text-emerald-800 border border-emerald-200">
                            <CheckCircle2 className="h-3 w-3" />
                            نشط
                          </span>
                        ) : status === "FROZEN" ? (
                          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-bold bg-blue-100 text-blue-800 border border-blue-200">
                            <Snowflake className="h-3 w-3" />
                            مجمد
                          </span>
                        ) : isOverdueMember ? (
                          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-bold bg-red-50 text-red-700 border border-red-200">
                            <AlertTriangle className="h-3 w-3" />
                            متأخر عن السداد
                          </span>
                        ) : (member as any).isExpiredUnrenewed || status === "EXPIRED" || status === "PT_EXPIRED" ? (
                          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-bold bg-amber-50 text-amber-800 border border-amber-200">
                            <Clock className="h-3 w-3" />
                            منتهي (لم يُجدد)
                          </span>
                        ) : status === "PENDING_PAYMENT" ? (
                          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-bold bg-amber-100 text-amber-800">
                            بانتظار الدفع
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-medium bg-gray-50 text-gray-500">
                            بدون اشتراك
                          </span>
                        )}
                      </td>

                      {/* Days / Sessions Left */}
                      <td className="p-4 text-xs">
                        {(member as any).isExpiredUnrenewed || status === "EXPIRED" || status === "PT_EXPIRED" ? (
                          <span className="text-amber-700 font-bold text-[11px] bg-amber-50 px-2 py-0.5 rounded-md inline-block border border-amber-200">
                            انتهت الصلاحية
                          </span>
                        ) : member.daysLeft !== undefined && member.daysLeft !== null ? (
                          <div>
                            <span className={`font-bold ${member.daysLeft <= 3 ? "text-amber-600" : "text-gray-800"}`}>
                              {member.daysLeft} يوم متبقي
                            </span>
                            {member.daysLeft <= 3 && (
                              <span className="block text-[10px] text-amber-600">ينتهي قريباً</span>
                            )}
                          </div>
                        ) : (
                          <span className="text-gray-400">—</span>
                        )}
                      </td>

                      {/* Wallet & Debt */}
                      <td className="p-4 text-xs">
                        <div>
                          <span className="text-gray-500 block">
                            المحفظة:{" "}
                            <span className="font-bold text-gray-900">
                              {formatMoney(member.walletBalance ?? 0)}
                            </span>
                          </span>
                          {(member.totalRemainingDebt ?? 0) > 0 && (
                            <span className="font-bold text-red-600 block mt-0.5">
                              متبقي: {formatMoney(member.totalRemainingDebt ?? 0)}
                            </span>
                          )}
                        </div>
                      </td>

                      {/* Actions */}
                      <td className="p-4">
                        <div className="flex items-center justify-center gap-2">
                          <Link
                            href={`/members/${member.id}`}
                            className="px-3 py-1.5 rounded-lg border border-gray-200 text-xs font-bold text-gray-700 hover:bg-gray-100 transition-colors"
                          >
                            عرض الملف
                          </Link>

                          <button
                            type="button"
                            onClick={() => setSelectedMemberForEdit(member)}
                            className="p-1.5 rounded-lg border border-gray-200 text-gray-700 hover:bg-gray-100 transition-colors cursor-pointer"
                            title="تعديل بيانات العضو والباركود"
                          >
                            <Edit3 className="h-4 w-4" />
                          </button>

                          <Link
                            href={`/pos?memberId=${member.id}`}
                            className="p-1.5 rounded-lg border border-gray-200 text-gray-700 hover:bg-[#C6F24E]/30 transition-colors"
                            title="بيع اشتراك أو مشتريات"
                          >
                            <ShoppingCart className="h-4 w-4" />
                          </Link>

                          <button
                            onClick={() => handleMemberFreezeClick(member)}
                            className="p-1.5 rounded-lg border border-gray-200 text-blue-600 hover:bg-blue-50 transition-colors"
                            title="تجميد / إلغاء تجميد"
                          >
                            <Snowflake className="h-4 w-4" />
                          </button>

                          <button
                            onClick={() => setSelectedMemberForBlock(member)}
                            className={`p-1.5 rounded-lg border transition-colors ${
                              isBlocked
                                ? "border-emerald-200 text-emerald-600 hover:bg-emerald-50"
                                : "border-gray-200 text-gray-400 hover:text-red-600 hover:bg-red-50"
                            }`}
                            title={isBlocked ? "فك الحظر" : "حظر العضو"}
                          >
                            {isBlocked ? <ShieldCheck className="h-4 w-4" /> : <ShieldAlert className="h-4 w-4" />}
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            <div ref={loadMoreRef} className="py-4 px-4 flex items-center justify-center border-t border-gray-100 text-xs text-gray-500">
              {isLoadingMore ? (
                <span>جاري تحميل المزيد من الأعضاء...</span>
              ) : hasMore ? (
                <span>تم عرض {members.length} من إجمالي {totalMembers} عضو — مرر للأسفل لتحميل المزيد</span>
              ) : members.length > 0 ? (
                <span>تم عرض كل الأعضاء ({members.length} / {totalMembers || members.length})</span>
              ) : null}
            </div>
          </div>
        )}
      </div>

      {/* Dialogs */}
      <CreateMemberDialog
        isOpen={isCreateOpen}
        onClose={() => setIsCreateOpen(false)}
        onSuccess={() => {
          fetchMembers();
          loadOverviewStats();
        }}
      />

      {selectedMemberForEdit && (
        <EditMemberDialog
          member={selectedMemberForEdit}
          isOpen={true}
          onClose={() => setSelectedMemberForEdit(null)}
          onSuccess={() => {
            fetchMembers();
            loadOverviewStats();
            setSelectedMemberForEdit(null);
          }}
        />
      )}

      {selectedMemberForBlock && (
        <BlockMemberDialog
          member={selectedMemberForBlock}
          isOpen={true}
          onClose={() => setSelectedMemberForBlock(null)}
          onSuccess={() => {
            fetchMembers();
            loadOverviewStats();
            setSelectedMemberForBlock(null);
          }}
        />
      )}

      {selectedSubForFreeze && (
        <FreezeDialog
          subscription={selectedSubForFreeze.sub}
          member={selectedSubForFreeze.member}
          isOpen={true}
          onClose={() => setSelectedSubForFreeze(null)}
          onSuccess={() => {
            fetchMembers();
            loadOverviewStats();
            setSelectedSubForFreeze(null);
          }}
        />
      )}

      {selectedSubForUnfreeze && (
        <UnfreezeDialog
          subscription={selectedSubForUnfreeze.sub}
          member={selectedSubForUnfreeze.member}
          isOpen={true}
          onClose={() => setSelectedSubForUnfreeze(null)}
          onSuccess={() => {
            fetchMembers();
            loadOverviewStats();
            setSelectedSubForUnfreeze(null);
          }}
        />
      )}

      {isImportOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-4"
          dir="rtl"
        >
          <div className="bg-white rounded-3xl border border-[#E1E5DF] shadow-2xl w-full max-w-5xl max-h-[92vh] flex flex-col overflow-hidden">
            <div className="px-6 py-4 border-b border-[#E1E5DF] flex items-center justify-between bg-[#F6F8F5]">
              <div className="flex items-center gap-2.5">
                <div className="p-2 rounded-xl bg-[#14181F] text-[#C6F24E]">
                  <Upload className="w-5 h-5" />
                </div>
                <div>
                  <h2 className="text-base font-black text-[#14181F]">
                    استيراد بيانات النظام القديم (Gym_db.sql)
                  </h2>
                  <p className="text-xs text-[#5B6470]">
                    رفع ملف SQL لترحيل الأعضاء، حساباتهم، الباقات، الكباتن، الاشتراكات الحالية، والمديونيات تلقائياً
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsImportOpen(false)}
                className="p-2 rounded-xl hover:bg-gray-200 text-gray-600 transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-6 overflow-y-auto">
              <LegacyImportPanel
                compact
                onSuccess={() => {
                  fetchMembers(1, false);
                  loadOverviewStats();
                }}
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
