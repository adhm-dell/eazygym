"use client";

import React, { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  CheckCircle2,
  XCircle,
  Loader2,
  CreditCard,
  ArrowRight,
  RefreshCw,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import { memberApi } from "../../../../lib/api";
import { formatMoney } from "../../../../lib/money";

export default function KashierPaymentCallbackPage() {
  const router = useRouter();
  const [status, setStatus] = useState<
    "VERIFYING" | "SANDBOX_PROMPT" | "PAID" | "FAILED"
  >("VERIFYING");
  const [message, setMessage] = useState<string>(
    "جاري التحقق من عملية الدفع مع بوابة Kashier..."
  );
  const [order, setOrder] = useState<any>(null);
  const [merchantOrderId, setMerchantOrderId] = useState<string>("");
  const [processingSandbox, setProcessingSandbox] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const sp = new URLSearchParams(window.location.search);
    const mOrderId =
      sp.get("merchantOrderId") || sp.get("orderId") || "";
    const paymentStatus = sp.get("paymentStatus") || sp.get("status") || "";
    const transactionId = sp.get("transactionId") || "";
    const signature = sp.get("signature") || "";
    const amount = sp.get("amount") || "";
    const currency = sp.get("currency") || "EGP";
    const isSandbox = sp.get("sandbox") === "1";

    setMerchantOrderId(mOrderId);

    if (!mOrderId) {
      setStatus("FAILED");
      setMessage("رقم طلب الدفع غير موجود في الرابط.");
      return;
    }

    if (isSandbox && !paymentStatus) {
      setStatus("SANDBOX_PROMPT");
      setMessage(
        "أنت في شاشة محاكاة بوابة Kashier (Test Sandbox) لتجربة دورة الدفع والتجديد التلقائي."
      );
      return;
    }

    const rawParams: Record<string, string> = {};
    sp.forEach((v, k) => {
      rawParams[k] = v;
    });

    memberApi
      .verifyKashierPayment({
        merchantOrderId: mOrderId,
        paymentStatus,
        transactionId,
        signature,
        amount,
        currency,
        rawParams,
      })
      .then((res) => {
        setOrder(res.order);
        if (res.status === "PAID") {
          setStatus("PAID");
          setMessage(
            res.message || "تم تأكيد الدفع عبر Kashier وتجديد اشتراكك بنجاح!"
          );
        } else {
          setStatus("FAILED");
          setMessage(
            res.message || "لم تكتمل عملية الدفع، يمكنك المحاولة مرة أخرى."
          );
        }
      })
      .catch((err: any) => {
        setStatus("FAILED");
        setMessage(
          err?.response?.message ||
            err?.message ||
            "تعذر التحقق من حالة الدفع حالياً."
        );
      });
  }, []);

  const handleSandboxDecision = async (succeed: boolean) => {
    if (!merchantOrderId) return;
    setProcessingSandbox(true);
    try {
      const res = await memberApi.verifyKashierPayment({
        merchantOrderId,
        paymentStatus: succeed ? "SUCCESS" : "FAILED",
        simulateSandboxSuccess: succeed,
      });
      setOrder(res.order);
      if (res.status === "PAID") {
        setStatus("PAID");
        setMessage(res.message || "تم تأكيد الدفع التجريبي وتفعيل الاشتراك!");
      } else {
        setStatus("FAILED");
        setMessage(res.message || "تم إلغاء عملية الدفع التجريبية.");
      }
    } catch (err: any) {
      setStatus("FAILED");
      setMessage(err?.response?.message || err?.message || "حدث خطأ غير متوقع");
    } finally {
      setProcessingSandbox(false);
    }
  };

  return (
    <div
      className="min-h-screen bg-[#F2F4F1] flex items-center justify-center p-4"
      dir="rtl"
    >
      <div className="w-full max-w-md bg-white border border-[#E1E5DF] rounded-3xl shadow-xl overflow-hidden text-start">
        {/* Header */}
        <div className="p-5 bg-[#14181F] text-white flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div className="h-9 w-9 rounded-xl bg-[#C6F24E] text-[#14181F] flex items-center justify-center font-black text-sm">
              EG
            </div>
            <div>
              <p className="text-xs font-black text-[#C6F24E]">
                Kashier Payment Gateway
              </p>
              <p className="text-[11px] text-white/75 font-mono">
                {merchantOrderId || "—"}
              </p>
            </div>
          </div>
          <CreditCard className="h-5 w-5 text-[#C6F24E]" />
        </div>

        {/* Body */}
        <div className="p-6 space-y-5">
          {status === "VERIFYING" && (
            <div className="py-8 text-center space-y-3">
              <Loader2 className="h-10 w-10 animate-spin text-[#14181F] mx-auto" />
              <p className="text-sm font-black text-[#14181F]">{message}</p>
              <p className="text-xs text-[#5B6470]">
                لا تغلق الصفحة، جاري إصدار الفاتورة وتفعيل اشتراكك تلقائياً...
              </p>
            </div>
          )}

          {status === "SANDBOX_PROMPT" && (
            <div className="space-y-4">
              <div className="p-4 rounded-2xl bg-amber-50 border border-amber-200 space-y-1.5">
                <p className="text-xs font-black text-amber-900 flex items-center gap-1.5">
                  <Sparkles className="h-4 w-4 text-amber-600" />
                  <span>محاكاة بوابة Kashier (Test Sandbox)</span>
                </p>
                <p className="text-xs text-amber-900/90 leading-relaxed">
                  {message}
                </p>
              </div>

              <div className="p-3.5 rounded-2xl bg-[#F8FAF6] border border-[#E1E5DF] text-xs space-y-1">
                <div className="flex justify-between">
                  <span className="text-[#5B6470]">رقم الطلب:</span>
                  <b className="font-mono text-[#14181F]">{merchantOrderId}</b>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#5B6470]">البوابة:</span>
                  <b className="text-[#14181F]">Kashier (EGP)</b>
                </div>
              </div>

              <div className="space-y-2">
                <button
                  type="button"
                  disabled={processingSandbox}
                  onClick={() => handleSandboxDecision(true)}
                  className="w-full py-3 rounded-xl bg-[#14181F] hover:bg-black text-[#C6F24E] font-black text-xs flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                >
                  {processingSandbox ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <CheckCircle2 className="h-4 w-4" />
                  )}
                  <span>تأكيد نجاح الدفع وتفعيل الاشتراك الآن ✓</span>
                </button>
                <button
                  type="button"
                  disabled={processingSandbox}
                  onClick={() => handleSandboxDecision(false)}
                  className="w-full py-2.5 rounded-xl bg-red-50 hover:bg-red-100 border border-red-200 text-red-700 font-bold text-xs cursor-pointer disabled:opacity-50"
                >
                  محاكاة فشل / إلغاء الدفع
                </button>
              </div>

              <p className="text-[10px] text-[#5B6470] text-center leading-relaxed">
                لتفعيل بوابة Kashier الفعلية، أضف{" "}
                <code className="font-mono bg-[#F2F4F1] px-1 rounded">
                  KASHIER_MERCHANT_ID
                </code>{" "}
                و{" "}
                <code className="font-mono bg-[#F2F4F1] px-1 rounded">
                  KASHIER_API_KEY
                </code>{" "}
                في ملف <code className="font-mono">.env</code>.
              </p>
            </div>
          )}

          {status === "PAID" && (
            <div className="space-y-4 text-center">
              <div className="h-14 w-14 rounded-2xl bg-emerald-100 text-emerald-700 flex items-center justify-center mx-auto">
                <CheckCircle2 className="h-8 w-8" />
              </div>
              <div className="space-y-1">
                <h2 className="text-lg font-black text-[#14181F]">
                  تم الدفع وتفعيل اشتراكك بنجاح!
                </h2>
                <p className="text-xs text-[#5B6470]">{message}</p>
              </div>

              {order && (
                <div className="p-4 rounded-2xl bg-[#F8FAF6] border border-[#E1E5DF] text-xs space-y-2 text-start">
                  {order.planName && (
                    <div className="flex justify-between">
                      <span className="text-[#5B6470]">الباقة:</span>
                      <b className="text-[#14181F]">{order.planName}</b>
                    </div>
                  )}
                  <div className="flex justify-between">
                    <span className="text-[#5B6470]">المبلغ المدفوع:</span>
                    <b className="font-mono text-emerald-700">
                      {formatMoney(order.amount)}
                    </b>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[#5B6470]">المرجع:</span>
                    <b className="font-mono text-[#14181F]">
                      {order.merchantOrderId}
                    </b>
                  </div>
                  {order.enableAutoRenew && (
                    <div className="pt-2 border-t border-[#E1E5DF] flex items-center gap-1.5 text-emerald-800 font-bold">
                      <RefreshCw className="h-3.5 w-3.5" />
                      <span>التجديد التلقائي مفعّل لهذا الاشتراك ✓</span>
                    </div>
                  )}
                </div>
              )}

              <button
                type="button"
                onClick={() =>
                  router.push(
                    order?.purpose === "AI_PLAN"
                      ? "/?tab=program"
                      : "/?tab=subscriptions"
                  )
                }
                className="w-full py-3 rounded-xl bg-[#14181F] hover:bg-black text-[#C6F24E] font-black text-xs flex items-center justify-center gap-2 cursor-pointer"
              >
                <ArrowRight className="h-4 w-4" />
                <span>
                  {order?.purpose === "AI_PLAN"
                    ? "ابدأ إعداد خطتك بالذكاء الاصطناعي الآن ✨"
                    : "العودة إلى اشتراكاتي"}
                </span>
              </button>
              {order?.purpose !== "AI_PLAN" && (
                <button
                  type="button"
                  onClick={() => router.push("/?tab=program")}
                  className="w-full py-2.5 rounded-xl bg-[#F2F4F1] hover:bg-[#E1E5DF] text-[#14181F] font-bold text-xs cursor-pointer"
                >
                  الانتقال إلى «برنامجي»
                </button>
              )}
            </div>
          )}

          {status === "FAILED" && (
            <div className="space-y-4 text-center">
              <div className="h-14 w-14 rounded-2xl bg-red-100 text-red-600 flex items-center justify-center mx-auto">
                <XCircle className="h-8 w-8" />
              </div>
              <div className="space-y-1">
                <h2 className="text-lg font-black text-[#14181F]">
                  لم تكتمل عملية الدفع
                </h2>
                <p className="text-xs text-[#5B6470]">{message}</p>
              </div>
              <button
                type="button"
                onClick={() => router.push("/?tab=subscriptions")}
                className="w-full py-3 rounded-xl bg-[#14181F] hover:bg-black text-[#C6F24E] font-black text-xs flex items-center justify-center gap-2 cursor-pointer"
              >
                <ArrowRight className="h-4 w-4" />
                <span>العودة والمحاولة مرة أخرى</span>
              </button>
            </div>
          )}

          <div className="pt-2 border-t border-[#F0F2EE] flex items-center justify-center gap-1.5 text-[10px] text-[#5B6470]">
            <ShieldCheck className="h-3.5 w-3.5 text-emerald-600" />
            <span>معاملات آمنة وموثقة · EazyGym × Kashier</span>
          </div>
        </div>
      </div>
    </div>
  );
}
