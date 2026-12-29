"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import {
  Sparkles,
  CheckCircle2,
  ArrowLeft,
  Phone,
  MessageCircle,
  Mail,
  QrCode,
  Users,
  CreditCard,
  Brain,
  Zap,
  BarChart3,
  ShieldCheck,
  Building2,
  Loader2,
  X,
  AlertCircle,
  Rocket,
  Clock,
} from "lucide-react";
import { SearchableSelect } from "@gym/ui";
import {
  publicPlatformApi,
  type PublicLandingData,
  type PlatformSaasPlan,
} from "../../features/platform/api";

function formatEgp(piasters: number): string {
  return `${(piasters / 100).toLocaleString("en-US", {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  })} ج.م`;
}

const FEATURES_LIST = [
  {
    icon: QrCode,
    title: "الاستقبال ومسح الباركود السريع",
    desc: "دخول الأعضاء بالباركود أو QR في أقل من ثانية، تجميد، تجديد مبكر ذكي، ونقطة بيع POS للبار والجلسات الفردية.",
  },
  {
    icon: Users,
    title: "روتيشن الكباتن المزدوج والعمولات",
    desc: "طابوران منفصلان للـ Fitness Profile والـ PT، حساب شرائح العمولات تلقائياً، المكافآت والخصومات ومسيرات الرواتب.",
  },
  {
    icon: Brain,
    title: "خطط التمرين والتغذية بالذكاء الاصطناعي",
    desc: "توليد خطط تمرين متوازنة بالمجموعات العضلية وأنظمة تغذية بالبدائل للكباتن وللأعضاء بحدود يومية قابلة للتسعير.",
  },
  {
    icon: CreditCard,
    title: "الدفع الأونلاين والتجديد التلقائي (Kashier)",
    desc: "الأعضاء يجددون ويشتركون في باقات الجيم والـ PT والكلاسيس والـ AI أونلاين بالفيزا أو المحافظ الإلكترونية فوراً.",
  },
  {
    icon: Zap,
    title: "تحديث لحظي بالـ WebSocket وشات بالصور",
    desc: "إشعارات فورية للكابتن عند تحويل متدرب أو روتيشن، ومحادثة مباشرة بالرسائل والصور بين المدرب والمتدرب.",
  },
  {
    icon: BarChart3,
    title: "تقارير مالية دقيقة وإدارة الورديات",
    desc: "دفتر مالي غير قابل للتلاعب، تسليم ورديات الاستقبال، متابعة الأقساط والمحافظ، وتقارير إيرادات ومصروفات شاملة.",
  },
];

export default function PublicLandingPage() {
  const [data, setData] = useState<PublicLandingData | null>(null);
  const [loading, setLoading] = useState(true);

  // Instant Auto-Subscribe Modal
  const [subscribePlan, setSubscribePlan] = useState<PlatformSaasPlan | null>(
    null
  );
  const [gymName, setGymName] = useState("");
  const [slug, setSlug] = useState("");
  const [timezone, setTimezone] = useState("Africa/Cairo");
  const [ownerName, setOwnerName] = useState("");
  const [ownerPhone, setOwnerPhone] = useState("");
  const [adminEmail, setAdminEmail] = useState("");
  const [adminPassword, setAdminPassword] = useState("");
  const [submittingSub, setSubmittingSub] = useState(false);
  const [subError, setSubError] = useState<string | null>(null);
  const [subSuccess, setSubSuccess] = useState<{
    gymName: string;
    slug: string;
    planName: string;
    adminEmail: string;
    expiresAt: string;
  } | null>(null);

  // Contact Customer Service / Lead Form
  const [leadGymName, setLeadGymName] = useState("");
  const [leadContactName, setLeadContactName] = useState("");
  const [leadPhone, setLeadPhone] = useState("");
  const [leadEmail, setLeadEmail] = useState("");
  const [leadCity, setLeadCity] = useState("");
  const [leadMembersEst, setLeadMembersEst] = useState("100 - 300 عضو");
  const [leadPlanId, setLeadPlanId] = useState("");
  const [leadNotes, setLeadNotes] = useState("");
  const [submittingLead, setSubmittingLead] = useState(false);
  const [leadFeedback, setLeadFeedback] = useState<{
    ok: boolean;
    text: string;
  } | null>(null);

  useEffect(() => {
    publicPlatformApi
      .getLanding()
      .then((res) => setData(res))
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  const config = data?.config || {
    brandName: "EazyGym",
    supportPhone: "+20 100 000 0000",
    supportWhatsapp: "201000000000",
    supportEmail: "sales@eazygym.app",
    heroTitle: "أقوى نظام متكامل لإدارة الجيمات والمدربين بالذكاء الاصطناعي",
    heroSubtitle:
      "منظومة سحابية شاملة للاستقبال والباركود، روتيشن الكباتن، العمولات، الدفع الأونلاين عبر Kashier، وبوابة المتدربين والخطط الذكية بالـ AI.",
  };
  const plans = data?.plans || [];
  const stats = data?.stats || { gymsCount: 0, membersCount: 0, coachesCount: 0 };

  const cleanWhatsapp = (config.supportWhatsapp || "201000000000").replace(
    /[^0-9]/g,
    ""
  );
  const whatsappLink = `https://wa.me/${cleanWhatsapp}?text=${encodeURIComponent(
    `مرحباً فريق ${config.brandName}، أرغب في الاشتراك في نظام إدارة الجيمات ومعرفة التفاصيل.`
  )}`;

  const openSubscribeModal = (plan: PlatformSaasPlan) => {
    setSubscribePlan(plan);
    setSubError(null);
    setSubSuccess(null);
  };

  const handleAutoSubscribe = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!subscribePlan) return;
    setSubError(null);

    if (adminPassword.trim().length < 10) {
      setSubError("كلمة المرور يجب أن لا تقل عن 10 أحرف لحماية حساب الجيم.");
      return;
    }

    setSubmittingSub(true);
    try {
      const res = await publicPlatformApi.subscribeGym({
        saasPlanId: subscribePlan.id,
        gymName: gymName.trim(),
        slug: slug.trim().toLowerCase(),
        timezone,
        ownerName: ownerName.trim(),
        ownerPhone: ownerPhone.trim(),
        adminEmail: adminEmail.trim().toLowerCase(),
        adminPassword: adminPassword.trim(),
      });

      setSubSuccess({
        gymName: res.gym.name,
        slug: res.gym.slug,
        planName: res.gym.planName,
        adminEmail: res.admin.email,
        expiresAt: res.gym.expiresAt,
      });
    } catch (err: any) {
      setSubError(err?.message || "تعذر إتمام التسجيل، يرجى مراجعة البيانات.");
    } finally {
      setSubmittingSub(false);
    }
  };

  const handleLeadSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLeadFeedback(null);
    setSubmittingLead(true);
    try {
      const res = await publicPlatformApi.submitLead({
        gymName: leadGymName.trim(),
        contactName: leadContactName.trim(),
        phone: leadPhone.trim(),
        email: leadEmail.trim() || undefined,
        city: leadCity.trim() || undefined,
        membersEstimate: leadMembersEst || undefined,
        saasPlanId: leadPlanId || undefined,
        notes: leadNotes.trim() || undefined,
      });
      setLeadFeedback({
        ok: true,
        text:
          res?.message ||
          "تم استلام طلبك بنجاح! سيتواصل معك فريق خدمة العملاء قريباً.",
      });
      setLeadGymName("");
      setLeadContactName("");
      setLeadPhone("");
      setLeadEmail("");
      setLeadCity("");
      setLeadNotes("");
    } catch (err: any) {
      setLeadFeedback({
        ok: false,
        text: err?.message || "تعذر إرسال الطلب، يرجى المحاولة مرة أخرى.",
      });
    } finally {
      setSubmittingLead(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F2F4F1] text-[#14181F]" dir="rtl">
      {/* Sticky Top Navbar */}
      <header className="sticky top-0 z-40 bg-[#14181F]/95 backdrop-blur-md text-white border-b border-white/10">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <div className="h-9 w-9 rounded-xl bg-[#C6F24E] text-[#14181F] font-black text-sm flex items-center justify-center shadow-sm">
              EG
            </div>
            <div>
              <b className="text-base font-black tracking-tight block leading-none">
                {config.brandName}
              </b>
              <span className="text-[10px] text-[#C6F24E] font-bold">
                Gym OS · AI Powered
              </span>
            </div>
          </div>

          <nav className="hidden md:flex items-center gap-6 text-xs font-bold text-white/80">
            <a href="#features" className="hover:text-[#C6F24E] transition-colors">
              المميزات
            </a>
            <a href="#pricing" className="hover:text-[#C6F24E] transition-colors">
              الباقات والأسعار
            </a>
            <a href="#contact" className="hover:text-[#C6F24E] transition-colors">
              خدمة العملاء
            </a>
          </nav>

          <div className="flex items-center gap-2">
            <Link
              href="/login"
              className="px-3.5 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-white text-xs font-bold transition-colors"
            >
              دخول الأندية
            </Link>
            <a
              href="#pricing"
              className="px-4 py-2 rounded-xl bg-[#C6F24E] hover:bg-[#b5e03e] text-[#14181F] text-xs font-black transition-colors"
            >
              اشترك الآن
            </a>
          </div>
        </div>
      </header>

      {/* Hero Section */}
      <section className="bg-[#14181F] text-white relative overflow-hidden">
        <div className="absolute inset-0 bg-[radial-gradient(circle_at_top_left,rgba(198,242,78,0.16),transparent_45%)] pointer-events-none" />
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-16 md:py-24 relative z-10">
          <div className="max-w-3xl mx-auto text-center space-y-6">
            <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-white/10 border border-white/15 text-[#C6F24E] text-xs font-black">
              <Sparkles className="h-4 w-4" />
              <span>3 بوابات متكاملة: الإدارة والاستقبال + الكباتن + الأعضاء</span>
            </div>

            <h1 className="text-3xl sm:text-4xl md:text-5xl font-black leading-tight tracking-tight">
              {config.heroTitle}
            </h1>

            <p className="text-sm sm:text-base text-white/80 leading-relaxed max-w-2xl mx-auto">
              {config.heroSubtitle}
            </p>

            <div className="flex flex-col sm:flex-row items-center justify-center gap-3 pt-2">
              <a
                href="#pricing"
                className="w-full sm:w-auto px-7 py-3.5 rounded-2xl bg-[#C6F24E] hover:bg-[#b5e03e] text-[#14181F] font-black text-sm flex items-center justify-center gap-2 shadow-lg transition-all"
              >
                <Rocket className="h-4 w-4" />
                <span>اشترك أوتوماتيك وفعّل جيمك فوراً</span>
              </a>
              <a
                href={whatsappLink}
                target="_blank"
                rel="noreferrer"
                className="w-full sm:w-auto px-7 py-3.5 rounded-2xl bg-white/10 hover:bg-white/20 border border-white/15 text-white font-bold text-sm flex items-center justify-center gap-2 transition-all"
              >
                <MessageCircle className="h-4 w-4 text-[#C6F24E]" />
                <span>تواصل مع خدمة العملاء (واتساب)</span>
              </a>
            </div>
          </div>

          {/* Live Platform Stats Strip */}
          <div className="mt-14 grid grid-cols-2 md:grid-cols-4 gap-3.5 max-w-4xl mx-auto">
            {[
              {
                label: "أندية نشطة على المنصة",
                value: `${Math.max(stats.gymsCount, 1)}+`,
              },
              {
                label: "أعضاء يدارون بالمنظومة",
                value: `${stats.membersCount.toLocaleString()}+`,
              },
              {
                label: "بوابات متكاملة Live",
                value: "3 بوابات",
              },
              {
                label: "وقت تفعيل الجيم الجديد",
                value: "أقل من دقيقة",
              },
            ].map((item, idx) => (
              <div
                key={idx}
                className="p-4 rounded-2xl bg-white/5 border border-white/10 text-center"
              >
                <b className="text-xl sm:text-2xl font-black font-mono text-[#C6F24E] block">
                  {item.value}
                </b>
                <span className="text-[11px] text-white/75 mt-1 block">
                  {item.label}
                </span>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Features Section */}
      <section id="features" className="max-w-7xl mx-auto px-4 sm:px-6 py-16 space-y-10">
        <div className="text-center max-w-2xl mx-auto space-y-2">
          <span className="text-xs font-black text-[#4D6B00] uppercase">
            لماذا {config.brandName}؟
          </span>
          <h2 className="text-2xl sm:text-3xl font-black text-[#14181F]">
            كل ما يحتاجه الجيم الحديث في مكان واحد
          </h2>
          <p className="text-sm text-[#5B6470]">
            صُمم خصيصاً لسوق الجيمات العربي ليقضي على الدفاتر والتسرب المالي ويرفع مبيعات البرايفت والتجديدات
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {FEATURES_LIST.map((f, idx) => {
            const Icon = f.icon;
            return (
              <div
                key={idx}
                className="p-6 bg-white border border-[#E1E5DF] rounded-3xl shadow-xs space-y-3 hover:border-[#14181F]/40 transition-all"
              >
                <div className="h-11 w-11 rounded-2xl bg-[#14181F] text-[#C6F24E] flex items-center justify-center">
                  <Icon className="h-5 w-5" />
                </div>
                <h3 className="text-base font-black text-[#14181F]">{f.title}</h3>
                <p className="text-xs text-[#5B6470] leading-relaxed">{f.desc}</p>
              </div>
            );
          })}
        </div>
      </section>

      {/* Pricing Section (Dynamic from Super Admin) */}
      <section
        id="pricing"
        className="max-w-7xl mx-auto px-4 sm:px-6 py-14 space-y-10"
      >
        <div className="text-center max-w-2xl mx-auto space-y-2">
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#C6F24E] text-[#14181F] text-xs font-black">
            <Sparkles className="h-3.5 w-3.5" />
            <span>باقات الاشتراك للمنشآت الرياضية</span>
          </span>
          <h2 className="text-2xl sm:text-3xl font-black text-[#14181F]">
            اختر الباقة المناسبة لحجم جيمك وابدأ فوراً
          </h2>
          <p className="text-sm text-[#5B6470]">
            يمكنك الاشتراك وتفعيل لوحة تحكم جيمك أوتوماتيكياً الآن، أو التواصل مع خدمة العملاء لتجهيز كل شيء لك
          </p>
        </div>

        {loading ? (
          <div className="py-16 text-center text-sm text-[#5B6470] flex flex-col items-center gap-2">
            <Loader2 className="h-6 w-6 animate-spin text-[#14181F]" />
            <span>جاري تحميل باقات المنصة...</span>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {plans.map((p) => (
              <div
                key={p.id}
                className={`rounded-3xl p-6 border-2 flex flex-col justify-between gap-6 transition-all ${
                  p.isPopular
                    ? "bg-[#14181F] text-white border-[#14181F] shadow-xl lg:-translate-y-2"
                    : "bg-white text-[#14181F] border-[#E1E5DF] shadow-sm"
                }`}
              >
                <div className="space-y-4">
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={`text-xs font-black px-2.5 py-1 rounded-full ${
                        p.isPopular
                          ? "bg-[#C6F24E] text-[#14181F]"
                          : "bg-[#F2F4F1] text-[#14181F]"
                      }`}
                    >
                      {p.isPopular ? "⭐ الأكثر اختياراً" : `صلاحية ${p.durationDays} يوم`}
                    </span>
                    <span
                      className={`text-[11px] font-mono font-bold flex items-center gap-1 ${
                        p.isPopular ? "text-white/70" : "text-[#5B6470]"
                      }`}
                    >
                      <Clock className="h-3.5 w-3.5" />
                      {p.durationDays} يوم
                    </span>
                  </div>

                  <div>
                    <h3 className="text-xl font-black">{p.name}</h3>
                    {p.tagline && (
                      <p
                        className={`text-xs mt-1 ${
                          p.isPopular ? "text-white/75" : "text-[#5B6470]"
                        }`}
                      >
                        {p.tagline}
                      </p>
                    )}
                  </div>

                  <div className="pt-1 flex items-baseline gap-1.5">
                    <b
                      className={`text-3xl font-black font-mono ${
                        p.isPopular ? "text-[#C6F24E]" : "text-[#14181F]"
                      }`}
                    >
                      {formatEgp(p.price)}
                    </b>
                    <span
                      className={`text-xs ${
                        p.isPopular ? "text-white/70" : "text-[#5B6470]"
                      }`}
                    >
                      / {p.durationDays} يوم
                    </span>
                  </div>

                  <div
                    className={`p-3 rounded-2xl text-xs font-bold flex items-center justify-between ${
                      p.isPopular
                        ? "bg-white/10 text-white"
                        : "bg-[#F6F8F5] text-[#14181F]"
                    }`}
                  >
                    <span>
                      الأعضاء: {p.maxMembers ? `حتى ${p.maxMembers}` : "غير محدود"}
                    </span>
                    <span>
                      الموظفين: {p.maxStaff ? `حتى ${p.maxStaff}` : "غير محدود"}
                    </span>
                  </div>

                  <ul className="space-y-2.5 text-xs pt-2">
                    {p.features.map((feat, idx) => (
                      <li key={idx} className="flex items-start gap-2">
                        <CheckCircle2
                          className={`h-4 w-4 shrink-0 mt-0.5 ${
                            p.isPopular ? "text-[#C6F24E]" : "text-emerald-600"
                          }`}
                        />
                        <span className="leading-relaxed">{feat}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <div className="space-y-2 pt-4 border-t border-current/10">
                  {p.allowSelfSignup && (
                    <button
                      type="button"
                      onClick={() => openSubscribeModal(p)}
                      className={`w-full py-3 rounded-xl font-black text-xs flex items-center justify-center gap-2 cursor-pointer transition-colors ${
                        p.isPopular
                          ? "bg-[#C6F24E] hover:bg-[#b5e03e] text-[#14181F]"
                          : "bg-[#14181F] hover:bg-black text-[#C6F24E]"
                      }`}
                    >
                      <Rocket className="h-4 w-4" />
                      <span>اشترك أوتوماتيك وابدأ الآن</span>
                    </button>
                  )}

                  <a
                    href="#contact"
                    onClick={() => setLeadPlanId(p.id)}
                    className={`w-full py-2.5 rounded-xl font-bold text-xs flex items-center justify-center gap-1.5 transition-colors border ${
                      p.isPopular
                        ? "border-white/20 text-white hover:bg-white/10"
                        : "border-[#E1E5DF] text-[#14181F] hover:bg-[#F6F8F5]"
                    }`}
                  >
                    <MessageCircle className="h-3.5 w-3.5" />
                    <span>تواصل مع خدمة العملاء لهذه الباقة</span>
                  </a>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Contact Customer Service & Sales Inquiry Section */}
      <section
        id="contact"
        className="max-w-7xl mx-auto px-4 sm:px-6 py-16"
      >
        <div className="grid grid-cols-1 lg:grid-cols-5 gap-6 items-start">
          {/* Direct Channels */}
          <div className="lg:col-span-2 bg-[#14181F] text-white rounded-3xl p-6 sm:p-8 space-y-6">
            <div className="space-y-2">
              <span className="text-xs font-black text-[#C6F24E]">
                فريق المبيعات وخدمة العملاء
              </span>
              <h2 className="text-2xl font-black">
                تفضل الاشتراك بمساعدة فريقنا؟
              </h2>
              <p className="text-xs text-white/75 leading-relaxed">
                فريقنا جاهز لشرح المنظومة، نقل بيانات أعضائك القدامى، وتدريب موظفي الاستقبال والكباتن خطوة بخطوة.
              </p>
            </div>

            <div className="space-y-3 text-xs">
              <a
                href={whatsappLink}
                target="_blank"
                rel="noreferrer"
                className="p-4 rounded-2xl bg-[#C6F24E] text-[#14181F] flex items-center justify-between gap-3 font-black hover:bg-[#b5e03e] transition-colors"
              >
                <div className="flex items-center gap-3">
                  <MessageCircle className="h-5 w-5" />
                  <div>
                    <span className="block text-sm">تواصل مباشر عبر واتساب</span>
                    <span className="text-[11px] font-mono opacity-80">
                      {config.supportPhone}
                    </span>
                  </div>
                </div>
                <ArrowLeft className="h-4 w-4" />
              </a>

              <a
                href={`tel:${config.supportPhone}`}
                className="p-4 rounded-2xl bg-white/10 hover:bg-white/15 border border-white/10 flex items-center gap-3 transition-colors"
              >
                <Phone className="h-5 w-5 text-[#C6F24E]" />
                <div>
                  <span className="text-[11px] text-white/70 block">اتصال هاتفي</span>
                  <b className="font-mono text-sm">{config.supportPhone}</b>
                </div>
              </a>

              <a
                href={`mailto:${config.supportEmail}`}
                className="p-4 rounded-2xl bg-white/10 hover:bg-white/15 border border-white/10 flex items-center gap-3 transition-colors"
              >
                <Mail className="h-5 w-5 text-[#C6F24E]" />
                <div>
                  <span className="text-[11px] text-white/70 block">البريد الإلكتروني</span>
                  <b className="font-mono text-sm">{config.supportEmail}</b>
                </div>
              </a>
            </div>
          </div>

          {/* Interactive Lead Capture Form */}
          <form
            onSubmit={handleLeadSubmit}
            className="lg:col-span-3 bg-white border border-[#E1E5DF] rounded-3xl p-6 sm:p-8 space-y-4 shadow-sm"
          >
            <div>
              <h3 className="text-lg font-black text-[#14181F]">
                اطلب مكالمة أو عرض تجريبي (Demo)
              </h3>
              <p className="text-xs text-[#5B6470] mt-0.5">
                اترك بياناتك وسيقوم فريق خدمة العملاء بالتواصل معك وتفعيل اشتراك الجيم في دقائق
              </p>
            </div>

            {leadFeedback && (
              <div
                className={`p-3.5 rounded-2xl text-xs font-bold flex items-center gap-2 ${
                  leadFeedback.ok
                    ? "bg-emerald-50 border border-emerald-200 text-emerald-800"
                    : "bg-red-50 border border-red-200 text-red-700"
                }`}
              >
                {leadFeedback.ok ? (
                  <CheckCircle2 className="h-4 w-4 shrink-0" />
                ) : (
                  <AlertCircle className="h-4 w-4 shrink-0" />
                )}
                <span>{leadFeedback.text}</span>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 text-xs">
              <div>
                <label className="font-bold text-[#14181F] block mb-1">
                  اسم الجيم *
                </label>
                <input
                  type="text"
                  required
                  value={leadGymName}
                  onChange={(e) => setLeadGymName(e.target.value)}
                  placeholder="مثال: Power Core Gym"
                  className="w-full h-10 px-3 bg-[#F6F8F5] border border-[#E1E5DF] rounded-xl focus:outline-none focus:border-[#14181F]"
                />
              </div>

              <div>
                <label className="font-bold text-[#14181F] block mb-1">
                  اسم المسؤول *
                </label>
                <input
                  type="text"
                  required
                  value={leadContactName}
                  onChange={(e) => setLeadContactName(e.target.value)}
                  placeholder="اسمك الكامل"
                  className="w-full h-10 px-3 bg-[#F6F8F5] border border-[#E1E5DF] rounded-xl focus:outline-none focus:border-[#14181F]"
                />
              </div>

              <div>
                <label className="font-bold text-[#14181F] block mb-1">
                  رقم الهاتف / الواتساب *
                </label>
                <input
                  type="text"
                  required
                  value={leadPhone}
                  onChange={(e) => setLeadPhone(e.target.value)}
                  placeholder="010xxxxxxxx"
                  className="w-full h-10 px-3 bg-[#F6F8F5] border border-[#E1E5DF] rounded-xl font-mono focus:outline-none focus:border-[#14181F]"
                />
              </div>

              <div>
                <label className="font-bold text-[#14181F] block mb-1">
                  المدينة / المحافظة
                </label>
                <input
                  type="text"
                  value={leadCity}
                  onChange={(e) => setLeadCity(e.target.value)}
                  placeholder="القاهرة، الإسكندرية، الرياض..."
                  className="w-full h-10 px-3 bg-[#F6F8F5] border border-[#E1E5DF] rounded-xl focus:outline-none focus:border-[#14181F]"
                />
              </div>

              <div>
                <label className="font-bold text-[#14181F] block mb-1">
                  الباقة المهتم بها
                </label>
                <SearchableSelect
                  value={leadPlanId}
                  onChange={(e) => setLeadPlanId(e.target.value)}
                  placeholder="اختر الباقة..."
                  className="w-full h-10 px-3 bg-[#F6F8F5] border border-[#E1E5DF] rounded-xl text-xs font-bold"
                >
                  <option value="">استفسار عام / عرض تجريبي</option>
                  {plans.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} — {formatEgp(p.price)}
                    </option>
                  ))}
                </SearchableSelect>
              </div>

              <div>
                <label className="font-bold text-[#14181F] block mb-1">
                  عدد الأعضاء التقريبي
                </label>
                <SearchableSelect
                  value={leadMembersEst}
                  onChange={(e) => setLeadMembersEst(e.target.value)}
                  className="w-full h-10 px-3 bg-[#F6F8F5] border border-[#E1E5DF] rounded-xl text-xs font-bold"
                >
                  <option value="أقل من 100 عضو">أقل من 100 عضو</option>
                  <option value="100 - 300 عضو">100 - 300 عضو</option>
                  <option value="300 - 1000 عضو">300 - 1000 عضو</option>
                  <option value="أكثر من 1000 عضو / عدة فروع">
                    أكثر من 1000 عضو / عدة فروع
                  </option>
                </SearchableSelect>
              </div>
            </div>

            <div className="text-xs">
              <label className="font-bold text-[#14181F] block mb-1">
                ملاحظات إضافية (اختياري)
              </label>
              <textarea
                rows={2}
                value={leadNotes}
                onChange={(e) => setLeadNotes(e.target.value)}
                placeholder="مثال: عدد الفروع، هل تحتاج ربط جهاز بصمة أو باركود..."
                className="w-full p-3 bg-[#F6F8F5] border border-[#E1E5DF] rounded-xl focus:outline-none focus:border-[#14181F]"
              />
            </div>

            <button
              type="submit"
              disabled={submittingLead}
              className="w-full py-3 rounded-xl bg-[#14181F] hover:bg-black disabled:opacity-50 text-[#C6F24E] font-black text-xs flex items-center justify-center gap-2 cursor-pointer"
            >
              {submittingLead ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <CheckCircle2 className="h-4 w-4" />
              )}
              <span>إرسال طلب التواصل لفريق خدمة العملاء</span>
            </button>
          </form>
        </div>
      </section>

      {/* Footer */}
      <footer className="bg-[#14181F] text-white/70 border-t border-white/10 py-8">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-2">
            <span className="font-black text-[#C6F24E]">{config.brandName}</span>
            <span>· جميع الحقوق محفوظة © {new Date().getFullYear()}</span>
          </div>
          <div className="flex items-center gap-4">
            <Link href="/login" className="hover:text-white">
              دخول الإدارة والاستقبال
            </Link>
            <a href="#pricing" className="hover:text-white">
              الباقات
            </a>
            <a href={whatsappLink} target="_blank" rel="noreferrer" className="hover:text-[#C6F24E]">
              الدعم الفني
            </a>
          </div>
        </div>
      </footer>

      {/* ==================== INSTANT AUTO-SUBSCRIBE MODAL ==================== */}
      {subscribePlan && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-3xl border border-[#E1E5DF] w-full max-w-lg shadow-2xl overflow-hidden text-start my-auto">
            <div className="p-5 bg-[#14181F] text-white flex items-start justify-between gap-3">
              <div className="space-y-1">
                <span className="text-[11px] font-black text-[#C6F24E] flex items-center gap-1.5">
                  <Rocket className="h-3.5 w-3.5" />
                  <span>تفعيل أوتوماتيك فوري · {subscribePlan.name}</span>
                </span>
                <h3 className="text-base font-black">
                  أنشئ حساب جيمك وابدأ العمل خلال ثوانٍ
                </h3>
                <p className="text-[11px] text-white/75">
                  السعر: {formatEgp(subscribePlan.price)} · الصلاحية:{" "}
                  {subscribePlan.durationDays} يوم
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSubscribePlan(null)}
                className="p-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-white cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {subSuccess ? (
              <div className="p-6 text-center space-y-4">
                <div className="h-14 w-14 rounded-2xl bg-emerald-100 text-emerald-700 flex items-center justify-center mx-auto">
                  <CheckCircle2 className="h-8 w-8" />
                </div>
                <div className="space-y-1">
                  <h4 className="text-lg font-black text-[#14181F]">
                    مبروك! تم تفعيل جيم «{subSuccess.gymName}» بنجاح 🎉
                  </h4>
                  <p className="text-xs text-[#5B6470]">
                    لوحة الإدارة الخاصة بك جاهزة الآن بالكامل — يمكنك تسجيل الدخول فوراً بالبريد وكلمة المرور التي أدخلتها.
                  </p>
                </div>

                <div className="p-4 rounded-2xl bg-[#F8FAF6] border border-[#E1E5DF] text-xs space-y-2 text-start">
                  <div className="flex justify-between">
                    <span className="text-[#5B6470]">الباقة المفعّلة:</span>
                    <b className="text-[#14181F]">{subSuccess.planName}</b>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[#5B6470]">بريد الدخول:</span>
                    <b className="font-mono text-[#14181F]">
                      {subSuccess.adminEmail}
                    </b>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[#5B6470]">صالح حتى تاريخ:</span>
                    <b className="font-mono text-emerald-700">
                      {new Date(subSuccess.expiresAt).toLocaleDateString("ar-EG")}
                    </b>
                  </div>
                </div>

                <Link
                  href="/login"
                  className="w-full py-3 rounded-xl bg-[#14181F] hover:bg-black text-[#C6F24E] font-black text-xs flex items-center justify-center gap-2"
                >
                  <ShieldCheck className="h-4 w-4" />
                  <span>الدخول إلى لوحة تحكم جيمك الآن</span>
                </Link>
              </div>
            ) : (
              <form
                onSubmit={handleAutoSubscribe}
                className="p-5 space-y-3.5 text-xs max-h-[78vh] overflow-y-auto"
              >
                {subError && (
                  <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 font-bold flex items-center gap-2">
                    <AlertCircle className="h-4 w-4 shrink-0" />
                    <span>{subError}</span>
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
                      value={gymName}
                      onChange={(e) => {
                        setGymName(e.target.value);
                        if (!slug) {
                          setSlug(
                            e.target.value
                              .toLowerCase()
                              .replace(/[^a-z0-9]/g, "-")
                              .replace(/-+/g, "-")
                              .replace(/^-|-$/g, "")
                          );
                        }
                      }}
                      placeholder="مثال: Titans Gym"
                      className="w-full h-10 px-3 bg-[#F6F8F5] border border-[#E1E5DF] rounded-xl"
                    />
                  </div>

                  <div>
                    <label className="font-bold text-[#14181F] block mb-1">
                      المعرف المختصر (إنجليزي) *
                    </label>
                    <input
                      type="text"
                      required
                      value={slug}
                      onChange={(e) => setSlug(e.target.value)}
                      placeholder="titans-gym"
                      className="w-full h-10 px-3 bg-[#F6F8F5] border border-[#E1E5DF] rounded-xl font-mono"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="font-bold text-[#14181F] block mb-1">
                      اسم المالك / المدير *
                    </label>
                    <input
                      type="text"
                      required
                      value={ownerName}
                      onChange={(e) => setOwnerName(e.target.value)}
                      placeholder="اسمك الكامل"
                      className="w-full h-10 px-3 bg-[#F6F8F5] border border-[#E1E5DF] rounded-xl"
                    />
                  </div>

                  <div>
                    <label className="font-bold text-[#14181F] block mb-1">
                      رقم الهاتف / واتساب *
                    </label>
                    <input
                      type="text"
                      required
                      value={ownerPhone}
                      onChange={(e) => setOwnerPhone(e.target.value)}
                      placeholder="010xxxxxxxx"
                      className="w-full h-10 px-3 bg-[#F6F8F5] border border-[#E1E5DF] rounded-xl font-mono"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="font-bold text-[#14181F] block mb-1">
                      البريد الإلكتروني للدخول *
                    </label>
                    <input
                      type="email"
                      required
                      value={adminEmail}
                      onChange={(e) => setAdminEmail(e.target.value)}
                      placeholder="owner@mygym.com"
                      className="w-full h-10 px-3 bg-[#F6F8F5] border border-[#E1E5DF] rounded-xl font-mono"
                    />
                  </div>

                  <div>
                    <label className="font-bold text-[#14181F] block mb-1">
                      المنطقة الزمنية
                    </label>
                    <SearchableSelect
                      value={timezone}
                      onChange={(e) => setTimezone(e.target.value)}
                      className="w-full h-10 px-3 bg-[#F6F8F5] border border-[#E1E5DF] rounded-xl text-xs font-bold"
                    >
                      <option value="Africa/Cairo">Africa/Cairo (القاهرة)</option>
                      <option value="Asia/Riyadh">Asia/Riyadh (الرياض)</option>
                      <option value="Asia/Dubai">Asia/Dubai (دبي)</option>
                    </SearchableSelect>
                  </div>
                </div>

                <div>
                  <label className="font-bold text-[#14181F] block mb-1">
                    كلمة المرور لحساب المدير (10 أحرف على الأقل) *
                  </label>
                  <input
                    type="password"
                    required
                    minLength={10}
                    value={adminPassword}
                    onChange={(e) => setAdminPassword(e.target.value)}
                    placeholder="كلمة مرور قوية (10 أحرف فأكثر)"
                    className="w-full h-10 px-3 bg-[#F6F8F5] border border-[#E1E5DF] rounded-xl font-mono"
                  />
                </div>

                <div className="pt-2 flex items-center gap-2">
                  <button
                    type="submit"
                    disabled={submittingSub}
                    className="flex-1 py-3 rounded-xl bg-[#14181F] hover:bg-black disabled:opacity-50 text-[#C6F24E] font-black text-xs flex items-center justify-center gap-2 cursor-pointer"
                  >
                    {submittingSub ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Building2 className="h-4 w-4" />
                    )}
                    <span>
                      {submittingSub
                        ? "جاري تجهيز وتفعيل جيمك..."
                        : `تأكيد وتفعيل جيمك الآن (${subscribePlan.durationDays} يوم)`}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setSubscribePlan(null)}
                    className="px-4 py-3 rounded-xl bg-[#F2F4F1] hover:bg-[#E1E5DF] text-[#14181F] font-bold text-xs cursor-pointer"
                  >
                    إلغاء
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
