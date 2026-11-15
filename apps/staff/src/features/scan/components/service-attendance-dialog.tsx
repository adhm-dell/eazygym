"use client";

import React, { useState, useEffect, useCallback } from "react";
import {
  Dialog,
  Button,
  Badge,
  Input,
  useToast,
} from "@gym/ui";
import {
  Sparkles,
  Users,
  Search,
  UserCheck,
  Check,
  UserPlus,
  AlertCircle,
  Clock,
  Dumbbell,
  Phone,
  Hash,
  X,
  FileText,
} from "lucide-react";
import { scanApi } from "../api";
import { membersApi } from "../../members/api";
import { useShift } from "../../../lib/shift-context";

interface ServiceAttendanceDialogProps {
  isOpen: boolean;
  onClose: () => void;
  initialMember?: {
    id: string;
    name: string;
    code: string;
    phone?: string;
  } | null;
  initialTab?: "services" | "invitations";
  onSuccess: () => void;
}

export function ServiceAttendanceDialog({
  isOpen,
  onClose,
  initialMember,
  initialTab = "services",
  onSuccess,
}: ServiceAttendanceDialogProps) {
  const { toast } = useToast();
  const { shift: currentShift, openShiftModal } = useShift();

  const [activeTab, setActiveTab] = useState<"services" | "invitations">(initialTab);
  const [selectedMember, setSelectedMember] = useState<{
    id: string;
    name: string;
    code: string;
    phone?: string;
  } | null>(initialMember || null);

  // Member search state
  const [memberSearchQuery, setMemberSearchQuery] = useState("");
  const [memberSearchResults, setMemberSearchResults] = useState<any[]>([]);
  const [isSearchingMembers, setIsSearchingMembers] = useState(false);

  // Allowance data state
  const [allowanceData, setAllowanceData] = useState<{
    member: any;
    activeSubscriptions: any[];
    allServices: any[];
  } | null>(null);
  const [isLoadingAllowances, setIsLoadingAllowances] = useState(false);

  // Recording states
  const [isSubmittingService, setIsSubmittingService] = useState(false);
  const [isSubmittingInvitation, setIsSubmittingInvitation] = useState(false);

  // Invitation guest modes: "new" | "visitor" | "member"
  const [invitationSource, setInvitationSource] = useState<"new" | "visitor" | "member">("new");

  // New visitor fields
  const [newVisitorName, setNewVisitorName] = useState("");
  const [newVisitorPhone, setNewVisitorPhone] = useState("");
  const [newVisitorNotes, setNewVisitorNotes] = useState("");

  // Existing visitor selection
  const [visitorSearchQuery, setVisitorSearchQuery] = useState("");
  const [visitorSearchResults, setVisitorSearchResults] = useState<any[]>([]);
  const [selectedVisitor, setSelectedVisitor] = useState<any | null>(null);
  const [isSearchingVisitors, setIsSearchingVisitors] = useState(false);

  // Existing member as guest
  const [guestMemberSearchQuery, setGuestMemberSearchQuery] = useState("");
  const [guestMemberSearchResults, setGuestMemberSearchResults] = useState<any[]>([]);
  const [selectedGuestMember, setSelectedGuestMember] = useState<any | null>(null);
  const [isSearchingGuestMembers, setIsSearchingGuestMembers] = useState(false);

  // Selected subscription for invitation
  const [selectedSubIdForInvitation, setSelectedSubIdForInvitation] = useState<string>("");

  // Reset tab on open
  useEffect(() => {
    if (isOpen) {
      setActiveTab(initialTab);
      if (initialMember) {
        setSelectedMember(initialMember);
      }
    }
  }, [isOpen, initialMember, initialTab]);

  // Load member allowances
  const loadAllowances = useCallback(async (memberId: string) => {
    try {
      setIsLoadingAllowances(true);
      const data = await scanApi.getMemberAllowances(memberId);
      setAllowanceData(data);
      // Auto-select first subscription with remaining invitations if any
      const subWithInv = data?.activeSubscriptions?.find(
        (s) => s.remainingInvitations > 0
      );
      if (subWithInv) {
        setSelectedSubIdForInvitation(subWithInv.subscriptionId);
      } else if (data?.activeSubscriptions && data.activeSubscriptions.length > 0 && data.activeSubscriptions[0]) {
        setSelectedSubIdForInvitation(data.activeSubscriptions[0].subscriptionId);
      }
    } catch (err: any) {
      toast({
        title: "تعذر تحميل بيانات العضو",
        description: err.message || "حدث خطأ أثناء جلب تفاصيل الخدمات والدعوات",
        variant: "error",
      });
    } finally {
      setIsLoadingAllowances(false);
    }
  }, [toast]);

  useEffect(() => {
    if (selectedMember?.id && isOpen) {
      loadAllowances(selectedMember.id);
    } else {
      setAllowanceData(null);
    }
  }, [selectedMember?.id, isOpen, loadAllowances]);

  // Search members (debounced)
  useEffect(() => {
    if (!memberSearchQuery.trim() || selectedMember) {
      setMemberSearchResults([]);
      return;
    }

    const timer = setTimeout(async () => {
      try {
        setIsSearchingMembers(true);
        const res = await membersApi.listMembers({
          query: memberSearchQuery.trim(),
        });
        setMemberSearchResults((res as any[]) || []);
      } catch {
        // ignore
      } finally {
        setIsSearchingMembers(false);
      }
    }, 250);

    return () => clearTimeout(timer);
  }, [memberSearchQuery, selectedMember]);

  // Search visitors registry
  useEffect(() => {
    if (invitationSource !== "visitor") return;

    const timer = setTimeout(async () => {
      try {
        setIsSearchingVisitors(true);
        const res = await scanApi.searchVisitors(visitorSearchQuery.trim() || undefined);
        setVisitorSearchResults(res || []);
      } catch {
        // ignore
      } finally {
        setIsSearchingVisitors(false);
      }
    }, 250);

    return () => clearTimeout(timer);
  }, [invitationSource, visitorSearchQuery]);

  // Search guest members
  useEffect(() => {
    if (invitationSource !== "member" || !guestMemberSearchQuery.trim()) {
      setGuestMemberSearchResults([]);
      return;
    }

    const timer = setTimeout(async () => {
      try {
        setIsSearchingGuestMembers(true);
        const res = await membersApi.listMembers({
          query: guestMemberSearchQuery.trim(),
        });
        // Exclude current host member
        setGuestMemberSearchResults(
          ((res as any[]) || []).filter((m: any) => m.id !== selectedMember?.id)
        );
      } catch {
        // ignore
      } finally {
        setIsSearchingGuestMembers(false);
      }
    }, 250);

    return () => clearTimeout(timer);
  }, [invitationSource, guestMemberSearchQuery, selectedMember?.id]);

  // Handle recording service attendance
  const handleRecordServiceUsage = async (
    serviceId: string,
    serviceName: string,
    subscriptionId?: string | null
  ) => {
    if (!currentShift || currentShift.status !== "OPEN") {
      toast({
        title: "الوردية مغلقة",
        description: "يجب فتح وردية الكاشير أولاً لتسجيل الخدمات والدعوات",
        variant: "warning",
      });
      openShiftModal();
      return;
    }
    if (!selectedMember) return;
    try {
      setIsSubmittingService(true);
      await scanApi.recordServiceUsage({
        memberId: selectedMember.id,
        serviceId,
        subscriptionId: subscriptionId || null,
      });

      toast({
        title: "تم تسجيل حضور الخدمة بنجاح",
        description: `تم تسجيل حضور (${serviceName}) للعضو ${selectedMember.name}`,
        variant: "success",
      });

      // Refresh allowances & notify parent
      await loadAllowances(selectedMember.id);
      onSuccess();
    } catch (err: any) {
      toast({
        title: "تعذر تسجيل حضور الخدمة",
        description: err.message || "حدث خطأ أثناء تسجيل حضور الخدمة",
        variant: "error",
      });
    } finally {
      setIsSubmittingService(false);
    }
  };

  // Handle recording visitor invitation
  const handleRecordInvitation = async () => {
    if (!currentShift || currentShift.status !== "OPEN") {
      toast({
        title: "الوردية مغلقة",
        description: "يجب فتح وردية الكاشير أولاً لتسجيل الخدمات والدعوات",
        variant: "warning",
      });
      openShiftModal();
      return;
    }
    if (!selectedMember) return;

    const payload: any = {
      invitedByMemberId: selectedMember.id,
      subscriptionId: selectedSubIdForInvitation || null,
    };

    if (invitationSource === "new") {
      if (!newVisitorName.trim() || !newVisitorPhone.trim()) {
        toast({
          title: "بيانات ناقصة",
          description: "يرجى إدخال اسم ورقم هاتف الزائر الجديد",
          variant: "error",
        });
        return;
      }
      payload.newVisitor = {
        name: newVisitorName.trim(),
        phone: newVisitorPhone.trim(),
        notes: newVisitorNotes.trim() || null,
      };
    } else if (invitationSource === "visitor") {
      if (!selectedVisitor) {
        toast({
          title: "يرجى تحديد الزائر",
          description: "اختر الزائر من سجل الزوار السابقين",
          variant: "error",
        });
        return;
      }
      payload.visitorId = selectedVisitor.id;
    } else if (invitationSource === "member") {
      if (!selectedGuestMember) {
        toast({
          title: "يرجى تحديد العضو",
          description: "اختر العضو المراد دعوته من قائمة الأعضاء",
          variant: "error",
        });
        return;
      }
      payload.guestMemberId = selectedGuestMember.id;
    }

    try {
      setIsSubmittingInvitation(true);
      await scanApi.checkInVisitor(payload);

      const guestLabel =
        invitationSource === "new"
          ? newVisitorName
          : invitationSource === "visitor"
            ? selectedVisitor.name
            : selectedGuestMember.name;

      toast({
        title: "تم تسجيل حضور الدعوة بنجاح",
        description: `تم تسجيل دعوة الزائر (${guestLabel}) وخصمها من رصيد العضو`,
        variant: "success",
      });

      // Reset form
      setNewVisitorName("");
      setNewVisitorPhone("");
      setNewVisitorNotes("");
      setSelectedVisitor(null);
      setSelectedGuestMember(null);

      // Refresh allowances & notify parent
      await loadAllowances(selectedMember.id);
      onSuccess();
    } catch (err: any) {
      toast({
        title: "تعذر تسجيل حضور الدعوة",
        description: err.message || "حدث خطأ أثناء تسجيل حضور الدعوة",
        variant: "error",
      });
    } finally {
      setIsSubmittingInvitation(false);
    }
  };

  // Calculate total invitations across subscriptions
  const totalRemainingInvitations =
    allowanceData?.activeSubscriptions.reduce(
      (sum, s) => sum + (s.remainingInvitations || 0),
      0
    ) ?? 0;

  return (
    <Dialog
      isOpen={isOpen}
      onClose={onClose}
      title="تسجيل حضور الخدمات والدعوات"
      maxWidth="lg"
    >
      <div className="space-y-4 max-h-[80vh] overflow-y-auto px-1 -mx-1" dir="rtl">
        {/* Member Selector / Active Member Card */}
        <div className="bg-gray-50 border border-gray-200 rounded-xl p-3.5">
          {!selectedMember ? (
            <div className="space-y-2">
              <label className="text-xs font-bold text-gray-700 block">
                اختر العضو (ابحث بالاسم أو رقم الهاتف أو كود العضوية):
              </label>
              <div className="relative">
                <Search className="absolute right-3 top-2.5 h-4 w-4 text-gray-400" />
                <input
                  type="text"
                  value={memberSearchQuery}
                  onChange={(e) => setMemberSearchQuery(e.target.value)}
                  placeholder="ابحث عن العضو..."
                  className="w-full pr-9 pl-3 py-2 bg-white border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-[#62734b]"
                  autoFocus
                />
              </div>

              {isSearchingMembers && (
                <p className="text-xs text-gray-500 py-1 text-center">جاري البحث...</p>
              )}

              {memberSearchResults.length > 0 && (
                <div className="bg-white border border-gray-200 rounded-lg shadow-sm divide-y divide-gray-100 max-h-48 overflow-y-auto mt-1">
                  {memberSearchResults.map((m) => (
                    <div
                      key={m.id}
                      onClick={() => {
                        setSelectedMember(m);
                        setMemberSearchQuery("");
                        setMemberSearchResults([]);
                      }}
                      className="p-2.5 hover:bg-gray-50 cursor-pointer flex items-center justify-between transition-colors"
                    >
                      <div>
                        <span className="font-bold text-sm text-gray-800 block">
                          {m.name}
                        </span>
                        <span className="text-xs text-gray-500">
                          هاتف: {m.phone || "غير مسجل"}
                        </span>
                      </div>
                      <Badge variant="w">كود: {m.code}</Badge>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ) : (
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div className="h-10 w-10 rounded-full bg-[#14181F] text-white flex items-center justify-center font-bold text-sm">
                  {selectedMember.name.slice(0, 2)}
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-bold text-base text-gray-900">
                      {selectedMember.name}
                    </span>
                    <Badge variant="g">كود: {selectedMember.code}</Badge>
                  </div>
                  {selectedMember.phone && (
                    <span className="text-xs text-gray-500 font-mono">
                      {selectedMember.phone}
                    </span>
                  )}
                </div>
              </div>

              {!initialMember && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setSelectedMember(null);
                    setAllowanceData(null);
                  }}
                  className="text-xs h-7 px-2"
                >
                  تغيير العضو
                </Button>
              )}
            </div>
          )}
        </div>

        {selectedMember && (
          <>
            {/* Tabs Selector: Services vs Invitations */}
            <div className="flex border-b border-gray-200">
              <button
                type="button"
                onClick={() => setActiveTab("services")}
                className={`flex-1 pb-3 text-center text-sm font-bold flex items-center justify-center gap-2 border-b-2 transition-all ${
                  activeTab === "services"
                    ? "border-[#62734b] text-[#14181F]"
                    : "border-transparent text-gray-500 hover:text-gray-700"
                }`}
              >
                <Sparkles className="h-4 w-4" />
                <span>حضور الخدمات (InBody / سبا)</span>
              </button>

              <button
                type="button"
                onClick={() => setActiveTab("invitations")}
                className={`flex-1 pb-3 text-center text-sm font-bold flex items-center justify-center gap-2 border-b-2 transition-all ${
                  activeTab === "invitations"
                    ? "border-[#62734b] text-[#14181F]"
                    : "border-transparent text-gray-500 hover:text-gray-700"
                }`}
              >
                <Users className="h-4 w-4" />
                <span>تسجيل دعوة زائر (Invitations)</span>
                {totalRemainingInvitations > 0 && (
                  <span className="bg-[#A2C76A] text-[#14181F] text-[11px] font-bold px-1.5 py-0.2 rounded-full">
                    {totalRemainingInvitations}
                  </span>
                )}
              </button>
            </div>

            {isLoadingAllowances ? (
              <div className="py-12 text-center text-sm text-gray-500">
                جاري تحميل تفاصيل الخدمات والاشتراكات...
              </div>
            ) : (
              <>
                {/* ========================================================= */}
                {/* TAB 1: SERVICES & INBODY ATTENDANCE                       */}
                {/* ========================================================= */}
                {activeTab === "services" && (
                  <div className="space-y-4">
                    {/* Included Services from Subscriptions */}
                    <div>
                      <h4 className="text-xs font-bold text-gray-600 mb-2">
                        الخدمات المشمولة في اشتراكات العضو الحالية:
                      </h4>

                      {allowanceData?.activeSubscriptions.length === 0 ? (
                        <div className="p-4 bg-amber-50 border border-amber-200 rounded-xl text-xs text-amber-800 text-center">
                          لا توجد اشتراكات نشطة حالياً لهذا العضو.
                        </div>
                      ) : (() => {
                        const subsWithServices = (allowanceData?.activeSubscriptions || []).filter(
                          (sub) => sub.includedServices.length > 0
                        );

                        if (subsWithServices.length === 0) {
                          return (
                            <div className="p-3.5 bg-gray-50 border border-gray-200 rounded-xl text-center space-y-1">
                              <p className="text-xs font-bold text-gray-700">
                                لا توجد خدمات إضافية مشمولة (مثل InBody أو ساونا) في باقات العضو الحالية.
                              </p>
                              <p className="text-[11px] text-gray-500">
                                يمكنك تسجيل حضور أي خدمة مباشرة للعضو من قائمة خدمات النادي بالأسفل.
                              </p>
                            </div>
                          );
                        }

                        return (
                          <div className="space-y-2.5">
                            {subsWithServices.map((sub) => (
                              <div
                                key={sub.subscriptionId}
                                className="border border-gray-200 rounded-xl p-3 bg-white space-y-2.5"
                              >
                                <div className="flex items-center justify-between border-b border-gray-100 pb-2">
                                  <div className="flex items-center gap-2">
                                    <span className="font-bold text-sm text-gray-900">
                                      {sub.planName}
                                    </span>
                                    <Badge variant="w">
                                      {sub.planKind === "GYM"
                                        ? "جيم"
                                        : sub.planKind === "PT"
                                          ? "برايفت"
                                          : "حصة"}
                                    </Badge>
                                  </div>
                                  <span className="text-xs text-gray-500 font-mono">
                                    ينتهي: {sub.endDate.slice(0, 10)}
                                  </span>
                                </div>

                                <div className="divide-y divide-gray-100">
                                  {sub.includedServices.map((srv: any) => {
                                    const isExhausted =
                                      srv.remaining !== null && srv.remaining <= 0;

                                    return (
                                      <div
                                        key={srv.serviceId}
                                        className="flex items-center justify-between py-2 gap-2"
                                      >
                                        <div>
                                          <span className="font-bold text-sm text-gray-800 block">
                                            {srv.serviceName}
                                          </span>
                                          <span className="text-xs text-gray-500">
                                            {srv.totalAllowed === null ? (
                                              <span className="text-emerald-700 font-bold">
                                                غير محدود (تم استخدام: {srv.usedCount} مرة)
                                              </span>
                                            ) : (
                                              <span>
                                                المتبقي:{" "}
                                                <strong
                                                  className={
                                                    isExhausted
                                                      ? "text-red-600"
                                                      : "text-emerald-700"
                                                  }
                                                >
                                                  {srv.remaining}
                                                </strong>{" "}
                                                من {srv.totalAllowed} (مستخدم: {srv.usedCount})
                                              </span>
                                            )}
                                          </span>
                                        </div>

                                        <Button
                                          variant={isExhausted ? "outline" : "lime"}
                                          size="sm"
                                          disabled={isExhausted || isSubmittingService}
                                          onClick={() =>
                                            handleRecordServiceUsage(
                                              srv.serviceId,
                                              srv.serviceName,
                                              sub.subscriptionId
                                            )
                                          }
                                          className="text-xs font-bold"
                                        >
                                          {isExhausted ? "استُهلكت بالكامل" : "تسجيل الحضور"}
                                        </Button>
                                      </div>
                                    );
                                  })}
                                </div>
                              </div>
                            ))}
                          </div>
                        );
                      })()}
                    </div>

                    {/* All Gym Services (Stand-alone or cash service check-in) */}
                    {allowanceData?.allServices && allowanceData.allServices.length > 0 && (
                      <div className="pt-2 border-t border-gray-100">
                        <h4 className="text-xs font-bold text-gray-600 mb-2">
                          تسجيل خدمة مباشرة من قائمة خدمات الجيم:
                        </h4>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          {allowanceData.allServices.map((srv) => (
                            <div
                              key={srv.id}
                              className="border border-gray-200 rounded-lg p-2.5 flex items-center justify-between bg-gray-50/50 hover:bg-gray-50 transition-colors"
                            >
                              <div>
                                <span className="font-bold text-xs text-gray-900 block">
                                  {srv.name}
                                </span>
                                <span className="text-[11px] text-gray-500">
                                  {(srv.price / 100).toFixed(2)} ج.م
                                </span>
                              </div>
                              <Button
                                variant="outline"
                                size="sm"
                                disabled={isSubmittingService}
                                onClick={() =>
                                  handleRecordServiceUsage(srv.id, srv.name, null)
                                }
                                className="text-xs h-7 px-2 font-bold"
                              >
                                تسجيل حضور
                              </Button>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {/* ========================================================= */}
                {/* TAB 2: INVITATIONS & VISITOR REGISTRY                     */}
                {/* ========================================================= */}
                {activeTab === "invitations" && (
                  <div className="space-y-4">
                    {/* Subscription Invitations Quota Info */}
                    <div className="bg-[#F6F8F5] border border-[#E1E5DF] rounded-xl p-3">
                      <div className="flex items-center justify-between mb-1">
                        <span className="text-xs font-bold text-[#14181F]">
                          رصيد الدعوات في اشتراكات العضو:
                        </span>
                        <span className="text-xs font-bold text-[#62734b]">
                          الإجمالي المتبقي: {totalRemainingInvitations} دعوة
                        </span>
                      </div>

                      {allowanceData?.activeSubscriptions.length === 0 ? (
                        <p className="text-xs text-red-600">لا يوجد اشتراك نشط للعضو.</p>
                      ) : (
                        <div className="space-y-1.5 mt-2">
                          {allowanceData?.activeSubscriptions.map((sub) => (
                            <label
                              key={sub.subscriptionId}
                              className={`flex items-center justify-between p-2 rounded-lg border text-xs cursor-pointer transition-colors ${
                                selectedSubIdForInvitation === sub.subscriptionId
                                  ? "border-[#62734b] bg-white font-bold"
                                  : "border-gray-200 bg-white/60"
                              }`}
                            >
                              <div className="flex items-center gap-2">
                                <input
                                  type="radio"
                                  name="invitationSub"
                                  checked={
                                    selectedSubIdForInvitation === sub.subscriptionId
                                  }
                                  onChange={() =>
                                    setSelectedSubIdForInvitation(sub.subscriptionId)
                                  }
                                  className="text-[#62734b]"
                                />
                                <span>{sub.planName}</span>
                              </div>
                              <span
                                className={
                                  sub.remainingInvitations > 0
                                    ? "text-emerald-700 font-bold"
                                    : "text-gray-400"
                                }
                              >
                                متبقي: {sub.remainingInvitations} من {sub.maxInvitations} دعوة
                              </span>
                            </label>
                          ))}
                        </div>
                      )}
                    </div>

                    {totalRemainingInvitations === 0 && (
                      <div className="p-3 bg-red-50 border border-red-200 rounded-xl flex items-center gap-2 text-xs text-red-700">
                        <AlertCircle className="h-4 w-4 shrink-0" />
                        <span>
                          لقد استهلك العضو جميع الدعوات المتاحة في اشتراكه الحالي.
                        </span>
                      </div>
                    )}

                    {/* Guest Source Selection (New Visitor vs Previous Visitor vs Member) */}
                    <div>
                      <label className="text-xs font-bold text-gray-700 block mb-2">
                        مصدر بيانات الضيف / الزائر:
                      </label>
                      <div className="grid grid-cols-3 gap-2 p-1 bg-gray-100 rounded-xl">
                        <button
                          type="button"
                          onClick={() => setInvitationSource("new")}
                          className={`py-2 text-xs font-bold rounded-lg transition-all ${
                            invitationSource === "new"
                              ? "bg-white text-gray-900 shadow-sm"
                              : "text-gray-600 hover:text-gray-900"
                          }`}
                        >
                          زائر جديد (أول مرة)
                        </button>
                        <button
                          type="button"
                          onClick={() => setInvitationSource("visitor")}
                          className={`py-2 text-xs font-bold rounded-lg transition-all ${
                            invitationSource === "visitor"
                              ? "bg-white text-gray-900 shadow-sm"
                              : "text-gray-600 hover:text-gray-900"
                          }`}
                        >
                          من سجل الزوار
                        </button>
                        <button
                          type="button"
                          onClick={() => setInvitationSource("member")}
                          className={`py-2 text-xs font-bold rounded-lg transition-all ${
                            invitationSource === "member"
                              ? "bg-white text-gray-900 shadow-sm"
                              : "text-gray-600 hover:text-gray-900"
                          }`}
                        >
                          عضو سابق / مقيد
                        </button>
                      </div>
                    </div>

                    {/* Mode 1: New Visitor (Auto-saved to registry) */}
                    {invitationSource === "new" && (
                      <div className="space-y-3 bg-white border border-gray-200 rounded-xl p-3.5">
                        <div className="flex items-center gap-1.5 text-xs text-[#62734b] font-bold">
                          <UserPlus className="h-4 w-4" />
                          <span>إدخال بيانات زائر جديد (سيتم حفظها بسجل الزوار تلقائياً):</span>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          <div>
                            <label className="text-xs font-bold text-gray-700 block mb-1">
                              اسم الزائر بالكامل: *
                            </label>
                            <input
                              type="text"
                              value={newVisitorName}
                              onChange={(e) => setNewVisitorName(e.target.value)}
                              placeholder="مثال: محمد سعيد"
                              className="w-full px-3 py-2 border border-gray-300 rounded-lg text-xs focus:outline-none focus:ring-2 focus:ring-[#62734b]"
                            />
                          </div>

                          <div>
                            <label className="text-xs font-bold text-gray-700 block mb-1">
                              رقم الهاتف: *
                            </label>
                            <input
                              type="text"
                              value={newVisitorPhone}
                              onChange={(e) => setNewVisitorPhone(e.target.value)}
                              placeholder="01xxxxxxxxx"
                              className="w-full px-3 py-2 border border-gray-300 rounded-lg text-xs font-mono focus:outline-none focus:ring-2 focus:ring-[#62734b]"
                            />
                          </div>
                        </div>

                        <div>
                          <label className="text-xs font-bold text-gray-700 block mb-1">
                            ملاحظات إضافية (اختياري):
                          </label>
                          <input
                            type="text"
                            value={newVisitorNotes}
                            onChange={(e) => setNewVisitorNotes(e.target.value)}
                            placeholder="ملاحظات عن الزيارة أو صلة القرابة..."
                            className="w-full px-3 py-1.5 border border-gray-300 rounded-lg text-xs focus:outline-none focus:ring-2 focus:ring-[#62734b]"
                          />
                        </div>
                      </div>
                    )}

                    {/* Mode 2: Existing Visitor from Registry */}
                    {invitationSource === "visitor" && (
                      <div className="space-y-3 bg-white border border-gray-200 rounded-xl p-3.5">
                        <label className="text-xs font-bold text-gray-700 block">
                          ابحث في سجل الزوار السابقين (بالاسم أو الهاتف):
                        </label>

                        <div className="relative">
                          <Search className="absolute right-3 top-2.5 h-4 w-4 text-gray-400" />
                          <input
                            type="text"
                            value={visitorSearchQuery}
                            onChange={(e) => {
                              setVisitorSearchQuery(e.target.value);
                              setSelectedVisitor(null);
                            }}
                            placeholder="ابحث عن زائر مسجل مسبقاً..."
                            className="w-full pr-9 pl-3 py-2 border border-gray-300 rounded-lg text-xs focus:outline-none focus:ring-2 focus:ring-[#62734b]"
                          />
                        </div>

                        {selectedVisitor ? (
                          <div className="p-3 bg-emerald-50 border border-emerald-300 rounded-lg flex items-center justify-between">
                            <div className="flex items-center gap-2">
                              <Check className="h-4 w-4 text-emerald-600" />
                              <div>
                                <span className="font-bold text-sm text-emerald-900 block">
                                  {selectedVisitor.name}
                                </span>
                                <span className="text-xs text-emerald-700 font-mono">
                                  {selectedVisitor.phone}
                                </span>
                              </div>
                            </div>
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => setSelectedVisitor(null)}
                              className="text-xs h-7 px-2"
                            >
                              إلغاء التحديد
                            </Button>
                          </div>
                        ) : (
                          <div className="max-h-40 overflow-y-auto divide-y divide-gray-100 border border-gray-100 rounded-lg">
                            {isSearchingVisitors && (
                              <p className="text-xs text-gray-400 p-2 text-center">
                                جاري البحث...
                              </p>
                            )}
                            {!isSearchingVisitors && visitorSearchResults.length === 0 && (
                              <p className="text-xs text-gray-400 p-3 text-center">
                                لا يوجد زوار مطابقين للبحث. يمكنك إضافة زائر جديد من الخيار الأول.
                              </p>
                            )}
                            {visitorSearchResults.map((v) => (
                              <div
                                key={v.id}
                                onClick={() => setSelectedVisitor(v)}
                                className="p-2.5 hover:bg-gray-50 cursor-pointer flex items-center justify-between transition-colors"
                              >
                                <div>
                                  <span className="font-bold text-xs text-gray-900 block">
                                    {v.name}
                                  </span>
                                  <span className="text-[11px] text-gray-500 font-mono">
                                    {v.phone}
                                  </span>
                                </div>
                                <Button variant="outline" size="sm" className="text-xs h-6 px-2">
                                  اختيار
                                </Button>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    )}

                    {/* Mode 3: Existing Member as Guest */}
                    {invitationSource === "member" && (
                      <div className="space-y-3 bg-white border border-gray-200 rounded-xl p-3.5">
                        <label className="text-xs font-bold text-gray-700 block">
                          ابحث في قائمة الأعضاء (عضو سابق أو غير نشط):
                        </label>

                        <div className="relative">
                          <Search className="absolute right-3 top-2.5 h-4 w-4 text-gray-400" />
                          <input
                            type="text"
                            value={guestMemberSearchQuery}
                            onChange={(e) => {
                              setGuestMemberSearchQuery(e.target.value);
                              setSelectedGuestMember(null);
                            }}
                            placeholder="ابحث بالاسم أو الكود أو الهاتف..."
                            className="w-full pr-9 pl-3 py-2 border border-gray-300 rounded-lg text-xs focus:outline-none focus:ring-2 focus:ring-[#62734b]"
                          />
                        </div>

                        {selectedGuestMember ? (
                          <div className="p-3 bg-emerald-50 border border-emerald-300 rounded-lg flex items-center justify-between">
                            <div className="flex items-center gap-2">
                              <Check className="h-4 w-4 text-emerald-600" />
                              <div>
                                <span className="font-bold text-sm text-emerald-900 block">
                                  {selectedGuestMember.name} (كود: {selectedGuestMember.code})
                                </span>
                                <span className="text-xs text-emerald-700 font-mono">
                                  {selectedGuestMember.phone}
                                </span>
                              </div>
                            </div>
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => setSelectedGuestMember(null)}
                              className="text-xs h-7 px-2"
                            >
                              إلغاء التحديد
                            </Button>
                          </div>
                        ) : (
                          <div className="max-h-40 overflow-y-auto divide-y divide-gray-100 border border-gray-100 rounded-lg">
                            {isSearchingGuestMembers && (
                              <p className="text-xs text-gray-400 p-2 text-center">
                                جاري البحث...
                              </p>
                            )}
                            {!isSearchingGuestMembers &&
                              guestMemberSearchResults.length === 0 && (
                                <p className="text-xs text-gray-400 p-3 text-center">
                                  أدخل الاسم أو الكود للبحث في قائمة الأعضاء.
                                </p>
                              )}
                            {guestMemberSearchResults.map((m) => (
                              <div
                                key={m.id}
                                onClick={() => setSelectedGuestMember(m)}
                                className="p-2.5 hover:bg-gray-50 cursor-pointer flex items-center justify-between transition-colors"
                              >
                                <div>
                                  <span className="font-bold text-xs text-gray-900 block">
                                    {m.name}
                                  </span>
                                  <span className="text-[11px] text-gray-500 font-mono">
                                    كود: {m.code} · هاتف: {m.phone || "بدون"}
                                  </span>
                                </div>
                                <Button variant="outline" size="sm" className="text-xs h-6 px-2">
                                  اختيار
                                </Button>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    )}

                    {/* Submit Invitation Button */}
                    <Button
                      variant="lime"
                      size="lg"
                      className="w-full font-bold"
                      disabled={isSubmittingInvitation || totalRemainingInvitations <= 0}
                      onClick={handleRecordInvitation}
                    >
                      {isSubmittingInvitation
                        ? "جاري تسجيل حضور الدعوة..."
                        : "تأكيد تسجيل حضور الدعوة الآن"}
                    </Button>
                  </div>
                )}
              </>
            )}
          </>
        )}
      </div>
    </Dialog>
  );
}
