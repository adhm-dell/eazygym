import {
  Injectable,
  NotFoundException,
  BadRequestException,
  UnprocessableEntityException,
} from "@nestjs/common";
import * as bcrypt from "bcryptjs";
import { PrismaService } from "../../prisma/prisma.service";
import { decimalToPiasters, piastersToDecimal } from "@gym/db";
import type {
  CreateSaasPlanDto,
  UpdateSaasPlanDto,
  UpdateGymPlatformSubscriptionDto,
  PublicGymSubscribeDto,
  CreatePlatformLeadDto,
  UpdatePlatformLeadDto,
  UpdatePlatformConfigDto,
} from "@gym/contracts";

@Injectable()
export class PlatformService {
  constructor(private readonly prisma: PrismaService) {}

  private async ensureDefaults() {
    const [config, plansCount] = await Promise.all([
      this.prisma.platformConfig.findUnique({ where: { id: "default" } }),
      this.prisma.saasPlan.count(),
    ]);

    if (!config) {
      await this.prisma.platformConfig.create({
        data: { id: "default" },
      });
    }

    if (plansCount === 0) {
      await this.prisma.saasPlan.createMany({
        data: [
          {
            name: "الباقة الأساسية — Starter",
            slug: "starter-monthly",
            tagline: "مثالية للجيمات الناشئة والمتوسطة",
            description:
              "إدارة كاملة للاستقبال والباركود، الاشتراكات، الورديات، المصروفات، وتقارير الإيرادات اليومية.",
            price: piastersToDecimal(99000), // 990 EGP
            durationDays: 30,
            maxMembers: 300,
            maxStaff: 10,
            features: [
              "نظام الاستقبال ومسح الباركود الفوري",
              "إدارة الاشتراكات والتجميد والتجديد المبكر",
              "نقطة بيع POS للبار والجلسات الفردية",
              "إدارة الورديات والمصروفات وسندات القبض",
              "تقارير مالية يومية وشهرية",
            ],
            isPopular: false,
            allowSelfSignup: true,
            isActive: true,
            sortOrder: 1,
          },
          {
            name: "الباقة الاحترافية — Pro",
            slug: "pro-monthly",
            tagline: "الأكثر طلباً · كل البوابات + الذكاء الاصطناعي",
            description:
              "المنظومة الكاملة: بوابة الإدارة + بوابة الكباتن Pro + بوابة المتدربين + الدفع عبر Kashier + خطط الـ AI + تحديثات WebSocket لحظية.",
            price: piastersToDecimal(199000), // 1,990 EGP
            durationDays: 30,
            maxMembers: 1500,
            maxStaff: 35,
            features: [
              "كل مميزات الباقة الأساسية",
              "بوابة الكباتن Pro + روتيشن مزدوج + عمولات ومرتبات",
              "بوابة المتدربين + تسجيل الأوزان والتطور",
              "خطط التمرين والتغذية بالذكاء الاصطناعي (AI)",
              "الدفع الأونلاين والتجديد التلقائي عبر Kashier",
              "إشعارات وشات مباشر بالصور عبر WebSocket",
            ],
            isPopular: true,
            allowSelfSignup: true,
            isActive: true,
            sortOrder: 2,
          },
          {
            name: "باقة السلاسل السنوية — Enterprise",
            slug: "enterprise-yearly",
            tagline: "للسلاسل والفروع الكبيرة · توفير سنوي ضخم",
            description:
              "عضويات وموظفين غير محدودين مع دعم فني VIP وتخصيص كامل وربط فروع متعددة.",
            price: piastersToDecimal(1990000), // 19,900 EGP / year
            durationDays: 365,
            maxMembers: null,
            maxStaff: null,
            features: [
              "أعضاء ومدربين وموظفين غير محدودين",
              "كل بوابات المنصة ومميزات الـ AI و Kashier",
              "توفير أكثر من شهرين في الاشتراك السنوي",
              "دعم فني وتدريب فريق الاستقبال VIP",
              "نسخ احتياطي يومي ومراقبة أداء مخصصة",
            ],
            isPopular: false,
            allowSelfSignup: true,
            isActive: true,
            sortOrder: 3,
          },
        ],
      });
    }
  }

  private mapPlan(p: {
    id: string;
    name: string;
    slug: string;
    tagline: string | null;
    description: string | null;
    price: any;
    durationDays: number;
    maxMembers: number | null;
    maxStaff: number | null;
    features: string[];
    isPopular: boolean;
    allowSelfSignup: boolean;
    isActive: boolean;
    sortOrder: number;
    createdAt: Date;
    updatedAt: Date;
    _count?: { gyms?: number; leads?: number };
  }) {
    return {
      id: p.id,
      name: p.name,
      slug: p.slug,
      tagline: p.tagline,
      description: p.description,
      price: decimalToPiasters(p.price),
      durationDays: p.durationDays,
      maxMembers: p.maxMembers,
      maxStaff: p.maxStaff,
      features: p.features || [],
      isPopular: p.isPopular,
      allowSelfSignup: p.allowSelfSignup,
      isActive: p.isActive,
      sortOrder: p.sortOrder,
      gymsCount: p._count?.gyms ?? 0,
      leadsCount: p._count?.leads ?? 0,
      createdAt: p.createdAt.toISOString(),
      updatedAt: p.updatedAt.toISOString(),
    };
  }

  // ---------------------------------------------------------------------------
  // Super Admin Informative Dashboard Overview
  // ---------------------------------------------------------------------------

  async getPlatformOverview() {
    await this.ensureDefaults();

    const now = new Date();
    const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);
    const in7Days = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);

    const [gyms, plans, leads, config, activeSubGroups, monthCheckinGroups] =
      await Promise.all([
        this.prisma.gym.findMany({
          include: {
            saasPlan: true,
            staff: {
              where: { role: "GYM_ADMIN" },
              take: 1,
              orderBy: { createdAt: "asc" },
              select: { id: true, name: true, email: true },
            },
            _count: {
              select: {
                members: true,
                staff: true,
                subscriptions: true,
              },
            },
          },
          orderBy: { createdAt: "desc" },
        }),
        this.prisma.saasPlan.findMany({
          include: {
            _count: {
              select: { gyms: true, leads: true },
            },
          },
          orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
        }),
        this.prisma.platformLead.findMany({
          include: {
            saasPlan: { select: { id: true, name: true, price: true } },
          },
          orderBy: { createdAt: "desc" },
          take: 100,
        }),
        this.prisma.platformConfig.findUnique({ where: { id: "default" } }),
        this.prisma.subscription.groupBy({
          by: ["gymId"],
          where: { status: "ACTIVE" },
          _count: { id: true },
        }),
        this.prisma.accessLog.groupBy({
          by: ["gymId"],
          where: { allowed: true, scannedAt: { gte: startOfMonth } },
          _count: { id: true },
        }),
      ]);

    const activeSubsMap = new Map(
      activeSubGroups.map((g) => [g.gymId, g._count.id])
    );
    const checkinsMap = new Map(
      monthCheckinGroups.map((g) => [g.gymId, g._count.id])
    );

    let activeGyms = 0;
    let expiredGyms = 0;
    let expiringSoonGyms = 0;
    let suspendedGyms = 0;
    let totalMembers = 0;
    let totalStaff = 0;
    let totalActiveSubscriptions = 0;
    let estimatedMonthlyRevenue = 0;

    const mappedGyms = gyms.map((g) => {
      const expiresAt = g.subscriptionExpiresAt;
      let daysLeft: number | null = null;
      let subscriptionState:
        | "ACTIVE"
        | "EXPIRING_SOON"
        | "EXPIRED"
        | "UNASSIGNED"
        | "SUSPENDED" = "UNASSIGNED";

      if (!g.isActive) {
        subscriptionState = "SUSPENDED";
        suspendedGyms += 1;
      } else if (expiresAt) {
        const diffMs = expiresAt.getTime() - now.getTime();
        daysLeft = Math.ceil(diffMs / (1000 * 60 * 60 * 24));
        if (diffMs < 0) {
          subscriptionState = "EXPIRED";
          expiredGyms += 1;
        } else if (expiresAt <= in7Days) {
          subscriptionState = "EXPIRING_SOON";
          expiringSoonGyms += 1;
          activeGyms += 1;
        } else {
          subscriptionState = "ACTIVE";
          activeGyms += 1;
        }
      } else {
        subscriptionState = g.saasPlanId ? "ACTIVE" : "UNASSIGNED";
        activeGyms += 1;
      }

      if (
        g.isActive &&
        g.saasPlan &&
        subscriptionState !== "EXPIRED"
      ) {
        const planPricePiasters = decimalToPiasters(g.saasPlan.price);
        const monthlyNormalized = Math.round(
          (planPricePiasters * 30) / Math.max(1, g.saasPlan.durationDays)
        );
        estimatedMonthlyRevenue += monthlyNormalized;
      }

      const activeSubsCount = activeSubsMap.get(g.id) || 0;
      totalMembers += g._count.members;
      totalStaff += g._count.staff;
      totalActiveSubscriptions += activeSubsCount;

      return {
        id: g.id,
        name: g.name,
        slug: g.slug,
        timezone: g.timezone,
        currency: g.currency,
        isActive: g.isActive,
        ownerPhone: g.ownerPhone,
        subscriptionNotes: g.subscriptionNotes,
        adminName: g.staff[0]?.name || null,
        adminEmail: g.staff[0]?.email || null,
        saasPlanId: g.saasPlanId,
        saasPlan: g.saasPlan
          ? {
              id: g.saasPlan.id,
              name: g.saasPlan.name,
              price: decimalToPiasters(g.saasPlan.price),
              durationDays: g.saasPlan.durationDays,
              maxMembers: g.saasPlan.maxMembers,
              maxStaff: g.saasPlan.maxStaff,
            }
          : null,
        subscriptionStartedAt: g.subscriptionStartedAt
          ? g.subscriptionStartedAt.toISOString()
          : null,
        subscriptionExpiresAt: expiresAt ? expiresAt.toISOString() : null,
        daysLeft,
        subscriptionState,
        membersCount: g._count.members,
        staffCount: g._count.staff,
        subscriptionsCount: g._count.subscriptions,
        activeSubscriptionsCount: activeSubsCount,
        thisMonthCheckIns: checkinsMap.get(g.id) || 0,
        createdAt: g.createdAt.toISOString(),
      };
    });

    const newLeadsCount = leads.filter((l) => l.status === "NEW").length;

    return {
      kpis: {
        totalGyms: gyms.length,
        activeGyms,
        expiringSoonGyms,
        expiredGyms,
        suspendedGyms,
        totalMembers,
        totalStaff,
        totalActiveSubscriptions,
        estimatedMonthlyRevenue, // integer piasters
        newLeadsCount,
        totalLeadsCount: leads.length,
        activePlansCount: plans.filter((p) => p.isActive).length,
      },
      gyms: mappedGyms,
      plans: plans.map((p) => this.mapPlan(p)),
      leads: leads.map((l) => ({
        id: l.id,
        gymName: l.gymName,
        contactName: l.contactName,
        phone: l.phone,
        email: l.email,
        city: l.city,
        membersEstimate: l.membersEstimate,
        saasPlanId: l.saasPlanId,
        saasPlanName: l.saasPlan?.name || null,
        notes: l.notes,
        status: l.status,
        createdAt: l.createdAt.toISOString(),
        updatedAt: l.updatedAt.toISOString(),
      })),
      config: config || {
        id: "default",
        brandName: "EazyGym",
        supportPhone: "+20 100 000 0000",
        supportWhatsapp: "201000000000",
        supportEmail: "sales@eazygym.app",
        heroTitle: "أقوى نظام متكامل لإدارة الجيمات والمدربين بالذكاء الاصطناعي",
        heroSubtitle:
          "منظومة سحابية شاملة للاستقبال والباركود، روتيشن الكباتن، العمولات، الدفع الأونلاين عبر Kashier، وبوابة المتدربين والخطط الذكية بالـ AI.",
      },
    };
  }

  // ---------------------------------------------------------------------------
  // SaaS Plans CRUD (Super Admin)
  // ---------------------------------------------------------------------------

  async createPlan(dto: CreateSaasPlanDto) {
    const slug = dto.slug.toLowerCase().trim();
    const existing = await this.prisma.saasPlan.findUnique({ where: { slug } });
    if (existing) {
      throw new BadRequestException({
        statusCode: 400,
        code: "PLAN_SLUG_EXISTS",
        message: "يوجد باقة بنفس المعرف (Slug) بالفعل",
      });
    }

    const created = await this.prisma.saasPlan.create({
      data: {
        name: dto.name.trim(),
        slug,
        tagline: dto.tagline?.trim() || null,
        description: dto.description?.trim() || null,
        price: piastersToDecimal(dto.price),
        durationDays: dto.durationDays ?? 30,
        maxMembers: dto.maxMembers ?? null,
        maxStaff: dto.maxStaff ?? null,
        features: (dto.features || []).map((f) => f.trim()).filter(Boolean),
        isPopular: Boolean(dto.isPopular),
        allowSelfSignup: dto.allowSelfSignup ?? true,
        isActive: dto.isActive ?? true,
        sortOrder: dto.sortOrder ?? 0,
      },
      include: { _count: { select: { gyms: true, leads: true } } },
    });

    return this.mapPlan(created);
  }

  async updatePlan(id: string, dto: UpdateSaasPlanDto) {
    const existing = await this.prisma.saasPlan.findUnique({ where: { id } });
    if (!existing) {
      throw new NotFoundException("الباقة غير موجودة");
    }

    const data: Record<string, unknown> = {};
    if (dto.name !== undefined) data.name = dto.name.trim();
    if (dto.slug !== undefined) {
      const cleanSlug = dto.slug.toLowerCase().trim();
      const conflict = await this.prisma.saasPlan.findFirst({
        where: { slug: cleanSlug, id: { not: id } },
      });
      if (conflict) {
        throw new BadRequestException({
          statusCode: 400,
          code: "PLAN_SLUG_EXISTS",
          message: "المعرف المختصر مستخدم لباقة أخرى",
        });
      }
      data.slug = cleanSlug;
    }
    if (dto.tagline !== undefined) data.tagline = dto.tagline?.trim() || null;
    if (dto.description !== undefined)
      data.description = dto.description?.trim() || null;
    if (dto.price !== undefined) data.price = piastersToDecimal(dto.price);
    if (dto.durationDays !== undefined) data.durationDays = dto.durationDays;
    if (dto.maxMembers !== undefined) data.maxMembers = dto.maxMembers ?? null;
    if (dto.maxStaff !== undefined) data.maxStaff = dto.maxStaff ?? null;
    if (dto.features !== undefined) {
      data.features = dto.features.map((f) => f.trim()).filter(Boolean);
    }
    if (dto.isPopular !== undefined) data.isPopular = Boolean(dto.isPopular);
    if (dto.allowSelfSignup !== undefined)
      data.allowSelfSignup = Boolean(dto.allowSelfSignup);
    if (dto.isActive !== undefined) data.isActive = Boolean(dto.isActive);
    if (dto.sortOrder !== undefined) data.sortOrder = dto.sortOrder;

    const updated = await this.prisma.saasPlan.update({
      where: { id },
      data,
      include: { _count: { select: { gyms: true, leads: true } } },
    });

    return this.mapPlan(updated);
  }

  async deletePlan(id: string) {
    const existing = await this.prisma.saasPlan.findUnique({ where: { id } });
    if (!existing) {
      throw new NotFoundException("الباقة غير موجودة");
    }
    await this.prisma.saasPlan.delete({ where: { id } });
    return { deleted: true, id };
  }

  // ---------------------------------------------------------------------------
  // Assign / Update Gym SaaS Subscription & Expiry Date (Super Admin)
  // ---------------------------------------------------------------------------

  async updateGymSubscription(
    gymId: string,
    dto: UpdateGymPlatformSubscriptionDto
  ) {
    const gym = await this.prisma.gym.findUnique({ where: { id: gymId } });
    if (!gym) {
      throw new NotFoundException("الجيم غير موجود");
    }

    let selectedPlan = null;
    if (dto.saasPlanId) {
      selectedPlan = await this.prisma.saasPlan.findUnique({
        where: { id: dto.saasPlanId },
      });
      if (!selectedPlan) {
        throw new NotFoundException("الباقة المختارة غير موجودة");
      }
    }

    const now = new Date();
    const data: Record<string, unknown> = {};

    if (dto.saasPlanId !== undefined) {
      data.saasPlanId = dto.saasPlanId || null;
    }
    if (dto.ownerPhone !== undefined) {
      data.ownerPhone = dto.ownerPhone?.trim() || null;
    }
    if (dto.subscriptionNotes !== undefined) {
      data.subscriptionNotes = dto.subscriptionNotes?.trim() || null;
    }
    if (dto.isActive !== undefined) {
      data.isActive = Boolean(dto.isActive);
    }

    if (dto.extendDays && dto.extendDays > 0) {
      const base =
        gym.subscriptionExpiresAt && gym.subscriptionExpiresAt > now
          ? gym.subscriptionExpiresAt
          : now;
      data.subscriptionStartedAt = gym.subscriptionStartedAt || now;
      data.subscriptionExpiresAt = new Date(
        base.getTime() + dto.extendDays * 24 * 60 * 60 * 1000
      );
      if (dto.isActive === undefined) {
        data.isActive = true;
      }
    } else if (dto.subscriptionExpiresAt !== undefined) {
      if (dto.subscriptionExpiresAt === null || dto.subscriptionExpiresAt === "") {
        data.subscriptionExpiresAt = null;
      } else {
        const parsed = new Date(dto.subscriptionExpiresAt);
        if (Number.isNaN(parsed.getTime())) {
          throw new BadRequestException("تاريخ انتهاء الاشتراك غير صالح");
        }
        // Set to end of selected day if date-only string (YYYY-MM-DD)
        if (/^\d{4}-\d{2}-\d{2}$/.test(dto.subscriptionExpiresAt)) {
          parsed.setHours(23, 59, 59, 999);
        }
        data.subscriptionExpiresAt = parsed;
        if (!gym.subscriptionStartedAt) {
          data.subscriptionStartedAt = now;
        }
      }
    } else if (selectedPlan && !gym.subscriptionExpiresAt) {
      data.subscriptionStartedAt = now;
      data.subscriptionExpiresAt = new Date(
        now.getTime() + selectedPlan.durationDays * 24 * 60 * 60 * 1000
      );
    }

    if (dto.subscriptionStartedAt) {
      const parsedStart = new Date(dto.subscriptionStartedAt);
      if (!Number.isNaN(parsedStart.getTime())) {
        data.subscriptionStartedAt = parsedStart;
      }
    }

    const updated = await this.prisma.gym.update({
      where: { id: gymId },
      data,
      include: { saasPlan: true },
    });

    return {
      id: updated.id,
      name: updated.name,
      isActive: updated.isActive,
      saasPlanId: updated.saasPlanId,
      subscriptionStartedAt: updated.subscriptionStartedAt?.toISOString() || null,
      subscriptionExpiresAt: updated.subscriptionExpiresAt?.toISOString() || null,
      ownerPhone: updated.ownerPhone,
      subscriptionNotes: updated.subscriptionNotes,
    };
  }

  // ---------------------------------------------------------------------------
  // Leads & Landing Config Management (Super Admin)
  // ---------------------------------------------------------------------------

  async updateLead(id: string, dto: UpdatePlatformLeadDto) {
    const existing = await this.prisma.platformLead.findUnique({
      where: { id },
    });
    if (!existing) throw new NotFoundException("الطلب غير موجود");

    return this.prisma.platformLead.update({
      where: { id },
      data: {
        ...(dto.status !== undefined ? { status: dto.status } : {}),
        ...(dto.notes !== undefined ? { notes: dto.notes?.trim() || null } : {}),
      },
    });
  }

  async deleteLead(id: string) {
    const existing = await this.prisma.platformLead.findUnique({
      where: { id },
    });
    if (!existing) throw new NotFoundException("الطلب غير موجود");
    await this.prisma.platformLead.delete({ where: { id } });
    return { deleted: true, id };
  }

  async updateConfig(dto: UpdatePlatformConfigDto) {
    await this.ensureDefaults();
    return this.prisma.platformConfig.upsert({
      where: { id: "default" },
      create: {
        id: "default",
        ...(dto.brandName ? { brandName: dto.brandName } : {}),
        ...(dto.supportPhone ? { supportPhone: dto.supportPhone } : {}),
        ...(dto.supportWhatsapp ? { supportWhatsapp: dto.supportWhatsapp } : {}),
        ...(dto.supportEmail ? { supportEmail: dto.supportEmail } : {}),
        ...(dto.heroTitle ? { heroTitle: dto.heroTitle } : {}),
        ...(dto.heroSubtitle ? { heroSubtitle: dto.heroSubtitle } : {}),
      },
      update: {
        ...(dto.brandName !== undefined ? { brandName: dto.brandName } : {}),
        ...(dto.supportPhone !== undefined
          ? { supportPhone: dto.supportPhone }
          : {}),
        ...(dto.supportWhatsapp !== undefined
          ? { supportWhatsapp: dto.supportWhatsapp }
          : {}),
        ...(dto.supportEmail !== undefined
          ? { supportEmail: dto.supportEmail }
          : {}),
        ...(dto.heroTitle !== undefined ? { heroTitle: dto.heroTitle } : {}),
        ...(dto.heroSubtitle !== undefined
          ? { heroSubtitle: dto.heroSubtitle }
          : {}),
      },
    });
  }

  // ---------------------------------------------------------------------------
  // Public Landing Page Data, Instant Self-Signup & Sales Lead Capture
  // ---------------------------------------------------------------------------

  async getPublicLandingData() {
    await this.ensureDefaults();

    const [plans, config, gymsCount, membersCount, coachesCount] =
      await Promise.all([
        this.prisma.saasPlan.findMany({
          where: { isActive: true },
          orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
        }),
        this.prisma.platformConfig.findUnique({ where: { id: "default" } }),
        this.prisma.gym.count({ where: { isActive: true } }),
        this.prisma.member.count(),
        this.prisma.staff.count({ where: { role: "COACH", isActive: true } }),
      ]);

    return {
      config: config || {
        id: "default",
        brandName: "EazyGym",
        supportPhone: "+20 100 000 0000",
        supportWhatsapp: "201000000000",
        supportEmail: "sales@eazygym.app",
        heroTitle: "أقوى نظام متكامل لإدارة الجيمات والمدربين بالذكاء الاصطناعي",
        heroSubtitle:
          "منظومة سحابية شاملة للاستقبال والباركود، روتيشن الكباتن، العمولات، الدفع الأونلاين عبر Kashier، وبوابة المتدربين والخطط الذكية بالـ AI.",
      },
      plans: plans.map((p) => this.mapPlan(p)),
      stats: {
        gymsCount,
        membersCount,
        coachesCount,
      },
    };
  }

  async publicSubscribeGym(dto: PublicGymSubscribeDto) {
    const plan = await this.prisma.saasPlan.findFirst({
      where: { id: dto.saasPlanId, isActive: true },
    });
    if (!plan) {
      throw new NotFoundException("الباقة المختارة غير متاحة حالياً");
    }
    if (!plan.allowSelfSignup) {
      throw new UnprocessableEntityException(
        "هذه الباقة تتطلب التواصل مع خدمة العملاء لتفعيلها"
      );
    }

    const cleanSlug = dto.slug.toLowerCase().trim();
    const existingSlug = await this.prisma.gym.findUnique({
      where: { slug: cleanSlug },
    });
    if (existingSlug) {
      throw new BadRequestException({
        statusCode: 400,
        code: "SLUG_EXISTS",
        message: "المعرف المختصر (Slug) مستخدم بالفعل لنادٍ آخر، يرجى اختيار اسم مختلف",
      });
    }

    const adminEmail = dto.adminEmail.toLowerCase().trim();
    const existingEmail = await this.prisma.staff.findUnique({
      where: { email: adminEmail },
    });
    if (existingEmail) {
      throw new BadRequestException({
        statusCode: 400,
        code: "EMAIL_EXISTS",
        message: "البريد الإلكتروني مسجل بالفعل في المنصة",
      });
    }

    const rawPassword = dto.adminPassword.trim();
    const WEAK = new Set([
      "123456",
      "12345678",
      "password",
      "admin123",
      "1234567890",
    ]);
    if (rawPassword.length < 10 || WEAK.has(rawPassword.toLowerCase())) {
      throw new BadRequestException({
        statusCode: 400,
        code: "INVALID_PASSWORD",
        message: "كلمة المرور يجب أن لا تقل عن 10 أحرف وتكون قوية",
      });
    }

    const passwordHash = await bcrypt.hash(rawPassword, 12);
    const now = new Date();
    const expiresAt = new Date(
      now.getTime() + plan.durationDays * 24 * 60 * 60 * 1000
    );

    const created = await this.prisma.$transaction(async (tx) => {
      const gym = await tx.gym.create({
        data: {
          name: dto.gymName.trim(),
          slug: cleanSlug,
          timezone: dto.timezone || "Africa/Cairo",
          currency: "EGP",
          defaultMinUpfrontPercent: 30,
          defaultDueAfterDays: 30,
          classEntryMode: "RECEPTION_STARTS",
          classCheckinEarlyMinutes: 15,
          classCommissionPercent: 50,
          expiryNotifyDays: [7, 3, 1],
          maxCoachBreaksPerDay: 2,
          coachBreakDurationMinutes: 20,
          freeSessionsOnFitnessProfile: 1,
          manualDiscountLimitPercent: 10,
          aiPlansEnabled: true,
          aiPlanPrice: piastersToDecimal(30000),
          aiPlanDurationDays: 30,
          aiPlanDailyLimit: 4,
          saasPlanId: plan.id,
          subscriptionStartedAt: now,
          subscriptionExpiresAt: expiresAt,
          ownerPhone: dto.ownerPhone.trim(),
          subscriptionNotes: `اشتراك ذاتي أوتوماتيك من صفحة الهبوط (${plan.name})`,
          isActive: true,
        },
      });

      const admin = await tx.staff.create({
        data: {
          gymId: gym.id,
          name: dto.ownerName.trim(),
          email: adminEmail,
          passwordHash,
          role: "GYM_ADMIN",
          baseSalary: 0,
          isActive: true,
        },
      });

      await tx.platformLead.create({
        data: {
          gymName: gym.name,
          contactName: dto.ownerName.trim(),
          phone: dto.ownerPhone.trim(),
          email: adminEmail,
          saasPlanId: plan.id,
          status: "CONVERTED",
          notes: `تم الاشتراك والتفعيل الأوتوماتيك على باقة ${plan.name} (ينتهي في ${expiresAt.toLocaleDateString("ar-EG")})`,
        },
      });

      return { gym, admin };
    });

    return {
      gym: {
        id: created.gym.id,
        name: created.gym.name,
        slug: created.gym.slug,
        planName: plan.name,
        expiresAt: expiresAt.toISOString(),
        durationDays: plan.durationDays,
      },
      admin: {
        id: created.admin.id,
        name: created.admin.name,
        email: created.admin.email,
      },
      loginUrl: "/login",
    };
  }

  async createPublicLead(dto: CreatePlatformLeadDto) {
    const created = await this.prisma.platformLead.create({
      data: {
        gymName: dto.gymName.trim(),
        contactName: dto.contactName.trim(),
        phone: dto.phone.trim(),
        email: dto.email?.trim() || null,
        city: dto.city?.trim() || null,
        membersEstimate: dto.membersEstimate?.trim() || null,
        saasPlanId: dto.saasPlanId || null,
        notes: dto.notes?.trim() || null,
        status: "NEW",
      },
    });

    return {
      id: created.id,
      status: created.status,
      message:
        "تم استلام طلبك بنجاح! سيتواصل معك فريق خدمة العملاء خلال دقائق لتفعيل الجيم وتجهيزه لك.",
    };
  }
}
