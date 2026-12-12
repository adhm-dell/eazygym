"use client";

import React, { useEffect, useState } from "react";
import {
  Ticket,
  User,
  Phone,
  IdCard,
  Banknote,
  Smartphone,
  CreditCard,
  Search,
  CheckCircle2,
  AlertCircle,
  Loader2,
  Sparkles,
  X,
  Dumbbell,
} from "lucide-react";
import { useToast,
  SearchableSelect,
} from "@gym/ui";
import { sellApi } from "../../sell/api";
import { scanApi } from "../api";
import { formatMoney } from "../../../lib/money";
import { useShift } from "../../../lib/shift-context";
import type { Service, Staff } from "@gym/contracts";

interface SingleSessionDialogProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: (invoice: any) => void;
}

const SINGLE_SESSION_PATTERN = /سيشن|دخول|يومي|حصة|فردي|day\s*pass|single/i;

export function SingleSessionDialog({
  isOpen,
  onClose,
  onSuccess,
}: SingleSessionDialogProps) {
  const { toast } = useToast();
  const { isOpen: isShiftOpen, openShiftModal } = useShift();

  // Guest info
  const [selectedVisitorId, setSelectedVisitorId] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [nationalId, setNationalId] = useState("");
  const [notes, setNotes] = useState("");

  // Returning visitor lookup
  const [visitorSearch, setVisitorSearch] = useState("");
  const [visitorResults, setVisitorResults] = useState<
    Array<{
      id: string;
      name: string;
      phone: string;
      nationalId?: string | null;
      notes: string | null;
      _count?: { attendances: number };
    }>
  >([]);
  const [isSearchingVisitors, setIsSearchingVisitors] = useState(false);

  // Services & pricing
  const [services, setServices] = useState<Service[]>([]);
  const [coaches, setCoaches] = useState<Staff[]>([]);
  const [selectedCoachId, setSelectedCoachId] = useState<string>("");
  const [isLoadingServices, setIsLoadingServices] = useState(false);
  const [selectedServiceId, setSelectedServiceId] = useState<string>("CUSTOM");
  const [customTitle, setCustomTitle] = useState("سيشن واحدة / دخول يومي");
  const [priceEgp, setPriceEgp] = useState("");

  // Payment
  const [paymentMethod, setPaymentMethod] = useState<"CASH" | "INSTAPAY" | "CARD">("CASH");
  const [paymentRef, setPaymentRef] = useState("");

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Reset & load catalog services on open
  useEffect(() => {
    if (!isOpen) return;

    setSelectedVisitorId(null);
    setName("");
    setPhone("");
    setNationalId("");
    setNotes("");
    setVisitorSearch("");
    setVisitorResults([]);
    setSelectedCoachId("");
    setPaymentMethod("CASH");
    setPaymentRef("");
    setError(null);

    let cancelled = false;
    const loadServices = async () => {
      setIsLoadingServices(true);
      try {
        const [list, coachList] = await Promise.all([
          sellApi.listServices(),
          sellApi.listCoaches().catch(() => [] as Staff[]),
        ]);
        if (cancelled) return;
        const posServices = list.filter((s) => s.isActive && s.sellableAtPos);
        setServices(posServices);
        setCoaches(coachList);

        const preferred = posServices.find((s) => SINGLE_SESSION_PATTERN.test(s.name));
        if (preferred) {
          setSelectedServiceId(preferred.id);
          setPriceEgp((preferred.price / 100).toString());
        } else {
          setSelectedServiceId("CUSTOM");
          setCustomTitle("سيشن واحدة / دخول يومي");
          setPriceEgp("");
        }
      } catch {
        if (!cancelled) {
          setServices([]);
          setSelectedServiceId("CUSTOM");
        }
      } finally {
        if (!cancelled) setIsLoadingServices(false);
      }
    };

    loadServices();
    return () => {
      cancelled = true;
    };
  }, [isOpen]);

  // Debounced returning visitor search
  useEffect(() => {
    if (!isOpen) return;
    const q = visitorSearch.trim();
    if (q.length < 2) {
      setVisitorResults([]);
      setIsSearchingVisitors(false);
      return;
    }

    const timer = setTimeout(async () => {
      setIsSearchingVisitors(true);
      try {
        const rows = await scanApi.searchVisitors(q);
        setVisitorResults(rows);
      } catch {
        setVisitorResults([]);
      } finally {
        setIsSearchingVisitors(false);
      }
    }, 220);

    return () => clearTimeout(timer);
  }, [visitorSearch, isOpen]);

  if (!isOpen) return null;

  const handleSelectService = (val: string) => {
    setSelectedServiceId(val);
    if (val === "CUSTOM") {
      setCustomTitle("سيشن واحدة / دخول يومي");
      return;
    }
    const found = services.find((s) => s.id === val);
    if (found) {
      setPriceEgp((found.price / 100).toString());
    }
  };

  const handlePickVisitor = (v: {
    id: string;
    name: string;
    phone: string;
    nationalId?: string | null;
    notes: string | null;
  }) => {
    setSelectedVisitorId(v.id);
    setName(v.name);
    setPhone(v.phone);
    setNationalId(v.nationalId || "");
    setNotes(v.notes || "");
    setVisitorSearch("");
    setVisitorResults([]);
    setError(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!isShiftOpen) {
      toast({
        title: "الوردية مغلقة",
        description: "يجب فتح وردية الكاشير أولاً لتحصيل قيمة السيشن وتسجيل الدخول",
        variant: "warning",
      });
      openShiftModal();
      return;
    }

    const trimmedName = name.trim();
    const trimmedPhone = phone.trim();
    const trimmedNationalId = nationalId.trim();

    if (trimmedName.length < 2) {
      setError("يرجى إدخال الاسم بالكامل للعميل");
      return;
    }
    if (trimmedPhone.length < 10) {
      setError("يرجى إدخال رقم موبايل صحيح (10 أرقام على الأقل)");
      return;
    }
    if (trimmedNationalId.length < 6) {
      setError("يرجى إدخال الرقم القومي للعميل (14 رقم)");
      return;
    }

    const parsedPrice = parseFloat(priceEgp);
    if (isNaN(parsedPrice) || parsedPrice < 0) {
      setError("يرجى إدخال سعر السيشن بشكل صحيح");
      return;
    }

    const unitPricePiasters = Math.round(parsedPrice * 100);
    const chosenService =
      selectedServiceId !== "CUSTOM"
        ? services.find((s) => s.id === selectedServiceId)
        : null;
    const chosenCoach = selectedCoachId
      ? coaches.find((c) => c.id === selectedCoachId)
      : null;
    const baseDescription = chosenService
      ? chosenService.name
      : customTitle.trim() || (chosenCoach ? "حصة تدريب شخصي PT (فردية)" : "سيشن واحدة / دخول يومي");
    const itemDescription = chosenCoach
      ? `${baseDescription} · ${chosenCoach.name}`
      : baseDescription;

    setIsSubmitting(true);
    try {
      const invoice = await sellApi.createInvoice({
        memberId: null,
        visitor: {
          id: selectedVisitorId,
          name: trimmedName,
          phone: trimmedPhone,
          nationalId: trimmedNationalId,
          notes: notes.trim() || null,
        },
        checkInVisitor: true,
        items: [
          {
            kind: "SERVICE",
            serviceId: chosenService ? chosenService.id : undefined,
            coachId: chosenCoach ? chosenCoach.id : null,
            description: itemDescription,
            quantity: 1,
            unitPrice: unitPricePiasters,
          },
        ],
        payments:
          unitPricePiasters > 0
            ? [
                {
                  method: paymentMethod,
                  amount: unitPricePiasters,
                  reference: paymentRef.trim() || null,
                },
              ]
            : [],
        useWallet: false,
        note: `${chosenCoach ? `حصة برايفت (${chosenCoach.name})` : "سيشن واحدة"} · ${trimmedName} (${trimmedPhone}) · قومي: ${trimmedNationalId}${
          notes.trim() ? ` · ${notes.trim()}` : ""
        }`,
      });

      toast({
        title: "تم الدفع وتسجيل الدخول بنجاح",
        description: `تم تسجيل ${trimmedName} (${itemDescription}) · فاتورة #${invoice.number} · ${formatMoney(unitPricePiasters)}${
          chosenCoach ? ` · تم احتساب العمولة لـ ${chosenCoach.name}` : ""
        }`,
        variant: "success",
      });

      onSuccess(invoice);
      onClose();
    } catch (err: any) {
      setError(err?.message || "تعذر إتمام الدفع وتسجيل الدخول");
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/60 backdrop-blur-sm overflow-y-auto animate-in fade-in duration-150">
      <div
        className="relative w-full max-w-lg my-auto max-h-[92vh] bg-white rounded-3xl shadow-2xl border border-gray-100 overflow-hidden flex flex-col"
        dir="rtl"
      >
        {/* Header */}
        <div className="p-4 sm:p-5 border-b border-gray-100 bg-gray-50 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-3">
            <div className="h-10 w-10 rounded-xl bg-[#14181F] text-[#C6F24E] flex items-center justify-center font-bold shadow-sm">
              <Ticket className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-lg font-bold text-gray-900">
                سيشن واحدة / دخول يومي (عميل زائر)
              </h2>
              <p className="text-xs text-gray-500">
                تسجيل بيانات العميل وتحصيل قيمة السيشن وتسجيل دخوله للصالة فوراً
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-gray-400 hover:text-gray-600 p-1 rounded-lg cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex flex-col flex-1 min-h-0 overflow-hidden">
          <div className="p-5 sm:p-6 space-y-4 overflow-y-auto flex-1 min-h-0">
            {error && (
              <div className="p-3 bg-red-50 border border-red-200 rounded-xl text-red-700 text-xs font-bold flex items-center gap-2">
                <AlertCircle className="h-4 w-4 shrink-0 text-red-600" />
                <span>{error}</span>
              </div>
            )}

            {/* Returning visitor quick search */}
            <div className="p-3 bg-[#F6F8F5] border border-[#E1E5DF] rounded-2xl space-y-2">
              <label className="block text-[11px] font-bold text-[#5B6470]">
                عميل زار الجيم من قبل؟ ابحث بالاسم أو الهاتف أو الرقم القومي (اختياري)
              </label>
              <div className="relative">
                <Search className="absolute start-3 top-1/2 -translate-y-1/2 h-4 w-4 text-gray-400" />
                <input
                  type="text"
                  value={visitorSearch}
                  onChange={(e) => setVisitorSearch(e.target.value)}
                  placeholder="ابحث برقم الهاتف أو الاسم أو الرقم القومي..."
                  className="w-full ps-9 pe-8 py-2 rounded-xl border border-gray-200 bg-white text-xs font-medium focus:outline-none focus:border-[#14181F]"
                />
                {isSearchingVisitors && (
                  <Loader2 className="absolute end-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 animate-spin text-gray-400" />
                )}
              </div>

              {visitorResults.length > 0 && (
                <div className="bg-white border border-gray-200 rounded-xl divide-y divide-gray-100 max-h-36 overflow-y-auto shadow-sm">
                  {visitorResults.map((v) => (
                    <button
                      key={v.id}
                      type="button"
                      onClick={() => handlePickVisitor(v)}
                      className="w-full text-start px-3 py-2 hover:bg-[#F2F4F1] flex items-center justify-between gap-2 text-xs cursor-pointer"
                    >
                      <div className="min-w-0">
                        <span className="font-bold text-gray-900 block truncate">{v.name}</span>
                        <span className="text-[11px] text-gray-500 font-mono">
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

              {selectedVisitorId && (
                <div className="flex items-center justify-between text-[11px] text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-lg px-2.5 py-1.5 font-bold">
                  <span>تم استرجاع بيانات الزائر المسجل مسبقاً</span>
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedVisitorId(null);
                      setName("");
                      setPhone("");
                      setNationalId("");
                    }}
                    className="underline cursor-pointer"
                  >
                    إدخال عميل جديد
                  </button>
                </div>
              )}
            </div>

            {/* Guest required info */}
            <div className="space-y-3">
              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">
                  اسم العميل بالكامل <span className="text-red-500">*</span>
                </label>
                <div className="relative">
                  <User className="absolute start-3 top-1/2 -translate-y-1/2 h-4 w-4 text-gray-400" />
                  <input
                    type="text"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="مثال: محمود أحمد علي"
                    className="w-full ps-9 pe-3.5 py-2.5 rounded-xl border border-gray-200 text-sm focus:outline-none focus:ring-2 focus:ring-[#C6F24E] focus:border-black"
                    required
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-gray-700 mb-1">
                    رقم التليفون <span className="text-red-500">*</span>
                  </label>
                  <div className="relative">
                    <Phone className="absolute start-3 top-1/2 -translate-y-1/2 h-4 w-4 text-gray-400" />
                    <input
                      type="tel"
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      placeholder="01xxxxxxxxx"
                      className="w-full ps-9 pe-3.5 py-2.5 rounded-xl border border-gray-200 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-[#C6F24E] focus:border-black"
                      required
                    />
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="block text-xs font-bold text-gray-700">
                      الرقم القومي <span className="text-red-500">*</span>
                    </label>
                    <span className="text-[10px] font-mono text-gray-400">
                      {nationalId.trim().length}/14
                    </span>
                  </div>
                  <div className="relative">
                    <IdCard className="absolute start-3 top-1/2 -translate-y-1/2 h-4 w-4 text-gray-400" />
                    <input
                      type="text"
                      inputMode="numeric"
                      maxLength={20}
                      value={nationalId}
                      onChange={(e) => setNationalId(e.target.value.replace(/[^\d]/g, ""))}
                      placeholder="14 رقم قومي"
                      className="w-full ps-9 pe-3.5 py-2.5 rounded-xl border border-gray-200 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-[#C6F24E] focus:border-black"
                      required
                    />
                  </div>
                </div>
              </div>
            </div>

            {/* Service & Price */}
            <div className="p-4 bg-gray-50 border border-gray-200 rounded-2xl space-y-3">
              <div className="flex items-center gap-1.5 text-xs font-bold text-gray-800">
                <Sparkles className="h-3.5 w-3.5 text-[#62734b]" />
                <span>تفاصيل السيشن والسعر</span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-[1fr_140px] gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-gray-600 mb-1">
                    نوع الخدمة / السيشن
                  </label>
                  {isLoadingServices ? (
                    <div className="h-10 rounded-xl bg-white border border-gray-200 flex items-center justify-center text-xs text-gray-400">
                      جاري تحميل الخدمات...
                    </div>
                  ) : (
                    <SearchableSelect
                      value={selectedServiceId}
                      onChange={(e) => handleSelectService(e.target.value)}
                      className="w-full px-3 py-2.5 rounded-xl border border-gray-200 bg-white text-sm font-semibold focus:outline-none focus:border-black"
                    >
                      {services.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name} ({(s.price / 100).toFixed(0)} ج.م)
                        </option>
                      ))}
                      <option value="CUSTOM">سيشن واحدة / دخول يومي (سعر مخصص)</option>
                    </SearchableSelect>
                  )}
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-gray-600 mb-1">
                    المبلغ (ج.م) <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    value={priceEgp}
                    onChange={(e) => setPriceEgp(e.target.value)}
                    placeholder="100"
                    className="w-full px-3 py-2.5 rounded-xl border border-gray-200 bg-white text-sm font-mono font-bold focus:outline-none focus:ring-2 focus:ring-[#C6F24E] focus:border-black"
                    required
                  />
                </div>
              </div>

              {selectedServiceId === "CUSTOM" && (
                <div>
                  <label className="block text-[11px] font-semibold text-gray-600 mb-1">
                    وصف الفاتورة
                  </label>
                  <input
                    type="text"
                    value={customTitle}
                    onChange={(e) => setCustomTitle(e.target.value)}
                    placeholder="سيشن واحدة / دخول يومي"
                    className="w-full px-3 py-2 rounded-xl border border-gray-200 bg-white text-xs font-medium focus:outline-none focus:border-black"
                  />
                </div>
              )}

              {/* Optional Coach Selection for Single PT Session Commission */}
              <div className="pt-2 border-t border-gray-200/80 space-y-1.5">
                <label className="flex items-center gap-1.5 text-[11px] font-bold text-gray-700">
                  <Dumbbell className="h-3.5 w-3.5 text-[#14181F]" />
                  <span>الكابتن المسؤول (اختياري — لو الحصة برايفت PT لاحتساب الكوميشن)</span>
                </label>
                <SearchableSelect
                  value={selectedCoachId}
                  onChange={(e) => {
                    const nextCoachId = e.target.value;
                    setSelectedCoachId(nextCoachId);
                    if (
                      selectedServiceId === "CUSTOM" &&
                      nextCoachId &&
                      customTitle === "سيشن واحدة / دخول يومي"
                    ) {
                      setCustomTitle("حصة تدريب شخصي PT (فردية)");
                    } else if (
                      selectedServiceId === "CUSTOM" &&
                      !nextCoachId &&
                      customTitle === "حصة تدريب شخصي PT (فردية)"
                    ) {
                      setCustomTitle("سيشن واحدة / دخول يومي");
                    }
                  }}
                  className="w-full px-3 py-2 rounded-xl border border-gray-200 bg-white text-xs font-semibold text-gray-900 focus:outline-none focus:border-black"
                >
                  <option value="">بدون كابتن (سيشن جيم عامة / دخول يومي)</option>
                  {coaches.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </SearchableSelect>
                {selectedCoachId && (
                  <p className="text-[11px] text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-lg px-2.5 py-1.5 font-semibold">
                    سيتم إضافة قيمة الحصة تلقائياً لإيراد وعمولة الكابتن المختار في تقرير العمولات وكشف المرتبات.
                  </p>
                )}
              </div>
            </div>

            {/* Payment Method */}
            <div className="space-y-2.5">
              <label className="block text-xs font-bold text-gray-700">طريقة الدفع</label>
              <div className="grid grid-cols-3 gap-2">
                <button
                  type="button"
                  onClick={() => setPaymentMethod("CASH")}
                  className={`py-2.5 px-3 rounded-xl border text-xs font-bold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                    paymentMethod === "CASH"
                      ? "bg-[#14181F] text-[#C6F24E] border-[#14181F]"
                      : "bg-white text-gray-700 border-gray-200 hover:bg-gray-50"
                  }`}
                >
                  <Banknote className="h-4 w-4" />
                  <span>كاش</span>
                </button>
                <button
                  type="button"
                  onClick={() => setPaymentMethod("INSTAPAY")}
                  className={`py-2.5 px-3 rounded-xl border text-xs font-bold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                    paymentMethod === "INSTAPAY"
                      ? "bg-[#14181F] text-[#C6F24E] border-[#14181F]"
                      : "bg-white text-gray-700 border-gray-200 hover:bg-gray-50"
                  }`}
                >
                  <Smartphone className="h-4 w-4" />
                  <span>إنستاباي</span>
                </button>
                <button
                  type="button"
                  onClick={() => setPaymentMethod("CARD")}
                  className={`py-2.5 px-3 rounded-xl border text-xs font-bold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                    paymentMethod === "CARD"
                      ? "bg-[#14181F] text-[#C6F24E] border-[#14181F]"
                      : "bg-white text-gray-700 border-gray-200 hover:bg-gray-50"
                  }`}
                >
                  <CreditCard className="h-4 w-4" />
                  <span>بطاقة</span>
                </button>
              </div>

              {paymentMethod !== "CASH" && (
                <input
                  type="text"
                  value={paymentRef}
                  onChange={(e) => setPaymentRef(e.target.value)}
                  placeholder="رقم مرجع التحويل / إيصال البطاقة (اختياري)"
                  className="w-full px-3.5 py-2 rounded-xl border border-gray-200 text-xs focus:outline-none focus:border-black"
                />
              )}
            </div>

            {/* Notes */}
            <div>
              <label className="block text-xs font-semibold text-gray-700 mb-1">
                ملاحظات إضافية (اختياري)
              </label>
              <input
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="مثال: تجربة قبل الاشتراك الشهري..."
                className="w-full px-3.5 py-2 rounded-xl border border-gray-200 text-xs focus:outline-none focus:border-black"
              />
            </div>
          </div>

          <div className="p-4 sm:p-5 border-t border-gray-100 flex items-center justify-end gap-3 bg-white shrink-0">
            <button
              type="button"
              onClick={onClose}
              disabled={isSubmitting}
              className="px-4 py-2.5 rounded-xl border border-gray-200 text-sm font-medium text-gray-700 hover:bg-gray-50 cursor-pointer"
            >
              إلغاء
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className="px-5 py-2.5 rounded-xl bg-[#C6F24E] hover:bg-[#b5e03f] text-[#14181F] text-sm font-black shadow-sm transition-colors flex items-center gap-2 cursor-pointer"
            >
              {isSubmitting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>جاري التسجيل...</span>
                </>
              ) : (
                <>
                  <CheckCircle2 className="h-4 w-4" />
                  <span>تحصيل الدفع وتسجيل الدخول</span>
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
