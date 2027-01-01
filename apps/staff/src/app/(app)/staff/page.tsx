"use client";

import React, { useEffect, useState, useMemo } from "react";
import {
  Users,
  Plus,
  RefreshCw,
  Search,
  CheckCircle2,
  XCircle,
  Edit2,
  Power,
  Shield,
  ShieldAlert,
  UserCheck,
  DollarSign,
  Mail,
  Phone,
  Lock,
  AlertCircle,
  Clock,
  Calendar,
  Sparkles,
  SlidersHorizontal,
  PowerOff,
  X,
} from "lucide-react";
import { Button, Badge, Dialog, useToast,
  SearchableSelect,
} from "@gym/ui";
import { useTranslation } from "@gym/i18n";
import Link from "next/link";
import { formatMoney } from "../../../lib/money";
import { staffApi, type StaffMember } from "../../../features/staff/api";
import { coachOpsApi } from "../../../features/coach-ops/api";
import { useShift } from "../../../lib/shift-context";
import type {
  StaffRole,
  CreateStaffDto,
  UpdateStaffDto,
  BulkUpdateStaffDto,
} from "@gym/contracts";

export default function StaffManagementPage() {
  const { t, locale } = useTranslation();
  const isRtl = locale === "ar";
  const { toast } = useToast();
  const { currentUser } = useShift();
  const isAdmin =
    currentUser?.role === "GYM_ADMIN" || currentUser?.role === "SUPER_ADMIN";

  const [staffList, setStaffList] = useState<StaffMember[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [roleFilter, setRoleFilter] = useState<string>("ALL");
  const [statusFilter, setStatusFilter] = useState<"ALL" | "ACTIVE" | "INACTIVE">("ALL");

  // Bulk Selection & Bulk Editor State
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [isBulkSubmitting, setIsBulkSubmitting] = useState(false);
  const [isBulkDialogOpen, setIsBulkDialogOpen] = useState(false);
  const [bulkStatusAction, setBulkStatusAction] = useState<"KEEP" | "ACTIVATE" | "DEACTIVATE">("DEACTIVATE");
  const [bulkRoleAction, setBulkRoleAction] = useState<"KEEP" | StaffRole>("KEEP");
  const [bulkSalaryEgp, setBulkSalaryEgp] = useState<string>("");
  const [bulkError, setBulkError] = useState<string | null>(null);

  // Modal State
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [editingStaff, setEditingStaff] = useState<StaffMember | null>(null);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [role, setRole] = useState<StaffRole>("RECEPTION");
  const [baseSalaryEgp, setBaseSalaryEgp] = useState<string>("4000");
  const [password, setPassword] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [modalError, setModalError] = useState<string | null>(null);

  // Weekly Shift Schedule Stamp State
  const [applyShiftStamp, setApplyShiftStamp] = useState(true);
  const [staffShiftStart, setStaffShiftStart] = useState("09:00");
  const [staffShiftEnd, setStaffShiftEnd] = useState("17:00");
  const [staffDayOff, setStaffDayOff] = useState<number>(5); // 5 = Friday off
  const [staffShiftDays, setStaffShiftDays] = useState<number[]>([0, 1, 2, 3, 4, 6]);

  const WEEK_DAYS = [
    { val: 0, label: "الأحد" },
    { val: 1, label: "الاثنين" },
    { val: 2, label: "الثلاثاء" },
    { val: 3, label: "الأربعاء" },
    { val: 4, label: "الخميس" },
    { val: 5, label: "الجمعة" },
    { val: 6, label: "السبت" },
  ];

  const handleDayOffChange = (offDay: number) => {
    setStaffDayOff(offDay);
    if (offDay === -1) {
      setStaffShiftDays([0, 1, 2, 3, 4, 5, 6]);
    } else {
      setStaffShiftDays([0, 1, 2, 3, 4, 5, 6].filter((d) => d !== offDay));
    }
  };

  const fetchStaff = async () => {
    setIsLoading(true);
    try {
      const data = await staffApi.listStaff();
      setStaffList(data);
    } catch (err: any) {
      toast({
        title: "تعذر تحميل قائمة الموظفين",
        description: err?.message || "حدث خطأ أثناء الاتصال بالخادم",
        variant: "error",
      });
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchStaff();
  }, []);

  const openCreateDialog = () => {
    setEditingStaff(null);
    setName("");
    setEmail("");
    setPhone("");
    setRole("RECEPTION");
    setBaseSalaryEgp("4000");
    setPassword("");
    setApplyShiftStamp(true);
    setStaffShiftStart("09:00");
    setStaffShiftEnd("17:00");
    setStaffDayOff(5);
    setStaffShiftDays([0, 1, 2, 3, 4, 6]);
    setModalError(null);
    setIsDialogOpen(true);
  };

  const openEditDialog = (staff: StaffMember) => {
    setEditingStaff(staff);
    setName(staff.name);
    setEmail(staff.email);
    setPhone(staff.phone || "");
    setRole(staff.role);
    setBaseSalaryEgp((staff.baseSalary / 100).toString());
    setPassword("");
    setModalError(null);
    setIsDialogOpen(true);
  };

  const handleSaveStaff = async (e: React.FormEvent) => {
    e.preventDefault();
    setModalError(null);

    if (!name.trim()) {
      setModalError("اسم الموظف مطلوب");
      return;
    }
    if (!editingStaff && !email.trim()) {
      setModalError("البريد الإلكتروني مطلوب");
      return;
    }
    if (!editingStaff && (!password.trim() || password.trim().length < 10)) {
      setModalError("كلمة المرور مطلوبة وتتكون من 10 أحرف على الأقل");
      return;
    }

    const salaryPiasters = Math.round(parseFloat(baseSalaryEgp || "0") * 100);

    setIsSubmitting(true);
    try {
      if (editingStaff) {
        const dto: UpdateStaffDto = {
          name: name.trim(),
          phone: phone.trim() || undefined,
          role,
          baseSalary: salaryPiasters >= 0 ? salaryPiasters : undefined,
          password: password.trim() ? password.trim() : undefined,
        };
        await staffApi.updateStaff(editingStaff.id, dto);
        toast({
          title: t("staffManagement.saveSuccess"),
          description: `تم تحديث بيانات الموظف ${name}`,
          variant: "success",
        });
      } else {
        const dto: CreateStaffDto = {
          name: name.trim(),
          email: email.trim().toLowerCase(),
          phone: phone.trim() || undefined,
          role,
          baseSalary: salaryPiasters >= 0 ? salaryPiasters : 0,
          password: password.trim(),
        };
        const newStaff = await staffApi.createStaff(dto);

        // Apply weekly shift stamp if enabled
        if (applyShiftStamp && staffShiftDays.length > 0) {
          try {
            await coachOpsApi.createWeeklySchedule({
              coachId: newStaff.id,
              daysOfWeek: staffShiftDays,
              startTime: staffShiftStart,
              endTime: staffShiftEnd,
              replaceExisting: true,
            });
          } catch (shiftErr: any) {
            console.warn("Could not apply initial weekly schedule:", shiftErr);
          }
        }

        toast({
          title: t("staffManagement.saveSuccess"),
          description: `تم إنشاء حساب الموظف ${name} وجدولة وردياته الأسبوعية بنجاح`,
          variant: "success",
        });
      }
      setIsDialogOpen(false);
      fetchStaff();
    } catch (err: any) {
      if (err?.code === "LAST_ADMIN" || err?.message?.includes("last admin") || err?.message?.includes("LAST_ADMIN")) {
        setModalError(t("staffManagement.lastAdminError"));
      } else if (err?.code === "EMAIL_EXISTS") {
        setModalError("البريد الإلكتروني مسجل بالفعل لموظف آخر");
      } else {
        setModalError(err?.message || "حدث خطأ أثناء حفظ بيانات الموظف");
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleToggleActive = async (staff: StaffMember) => {
    try {
      const updated = await staffApi.updateStaff(staff.id, {
        isActive: !staff.isActive,
      });
      toast({
        title: updated.isActive ? "تم تفعيل حساب الموظف" : "تم تعطيل حساب الموظف",
        description: `أصبح حساب ${staff.name} ${updated.isActive ? "نشطاً" : "معطلاً"}`,
        variant: "success",
      });
      fetchStaff();
    } catch (err: any) {
      if (err?.code === "LAST_ADMIN" || err?.message?.includes("LAST_ADMIN") || err?.message?.includes("last admin")) {
        toast({
          title: "تعذر تعطيل الحساب",
          description: t("staffManagement.lastAdminError"),
          variant: "error",
        });
      } else {
        toast({
          title: "تعذر تحديث حالة الحساب",
          description: err?.message || "حدث خطأ غير متوقع",
          variant: "error",
        });
      }
    }
  };

  const activeAdminIds = useMemo(() => {
    return staffList
      .filter((s) => s.role === "GYM_ADMIN" && s.isActive)
      .map((s) => s.id);
  }, [staffList]);

  const soleActiveAdminId = activeAdminIds.length === 1 ? activeAdminIds[0] : null;

  const filteredStaff = useMemo(() => {
    return staffList.filter((s) => {
      if (roleFilter !== "ALL" && s.role !== roleFilter) return false;
      if (statusFilter === "ACTIVE" && !s.isActive) return false;
      if (statusFilter === "INACTIVE" && s.isActive) return false;
      if (search.trim()) {
        const q = search.toLowerCase().trim();
        return (
          s.name.toLowerCase().includes(q) ||
          s.email.toLowerCase().includes(q) ||
          (s.phone && s.phone.includes(q))
        );
      }
      return true;
    });
  }, [staffList, roleFilter, statusFilter, search]);

  const selectableFilteredStaff = useMemo(
    () => filteredStaff.filter((s) => s.id !== soleActiveAdminId),
    [filteredStaff, soleActiveAdminId]
  );

  const selectedStaffMembers = useMemo(
    () => staffList.filter((s) => selectedIds.has(s.id)),
    [staffList, selectedIds]
  );

  const allVisibleSelected =
    selectableFilteredStaff.length > 0 &&
    selectableFilteredStaff.every((s) => selectedIds.has(s.id));

  const someVisibleSelected =
    selectableFilteredStaff.some((s) => selectedIds.has(s.id)) && !allVisibleSelected;

  const toggleSelectOne = (id: string) => {
    if (id === soleActiveAdminId) return;
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleSelectAllVisible = () => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (allVisibleSelected) {
        for (const s of selectableFilteredStaff) next.delete(s.id);
      } else {
        for (const s of selectableFilteredStaff) next.add(s.id);
      }
      return next;
    });
  };

  const clearSelection = () => setSelectedIds(new Set());

  const handleQuickBulkStatus = async (isActive: boolean) => {
    const ids = Array.from(selectedIds);
    if (ids.length === 0) return;

    setIsBulkSubmitting(true);
    try {
      const res = await staffApi.bulkUpdateStaff({ ids, isActive });
      toast({
        title: isActive
          ? `تم تفعيل ${res.updatedCount} حساب بنجاح`
          : `تم تعطيل ${res.updatedCount} حساب بنجاح`,
        description: isActive
          ? "أصبحت الحسابات المحددة نشطة ويمكنها تسجيل الدخول."
          : "تم إيقاف الحسابات المحددة عن تسجيل الدخول فوراً.",
        variant: "success",
      });
      clearSelection();
      fetchStaff();
    } catch (err: any) {
      toast({
        title: "تعذر تنفيذ التعديل الجماعي",
        description:
          err?.code === "LAST_ADMIN"
            ? t("staffManagement.lastAdminError")
            : err?.message || "حدث خطأ غير متوقع",
        variant: "error",
      });
    } finally {
      setIsBulkSubmitting(false);
    }
  };

  const openBulkEditorDialog = () => {
    setBulkStatusAction("KEEP");
    setBulkRoleAction("KEEP");
    setBulkSalaryEgp("");
    setBulkError(null);
    setIsBulkDialogOpen(true);
  };

  const handleSubmitBulkEditor = async (e: React.FormEvent) => {
    e.preventDefault();
    setBulkError(null);

    const ids = Array.from(selectedIds);
    if (ids.length === 0) {
      setBulkError("لم يتم تحديد أي موظفين");
      return;
    }

    const dto: BulkUpdateStaffDto = { ids };
    if (bulkStatusAction === "ACTIVATE") dto.isActive = true;
    else if (bulkStatusAction === "DEACTIVATE") dto.isActive = false;

    if (bulkRoleAction !== "KEEP") dto.role = bulkRoleAction;

    if (bulkSalaryEgp.trim() !== "") {
      const parsed = parseFloat(bulkSalaryEgp);
      if (isNaN(parsed) || parsed < 0) {
        setBulkError("يرجى إدخال راتب أساسي صحيح (رقم موجب أو 0)");
        return;
      }
      dto.baseSalary = Math.round(parsed * 100);
    }

    if (
      dto.isActive === undefined &&
      dto.role === undefined &&
      dto.baseSalary === undefined
    ) {
      setBulkError("يرجى اختيار تعديل واحد على الأقل (الحالة أو الدور أو الراتب)");
      return;
    }

    setIsBulkSubmitting(true);
    try {
      const res = await staffApi.bulkUpdateStaff(dto);
      toast({
        title: "تم التعديل الجماعي بنجاح",
        description: `تم تحديث بيانات ${res.updatedCount} موظف في وقت واحد.`,
        variant: "success",
      });
      setIsBulkDialogOpen(false);
      clearSelection();
      fetchStaff();
    } catch (err: any) {
      setBulkError(
        err?.code === "LAST_ADMIN"
          ? t("staffManagement.lastAdminError")
          : err?.message || "حدث خطأ أثناء تنفيذ التعديل الجماعي"
      );
    } finally {
      setIsBulkSubmitting(false);
    }
  };

  if (currentUser && !isAdmin) {
    return (
      <div className="p-8 max-w-lg mx-auto text-center space-y-4 pt-16" dir={isRtl ? "rtl" : "ltr"}>
        <div className="p-8 bg-red-50 border border-red-200 rounded-3xl space-y-3 shadow-sm">
          <AlertCircle className="h-12 w-12 text-red-600 mx-auto" />
          <h2 className="text-lg font-black text-red-900">
            {isRtl ? "غير مصرح بالدخول" : "Unauthorized Access"}
          </h2>
          <p className="text-xs text-red-700 leading-relaxed font-medium">
            {isRtl
              ? "صفحة إدارة حسابات الموظفين والرواتب مخصصة لمدير النادي فقط (GYM_ADMIN / SUPER_ADMIN)."
              : "Staff management and payroll configuration is restricted to administrators."}
          </p>
          <div className="pt-2">
            <Link href="/">
              <Button variant="outline" size="sm" className="text-xs font-bold border-red-300 hover:bg-red-100">
                {isRtl ? "العودة لشاشة الدخول الرئيسية" : "Return to Home"}
              </Button>
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="p-6 md:p-8 space-y-6 max-w-[1400px] mx-auto">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-6 border-b border-[#E1E5DF]">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-2xl md:text-3xl font-black text-[#14181F]">
              {t("staffManagement.title")}
            </h1>
            <Badge variant="lime" className="font-mono text-xs">
              {staffList.length} موظف
            </Badge>
          </div>
          <p className="text-sm text-[#5B6470] mt-1">{t("staffManagement.description")}</p>
        </div>

        <div className="flex items-center gap-3">
          <Button
            variant="outline"
            size="sm"
            onClick={fetchStaff}
            disabled={isLoading}
            className="flex items-center gap-1.5"
          >
            <RefreshCw className={`w-4 h-4 ${isLoading ? "animate-spin" : ""}`} />
            <span>تحديث</span>
          </Button>

          <Button
            variant="lime"
            onClick={openCreateDialog}
            className="font-bold flex items-center gap-2"
          >
            <Plus className="w-4 h-4" />
            <span>{t("staffManagement.createStaff")}</span>
          </Button>
        </div>
      </div>

      {/* Filter Bar */}
      <div className="flex flex-col sm:flex-row items-center justify-between gap-3">
        <div className="relative w-full sm:w-80">
          <Search className="w-4 h-4 absolute top-1/2 -translate-y-1/2 start-3 text-[#5B6470]" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="بحث بالاسم أو البريد أو الهاتف..."
            className="w-full h-10 ps-9 pe-3 text-xs bg-white border border-[#E1E5DF] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#C6F24E]"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
          <SearchableSelect
            value={statusFilter}
            onValueChange={(val) => setStatusFilter(val as "ALL" | "ACTIVE" | "INACTIVE")}
            options={[
              { value: "ALL", label: `كل الحالات (${staffList.length})` },
              {
                value: "ACTIVE",
                label: `نشط فقط (${staffList.filter((s) => s.isActive).length})`,
              },
              {
                value: "INACTIVE",
                label: `معطل فقط (${staffList.filter((s) => !s.isActive).length})`,
              },
            ]}
            className="h-10 px-3 text-xs bg-white border border-[#E1E5DF] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#C6F24E]"
          />

          <SearchableSelect
            value={roleFilter}
            onChange={(e) => setRoleFilter(e.target.value)}
            className="h-10 px-3 text-xs bg-white border border-[#E1E5DF] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#C6F24E]"
          >
            <option value="ALL">كل الأدوار الوظيفية</option>
            <option value="GYM_ADMIN">{t("staffManagement.roles.GYM_ADMIN")}</option>
            <option value="RECEPTION">{t("staffManagement.roles.RECEPTION")}</option>
            <option value="COACH">{t("staffManagement.roles.COACH")}</option>
            <option value="BAR_CASHIER">{t("staffManagement.roles.BAR_CASHIER")}</option>
          </SearchableSelect>
        </div>
      </div>

      {/* Bulk Action Bar */}
      {selectedIds.size > 0 && (
        <div className="p-3.5 bg-[#14181F] text-white rounded-2xl shadow-md flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-[#C6F24E] text-[#14181F] flex items-center justify-center font-black text-xs font-mono">
              {selectedIds.size}
            </div>
            <div>
              <p className="text-xs font-black">
                تم تحديد {selectedIds.size} موظف للتعديل الجماعي
              </p>
              <p className="text-[11px] text-gray-300">
                يمكنك تعطيل أو تفعيل الحسابات المحددة فوراً أو فتح المحرر الجماعي لتعديل الدور والراتب
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => handleQuickBulkStatus(false)}
              disabled={isBulkSubmitting}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold bg-red-600 hover:bg-red-700 text-white transition-colors disabled:opacity-60"
            >
              <PowerOff className="w-3.5 h-3.5" />
              <span>تعطيل المحدد ({selectedIds.size})</span>
            </button>

            <button
              type="button"
              onClick={() => handleQuickBulkStatus(true)}
              disabled={isBulkSubmitting}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white transition-colors disabled:opacity-60"
            >
              <Power className="w-3.5 h-3.5" />
              <span>تفعيل المحدد</span>
            </button>

            <button
              type="button"
              onClick={openBulkEditorDialog}
              disabled={isBulkSubmitting}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold bg-[#C6F24E] hover:bg-[#b8e442] text-[#14181F] transition-colors disabled:opacity-60"
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              <span>محرر جماعي (Bulk Editor)</span>
            </button>

            <button
              type="button"
              onClick={clearSelection}
              disabled={isBulkSubmitting}
              className="inline-flex items-center gap-1 px-2.5 py-2 rounded-xl text-xs font-bold bg-white/10 hover:bg-white/20 text-gray-200 transition-colors"
              title="إلغاء التحديد"
            >
              <X className="w-3.5 h-3.5" />
              <span>إلغاء</span>
            </button>
          </div>
        </div>
      )}

      {/* Staff Table */}
      <div className="bg-white border border-[#E1E5DF] rounded-2xl overflow-hidden shadow-xs">
        <div className="overflow-x-auto">
          <table className="w-full text-start text-xs border-collapse">
            <thead className="bg-[#F6F8F5] border-b border-[#E1E5DF] text-[#5B6470] font-bold">
              <tr>
                <th className="p-3.5 text-center w-11">
                  <input
                    type="checkbox"
                    aria-label="تحديد جميع الموظفين المعروضين"
                    checked={allVisibleSelected}
                    ref={(el) => {
                      if (el) el.indeterminate = someVisibleSelected;
                    }}
                    onChange={toggleSelectAllVisible}
                    disabled={selectableFilteredStaff.length === 0}
                    className="w-4 h-4 rounded accent-[#14181F] cursor-pointer disabled:opacity-40"
                  />
                </th>
                <th className="p-3.5 text-start">{t("staffManagement.name")}</th>
                <th className="p-3.5 text-start">{t("staffManagement.email")}</th>
                <th className="p-3.5 text-start">{t("staffManagement.role")}</th>
                <th className="p-3.5 text-start">{t("staffManagement.baseSalary")}</th>
                <th className="p-3.5 text-start">{t("staffManagement.status")}</th>
                <th className="p-3.5 text-start">{t("staffManagement.lastLogin")}</th>
                <th className="p-3.5 text-center">الإجراءات</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E1E5DF]">
              {isLoading ? (
                <tr>
                  <td colSpan={8} className="py-16 text-center text-[#5B6470]">
                    <RefreshCw className="w-6 h-6 animate-spin mx-auto text-[#4D6B00] mb-2" />
                    <span>جاري تحميل بيانات الموظفين...</span>
                  </td>
                </tr>
              ) : filteredStaff.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-16 text-center text-[#5B6470]">
                    <Users className="w-10 h-10 mx-auto text-[#5B6470]/40 mb-2" />
                    <p className="font-bold text-sm text-[#14181F]">لم يتم العثور على موظفين</p>
                  </td>
                </tr>
              ) : (
                filteredStaff.map((staff) => {
                  const isSoleAdmin = staff.id === soleActiveAdminId;
                  const isSelected = selectedIds.has(staff.id);
                  return (
                  <tr
                    key={staff.id}
                    className={`transition-colors ${
                      isSelected
                        ? "bg-[#C6F24E]/15 hover:bg-[#C6F24E]/20"
                        : !staff.isActive
                        ? "opacity-60 bg-gray-50/50 hover:bg-[#F6F8F5]/60"
                        : "hover:bg-[#F6F8F5]/60"
                    }`}
                  >
                    <td className="p-3.5 text-center">
                      <input
                        type="checkbox"
                        aria-label={`تحديد ${staff.name}`}
                        checked={isSelected}
                        disabled={isSoleAdmin}
                        onChange={() => toggleSelectOne(staff.id)}
                        title={
                          isSoleAdmin
                            ? "حساب المدير الوحيد محمي من التعطيل الجماعي"
                            : "تحديد للتعديل الجماعي"
                        }
                        className="w-4 h-4 rounded accent-[#14181F] cursor-pointer disabled:opacity-30 disabled:cursor-not-allowed"
                      />
                    </td>
                    <td className="p-3.5">
                      <div className="flex items-center gap-2.5">
                        <div className="w-8 h-8 rounded-full bg-[#14181F] text-white font-bold text-xs flex items-center justify-center shrink-0">
                          {staff.name.charAt(0)}
                        </div>
                        <div>
                          <span className="font-bold text-[#14181F] block">{staff.name}</span>
                          {staff.phone && (
                            <span className="text-[11px] text-[#5B6470] font-mono dir-ltr">
                              {staff.phone}
                            </span>
                          )}
                        </div>
                      </div>
                    </td>

                    <td className="p-3.5 font-mono text-[11px] text-[#5B6470]">{staff.email}</td>

                    <td className="p-3.5">
                      <span
                        className={`inline-block px-2 py-0.5 rounded-full font-bold text-[10px] ${
                          staff.role === "GYM_ADMIN"
                            ? "bg-purple-100 text-purple-800"
                            : staff.role === "COACH"
                            ? "bg-amber-100 text-amber-800"
                            : staff.role === "RECEPTION"
                            ? "bg-emerald-100 text-emerald-800"
                            : "bg-blue-100 text-blue-800"
                        }`}
                      >
                        {t(`staffManagement.roles.${staff.role}`)}
                      </span>
                    </td>

                    <td className="p-3.5 font-bold text-[#14181F]">
                      {formatMoney(staff.baseSalary)}
                    </td>

                    <td className="p-3.5">
                      <Badge variant={staff.isActive ? "g" : "default"} className="font-bold text-[11px]">
                        {staff.isActive ? t("staffManagement.active") : t("staffManagement.inactive")}
                      </Badge>
                    </td>

                    <td className="p-3.5 text-[#5B6470] font-mono text-[11px]">
                      {staff.lastLoginAt
                        ? new Date(staff.lastLoginAt).toLocaleDateString("ar-EG")
                        : "لم يدخل بعد"}
                    </td>

                    <td className="p-3.5 text-center">
                      <div className="flex items-center justify-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => openEditDialog(staff)}
                          className="p-1.5 rounded-lg border border-[#E1E5DF] hover:bg-[#F6F8F5] text-[#5B6470] hover:text-[#14181F] transition-colors"
                          title="تعديل الموظف"
                        >
                          <Edit2 className="w-3.5 h-3.5" />
                        </button>

                        <button
                          type="button"
                          onClick={() => handleToggleActive(staff)}
                          className={`p-1.5 rounded-lg border transition-colors ${
                            staff.isActive
                              ? "border-red-200 text-red-600 hover:bg-red-50"
                              : "border-emerald-200 text-emerald-600 hover:bg-emerald-50"
                          }`}
                          title={staff.isActive ? "تعطيل الحساب" : "تفعيل الحساب"}
                        >
                          <Power className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* BULK EDITOR DIALOG */}
      {isBulkDialogOpen && (
        <Dialog
          isOpen={isBulkDialogOpen}
          onClose={() => setIsBulkDialogOpen(false)}
          maxWidth="lg"
          title={
            <div className="flex items-center gap-2">
              <div className="p-2 rounded-xl bg-[#C6F24E]/25 text-[#14181F]">
                <SlidersHorizontal className="w-5 h-5 text-[#4D6B00]" />
              </div>
              <div>
                <h3 className="text-lg font-bold text-[#14181F]">
                  التعديل الجماعي للموظفين ({selectedIds.size} موظف)
                </h3>
              </div>
            </div>
          }
          description="تعديل الحالة أو الدور الوظيفي أو الراتب الأساسي لجميع الحسابات المحددة دفعة واحدة"
          footer={
            <div className="flex items-center justify-end gap-2 w-full">
              <Button
                variant="outline"
                onClick={() => setIsBulkDialogOpen(false)}
                disabled={isBulkSubmitting}
              >
                إلغاء
              </Button>
              <Button
                variant="lime"
                onClick={handleSubmitBulkEditor}
                disabled={isBulkSubmitting}
                className="font-bold"
              >
                {isBulkSubmitting
                  ? "جاري التطبيق..."
                  : `تطبيق على ${selectedIds.size} موظف`}
              </Button>
            </div>
          }
        >
          <form onSubmit={handleSubmitBulkEditor} className="space-y-4 text-xs" dir="rtl">
            {bulkError && (
              <div className="p-3 bg-red-50 border border-red-200 rounded-xl text-red-700 flex items-center gap-2 font-bold">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{bulkError}</span>
              </div>
            )}

            <div className="p-3 bg-[#F6F8F5] border border-[#E1E5DF] rounded-xl space-y-1.5">
              <span className="text-[11px] font-bold text-[#5B6470] block">
                الحسابات المحددة ({selectedStaffMembers.length}):
              </span>
              <div className="flex flex-wrap gap-1.5 max-h-24 overflow-y-auto">
                {selectedStaffMembers.map((m) => (
                  <span
                    key={m.id}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-white border border-[#E1E5DF] text-[11px] font-bold text-[#14181F]"
                  >
                    <span>{m.name}</span>
                    <button
                      type="button"
                      onClick={() => toggleSelectOne(m.id)}
                      className="text-gray-400 hover:text-red-600"
                      title="إزالة من التحديد"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </span>
                ))}
              </div>
            </div>

            <div>
              <label className="font-bold text-[#14181F] block mb-1.5">
                حالة الحسابات
              </label>
              <div className="grid grid-cols-3 gap-2">
                {(
                  [
                    { value: "KEEP", label: "دون تغيير" },
                    { value: "DEACTIVATE", label: "تعطيل الكل" },
                    { value: "ACTIVATE", label: "تفعيل الكل" },
                  ] as const
                ).map((opt) => {
                  const active = bulkStatusAction === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => setBulkStatusAction(opt.value)}
                      className={`py-2 px-3 rounded-xl border text-xs font-bold transition-all ${
                        active
                          ? opt.value === "DEACTIVATE"
                            ? "bg-red-600 text-white border-red-600"
                            : opt.value === "ACTIVATE"
                            ? "bg-emerald-600 text-white border-emerald-600"
                            : "bg-[#14181F] text-[#C6F24E] border-[#14181F]"
                          : "bg-white text-[#5B6470] border-[#E1E5DF] hover:border-[#14181F]"
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="font-bold text-[#14181F] block mb-1">
                  تغيير الدور الوظيفي (اختياري)
                </label>
                <SearchableSelect
                  value={bulkRoleAction}
                  onValueChange={(val) => setBulkRoleAction(val as "KEEP" | StaffRole)}
                  options={[
                    { value: "KEEP", label: "دون تغيير" },
                    { value: "COACH", label: t("staffManagement.roles.COACH") },
                    { value: "RECEPTION", label: t("staffManagement.roles.RECEPTION") },
                    { value: "BAR_CASHIER", label: t("staffManagement.roles.BAR_CASHIER") },
                    { value: "GYM_ADMIN", label: t("staffManagement.roles.GYM_ADMIN") },
                  ]}
                  className="w-full h-10 px-3 bg-white border border-[#E1E5DF] rounded-xl text-xs"
                />
              </div>

              <div>
                <label className="font-bold text-[#14181F] block mb-1">
                  الراتب الأساسي الشهري (ج.م) — اختياري
                </label>
                <input
                  type="number"
                  min="0"
                  step="1"
                  value={bulkSalaryEgp}
                  onChange={(e) => setBulkSalaryEgp(e.target.value)}
                  placeholder="اتركه فارغاً للإبقاء على الحالي"
                  className="w-full h-10 px-3 bg-white border border-[#E1E5DF] rounded-xl text-xs font-bold"
                />
              </div>
            </div>
          </form>
        </Dialog>
      )}

      {/* CREATE / EDIT STAFF DIALOG */}
      {isDialogOpen && (
        <Dialog
          isOpen={isDialogOpen}
          onClose={() => setIsDialogOpen(false)}
          maxWidth="xl"
          title={
            <div className="flex items-center gap-2">
              <div className="p-2 rounded-xl bg-[#C6F24E]/20 text-[#14181F]">
                <Users className="w-5 h-5 text-[#4D6B00]" />
              </div>
              <div>
                <h3 className="text-lg font-bold text-[#14181F]">
                  {editingStaff
                    ? t("staffManagement.editStaff")
                    : t("staffManagement.createStaff")}
                </h3>
              </div>
            </div>
          }
          footer={
            <div className="flex items-center justify-end gap-2 w-full">
              <Button
                variant="outline"
                onClick={() => setIsDialogOpen(false)}
                disabled={isSubmitting}
              >
                إلغاء
              </Button>
              <Button
                variant="lime"
                onClick={handleSaveStaff}
                disabled={isSubmitting}
                className="font-bold"
              >
                {isSubmitting ? "جاري الحفظ..." : "حفظ الموظف"}
              </Button>
            </div>
          }
        >
          <form onSubmit={handleSaveStaff} className="space-y-4 text-xs">
            {modalError && (
              <div className="p-3 bg-red-50 border border-red-200 rounded-xl text-red-700 flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{modalError}</span>
              </div>
            )}

            <div>
              <label className="font-bold text-[#14181F] block mb-1">
                {t("staffManagement.name")} *
              </label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="مثلاً: أحمد محمود"
                className="w-full h-10 px-3 bg-white border border-[#E1E5DF] rounded-xl text-xs"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="font-bold text-[#14181F] block mb-1">
                  {t("staffManagement.email")} *
                </label>
                <input
                  type="email"
                  required
                  disabled={Boolean(editingStaff)}
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="name@example.com"
                  className="w-full h-10 px-3 bg-white border border-[#E1E5DF] rounded-xl text-xs font-mono disabled:opacity-60 disabled:bg-gray-50"
                />
              </div>

              <div>
                <label className="font-bold text-[#14181F] block mb-1">
                  {t("staffManagement.phone")}
                </label>
                <input
                  type="tel"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="01xxxxxxxxx"
                  className="w-full h-10 px-3 bg-white border border-[#E1E5DF] rounded-xl text-xs font-mono"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="font-bold text-[#14181F] block mb-1">
                  {t("staffManagement.role")} *
                </label>
                <SearchableSelect
                  value={role}
                  onChange={(e) => setRole(e.target.value as StaffRole)}
                  className="w-full h-10 px-3 bg-white border border-[#E1E5DF] rounded-xl text-xs"
                >
                  <option value="RECEPTION">{t("staffManagement.roles.RECEPTION")}</option>
                  <option value="COACH">{t("staffManagement.roles.COACH")}</option>
                  <option value="BAR_CASHIER">{t("staffManagement.roles.BAR_CASHIER")}</option>
                  <option value="GYM_ADMIN">{t("staffManagement.roles.GYM_ADMIN")}</option>
                </SearchableSelect>
              </div>

              <div>
                <label className="font-bold text-[#14181F] block mb-1">
                  {t("staffManagement.baseSalary")}
                </label>
                <input
                  type="number"
                  min="0"
                  value={baseSalaryEgp}
                  onChange={(e) => setBaseSalaryEgp(e.target.value)}
                  placeholder="4000"
                  className="w-full h-10 px-3 bg-white border border-[#E1E5DF] rounded-xl text-xs font-bold"
                />
              </div>
            </div>

            <div>
              <label className="font-bold text-[#14181F] block mb-1">
                {t("staffManagement.password")} {!editingStaff && "*"}
              </label>
              <input
                type="password"
                required={!editingStaff}
                minLength={editingStaff ? undefined : 10}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={!editingStaff ? "كلمة المرور (10 أحرف على الأقل)" : t("staffManagement.passwordPlaceholder")}
                className="w-full h-10 px-3 bg-white border border-[#E1E5DF] rounded-xl text-xs font-mono"
              />
            </div>

            {/* WEEKLY SHIFT SCHEDULE STAMP (ON CREATION) */}
            {!editingStaff && (
              <div className="pt-3 border-t border-[#E1E5DF] space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <div className="p-1.5 rounded-lg bg-[#C6F24E]/20 text-[#14181F]">
                      <Clock className="w-4 h-4 text-[#4D6B00]" />
                    </div>
                    <div>
                      <span className="font-bold text-xs text-[#14181F] block">
                        ختم الوردية الأسبوعية السريع (Weekly Shift Stamp)
                      </span>
                      <span className="text-[10px] text-[#5B6470]">
                        تحديد مواعيد العمل وتطبيقها على مدار الأسبوع تلقائياً
                      </span>
                    </div>
                  </div>

                  <label className="flex items-center gap-2 cursor-pointer text-xs font-bold text-[#14181F] bg-[#F4F6F2] hover:bg-[#EAEFE8] px-2.5 py-1.5 rounded-xl border border-[#E1E5DF] transition-colors">
                    <input
                      type="checkbox"
                      checked={applyShiftStamp}
                      onChange={(e) => setApplyShiftStamp(e.target.checked)}
                      className="w-4 h-4 rounded accent-[#C6F24E] cursor-pointer"
                    />
                    <span>تفعيل الجدول الأسبوعي</span>
                  </label>
                </div>

                {applyShiftStamp && (
                  <div className="p-3 bg-[#F9FAF8] border border-[#E1E5DF] rounded-2xl space-y-3">
                    {/* Shift Hour Presets */}
                    <div>
                      <span className="text-[11px] font-bold text-[#5B6470] block mb-1.5">
                        قوالب ساعات الوردية الجاهزة:
                      </span>
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setStaffShiftStart("09:00");
                            setStaffShiftEnd("17:00");
                          }}
                          className={`py-1.5 px-2 rounded-xl border text-[11px] font-bold transition-all ${
                            staffShiftStart === "09:00" && staffShiftEnd === "17:00"
                              ? "bg-[#14181F] text-[#C6F24E] border-[#14181F] shadow-sm"
                              : "bg-white text-[#5B6470] border-[#E1E5DF] hover:bg-gray-50"
                          }`}
                        >
                          صباحي (09:00 - 17:00)
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setStaffShiftStart("14:00");
                            setStaffShiftEnd("22:00");
                          }}
                          className={`py-1.5 px-2 rounded-xl border text-[11px] font-bold transition-all ${
                            staffShiftStart === "14:00" && staffShiftEnd === "22:00"
                              ? "bg-[#14181F] text-[#C6F24E] border-[#14181F] shadow-sm"
                              : "bg-white text-[#5B6470] border-[#E1E5DF] hover:bg-gray-50"
                          }`}
                        >
                          مسائي (14:00 - 22:00)
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setStaffShiftStart("18:00");
                            setStaffShiftEnd("02:00");
                          }}
                          className={`py-1.5 px-2 rounded-xl border text-[11px] font-bold transition-all ${
                            staffShiftStart === "18:00" && staffShiftEnd === "02:00"
                              ? "bg-[#14181F] text-[#C6F24E] border-[#14181F] shadow-sm"
                              : "bg-white text-[#5B6470] border-[#E1E5DF] hover:bg-gray-50"
                          }`}
                        >
                          ليلي (18:00 - 02:00)
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setStaffShiftStart("10:00");
                            setStaffShiftEnd("20:00");
                          }}
                          className={`py-1.5 px-2 rounded-xl border text-[11px] font-bold transition-all ${
                            staffShiftStart === "10:00" && staffShiftEnd === "20:00"
                              ? "bg-[#14181F] text-[#C6F24E] border-[#14181F] shadow-sm"
                              : "bg-white text-[#5B6470] border-[#E1E5DF] hover:bg-gray-50"
                          }`}
                        >
                          يوم كامل (10:00 - 20:00)
                        </button>
                      </div>
                    </div>

                    {/* Custom Times */}
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="text-[11px] font-bold text-[#5B6470] block mb-1">
                          من الساعة (بداية الوردية):
                        </label>
                        <input
                          type="time"
                          value={staffShiftStart}
                          onChange={(e) => setStaffShiftStart(e.target.value)}
                          className="w-full h-9 px-3 bg-white border border-[#E1E5DF] rounded-xl text-xs font-mono"
                        />
                      </div>
                      <div>
                        <label className="text-[11px] font-bold text-[#5B6470] block mb-1">
                          إلى الساعة (نهاية الوردية):
                        </label>
                        <input
                          type="time"
                          value={staffShiftEnd}
                          onChange={(e) => setStaffShiftEnd(e.target.value)}
                          className="w-full h-9 px-3 bg-white border border-[#E1E5DF] rounded-xl text-xs font-mono"
                        />
                      </div>
                    </div>

                    {/* Day Off Dropdown */}
                    <div>
                      <label className="text-[11px] font-bold text-[#5B6470] block mb-1">
                        يوم الإجازة الأسبوعي:
                      </label>
                      <SearchableSelect
                        value={staffDayOff}
                        onChange={(e) => handleDayOffChange(Number(e.target.value))}
                        className="w-full h-9 px-3 bg-white border border-[#E1E5DF] rounded-xl text-xs"
                      >
                        <option value={5}>الجمعة (إجازة الجمعة - يعمل باقي الأسبوع)</option>
                        <option value={6}>السبت (إجازة السبت - يعمل باقي الأسبوع)</option>
                        <option value={0}>الأحد (إجازة الأحد)</option>
                        <option value={1}>الاثنين (إجازة الاثنين)</option>
                        <option value={2}>الثلاثاء (إجازة الثلاثاء)</option>
                        <option value={3}>الأربعاء (إجازة الأربعاء)</option>
                        <option value={4}>الخميس (إجازة الخميس)</option>
                        <option value={-1}>بدون إجازة (يعمل طوال الأسبوع 7 أيام)</option>
                      </SearchableSelect>
                    </div>

                    {/* Days Pills */}
                    <div>
                      <span className="text-[11px] font-bold text-[#5B6470] block mb-1.5">
                        أيام العمل المحددة ({staffShiftDays.length} أيام):
                      </span>
                      <div className="flex flex-wrap gap-1.5">
                        {WEEK_DAYS.map((d) => {
                          const isWorking = staffShiftDays.includes(d.val);
                          return (
                            <button
                              type="button"
                              key={d.val}
                              onClick={() => {
                                if (isWorking) {
                                  setStaffShiftDays(staffShiftDays.filter((x) => x !== d.val));
                                } else {
                                  setStaffShiftDays([...staffShiftDays, d.val].sort());
                                }
                              }}
                              className={`px-3 py-1 rounded-xl text-[11px] font-bold transition-all ${
                                isWorking
                                  ? "bg-[#C6F24E] text-[#14181F] border border-[#a4ce33] shadow-sm"
                                  : "bg-white text-gray-400 border border-dashed border-gray-300 hover:border-gray-400"
                              }`}
                            >
                              {d.label} {isWorking ? "✓" : "×"}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                )}
              </div>
            )}
          </form>
        </Dialog>
      )}
    </div>
  );
}

