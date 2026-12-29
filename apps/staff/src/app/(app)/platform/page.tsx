"use client";

import React, { useEffect, useState, useMemo } from "react";
import {
  Globe,
  Plus,
  RefreshCw,
  Building2,
  Users,
  CreditCard,
  Power,
  ShieldAlert,
  Calendar,
  UserCheck,
  AlertCircle,
  Sparkles,
  Phone,
  MessageCircle,
  ExternalLink,
  Edit3,
  Trash2,
  Search,
  Clock,
  CheckCircle2,
  TrendingUp,
  Layers,
  Inbox,
  Settings,
  Save,
} from "lucide-react";
import Link from "next/link";
import { Button, Badge, Dialog, useToast, SearchableSelect } from "@gym/ui";
import {
  platformApi,
  type PlatformOverview,
  type PlatformGym,
  type PlatformSaasPlan,
  type PlatformLead,
  type CreateGymDto,
} from "../../../features/platform/api";
import { useShift } from "../../../lib/shift-context";

type PlatformTab = "gyms" | "plans" | "leads" | "config";
type GymFilter = "ALL" | "ACTIVE" | "EXPIRING_SOON" | "EXPIRED" | "SUSPENDED";

function formatEgp(piasters: number): string {
  return `${(piasters / 100).toLocaleString("en-US", {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  })} ج.م`;
}

function toDateInputValue(iso: string | null | undefined): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toISOString().slice(0, 10);
}

export default function PlatformAdminPage() {
  const { toast } = useToast();
  const { currentUser } = useShift();

  const [activeTab, setActiveTab] = useState<PlatformTab>("gyms");
  const [overview, setOverview] = useState<PlatformOverview | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  // Filters on Gyms tab
  const [gymSearch, setGymSearch] = useState("");
  const [gymFilter, setGymFilter] = useState<GymFilter>("ALL");

  // Create Gym Modal
  const [isCreateGymOpen, setIsCreateGymOpen] = useState(false);
  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [timezone, setTimezone] = useState("Africa/Cairo");
  const [gymPlanId, setGymPlanId] = useState("");
  const [gymExpiresAt, setGymExpiresAt] = useState("");
  const [gymOwnerPhone, setGymOwnerPhone] = useState("");
  const [gymSubNotes, setGymSubNotes] = useState("");
  const [adminName, setAdminName] = useState("");
  const [adminEmail, setAdminEmail] = useState("");
  const [adminPassword, setAdminPassword] = useState("");
  const [isSubmittingGym, setIsSubmittingGym] = useState(false);
  const [gymModalError, setGymModalError] = useState<string | null>(null);

  // Manage Gym Subscription & Expiry Modal
  const [editingGym, setEditingGym] = useState<PlatformGym | null>(null);
  const [editGymPlanId, setEditGymPlanId] = useState("");
  const [editGymExpiresAt, setEditGymExpiresAt] = useState("");
  const [editGymOwnerPhone, setEditGymOwnerPhone] = useState("");
  const [editGymNotes, setEditGymNotes] = useState("");
  const [editGymActive, setEditGymActive] = useState(true);
  const [savingGymSub, setSavingGymSub] = useState(false);

  // Create / Edit SaaS Plan Modal
  const [planModalOpen, setPlanModalOpen] = useState(false);
  const [editingPlan, setEditingPlan] = useState<PlatformSaasPlan | null>(null);
  const [pName, setPName] = useState("");
  const [pSlug, setPSlug] = useState("");
  const [pTagline, setPTagline] = useState("");
  const [pDescription, setPDescription] = useState("");
  const [pPriceEgp, setPPriceEgp] = useState<number>(990);
  const [pDurationDays, setPDurationDays] = useState<number>(30);
  const [pMaxMembers, setPMaxMembers] = useState<string>("");
  const [pMaxStaff, setPMaxStaff] = useState<string>("");
  const [pFeaturesText, setPFeaturesText] = useState("");
  const [pIsPopular, setPIsPopular] = useState(false);
  const [pAllowSelfSignup, setPAllowSelfSignup] = useState(true);
  const [pIsActive, setPIsActive] = useState(true);
  const [pSortOrder, setPSortOrder] = useState<number>(1);
  const [savingPlan, setSavingPlan] = useState(false);

  // Landing Config Form State
  const [cfgBrandName, setCfgBrandName] = useState("EazyGym");
  const [cfgPhone, setCfgPhone] = useState("");
  const [cfgWhatsapp, setCfgWhatsapp] = useState("");
  const [cfgEmail, setCfgEmail] = useState("");
  const [cfgHeroTitle, setCfgHeroTitle] = useState("");
  const [cfgHeroSubtitle, setCfgHeroSubtitle] = useState("");
  const [savingConfig, setSavingConfig] = useState(false);

  const fetchOverview = async () => {
    setIsLoading(true);
    try {
      const data = await platformApi.getOverview();
      setOverview(data);
      if (data.config) {
        setCfgBrandName(data.config.brandName || "EazyGym");
        setCfgPhone(data.config.supportPhone || "");
        setCfgWhatsapp(data.config.supportWhatsapp || "");
        setCfgEmail(data.config.supportEmail || "");
        setCfgHeroTitle(data.config.heroTitle || "");
        setCfgHeroSubtitle(data.config.heroSubtitle || "");
      }
    } catch (err: any) {
      toast({
        title: "تعذر تحميل بيانات المنصة",
        description: err?.message || "حدث خطأ أثناء الاتصال بالخادم",
        variant: "error",
      });
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchOverview();
  }, []);

  const gyms = overview?.gyms || [];
  const plans = overview?.plans || [];
  const leads = overview?.leads || [];
  const kpis = overview?.kpis;

  const attentionGyms = useMemo(
    () =>
      gyms.filter(
        (g) =>
          g.subscriptionState === "EXPIRED" ||
          g.subscriptionState === "EXPIRING_SOON"
      ),
    [gyms]
  );

  const filteredGyms = useMemo(() => {
    const q = gymSearch.trim().toLowerCase();
    return gyms.filter((g) => {
      if (gymFilter === "ACTIVE" && g.subscriptionState !== "ACTIVE" && g.subscriptionState !== "UNASSIGNED") {
        return false;
      }
      if (gymFilter === "EXPIRING_SOON" && g.subscriptionState !== "EXPIRING_SOON") {
        return false;
      }
      if (gymFilter === "EXPIRED" && g.subscriptionState !== "EXPIRED") {
        return false;
      }
      if (gymFilter === "SUSPENDED" && g.subscriptionState !== "SUSPENDED") {
        return false;
      }
      if (!q) return true;
      return (
        g.name.toLowerCase().includes(q) ||
        g.slug.toLowerCase().includes(q) ||
        (g.adminEmail || "").toLowerCase().includes(q) ||
        (g.ownerPhone || "").includes(q) ||
        (g.saasPlan?.name || "").toLowerCase().includes(q)
      );
    });
  }, [gyms, gymSearch, gymFilter]);

  const handleToggleGymStatus = async (gym: PlatformGym) => {
    try {
      await platformApi.toggleGymStatus(gym.id, !gym.isActive);
      toast({
        title: !gym.isActive ? "تم تفعيل الجيم" : "تم تعطيل الجيم",
        description: `فرع ${gym.name} أصبح الآن ${!gym.isActive ? "نشطاً" : "معطلاً"}`,
        variant: "success",
      });
      fetchOverview();
    } catch (err: any) {
      toast({
        title: "تعذر تغيير حالة الفرع",
        description: err?.message || "حدث خطأ أثناء حفظ التغيير",
        variant: "error",
      });
    }
  };

  const openManageGymModal = (g: PlatformGym) => {
    setEditingGym(g);
    setEditGymPlanId(g.saasPlanId || "");
    setEditGymExpiresAt(toDateInputValue(g.subscriptionExpiresAt));
    setEditGymOwnerPhone(g.ownerPhone || "");
    setEditGymNotes(g.subscriptionNotes || "");
    setEditGymActive(g.isActive);
  };

  const handleSaveGymSubscription = async (extendDays?: number) => {
    if (!editingGym) return;
    setSavingGymSub(true);
    try {
      await platformApi.updateGymSubscription(editingGym.id, {
        saasPlanId: editGymPlanId || null,
        ...(extendDays
          ? { extendDays }
          : { subscriptionExpiresAt: editGymExpiresAt || null }),
        ownerPhone: editGymOwnerPhone.trim() || null,
        subscriptionNotes: editGymNotes.trim() || null,
        isActive: extendDays ? true : editGymActive,
      });
      toast({
        title: extendDays
          ? `تم تمديد اشتراك ${editingGym.name} (+${extendDays} يوم)`
          : "تم تحديث باقة وتاريخ انتهاء الجيم بنجاح",
        variant: "success",
      });
      setEditingGym(null);
      await fetchOverview();
    } catch (err: any) {
      toast({
        title: "تعذر تحديث الاشتراك",
        description: err?.message || "حدث خطأ",
        variant: "error",
      });
    } finally {
      setSavingGymSub(false);
    }
  };

  const handleCreateGym = async (e: React.FormEvent) => {
    e.preventDefault();
    setGymModalError(null);

    if (!name.trim() || !slug.trim() || !adminName.trim() || !adminEmail.trim()) {
      setGymModalError("جميع الحقول الإلزامية مطلوبة");
      return;
    }
    if (!adminPassword.trim() || adminPassword.trim().length < 10) {
      setGymModalError("كلمة مرور مسؤول الفرع يجب أن تتكون من 10 أحرف على الأقل");
      return;
    }

    setIsSubmittingGym(true);
    try {
      const dto: CreateGymDto = {
        name: name.trim(),
        slug: slug.trim().toLowerCase(),
        timezone,
        saasPlanId: gymPlanId || null,
        subscriptionExpiresAt: gymExpiresAt || null,
        ownerPhone: gymOwnerPhone.trim() || null,
        subscriptionNotes: gymSubNotes.trim() || null,
        admin: {
          name: adminName.trim(),
          email: adminEmail.trim().toLowerCase(),
          password: adminPassword.trim(),
        },
      };

      await platformApi.createGym(dto);
      toast({
        title: "تم إنشاء الجيم بنجاح 🎉",
        description: `تم إنشاء فرع ${name} وربطه بالباقة وحساب المدير.`,
        variant: "success",
      });
      setIsCreateGymOpen(false);
      setName("");
      setSlug("");
      setGymPlanId("");
      setGymExpiresAt("");
      setGymOwnerPhone("");
      setGymSubNotes("");
      setAdminName("");
      setAdminEmail("");
      setAdminPassword("");
      await fetchOverview();
    } catch (err: any) {
      if (err?.code === "SLUG_EXISTS") {
        setGymModalError("المعرف المختصر (Slug) مستخدم بالفعل لنادٍ آخر");
      } else if (err?.code === "EMAIL_EXISTS") {
        setGymModalError("البريد الإلكتروني للمسؤول مسجل بالفعل");
      } else {
        setGymModalError(err?.message || "حدث خطأ أثناء إنشاء الفرع");
      }
    } finally {
      setIsSubmittingGym(false);
    }
  };

  const openCreatePlanModal = () => {
    setEditingPlan(null);
    setPName("");
    setPSlug("");
    setPTagline("");
    setPDescription("");
    setPPriceEgp(990);
    setPDurationDays(30);
    setPMaxMembers("");
    setPMaxStaff("");
    setPFeaturesText(
      "إدارة الاستقبال ومسح الباركود\nبوابة الكباتن والروتيشن والعمولات\nبوابة الأعضاء وخطط الذكاء الاصطناعي"
    );
    setPIsPopular(false);
    setPAllowSelfSignup(true);
    setPIsActive(true);
    setPSortOrder(plans.length + 1);
    setPlanModalOpen(true);
  };

  const openEditPlanModal = (p: PlatformSaasPlan) => {
    setEditingPlan(p);
    setPName(p.name);
    setPSlug(p.slug);
    setPTagline(p.tagline || "");
    setPDescription(p.description || "");
    setPPriceEgp(Math.round(p.price) / 100);
    setPDurationDays(p.durationDays);
    setPMaxMembers(p.maxMembers != null ? String(p.maxMembers) : "");
    setPMaxStaff(p.maxStaff != null ? String(p.maxStaff) : "");
    setPFeaturesText((p.features || []).join("\n"));
    setPIsPopular(p.isPopular);
    setPAllowSelfSignup(p.allowSelfSignup);
    setPIsActive(p.isActive);
    setPSortOrder(p.sortOrder);
    setPlanModalOpen(true);
  };

  const handleSavePlan = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pName.trim() || !pSlug.trim()) {
      toast({ title: "يرجى إدخال اسم ومعرف الباقة", variant: "error" });
      return;
    }

    const features = pFeaturesText
      .split("\n")
      .map((l) => l.trim())
      .filter(Boolean);

    const payload = {
      name: pName.trim(),
      slug: pSlug.trim().toLowerCase(),
      tagline: pTagline.trim() || null,
      description: pDescription.trim() || null,
      price: Math.round((Number(pPriceEgp) || 0) * 100),
      durationDays: Math.max(1, Number(pDurationDays) || 30),
      maxMembers: pMaxMembers.trim() ? Number(pMaxMembers) : null,
      maxStaff: pMaxStaff.trim() ? Number(pMaxStaff) : null,
      features,
      isPopular: pIsPopular,
      allowSelfSignup: pAllowSelfSignup,
      isActive: pIsActive,
      sortOrder: Number(pSortOrder) || 0,
    };

    setSavingPlan(true);
    try {
      if (editingPlan) {
        await platformApi.updatePlan(editingPlan.id, payload);
        toast({ title: "تم تحديث الباقة بنجاح", variant: "success" });
      } else {
        await platformApi.createPlan(payload);
        toast({ title: "تم إنشاء الباقة بنجاح", variant: "success" });
      }
      setPlanModalOpen(false);
      await fetchOverview();
    } catch (err: any) {
      toast({
        title: "تعذر حفظ الباقة",
        description: err?.message || "يرجى مراجعة الحقول المدخلة",
        variant: "error",
      });
    } finally {
      setSavingPlan(false);
    }
  };

  const handleDeletePlan = async (p: PlatformSaasPlan) => {
    if (!confirm(`هل أنت متأكد من حذف باقة "${p.name}"؟`)) return;
    try {
      await platformApi.deletePlan(p.id);
      toast({ title: "تم حذف الباقة", variant: "success" });
      await fetchOverview();
    } catch (err: any) {
      toast({
        title: "تعذر حذف الباقة",
        description: err?.message || "حدث خطأ",
        variant: "error",
      });
    }
  };

  const handleUpdateLeadStatus = async (
    lead: PlatformLead,
    status: PlatformLead["status"]
  ) => {
    try {
      await platformApi.updateLead(lead.id, { status });
      toast({ title: "تم تحديث حالة الطلب", variant: "success" });
      await fetchOverview();
    } catch (err: any) {
      toast({ title: "تعذر التحديث", description: err?.message, variant: "error" });
    }
  };

  const handleConvertLeadToGym = (lead: PlatformLead) => {
    setName(lead.gymName);
    setSlug(
      lead.gymName
        .toLowerCase()
        .replace(/[^a-z0-9]/g, "-")
        .replace(/-+/g, "-")
        .replace(/^-|-$/g, "") || `gym-${Date.now().toString().slice(-4)}`
    );
    setGymPlanId(lead.saasPlanId || plans[0]?.id || "");
    setGymOwnerPhone(lead.phone);
    setAdminName(lead.contactName);
    setAdminEmail(lead.email || "");
    setGymSubNotes(lead.notes || "");
    setGymModalError(null);
    setIsCreateGymOpen(true);
  };

  const handleSaveConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingConfig(true);
    try {
      await platformApi.updateConfig({
        brandName: cfgBrandName.trim(),
        supportPhone: cfgPhone.trim(),
        supportWhatsapp: cfgWhatsapp.trim(),
        supportEmail: cfgEmail.trim(),
        heroTitle: cfgHeroTitle.trim(),
        heroSubtitle: cfgHeroSubtitle.trim(),
      });
      toast({
        title: "تم حفظ إعدادات صفحة الهبوط وخدمة العملاء ✓",
        variant: "success",
      });
      await fetchOverview();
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

  // Role check guard (SUPER_ADMIN only)
  const isSuperAdmin = currentUser?.role === "SUPER_ADMIN";
  if (currentUser && !isSuperAdmin) {
    return (
      <div className="p-8 max-w-lg mx-auto text-center space-y-4 pt-16" dir="rtl">
        <div className="p-8 bg-red-50 border border-red-200 rounded-3xl space-y-3 shadow-sm">
          <AlertCircle className="h-12 w-12 text-red-600 mx-auto" />
          <h2 className="text-lg font-black text-red-900">غير مصرح بالدخول</h2>
          <p className="text-xs text-red-700 leading-relaxed font-medium">
            صفحة إدارة المنصة والنوادي مخصصة لمالك المنصة فقط (SUPER_ADMIN).
          </p>
          <div className="pt-2">
            <Link href="/">
              <Button variant="outline" size="sm" className="text-xs font-bold">
                العودة للشاشة الرئيسية
              </Button>
            </Link>
          </div>
        </div>
      </div>
    );
  }

  const renderGymStatusBadge = (g: PlatformGym) => {
    if (g.subscriptionState === "SUSPENDED") {
      return (
        <span className="px-2.5 py-1 rounded-full bg-gray-100 text-gray-700 text-[11px] font-black">
          معطل يدوياً
        </span>
      );
    }
    if (g.subscriptionState === "EXPIRED") {
      return (
        <span className="px-2.5 py-1 rounded-full bg-red-100 text-red-700 text-[11px] font-black">
          منتهي الصلاحية
        </span>
      );
    }
    if (g.subscriptionState === "EXPIRING_SOON") {
      return (
        <span className="px-2.5 py-1 rounded-full bg-amber-100 text-amber-900 text-[11px] font-black">
          ينتهي خلال {g.daysLeft} يوم
        </span>
      );
    }
    if (g.subscriptionState === "UNASSIGNED") {
      return (
        <span className="px-2.5 py-1 rounded-full bg-blue-50 text-blue-700 text-[11px] font-bold">
          نشط (بدون باقة محددة)
        </span>
      );
    }
    return (
      <span className="px-2.5 py-1 rounded-full bg-emerald-100 text-emerald-800 text-[11px] font-black">
        نشط وسارٍ ✓
      </span>
    );
  };

  return (
    <div className="p-5 md:p-8 space-y-6 max-w-[1440px] mx-auto text-start" dir="rtl">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-5 border-b border-[#E1E5DF]">
        <div>
          <div className="flex items-center gap-2 flex-wrap">
            <h1 className="text-2xl md:text-3xl font-black text-[#14181F]">
              إدارة المنصة وباقات الجيمات
            </h1>
            <Badge variant="lime" className="font-mono text-xs">
              SUPER_ADMIN PRO
            </Badge>
          </div>
          <p className="text-xs sm:text-sm text-[#5B6470] mt-1">
            تحكم كامل في الأندية، تواريخ انتهاء الاشتراكات، باقات الـ SaaS، طلبات المبيعات، وصفحة الاشتراك التلقائي
          </p>
        </div>

        <div className="flex items-center gap-2.5 flex-wrap">
          <Link
            href="/landing"
            target="_blank"
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#14181F] hover:bg-black text-[#C6F24E] text-xs font-black transition-colors"
          >
            <Globe className="w-4 h-4" />
            <span>صفحة الهبوط والاشتراك (Landing)</span>
            <ExternalLink className="w-3.5 h-3.5" />
          </Link>

          <Button
            variant="outline"
            size="sm"
            onClick={fetchOverview}
            disabled={isLoading}
            className="flex items-center gap-1.5"
          >
            <RefreshCw className={`w-4 h-4 ${isLoading ? "animate-spin" : ""}`} />
            <span>تحديث</span>
          </Button>

          <Button
            variant="lime"
            onClick={() => {
              setGymModalError(null);
              if (!gymPlanId && plans[0]) setGymPlanId(plans[0].id);
              setIsCreateGymOpen(true);
            }}
            className="font-bold flex items-center gap-1.5"
          >
            <Plus className="w-4 h-4" />
            <span>إنشاء جيم / فرع جديد</span>
          </Button>
        </div>
      </div>

      {/* 6 Informative KPI Cards */}
      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3.5">
        <div className="p-4 bg-[#14181F] text-white rounded-2xl shadow-xs space-y-1">
          <div className="flex items-center justify-between text-[11px] text-white/70">
            <span>الإيراد الشهري (MRR)</span>
            <TrendingUp className="h-4 w-4 text-[#C6F24E]" />
          </div>
          <p className="text-xl font-black font-mono text-[#C6F24E]">
            {formatEgp(kpis?.estimatedMonthlyRevenue || 0)}
          </p>
          <span className="text-[10px] text-white/60 block">
            من باقات الأندية السارية
          </span>
        </div>

        <div className="p-4 bg-white border border-[#E1E5DF] rounded-2xl shadow-xs space-y-1">
          <div className="flex items-center justify-between text-[11px] text-[#5B6470]">
            <span>الأندية النشطة</span>
            <Building2 className="h-4 w-4 text-emerald-600" />
          </div>
          <p className="text-2xl font-black text-emerald-700 font-mono">
            {kpis?.activeGyms ?? 0}
            <span className="text-xs font-semibold text-[#5B6470] ms-1">
              / {kpis?.totalGyms ?? 0}
            </span>
          </p>
          <span className="text-[10px] text-[#5B6470] block">
            {kpis?.suspendedGyms ?? 0} معطل يدوياً
          </span>
        </div>

        <button
          type="button"
          onClick={() => {
            setActiveTab("gyms");
            setGymFilter(
              (kpis?.expiredGyms || 0) > 0 ? "EXPIRED" : "EXPIRING_SOON"
            );
          }}
          className="p-4 bg-white border border-[#E1E5DF] hover:border-amber-400 rounded-2xl shadow-xs space-y-1 text-start cursor-pointer transition-colors"
        >
          <div className="flex items-center justify-between text-[11px] text-[#5B6470]">
            <span>تنتهي قريباً / منتهية</span>
            <Clock className="h-4 w-4 text-amber-600" />
          </div>
          <p className="text-2xl font-black font-mono text-[#14181F]">
            <span className="text-amber-600">{kpis?.expiringSoonGyms ?? 0}</span>
            <span className="text-sm text-[#5B6470] mx-1">/</span>
            <span className="text-red-600">{kpis?.expiredGyms ?? 0}</span>
          </p>
          <span className="text-[10px] text-[#5B6470] block">
            خلال 7 أيام / منتهي الصلاحية
          </span>
        </button>

        <div className="p-4 bg-white border border-[#E1E5DF] rounded-2xl shadow-xs space-y-1">
          <div className="flex items-center justify-between text-[11px] text-[#5B6470]">
            <span>إجمالي الأعضاء</span>
            <Users className="h-4 w-4 text-[#14181F]" />
          </div>
          <p className="text-2xl font-black text-[#14181F] font-mono">
            {(kpis?.totalMembers ?? 0).toLocaleString()}
          </p>
          <span className="text-[10px] text-[#5B6470] block">
            {kpis?.totalActiveSubscriptions ?? 0} اشتراك نشط · {kpis?.totalStaff ?? 0} موظف
          </span>
        </div>

        <button
          type="button"
          onClick={() => setActiveTab("leads")}
          className="p-4 bg-white border border-[#E1E5DF] hover:border-[#14181F] rounded-2xl shadow-xs space-y-1 text-start cursor-pointer transition-colors"
        >
          <div className="flex items-center justify-between text-[11px] text-[#5B6470]">
            <span>طلبات المبيعات الجديدة</span>
            <Inbox className="h-4 w-4 text-blue-600" />
          </div>
          <p className="text-2xl font-black font-mono text-blue-700">
            {kpis?.newLeadsCount ?? 0}
          </p>
          <span className="text-[10px] text-[#5B6470] block">
            إجمالي الطلبات: {kpis?.totalLeadsCount ?? 0}
          </span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab("plans")}
          className="p-4 bg-white border border-[#E1E5DF] hover:border-[#14181F] rounded-2xl shadow-xs space-y-1 text-start cursor-pointer transition-colors"
        >
          <div className="flex items-center justify-between text-[11px] text-[#5B6470]">
            <span>باقات المنصة</span>
            <Layers className="h-4 w-4 text-purple-600" />
          </div>
          <p className="text-2xl font-black font-mono text-[#14181F]">
            {kpis?.activePlansCount ?? 0}
          </p>
          <span className="text-[10px] text-[#5B6470] block">
            ظاهرة في صفحة الهبوط
          </span>
        </button>
      </div>

      {/* Attention Radar for Expiring / Expired Gyms */}
      {attentionGyms.length > 0 && (
        <div className="p-4 rounded-2xl bg-amber-50 border border-amber-300 space-y-2.5">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <span className="text-xs font-black text-amber-950 flex items-center gap-1.5">
              <ShieldAlert className="h-4 w-4 text-amber-700" />
              <span>
                رادار تجديد الأندية: يوجد {attentionGyms.length} نادي منتهي أو ينتهي خلال 7 أيام
              </span>
            </span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2">
            {attentionGyms.map((g) => (
              <div
                key={g.id}
                className="p-3 rounded-xl bg-white border border-amber-200 flex items-center justify-between gap-2 text-xs"
              >
                <div className="min-w-0">
                  <b className="text-[#14181F] block truncate">{g.name}</b>
                  <span className="text-[11px] text-red-700 font-bold">
                    {g.subscriptionState === "EXPIRED"
                      ? `منتهي منذ ${Math.abs(g.daysLeft || 0)} يوم`
                      : `متبقي ${g.daysLeft} يوم (${g.subscriptionExpiresAt ? new Date(g.subscriptionExpiresAt).toLocaleDateString("ar-EG") : ""})`}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => openManageGymModal(g)}
                  className="px-2.5 py-1.5 rounded-lg bg-[#14181F] hover:bg-black text-[#C6F24E] text-[11px] font-black cursor-pointer shrink-0"
                >
                  تمديد / تجديد
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Navigation Tabs */}
      <div className="flex flex-wrap gap-2 bg-white p-1.5 rounded-2xl border border-[#E1E5DF] shadow-xs">
        {[
          {
            id: "gyms" as const,
            label: "الأندية وتواريخ الانتهاء",
            icon: Building2,
            badge: gyms.length,
          },
          {
            id: "plans" as const,
            label: "باقات المنصة (SaaS Plans)",
            icon: Layers,
            badge: plans.length,
          },
          {
            id: "leads" as const,
            label: "طلبات التواصل والمبيعات",
            icon: Inbox,
            badge: kpis?.newLeadsCount || undefined,
            highlightBadge: Boolean(kpis?.newLeadsCount),
          },
          {
            id: "config" as const,
            label: "إعدادات صفحة الهبوط وخدمة العملاء",
            icon: Settings,
          },
        ].map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`px-4 py-2.5 rounded-xl text-xs font-bold flex items-center gap-2 transition-all cursor-pointer ${
                active
                  ? "bg-[#14181F] text-[#C6F24E] font-black shadow-xs"
                  : "text-[#5B6470] hover:text-[#14181F] hover:bg-[#F6F8F5]"
              }`}
            >
              <Icon className="h-4 w-4" />
              <span>{tab.label}</span>
              {tab.badge !== undefined && (
                <span
                  className={`px-1.5 py-0.5 rounded-full text-[10px] font-mono font-black ${
                    tab.highlightBadge
                      ? "bg-red-600 text-white"
                      : active
                      ? "bg-white/15 text-[#C6F24E]"
                      : "bg-[#F2F4F1] text-[#14181F]"
                  }`}
                >
                  {tab.badge}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* ==================== TAB 1: GYMS & EXPIRY MANAGEMENT ==================== */}
      {activeTab === "gyms" && (
        <div className="space-y-4">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div className="relative flex-1 max-w-md">
              <Search className="h-4 w-4 text-[#5B6470] absolute start-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={gymSearch}
                onChange={(e) => setGymSearch(e.target.value)}
                placeholder="ابحث باسم الجيم، المعرف (Slug)، البريد، رقم الهاتف، أو الباقة..."
                className="w-full h-10 ps-9 pe-3 bg-white border border-[#E1E5DF] rounded-xl text-xs focus:outline-none focus:border-[#14181F]"
              />
            </div>

            <div className="flex items-center gap-1.5 flex-wrap text-xs font-bold">
              {[
                { id: "ALL" as const, label: "الكل" },
                { id: "ACTIVE" as const, label: "نشط" },
                { id: "EXPIRING_SOON" as const, label: "ينتهي قريباً" },
                { id: "EXPIRED" as const, label: "منتهي" },
                { id: "SUSPENDED" as const, label: "معطل" },
              ].map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setGymFilter(f.id)}
                  className={`px-3 py-1.5 rounded-xl border cursor-pointer transition-colors ${
                    gymFilter === f.id
                      ? "bg-[#14181F] text-[#C6F24E] border-[#14181F]"
                      : "bg-white text-[#5B6470] border-[#E1E5DF] hover:border-[#14181F]/40"
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>

          <div className="bg-white border border-[#E1E5DF] rounded-2xl overflow-hidden shadow-xs">
            <div className="overflow-x-auto">
              <table className="w-full text-start text-xs border-collapse">
                <thead className="bg-[#F6F8F5] border-b border-[#E1E5DF] text-[#5B6470] font-bold">
                  <tr>
                    <th className="p-3.5 text-start">الجيم والتواصل</th>
                    <th className="p-3.5 text-start">الباقة الحالية</th>
                    <th className="p-3.5 text-start">تاريخ الانتهاء (Expire Date)</th>
                    <th className="p-3.5 text-center">الأعضاء / النشط</th>
                    <th className="p-3.5 text-center">الموظفين</th>
                    <th className="p-3.5 text-center">دخول الشهر</th>
                    <th className="p-3.5 text-start">الحالة</th>
                    <th className="p-3.5 text-center">الإجراءات</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E1E5DF]">
                  {isLoading ? (
                    <tr>
                      <td colSpan={8} className="py-16 text-center text-[#5B6470]">
                        <RefreshCw className="w-6 h-6 animate-spin mx-auto text-[#4D6B00] mb-2" />
                        <span>جاري تحميل فروع المنصة...</span>
                      </td>
                    </tr>
                  ) : filteredGyms.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="py-16 text-center text-[#5B6470]">
                        <Building2 className="w-10 h-10 mx-auto text-[#5B6470]/40 mb-2" />
                        <p className="font-bold text-sm text-[#14181F]">
                          لا توجد فروع مطابقة للبحث
                        </p>
                      </td>
                    </tr>
                  ) : (
                    filteredGyms.map((g) => (
                      <tr
                        key={g.id}
                        className={`hover:bg-[#F6F8F5]/60 transition-colors ${
                          !g.isActive ? "opacity-70 bg-gray-50/50" : ""
                        }`}
                      >
                        <td className="p-3.5">
                          <b className="text-sm font-black text-[#14181F] block">
                            {g.name}
                          </b>
                          <div className="flex items-center gap-1.5 flex-wrap mt-0.5 text-[10px] text-[#5B6470]">
                            <span className="px-1.5 py-0.5 rounded bg-gray-100 font-mono">
                              {g.slug}
                            </span>
                            {g.adminEmail && (
                              <span className="font-mono">{g.adminEmail}</span>
                            )}
                            {g.ownerPhone && (
                              <span className="font-mono text-[#14181F] font-bold">
                                · {g.ownerPhone}
                              </span>
                            )}
                          </div>
                        </td>

                        <td className="p-3.5">
                          {g.saasPlan ? (
                            <div>
                              <b className="text-xs font-black text-[#14181F] block">
                                {g.saasPlan.name}
                              </b>
                              <span className="text-[10px] text-[#5B6470] font-mono">
                                {formatEgp(g.saasPlan.price)} /{" "}
                                {g.saasPlan.durationDays} يوم
                              </span>
                            </div>
                          ) : (
                            <span className="text-[11px] text-[#5B6470]">
                              غير مرتبط بباقة
                            </span>
                          )}
                        </td>

                        <td className="p-3.5">
                          {g.subscriptionExpiresAt ? (
                            <div>
                              <b className="font-mono text-xs text-[#14181F] block">
                                {new Date(
                                  g.subscriptionExpiresAt
                                ).toLocaleDateString("ar-EG")}
                              </b>
                              <span
                                className={`text-[10px] font-bold ${
                                  g.subscriptionState === "EXPIRED"
                                    ? "text-red-600"
                                    : g.subscriptionState === "EXPIRING_SOON"
                                    ? "text-amber-700"
                                    : "text-emerald-700"
                                }`}
                              >
                                {g.daysLeft !== null
                                  ? g.daysLeft < 0
                                    ? `منتهي منذ ${Math.abs(g.daysLeft)} يوم`
                                    : `متبقي ${g.daysLeft} يوم`
                                  : ""}
                              </span>
                            </div>
                          ) : (
                            <span className="text-[11px] text-[#5B6470]">
                              غير محدد (مفتوح)
                            </span>
                          )}
                        </td>

                        <td className="p-3.5 text-center font-mono">
                          <b className="font-black text-[#14181F]">
                            {g.membersCount}
                          </b>
                          <span className="text-[10px] text-emerald-700 block">
                            {g.activeSubscriptionsCount} سارٍ
                          </span>
                        </td>

                        <td className="p-3.5 text-center font-bold font-mono">
                          {g.staffCount}
                        </td>

                        <td className="p-3.5 text-center font-bold font-mono text-[#14181F]">
                          {g.thisMonthCheckIns}
                        </td>

                        <td className="p-3.5">{renderGymStatusBadge(g)}</td>

                        <td className="p-3.5">
                          <div className="flex items-center justify-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => openManageGymModal(g)}
                              className="px-2.5 py-1.5 text-[11px] font-black rounded-lg bg-[#14181F] hover:bg-black text-[#C6F24E] flex items-center gap-1 cursor-pointer"
                              title="تعديل الباقة وتاريخ الانتهاء"
                            >
                              <Calendar className="w-3.5 h-3.5" />
                              <span>الخطة والتاريخ</span>
                            </button>

                            <button
                              type="button"
                              onClick={() => handleToggleGymStatus(g)}
                              className={`px-2.5 py-1.5 text-[11px] font-bold rounded-lg border transition-colors flex items-center gap-1 cursor-pointer ${
                                g.isActive
                                  ? "border-red-200 text-red-600 hover:bg-red-50"
                                  : "border-emerald-200 text-emerald-600 hover:bg-emerald-50"
                              }`}
                            >
                              <Power className="w-3.5 h-3.5" />
                              <span>{g.isActive ? "تعطيل" : "تفعيل"}</span>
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
      )}

      {/* ==================== TAB 2: SAAS PLANS MANAGEMENT ==================== */}
      {activeTab === "plans" && (
        <div className="space-y-4">
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <div>
              <h2 className="text-lg font-black text-[#14181F]">
                باقات اشتراك الجيمات في المنصة (SaaS Plans)
              </h2>
              <p className="text-xs text-[#5B6470]">
                أي باقة نشطة هنا تظهر تلقائياً في صفحة الهبوط (Landing Page) مع السعر والمدة والمميزات
              </p>
            </div>
            <Button
              variant="lime"
              onClick={openCreatePlanModal}
              className="font-black flex items-center gap-1.5"
            >
              <Plus className="h-4 w-4" />
              <span>إضافة باقة جيمات جديدة</span>
            </Button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {plans.map((p) => (
              <div
                key={p.id}
                className={`rounded-3xl p-5 border-2 flex flex-col justify-between gap-4 transition-all ${
                  p.isPopular
                    ? "bg-[#14181F] text-white border-[#14181F] shadow-md"
                    : "bg-white text-[#14181F] border-[#E1E5DF] shadow-xs"
                } ${!p.isActive ? "opacity-60" : ""}`}
              >
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-1.5 flex-wrap">
                        {p.isPopular && (
                          <span className="px-2 py-0.5 rounded-full bg-[#C6F24E] text-[#14181F] text-[10px] font-black">
                            ⭐ الأكثر طلباً
                          </span>
                        )}
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                            p.isActive
                              ? p.isPopular
                                ? "bg-emerald-500/20 text-emerald-300"
                                : "bg-emerald-50 text-emerald-700"
                              : "bg-red-100 text-red-700"
                          }`}
                        >
                          {p.isActive ? "نشطة بالهبوط" : "مخفية"}
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                            p.isPopular
                              ? "bg-white/10 text-white/80"
                              : "bg-[#F2F4F1] text-[#5B6470]"
                          }`}
                        >
                          {p.allowSelfSignup ? "اشتراك أوتوماتيك" : "مبيعات فقط"}
                        </span>
                      </div>
                      <h3 className="text-base font-black mt-2">{p.name}</h3>
                      {p.tagline && (
                        <p
                          className={`text-[11px] mt-0.5 ${
                            p.isPopular ? "text-white/70" : "text-[#5B6470]"
                          }`}
                        >
                          {p.tagline}
                        </p>
                      )}
                    </div>
                  </div>

                  <div className="flex items-baseline gap-1.5 pt-1">
                    <span
                      className={`text-2xl font-black font-mono ${
                        p.isPopular ? "text-[#C6F24E]" : "text-[#14181F]"
                      }`}
                    >
                      {formatEgp(p.price)}
                    </span>
                    <span
                      className={`text-xs ${
                        p.isPopular ? "text-white/70" : "text-[#5B6470]"
                      }`}
                    >
                      / {p.durationDays} يوم
                    </span>
                  </div>

                  <div
                    className={`flex flex-wrap gap-2 text-[11px] font-bold ${
                      p.isPopular ? "text-white/85" : "text-[#5B6470]"
                    }`}
                  >
                    <span>
                      الأعضاء: {p.maxMembers ? `حتى ${p.maxMembers}` : "غير محدود"}
                    </span>
                    <span>·</span>
                    <span>
                      الموظفين: {p.maxStaff ? `حتى ${p.maxStaff}` : "غير محدود"}
                    </span>
                    <span>·</span>
                    <span>مشتركين: {p.gymsCount} نادي</span>
                  </div>

                  <ul className="space-y-1.5 text-xs pt-2 border-t border-current/10">
                    {p.features.map((f, idx) => (
                      <li key={idx} className="flex items-start gap-1.5">
                        <CheckCircle2
                          className={`h-3.5 w-3.5 shrink-0 mt-0.5 ${
                            p.isPopular ? "text-[#C6F24E]" : "text-emerald-600"
                          }`}
                        />
                        <span>{f}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <div className="flex items-center gap-2 pt-3 border-t border-current/10">
                  <button
                    type="button"
                    onClick={() => openEditPlanModal(p)}
                    className={`flex-1 py-2 rounded-xl text-xs font-black flex items-center justify-center gap-1.5 cursor-pointer ${
                      p.isPopular
                        ? "bg-[#C6F24E] text-[#14181F] hover:bg-[#b5e03e]"
                        : "bg-[#14181F] text-[#C6F24E] hover:bg-black"
                    }`}
                  >
                    <Edit3 className="h-3.5 w-3.5" />
                    <span>تعديل الباقة</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDeletePlan(p)}
                    className={`p-2 rounded-xl border cursor-pointer ${
                      p.isPopular
                        ? "border-white/20 text-red-300 hover:bg-red-500/20"
                        : "border-red-200 text-red-600 hover:bg-red-50"
                    }`}
                    title="حذف الباقة"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* ==================== TAB 3: SALES LEADS & INQUIRIES ==================== */}
      {activeTab === "leads" && (
        <div className="bg-white border border-[#E1E5DF] rounded-2xl overflow-hidden shadow-xs">
          <div className="p-4 border-b border-[#E1E5DF] flex items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-black text-[#14181F]">
                طلبات الاشتراك والتواصل مع خدمة العملاء ({leads.length})
              </h2>
              <p className="text-xs text-[#5B6470]">
                تصل هنا تلقائياً من صفحة الهبوط سواء طلبات مبيعات أو اشتراكات ذاتية
              </p>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-start text-xs border-collapse">
              <thead className="bg-[#F6F8F5] border-b border-[#E1E5DF] text-[#5B6470] font-bold">
                <tr>
                  <th className="p-3.5 text-start">اسم الجيم والمسؤول</th>
                  <th className="p-3.5 text-start">التواصل</th>
                  <th className="p-3.5 text-start">الباقة المطلوبة</th>
                  <th className="p-3.5 text-start">ملاحظات</th>
                  <th className="p-3.5 text-start">الحالة</th>
                  <th className="p-3.5 text-center">إجراء سريع</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E1E5DF]">
                {leads.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-16 text-center text-[#5B6470]">
                      <Inbox className="h-10 w-10 mx-auto text-[#5B6470]/40 mb-2" />
                      <p className="font-bold text-sm text-[#14181F]">
                        لا توجد طلبات تواصل بعد
                      </p>
                    </td>
                  </tr>
                ) : (
                  leads.map((lead) => {
                    const cleanPhone = lead.phone.replace(/[^0-9]/g, "");
                    return (
                      <tr key={lead.id} className="hover:bg-[#F6F8F5]/60">
                        <td className="p-3.5">
                          <b className="text-sm font-black text-[#14181F] block">
                            {lead.gymName}
                          </b>
                          <span className="text-[11px] text-[#5B6470]">
                            {lead.contactName}
                            {lead.city ? ` · ${lead.city}` : ""}
                            {lead.membersEstimate
                              ? ` · (${lead.membersEstimate} عضو)`
                              : ""}
                          </span>
                        </td>
                        <td className="p-3.5 font-mono text-[11px]">
                          <div className="font-bold text-[#14181F]">
                            {lead.phone}
                          </div>
                          {lead.email && (
                            <div className="text-[#5B6470]">{lead.email}</div>
                          )}
                        </td>
                        <td className="p-3.5 font-bold text-[#14181F]">
                          {lead.saasPlanName || "استفسار عام"}
                        </td>
                        <td className="p-3.5 max-w-xs text-[11px] text-[#5B6470]">
                          {lead.notes || "—"}
                        </td>
                        <td className="p-3.5 w-44">
                          <SearchableSelect
                            value={lead.status}
                            onChange={(e) =>
                              handleUpdateLeadStatus(
                                lead,
                                e.target.value as PlatformLead["status"]
                              )
                            }
                            className="w-full h-9 px-2.5 rounded-lg bg-[#F6F8F5] border border-[#E1E5DF] text-xs font-bold"
                          >
                            <option value="NEW">🆕 جديد</option>
                            <option value="CONTACTED">📞 تم التواصل</option>
                            <option value="CONVERTED">✅ تم التفعيل</option>
                            <option value="CLOSED">✖ مغلق</option>
                          </SearchableSelect>
                        </td>
                        <td className="p-3.5">
                          <div className="flex items-center justify-center gap-1.5">
                            <a
                              href={`https://wa.me/${cleanPhone}`}
                              target="_blank"
                              rel="noreferrer"
                              className="p-2 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200"
                              title="تواصل واتساب"
                            >
                              <MessageCircle className="h-3.5 w-3.5" />
                            </a>
                            <a
                              href={`tel:${lead.phone}`}
                              className="p-2 rounded-lg bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200"
                              title="اتصال هاتفي"
                            >
                              <Phone className="h-3.5 w-3.5" />
                            </a>
                            {lead.status !== "CONVERTED" && (
                              <button
                                type="button"
                                onClick={() => handleConvertLeadToGym(lead)}
                                className="px-2.5 py-1.5 rounded-lg bg-[#14181F] hover:bg-black text-[#C6F24E] text-[11px] font-black cursor-pointer"
                              >
                                تحويل لجيم
                              </button>
                            )}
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
      )}

      {/* ==================== TAB 4: LANDING PAGE & CUSTOMER SERVICE CONFIG ==================== */}
      {activeTab === "config" && (
        <form
          onSubmit={handleSaveConfig}
          className="bg-white border border-[#E1E5DF] rounded-2xl p-6 space-y-5 shadow-xs max-w-3xl"
        >
          <div className="flex items-center gap-2 pb-3 border-b border-[#E1E5DF]">
            <div className="p-2 rounded-xl bg-[#14181F] text-[#C6F24E]">
              <Globe className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-black text-[#14181F]">
                إعدادات صفحة الهبوط وخدمة العملاء (Landing Page)
              </h2>
              <p className="text-xs text-[#5B6470]">
                تتحكم في نصوص الصفحة الرئيسية وأرقام التواصل وواتساب خدمة العملاء الظاهرة للأندية الجديدة
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
            <div className="space-y-1">
              <label className="font-bold text-[#14181F] block">اسم المنصة</label>
              <input
                type="text"
                value={cfgBrandName}
                onChange={(e) => setCfgBrandName(e.target.value)}
                className="w-full h-10 px-3 bg-[#F6F8F5] border border-[#E1E5DF] rounded-xl font-bold"
              />
            </div>

            <div className="space-y-1">
              <label className="font-bold text-[#14181F] block">
                بريد المبيعات وخدمة العملاء
              </label>
              <input
                type="email"
                value={cfgEmail}
                onChange={(e) => setCfgEmail(e.target.value)}
                className="w-full h-10 px-3 bg-[#F6F8F5] border border-[#E1E5DF] rounded-xl font-mono"
              />
            </div>

            <div className="space-y-1">
              <label className="font-bold text-[#14181F] block">
                رقم هاتف خدمة العملاء
              </label>
              <input
                type="text"
                value={cfgPhone}
                onChange={(e) => setCfgPhone(e.target.value)}
                placeholder="+20 100 000 0000"
                className="w-full h-10 px-3 bg-[#F6F8F5] border border-[#E1E5DF] rounded-xl font-mono"
              />
            </div>

            <div className="space-y-1">
              <label className="font-bold text-[#14181F] block">
                رقم واتساب المبيعات (بالكود الدولي بدون +)
              </label>
              <input
                type="text"
                value={cfgWhatsapp}
                onChange={(e) => setCfgWhatsapp(e.target.value)}
                placeholder="201000000000"
                className="w-full h-10 px-3 bg-[#F6F8F5] border border-[#E1E5DF] rounded-xl font-mono"
              />
            </div>
          </div>

          <div className="space-y-3 text-xs">
            <div className="space-y-1">
              <label className="font-bold text-[#14181F] block">
                العنوان الرئيسي (Hero Headline)
              </label>
              <input
                type="text"
                value={cfgHeroTitle}
                onChange={(e) => setCfgHeroTitle(e.target.value)}
                className="w-full h-10 px-3 bg-[#F6F8F5] border border-[#E1E5DF] rounded-xl font-bold"
              />
            </div>

            <div className="space-y-1">
              <label className="font-bold text-[#14181F] block">
                الوصف التسويقي (Hero Subtitle)
              </label>
              <textarea
                rows={3}
                value={cfgHeroSubtitle}
                onChange={(e) => setCfgHeroSubtitle(e.target.value)}
                className="w-full p-3 bg-[#F6F8F5] border border-[#E1E5DF] rounded-xl"
              />
            </div>
          </div>

          <div className="pt-3 border-t border-[#E1E5DF] flex justify-end">
            <Button
              type="submit"
              variant="lime"
              disabled={savingConfig}
              className="font-black flex items-center gap-1.5"
            >
              <Save className="h-4 w-4" />
              <span>{savingConfig ? "جاري الحفظ..." : "حفظ إعدادات صفحة الهبوط"}</span>
            </Button>
          </div>
        </form>
      )}

      {/* ==================== MODAL 1: CREATE GYM ==================== */}
      {isCreateGymOpen && (
        <Dialog
          isOpen={isCreateGymOpen}
          onClose={() => setIsCreateGymOpen(false)}
          title={
            <div className="flex items-center gap-2">
              <div className="p-2 rounded-xl bg-[#C6F24E]/20 text-[#14181F]">
                <Building2 className="w-5 h-5 text-[#4D6B00]" />
              </div>
              <h3 className="text-lg font-bold text-[#14181F]">
                إنشاء جيم / فرع جديد مع باقة وتاريخ انتهاء
              </h3>
            </div>
          }
          footer={
            <div className="flex items-center justify-end gap-2 w-full">
              <Button
                variant="outline"
                onClick={() => setIsCreateGymOpen(false)}
                disabled={isSubmittingGym}
              >
                إلغاء
              </Button>
              <Button
                variant="lime"
                onClick={handleCreateGym}
                disabled={isSubmittingGym}
                className="font-bold"
              >
                {isSubmittingGym ? "جاري الإنشاء..." : "إنشاء الجيم والمسؤول"}
              </Button>
            </div>
          }
        >
          <form onSubmit={handleCreateGym} className="space-y-4 text-xs">
            {gymModalError && (
              <div className="p-3 bg-red-50 border border-red-200 rounded-xl text-red-700 flex items-center gap-2">
                <ShieldAlert className="w-4 h-4 shrink-0" />
                <span>{gymModalError}</span>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="font-bold text-[#14181F] block mb-1">
                  اسم الجيم *
                </label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => {
                    setName(e.target.value);
                    if (!slug) {
                      setSlug(
                        e.target.value
                          .toLowerCase()
                          .replace(/[^a-z0-9]/g, "-")
                          .replace(/-+/g, "-")
                      );
                    }
                  }}
                  placeholder="مثلاً: Power Core - التجمع"
                  className="w-full h-10 px-3 bg-white border border-[#E1E5DF] rounded-xl text-xs"
                />
              </div>

              <div>
                <label className="font-bold text-[#14181F] block mb-1">
                  المعرف المختصر (Slug) *
                </label>
                <input
                  type="text"
                  required
                  value={slug}
                  onChange={(e) => setSlug(e.target.value)}
                  placeholder="power-core-tagamoa"
                  className="w-full h-10 px-3 bg-white border border-[#E1E5DF] rounded-xl text-xs font-mono"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="font-bold text-[#14181F] block mb-1">
                  باقة المنصة (SaaS Plan)
                </label>
                <SearchableSelect
                  value={gymPlanId}
                  onChange={(e) => setGymPlanId(e.target.value)}
                  placeholder="اختر الباقة..."
                  className="w-full h-10 px-3 bg-white border border-[#E1E5DF] rounded-xl text-xs"
                >
                  <option value="">-- بدون باقة محددة --</option>
                  {plans.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} — {formatEgp(p.price)} ({p.durationDays} يوم)
                    </option>
                  ))}
                </SearchableSelect>
              </div>

              <div>
                <label className="font-bold text-[#14181F] block mb-1">
                  تاريخ انتهاء الاشتراك (اختياري — يُحسب تلقائياً من الباقة)
                </label>
                <input
                  type="date"
                  value={gymExpiresAt}
                  onChange={(e) => setGymExpiresAt(e.target.value)}
                  className="w-full h-10 px-3 bg-white border border-[#E1E5DF] rounded-xl text-xs font-mono"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="font-bold text-[#14181F] block mb-1">
                  رقم هاتف صاحب الجيم
                </label>
                <input
                  type="text"
                  value={gymOwnerPhone}
                  onChange={(e) => setGymOwnerPhone(e.target.value)}
                  placeholder="010xxxxxxxx"
                  className="w-full h-10 px-3 bg-white border border-[#E1E5DF] rounded-xl text-xs font-mono"
                />
              </div>

              <div>
                <label className="font-bold text-[#14181F] block mb-1">
                  المنطقة الزمنية
                </label>
                <SearchableSelect
                  value={timezone}
                  onChange={(e) => setTimezone(e.target.value)}
                  className="w-full h-10 px-3 bg-white border border-[#E1E5DF] rounded-xl text-xs"
                >
                  <option value="Africa/Cairo">Africa/Cairo (القاهرة)</option>
                  <option value="Asia/Riyadh">Asia/Riyadh (الرياض)</option>
                  <option value="Asia/Dubai">Asia/Dubai (دبي)</option>
                </SearchableSelect>
              </div>
            </div>

            <div className="pt-3 border-t border-[#E1E5DF] space-y-3">
              <h4 className="font-bold text-xs text-[#14181F] flex items-center gap-1.5">
                <UserCheck className="w-4 h-4 text-[#4D6B00]" />
                <span>بيانات أول مدير للجيم (GYM_ADMIN)</span>
              </h4>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="font-bold text-[#14181F] block mb-1">
                    اسم المدير *
                  </label>
                  <input
                    type="text"
                    required
                    value={adminName}
                    onChange={(e) => setAdminName(e.target.value)}
                    placeholder="اسم مدير الفرع"
                    className="w-full h-10 px-3 bg-white border border-[#E1E5DF] rounded-xl text-xs"
                  />
                </div>
                <div>
                  <label className="font-bold text-[#14181F] block mb-1">
                    البريد الإلكتروني *
                  </label>
                  <input
                    type="email"
                    required
                    value={adminEmail}
                    onChange={(e) => setAdminEmail(e.target.value)}
                    placeholder="admin@gym.com"
                    className="w-full h-10 px-3 bg-white border border-[#E1E5DF] rounded-xl text-xs font-mono"
                  />
                </div>
              </div>

              <div>
                <label className="font-bold text-[#14181F] block mb-1">
                  كلمة المرور (10 أحرف على الأقل) *
                </label>
                <input
                  type="password"
                  required
                  minLength={10}
                  value={adminPassword}
                  onChange={(e) => setAdminPassword(e.target.value)}
                  placeholder="••••••••••"
                  className="w-full h-10 px-3 bg-white border border-[#E1E5DF] rounded-xl text-xs font-mono"
                />
              </div>
            </div>
          </form>
        </Dialog>
      )}

      {/* ==================== MODAL 2: MANAGE GYM SUBSCRIPTION & EXPIRY ==================== */}
      {editingGym && (
        <Dialog
          isOpen={Boolean(editingGym)}
          onClose={() => setEditingGym(null)}
          title={
            <div className="flex items-center gap-2">
              <div className="p-2 rounded-xl bg-[#14181F] text-[#C6F24E]">
                <Calendar className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-base font-black text-[#14181F]">
                  إدارة اشتراك وتاريخ انتهاء: {editingGym.name}
                </h3>
                <p className="text-[11px] text-[#5B6470] font-mono">
                  {editingGym.slug}
                </p>
              </div>
            </div>
          }
          footer={
            <div className="flex items-center justify-end gap-2 w-full">
              <Button
                variant="outline"
                onClick={() => setEditingGym(null)}
                disabled={savingGymSub}
              >
                إلغاء
              </Button>
              <Button
                variant="lime"
                onClick={() => handleSaveGymSubscription()}
                disabled={savingGymSub}
                className="font-black"
              >
                {savingGymSub ? "جاري الحفظ..." : "حفظ التعديلات"}
              </Button>
            </div>
          }
        >
          <div className="space-y-4 text-xs">
            {/* Quick Extend Shortcuts */}
            <div className="p-3 rounded-2xl bg-[#F6F8F5] border border-[#E1E5DF] space-y-2">
              <span className="font-black text-[#14181F] block">
                ⚡ تمديد سريع وتفعيل فوري:
              </span>
              <div className="flex flex-wrap gap-2">
                {[30, 90, 180, 365].map((days) => (
                  <button
                    key={days}
                    type="button"
                    disabled={savingGymSub}
                    onClick={() => handleSaveGymSubscription(days)}
                    className="px-3 py-1.5 rounded-xl bg-[#14181F] hover:bg-black text-[#C6F24E] font-black text-xs cursor-pointer"
                  >
                    + {days} يوم
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="font-bold text-[#14181F] block mb-1">
                الباقة المشترك بها الجيم
              </label>
              <SearchableSelect
                value={editGymPlanId}
                onChange={(e) => setEditGymPlanId(e.target.value)}
                className="w-full h-10 px-3 bg-white border border-[#E1E5DF] rounded-xl text-xs font-bold"
              >
                <option value="">-- بدون باقة --</option>
                {plans.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} — {formatEgp(p.price)} ({p.durationDays} يوم)
                  </option>
                ))}
              </SearchableSelect>
            </div>

            <div>
              <label className="font-bold text-[#14181F] block mb-1">
                تاريخ انتهاء الاشتراك (Expire Date)
              </label>
              <input
                type="date"
                value={editGymExpiresAt}
                onChange={(e) => setEditGymExpiresAt(e.target.value)}
                className="w-full h-10 px-3 bg-white border border-[#E1E5DF] rounded-xl text-xs font-mono font-bold"
              />
              <p className="text-[10px] text-[#5B6470] mt-1">
                عند انتهاء هذا التاريخ يتم إيقاف دخول موظفي الجيم تلقائياً برسالة تجديد الاشتراك. اتركه فارغاً للصلاحية المفتوحة.
              </p>
            </div>

            <div>
              <label className="font-bold text-[#14181F] block mb-1">
                رقم هاتف مالك الجيم
              </label>
              <input
                type="text"
                value={editGymOwnerPhone}
                onChange={(e) => setEditGymOwnerPhone(e.target.value)}
                className="w-full h-10 px-3 bg-white border border-[#E1E5DF] rounded-xl text-xs font-mono"
              />
            </div>

            <div>
              <label className="font-bold text-[#14181F] block mb-1">
                ملاحظات الاشتراك / الدفع
              </label>
              <textarea
                rows={2}
                value={editGymNotes}
                onChange={(e) => setEditGymNotes(e.target.value)}
                placeholder="مثال: تم التحويل فودافون كاش / عقد سنوي..."
                className="w-full p-2.5 bg-white border border-[#E1E5DF] rounded-xl text-xs"
              />
            </div>

            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={editGymActive}
                onChange={(e) => setEditGymActive(e.target.checked)}
                className="w-4 h-4 accent-[#14181F]"
              />
              <span className="font-bold text-[#14181F]">
                حساب الجيم نشط ومسموح له بالدخول
              </span>
            </label>
          </div>
        </Dialog>
      )}

      {/* ==================== MODAL 3: CREATE / EDIT SAAS PLAN ==================== */}
      {planModalOpen && (
        <Dialog
          isOpen={planModalOpen}
          onClose={() => setPlanModalOpen(false)}
          title={
            <div className="flex items-center gap-2">
              <div className="p-2 rounded-xl bg-[#14181F] text-[#C6F24E]">
                <Sparkles className="w-5 h-5" />
              </div>
              <h3 className="text-base font-black text-[#14181F]">
                {editingPlan ? `تعديل باقة: ${editingPlan.name}` : "إضافة باقة جيمات جديدة (SaaS)"}
              </h3>
            </div>
          }
          footer={
            <div className="flex items-center justify-end gap-2 w-full">
              <Button
                variant="outline"
                onClick={() => setPlanModalOpen(false)}
                disabled={savingPlan}
              >
                إلغاء
              </Button>
              <Button
                variant="lime"
                onClick={handleSavePlan}
                disabled={savingPlan}
                className="font-black"
              >
                {savingPlan ? "جاري الحفظ..." : "حفظ الباقة"}
              </Button>
            </div>
          }
        >
          <form onSubmit={handleSavePlan} className="space-y-3.5 text-xs">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="font-bold text-[#14181F] block mb-1">
                  اسم الباقة *
                </label>
                <input
                  type="text"
                  required
                  value={pName}
                  onChange={(e) => {
                    setPName(e.target.value);
                    if (!editingPlan && !pSlug) {
                      setPSlug(
                        e.target.value
                          .toLowerCase()
                          .replace(/[^a-z0-9]/g, "-")
                          .replace(/-+/g, "-")
                      );
                    }
                  }}
                  placeholder="الباقة الاحترافية — Pro"
                  className="w-full h-10 px-3 bg-white border border-[#E1E5DF] rounded-xl"
                />
              </div>

              <div>
                <label className="font-bold text-[#14181F] block mb-1">
                  المعرف (Slug) *
                </label>
                <input
                  type="text"
                  required
                  value={pSlug}
                  onChange={(e) => setPSlug(e.target.value)}
                  placeholder="pro-monthly"
                  className="w-full h-10 px-3 bg-white border border-[#E1E5DF] rounded-xl font-mono"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div>
                <label className="font-bold text-[#14181F] block mb-1">
                  السعر (ج.م) *
                </label>
                <input
                  type="number"
                  min="0"
                  value={pPriceEgp}
                  onChange={(e) => setPPriceEgp(Number(e.target.value) || 0)}
                  className="w-full h-10 px-3 bg-white border border-[#E1E5DF] rounded-xl font-mono font-bold"
                />
              </div>

              <div>
                <label className="font-bold text-[#14181F] block mb-1">
                  المدة (أيام) *
                </label>
                <input
                  type="number"
                  min="1"
                  max="1825"
                  value={pDurationDays}
                  onChange={(e) => setPDurationDays(Number(e.target.value) || 30)}
                  className="w-full h-10 px-3 bg-white border border-[#E1E5DF] rounded-xl font-mono font-bold"
                />
              </div>

              <div>
                <label className="font-bold text-[#14181F] block mb-1">
                  حد الأعضاء
                </label>
                <input
                  type="number"
                  min="1"
                  value={pMaxMembers}
                  onChange={(e) => setPMaxMembers(e.target.value)}
                  placeholder="غير محدود"
                  className="w-full h-10 px-3 bg-white border border-[#E1E5DF] rounded-xl font-mono"
                />
              </div>

              <div>
                <label className="font-bold text-[#14181F] block mb-1">
                  حد الموظفين
                </label>
                <input
                  type="number"
                  min="1"
                  value={pMaxStaff}
                  onChange={(e) => setPMaxStaff(e.target.value)}
                  placeholder="غير محدود"
                  className="w-full h-10 px-3 bg-white border border-[#E1E5DF] rounded-xl font-mono"
                />
              </div>
            </div>

            <div>
              <label className="font-bold text-[#14181F] block mb-1">
                وصف قصير (Tagline)
              </label>
              <input
                type="text"
                value={pTagline}
                onChange={(e) => setPTagline(e.target.value)}
                placeholder="الأكثر طلباً · شاملة كل البوابات والذكاء الاصطناعي"
                className="w-full h-10 px-3 bg-white border border-[#E1E5DF] rounded-xl"
              />
            </div>

            <div>
              <label className="font-bold text-[#14181F] block mb-1">
                المميزات (ميزة واحدة في كل سطر)
              </label>
              <textarea
                rows={4}
                value={pFeaturesText}
                onChange={(e) => setPFeaturesText(e.target.value)}
                placeholder={"إدارة الاستقبال والباركود\nبوابة الكباتن والعمولات\nخطط الذكاء الاصطناعي AI"}
                className="w-full p-2.5 bg-white border border-[#E1E5DF] rounded-xl"
              />
            </div>

            <div className="flex flex-wrap gap-4 pt-2">
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={pIsActive}
                  onChange={(e) => setPIsActive(e.target.checked)}
                  className="w-4 h-4 accent-[#14181F]"
                />
                <span className="font-bold">نشطة وتظهر في صفحة الهبوط</span>
              </label>

              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={pAllowSelfSignup}
                  onChange={(e) => setPAllowSelfSignup(e.target.checked)}
                  className="w-4 h-4 accent-[#14181F]"
                />
                <span className="font-bold">السماح بالاشتراك الأوتوماتيك</span>
              </label>

              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={pIsPopular}
                  onChange={(e) => setPIsPopular(e.target.checked)}
                  className="w-4 h-4 accent-[#14181F]"
                />
                <span className="font-bold">تمييز كـ «الأكثر طلباً» ⭐</span>
              </label>
            </div>
          </form>
        </Dialog>
      )}
    </div>
  );
}
