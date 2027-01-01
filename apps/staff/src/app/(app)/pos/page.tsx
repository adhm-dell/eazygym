"use client";

import React, { useState, useEffect, useMemo } from "react";
import { useSearchParams } from "next/navigation";
import {
  ShoppingBag,
  Plus,
  Minus,
  Trash2,
  Tag,
  Search,
  User,
  Wallet as WalletIcon,
  CheckCircle,
  CheckCircle2,
  AlertTriangle,
  Receipt,
  Printer,
  CreditCard,
  Banknote,
  Smartphone,
  RotateCcw,
  UserCheck,
  Sparkles,
  Barcode,
  UserPlus,
  X,
  Loader2,
  Lock,
  Phone,
  IdCard,
  Ticket,
} from "lucide-react";
import {
  useToast,
  Button,
  Dialog,
  Badge,
  SearchableSelect,
} from "@gym/ui";
import { useTranslation } from "@gym/i18n";
import {
  toMinor,
  fromMinor,
  evaluatePromotion,
  validateManualDiscount,
  planWalletUse,
  settleTender,
  activationDecision,
  balanceDueDate,
  allocateAcrossItems,
  allocateProRata,
  type CartItem as DomainCartItem,
  type Minor,
} from "@gym/domain";
import { sellApi } from "../../../features/sell/api";
import { scanApi } from "../../../features/scan/api";
import { coachOpsApi } from "../../../features/coach-ops/api";
import { CreateMemberDialog } from "../../../features/members/components/create-member-dialog";
import { CashVoucherDialog } from "../../../features/shift/components/cash-voucher-dialog";
import { membersApi } from "../../../features/members/api";
import {
  FitnessProfileIntakeDialog,
  type IntakeData,
} from "../../../features/coach-ops/components/fitness-profile-intake-dialog";
import { useShift } from "../../../lib/shift-context";
import { formatMoney } from "../../../lib/money";
import type {
  Plan,
  Service,
  Product,
  Promotion,
  Member,
  Wallet,
  Staff,
  ClassScheduleWithDetails,
  InvoiceDetail,
} from "@gym/contracts";

interface CartLine {
  cartId: string;
  kind: "SUBSCRIPTION" | "SERVICE" | "PRODUCT";
  title: string;
  planId?: string;
  serviceId?: string;
  productId?: string;
  isAiPlan?: boolean;
  quantity: number;
  unitPrice: Minor;
  startDate?: string;
  coachId?: string;
  coachName?: string;
  countInRotation?: boolean;
  overrideReason?: string;
  classSlotId?: string;
  className?: string;
  freezeMaxCount?: number;
  freezeMaxTotalDays?: number;
  durationDays?: number;
  minUpfrontPercent?: number;
  isEarlyRenewal?: boolean;
  earlyRenewalAfterPlan?: string;
}

export default function PosSellPage() {
  const { t } = useTranslation();
  const { toast } = useToast();
  const { shift: currentShift, currentUser, openShiftModal } = useShift();
  const searchParams = useSearchParams();
  const queryMemberId = searchParams?.get("memberId");
  const queryMemberCode = searchParams?.get("memberCode");

  // Catalog data
  const [plans, setPlans] = useState<Plan[]>([]);
  const [services, setServices] = useState<Service[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [aiPlanOffer, setAiPlanOffer] = useState<{
    enabled: boolean;
    price: number;
    durationDays: number;
    dailyLimit: number;
  } | null>(null);
  const [promotions, setPromotions] = useState<Promotion[]>([]);
  const [coaches, setCoaches] = useState<Staff[]>([]);
  const [classSchedules, setClassSchedules] = useState<ClassScheduleWithDetails[]>([]);
  const [members, setMembers] = useState<Member[]>([]);
  const [loading, setLoading] = useState(true);

  // Active view & filters
  const [activeTab, setActiveTab] = useState<"plans" | "services" | "products">("plans");
  const [planKindFilter, setPlanKindFilter] = useState<"ALL" | "GYM" | "PREMIUM" | "PT" | "CLASS">("ALL");
  const [planCategoryFilter, setPlanCategoryFilter] = useState<string>("ALL");
  const [catalogSearch, setCatalogSearch] = useState("");

  // Customer selection
  const [selectedMember, setSelectedMember] = useState<Member | null>(null);
  const [memberWallet, setMemberWallet] = useState<Wallet | null>(null);
  const [isWalkIn, setIsWalkIn] = useState(false);

  // Walk-in / Single-session guest details (Name + Phone + National ID + Auto Check-in)
  const [walkInVisitorId, setWalkInVisitorId] = useState<string | null>(null);
  const [walkInName, setWalkInName] = useState("");
  const [walkInPhone, setWalkInPhone] = useState("");
  const [walkInNationalId, setWalkInNationalId] = useState("");
  const [walkInAutoCheckIn, setWalkInAutoCheckIn] = useState(true);
  const [walkInSearch, setWalkInSearch] = useState("");
  const [walkInSearchResults, setWalkInSearchResults] = useState<
    Array<{
      id: string;
      name: string;
      phone: string;
      nationalId?: string | null;
      notes: string | null;
      _count?: { attendances: number };
    }>
  >([]);
  const [isSearchingWalkIn, setIsSearchingWalkIn] = useState(false);

  // Barcode scanner & customer search state
  const [memberBarcodeQuery, setMemberBarcodeQuery] = useState("");
  const [memberSearchResults, setMemberSearchResults] = useState<Member[]>([]);
  const [isSearchingMember, setIsSearchingMember] = useState(false);
  const [membersPage, setMembersPage] = useState(1);
  const [membersTotal, setMembersTotal] = useState(0);
  const [hasMoreMembers, setHasMoreMembers] = useState(false);
  const [isLoadingMoreMembers, setIsLoadingMoreMembers] = useState(false);
  const [searchPage, setSearchPage] = useState(1);
  const [searchTotal, setSearchTotal] = useState(0);
  const [hasMoreSearchMembers, setHasMoreSearchMembers] = useState(false);
  const [isLoadingMoreSearch, setIsLoadingMoreSearch] = useState(false);
  const [showMemberDropdown, setShowMemberDropdown] = useState(false);
  const [isCreateMemberOpen, setIsCreateMemberOpen] = useState(false);
  const [highlightedIndex, setHighlightedIndex] = useState(-1);
  const memberSearchInputRef = React.useRef<HTMLInputElement>(null);
  const memberDropdownRef = React.useRef<HTMLDivElement>(null);

  // Cart
  const [cart, setCart] = useState<CartLine[]>([]);

  // Configure Plan Modal
  const [configuringPlan, setConfiguringPlan] = useState<Plan | null>(null);
  const [planStartDate, setPlanStartDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [planCoachId, setPlanCoachId] = useState<string>("");
  const [planClassSlotId, setPlanClassSlotId] = useState<string>("");
  const [earlyRenewalPreview, setEarlyRenewalPreview] = useState<{
    isEarlyRenewal: boolean;
    bucket: "GYM" | "PREMIUM" | "PT" | "CLASS";
    durationDays: number;
    effectiveStartDate: string;
    effectiveEndDate: string;
    existingSubscription: {
      id: string;
      planName: string;
      status: string;
      startDate: string;
      endDate: string;
      daysLeft: number;
      sessionsLeft: number | null;
    } | null;
  } | null>(null);
  const [isLoadingRenewalPreview, setIsLoadingRenewalPreview] = useState(false);

  // PT Rotation Assignment (2-level: ROTATION [AUTO | OVERRIDE] vs NO_ROTATION)
  const [ptAssignMode, setPtAssignMode] = useState<"ROTATION" | "MANUAL">("ROTATION");
  const [ptRotationSubMode, setPtRotationSubMode] = useState<"AUTO" | "OVERRIDE">("AUTO");
  const [ptOverrideReason, setPtOverrideReason] = useState<string>("");
  const [suggestedPtCoach, setSuggestedPtCoach] = useState<any | null>(null);
  const [isLoadingPtSuggestion, setIsLoadingPtSuggestion] = useState(false);

  // Discounts
  const [promoCodeInput, setPromoCodeInput] = useState("");
  const [appliedPromo, setAppliedPromo] = useState<Promotion | null>(null);
  const [promoError, setPromoError] = useState<string | null>(null);

  // Manual Discount
  const [manualDiscountActive, setManualDiscountActive] = useState(false);
  const [manualDiscountType, setManualDiscountType] = useState<"fixed" | "percent">("fixed");
  const [manualDiscountValue, setManualDiscountValue] = useState("");
  const [manualDiscountNote, setManualDiscountNote] = useState("");

  // Payments
  const [useWallet, setUseWallet] = useState(true);
  const [cashAmountStr, setCashAmountStr] = useState("");
  const [instapayAmountStr, setInstapayAmountStr] = useState("");
  const [instapayRef, setInstapayRef] = useState("");
  const [cardAmountStr, setCardAmountStr] = useState("");
  const [invoiceNote, setInvoiceNote] = useState("");

  // Modals
  const [completedInvoice, setCompletedInvoice] = useState<InvoiceDetail | null>(null);
  const [printModalOpen, setPrintModalOpen] = useState(false);
  const [printFormat, setPrintFormat] = useState<"80mm" | "a4">("80mm");

  // Collect balance & Vouchers & Recent invoices
  const [collectBalanceModalOpen, setCollectBalanceModalOpen] = useState(false);
  const [vouchersModalOpen, setVouchersModalOpen] = useState(false);
  const [recentInvoicesList, setRecentInvoicesList] = useState<InvoiceDetail[]>([]);

  // Fitness Profile Intake Dialog for first-time subscriber
  const [isIntakeModalOpen, setIsIntakeModalOpen] = useState<boolean>(false);
  const [intakePlanName, setIntakePlanName] = useState<string>("");

  // Manual coach assignment from rotation result
  const [manualAssignProfileId, setManualAssignProfileId] = useState<string | null>(null);
  const [selectedManualCoachId, setSelectedManualCoachId] = useState<string>("");
  const [manualAssignCountInRotation, setManualAssignCountInRotation] = useState<boolean>(true);
  const [manualAssignOverrideReason, setManualAssignOverrideReason] = useState<string>("");
  const [isManualAssignLoading, setIsManualAssignLoading] = useState(false);

  const handleConfirmManualAssign = async () => {
    if (!manualAssignProfileId || !selectedManualCoachId) return;
    setIsManualAssignLoading(true);
    try {
      await coachOpsApi.assignManually(manualAssignProfileId, {
        coachId: selectedManualCoachId,
        countInRotation: manualAssignCountInRotation,
        overrideReason: manualAssignOverrideReason.trim() || null,
      });
      toast({
        title: manualAssignCountInRotation
          ? "تم تعيين المدرب (روتيشن يدوي — محسوب دور 🎯)"
          : "تم تعيين المدرب (خارج الروتيشن)",
        description: manualAssignCountInRotation
          ? "تم تعيين المدرب ونقله لآخر طابور الفيتنس بروفايل وتسجيل التجاوز في Audit Log"
          : "تم تعيين المدرب خارج حسبة الروتيشن دون تغيير ترتيب الطابور",
        variant: "success",
      });
      setManualAssignProfileId(null);
      setManualAssignOverrideReason("");
    } catch (err: any) {
      toast({
        title: "فشل تعيين المدرب",
        description: err.message || "حدث خطأ أثناء التعيين اليدوي",
        variant: "error",
      });
    } finally {
      setIsManualAssignLoading(false);
    }
  };

  // Collect Balance state
  const [selectedInvoiceToPay, setSelectedInvoiceToPay] = useState<InvoiceDetail | null>(null);
  const [collectMethod, setCollectMethod] = useState<"CASH" | "INSTAPAY" | "CARD">("CASH");
  const [collectAmountStr, setCollectAmountStr] = useState("");

  // Voucher state
  const [voucherType, setVoucherType] = useState<"RECEIPT" | "DISBURSEMENT">("RECEIPT");
  const [voucherMethod, setVoucherMethod] = useState<"CASH" | "INSTAPAY" | "CARD">("CASH");
  const [voucherAmountStr, setVoucherAmountStr] = useState("");
  const [voucherReason, setVoucherReason] = useState("");
  const [voucherCreditWallet, setVoucherCreditWallet] = useState(true);

  // Load initial catalog data
  const loadCatalog = async () => {
    try {
      setLoading(true);
      const [p, s, prod, promo, c, cs, mPage, aiOffer] = await Promise.all([
        sellApi.listPlans(),
        sellApi.listServices(),
        sellApi.listProducts(),
        sellApi.listPromotions(),
        sellApi.listCoaches(),
        sellApi.listClassSchedules(),
        sellApi.listMembersPage(1, 20, undefined, true),
        sellApi.getAiPlanOffer(),
      ]);
      setPlans(p);
      setServices(s);
      setProducts(prod);
      setAiPlanOffer(aiOffer);
      setPromotions(promo);
      setCoaches(c);
      setClassSchedules(cs);
      setMembers(mPage.items);
      setMembersPage(mPage.page);
      setMembersTotal(mPage.total);
      setHasMoreMembers(mPage.hasMore);
      if (queryMemberId || queryMemberCode) {
        let match = mPage.items.find(
          (mem) => (queryMemberId && mem.id === queryMemberId) || (queryMemberCode && mem.code === queryMemberCode)
        );
        if (!match && queryMemberId) {
          match = (await sellApi.getMember(queryMemberId)) ?? undefined;
        }
        if (match) {
          handleSelectMember(match);
        }
      }
    } catch (err) {
      toast({
        title: "خطأ في تحميل الكتالوج",
        description: String(err),
        variant: "error",
      });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadCatalog();
  }, []);

  const handleSelectMember = async (member: Member | null) => {
    setSelectedMember(member);
    setIsWalkIn(false);
    setMemberBarcodeQuery("");
    setShowMemberDropdown(false);
    setHighlightedIndex(-1);
    if (member) {
      try {
        const [fullMember, wallet] = await Promise.all([
          membersApi.getMemberById(member.id).catch(() => null),
          sellApi.getMemberWallet(member.id).catch(() => null),
        ]);
        if (fullMember) {
          const debt = fullMember.remainingBalance ?? fullMember.totalRemainingDebt ?? member.totalRemainingDebt ?? 0;
          setSelectedMember((prev) => {
            if (!prev || prev.id !== member.id) return prev;
            return {
              ...member,
              ...fullMember,
              totalRemainingDebt: debt,
              derivedStatus: fullMember.status || member.derivedStatus,
            };
          });
        }
        setMemberWallet(wallet);
      } catch {
        setMemberWallet(null);
      }
    } else {
      setMemberWallet(null);
    }
  };

  // Filtered members for dropdown: combines memory matches & API search matches
  const displayMemberOptions = useMemo(() => {
    const q = memberBarcodeQuery.trim().toLowerCase();
    if (!q) {
      return members;
    }
    const matched = members.filter(
      (m) =>
        m.code.toLowerCase().includes(q) ||
        m.name.toLowerCase().includes(q) ||
        (m.phone && m.phone.includes(q))
    );
    const all = [...matched];
    for (const item of memberSearchResults) {
      if (!all.some((m) => m.id === item.id)) {
        all.push(item);
      }
    }
    return all;
  }, [members, memberSearchResults, memberBarcodeQuery]);

  // Debounced live API search when typing
  useEffect(() => {
    const q = memberBarcodeQuery.trim();
    if (q.length < 2) {
      setMemberSearchResults([]);
      setSearchPage(1);
      setSearchTotal(0);
      setHasMoreSearchMembers(false);
      setIsSearchingMember(false);
      return;
    }

    const timer = setTimeout(async () => {
      setIsSearchingMember(true);
      try {
        const res = await sellApi.listMembersPage(1, 20, q, true);
        setMemberSearchResults(res.items);
        setSearchPage(res.page);
        setSearchTotal(res.total);
        setHasMoreSearchMembers(res.hasMore);
      } catch {
        // ignore search network error
      } finally {
        setIsSearchingMember(false);
      }
    }, 250);

    return () => clearTimeout(timer);
  }, [memberBarcodeQuery]);

  const loadMoreDropdownMembers = async () => {
    const q = memberBarcodeQuery.trim();
    if (q.length >= 2) {
      if (isLoadingMoreSearch || !hasMoreSearchMembers) return;
      setIsLoadingMoreSearch(true);
      try {
        const nextPage = searchPage + 1;
        const res = await sellApi.listMembersPage(nextPage, 20, q, true);
        setMemberSearchResults((prev) => {
          const seen = new Set(prev.map((m) => m.id));
          return [...prev, ...res.items.filter((m) => !seen.has(m.id))];
        });
        setSearchPage(res.page);
        setSearchTotal(res.total);
        setHasMoreSearchMembers(res.hasMore);
      } catch {
        // ignore
      } finally {
        setIsLoadingMoreSearch(false);
      }
      return;
    }

    if (isLoadingMoreMembers || !hasMoreMembers) return;
    setIsLoadingMoreMembers(true);
    try {
      const nextPage = membersPage + 1;
      const res = await sellApi.listMembersPage(nextPage, 20, undefined, true);
      setMembers((prev) => {
        const seen = new Set(prev.map((m) => m.id));
        return [...prev, ...res.items.filter((m) => !seen.has(m.id))];
      });
      setMembersPage(res.page);
      setMembersTotal(res.total);
      setHasMoreMembers(res.hasMore);
    } catch {
      // ignore
    } finally {
      setIsLoadingMoreMembers(false);
    }
  };

  // Debounced search for returning walk-in / day-pass visitors
  useEffect(() => {
    if (!isWalkIn) return;
    const q = walkInSearch.trim();
    if (q.length < 2) {
      setWalkInSearchResults([]);
      setIsSearchingWalkIn(false);
      return;
    }

    const timer = setTimeout(async () => {
      setIsSearchingWalkIn(true);
      try {
        const rows = await scanApi.searchVisitors(q);
        setWalkInSearchResults(rows);
      } catch {
        setWalkInSearchResults([]);
      } finally {
        setIsSearchingWalkIn(false);
      }
    }, 220);

    return () => clearTimeout(timer);
  }, [walkInSearch, isWalkIn]);

  // Click outside listener to dismiss member suggestions dropdown
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (
        memberDropdownRef.current &&
        !memberDropdownRef.current.contains(e.target as Node) &&
        memberSearchInputRef.current &&
        !memberSearchInputRef.current.contains(e.target as Node)
      ) {
        setShowMemberDropdown(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  // Handle Barcode Scan / Enter Key / Search Form Submit
  const handleBarcodeSubmit = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const raw = memberBarcodeQuery.trim();
    if (!raw) return;

    // 1. Check exact barcode / code match in memory
    const exactCode = members.find(
      (m) => m.code.toLowerCase() === raw.toLowerCase()
    );
    if (exactCode) {
      await handleSelectMember(exactCode);
      toast({
        title: "تم تحديد العضو بالباركود",
        description: `${exactCode.name} (كود: ${exactCode.code})`,
        variant: "success",
      });
      return;
    }

    // 2. Check exact phone match in memory
    const exactPhone = members.find((m) => m.phone === raw);
    if (exactPhone) {
      await handleSelectMember(exactPhone);
      toast({
        title: "تم تحديد العضو برقم الهاتف",
        description: `${exactPhone.name} (كود: ${exactPhone.code})`,
        variant: "success",
      });
      return;
    }

    // 3. Query API for exact/matching search
    setIsSearchingMember(true);
    try {
      const pageRes = await sellApi.listMembersPage(1, 20, raw, true);
      const results = pageRes.items;
      // Check for exact code in results
      const exactInApi = results.find(
        (m) => m.code.toLowerCase() === raw.toLowerCase()
      );
      if (exactInApi) {
        setMembers((prev) => (prev.some((m) => m.id === exactInApi.id) ? prev : [exactInApi, ...prev]));
        await handleSelectMember(exactInApi);
        toast({
          title: "تم تحديد العضو بالباركود",
          description: `${exactInApi.name} (كود: ${exactInApi.code})`,
          variant: "success",
        });
        return;
      }

      if (results.length === 1 && results[0]) {
        const single = results[0];
        setMembers((prev) => (prev.some((m) => m.id === single.id) ? prev : [single, ...prev]));
        await handleSelectMember(single);
        toast({
          title: "تم تحديد العضو",
          description: `${single.name} (كود: ${single.code})`,
          variant: "success",
        });
        return;
      }

      if (results.length > 1) {
        setMemberSearchResults(results);
        setSearchPage(pageRes.page);
        setSearchTotal(pageRes.total);
        setHasMoreSearchMembers(pageRes.hasMore);
        setShowMemberDropdown(true);
        setHighlightedIndex(0);
        return;
      }

      // No results found
      toast({
        title: "لم يتم العثور على عضو بهذا الباركود",
        description: `الباركود أو الكود "${raw}" غير مسجل، يمكنك إضافته كعضو جديد`,
        variant: "warning",
      });
      setShowMemberDropdown(true);
    } catch (err: any) {
      toast({
        title: "خطأ في البحث",
        description: err?.message || String(err),
        variant: "error",
      });
    } finally {
      setIsSearchingMember(false);
    }
  };

  const getMemberStatusBadge = (mem: Member) => {
    const status = (mem as any).derivedStatus || (mem as any).status;
    switch (status) {
      case "ACTIVE":
        return <Badge variant="g">نشط</Badge>;
      case "EXPIRED":
        return <Badge variant="r">منتهي</Badge>;
      case "FROZEN":
        return <Badge variant="w">مجمد</Badge>;
      case "BLOCKED":
        return <Badge variant="r">محظور</Badge>;
      case "PAYMENT_OVERDUE":
        return <Badge variant="r">متأخر الدفع</Badge>;
      case "NO_SUBSCRIPTION":
      default:
        return <Badge variant="default">بدون اشتراك</Badge>;
    }
  };

  // Add Product directly to cart
  const handleAddProduct = (prod: Product) => {
    if (prod.stock <= 0) {
      toast({
        title: "المنتج غير متوفر",
        description: `نفد المخزون للمنتج (${prod.name})`,
        variant: "warning",
      });
      return;
    }
    setCart((prev) => {
      const existing = prev.find((i) => i.productId === prod.id);
      if (existing) {
        if (existing.quantity >= prod.stock) {
          toast({
            title: "تنبيه المخزون",
            description: `أقصى كمية متاحة في المخزن هي ${prod.stock}`,
            variant: "warning",
          });
          return prev;
        }
        return prev.map((i) =>
          i.cartId === existing.cartId ? { ...i, quantity: i.quantity + 1 } : i
        );
      }
      return [
        ...prev,
        {
          cartId: "line_" + Math.random().toString(36).slice(2, 9),
          kind: "PRODUCT",
          title: prod.name,
          productId: prod.id,
          unitPrice: prod.price,
          quantity: 1,
        },
      ];
    });
    toast({
      title: "أضيف إلى الفاتورة",
      description: `${prod.name} (${formatMoney(prod.price)})`,
    });
  };

  // Add Service directly to cart
  const handleAddService = (srv: Service) => {
    setCart((prev) => {
      const existing = prev.find((i) => i.serviceId === srv.id);
      if (existing) {
        return prev.map((i) =>
          i.cartId === existing.cartId ? { ...i, quantity: i.quantity + 1 } : i
        );
      }
      return [
        ...prev,
        {
          cartId: "line_" + Math.random().toString(36).slice(2, 9),
          kind: "SERVICE",
          title: srv.name,
          serviceId: srv.id,
          unitPrice: srv.price,
          quantity: 1,
        },
      ];
    });
    toast({
      title: "أضيفت الخدمة",
      description: `${srv.name} (${formatMoney(srv.price)})`,
    });
  };

  // Live early-renewal preview whenever modal plan or class slot changes
  useEffect(() => {
    if (!configuringPlan || !selectedMember?.id) {
      setEarlyRenewalPreview(null);
      return;
    }
    let active = true;
    setIsLoadingRenewalPreview(true);
    sellApi
      .previewEarlyRenewal({
        memberId: selectedMember.id,
        planId: configuringPlan.id,
        classSlotId:
          configuringPlan.kind === "CLASS"
            ? configuringPlan.classScheduleId || planClassSlotId || undefined
            : undefined,
      })
      .then((res) => {
        if (!active) return;
        setEarlyRenewalPreview(res);
        if (res?.isEarlyRenewal && res.effectiveStartDate) {
          setPlanStartDate(res.effectiveStartDate.slice(0, 10));
        }
      })
      .catch(() => {
        if (active) setEarlyRenewalPreview(null);
      })
      .finally(() => {
        if (active) setIsLoadingRenewalPreview(false);
      });
    return () => {
      active = false;
    };
  }, [configuringPlan?.id, selectedMember?.id, planClassSlotId]);

  // Open plan configuration modal
  const handleOpenPlanConfig = async (plan: Plan) => {
    if (isWalkIn || !selectedMember) {
      toast({
        title: "تنبيه العميل",
        description: "يجب اختيار عضو مسجل لشراء اشتراك رياضي (الزائر لا يشتري اشتراكات)",
        variant: "warning",
      });
      return;
    }
    // If CLASS plan is already linked to a specific ClassSchedule, add directly to cart without unnecessary modal
    if (plan.kind === "CLASS" && plan.classScheduleId) {
      const linkedCls = classSchedules.find((cs) => cs.id === plan.classScheduleId);
      const preview = await sellApi
        .previewEarlyRenewal({
          memberId: selectedMember.id,
          planId: plan.id,
          classSlotId: plan.classScheduleId,
        })
        .catch(() => null);
      const startStr =
        preview?.isEarlyRenewal && preview.effectiveStartDate
          ? preview.effectiveStartDate.slice(0, 10)
          : new Date().toISOString().slice(0, 10);
      const clsLabel = linkedCls
        ? linkedCls.name === plan.name
          ? `${plan.name} · كابتن ${linkedCls.coachName}`
          : `${plan.name} · ${linkedCls.name} (كابتن ${linkedCls.coachName})`
        : plan.name;

      setCart((prev) => [
        ...prev,
        {
          cartId: "line_" + Math.random().toString(36).slice(2, 9),
          kind: "SUBSCRIPTION",
          title: clsLabel,
          planId: plan.id,
          unitPrice: plan.price,
          quantity: 1,
          startDate: startStr,
          coachId: undefined,
          coachName: linkedCls?.coachName,
          classSlotId: plan.classScheduleId!,
          className: linkedCls?.name || (plan as any).classScheduleName || plan.name,
          freezeMaxCount: plan.freezeMaxCount,
          freezeMaxTotalDays: plan.freezeMaxTotalDays,
          durationDays: plan.durationDays,
          minUpfrontPercent: plan.minUpfrontPercent ?? 50,
          isEarlyRenewal: Boolean(preview?.isEarlyRenewal),
          earlyRenewalAfterPlan: preview?.existingSubscription?.planName,
        },
      ]);

      toast({
        title: preview?.isEarlyRenewal
          ? "تم إضافة تجديد مبكر للكلاس للسلة"
          : "تم إضافة اشتراك الكلاس للسلة",
        description: preview?.isEarlyRenewal
          ? `${clsLabel} — يبدأ تلقائياً في ${new Date(preview.effectiveStartDate).toLocaleDateString("ar-EG")} بعد انتهاء الاشتراك الحالي`
          : `${clsLabel} (${formatMoney(plan.price)})`,
      });
      return;
    }

    setEarlyRenewalPreview(null);
    setConfiguringPlan(plan);
    setPlanStartDate(new Date().toISOString().slice(0, 10));
    setPlanCoachId(coaches[0]?.id || "");
    const defaultSlot = plan.classScheduleId && classSchedules.some((cs) => cs.id === plan.classScheduleId)
      ? plan.classScheduleId
      : classSchedules[0]?.id || "";
    setPlanClassSlotId(defaultSlot);

    // If PT plan, fetch fair rotation recommendation
    if (plan.kind === "PT") {
      setPtOverrideReason("");
      setIsLoadingPtSuggestion(true);
      coachOpsApi
        .suggestPtCoach(selectedMember?.id)
        .then((res) => {
          if (res?.recommendedCoach?.isOnShift) {
            setSuggestedPtCoach(res.recommendedCoach);
            setPlanCoachId(res.recommendedCoach.id);
            setPtAssignMode("ROTATION");
            setPtRotationSubMode("AUTO");
          } else {
            setSuggestedPtCoach(null);
            setPlanCoachId(coaches[0]?.id || "");
            setPtAssignMode("ROTATION");
            setPtRotationSubMode("OVERRIDE"); // Auto locked when off-shift; staff can pick Override (counts turn) or No Rotation
          }
        })
        .catch(() => {
          setSuggestedPtCoach(null);
          setPlanCoachId(coaches[0]?.id || "");
          setPtAssignMode("ROTATION");
          setPtRotationSubMode("OVERRIDE");
        })
        .finally(() => {
          setIsLoadingPtSuggestion(false);
        });
    }
  };

  // Confirm plan addition to cart
  const handleConfirmAddPlan = () => {
    if (!configuringPlan) return;

    const isPtAutoRotation =
      configuringPlan.kind === "PT" &&
      ptAssignMode === "ROTATION" &&
      ptRotationSubMode === "AUTO";
    const isPtOverrideRotation =
      configuringPlan.kind === "PT" &&
      ptAssignMode === "ROTATION" &&
      ptRotationSubMode === "OVERRIDE";
    const isPtNoRotation =
      configuringPlan.kind === "PT" && ptAssignMode === "MANUAL";

    if (isPtAutoRotation && !suggestedPtCoach?.isOnShift) {
      toast({
        title: "الروتيشن التلقائي مغلق",
        description: "لا يوجد مدربون على الوردية حالياً. يمكنك اختيار «اختيار يدوي (Override — يُحسب دور)» أو «خارج الروتيشن».",
        variant: "warning",
      });
      return;
    }

    if ((isPtOverrideRotation || isPtNoRotation) && !planCoachId) {
      toast({
        title: "يرجى اختيار الكابتن",
        description: "يرجى تحديد الكابتن المسؤول عن تدريب المتدرب من القائمة.",
        variant: "warning",
      });
      return;
    }

    if (configuringPlan.kind === "CLASS" && !planClassSlotId && classSchedules.length > 0) {
      toast({
        title: "يرجى اختيار الكلاس",
        description: "يرجى تحديد الكلاس المجدول لربط العضو بالكلاس والكابتن المسؤول عنه.",
        variant: "warning",
      });
      return;
    }

    const previewCoachId = isPtAutoRotation ? suggestedPtCoach?.id : planCoachId;
    const resolvedCoachId = isPtAutoRotation ? "AUTO" : planCoachId;

    const coach =
      coaches.find((c) => c.id === previewCoachId) ||
      (suggestedPtCoach?.id === previewCoachId ? suggestedPtCoach : null);
    const cls = classSchedules.find((cs) => cs.id === planClassSlotId);

    const coachDisplayName = isPtAutoRotation
      ? `${coach?.name || "ترشيح ذكي"} (بالدور تلقائي 🎯)`
      : isPtOverrideRotation
      ? `${coach?.name || "كابتن"} (روتيشن يدوي 🎯)`
      : `${coach?.name || "بدون مدرب"} (خارج الروتيشن)`;

    const title =
      configuringPlan.kind === "PT"
        ? `${configuringPlan.name} · ${coachDisplayName}`
        : configuringPlan.kind === "CLASS"
        ? `${configuringPlan.name} · ${cls ? `${cls.name} (كابتن ${cls.coachName})` : "حصة محددة"}`
        : configuringPlan.name;

    setCart((prev) => [
      ...prev,
      {
        cartId: "line_" + Math.random().toString(36).slice(2, 9),
        kind: "SUBSCRIPTION",
        title,
        planId: configuringPlan.id,
        unitPrice: configuringPlan.price,
        quantity: 1,
        startDate: planStartDate,
        coachId: configuringPlan.kind === "PT" ? resolvedCoachId : undefined,
        coachName: configuringPlan.kind === "PT" ? coachDisplayName : undefined,
        countInRotation:
          configuringPlan.kind === "PT"
            ? isPtAutoRotation || isPtOverrideRotation
            : undefined,
        overrideReason:
          isPtOverrideRotation && ptOverrideReason.trim()
            ? ptOverrideReason.trim()
            : undefined,
        classSlotId: configuringPlan.kind === "CLASS" ? planClassSlotId : undefined,
        className: configuringPlan.kind === "CLASS" ? cls?.name : undefined,
        freezeMaxCount: configuringPlan.freezeMaxCount,
        freezeMaxTotalDays: configuringPlan.freezeMaxTotalDays,
        durationDays: configuringPlan.durationDays,
        minUpfrontPercent: configuringPlan.minUpfrontPercent ?? 50,
        isEarlyRenewal: Boolean(earlyRenewalPreview?.isEarlyRenewal),
        earlyRenewalAfterPlan: earlyRenewalPreview?.existingSubscription?.planName,
      },
    ]);

    setConfiguringPlan(null);
    toast({
      title: earlyRenewalPreview?.isEarlyRenewal
        ? "تم إضافة تجديد مبكر للسلة"
        : "تم إضافة الاشتراك للسلة",
      description: earlyRenewalPreview?.isEarlyRenewal
        ? `${title} — يبدأ تلقائياً بعد انتهاء الاشتراك الحالي في ${new Date(earlyRenewalPreview.effectiveStartDate).toLocaleDateString("ar-EG")}`
        : `${title} (${formatMoney(configuringPlan.price)})`,
    });
  };

  // Cart operations
  const updateQuantity = (cartId: string, delta: number) => {
    setCart((prev) =>
      prev
        .map((i) => {
          if (i.cartId !== cartId) return i;
          const nextQty = i.quantity + delta;
          if (nextQty <= 0) return null;
          return { ...i, quantity: nextQty };
        })
        .filter(Boolean) as CartLine[]
    );
  };

  const removeCartItem = (cartId: string) => {
    setCart((prev) => prev.filter((i) => i.cartId !== cartId));
  };

  const clearCart = () => {
    setCart([]);
    setAppliedPromo(null);
    setPromoCodeInput("");
    setPromoError(null);
    setManualDiscountActive(false);
    setManualDiscountValue("");
    setManualDiscountNote("");
    setCashAmountStr("");
    setInstapayAmountStr("");
    setCardAmountStr("");
  };

  // Subtotal in piasters
  const subtotal = useMemo(() => {
    return cart.reduce((sum, item) => sum + item.unitPrice * item.quantity, 0);
  }, [cart]);

  // Promotions evaluation
  const handleApplyPromoCode = async (codeToApply?: string) => {
    const code = (codeToApply ?? promoCodeInput).trim();
    if (!code) return;
    setPromoError(null);

    const domainCartItems: DomainCartItem[] = cart.map((item) => ({
      id: item.cartId,
      kind: item.kind,
      planId: item.planId,
      total: item.unitPrice * item.quantity,
    }));

    if (domainCartItems.length === 0) {
      setPromoError("السلة فارغة، يرجى إضافة عناصر أولاً");
      return;
    }

    const reasonMessages: Record<string, string> = {
      INACTIVE: "العرض غير نشط",
      NOT_STARTED: "العرض لم يبدأ بعد",
      EXPIRED: "انتهت صلاحية هذا العرض الترويجي",
      WRONG_CODE: "كود الخصم غير صحيح",
      MAX_USES_REACHED: "تم استنفاد الحد الأقصى لاستخدام الكوبون",
      MEMBER_LIMIT_REACHED: "العضو استنفد مرات الاستخدام المسموحة",
      NOTHING_ELIGIBLE: "لا توجد عناصر في السلة مشمولة بهذا العرض",
      BELOW_MIN_SUBTOTAL: "إجمالي السلة أقل من الحد الأدنى لتطبيق هذا الخصم",
    };

    try {
      const previewRes = await sellApi.previewPromotion({
        code,
        memberId: selectedMember?.id,
        items: domainCartItems.map((i) => ({
          id: i.id,
          kind: i.kind,
          planId: i.planId,
          total: i.total,
        })),
      });

      const promo =
        promotions.find((p) => p.id === previewRes.promotionId) ||
        promotions.find((p) => p.code?.trim().toLowerCase() === code.toLowerCase()) ||
        ({
          id: previewRes.promotionId,
          name: previewRes.promotionName,
          code,
          type: "FIXED",
          value: previewRes.discount,
          itemKinds: [],
          isActive: true,
          usedCount: 0,
        } as any);

      setAppliedPromo(promo);
      setManualDiscountActive(false);
      toast({
        title: "تم تطبيق الخصم بنجاح",
        description: `${previewRes.promotionName} (-${formatMoney(previewRes.discount)})`,
        variant: "success",
      });
    } catch (err: any) {
      const errCode = err?.response?.data?.code || err?.code;
      if (errCode && reasonMessages[errCode]) {
        setPromoError(reasonMessages[errCode]);
        setAppliedPromo(null);
        return;
      }

      // Fallback to local evaluatePromotion if backend unavailable
      const promo = promotions.find((p) => p.code?.trim().toLowerCase() === code.toLowerCase());
      if (!promo) {
        setPromoError("كود الخصم غير موجود");
        setAppliedPromo(null);
        return;
      }

      const result = evaluatePromotion({
        promo: {
          type: promo.type,
          value: promo.value,
          maxDiscount: promo.maxDiscount,
          minSubtotal: promo.minSubtotal,
          itemKinds: promo.itemKinds,
          planIds: promo.planIds || [],
          startsAt: promo.startsAt ? new Date(promo.startsAt) : null,
          endsAt: promo.endsAt ? new Date(promo.endsAt) : null,
          maxUses: promo.maxUses,
          perMemberLimit: promo.perMemberLimit,
          isActive: promo.isActive,
          code: promo.code,
        },
        items: domainCartItems,
        now: new Date(),
        enteredCode: code,
        totalRedemptions: promo.usedCount,
        memberRedemptions: 0,
      });

      if (!result.applicable) {
        setPromoError(reasonMessages[result.reason || ""] || "لا يمكن تطبيق هذا العرض");
        setAppliedPromo(null);
        return;
      }

      setAppliedPromo(promo);
      setManualDiscountActive(false);
      toast({
        title: "تم تطبيق الخصم بنجاح",
        description: `${promo.name} (-${formatMoney(result.discount)})`,
        variant: "success",
      });
    }
  };

  // Discount calculation
  const discountCalculation = useMemo(() => {
    if (subtotal <= 0) return { discount: 0, perItem: [] };

    // Case 1: Applied Promotion
    if (appliedPromo) {
      const domainCartItems: DomainCartItem[] = cart.map((item) => ({
        id: item.cartId,
        kind: item.kind,
        planId: item.planId,
        total: item.unitPrice * item.quantity,
      }));
      const res = evaluatePromotion({
        promo: {
          type: appliedPromo.type,
          value: appliedPromo.value,
          maxDiscount: appliedPromo.maxDiscount,
          minSubtotal: appliedPromo.minSubtotal,
          itemKinds: appliedPromo.itemKinds,
          planIds: appliedPromo.planIds || [],
          startsAt: appliedPromo.startsAt ? new Date(appliedPromo.startsAt) : null,
          endsAt: appliedPromo.endsAt ? new Date(appliedPromo.endsAt) : null,
          maxUses: appliedPromo.maxUses,
          perMemberLimit: appliedPromo.perMemberLimit,
          isActive: appliedPromo.isActive,
          code: appliedPromo.code,
        },
        items: domainCartItems,
        now: new Date(),
        enteredCode: appliedPromo.code,
        totalRedemptions: appliedPromo.usedCount,
        memberRedemptions: 0,
      });
      return { discount: res.discount, perItem: res.perItem };
    }

    // Case 2: Manual Discount
    if (manualDiscountActive) {
      const parsedVal = parseFloat(manualDiscountValue) || 0;
      let manualMinor =
        manualDiscountType === "fixed"
          ? toMinor(parsedVal)
          : Math.round((subtotal * parsedVal) / 100);

      manualMinor = Math.min(manualMinor, subtotal);
      if (manualMinor > 0) {
        const parts = allocateProRata(
          manualMinor,
          cart.map((i) => i.unitPrice * i.quantity)
        );
        return {
          discount: manualMinor,
          perItem: cart.map((i, idx) => ({ id: i.cartId, discount: parts[idx] ?? 0 })),
        };
      }
    }

    return { discount: 0, perItem: [] };
  }, [subtotal, appliedPromo, manualDiscountActive, manualDiscountType, manualDiscountValue, cart]);

  const discount = discountCalculation.discount;
  const netTotal = Math.max(0, subtotal - discount);

  // Wallet calculation
  const walletBalance = memberWallet ? memberWallet.balance : 0;
  const walletPlan = useMemo(() => {
    if (!useWallet || walletBalance <= 0 || netTotal <= 0) {
      return { fromWallet: 0, remainingDue: netTotal };
    }
    return planWalletUse({
      balance: walletBalance,
      due: netTotal,
      autoApply: true,
    });
  }, [useWallet, walletBalance, netTotal]);

  const fromWallet = walletPlan.fromWallet;
  const dueAfterWallet = walletPlan.remainingDue;

  // Tendered amounts
  const cashPiasters = toMinor(parseFloat(cashAmountStr) || 0);
  const instapayPiasters = toMinor(parseFloat(instapayAmountStr) || 0);
  const cardPiasters = toMinor(parseFloat(cardAmountStr) || 0);
  const otherTendered = cashPiasters + instapayPiasters + cardPiasters;

  // Settle tender (handling overpayment excess to wallet)
  const tenderSettlement = useMemo(() => {
    return settleTender({
      due: dueAfterWallet,
      tendered: otherTendered,
    });
  }, [dueAfterWallet, otherTendered]);

  const totalCollected = fromWallet + tenderSettlement.applied;
  const remainingDue = Math.max(0, netTotal - totalCollected);
  const excessCreditToWallet = tenderSettlement.walletCredit;

  // Subscription Activation Decision
  const activation = useMemo(() => {
    const subItems = cart.filter((i) => i.kind === "SUBSCRIPTION");
    if (subItems.length === 0) return null;

    // Use minimum upfront from the plan (e.g. 50%)
    const minPercent = subItems[0]?.minUpfrontPercent ?? 50;
    const subTotalNet = subItems.reduce((s, item) => {
      const itemDisc = discountCalculation.perItem.find((p) => p.id === item.cartId)?.discount || 0;
      return s + (item.unitPrice * item.quantity - itemDisc);
    }, 0);

    const allocatedCollected = allocateAcrossItems(totalCollected, [subTotalNet])[0] ?? 0;

    const dec = activationDecision({
      total: subTotalNet,
      collected: allocatedCollected,
      minUpfrontPercent: minPercent,
    });

    // Check balance due date if remaining balance
    const dueDate = balanceDueDate({
      startDate: new Date("2026-11-04"),
      durationDays: subItems[0]?.durationDays || 30,
      dueAfterDays: 14,
      dueAfterPercent: 20,
    });

    return {
      ...dec,
      minPercent,
      dueDateFormatted: dueDate ? dueDate.toISOString().slice(0, 10) : null,
    };
  }, [cart, discountCalculation, totalCollected]);

  // Core Invoice Checkout Execution
  const executeInvoiceCheckout = async (opts?: { skipFitnessRotation?: boolean }): Promise<InvoiceDetail> => {
    const paymentRows: { method: "CASH" | "INSTAPAY" | "CARD"; amount: Minor; reference?: string }[] = [];
    if (cashPiasters > 0) paymentRows.push({ method: "CASH", amount: cashPiasters });
    if (instapayPiasters > 0)
      paymentRows.push({ method: "INSTAPAY", amount: instapayPiasters, reference: instapayRef });
    if (cardPiasters > 0) paymentRows.push({ method: "CARD", amount: cardPiasters });

    const hasWalkInGuestData =
      !selectedMember &&
      Boolean(walkInName.trim() || walkInPhone.trim() || walkInNationalId.trim());

    const invoice = await sellApi.createInvoice({
      memberId: selectedMember?.id || null,
      visitor: hasWalkInGuestData
        ? {
            id: walkInVisitorId,
            name: walkInName.trim(),
            phone: walkInPhone.trim(),
            nationalId: walkInNationalId.trim() || null,
          }
        : null,
      checkInVisitor: hasWalkInGuestData ? walkInAutoCheckIn : false,
      items: cart.map((i) => ({
        kind: i.kind,
        planId: i.planId,
        serviceId: i.serviceId,
        productId: i.productId,
        coachId: i.kind === "SERVICE" ? i.coachId || null : undefined,
        isAiPlan: i.isAiPlan ? true : undefined,
        description:
          i.isAiPlan
            ? i.title
            : i.kind === "SERVICE" && i.coachName
            ? `${i.title} · ${i.coachName}`
            : undefined,
        quantity: i.quantity,
        unitPrice: i.unitPrice,
        subscription:
          i.kind === "SUBSCRIPTION"
            ? {
                startDate: i.startDate,
                coachId: i.coachId,
                countInRotation: i.countInRotation,
                overrideReason: i.overrideReason,
                classSlotIds: i.classSlotId ? [i.classSlotId] : undefined,
                freezeMaxCount: i.freezeMaxCount,
                freezeMaxTotalDays: i.freezeMaxTotalDays,
                skipFitnessRotation: opts?.skipFitnessRotation,
              }
            : undefined,
      })),
      promotionId: appliedPromo?.id,
      promotionCode: appliedPromo?.code,
      manualDiscount: manualDiscountActive
        ? {
            amount: discount,
            note: manualDiscountNote,
          }
        : null,
      payments: paymentRows,
      useWallet,
      note:
        invoiceNote ||
        (hasWalkInGuestData
          ? `سيشن / زائر: ${walkInName.trim()} (${walkInPhone.trim()})${
              walkInNationalId.trim() ? ` · قومي: ${walkInNationalId.trim()}` : ""
            }`
          : null),
    });

    setCompletedInvoice(invoice);
    setPrintModalOpen(true);
    clearCart();
    if (hasWalkInGuestData) {
      setWalkInVisitorId(null);
      setWalkInName("");
      setWalkInPhone("");
      setWalkInNationalId("");
      setWalkInSearch("");
      setWalkInSearchResults([]);
    }
    if (selectedMember) {
      handleSelectMember(selectedMember);
    }

    toast({
      title: (invoice as any).checkedIn
        ? "تم الدفع وتسجيل الدخول للصالة بنجاح!"
        : "تم إصدار الفاتورة بنجاح!",
      description: `فاتورة رقم #${invoice.number} · تم تحصيل ${formatMoney(invoice.collectedAmount)}${
        (invoice as any).checkedIn ? " · تم تسجيل دخول العميل في سجل الصالة" : ""
      }`,
      variant: "success",
    });

    if (invoice.rotation) {
      if (invoice.rotation.status === "PENDING") {
        toast({
          title: "ترشيح المدرب في الدور",
          description: `تم ترشيح الكابتن ${invoice.rotation.coachName} للمتدرب الجديد، بانتظار موافقته`,
          variant: "success",
        });
      } else {
        toast({
          title: "تنبيه: لا يوجد مدرب متاح على الوردية",
          description: "تعذر ترشيح كابتن في الدور، يرجى التعيين اليدوي للمتدرب الجديد",
          variant: "warning",
        });
      }
    }

    return invoice;
  };

  // Checkout Handler (intercepts first-time subscription to take fitness intake & coach assignment)
  const handleCheckout = async () => {
    if (!currentShift || currentShift.status !== "OPEN") {
      toast({
        title: "الوردية مغلقة",
        description: "يجب فتح الوردية وتسجيل العهدة النقدية أولاً لإتمام عمليات البيع",
        variant: "error",
      });
      return;
    }

    if (cart.length === 0) {
      toast({
        title: "السلة فارغة",
        description: "يرجى إضافة عناصر إلى الفاتورة أولاً",
        variant: "warning",
      });
      return;
    }

    const hasSub = cart.some((i) => i.kind === "SUBSCRIPTION");
    const hasAiPlan = cart.some((i) => i.isAiPlan);
    if ((hasSub || hasAiPlan) && !selectedMember) {
      toast({
        title: "تحديد العضو مطلوب",
        description:
          "لا يمكن شراء اشتراكات أو خطط الذكاء الاصطناعي للزائر (Walk-in)، يرجى تحديد عضو مسجل",
        variant: "error",
      });
      return;
    }

    // Validate walk-in guest fields when any guest detail is entered
    if (!selectedMember && (walkInName.trim() || walkInPhone.trim() || walkInNationalId.trim())) {
      if (walkInName.trim().length < 2) {
        toast({
          title: "اسم الزائر مطلوب",
          description: "يرجى إدخال الاسم بالكامل لعميل السيشن / الزائر",
          variant: "warning",
        });
        return;
      }
      if (walkInPhone.trim().length < 10) {
        toast({
          title: "رقم الموبايل غير صالح",
          description: "يرجى إدخال رقم موبايل صحيح (10 أرقام على الأقل)",
          variant: "warning",
        });
        return;
      }
      if (walkInNationalId.trim().length < 6) {
        toast({
          title: "الرقم القومي مطلوب",
          description: "يرجى إدخال الرقم القومي لتسجيل بيانات الزائر والدخول",
          variant: "warning",
        });
        return;
      }
    }

    if (manualDiscountActive) {
      const valResult = validateManualDiscount({
        subtotal,
        discount: discount,
        note: manualDiscountNote,
      });
      if (valResult === "NOTE_REQUIRED") {
        toast({
          title: "سبب الخصم اليدوي مطلوب",
          description: "يجب إدخال سبب/ملاحظة واضحة للخصم اليدوي",
          variant: "error",
        });
        return;
      }
      if (valResult === "EXCEEDS_SUBTOTAL") {
        toast({
          title: "قيمة الخصم غير صالحة",
          description: "قيمة الخصم تتجاوز إجمالي الفاتورة",
          variant: "error",
        });
        return;
      }
    }

    // Intercept: If buying a subscription for the first time, open Fitness Profile Intake Dialog
    // ONLY for GYM plans! (Rotation & fitness intake apply strictly to GYM plans, not PT or CLASS)
    // And ONLY if the member is new (no prior subscriptions and no existing fitness profile).
    const subItem = cart.find((i) => i.kind === "SUBSCRIPTION");
    const plan = subItem ? plans.find((p) => p.id === subItem.planId) : null;
    const isGymPlan = plan?.kind === "GYM";

    if (hasSub && selectedMember && isGymPlan) {
      let hasPriorSubs = ((selectedMember as any).subscriptions?.length ?? 0) > 0;
      if (!hasPriorSubs && (selectedMember as any).subscriptions === undefined) {
        try {
          const mData = await membersApi.getMemberById(selectedMember.id);
          if ((mData?.subscriptions?.length ?? 0) > 0) {
            hasPriorSubs = true;
          }
        } catch {
          // ignore
        }
      }

      if (!hasPriorSubs) {
        try {
          const profile = await coachOpsApi.getFitnessProfile(selectedMember.id);
          if (!profile || !profile.id) {
            setIntakePlanName(subItem?.title || "اشتراك جديد");
            setIsIntakeModalOpen(true);
            return;
          }
        } catch {
          setIntakePlanName(subItem?.title || "اشتراك جديد");
          setIsIntakeModalOpen(true);
          return;
        }
      }
    }

    try {
      await executeInvoiceCheckout();
    } catch (err: any) {
      const errCode = err?.code;
      const desc = errCode && t(`errors.${errCode}`) !== `errors.${errCode}`
        ? t(`errors.${errCode}`)
        : (err?.message || String(err));
      toast({
        title: "فشل إتمام البيع",
        description: desc,
        variant: "error",
      });
    }
  };

  // Handler for Confirming Fitness Profile Intake and proceeding to Checkout
  const handleConfirmIntakeAndCheckout = async (intakeData: IntakeData) => {
    if (!selectedMember) return;
    try {
      const isNoCoach = intakeData.assignmentMode === "NONE";
      const finalNotes = [
        intakeData.jobNature ? `طبيعة العمل: ${intakeData.jobNature}` : "",
        isNoCoach ? "[NO_COACH] العضو لا يرغب في تعيين كابتن (تخطي جلسة التعارف والتقييم)" : "",
        intakeData.notes,
      ]
        .filter(Boolean)
        .join(" · ");

      // 1. Save fitness profile intake info
      await coachOpsApi.updateFitnessProfile(selectedMember.id, {
        previousGymExperience: intakeData.previousGymExperience,
        medicalConditions: intakeData.medicalConditions,
        injuries: intakeData.injuries,
        goals: intakeData.goals,
        notes: finalNotes,
      });

      // 2. Execute Checkout (skip automatic rotation when MANUAL override is chosen so no coach loses a turn!)
      await executeInvoiceCheckout({
        skipFitnessRotation: intakeData.assignmentMode === "MANUAL" && Boolean(intakeData.manualCoachId),
      });

      // 3. If Manual assignment was chosen (either Rotation Override OR Outside Rotation), assign coach explicitly
      if (intakeData.assignmentMode === "MANUAL" && intakeData.manualCoachId) {
        const profile = await coachOpsApi.getFitnessProfile(selectedMember.id);
        if (profile?.id) {
          await coachOpsApi.assignManually(profile.id, {
            coachId: intakeData.manualCoachId,
            countInRotation: Boolean(intakeData.countInRotation),
            overrideReason: intakeData.overrideReason || null,
          });
          const coachObj = coaches.find((c) => c.id === intakeData.manualCoachId);
          toast({
            title: intakeData.countInRotation
              ? "تم تعيين الكابتن (روتيشن يدوي — محسوب دور 🎯)"
              : "تم تعيين الكابتن (خارج الروتيشن)",
            description: intakeData.countInRotation
              ? `تم تعيين الكابتن ${coachObj?.name || ""} ونقله لآخر طابور الفيتنس بروفايل`
              : `تم تعيين الكابتن ${coachObj?.name || ""} بدون التأثير على طابور الروتيشن`,
            variant: "success",
          });
        }
      } else if (isNoCoach) {
        toast({
          title: "تم حفظ الملف البدني وتفعيل الاشتراك",
          description: "تم تخطي ترشيح الكابتن بناءً على رغبة العضو",
          variant: "success",
        });
      }

      setIsIntakeModalOpen(false);
    } catch (err: any) {
      const errCode = err?.code;
      const desc = errCode && t(`errors.${errCode}`) !== `errors.${errCode}`
        ? t(`errors.${errCode}`)
        : (err?.message || String(err));
      toast({
        title: "فشل إتمام البيع والملف البدني",
        description: desc,
        variant: "error",
      });
      throw err;
    }
  };

  // Collect Balance action
  const handleOpenCollectBalance = async (forMember?: Member | null) => {
    if (!currentShift || currentShift.status !== "OPEN") {
      toast({
        title: "لا توجد وردية مفتوحة",
        description: "يجب فتح وردية أولاً لتسجيل أي متحصلات نقدية والتعرف على المستلم والوردية",
        variant: "warning",
      });
      openShiftModal();
      return;
    }

    try {
      const invs = await sellApi.listInvoices();
      let openInvs = invs.filter((i: InvoiceDetail) => i.status === "OPEN" && i.remainingAmount > 0);

      const targetMember = forMember || selectedMember;
      if (targetMember) {
        const memberInvs = openInvs.filter((i: InvoiceDetail) => i.memberId === targetMember.id);
        if (memberInvs.length > 0) {
          openInvs = memberInvs;
        }
      }

      setRecentInvoicesList(openInvs);
      if (openInvs.length > 0 && openInvs[0]) {
        setSelectedInvoiceToPay(openInvs[0]);
        setCollectAmountStr(fromMinor(openInvs[0].remainingAmount).toString());
      } else {
        setSelectedInvoiceToPay(null);
        setCollectAmountStr("");
      }
      setCollectBalanceModalOpen(true);
    } catch (err) {
      toast({ title: "خطأ", description: String(err), variant: "error" });
    }
  };

  const handleConfirmCollectPayment = async () => {
    if (!currentShift || currentShift.status !== "OPEN") {
      toast({
        title: "لا توجد وردية مفتوحة",
        description: "يجب فتح وردية أولاً لتسجيل أي متحصلات نقدية والتعرف على المستلم والوردية",
        variant: "warning",
      });
      openShiftModal();
      return;
    }

    if (!selectedInvoiceToPay) return;
    const amountMinor = toMinor(parseFloat(collectAmountStr) || 0);
    if (amountMinor <= 0) {
      toast({ title: "المبلغ غير صالح", description: "يرجى إدخال مبلغ صحيح", variant: "warning" });
      return;
    }
    try {
      const updated = await sellApi.collectPayment(selectedInvoiceToPay.id, {
        payments: [{ method: collectMethod, amount: amountMinor }],
      });
      toast({
        title: "تم التحصيل بنجاح",
        description: `تم سداد ${formatMoney(amountMinor)} على الفاتورة #${updated.number}`,
        variant: "success",
      });
      setCollectBalanceModalOpen(false);
      if (selectedMember) handleSelectMember(selectedMember);
    } catch (err: any) {
      toast({ title: "فشل التحصيل", description: err.message || String(err), variant: "error" });
    }
  };

  // Voucher submission
  const handleCreateVoucher = async () => {
    if (!currentShift || currentShift.status !== "OPEN") {
      toast({
        title: "لا توجد وردية مفتوحة",
        description: "يجب فتح وردية أولاً لتسجيل سندات القبض أو الصرف",
        variant: "warning",
      });
      openShiftModal();
      return;
    }

    const amountMinor = toMinor(parseFloat(voucherAmountStr) || 0);
    if (amountMinor <= 0 || !voucherReason.trim()) {
      toast({
        title: "بيانات ناقصة",
        description: "يرجى كتابة المبلغ والسبب بوضوح",
        variant: "warning",
      });
      return;
    }
    try {
      const v = await sellApi.createVoucher({
        type: voucherType,
        method: voucherMethod,
        amount: amountMinor,
        reason: voucherReason,
        memberId: selectedMember?.id || null,
        creditToWallet: voucherCreditWallet,
      });
      toast({
        title: voucherType === "RECEIPT" ? "تم إصدار سند القبض" : "تم إصدار سند الصرف",
        description: `المبلغ: ${formatMoney(v.amount)} · ${v.reason}`,
        variant: "success",
      });
      setVouchersModalOpen(false);
      setVoucherAmountStr("");
      setVoucherReason("");
      if (selectedMember) handleSelectMember(selectedMember);
    } catch (err: any) {
      toast({ title: "خطأ في إنشاء السند", description: err.message || String(err), variant: "error" });
    }
  };

  return (
    <div className="flex flex-col h-full min-h-[calc(100vh-3.5rem)] lg:h-[calc(100vh-3.5rem)] lg:overflow-hidden bg-[#F2F4F1] text-[#14181F]">
      {/* Top Header / Bar */}
      <header className="bg-white border-b border-[#E1E5DF] p-4 md:px-8 flex flex-col md:flex-row items-start md:items-center justify-between gap-4 shrink-0">
        <div className="flex items-center gap-3">
          <div className="h-10 w-10 rounded-xl bg-[#14181F] text-[#C6F24E] flex items-center justify-center font-black">
            <ShoppingBag className="h-5 w-5" />
          </div>
          <div>
            <h1 className="text-[20px] font-bold tracking-tight">نقطة البيع والاشتراكات (POS)</h1>
            <p className="text-[13px] text-[#5B6470]">
              إصدار فواتير الاشتراكات والخدمات والمنتجات وتطبيق الخصومات والمحفظة
            </p>
          </div>
        </div>

        {/* Quick Actions & Presets */}
        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => handleOpenCollectBalance()}
            className="border-[#E1E5DF] text-[13px] font-semibold"
          >
            <RotateCcw className="h-4 w-4 me-1.5 text-blue-600" />
            تحصيل متبقي
          </Button>

          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              if (!currentShift || currentShift.status !== "OPEN") {
                toast({
                  title: "لا توجد وردية مفتوحة",
                  description: "يجب فتح وردية أولاً لتسجيل سندات القبض أو الصرف",
                  variant: "warning",
                });
                openShiftModal();
                return;
              }
              setVouchersModalOpen(true);
            }}
            className="border-[#E1E5DF] text-[13px] font-semibold"
          >
            <Receipt className="h-4 w-4 me-1.5 text-emerald-600" />
            سند قبض / صرف
          </Button>
        </div>
      </header>

      {/* Main 2-Column POS Layout */}
      <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-[1fr_440px] xl:grid-cols-[1fr_480px] lg:overflow-hidden">
        {/* Left Column: Catalog & Item Selection */}
        <main className="p-4 md:p-6 flex flex-col gap-5 border-e border-[#E1E5DF] overflow-y-auto min-h-0">
          {/* Customer Selection Banner (Barcode Scanner / Live Search / Member Info) */}
          <div className="bg-white rounded-2xl border border-[#E1E5DF] p-3.5 md:p-4 shadow-subtle">
            {selectedMember && !isWalkIn ? (
              /* State 1: Member Selected */
              <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-3">
                <div className="flex items-center gap-3.5 flex-1 min-w-0">
                  <div className="h-12 w-12 rounded-full bg-[#14181F] text-[#C6F24E] flex items-center justify-center font-black text-lg shrink-0">
                    {selectedMember.name.charAt(0)}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-[11px] font-bold text-[#5B6470] uppercase">العميل:</span>
                      <b className="text-[16px] font-black text-[#14181F] truncate">{selectedMember.name}</b>
                      <span className="font-mono text-xs bg-[#14181F] text-[#C6F24E] px-2.5 py-0.5 rounded-md font-bold flex items-center gap-1.5 shrink-0">
                        <Barcode className="h-3.5 w-3.5" />
                        {selectedMember.code}
                      </span>
                      {getMemberStatusBadge(selectedMember)}
                    </div>

                    <div className="flex flex-wrap items-center gap-2.5 mt-2 text-xs">
                      {selectedMember.phone && (
                        <span className="text-[#5B6470] font-mono">الهاتف: {selectedMember.phone}</span>
                      )}
                      <span className="font-bold text-emerald-700 bg-emerald-50 px-2.5 py-1 rounded-lg border border-emerald-200 flex items-center gap-1.5 shadow-xs">
                        <WalletIcon className="h-3.5 w-3.5 text-emerald-600" />
                        <span>رصيد المحفظة: <b>{formatMoney(walletBalance)}</b></span>
                      </span>

                      {selectedMember.totalRemainingDebt && selectedMember.totalRemainingDebt > 0 ? (
                        <span className="font-bold text-red-700 bg-red-50 px-2.5 py-1 rounded-lg border border-red-200 flex items-center gap-1.5 shadow-xs">
                          <AlertTriangle className="h-3.5 w-3.5 text-red-600 shrink-0" />
                          <span>المتبقي المستحق: <b className="font-mono text-[13px]">{formatMoney(selectedMember.totalRemainingDebt || 0)}</b></span>
                        </span>
                      ) : (
                        <span className="text-gray-500 bg-gray-50 px-2.5 py-1 rounded-lg border border-gray-200 text-xs flex items-center gap-1">
                          <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500" />
                          <span>لا توجد مديونية متبقية</span>
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0 self-end md:self-center">
                  {Boolean(selectedMember.totalRemainingDebt && selectedMember.totalRemainingDebt > 0) && (
                    <button
                      type="button"
                      onClick={() => handleOpenCollectBalance(selectedMember)}
                      className="h-9 px-3.5 bg-red-600 hover:bg-red-700 text-white rounded-xl text-xs font-black flex items-center gap-1.5 shadow-sm transition-all cursor-pointer animate-pulse-once"
                      title="تحصيل المبلغ المتبقي على العضو فوراً"
                    >
                      <CreditCard className="h-4 w-4" />
                      <span>تحصيل المتبقي ({formatMoney(selectedMember.totalRemainingDebt || 0)})</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => {
                      setSelectedMember(null);
                      setMemberWallet(null);
                      setTimeout(() => memberSearchInputRef.current?.focus(), 50);
                    }}
                    className="h-9 px-3 bg-[#F2F4F1] hover:bg-[#E1E5DF] text-[#14181F] rounded-xl text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer"
                    title="تغيير العضو أو مسح باركود آخر"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    <span>تغيير / مسح باركود</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setIsWalkIn(true);
                      setSelectedMember(null);
                      setMemberWallet(null);
                    }}
                    className="h-9 px-3 bg-white border border-[#E1E5DF] hover:bg-[#F2F4F1] text-[#5B6470] hover:text-[#14181F] rounded-xl text-xs font-semibold transition-colors cursor-pointer"
                  >
                    عميل زائر
                  </button>
                </div>
              </div>
            ) : isWalkIn ? (
              /* State 2: Walk-In / Single-Session Guest Selected */
              <div className="space-y-3">
                <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-3">
                  <div className="flex items-center gap-3.5 flex-1 min-w-0">
                    <div className="h-12 w-12 rounded-full bg-[#14181F] text-[#C6F24E] flex items-center justify-center font-black shrink-0">
                      <Ticket className="h-5 w-5" />
                    </div>
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <b className="text-[15px] font-black text-[#14181F]">عميل زائر / سيشن واحدة (Walk-in)</b>
                        <span className="text-[11px] bg-slate-100 text-slate-700 px-2 py-0.5 rounded-full border border-slate-200 font-bold">
                          خدمات ومنتجات فقط
                        </span>
                      </div>
                      <p className="text-xs text-[#5B6470] mt-0.5">
                        أدخل بيانات العميل (الاسم، الهاتف، الرقم القومي) لتسجيله تلقائياً وعمل تسجيل دخول فوري عند الدفع، أو اتركها فارغة للبيع السريع.
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0 self-end md:self-center">
                    <button
                      type="button"
                      onClick={() => {
                        setIsWalkIn(false);
                        setTimeout(() => memberSearchInputRef.current?.focus(), 50);
                      }}
                      className="h-9 px-3.5 bg-[#14181F] text-[#C6F24E] hover:bg-black rounded-xl text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer"
                    >
                      <Barcode className="h-4 w-4" />
                      <span>مسح باركود عضو</span>
                    </button>
                  </div>
                </div>

                {/* Guest registration & returning visitor lookup */}
                <div className="p-3 bg-[#F6F8F5] border border-[#E1E5DF] rounded-xl space-y-2.5">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div className="relative flex-1 max-w-sm">
                      <Search className="absolute start-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-[#5B6470]" />
                      <input
                        type="text"
                        value={walkInSearch}
                        onChange={(e) => setWalkInSearch(e.target.value)}
                        placeholder="استرجاع زائر سابق (بالهاتف / الاسم / الرقم القومي)..."
                        className="w-full h-8 ps-8 pe-7 bg-white border border-[#E1E5DF] rounded-lg text-xs focus:outline-none focus:border-[#14181F]"
                      />
                      {isSearchingWalkIn && (
                        <Loader2 className="absolute end-2 top-1/2 -translate-y-1/2 h-3.5 w-3.5 animate-spin text-[#5B6470]" />
                      )}

                      {walkInSearchResults.length > 0 && (
                        <div className="absolute top-full start-0 end-0 mt-1 bg-white border border-[#E1E5DF] rounded-xl shadow-xl z-40 max-h-44 overflow-y-auto divide-y divide-gray-100">
                          {walkInSearchResults.map((v) => (
                            <button
                              key={v.id}
                              type="button"
                              onClick={() => {
                                setWalkInVisitorId(v.id);
                                setWalkInName(v.name);
                                setWalkInPhone(v.phone);
                                setWalkInNationalId(v.nationalId || "");
                                setWalkInSearch("");
                                setWalkInSearchResults([]);
                              }}
                              className="w-full text-start px-3 py-2 hover:bg-[#F2F4F1] flex items-center justify-between gap-2 text-xs cursor-pointer"
                            >
                              <div className="min-w-0">
                                <span className="font-bold text-[#14181F] block truncate">{v.name}</span>
                                <span className="text-[11px] text-[#5B6470] font-mono">
                                  {v.phone}
                                  {v.nationalId ? ` · قومي: ${v.nationalId}` : ""}
                                </span>
                              </div>
                              {v._count?.attendances ? (
                                <span className="text-[10px] font-bold bg-[#C6F24E]/40 text-[#14181F] px-2 py-0.5 rounded-full shrink-0">
                                  {v._count.attendances} زيارة
                                </span>
                              ) : null}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>

                    <label className="inline-flex items-center gap-2 text-xs font-bold text-[#14181F] cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={walkInAutoCheckIn}
                        onChange={(e) => setWalkInAutoCheckIn(e.target.checked)}
                        className="w-4 h-4 rounded border-gray-300 text-[#14181F] focus:ring-0"
                      />
                      <span>تسجيل دخول فوري للصالة بعد الدفع</span>
                    </label>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
                    <div className="relative">
                      <User className="absolute start-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-[#5B6470]" />
                      <input
                        type="text"
                        value={walkInName}
                        onChange={(e) => {
                          setWalkInName(e.target.value);
                          if (walkInVisitorId) setWalkInVisitorId(null);
                        }}
                        placeholder="الاسم بالكامل..."
                        className="w-full h-9 ps-8 pe-3 bg-white border border-[#E1E5DF] rounded-lg text-xs font-semibold text-[#14181F] focus:outline-none focus:border-[#14181F]"
                      />
                    </div>

                    <div className="relative">
                      <Phone className="absolute start-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-[#5B6470]" />
                      <input
                        type="tel"
                        value={walkInPhone}
                        onChange={(e) => {
                          setWalkInPhone(e.target.value);
                          if (walkInVisitorId) setWalkInVisitorId(null);
                        }}
                        placeholder="رقم التليفون (01xxxxxxxxx)"
                        className="w-full h-9 ps-8 pe-3 bg-white border border-[#E1E5DF] rounded-lg text-xs font-mono font-semibold text-[#14181F] focus:outline-none focus:border-[#14181F]"
                      />
                    </div>

                    <div className="relative">
                      <IdCard className="absolute start-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-[#5B6470]" />
                      <input
                        type="text"
                        inputMode="numeric"
                        maxLength={20}
                        value={walkInNationalId}
                        onChange={(e) =>
                          setWalkInNationalId(e.target.value.replace(/[^\d]/g, ""))
                        }
                        placeholder="الرقم القومي (14 رقم)"
                        className="w-full h-9 ps-8 pe-3 bg-white border border-[#E1E5DF] rounded-lg text-xs font-mono font-semibold text-[#14181F] focus:outline-none focus:border-[#14181F]"
                      />
                    </div>
                  </div>
                </div>
              </div>
            ) : (
              /* State 3: No Member Selected - Barcode Scanner & Search Active */
              <div className="flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-3">
                {/* Barcode Search Form */}
                <div className="relative flex-1 min-w-0">
                  <form onSubmit={handleBarcodeSubmit} className="relative flex items-center">
                    <Barcode className="absolute start-3.5 top-1/2 -translate-y-1/2 h-5 w-5 text-[#14181F]" />
                    <input
                      ref={memberSearchInputRef}
                      type="text"
                      value={memberBarcodeQuery}
                      onChange={(e) => {
                        setMemberBarcodeQuery(e.target.value);
                        setShowMemberDropdown(true);
                        setHighlightedIndex(0);
                      }}
                      onFocus={() => setShowMemberDropdown(true)}
                      onKeyDown={(e) => {
                        if (e.key === "ArrowDown") {
                          e.preventDefault();
                          setHighlightedIndex((prev) => Math.min(prev + 1, displayMemberOptions.length - 1));
                        } else if (e.key === "ArrowUp") {
                          e.preventDefault();
                          setHighlightedIndex((prev) => Math.max(prev - 1, 0));
                        } else if (e.key === "Enter") {
                          if (highlightedIndex >= 0 && displayMemberOptions[highlightedIndex]) {
                            e.preventDefault();
                            const pick = displayMemberOptions[highlightedIndex];
                            handleSelectMember(pick);
                            toast({
                              title: "تم تحديد العضو",
                              description: `${pick.name} (${pick.code})`,
                              variant: "success",
                            });
                          } else {
                            handleBarcodeSubmit(e);
                          }
                        } else if (e.key === "Escape") {
                          setShowMemberDropdown(false);
                        }
                      }}
                      placeholder="امسح الباركود بجهاز القارئ، أو اكتب الكود / الهاتف / الاسم..."
                      className="w-full h-11 ps-11 pe-24 bg-[#F2F4F1] border-2 border-[#14181F] rounded-xl text-[13px] md:text-sm font-semibold text-[#14181F] placeholder:text-[#5B6470] focus:outline-none focus:ring-4 focus:ring-[#C6F24E]/40 focus:bg-white transition-all"
                      autoFocus
                      autoComplete="off"
                    />

                    {/* End actions inside input */}
                    <div className="absolute end-1.5 flex items-center gap-1">
                      {isSearchingMember && (
                        <Loader2 className="h-4 w-4 text-[#5B6470] animate-spin me-1" />
                      )}
                      {memberBarcodeQuery && (
                        <button
                          type="button"
                          onClick={() => {
                            setMemberBarcodeQuery("");
                            memberSearchInputRef.current?.focus();
                          }}
                          className="p-1 hover:bg-[#E1E5DF] rounded-full text-[#5B6470] transition-colors"
                          title="مسح النص"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      )}
                      <button
                        type="submit"
                        className="h-8 px-3 bg-[#14181F] text-[#C6F24E] text-xs font-bold rounded-lg hover:bg-black transition-colors flex items-center gap-1 cursor-pointer"
                      >
                        مسح
                      </button>
                    </div>
                  </form>

                  {/* Dropdown Live Suggestions */}
                  {showMemberDropdown && (
                    <div
                      ref={memberDropdownRef}
                      onScroll={(e) => {
                        const el = e.currentTarget;
                        if (el.scrollTop + el.clientHeight >= el.scrollHeight - 48) {
                          loadMoreDropdownMembers();
                        }
                      }}
                      className="absolute top-full start-0 end-0 mt-1.5 bg-white border border-[#E1E5DF] rounded-xl shadow-2xl z-50 max-h-72 overflow-y-auto"
                    >
                      {displayMemberOptions.length > 0 ? (
                        <div className="p-1.5">
                          <div className="px-3 py-1 text-[11px] font-bold text-[#5B6470] bg-[#F2F4F1] rounded-lg mb-1 flex items-center justify-between">
                            <span>امسح الباركود أو اختر العضو (Enter للتأكيد)</span>
                            <span>
                              {displayMemberOptions.length}
                              {(memberBarcodeQuery.trim().length >= 2 ? searchTotal : membersTotal) > displayMemberOptions.length
                                ? ` / ${memberBarcodeQuery.trim().length >= 2 ? searchTotal : membersTotal}`
                                : ""}{" "}
                              عضو
                            </span>
                          </div>
                          {displayMemberOptions.map((m, idx) => (
                            <button
                              key={m.id}
                              type="button"
                              onClick={() => {
                                handleSelectMember(m);
                                toast({
                                  title: "تم تحديد العضو",
                                  description: `${m.name} (${m.code})`,
                                  variant: "success",
                                });
                              }}
                              className={`w-full text-start p-2.5 rounded-lg flex items-center justify-between gap-3 transition-colors cursor-pointer ${
                                idx === highlightedIndex
                                  ? "bg-[#14181F] text-white"
                                  : "hover:bg-[#F2F4F1] text-[#14181F]"
                              }`}
                            >
                              <div className="flex items-center gap-2.5 min-w-0">
                                <div
                                  className={`h-8 w-8 rounded-full flex items-center justify-center font-bold text-xs shrink-0 ${
                                    idx === highlightedIndex
                                      ? "bg-white/20 text-white"
                                      : "bg-[#F2F4F1] text-[#14181F]"
                                  }`}
                                >
                                  {m.name.charAt(0)}
                                </div>
                                <div className="min-w-0">
                                  <b className="text-sm block truncate">{m.name}</b>
                                  <span
                                    className={`text-xs block ${
                                      idx === highlightedIndex ? "text-white/80" : "text-[#5B6470]"
                                    }`}
                                  >
                                    {m.phone || "بدون هاتف"}
                                  </span>
                                </div>
                              </div>
                              <div className="flex items-center gap-2 shrink-0">
                                <span
                                  className={`font-mono text-xs font-bold px-2 py-0.5 rounded flex items-center gap-1 ${
                                    idx === highlightedIndex
                                      ? "bg-white/20 text-[#C6F24E]"
                                      : "bg-[#14181F] text-[#C6F24E]"
                                  }`}
                                >
                                  <Barcode className="h-3 w-3" />
                                  {m.code}
                                </span>
                              </div>
                            </button>
                          ))}
                          {(isLoadingMoreMembers || isLoadingMoreSearch) && (
                            <div className="py-2 flex items-center justify-center gap-2 text-xs text-[#5B6470]">
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                              <span>جاري تحميل المزيد...</span>
                            </div>
                          )}
                        </div>
                      ) : (
                        <div className="p-4 text-center">
                          <p className="text-sm text-[#5B6470] mb-2.5 font-medium">
                            لم يتم العثور على عضو بهذا الباركود أو الكود
                          </p>
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => {
                              setShowMemberDropdown(false);
                              setIsCreateMemberOpen(true);
                            }}
                            className="text-xs font-bold"
                          >
                            <UserPlus className="h-3.5 w-3.5 me-1" />
                            تسجيل عضو جديد بالباركود
                          </Button>
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {/* Quick actions alongside search */}
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      setIsWalkIn(true);
                      setSelectedMember(null);
                      setMemberWallet(null);
                      setShowMemberDropdown(false);
                      if (activeTab === "plans") {
                        setActiveTab("services");
                      }
                    }}
                    className="h-11 px-3.5 bg-white border border-[#E1E5DF] hover:bg-[#F2F4F1] rounded-xl text-xs font-bold text-[#14181F] flex items-center gap-1.5 shrink-0 transition-colors cursor-pointer"
                    title="سيشن واحدة أو مبيعات سريعة للمنتجات والخدمات لعميل غير مشترك"
                  >
                    <Ticket className="h-4 w-4 text-[#5B6470]" />
                    <span>عميل زائر / سيشن</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setIsCreateMemberOpen(true)}
                    className="h-11 px-3.5 bg-[#C6F24E] hover:bg-[#b5e23d] text-[#14181F] border border-[#14181F]/20 rounded-xl text-xs font-black flex items-center gap-1.5 shrink-0 transition-colors cursor-pointer shadow-sm"
                    title="تسجيل عضو جديد وإصدار باركود له"
                  >
                    <UserPlus className="h-4 w-4" />
                    <span>+ عضو جديد</span>
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Catalog Tabs & Search */}
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
            <div className="flex items-center gap-1 bg-white p-1 rounded-xl border border-[#E1E5DF] self-start">
              <button
                type="button"
                onClick={() => setActiveTab("plans")}
                className={`px-4 py-2 rounded-lg text-[14px] font-bold transition-colors ${
                  activeTab === "plans"
                    ? "bg-[#14181F] text-white shadow-sm"
                    : "text-[#5B6470] hover:text-[#14181F]"
                }`}
              >
                الاشتراكات ({plans.length})
              </button>
              <button
                type="button"
                onClick={() => setActiveTab("services")}
                className={`px-4 py-2 rounded-lg text-[14px] font-bold transition-colors ${
                  activeTab === "services"
                    ? "bg-[#14181F] text-white shadow-sm"
                    : "text-[#5B6470] hover:text-[#14181F]"
                }`}
              >
                الخدمات ({services.length})
              </button>
              <button
                type="button"
                onClick={() => setActiveTab("products")}
                className={`px-4 py-2 rounded-lg text-[14px] font-bold transition-colors ${
                  activeTab === "products"
                    ? "bg-[#14181F] text-white shadow-sm"
                    : "text-[#5B6470] hover:text-[#14181F]"
                }`}
              >
                البار والمنتجات ({products.length})
              </button>
            </div>

            {/* Catalog search */}
            <div className="relative w-full sm:w-64">
              <Search className="absolute start-3 top-1/2 -translate-y-1/2 h-4 w-4 text-[#5B6470]" />
              <input
                type="text"
                value={catalogSearch}
                onChange={(e) => setCatalogSearch(e.target.value)}
                placeholder="بحث في الكتالوج..."
                className="w-full ps-9 pe-4 py-2 bg-white border border-[#E1E5DF] rounded-xl text-[13px] focus:outline-none focus:ring-2 focus:ring-[#C6F24E]"
              />
            </div>
          </div>

          {/* Plan Kind Sub-Filter Pills (visible on Subscriptions tab) */}
          {activeTab === "plans" && (() => {
            const activePlans = plans.filter((p) => p.isActive !== false);
            const gymCount = activePlans.filter((p) => p.kind === "GYM").length;
            const premiumCount = activePlans.filter((p) => p.kind === "PT" && Boolean(p.grantsFloorAccess)).length;
            const ptCount = activePlans.filter((p) => p.kind === "PT" && !p.grantsFloorAccess).length;
            const classCount = activePlans.filter((p) => p.kind === "CLASS").length;
            const pills: Array<{ id: "ALL" | "GYM" | "PREMIUM" | "PT" | "CLASS"; label: string; count: number; activeCls: string }> = [
              { id: "ALL", label: "الكل", count: activePlans.length, activeCls: "bg-[#14181F] text-[#C6F24E] border-[#14181F]" },
              { id: "GYM", label: "جيم", count: gymCount, activeCls: "bg-emerald-600 text-white border-emerald-600" },
              { id: "PREMIUM", label: "بريميوم", count: premiumCount, activeCls: "bg-amber-500 text-white border-amber-500" },
              { id: "PT", label: "برايفت (PT)", count: ptCount, activeCls: "bg-purple-600 text-white border-purple-600" },
              { id: "CLASS", label: "كلاسيس", count: classCount, activeCls: "bg-blue-600 text-white border-blue-600" },
            ];
            const kindFiltered = activePlans.filter((p) => {
              if (planKindFilter === "GYM") return p.kind === "GYM";
              if (planKindFilter === "PREMIUM") return p.kind === "PT" && Boolean(p.grantsFloorAccess);
              if (planKindFilter === "PT") return p.kind === "PT" && !p.grantsFloorAccess;
              if (planKindFilter === "CLASS") return p.kind === "CLASS";
              return true;
            });
            const catCounts = new Map<string, number>();
            for (const p of kindFiltered) {
              const cat = p.category?.trim();
              if (cat) catCounts.set(cat, (catCounts.get(cat) || 0) + 1);
            }
            const subCategories = Array.from(catCounts.entries())
              .map(([name, count]) => ({ name, count }))
              .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, "ar"));
            return (
              <div className="space-y-2">
                <div className="flex flex-wrap items-center gap-2">
                  {pills.map((pill) => {
                    const isActive = planKindFilter === pill.id;
                    return (
                      <button
                        key={pill.id}
                        type="button"
                        onClick={() => {
                          setPlanKindFilter(pill.id);
                          setPlanCategoryFilter("ALL");
                        }}
                        className={`px-3.5 py-1.5 rounded-xl text-xs font-bold border transition-all cursor-pointer flex items-center gap-1.5 ${
                          isActive
                            ? `${pill.activeCls} shadow-sm`
                            : "bg-white text-[#5B6470] border-[#E1E5DF] hover:border-[#14181F]/40 hover:text-[#14181F]"
                        }`}
                      >
                        <span>{pill.label}</span>
                        <span
                          className={`text-[11px] font-mono px-1.5 py-0.2 rounded-md ${
                            isActive ? "bg-white/20" : "bg-[#F2F4F1] text-[#14181F]"
                          }`}
                        >
                          {pill.count}
                        </span>
                      </button>
                    );
                  })}
                </div>

                {subCategories.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5 pt-1">
                    <span className="text-[11px] font-bold text-[#5B6470] me-1">التصنيف الفرعي:</span>
                    <button
                      type="button"
                      onClick={() => setPlanCategoryFilter("ALL")}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition-all cursor-pointer ${
                        planCategoryFilter === "ALL"
                          ? "bg-[#14181F] text-[#C6F24E] border-[#14181F]"
                          : "bg-[#F6F8F5] text-[#5B6470] border-[#E1E5DF] hover:border-[#14181F]/40"
                      }`}
                    >
                      الكل ({kindFiltered.length})
                    </button>
                    {subCategories.map((cat) => {
                      const active = planCategoryFilter === cat.name;
                      return (
                        <button
                          key={cat.name}
                          type="button"
                          onClick={() => setPlanCategoryFilter(active ? "ALL" : cat.name)}
                          className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition-all cursor-pointer flex items-center gap-1 ${
                            active
                              ? "bg-[#14181F] text-[#C6F24E] border-[#14181F]"
                              : "bg-white text-[#14181F] border-[#E1E5DF] hover:border-[#14181F]"
                          }`}
                        >
                          <span>{cat.name}</span>
                          <span
                            className={`text-[10px] font-mono px-1 rounded ${
                              active ? "bg-white/20 text-[#C6F24E]" : "bg-[#F2F4F1] text-[#5B6470]"
                            }`}
                          >
                            {cat.count}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })()}

          {/* Catalog Grid */}
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3.5">
            {loading && (
              <div className="col-span-full py-12 text-center text-[#5B6470] text-[14px] font-bold">
                جاري تحميل الكتالوج والبيانات...
              </div>
            )}
            {/* AI PLANS SPECIAL CARD (Cashier can sell AI Plans directly in Plans & Services tabs!) */}
            {!loading &&
              aiPlanOffer?.enabled &&
              (activeTab === "plans" || activeTab === "services") &&
              (activeTab === "services" || planKindFilter === "ALL") &&
              (!catalogSearch.trim() ||
                "اشتراك خطط الذكاء الاصطناعي ai plans".includes(
                  catalogSearch.trim().toLowerCase()
                )) && (
                <div className="bg-[#14181F] text-white rounded-2xl border-2 border-[#14181F] p-4 flex flex-col justify-between shadow-sm">
                  <div>
                    <div className="flex items-center justify-between gap-2 mb-2">
                      <span className="text-[11px] font-black px-2.5 py-0.5 rounded-full bg-[#C6F24E] text-[#14181F] inline-flex items-center gap-1">
                        <Sparkles className="h-3 w-3" />
                        <span>خطط الذكاء الاصطناعي (AI)</span>
                      </span>
                      <span className="text-[12px] font-bold text-white/75">
                        {aiPlanOffer.durationDays} يوم
                      </span>
                    </div>
                    <h3 className="text-[16px] font-black text-white mb-1.5">
                      اشتراك خطط وشات الذكاء الاصطناعي (AI Plans)
                    </h3>
                    <div className="text-[12px] text-white/75 space-y-1">
                      <div>• تفعيل فوري على حساب العضو في بوابة الأعضاء</div>
                      <div>
                        • الحد اليومي:{" "}
                        {aiPlanOffer.dailyLimit > 0
                          ? `${aiPlanOffer.dailyLimit} رسائل / يوم`
                          : "غير محدود"}
                      </div>
                    </div>
                  </div>

                  <div className="mt-4 pt-3 border-t border-white/15 flex items-center justify-between">
                    <b className="text-[18px] font-black font-mono text-[#C6F24E]">
                      {formatMoney(aiPlanOffer.price)}
                    </b>
                    <Button
                      size="sm"
                      onClick={() => {
                        if (!selectedMember) {
                          toast({
                            title: "اختر العضو أولاً",
                            description:
                              "يجب تحديد عضو مسجل لبيع وتفعيل اشتراك خطط الذكاء الاصطناعي على حسابه.",
                            variant: "warning",
                          });
                          return;
                        }
                        setCart((prev) => {
                          const existing = prev.find((l) => l.isAiPlan);
                          if (existing) {
                            return prev.map((l) =>
                              l.cartId === existing.cartId
                                ? { ...l, quantity: l.quantity + 1 }
                                : l
                            );
                          }
                          return [
                            ...prev,
                            {
                              cartId: `ai_plan_${Date.now()}`,
                              kind: "SERVICE",
                              isAiPlan: true,
                              title: `اشتراك خطط الذكاء الاصطناعي (AI Plans) — ${aiPlanOffer.durationDays} يوم`,
                              quantity: 1,
                              unitPrice: aiPlanOffer.price,
                              durationDays: aiPlanOffer.durationDays,
                            },
                          ];
                        });
                        toast({
                          title: "تمت الإضافة للفاتورة 🤖",
                          description: `اشتراك خطط الذكاء الاصطناعي (${aiPlanOffer.durationDays} يوم) — ${formatMoney(aiPlanOffer.price)}`,
                          variant: "success",
                        });
                      }}
                      className="bg-[#C6F24E] text-[#14181F] hover:bg-[#b5e03e] font-black rounded-xl"
                    >
                      <Plus className="h-4 w-4 me-1" />
                      إضافة
                    </Button>
                  </div>
                </div>
              )}

            {/* PLANS TAB */}
            {activeTab === "plans" && (() => {
              const filteredPlans = plans.filter((p) => {
                if (p.isActive === false) return false;
                const q = catalogSearch.trim().toLowerCase();
                if (
                  q &&
                  !p.name.toLowerCase().includes(q) &&
                  !(p.category || "").toLowerCase().includes(q)
                ) {
                  return false;
                }
                if (planKindFilter === "GYM" && p.kind !== "GYM") return false;
                if (planKindFilter === "PREMIUM" && !(p.kind === "PT" && Boolean(p.grantsFloorAccess))) return false;
                if (planKindFilter === "PT" && !(p.kind === "PT" && !p.grantsFloorAccess)) return false;
                if (planKindFilter === "CLASS" && p.kind !== "CLASS") return false;
                if (planCategoryFilter !== "ALL" && (p.category?.trim() || "") !== planCategoryFilter) {
                  return false;
                }
                return true;
              });

              if (!loading && filteredPlans.length === 0) {
                return (
                  <div className="col-span-full py-12 text-center bg-white rounded-2xl border border-dashed border-[#E1E5DF] text-sm text-[#5B6470]">
                    لا توجد اشتراكات مطابقة للفلتر الحالي
                  </div>
                );
              }

              return filteredPlans.map((plan) => (
                  <div
                    key={plan.id}
                    className="bg-white rounded-2xl border border-[#E1E5DF] p-4 flex flex-col justify-between hover:border-[#14181F] transition-all shadow-subtle group"
                  >
                    <div>
                      <div className="flex items-center justify-between gap-2 mb-2">
                        <span
                          className={`text-[11px] font-black px-2.5 py-0.5 rounded-full ${
                            plan.kind === "PT" && plan.grantsFloorAccess
                              ? "bg-amber-100 text-amber-900"
                              : plan.kind === "PT"
                              ? "bg-purple-100 text-purple-800"
                              : plan.kind === "CLASS"
                              ? "bg-blue-100 text-blue-800"
                              : "bg-emerald-100 text-emerald-800"
                          }`}
                        >
                          {plan.kind === "PT" && plan.grantsFloorAccess
                            ? "بريميوم · جيم + برايفت"
                            : plan.kind === "PT"
                            ? "تدريب شخصي PT"
                            : plan.kind === "CLASS"
                            ? "حصص جماعية"
                            : "جيم عام"}
                        </span>
                        <span className="text-[12px] font-bold text-[#5B6470]">
                          {plan.durationDays} يوم
                        </span>
                      </div>
                      <h3 className="text-[16px] font-bold text-[#14181F] line-clamp-2 mb-1.5">
                        {plan.name}
                      </h3>
                      <div className="text-[12px] text-[#5B6470] space-y-1">
                        {plan.totalSessions && (
                          <div>• الجلسات: {plan.totalSessions} جلسة</div>
                        )}
                        <div>• الحد الأدنى للتفعيل: {plan.minUpfrontPercent ?? 50}%</div>
                        <div>
                          • التجميد: {plan.freezeMaxCount} مرات / {plan.freezeMaxTotalDays} يوم
                        </div>
                      </div>
                    </div>

                    <div className="mt-4 pt-3 border-t border-[#E1E5DF] flex items-center justify-between">
                      <b className="text-[18px] font-black text-[#14181F]">
                        {formatMoney(plan.price)}
                      </b>
                      <Button
                        size="sm"
                        onClick={() => handleOpenPlanConfig(plan)}
                        className="bg-[#14181F] text-white hover:bg-[#262D38] font-bold rounded-xl"
                      >
                        <Plus className="h-4 w-4 me-1" />
                        اختيار
                      </Button>
                    </div>
                  </div>
                ));
            })()}

            {/* SERVICES TAB */}
            {activeTab === "services" &&
              services
                .filter((s) => s.isActive !== false && s.name.toLowerCase().includes(catalogSearch.toLowerCase()))
                .map((srv) => (
                  <div
                    key={srv.id}
                    className="bg-white rounded-2xl border border-[#E1E5DF] p-4 flex flex-col justify-between hover:border-[#14181F] transition-all shadow-subtle"
                  >
                    <div>
                      <div className="text-[11px] font-black text-amber-700 bg-amber-50 px-2.5 py-0.5 rounded-full inline-block mb-2">
                        خدمة إضافية
                      </div>
                      <h3 className="text-[16px] font-bold text-[#14181F] mb-1">{srv.name}</h3>
                      <p className="text-[12px] text-[#5B6470]">متاحة للبيع المباشر للبار والأعضاء والزوار</p>
                    </div>

                    <div className="mt-4 pt-3 border-t border-[#E1E5DF] flex items-center justify-between">
                      <b className="text-[18px] font-black text-[#14181F]">
                        {formatMoney(srv.price)}
                      </b>
                      <Button
                        size="sm"
                        onClick={() => handleAddService(srv)}
                        className="bg-[#14181F] text-white hover:bg-[#262D38] font-bold rounded-xl"
                      >
                        <Plus className="h-4 w-4 me-1" />
                        إضافة
                      </Button>
                    </div>
                  </div>
                ))}

            {/* PRODUCTS TAB */}
            {activeTab === "products" &&
              products
                .filter((p) => p.isActive !== false && p.name.toLowerCase().includes(catalogSearch.toLowerCase()))
                .map((prod) => (
                  <div
                    key={prod.id}
                    className="bg-white rounded-2xl border border-[#E1E5DF] p-4 flex flex-col justify-between hover:border-[#14181F] transition-all shadow-subtle"
                  >
                    <div>
                      <div className="flex items-center justify-between mb-2">
                        <span className="text-[11px] font-mono text-[#5B6470]">
                          كود: {prod.barcode || "N/A"}
                        </span>
                        <span
                          className={`text-[11px] font-bold px-2 py-0.5 rounded-full ${
                            prod.stock > 10
                              ? "bg-emerald-100 text-emerald-800"
                              : prod.stock > 0
                              ? "bg-amber-100 text-amber-800"
                              : "bg-red-100 text-red-800"
                          }`}
                        >
                          المخزن: {prod.stock}
                        </span>
                      </div>
                      <h3 className="text-[16px] font-bold text-[#14181F] mb-1">{prod.name}</h3>
                    </div>

                    <div className="mt-4 pt-3 border-t border-[#E1E5DF] flex items-center justify-between">
                      <b className="text-[18px] font-black text-[#14181F]">
                        {formatMoney(prod.price)}
                      </b>
                      <Button
                        size="sm"
                        disabled={prod.stock <= 0}
                        onClick={() => handleAddProduct(prod)}
                        className="bg-[#14181F] text-white hover:bg-[#262D38] font-bold rounded-xl"
                      >
                        <Plus className="h-4 w-4 me-1" />
                        {prod.stock > 0 ? "إضافة" : "نفد"}
                      </Button>
                    </div>
                  </div>
                ))}
          </div>
        </main>

        {/* Right Column: Cart, Discounts & Checkout Panel */}
        <aside className="bg-white p-5 flex flex-col justify-between overflow-y-auto min-h-0">
          <div className="flex flex-col gap-5">
            {/* Cart Header */}
            <div className="flex items-center justify-between pb-3 border-b border-[#E1E5DF]">
              <div className="flex items-center gap-2">
                <ShoppingBag className="h-5 w-5 text-[#14181F]" />
                <h2 className="text-[18px] font-bold text-[#14181F]">سلة الفاتورة</h2>
                <span className="bg-[#14181F] text-white text-[12px] font-bold px-2 py-0.5 rounded-full">
                  {cart.length}
                </span>
              </div>
              {cart.length > 0 && (
                <button
                  type="button"
                  onClick={clearCart}
                  className="text-[12px] text-red-600 font-bold hover:underline"
                >
                  تفريغ السلة
                </button>
              )}
            </div>

            {/* Cart Items List */}
            {cart.length === 0 ? (
              <div className="py-10 text-center flex flex-col items-center justify-center gap-2 text-[#5B6470]">
                <div className="h-14 w-14 rounded-2xl bg-[#F2F4F1] flex items-center justify-center text-[#5B6470]">
                  <ShoppingBag className="h-7 w-7" />
                </div>
                <b className="text-[15px] text-[#14181F]">السلة فارغة</b>
                <p className="text-[13px] max-w-xs">
                  اختر اشتراكات أو خدمات أو منتجات من الكتالوج لإضافتها للفاتورة الحالية
                </p>
              </div>
            ) : (
              <div className="flex flex-col gap-2.5 max-h-56 overflow-y-auto pe-1">
                {cart.map((item) => {
                  const itemDisc =
                    discountCalculation.perItem.find((p) => p.id === item.cartId)?.discount || 0;
                  return (
                    <div
                      key={item.cartId}
                      className="p-3 rounded-xl border border-[#E1E5DF] bg-[#F2F4F1]/50 flex flex-col gap-2 text-[13px]"
                    >
                      <div className="flex items-center justify-between gap-3">
                        <div className="flex-1 min-w-0">
                          <div className="font-bold text-[#14181F] truncate">{item.title}</div>
                          {item.isEarlyRenewal && item.startDate && (
                            <div className="mt-1 inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-50 border border-emerald-200 text-emerald-800 text-[10px] font-bold">
                              <span>🔄 تجديد مبكر · يبدأ تلقائياً في {item.startDate}</span>
                            </div>
                          )}
                          <div className="text-[12px] text-[#5B6470] flex items-center gap-2 mt-0.5">
                            <span>{formatMoney(item.unitPrice)}</span>
                            {itemDisc > 0 && (
                              <span className="text-emerald-700 font-bold">
                                (خصم -{formatMoney(itemDisc)})
                              </span>
                            )}
                          </div>
                        </div>

                        {/* Quantity & Actions */}
                        <div className="flex items-center gap-2 shrink-0">
                          <div className="flex items-center border border-[#E1E5DF] rounded-lg bg-white overflow-hidden">
                            <button
                              type="button"
                              onClick={() => updateQuantity(item.cartId, -1)}
                              className="p-1 hover:bg-[#F2F4F1] text-[#14181F]"
                            >
                              <Minus className="h-3 w-3" />
                            </button>
                            <span className="px-2 font-mono font-bold text-[12px]">
                              {item.quantity}
                            </span>
                            <button
                              type="button"
                              onClick={() => updateQuantity(item.cartId, 1)}
                              className="p-1 hover:bg-[#F2F4F1] text-[#14181F]"
                            >
                              <Plus className="h-3 w-3" />
                            </button>
                          </div>
                          <button
                            type="button"
                            onClick={() => removeCartItem(item.cartId)}
                            className="text-red-500 hover:text-red-700 p-1"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      </div>

                      {item.kind === "SERVICE" && coaches.length > 0 && (
                        <div className="flex items-center gap-2 pt-1.5 border-t border-[#E1E5DF]/70">
                          <span className="text-[11px] font-bold text-[#5B6470] shrink-0">
                            كابتن (PT):
                          </span>
                          <SearchableSelect
                            value={item.coachId || ""}
                            onChange={(e) => {
                              const nextId = e.target.value;
                              const coachObj = coaches.find((c) => c.id === nextId);
                              setCart((prev) =>
                                prev.map((line) =>
                                  line.cartId === item.cartId
                                    ? {
                                        ...line,
                                        coachId: nextId || undefined,
                                        coachName: coachObj?.name || undefined,
                                      }
                                    : line
                                )
                              );
                            }}
                            className="flex-1 h-7 px-2 rounded-lg border border-[#E1E5DF] bg-white text-[11px] font-semibold text-[#14181F] focus:outline-none focus:border-[#14181F]"
                          >
                            <option value="">بدون كابتن (خدمة عامة)</option>
                            {coaches.map((c) => (
                              <option key={c.id} value={c.id}>
                                {c.name} (كوميشن)
                              </option>
                            ))}
                          </SearchableSelect>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}

            {/* Discounts Section */}
            <div className="pt-3 border-t border-[#E1E5DF] flex flex-col gap-3">
              <div className="flex items-center justify-between">
                <span className="text-[13px] font-bold text-[#14181F] flex items-center gap-1.5">
                  <Tag className="h-4 w-4 text-[#14181F]" />
                  الخصومات والعروض الترويجية
                </span>
                {appliedPromo && (
                  <button
                    onClick={() => {
                      setAppliedPromo(null);
                      setPromoCodeInput("");
                    }}
                    className="text-[11px] text-red-600 font-bold hover:underline"
                  >
                    إلغاء الكود
                  </button>
                )}
              </div>

              {/* Promo code entry */}
              <div className="flex gap-2">
                <input
                  type="text"
                  value={promoCodeInput}
                  onChange={(e) => setPromoCodeInput(e.target.value)}
                  placeholder="أدخل كود الخصم (مثال: SUMMER25)..."
                  className="flex-1 px-3 py-1.5 bg-[#F2F4F1] border border-[#E1E5DF] rounded-xl text-[13px] font-mono uppercase focus:outline-none focus:ring-2 focus:ring-[#C6F24E]"
                />
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => handleApplyPromoCode()}
                  className="border-[#14181F] font-bold rounded-xl text-[12px]"
                >
                  تطبيق
                </Button>
              </div>

              {promoError && (
                <div className="text-[12px] font-bold text-red-600 bg-red-50 p-2 rounded-lg border border-red-200 flex items-center gap-1.5">
                  <AlertTriangle className="h-4 w-4 shrink-0" />
                  <span>{promoError}</span>
                </div>
              )}

              {/* Manual Discount Toggle */}
              <div className="pt-2">
                <label className="flex items-center gap-2 cursor-pointer text-[12px] font-bold text-[#5B6470]">
                  <input
                    type="checkbox"
                    checked={manualDiscountActive}
                    onChange={(e) => {
                      setManualDiscountActive(e.target.checked);
                      if (e.target.checked) setAppliedPromo(null);
                    }}
                    className="rounded border-[#E1E5DF]"
                  />
                  تطبيق خصم يدوي خاص
                </label>

                {manualDiscountActive && (
                  <div className="mt-2.5 p-3 rounded-xl bg-[#F2F4F1] border border-[#E1E5DF] flex flex-col gap-2">
                    <div className="flex gap-2">
                      <SearchableSelect
                        value={manualDiscountType}
                        onChange={(e) => setManualDiscountType(e.target.value as any)}
                        className="h-8 px-2 bg-white border border-[#E1E5DF] rounded-lg text-[12px] font-bold"
                      >
                        <option value="fixed">مبلغ ثابت (ج.م)</option>
                        <option value="percent">نسبة مئوية (%)</option>
                      </SearchableSelect>
                      <input
                        type="number"
                        placeholder="قيمة الخصم..."
                        value={manualDiscountValue}
                        onChange={(e) => setManualDiscountValue(e.target.value)}
                        className="flex-1 px-2.5 py-1 bg-white border border-[#E1E5DF] rounded-lg text-[12px] font-bold"
                      />
                    </div>
                    <input
                      type="text"
                      placeholder="سبب الخصم وملاحظة الإدارة (مطلوب)..."
                      value={manualDiscountNote}
                      onChange={(e) => setManualDiscountNote(e.target.value)}
                      className="px-2.5 py-1 bg-white border border-[#E1E5DF] rounded-lg text-[12px]"
                    />
                    {parseFloat(manualDiscountValue) > 10 && (
                      <span className="text-[11px] text-amber-800 bg-amber-50 p-1.5 rounded border border-amber-200 font-bold">
                        تنبيه: الخصم يتجاوز 10% وسيتطلب اعتماد المدير.
                      </span>
                    )}
                  </div>
                )}
              </div>
            </div>

            {/* Financial Summary */}
            <div className="p-3.5 bg-[#F2F4F1] rounded-2xl border border-[#E1E5DF] flex flex-col gap-2 text-[13px]">
              <div className="flex justify-between text-[#5B6470]">
                <span>المجموع الفرعي:</span>
                <span className="font-mono font-bold">{formatMoney(subtotal)}</span>
              </div>

              {discount > 0 && (
                <div className="flex justify-between text-emerald-700 font-bold">
                  <span>الخصم المطبق:</span>
                  <span className="font-mono">-{formatMoney(discount)}</span>
                </div>
              )}

              <div className="flex justify-between items-center pt-2 border-t border-[#E1E5DF] text-[16px] font-black text-[#14181F]">
                <span>الإجمالي الصافي:</span>
                <span className="font-mono text-[18px] text-[#14181F]">{formatMoney(netTotal)}</span>
              </div>
            </div>

            {/* Multi-tender Payment Panel */}
            <div className="pt-2 flex flex-col gap-3">
              <span className="text-[13px] font-bold text-[#14181F] flex items-center gap-1.5">
                <CreditCard className="h-4 w-4" />
                طرق الدفع والسداد
              </span>

              {/* Wallet auto-deduct option */}
              {selectedMember && walletBalance > 0 && (
                <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 flex items-center justify-between">
                  <label className="flex items-center gap-2 cursor-pointer text-[13px] font-bold text-emerald-900">
                    <input
                      type="checkbox"
                      checked={useWallet}
                      onChange={(e) => setUseWallet(e.target.checked)}
                      className="rounded border-emerald-400 text-emerald-600"
                    />
                    خصم تلقائي من المحفظة ({formatMoney(walletBalance)})
                  </label>
                  {useWallet && fromWallet > 0 && (
                    <span className="font-mono font-black text-emerald-700 text-[13px]">
                      -{formatMoney(fromWallet)}
                    </span>
                  )}
                </div>
              )}

              {/* Payment inputs */}
              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="text-[11px] font-bold text-[#5B6470] block mb-1 flex items-center gap-1">
                    <Banknote className="h-3 w-3" />
                    كاش (نقداً)
                  </label>
                  <input
                    type="number"
                    value={cashAmountStr}
                    onChange={(e) => setCashAmountStr(e.target.value)}
                    placeholder="0"
                    className="w-full px-2.5 py-1.5 bg-[#F2F4F1] border border-[#E1E5DF] rounded-xl text-[13px] font-mono font-bold"
                  />
                </div>

                <div>
                  <label className="text-[11px] font-bold text-[#5B6470] block mb-1 flex items-center gap-1">
                    <Smartphone className="h-3 w-3" />
                    إنستاباي
                  </label>
                  <input
                    type="number"
                    value={instapayAmountStr}
                    onChange={(e) => setInstapayAmountStr(e.target.value)}
                    placeholder="0"
                    className="w-full px-2.5 py-1.5 bg-[#F2F4F1] border border-[#E1E5DF] rounded-xl text-[13px] font-mono font-bold"
                  />
                </div>

                <div>
                  <label className="text-[11px] font-bold text-[#5B6470] block mb-1 flex items-center gap-1">
                    <CreditCard className="h-3 w-3" />
                    فيزا / كارت
                  </label>
                  <input
                    type="number"
                    value={cardAmountStr}
                    onChange={(e) => setCardAmountStr(e.target.value)}
                    placeholder="0"
                    className="w-full px-2.5 py-1.5 bg-[#F2F4F1] border border-[#E1E5DF] rounded-xl text-[13px] font-mono font-bold"
                  />
                </div>
              </div>

              {/* Optional reference / notes */}
              <div className="grid grid-cols-2 gap-2 pt-1">
                <div>
                  <input
                    type="text"
                    value={instapayRef}
                    onChange={(e) => setInstapayRef(e.target.value)}
                    placeholder="مرجع / رقم عملية إنستاباي"
                    className="w-full px-2.5 py-1.5 bg-[#F2F4F1] border border-[#E1E5DF] rounded-xl text-[12px]"
                  />
                </div>
                <div>
                  <input
                    type="text"
                    value={invoiceNote}
                    onChange={(e) => setInvoiceNote(e.target.value)}
                    placeholder="ملاحظات الفاتورة (اختياري)"
                    className="w-full px-2.5 py-1.5 bg-[#F2F4F1] border border-[#E1E5DF] rounded-xl text-[12px]"
                  />
                </div>
              </div>

              {/* Real-time Tender & Activation Feedback */}
              <div className="space-y-1.5 text-[12px]">
                <div className="flex justify-between font-bold">
                  <span className="text-[#5B6470]">إجمالي المدفوع:</span>
                  <span className="font-mono text-emerald-800">{formatMoney(totalCollected)}</span>
                </div>

                {remainingDue > 0 && (
                  <div className="flex justify-between font-bold text-amber-800">
                    <span>متبقي مستحق (آجل):</span>
                    <span className="font-mono">{formatMoney(remainingDue)}</span>
                  </div>
                )}

                {excessCreditToWallet > 0 && (
                  <div className="p-2 rounded-lg bg-blue-50 border border-blue-200 text-blue-900 font-bold flex items-center justify-between">
                    <span>فائض نقدي يضاف لمحفظة العضو:</span>
                    <span className="font-mono">+{formatMoney(excessCreditToWallet)}</span>
                  </div>
                )}

                {/* Activation Decision Banner */}
                {activation && (
                  <div
                    className={`p-2.5 rounded-xl border mt-2 flex items-start gap-2 ${
                      activation.canActivate
                        ? "bg-emerald-50 border-emerald-300 text-emerald-900"
                        : "bg-amber-50 border-amber-300 text-amber-900"
                    }`}
                  >
                    {activation.canActivate ? (
                      <CheckCircle className="h-4 w-4 text-emerald-700 shrink-0 mt-0.5" />
                    ) : (
                      <AlertTriangle className="h-4 w-4 text-amber-700 shrink-0 mt-0.5" />
                    )}
                    <div className="flex-1">
                      {activation.canActivate ? (
                        <div>
                          <b className="font-bold">جاهز للتفعيل الفوري:</b> تم استيفاء الحد الأدنى بنجاح
                          ({activation.minPercent}%).
                        </div>
                      ) : (
                        <div>
                          <b className="font-bold">تفعيل معلق (غير مفعل):</b> تم دفع أقل من الحد الأدنى (
                          {activation.minPercent}%) · <b>متبقي {formatMoney(activation.shortfall)} للتفعيل</b>.
                        </div>
                      )}
                      {remainingDue > 0 && activation.dueDateFormatted && (
                        <div className="text-[11px] mt-1 text-[#5B6470]">
                          تاريخ استحقاق المتبقي: <b>{activation.dueDateFormatted}</b> (يتوقف الاشتراك تلقائياً بعد
                          هذا التاريخ إن لم يُسدد).
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Checkout Button */}
          <div className="pt-4 border-t border-[#E1E5DF] mt-4">
            <Button
              size="lg"
              onClick={handleCheckout}
              disabled={cart.length === 0}
              className="w-full bg-[#14181F] text-[#C6F24E] hover:bg-[#262D38] font-bold text-[16px] py-6 rounded-2xl shadow-md transition-transform active:scale-[0.99]"
            >
              <CheckCircle className="h-5 w-5 me-2" />
              إتمام عملية البيع وإصدار الفاتورة
            </Button>
          </div>
        </aside>
      </div>

      {/* MODAL 1: PLAN CONFIGURATION (Dates, Coach, Classes, Freeze) */}
      <Dialog
        isOpen={!!configuringPlan}
        onClose={() => setConfiguringPlan(null)}
        title={`تحديد تفاصيل الاشتراك: ${configuringPlan?.name || ""}`}
        maxWidth="md"
        footer={
          <div className="flex items-center justify-end gap-2 w-full">
            <Button variant="outline" onClick={() => setConfiguringPlan(null)}>
              إلغاء
            </Button>
            <Button
              onClick={handleConfirmAddPlan}
              className="bg-[#14181F] text-white hover:bg-[#262D38] font-bold"
            >
              تأكيد وإضافة للسلة
            </Button>
          </div>
        }
      >
        <div className="space-y-4 py-3 text-[13px]">
          {/* Automatic Early Renewal Banner */}
          {isLoadingRenewalPreview ? (
            <div className="p-2.5 rounded-xl bg-[#F2F4F1] border border-[#E1E5DF] text-xs text-[#5B6470] flex items-center gap-2">
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              <span>جاري فحص الاشتراكات الحالية للعضو...</span>
            </div>
          ) : earlyRenewalPreview?.isEarlyRenewal && earlyRenewalPreview.existingSubscription ? (
            <div className="p-3.5 rounded-2xl bg-emerald-50 border border-emerald-300 text-emerald-950 text-xs space-y-1.5">
              <div className="font-black text-emerald-900 flex items-center gap-1.5">
                <Sparkles className="h-4 w-4 text-emerald-700 shrink-0" />
                <span>تجديد مبكر تلقائي (سيبدأ فور انتهاء الاشتراك الحالي)</span>
              </div>
              <p className="text-[11px] text-emerald-900 leading-relaxed">
                العضو لديه حالياً <b>{earlyRenewalPreview.existingSubscription.planName}</b> ينتهي بتاريخ{" "}
                <b className="font-mono">
                  {new Date(earlyRenewalPreview.existingSubscription.endDate).toLocaleDateString("ar-EG", {
                    year: "numeric",
                    month: "short",
                    day: "numeric",
                  })}
                </b>{" "}
                (متبقي {earlyRenewalPreview.existingSubscription.daysLeft} يوم).
              </p>
              <div className="grid grid-cols-2 gap-2 pt-1.5 border-t border-emerald-200 text-[11px]">
                <div>
                  <span className="text-emerald-800 block">بداية الاشتراك الجديد تلقائياً:</span>
                  <b className="font-mono text-[#14181F]">
                    {new Date(earlyRenewalPreview.effectiveStartDate).toLocaleDateString("ar-EG", {
                      year: "numeric",
                      month: "short",
                      day: "numeric",
                    })}
                  </b>
                </div>
                <div>
                  <span className="text-emerald-800 block">ينتهي الجديد في:</span>
                  <b className="font-mono text-[#14181F]">
                    {new Date(earlyRenewalPreview.effectiveEndDate).toLocaleDateString("ar-EG", {
                      year: "numeric",
                      month: "short",
                      day: "numeric",
                    })}
                  </b>
                </div>
              </div>
            </div>
          ) : null}

          <div>
            <label className="font-bold block mb-1">
              {earlyRenewalPreview?.isEarlyRenewal
                ? "تاريخ بدء الاشتراك الجديد (مجدول تلقائياً بعد الحالي):"
                : "تاريخ بدء الاشتراك:"}
            </label>
            <input
              type="date"
              value={planStartDate}
              onChange={(e) => setPlanStartDate(e.target.value)}
              className="w-full px-3 py-2 bg-[#F2F4F1] border border-[#E1E5DF] rounded-xl text-[14px] font-mono font-bold"
            />
          </div>

          {configuringPlan?.kind === "PT" && (
            <div className="space-y-3 bg-[#F2F4F1] p-3.5 rounded-2xl border border-[#E1E5DF]">
              <div className="flex items-center justify-between">
                <label className="font-bold text-xs text-[#14181F] flex items-center gap-1.5">
                  <RotateCcw className="h-4 w-4 text-[#14181F]" />
                  <span>تحديد الكابتن المسؤول (PT Coach):</span>
                </label>
                <span
                  className={`text-[11px] font-bold px-2 py-0.5 rounded-full border ${
                    suggestedPtCoach?.isOnShift
                      ? "text-emerald-700 bg-emerald-50 border-emerald-200"
                      : "text-amber-800 bg-amber-50 border-amber-300"
                  }`}
                >
                  {suggestedPtCoach?.isOnShift ? "نظام الروتيشن العادل" : "الروتيشن مغلق (لا يوجد مدرب على الوردية)"}
                </span>
              </div>

              {/* Shift Warning if no coach on shift */}
              {!isLoadingPtSuggestion && !suggestedPtCoach?.isOnShift && (
                <div className="p-3 bg-amber-50 border border-amber-300 rounded-xl text-xs text-amber-900 flex items-start gap-2">
                  <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
                  <div>
                    <p className="font-bold flex items-center gap-1.5">
                      <span>⚠️ نظام الروتيشن التلقائي مغلق حالياً</span>
                      <span className="text-[10px] bg-amber-200 text-amber-900 px-1.5 py-0.2 rounded font-mono">
                        الورديات فارغة
                      </span>
                    </p>
                    <p className="text-[11px] text-amber-800 mt-1 leading-relaxed">
                      لا يوجد أي مدرب مسجل على الوردية الآن (الورديات فارغة). تم قفل الترشيح التلقائي لتجنب تعيين مدرب غائب. يرجى اختيار كابتن يدوياً بالاسم أدناه.
                    </p>
                  </div>
                </div>
              )}

              {/* Top Level Selector: INSIDE ROTATION vs OUTSIDE ROTATION */}
              <div className="grid grid-cols-2 gap-2 p-1 bg-white rounded-xl border border-[#E1E5DF]">
                <button
                  type="button"
                  onClick={() => {
                    setPtAssignMode("ROTATION");
                    if (suggestedPtCoach?.isOnShift) {
                      setPtRotationSubMode("AUTO");
                      setPlanCoachId(suggestedPtCoach.id);
                    } else {
                      setPtRotationSubMode("OVERRIDE");
                    }
                  }}
                  className={`py-2 px-3 rounded-lg text-xs font-black transition-all flex items-center justify-center gap-1.5 cursor-pointer ${
                    ptAssignMode === "ROTATION"
                      ? "bg-[#14181F] text-[#C6F24E] shadow-sm"
                      : "text-[#5B6470] hover:text-[#14181F]"
                  }`}
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span>1. داخل الروتيشن (يُحسب دور 🎯)</span>
                </button>

                <button
                  type="button"
                  onClick={() => setPtAssignMode("MANUAL")}
                  className={`py-2 px-3 rounded-lg text-xs font-black transition-all flex items-center justify-center gap-1.5 cursor-pointer ${
                    ptAssignMode === "MANUAL"
                      ? "bg-[#14181F] text-[#C6F24E] shadow-sm"
                      : "text-[#5B6470] hover:text-[#14181F]"
                  }`}
                >
                  <UserCheck className="h-3.5 w-3.5" />
                  <span>2. خارج الروتيشن (بدون دور 🚫)</span>
                </button>
              </div>

              {/* INSIDE ROTATION: Sub-selector (AUTO vs MANUAL OVERRIDE) */}
              {ptAssignMode === "ROTATION" && (
                <div className="p-3.5 bg-white rounded-xl border border-[#E1E5DF] space-y-3">
                  <div className="grid grid-cols-2 gap-1.5 p-1 bg-[#F2F4F1] rounded-lg">
                    <button
                      type="button"
                      disabled={!suggestedPtCoach?.isOnShift}
                      onClick={() => {
                        if (!suggestedPtCoach?.isOnShift) return;
                        setPtRotationSubMode("AUTO");
                        setPlanCoachId(suggestedPtCoach.id);
                      }}
                      className={`py-1.5 px-2 rounded-md text-[11px] font-black flex items-center justify-center gap-1 transition-all ${
                        !suggestedPtCoach?.isOnShift
                          ? "opacity-50 cursor-not-allowed text-[#5B6470]"
                          : ptRotationSubMode === "AUTO"
                          ? "bg-[#14181F] text-[#C6F24E] shadow-xs cursor-pointer"
                          : "text-[#5B6470] hover:text-[#14181F] cursor-pointer"
                      }`}
                    >
                      {!suggestedPtCoach?.isOnShift ? (
                        <Lock className="h-3 w-3 text-amber-700" />
                      ) : (
                        <Sparkles className="h-3 w-3" />
                      )}
                      <span>تلقائي بالدور (Auto)</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setPtRotationSubMode("OVERRIDE")}
                      className={`py-1.5 px-2 rounded-md text-[11px] font-black flex items-center justify-center gap-1 transition-all cursor-pointer ${
                        ptRotationSubMode === "OVERRIDE"
                          ? "bg-[#14181F] text-[#C6F24E] shadow-xs"
                          : "text-[#5B6470] hover:text-[#14181F]"
                      }`}
                    >
                      <UserCheck className="h-3 w-3" />
                      <span>اختيار يدوي (Override + دور 🎯)</span>
                    </button>
                  </div>

                  {ptRotationSubMode === "AUTO" ? (
                    <div className="space-y-2">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-bold text-[#5B6470]">الكابتن المقترح بالدور الآن:</span>
                        {isLoadingPtSuggestion ? (
                          <span className="text-xs text-[#5B6470] flex items-center gap-1">
                            <Loader2 className="h-3 w-3 animate-spin" /> جاري فحص الورديات وطابور الدور...
                          </span>
                        ) : suggestedPtCoach && suggestedPtCoach.isOnShift ? (
                          <span className="font-bold text-sm text-[#14181F] flex items-center gap-1.5">
                            كابتن {suggestedPtCoach.name}
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-800">
                              على الوردية الآن
                            </span>
                            {suggestedPtCoach.onBreak && (
                              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-800">
                                ☕ في استراحة
                              </span>
                            )}
                          </span>
                        ) : (
                          <span className="text-xs text-amber-800 font-bold flex items-center gap-1">
                            <Lock className="h-3 w-3 text-amber-700 shrink-0" /> الروتيشن التلقائي مقفل — استخدم «اختيار يدوي (Override)»
                          </span>
                        )}
                      </div>

                      {suggestedPtCoach && suggestedPtCoach.isOnShift && (
                        <div className="flex items-center gap-2 pt-1 border-t border-[#E1E5DF]/70 text-[11px] text-[#5B6470]">
                          <span className="bg-[#F2F4F1] px-2 py-0.5 rounded-md font-medium">
                            👥 المتدربين النشطين لديه: <b>{suggestedPtCoach.activeTraineesCount ?? 0}</b>
                          </span>
                          <span className="bg-[#F2F4F1] px-2 py-0.5 rounded-md font-medium">
                            🎯 ترتيبه في الدور: رقم <b>{suggestedPtCoach.queuePosition ?? 1}</b>
                          </span>
                        </div>
                      )}

                      <p className="text-[11px] text-[#5B6470]">
                        💡 يتم نقل المدرب لآخر طابور البرايفت فور إتمام الاشتراك (دون المساس بطابور الفيتنس بروفايل).
                      </p>
                    </div>
                  ) : (
                    <div className="space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="text-[11px] font-bold text-[#14181F]">
                          اختر الكابتن الأنسب (Override داخل الروتيشن):
                        </span>
                        {suggestedPtCoach && (
                          <button
                            type="button"
                            onClick={() => setPlanCoachId(suggestedPtCoach.id)}
                            className="text-[11px] font-bold text-blue-600 hover:text-blue-800 flex items-center gap-1 cursor-pointer"
                          >
                            <Sparkles className="h-3 w-3" />
                            <span>المستحق بالدور ({suggestedPtCoach.name})</span>
                          </button>
                        )}
                      </div>
                      <SearchableSelect
                        value={planCoachId}
                        onChange={(e) => setPlanCoachId(e.target.value)}
                        className="w-full px-3 py-2 bg-[#F8FAF6] border border-[#14181F] rounded-xl text-[13px] font-bold"
                      >
                        <option value="">-- اختر الكابتن --</option>
                        {coaches.map((c) => (
                          <option key={c.id} value={c.id}>
                            كابتن {c.name} {suggestedPtCoach?.id === c.id ? "⭐ (المستحق في الدور)" : ""}
                          </option>
                        ))}
                      </SearchableSelect>
                      <input
                        type="text"
                        value={ptOverrideReason}
                        onChange={(e) => setPtOverrideReason(e.target.value)}
                        placeholder="سبب التجاوز اليدوي (اختياري — يُسجّل في سجل المراجعة Audit Log)..."
                        className="w-full px-3 py-1.5 bg-[#F8FAF6] border border-[#E1E5DF] rounded-xl text-xs focus:outline-none focus:border-[#14181F]"
                      />
                      <p className="text-[11px] font-bold text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg px-2.5 py-1.5">
                        🎯 سيُحسب دور على الكابتن المختار في طابور روتيشن الـ PT وينتقل لآخر الطابور، ويُسجّل هذا الـ Override في Audit Log.
                      </p>
                    </div>
                  )}
                </div>
              )}

              {/* OUTSIDE ROTATION: Manual Pick without consuming turn */}
              {ptAssignMode === "MANUAL" && (
                <div className="space-y-2 p-3.5 bg-white rounded-xl border border-[#E1E5DF]">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-bold text-[#5B6470]">حدد الكابتن المطلوب (خارج الروتيشن):</span>
                    {suggestedPtCoach && (
                      <button
                        type="button"
                        onClick={() => setPlanCoachId(suggestedPtCoach.id)}
                        className="text-[11px] font-bold text-blue-600 hover:text-blue-800 flex items-center gap-1 cursor-pointer"
                      >
                        <Sparkles className="h-3 w-3" />
                        <span>اقتراح كابتن الدور ({suggestedPtCoach.name})</span>
                      </button>
                    )}
                  </div>
                  <SearchableSelect
                    value={planCoachId}
                    onChange={(e) => setPlanCoachId(e.target.value)}
                    className="w-full px-3 py-2 bg-white border border-[#14181F] rounded-xl text-[13px] font-bold"
                  >
                    <option value="">-- اختر الكابتن --</option>
                    {coaches.map((c) => (
                      <option key={c.id} value={c.id}>
                        كابتن {c.name} {suggestedPtCoach?.id === c.id ? "⭐ (المستحق في الدور)" : ""}
                      </option>
                    ))}
                  </SearchableSelect>
                  <p className="text-[11px] text-[#5B6470] pt-1">
                    🚫 ملاحظة: هذا الاختيار خارج الروتيشن تماماً (مثلاً رغبة العضو في كابتن محدد) — لا يُحسب دور ولا يتغير ترتيب الطابور نهائياً.
                  </p>
                </div>
              )}
            </div>
          )}

          {configuringPlan?.kind === "CLASS" && (() => {
            const selectedCls = classSchedules.find((cs) => cs.id === planClassSlotId);
            const isLockedToPlan = Boolean(configuringPlan.classScheduleId);
            return (
              <div className="space-y-2.5 bg-amber-50/50 p-3.5 rounded-2xl border border-amber-200">
                {isLockedToPlan && selectedCls ? (
                  <div className="space-y-1.5">
                    <div className="text-xs font-bold text-[#14181F]">
                      الكلاس المرتبط بالباقة: {selectedCls.name}
                    </div>
                    <div className="p-2.5 bg-white rounded-xl border border-amber-200 text-xs flex items-center justify-between gap-2">
                      <div>
                        <span className="text-[#5B6470]">الكابتن المسؤول عن الكلاس: </span>
                        <b className="text-[#14181F]">كابتن {selectedCls.coachName}</b>
                      </div>
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-100 text-amber-900">
                        يُحسب له عمولة الكلاس تلقائياً
                      </span>
                    </div>
                  </div>
                ) : (
                  <>
                    <label className="font-bold block text-xs text-[#14181F]">
                      اختر الكلاس المجدول (يربط العميل بالكلاس والكابتن المسؤول):
                    </label>
                    <SearchableSelect
                      value={planClassSlotId}
                      onChange={(e) => setPlanClassSlotId(e.target.value)}
                      className="w-full px-3 py-2 bg-white border border-[#14181F] rounded-xl text-[13px] font-bold"
                    >
                      {classSchedules.map((cs) => (
                        <option key={cs.id} value={cs.id}>
                          {cs.name} {(cs as any).dayName ? `(${(cs as any).dayName} ${cs.effectiveStartTime || ""})` : ""} · كابتن {cs.coachName}
                        </option>
                      ))}
                    </SearchableSelect>
                    {selectedCls && (
                      <div className="p-2.5 bg-white rounded-xl border border-amber-200 text-xs flex items-center justify-between gap-2">
                        <div>
                          <span className="text-[#5B6470]">الكابتن المسؤول عن الكلاس: </span>
                          <b className="text-[#14181F]">كابتن {selectedCls.coachName}</b>
                        </div>
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-100 text-amber-900">
                          يُحسب له عمولة الكلاس تلقائياً
                        </span>
                      </div>
                    )}
                  </>
                )}
              </div>
            );
          })()}
        </div>
      </Dialog>

      {/* MODAL 2: INVOICE RECEIPT & PRINT (80mm & A4) */}
      <Dialog
        isOpen={printModalOpen}
        onClose={() => {
          setPrintModalOpen(false);
          setCompletedInvoice(null);
        }}
        title={
          <div className="flex items-center justify-between w-full pe-6">
            <span>فاتورة مبيعات #{completedInvoice?.number || ""}</span>
            <div className="flex items-center gap-1 bg-[#F2F4F1] p-1 rounded-xl">
              <button
                type="button"
                onClick={() => setPrintFormat("80mm")}
                className={`px-3 py-1 text-[12px] font-bold rounded-lg ${
                  printFormat === "80mm" ? "bg-white shadow text-[#14181F]" : "text-[#5B6470]"
                }`}
              >
                إيصال 80 مم
              </button>
              <button
                type="button"
                onClick={() => setPrintFormat("a4")}
                className={`px-3 py-1 text-[12px] font-bold rounded-lg ${
                  printFormat === "a4" ? "bg-white shadow text-[#14181F]" : "text-[#5B6470]"
                }`}
              >
                فاتورة A4
              </button>
            </div>
          </div>
        }
        maxWidth="xl"
        footer={
          <div className="flex items-center justify-end gap-2 w-full">
            <Button
              variant="outline"
              onClick={() => {
                setPrintModalOpen(false);
                setCompletedInvoice(null);
              }}
            >
              إغلاق
            </Button>
            <Button
              onClick={() => window.print()}
              className="bg-[#14181F] text-[#C6F24E] hover:bg-[#262D38] font-bold"
            >
              <Printer className="h-4 w-4 me-1.5" />
              طباعة الآن
            </Button>
          </div>
        }
      >

          {/* Printable Layout Container */}
          <div className="py-2">
            {completedInvoice?.rotation && (
              <div className="mb-4 text-start">
                {completedInvoice.rotation.status === "PENDING" ? (
                  <div className="bg-[#E3F5EA] text-[#1B7F4B] p-3.5 rounded-xl border border-[#1B7F4B]/30 flex items-center gap-3">
                    <CheckCircle className="h-5 w-5 shrink-0 text-[#1B7F4B]" />
                    <div>
                      <p className="font-bold text-sm">
                        تم ترشيح الكابتن {completedInvoice.rotation.coachName} للمتدرب الجديد، بانتظار موافقته
                      </p>
                      <p className="text-xs opacity-80 mt-0.5">
                        تم إرسال إشعار فوري للمدرب، وستتم إضافة العضو لقائمة متدربيه ومنحه الجلسات المجانية فور القبول.
                      </p>
                    </div>
                  </div>
                ) : (
                  <div className="bg-amber-50 text-amber-900 p-3.5 rounded-xl border border-amber-200 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3">
                      <AlertTriangle className="h-5 w-5 shrink-0 text-amber-600" />
                      <div>
                        <p className="font-bold text-sm">تعذر ترشيح كابتن تلقائياً</p>
                        <p className="text-xs opacity-80 mt-0.5">
                          لا يوجد مدربين متاحين على الوردية حالياً
                        </p>
                      </div>
                    </div>
                    <Button
                      size="sm"
                      onClick={() => {
                        if (completedInvoice.rotation?.profileId) {
                          setManualAssignProfileId(completedInvoice.rotation.profileId);
                          setSelectedManualCoachId(coaches[0]?.id || "");
                        }
                      }}
                      className="bg-[#14181F] text-[#C6F24E] hover:bg-black font-bold text-xs shrink-0"
                    >
                      تعيين كابتن يدوياً
                    </Button>
                  </div>
                )}
              </div>
            )}
            {printFormat === "80mm" ? (
              /* 80mm Thermal Receipt Layout */
              <div className="bg-white border-2 border-dashed border-[#E1E5DF] p-4 rounded-xl max-w-sm mx-auto font-mono text-[13px] text-center">
                <div className="font-bold text-[18px] text-[#14181F]">{(currentUser as any)?.gym?.name || (currentUser as any)?.gymName || "EazyGym"}</div>
                <div className="text-[11px] text-[#5B6470]">رقم ضريبي: 492-881-019</div>
                <div className="my-2 border-t border-dashed border-[#14181F]" />

                <div className="text-start space-y-0.5 text-[12px]">
                  <div>فاتورة رقم: #{completedInvoice?.number}</div>
                  <div>التاريخ: {new Date().toLocaleString("ar-EG")}</div>
                  <div>الكاشير: {currentUser?.name || "الكاشير"}</div>
                  {completedInvoice?.member ? (
                    <div>
                      العميل: {completedInvoice.member.name} ({completedInvoice.member.code})
                    </div>
                  ) : (completedInvoice as any)?.visitor ? (
                    <>
                      <div>
                        الزائر: {(completedInvoice as any).visitor.name} ({(completedInvoice as any).visitor.phone})
                      </div>
                      {(completedInvoice as any).visitor.nationalId && (
                        <div>الرقم القومي: {(completedInvoice as any).visitor.nationalId}</div>
                      )}
                    </>
                  ) : null}
                </div>

                <div className="my-2 border-t border-dashed border-[#14181F]" />

                {/* Items */}
                <div className="text-start space-y-1 text-[12px]">
                  {completedInvoice?.items.map((i) => (
                    <div key={i.id} className="flex justify-between">
                      <span>
                        {i.quantity}x {i.description}
                      </span>
                      <span>{formatMoney(i.total)}</span>
                    </div>
                  ))}
                </div>

                <div className="my-2 border-t border-dashed border-[#14181F]" />

                {/* Summary */}
                <div className="space-y-1 text-[12px] font-bold text-start">
                  <div className="flex justify-between">
                    <span>المجموع:</span>
                    <span>{formatMoney(completedInvoice?.subtotal || 0)}</span>
                  </div>
                  {(completedInvoice?.discount || 0) > 0 && (
                    <div className="flex justify-between text-emerald-800">
                      <span>الخصم:</span>
                      <span>-{formatMoney(completedInvoice?.discount || 0)}</span>
                    </div>
                  )}
                  <div className="flex justify-between text-[14px] text-[#14181F] pt-1 border-t border-dashed border-[#14181F]">
                    <span>الإجمالي:</span>
                    <span>{formatMoney(completedInvoice?.total || 0)}</span>
                  </div>
                  <div className="flex justify-between text-emerald-700">
                    <span>المدفوع:</span>
                    <span>{formatMoney(completedInvoice?.collectedAmount || 0)}</span>
                  </div>
                  {(completedInvoice?.remainingAmount || 0) > 0 && (
                    <div className="flex justify-between text-red-700">
                      <span>المتبقي المستحق:</span>
                      <span>{formatMoney(completedInvoice?.remainingAmount || 0)}</span>
                    </div>
                  )}
                </div>

                <div className="my-2 border-t border-dashed border-[#14181F]" />
                <div className="text-[11px] text-[#5B6470] mt-2">
                  شكراً لزيارتكم إيزي جيم! احتفظ بالإيصال للمراجعة.
                </div>
              </div>
            ) : (
              /* Formal A4 Invoice Layout */
              <div className="bg-white border border-[#E1E5DF] p-6 rounded-xl text-[13px] space-y-4">
                <div className="flex justify-between items-start border-b border-[#E1E5DF] pb-4">
                  <div>
                    <h2 className="text-[20px] font-bold text-[#14181F]">{(currentUser as any)?.gym?.name || (currentUser as any)?.gymName || "EazyGym"}</h2>
                    <p className="text-[#5B6470] text-[12px]">سجل تجاري: 109283 · بطاقة ضريبية: 492-881-019</p>
                  </div>
                  <div className="text-end">
                    <b className="text-[18px] text-[#14181F]">فاتورة رقم: #{completedInvoice?.number}</b>
                    <p className="text-[#5B6470] text-[12px]">التاريخ: {new Date().toLocaleDateString("ar-EG")}</p>
                  </div>
                </div>

                {completedInvoice?.member ? (
                  <div className="bg-[#F2F4F1] p-3 rounded-xl flex justify-between">
                    <div>
                      <span className="text-[#5B6470] block text-[11px]">بيانات العضو:</span>
                      <b>{completedInvoice.member.name}</b>
                    </div>
                    <div>
                      <span className="text-[#5B6470] block text-[11px]">كود العضو:</span>
                      <b>{completedInvoice.member.code}</b>
                    </div>
                    <div>
                      <span className="text-[#5B6470] block text-[11px]">رقم الهاتف:</span>
                      <b>{completedInvoice.member.phone}</b>
                    </div>
                  </div>
                ) : (completedInvoice as any)?.visitor ? (
                  <div className="bg-[#F2F4F1] p-3 rounded-xl flex justify-between">
                    <div>
                      <span className="text-[#5B6470] block text-[11px]">عميل زائر / سيشن واحدة:</span>
                      <b>{(completedInvoice as any).visitor.name}</b>
                    </div>
                    <div>
                      <span className="text-[#5B6470] block text-[11px]">رقم الهاتف:</span>
                      <b>{(completedInvoice as any).visitor.phone}</b>
                    </div>
                    {(completedInvoice as any).visitor.nationalId && (
                      <div>
                        <span className="text-[#5B6470] block text-[11px]">الرقم القومي:</span>
                        <b className="font-mono">{(completedInvoice as any).visitor.nationalId}</b>
                      </div>
                    )}
                  </div>
                ) : null}

                <table className="w-full text-start border-collapse text-[13px]">
                  <thead>
                    <tr className="border-b border-[#E1E5DF] text-[#5B6470]">
                      <th className="py-2 text-start">البند</th>
                      <th className="py-2 text-center">الكمية</th>
                      <th className="py-2 text-end">سعر الوحدة</th>
                      <th className="py-2 text-end">الإجمالي</th>
                    </tr>
                  </thead>
                  <tbody>
                    {completedInvoice?.items.map((it) => (
                      <tr key={it.id} className="border-b border-[#E1E5DF]">
                        <td className="py-2 font-bold">{it.description}</td>
                        <td className="py-2 text-center">{it.quantity}</td>
                        <td className="py-2 text-end">{formatMoney(it.unitPrice)}</td>
                        <td className="py-2 text-end font-bold">{formatMoney(it.total)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>

                <div className="flex justify-end">
                  <div className="w-64 space-y-1.5 pt-2 font-bold text-[13px]">
                    <div className="flex justify-between text-[#5B6470]">
                      <span>المجموع الفرعي:</span>
                      <span>{formatMoney(completedInvoice?.subtotal || 0)}</span>
                    </div>
                    {(completedInvoice?.discount || 0) > 0 && (
                      <div className="flex justify-between text-emerald-800">
                        <span>الخصم:</span>
                        <span>-{formatMoney(completedInvoice?.discount || 0)}</span>
                      </div>
                    )}
                    <div className="flex justify-between text-[16px] border-t border-[#14181F] pt-1">
                      <span>الإجمالي الصافي:</span>
                      <span>{formatMoney(completedInvoice?.total || 0)}</span>
                    </div>
                    <div className="flex justify-between text-emerald-700">
                      <span>المدفوع:</span>
                      <span>{formatMoney(completedInvoice?.collectedAmount || 0)}</span>
                    </div>
                    {(completedInvoice?.remainingAmount || 0) > 0 && (
                      <div className="flex justify-between text-red-700">
                        <span>المتبقي المستحق:</span>
                        <span>{formatMoney(completedInvoice?.remainingAmount || 0)}</span>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            )}
          </div>
      </Dialog>

      {/* MANUAL ASSIGN COACH DIALOG */}
      <Dialog
        isOpen={!!manualAssignProfileId}
        onClose={() => setManualAssignProfileId(null)}
        title="تعيين كابتن يدوياً للمتدرب الجديد"
        maxWidth="sm"
        footer={
          <div className="flex items-center justify-end gap-2 w-full">
            <Button
              variant="outline"
              onClick={() => setManualAssignProfileId(null)}
              disabled={isManualAssignLoading}
            >
              إلغاء
            </Button>
            <Button
              onClick={handleConfirmManualAssign}
              disabled={isManualAssignLoading || !selectedManualCoachId}
              className="bg-[#14181F] text-[#C6F24E] hover:bg-black font-bold"
            >
              {isManualAssignLoading ? "جاري التعيين..." : "تأكيد التعيين"}
            </Button>
          </div>
        }
      >
        <div className="space-y-3 py-2 text-start">
          <p className="text-xs text-[#5B6470]">
            اختر المدرب الذي سيتم تكليفه بمتابعة المتدرب الجديد ومنحه الجلسات المجانية المحددة في النظام:
          </p>
          <div>
            <label className="text-xs font-bold text-[#14181F] block mb-1">
              الكابتن المكلّف:
            </label>
            <div className="space-y-2 mb-3">
              <label className="text-xs font-bold text-[#14181F] block">
                هل يُحسب هذا التعيين كدور في الروتيشن؟
              </label>
              <div className="grid grid-cols-2 gap-1.5 p-1 bg-[#F2F4F1] rounded-xl">
                <button
                  type="button"
                  onClick={() => setManualAssignCountInRotation(true)}
                  className={`py-1.5 px-2 rounded-lg text-[11px] font-black cursor-pointer ${
                    manualAssignCountInRotation
                      ? "bg-[#14181F] text-[#C6F24E]"
                      : "text-[#5B6470]"
                  }`}
                >
                  🎯 داخل الروتيشن (يُحسب دور)
                </button>
                <button
                  type="button"
                  onClick={() => setManualAssignCountInRotation(false)}
                  className={`py-1.5 px-2 rounded-lg text-[11px] font-black cursor-pointer ${
                    !manualAssignCountInRotation
                      ? "bg-[#14181F] text-[#C6F24E]"
                      : "text-[#5B6470]"
                  }`}
                >
                  🚫 خارج الروتيشن (بدون دور)
                </button>
              </div>
              <input
                type="text"
                value={manualAssignOverrideReason}
                onChange={(e) => setManualAssignOverrideReason(e.target.value)}
                placeholder="سبب التعيين اليدوي (اختياري — يُسجّل في Audit Log)..."
                className="w-full text-xs px-2.5 py-2 bg-[#F8FAF6] border border-[#E1E5DF] rounded-xl"
              />
            </div>

            <SearchableSelect
              value={selectedManualCoachId}
              onChange={(e) => setSelectedManualCoachId(e.target.value)}
              className="w-full text-xs font-bold p-2.5 bg-white border border-[#E1E5DF] rounded-xl outline-none focus:ring-2 focus:ring-[#C6F24E]"
            >
              <option value="">-- اختر المدرب --</option>
              {coaches.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} {c.isActive ? "" : "(غير نشط)"}
                </option>
              ))}
            </SearchableSelect>
          </div>
        </div>
      </Dialog>

      {/* MODAL 3: COLLECT BALANCE (تحصيل متبقي) */}
      <Dialog
        isOpen={collectBalanceModalOpen}
        onClose={() => setCollectBalanceModalOpen(false)}
        title="تحصيل متبقي على الفواتير المفتوحة"
        maxWidth="md"
        footer={
          <div className="flex items-center justify-end gap-2 w-full">
            <Button variant="outline" onClick={() => setCollectBalanceModalOpen(false)}>
              إلغاء
            </Button>
            <Button
              onClick={handleConfirmCollectPayment}
              disabled={!selectedInvoiceToPay || !currentShift || currentShift.status !== "OPEN"}
              className="bg-[#14181F] text-white hover:bg-[#262D38] font-bold"
            >
              تأكيد التحصيل
            </Button>
          </div>
        }
      >
        <div className="space-y-4 py-2 text-[13px]">
          {(!currentShift || currentShift.status !== "OPEN") && (
            <div className="p-3 bg-amber-50 border border-amber-200 rounded-xl text-amber-800 text-xs flex items-center justify-between">
              <div className="flex items-center gap-2">
                <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600" />
                <span>لا توجد وردية مفتوحة للكاشير. يجب فتح وردية أولاً لتسجيل المتحصلات.</span>
              </div>
              <button
                type="button"
                onClick={() => {
                  setCollectBalanceModalOpen(false);
                  openShiftModal();
                }}
                className="px-2.5 py-1 bg-amber-600 hover:bg-amber-700 text-white rounded-lg text-xs font-bold"
              >
                فتح وردية الآن
              </button>
            </div>
          )}

          {recentInvoicesList.length === 0 ? (
            <div className="text-center py-6 text-[#5B6470] space-y-2">
              <CheckCircle2 className="h-8 w-8 text-emerald-500 mx-auto" />
              <p className="font-bold text-gray-800">
                {selectedMember
                  ? `لا توجد فواتير مفتوحة عليها متبقي للعضو (${selectedMember.name}) حالياً`
                  : "لا توجد فواتير مفتوحة عليها متبقي حالياً."}
              </p>
            </div>
          ) : (
            <>
              <div>
                <label className="font-bold block mb-1">اختر الفاتورة للتحصيل:</label>
                <SearchableSelect
                  value={selectedInvoiceToPay?.id || ""}
                  onChange={(e) => {
                    const inv = recentInvoicesList.find((x) => x.id === e.target.value);
                    setSelectedInvoiceToPay(inv || null);
                    if (inv) setCollectAmountStr(fromMinor(inv.remainingAmount).toString());
                  }}
                  className="w-full px-3 py-2 bg-[#F2F4F1] border border-[#E1E5DF] rounded-xl font-bold"
                >
                  {recentInvoicesList.map((inv) => (
                    <option key={inv.id} value={inv.id}>
                      فاتورة #{inv.number} - {inv.member?.name || "عميل"} (متبقي:{" "}
                      {formatMoney(inv.remainingAmount)})
                    </option>
                  ))}
                </SearchableSelect>
              </div>

              {selectedInvoiceToPay && (
                <div className="p-3 bg-[#F2F4F1] rounded-xl space-y-1 text-[12px]">
                  <div className="flex justify-between">
                    <span className="text-[#5B6470]">إجمالي الفاتورة:</span>
                    <b className="font-mono">{formatMoney(selectedInvoiceToPay.total)}</b>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[#5B6470]">المحصل سابقاً:</span>
                    <b className="font-mono text-emerald-800">
                      {formatMoney(selectedInvoiceToPay.collectedAmount)}
                    </b>
                  </div>
                  <div className="flex justify-between text-red-700 font-bold border-t border-[#E1E5DF] pt-1">
                    <span>المتبقي المستحق:</span>
                    <span className="font-mono">{formatMoney(selectedInvoiceToPay.remainingAmount)}</span>
                  </div>
                </div>
              )}

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="font-bold block mb-1">طريقة السداد:</label>
                  <SearchableSelect
                    value={collectMethod}
                    onChange={(e) => setCollectMethod(e.target.value as any)}
                    className="w-full px-3 py-2 bg-[#F2F4F1] border border-[#E1E5DF] rounded-xl font-bold"
                  >
                    <option value="CASH">كاش (نقداً)</option>
                    <option value="INSTAPAY">إنستاباي</option>
                    <option value="CARD">فيزا / كارت</option>
                  </SearchableSelect>
                </div>

                <div>
                  <label className="font-bold block mb-1">المبلغ المحصل (ج.م):</label>
                  <input
                    type="number"
                    value={collectAmountStr}
                    onChange={(e) => setCollectAmountStr(e.target.value)}
                    className="w-full px-3 py-2 bg-[#F2F4F1] border border-[#E1E5DF] rounded-xl font-mono font-bold"
                  />
                </div>
              </div>
            </>
          )}
        </div>
      </Dialog>

      {/* MODAL 4: VOUCHERS (سند قبض / صرف نقدي وإلكتروني) */}
      <CashVoucherDialog
        isOpen={vouchersModalOpen}
        onClose={() => setVouchersModalOpen(false)}
        initialType={voucherType}
        initialMember={selectedMember}
        onSuccess={() => {
          setVouchersModalOpen(false);
          if (selectedMember) handleSelectMember(selectedMember);
        }}
      />

      {/* Create Member Modal */}
      <CreateMemberDialog
        isOpen={isCreateMemberOpen}
        onClose={() => setIsCreateMemberOpen(false)}
        onSuccess={(newMember) => {
          setMembers((prev) => [newMember, ...prev]);
          handleSelectMember(newMember);
          setIsCreateMemberOpen(false);
          toast({
            title: "تم تسجيل العضو واختياره بنجاح",
            description: `${newMember.name} (كود: ${newMember.code})`,
            variant: "success",
          });
        }}
      />

      {/* Fitness Profile Intake Modal for First-time Subscriber */}
      {selectedMember && (
        <FitnessProfileIntakeDialog
          isOpen={isIntakeModalOpen}
          onClose={() => setIsIntakeModalOpen(false)}
          member={selectedMember}
          planName={intakePlanName}
          coaches={coaches}
          onConfirm={handleConfirmIntakeAndCheckout}
        />
      )}
    </div>
  );
}
