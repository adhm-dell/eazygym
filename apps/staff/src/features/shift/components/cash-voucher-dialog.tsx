"use client";

import React, { useState, useEffect, useRef } from "react";
import { Dialog, Button, useToast } from "@gym/ui";
import { useShift } from "../../../lib/shift-context";
import { sellApi } from "../../sell/api";
import { toMinor } from "@gym/domain";
import { formatMoney } from "../../../lib/money";
import type { Member, CashVoucher } from "@gym/contracts";
import {
  ArrowDownLeft,
  ArrowUpRight,
  Search,
  X,
  User,
  Phone,
  Wallet,
  CreditCard,
  Banknote,
  Smartphone,
  CheckCircle,
} from "lucide-react";

export interface CashVoucherDialogProps {
  isOpen: boolean;
  onClose: () => void;
  initialType?: "RECEIPT" | "DISBURSEMENT";
  initialMember?: {
    id: string;
    name: string;
    code: string;
    phone?: string;
  } | null;
  onSuccess?: (voucher: CashVoucher) => void;
}

export function CashVoucherDialog({
  isOpen,
  onClose,
  initialType = "RECEIPT",
  initialMember = null,
  onSuccess,
}: CashVoucherDialogProps) {
  const { toast } = useToast();
  const { shift: currentShift, openShiftModal } = useShift();

  const [voucherType, setVoucherType] = useState<"RECEIPT" | "DISBURSEMENT">(initialType);
  const [selectedMember, setSelectedMember] = useState<{
    id: string;
    name: string;
    code: string;
    phone?: string;
  } | null>(initialMember);

  // Member search inside modal
  const [memberSearchQuery, setMemberSearchQuery] = useState("");
  const [searchResults, setSearchResults] = useState<Member[]>([]);
  const [isSearchingMember, setIsSearchingMember] = useState(false);
  const [showDropdown, setShowDropdown] = useState(false);
  const searchDropdownRef = useRef<HTMLDivElement>(null);

  // Voucher details
  const [voucherMethod, setVoucherMethod] = useState<"CASH" | "INSTAPAY" | "WALLET" | "CARD">("CASH");
  const [voucherAmountStr, setVoucherAmountStr] = useState("");
  const [voucherReason, setVoucherReason] = useState("");
  const [reference, setReference] = useState("");
  const [creditToWallet, setCreditToWallet] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Reset or initialize state when opening
  useEffect(() => {
    if (isOpen) {
      setVoucherType(initialType);
      setSelectedMember(initialMember || null);
      setMemberSearchQuery("");
      setSearchResults([]);
      setShowDropdown(false);
      setVoucherMethod("CASH");
      setVoucherAmountStr("");
      setVoucherReason("");
      setReference("");
      setCreditToWallet(false);
      setIsSubmitting(false);
    }
  }, [isOpen, initialType, initialMember]);

  // Live member search with debounce
  useEffect(() => {
    const q = memberSearchQuery.trim();
    if (q.length < 2) {
      setSearchResults([]);
      setIsSearchingMember(false);
      return;
    }

    const timer = setTimeout(async () => {
      setIsSearchingMember(true);
      try {
        const results = await sellApi.searchMembers(q);
        setSearchResults(results);
        setShowDropdown(true);
      } catch {
        // ignore
      } finally {
        setIsSearchingMember(false);
      }
    }, 250);

    return () => clearTimeout(timer);
  }, [memberSearchQuery]);

  // Dismiss dropdown on outside click
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (searchDropdownRef.current && !searchDropdownRef.current.contains(e.target as Node)) {
        setShowDropdown(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const handleSelectMember = (m: Member) => {
    setSelectedMember({
      id: m.id,
      name: m.name,
      code: m.code,
      phone: m.phone,
    });
    setMemberSearchQuery("");
    setShowDropdown(false);
  };

  const handleClearMember = () => {
    setSelectedMember(null);
    setCreditToWallet(false);
  };

  const handleQuickReason = (reasonText: string) => {
    setVoucherReason(reasonText);
  };

  const handleSubmit = async () => {
    if (!currentShift || currentShift.status !== "OPEN") {
      toast({
        title: "لا توجد وردية مفتوحة",
        description: "يجب فتح وردية الكاشير أولاً لتسجيل سندات القبض أو الصرف",
        variant: "warning",
      });
      openShiftModal();
      return;
    }

    const amountNum = parseFloat(voucherAmountStr);
    if (!amountNum || amountNum <= 0) {
      toast({
        title: "المبلغ غير صحيح",
        description: "يرجى إدخال مبلغ صحيح أكبر من الصفر",
        variant: "warning",
      });
      return;
    }

    if (!voucherReason.trim()) {
      toast({
        title: "السبب مطلوب",
        description: "يرجى كتابة سبب أو بيان السند بوضوح",
        variant: "warning",
      });
      return;
    }

    setIsSubmitting(true);
    try {
      const amountMinor = toMinor(amountNum);
      const voucher = await sellApi.createVoucher({
        type: voucherType,
        method: voucherMethod,
        amount: amountMinor,
        reason: voucherReason.trim(),
        memberId: selectedMember?.id || null,
        creditToWallet: selectedMember ? creditToWallet : false,
        reference: reference.trim() || undefined,
      });

      toast({
        title: voucherType === "RECEIPT" ? "تم إصدار سند القبض بنجاح" : "تم إصدار سند الصرف بنجاح",
        description: `${selectedMember ? `المتدرب: ${selectedMember.name} · ` : ""}المبلغ: ${formatMoney(voucher.amount)} · ${voucher.reason}`,
        variant: "success",
      });

      if (onSuccess) {
        onSuccess(voucher);
      }
      onClose();
    } catch (err: any) {
      toast({
        title: "تعذر إصدار السند",
        description: err.message || String(err),
        variant: "error",
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  const receiptQuickTags = [
    "تأمين لوكر / خزانة",
    "دفعة تحت الحساب",
    "إيداع نقدي لمحفظة العضو",
    "خدمة إضافية",
    "تسوية حساب",
  ];

  const disbursementQuickTags = [
    "استرداد تأمين لوكر",
    "استرداد باقي اشتراك",
    "مصاريف صيانة فورية",
    "مستلزمات نظافة وضيافة",
    "سحب من محفظة العضو",
  ];

  return (
    <Dialog
      isOpen={isOpen}
      onClose={onClose}
      title={voucherType === "RECEIPT" ? "إصدار سند قبض (توريد أموال)" : "إصدار سند صرف (خروج أموال)"}
      maxWidth="md"
      footer={
        <div className="flex items-center justify-between w-full">
          <Button variant="outline" onClick={onClose} disabled={isSubmitting}>
            إلغاء
          </Button>
          <Button
            onClick={handleSubmit}
            disabled={isSubmitting}
            className={`font-bold px-6 text-white ${
              voucherType === "RECEIPT"
                ? "bg-emerald-600 hover:bg-emerald-700"
                : "bg-red-600 hover:bg-red-700"
            }`}
          >
            {isSubmitting ? "جاري الإصدار..." : voucherType === "RECEIPT" ? "تأكيد وإصدار سند القبض" : "تأكيد وإصدار سند الصرف"}
          </Button>
        </div>
      }
    >
      <div className="space-y-4 py-1 text-[13px]" dir="rtl">
        {/* Voucher Type Selector */}
        <div className="grid grid-cols-2 gap-2 bg-[#F2F4F1] p-1 rounded-2xl">
          <button
            type="button"
            onClick={() => setVoucherType("RECEIPT")}
            className={`flex items-center justify-center gap-2 py-2.5 rounded-xl font-bold transition-all ${
              voucherType === "RECEIPT"
                ? "bg-emerald-600 text-white shadow-md shadow-emerald-600/20"
                : "text-[#5B6470] hover:text-[#14181F]"
            }`}
          >
            <ArrowDownLeft className="h-4 w-4" />
            <span>سند قبض (توريد نقدية / تحصيل)</span>
          </button>
          <button
            type="button"
            onClick={() => setVoucherType("DISBURSEMENT")}
            className={`flex items-center justify-center gap-2 py-2.5 rounded-xl font-bold transition-all ${
              voucherType === "DISBURSEMENT"
                ? "bg-red-600 text-white shadow-md shadow-red-600/20"
                : "text-[#5B6470] hover:text-[#14181F]"
            }`}
          >
            <ArrowUpRight className="h-4 w-4" />
            <span>سند صرف (خروج نقدية / استرداد)</span>
          </button>
        </div>

        {/* Member Selector / Linking Section */}
        <div className="bg-[#FAFBF9] border border-[#E1E5DF] rounded-2xl p-3.5 space-y-2">
          <div className="flex items-center justify-between text-xs font-bold text-[#5B6470]">
            <span className="flex items-center gap-1.5">
              <User className="h-3.5 w-3.5 text-[#14181F]" />
              <span>المتدرب / العضو المرتبط بالسند:</span>
            </span>
            {selectedMember ? (
              <button
                type="button"
                onClick={handleClearMember}
                className="text-red-500 hover:text-red-700 flex items-center gap-1 text-[11px]"
              >
                <X className="h-3 w-3" />
                <span>إلغاء التحديد (سند عام للجيم)</span>
              </button>
            ) : (
              <span className="text-[11px] text-[#8C95A0]">اختياري (يمكن تركه عام للجيم)</span>
            )}
          </div>

          {selectedMember ? (
            <div className="flex items-center justify-between bg-white border border-[#C6F24E] p-2.5 rounded-xl">
              <div className="flex items-center gap-3">
                <div className="h-9 w-9 rounded-full bg-[#14181F] text-[#C6F24E] flex items-center justify-center font-bold text-sm">
                  {selectedMember.name.slice(0, 1)}
                </div>
                <div>
                  <div className="font-bold text-[#14181F] flex items-center gap-2">
                    <span>{selectedMember.name}</span>
                    <span className="bg-[#F2F4F1] text-[#5B6470] text-[10px] font-mono px-1.5 py-0.5 rounded">
                      #{selectedMember.code}
                    </span>
                  </div>
                  {selectedMember.phone && (
                    <div className="text-xs text-[#5B6470] flex items-center gap-1">
                      <Phone className="h-3 w-3" />
                      <span>{selectedMember.phone}</span>
                    </div>
                  )}
                </div>
              </div>
              <div className="flex items-center gap-1 text-emerald-600 text-xs font-bold">
                <CheckCircle className="h-4 w-4" />
                <span>تم الربط</span>
              </div>
            </div>
          ) : (
            <div className="relative" ref={searchDropdownRef}>
              <div className="relative flex items-center">
                <input
                  type="text"
                  value={memberSearchQuery}
                  onChange={(e) => setMemberSearchQuery(e.target.value)}
                  onFocus={() => {
                    if (searchResults.length > 0) setShowDropdown(true);
                  }}
                  placeholder="ابحث بالاسم أو رقم التليفون أو كود العضوية..."
                  className="w-full text-xs px-3 py-2 pe-8 bg-white border border-[#E1E5DF] rounded-xl outline-none focus:border-[#14181F]"
                />
                <Search className="h-4 w-4 text-[#5B6470] absolute end-2.5" />
              </div>

              {/* Dropdown search results */}
              {showDropdown && searchResults.length > 0 && (
                <div className="absolute z-20 start-0 end-0 mt-1 bg-white border border-[#E1E5DF] rounded-xl shadow-lg max-h-48 overflow-y-auto">
                  {searchResults.map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => handleSelectMember(m)}
                      className="w-full text-start p-2.5 hover:bg-[#F2F4F1] flex items-center justify-between border-b border-[#F2F4F1] last:border-none transition-colors"
                    >
                      <div>
                        <div className="font-bold text-[#14181F] text-xs">{m.name}</div>
                        <div className="text-[11px] text-[#5B6470]">{m.phone}</div>
                      </div>
                      <span className="bg-[#F2F4F1] text-[#14181F] text-[10px] font-mono px-2 py-0.5 rounded">
                        #{m.code}
                      </span>
                    </button>
                  ))}
                </div>
              )}
              {isSearchingMember && (
                <div className="text-[11px] text-[#5B6470] mt-1 pe-1">جاري البحث...</div>
              )}
            </div>
          )}

          {/* Optional Wallet Balance Credit/Debit Toggle */}
          {selectedMember && (
            <label className="flex items-center gap-2 cursor-pointer pt-1 font-bold text-xs text-[#14181F]">
              <input
                type="checkbox"
                checked={creditToWallet}
                onChange={(e) => setCreditToWallet(e.target.checked)}
                className="rounded border-[#E1E5DF] text-emerald-600 focus:ring-0"
              />
              <span>
                {voucherType === "RECEIPT"
                  ? `إيداع هذا المبلغ في رصيد محفظة العضو (${selectedMember.name})`
                  : `خصم هذا المبلغ من رصيد محفظة العضو (${selectedMember.name})`}
              </span>
            </label>
          )}
        </div>

        {/* Payment Method Selector */}
        <div>
          <label className="font-bold block mb-1.5 text-xs text-[#14181F]">طريقة المعاملة / الدفع:</label>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            <button
              type="button"
              onClick={() => setVoucherMethod("CASH")}
              className={`p-2.5 rounded-xl border flex flex-col items-center gap-1.5 font-bold text-xs transition-all ${
                voucherMethod === "CASH"
                  ? "bg-[#14181F] text-[#C6F24E] border-[#14181F] shadow-sm"
                  : "bg-white text-[#5B6470] border-[#E1E5DF] hover:border-[#14181F]"
              }`}
            >
              <Banknote className="h-4 w-4" />
              <span>كاش (الدرج)</span>
            </button>

            <button
              type="button"
              onClick={() => setVoucherMethod("INSTAPAY")}
              className={`p-2.5 rounded-xl border flex flex-col items-center gap-1.5 font-bold text-xs transition-all ${
                voucherMethod === "INSTAPAY"
                  ? "bg-[#14181F] text-[#C6F24E] border-[#14181F] shadow-sm"
                  : "bg-white text-[#5B6470] border-[#E1E5DF] hover:border-[#14181F]"
              }`}
            >
              <Smartphone className="h-4 w-4" />
              <span>إنستاباي</span>
            </button>

            <button
              type="button"
              onClick={() => setVoucherMethod("WALLET")}
              className={`p-2.5 rounded-xl border flex flex-col items-center gap-1.5 font-bold text-xs transition-all ${
                voucherMethod === "WALLET"
                  ? "bg-[#14181F] text-[#C6F24E] border-[#14181F] shadow-sm"
                  : "bg-white text-[#5B6470] border-[#E1E5DF] hover:border-[#14181F]"
              }`}
            >
              <Wallet className="h-4 w-4" />
              <span>محفظة (فودافون)</span>
            </button>

            <button
              type="button"
              onClick={() => setVoucherMethod("CARD")}
              className={`p-2.5 rounded-xl border flex flex-col items-center gap-1.5 font-bold text-xs transition-all ${
                voucherMethod === "CARD"
                  ? "bg-[#14181F] text-[#C6F24E] border-[#14181F] shadow-sm"
                  : "bg-white text-[#5B6470] border-[#E1E5DF] hover:border-[#14181F]"
              }`}
            >
              <CreditCard className="h-4 w-4" />
              <span>فيزا / بطاقة</span>
            </button>
          </div>
        </div>

        {/* If Wallet or InstaPay: Reference / Phone Number */}
        {(voucherMethod === "WALLET" || voucherMethod === "INSTAPAY") && (
          <div className="bg-[#F2F4F1] p-2.5 rounded-xl space-y-1">
            <label className="font-bold block text-xs text-[#14181F]">
              {voucherMethod === "WALLET"
                ? "رقم محفظة فودافون كاش / رقم التحويل المرجعي (اختياري):"
                : "رقم مرجع إنستاباي / اسم الحساب المحول منه (اختياري):"}
            </label>
            <input
              type="text"
              value={reference}
              onChange={(e) => setReference(e.target.value)}
              placeholder="رقم مرجعي أو رقم عملية التحويل..."
              className="w-full px-3 py-2 bg-white border border-[#E1E5DF] rounded-lg text-xs font-mono outline-none focus:border-[#14181F]"
            />
          </div>
        )}

        {/* Amount Input */}
        <div>
          <label className="font-bold block mb-1 text-xs text-[#14181F]">المبلغ (ج.م) *</label>
          <div className="relative flex items-center">
            <input
              type="number"
              step="0.01"
              value={voucherAmountStr}
              onChange={(e) => setVoucherAmountStr(e.target.value)}
              placeholder="0.00"
              className="w-full px-3 py-2.5 pe-12 bg-[#F2F4F1] border border-[#E1E5DF] rounded-xl font-mono font-bold text-lg text-[#14181F] outline-none focus:bg-white focus:border-[#14181F]"
            />
            <span className="absolute end-3 text-xs font-bold text-[#5B6470]">ج.م</span>
          </div>
        </div>

        {/* Reason / Note Input */}
        <div>
          <div className="flex items-center justify-between mb-1">
            <label className="font-bold text-xs text-[#14181F]">سبب السند والبيان *</label>
          </div>
          <input
            type="text"
            value={voucherReason}
            onChange={(e) => setVoucherReason(e.target.value)}
            placeholder="مثال: استرداد رسوم خزانة / إيداع رصيد / شراء مستلزمات..."
            className="w-full px-3 py-2 bg-[#F2F4F1] border border-[#E1E5DF] rounded-xl text-xs outline-none focus:bg-white focus:border-[#14181F]"
          />

          {/* Quick Reason Suggestion Tags */}
          <div className="flex flex-wrap gap-1.5 mt-2">
            {(voucherType === "RECEIPT" ? receiptQuickTags : disbursementQuickTags).map((tag) => (
              <button
                key={tag}
                type="button"
                onClick={() => handleQuickReason(tag)}
                className="text-[11px] bg-white border border-[#E1E5DF] hover:border-[#14181F] px-2.5 py-1 rounded-lg text-[#5B6470] hover:text-[#14181F] transition-colors"
              >
                + {tag}
              </button>
            ))}
          </div>
        </div>
      </div>
    </Dialog>
  );
}
