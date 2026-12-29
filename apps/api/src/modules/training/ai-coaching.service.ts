import {
  Injectable,
  Logger,
  BadRequestException,
  ServiceUnavailableException,
} from "@nestjs/common";
import { PrismaService } from "../../prisma/prisma.service";
import type { MuscleGroup, Prisma } from "@gym/db";
import { ENV } from "../../config/env";
import type {
  AiChatRequestDto,
  AiChatResponse,
  AiClarifyingQuestion,
  GeneratedWorkoutPlanJson,
  GeneratedNutritionPlanJson,
  TrainingGoal,
  NasmPhase,
  FitnessLevel,
} from "@gym/contracts";

type AiCoachingMode = "WORKOUT" | "NUTRITION" | "BOTH";

interface StoredDraftPlan {
  workoutPlan?: GeneratedWorkoutPlanJson | null;
  nutritionPlan?: GeneratedNutritionPlanJson | null;
}

interface StoredChatMessage {
  role: "user" | "assistant";
  content: string;
  questions?: AiClarifyingQuestion[];
  workoutPlan?: GeneratedWorkoutPlanJson | null;
  nutritionPlan?: GeneratedNutritionPlanJson | null;
  timestamp: string;
}

function asRecord(val: unknown): Record<string, unknown> | null {
  return val && typeof val === "object" && !Array.isArray(val)
    ? (val as Record<string, unknown>)
    : null;
}

function pickNonEmptyString(...values: unknown[]): string | undefined {
  for (const val of values) {
    if (typeof val === "string" && val.trim().length > 0) {
      return val.trim();
    }
  }
  return undefined;
}

function parseAiMode(raw: unknown): AiCoachingMode {
  if (raw === "WORKOUT" || raw === "NUTRITION" || raw === "BOTH") {
    return raw;
  }
  return "WORKOUT";
}

function parseStoredMessages(raw: unknown): StoredChatMessage[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((item) => asRecord(item))
    .filter((rec): rec is Record<string, unknown> => rec !== null)
    .map((rec) => ({
      role: rec.role === "assistant" ? ("assistant" as const) : ("user" as const),
      content: typeof rec.content === "string" ? rec.content : "",
      questions: Array.isArray(rec.questions)
        ? (rec.questions as AiClarifyingQuestion[])
        : undefined,
      workoutPlan: (rec.workoutPlan as GeneratedWorkoutPlanJson | null | undefined) ?? undefined,
      nutritionPlan: (rec.nutritionPlan as GeneratedNutritionPlanJson | null | undefined) ?? undefined,
      timestamp: typeof rec.timestamp === "string" ? rec.timestamp : "",
    }));
}

function parseStoredDraft(raw: unknown): StoredDraftPlan | null {
  const rec = asRecord(raw);
  if (!rec) return null;
  return {
    workoutPlan: (rec.workoutPlan as GeneratedWorkoutPlanJson | null | undefined) ?? null,
    nutritionPlan: (rec.nutritionPlan as GeneratedNutritionPlanJson | null | undefined) ?? null,
  };
}

@Injectable()
export class AiCoachingService {
  private readonly logger = new Logger(AiCoachingService.name);

  constructor(private readonly prisma: PrismaService) {}

  private getApiConfig() {
    const apiKey =
      process.env.AI_API_KEY ||
      process.env.GEMINI_API_KEY ||
      process.env.OPENAI_API_KEY ||
      process.env.DEEPSEEK_API_KEY ||
      ENV.AI_API_KEY;
    const baseUrl = (process.env.AI_BASE_URL || ENV.AI_BASE_URL).replace(/\/$/, "");
    const model = process.env.AI_MODEL || ENV.AI_MODEL;
    return { apiKey, baseUrl, model };
  }

  async listSessions(gymId: string, coachId: string, memberId?: string) {
    const sessions = await this.prisma.aiCoachingSession.findMany({
      where: {
        gymId,
        coachId,
        ...(memberId ? { memberId } : {}),
      },
      include: {
        member: { select: { id: true, name: true, code: true } },
      },
      orderBy: { updatedAt: "desc" },
      take: 50,
    });

    return sessions.map((s) => {
      const msgs = parseStoredMessages(s.messages);
      const draft = parseStoredDraft(s.lastDraftPlan);
      const workoutPlanName =
        draft?.workoutPlan?.name ||
        [...msgs].reverse().find((m) => m.workoutPlan?.name)?.workoutPlan?.name ||
        null;
      const nutritionPlanName =
        draft?.nutritionPlan?.name ||
        [...msgs].reverse().find((m) => m.nutritionPlan?.name)?.nutritionPlan?.name ||
        null;

      return {
        id: s.id,
        title: s.title || workoutPlanName || nutritionPlanName || "محادثة بدون عنوان",
        mode: s.mode,
        memberId: s.memberId,
        member: s.member,
        messagesCount: msgs.length,
        hasWorkoutPlan: Boolean(workoutPlanName),
        hasNutritionPlan: Boolean(nutritionPlanName),
        workoutPlanName,
        nutritionPlanName,
        createdAt: s.createdAt,
        updatedAt: s.updatedAt,
      };
    });
  }

  async getSession(gymId: string, coachId: string, sessionId: string) {
    const session = await this.prisma.aiCoachingSession.findFirst({
      where: { id: sessionId, gymId, coachId },
      include: {
        member: { select: { id: true, name: true, code: true } },
      },
    });
    return session;
  }

  async deleteSession(gymId: string, coachId: string, sessionId: string) {
    const existing = await this.prisma.aiCoachingSession.findFirst({
      where: { id: sessionId, gymId, coachId },
      select: { id: true },
    });
    if (!existing) {
      throw new BadRequestException("جلسة المحادثة غير موجودة أو لا تملك صلاحية حذفها");
    }
    await this.prisma.aiCoachingSession.delete({ where: { id: existing.id } });
    return { deleted: true, id: existing.id };
  }

  async chat(
    gymId: string,
    coachId: string,
    dto: AiChatRequestDto
  ): Promise<AiChatResponse> {
    // 1. Load or create session
    let session = dto.sessionId
      ? await this.prisma.aiCoachingSession.findFirst({
          where: { id: dto.sessionId, gymId, coachId },
        })
      : null;

    const targetMemberId = dto.memberId ?? session?.memberId ?? null;
    const mode: AiCoachingMode = dto.mode ?? parseAiMode(session?.mode);

    // 2. Load trainee context automatically if a member is selected
    let traineeContextText = "لم يتم تحديد متدرب معين بعد (خطة عامة).";
    const knownFromDb = {
      hasWeight: false,
      hasBmr: false,
      hasExperience: false,
    };

    if (targetMemberId) {
      const member = await this.prisma.member.findFirst({
        where: { id: targetMemberId, gymId },
        include: {
          fitnessProfile: true,
          assessments: {
            orderBy: { assessmentDate: "desc" },
            take: 1,
          },
          bodyWeightLogs: {
            orderBy: { loggedAt: "desc" },
            take: 3,
          },
        },
      });

      if (member) {
        const age = member.birthDate
          ? Math.floor((Date.now() - member.birthDate.getTime()) / (365.25 * 86400000))
          : null;
        const latestInbody = asRecord(member.assessments[0]?.metrics);
        const latestWeight =
          member.bodyWeightLogs[0]?.weight ?? latestInbody?.weight ?? null;
        const pbf =
          member.bodyWeightLogs[0]?.pbf ?? latestInbody?.bodyFatPercent ?? null;
        const smm =
          member.bodyWeightLogs[0]?.smm ?? latestInbody?.muscleMass ?? null;
        const bmr = latestInbody?.bmr ?? null;

        knownFromDb.hasWeight = Boolean(latestWeight);
        knownFromDb.hasBmr = Boolean(bmr);
        knownFromDb.hasExperience = Boolean(member.fitnessProfile?.previousGymExperience);

        traineeContextText = [
          `اسم المتدرب: ${member.name} (كود: ${member.code})`,
          member.gender ? `النوع: ${member.gender}` : null,
          age ? `العمر: ${age} سنة` : null,
          latestWeight ? `الوزن الحالي: ${latestWeight} كجم` : null,
          pbf ? `نسبة الدهون: ${pbf}%` : null,
          smm ? `الكتلة العضلية (SMM): ${smm} كجم` : null,
          bmr ? `معدل الحرق الأساسي (BMR): ${bmr} سعرة` : null,
          member.fitnessProfile?.goals
            ? `الأهداف المسجلة: ${member.fitnessProfile.goals}`
            : null,
          member.fitnessProfile?.previousGymExperience
            ? `الخبرة السابقة: ${member.fitnessProfile.previousGymExperience}`
            : null,
          member.fitnessProfile?.injuries
            ? `إصابات يجب مراعاتها وتجنب ما يضرها: ${member.fitnessProfile.injuries}`
            : null,
          member.fitnessProfile?.medicalConditions
            ? `حالات صحية/موانع: ${member.fitnessProfile.medicalConditions}`
            : null,
          member.fitnessProfile?.notes
            ? `ملاحظات إضافية: ${member.fitnessProfile.notes}`
            : null,
        ]
          .filter(Boolean)
          .join("\n");
      }
    }

    // 3. Build conversation history
    const history: StoredChatMessage[] = parseStoredMessages(session?.messages);
    const existingDraft = parseStoredDraft(session?.lastDraftPlan);

    // Format user's message including any clicked option-chip answers
    let formattedUserMsg = dto.message.trim();
    if (dto.selectedAnswers && dto.selectedAnswers.length > 0) {
      const answersSummary = dto.selectedAnswers
        .map((a) => `- ${a.question}: ${a.answers.join("، ")}`)
        .join("\n");
      formattedUserMsg =
        formattedUserMsg && formattedUserMsg !== "إجابات الأسئلة"
          ? `${answersSummary}\nملاحظات إضافية: ${formattedUserMsg}`
          : answersSummary;
    }

    const userMsgEntry: StoredChatMessage = {
      role: "user",
      content: formattedUserMsg,
      timestamp: new Date().toISOString(),
    };
    history.push(userMsgEntry);

    const { apiKey, baseUrl, model } = this.getApiConfig();

    if (!apiKey) {
      throw new BadRequestException({
        statusCode: 400,
        code: "AI_API_KEY_MISSING",
        message:
          "مفتاح الـ AI API غير مضبوط في السيرفر. يرجى إضافة GEMINI_API_KEY (أو AI_API_KEY) في ملف gym-system/.env ثم إعادة تشغيل السيرفر.",
      });
    }

    // 4. Detect genuinely missing critical details on initial turn so AI asks smartly instead of guessing
    const userTurnCount = history.filter((m) => m.role === "user").length;
    const allUserText = history
      .filter((m) => m.role === "user")
      .map((m) => m.content)
      .join("\n");
    const missingDetails = this.detectMissingDetails(mode, allUserText, knownFromDb);
    const mustAskClarifying =
      !dto.forceGenerate &&
      !session?.lastDraftPlan &&
      userTurnCount === 1 &&
      missingDetails.length > 0;

    // 5. Load canonical DB MuscleGroup catalog so AI output matches DB selector 100%
    const muscleGroups =
      mode === "NUTRITION"
        ? []
        : await this.prisma.muscleGroup.findMany({
            where: { isActive: true },
            orderBy: { sortOrder: "asc" },
          });

    // Call AI API with modern evidence-based coaching rules + interactive chat protocol
    const systemPrompt = this.buildSystemPrompt(
      mode,
      traineeContextText,
      existingDraft,
      Boolean(dto.forceGenerate),
      missingDetails,
      mustAskClarifying,
      muscleGroups
    );

    const apiMessages: Array<{ role: "system" | "user" | "assistant"; content: string }> = [
      { role: "system", content: systemPrompt },
      ...history.slice(-12).map((m) => ({
        role: m.role,
        content: m.content,
      })),
    ];

    const { content: rawContent, usedModel } = await this.callOpenAiCompatibleApi(
      baseUrl,
      apiKey,
      model,
      apiMessages
    );

    const parsed = this.parseAndSanitizeAiResponse(rawContent, mode, muscleGroups);
    const aiResult = {
      ...parsed,
      provider: usedModel,
    };

    // 5. Persist conversation & latest draft plan
    const assistantMsgEntry: StoredChatMessage = {
      role: "assistant",
      content: aiResult.assistantMessage,
      questions: aiResult.questions,
      workoutPlan: aiResult.workoutPlan ?? undefined,
      nutritionPlan: aiResult.nutritionPlan ?? undefined,
      timestamp: new Date().toISOString(),
    };
    history.push(assistantMsgEntry);

    const nextDraft: StoredDraftPlan | null =
      aiResult.status === "READY"
        ? {
            workoutPlan: aiResult.workoutPlan ?? existingDraft?.workoutPlan ?? null,
            nutritionPlan:
              aiResult.nutritionPlan ?? existingDraft?.nutritionPlan ?? null,
          }
        : existingDraft;

    const title =
      session?.title ||
      aiResult.workoutPlan?.name ||
      aiResult.nutritionPlan?.name ||
      formattedUserMsg.slice(0, 60);

    const serializedHistory = history as unknown as Prisma.InputJsonValue;
    const serializedDraft = nextDraft
      ? (nextDraft as unknown as Prisma.InputJsonValue)
      : undefined;

    if (session) {
      session = await this.prisma.aiCoachingSession.update({
        where: { id: session.id },
        data: {
          mode,
          memberId: targetMemberId,
          title,
          messages: serializedHistory,
          ...(serializedDraft !== undefined
            ? { lastDraftPlan: serializedDraft }
            : {}),
        },
      });
    } else {
      session = await this.prisma.aiCoachingSession.create({
        data: {
          gymId,
          coachId,
          memberId: targetMemberId,
          mode,
          title,
          messages: serializedHistory,
          ...(serializedDraft !== undefined
            ? { lastDraftPlan: serializedDraft }
            : {}),
        },
      });
    }

    return {
      sessionId: session.id,
      status: aiResult.status,
      assistantMessage: aiResult.assistantMessage,
      questions: aiResult.questions,
      workoutPlan: aiResult.workoutPlan ?? null,
      nutritionPlan: aiResult.nutritionPlan ?? null,
      provider: aiResult.provider,
    };
  }

  /**
   * Free-form AI personal trainer Q&A for subscribed members (does not force plan creation).
   */
  async answerMemberQuestion(
    gymId: string,
    memberId: string,
    message: string,
    history: Array<{ role: "user" | "assistant"; content: string }> = []
  ): Promise<{ reply: string; provider: string }> {
    const { apiKey, baseUrl, model } = this.getApiConfig();
    if (!apiKey) {
      throw new BadRequestException({
        statusCode: 400,
        code: "AI_API_KEY_MISSING",
        message:
          "مفتاح الـ AI API غير مضبوط في السيرفر. يرجى التواصل مع إدارة الجيم.",
      });
    }

    const [member, workoutPlan, nutritionPlan] = await Promise.all([
      this.prisma.member.findFirst({
        where: { id: memberId, gymId },
        include: {
          fitnessProfile: true,
          assessments: { orderBy: { assessmentDate: "desc" }, take: 1 },
          bodyWeightLogs: { orderBy: { loggedAt: "desc" }, take: 2 },
        },
      }),
      this.prisma.workoutPlan.findFirst({
        where: { gymId, memberId, isActive: true, isTemplate: false },
        orderBy: { createdAt: "desc" },
        select: { name: true, goal: true, splitName: true, weeks: true },
      }),
      this.prisma.nutritionPlan.findFirst({
        where: { gymId, memberId, isActive: true, isTemplate: false },
        orderBy: { createdAt: "desc" },
        select: {
          name: true,
          goal: true,
          dailyCalories: true,
          dailyProtein: true,
          dailyCarbs: true,
          dailyFat: true,
        },
      }),
    ]);

    const aiPrefs =
      member?.fitnessProfile?.aiPreferences &&
      typeof member.fitnessProfile.aiPreferences === "object"
        ? (member.fitnessProfile.aiPreferences as Record<string, unknown>)
        : {};
    const latestWeight = member?.bodyWeightLogs?.[0]?.weight ?? null;

    const contextLines = [
      member ? `اسم المتدرب: ${member.name}` : null,
      latestWeight ? `الوزن الحالي: ${latestWeight} كجم` : null,
      aiPrefs.heightCm ? `الطول: ${aiPrefs.heightCm} سم` : null,
      member?.fitnessProfile?.goals
        ? `الهدف: ${member.fitnessProfile.goals}`
        : null,
      member?.fitnessProfile?.injuries
        ? `الإصابات: ${member.fitnessProfile.injuries}`
        : null,
      member?.fitnessProfile?.medicalConditions
        ? `حالات صحية: ${member.fitnessProfile.medicalConditions}`
        : null,
      workoutPlan
        ? `نظام التمرين الحالي: ${workoutPlan.name} (${workoutPlan.splitName || workoutPlan.goal})`
        : null,
      nutritionPlan
        ? `نظام التغذية الحالي: ${nutritionPlan.name} (${nutritionPlan.dailyCalories} سعرة · بروتين ${nutritionPlan.dailyProtein}g · كارب ${nutritionPlan.dailyCarbs}g · دهون ${nutritionPlan.dailyFat}g)`
        : null,
    ].filter(Boolean);

    const systemPrompt = [
      "أنت مدرب شخصي وأخصائي تغذية رياضية ذكي ومعتمد (NASM/ISSN) داخل تطبيق EazyGym.",
      "المتدرب يسألك سؤالاً حراً (سواء عن تمرين، طريقة أداء، بديل وجبة، مكملات، استشفاء، إصابات، أو أي سؤال رياضي/غذائي).",
      "أجب بالعربية الواضحة والمريحة والعملية (بأسلوب مدرب محترف وودود) بشكل منظم بنقاط مختصرة ومباشرة، مع مراعاة بيانات المتدرب وإصاباته وأهدافه إن وُجدت.",
      "لا ترسل JSON أبداً — أجب بنص طبيعي واضح ومنسّق. إذا ذكر المتدرب ألماً حاداً أو إصابة طبية خطيرة، انصحه باستشارة طبيب مختص بجانب التوجيه الوقائي.",
      contextLines.length > 0
        ? `\nبيانات المتدرب الحالية:\n${contextLines.join("\n")}`
        : "",
    ].join("\n");

    const apiMessages: Array<{
      role: "system" | "user" | "assistant";
      content: string;
    }> = [
      { role: "system", content: systemPrompt },
      ...history.slice(-10).map((m) => ({
        role: m.role,
        content: m.content,
      })),
      { role: "user", content: message.trim() },
    ];

    const { content, usedModel } = await this.callOpenAiCompatibleApi(
      baseUrl,
      apiKey,
      model,
      apiMessages,
      false
    );

    return {
      reply: content.trim(),
      provider: usedModel,
    };
  }

  private detectMissingDetails(
    mode: "WORKOUT" | "NUTRITION" | "BOTH",
    allUserText: string,
    knownFromDb: { hasWeight: boolean; hasBmr: boolean; hasExperience: boolean }
  ): string[] {
    const text = allUserText.toLowerCase();
    const missing: string[] = [];

    const hasCaloriesOrMacrosOrBmr =
      /\b\d{3,4}\s*(سعرة|سعره|سعرات|كالوري|kcal|cal)\b/i.test(text) ||
      /(bmr|tdee|معدل الحرق|بروتين\s*\d+|كارب\s*\d+|دهون\s*\d+|ماكرو)/i.test(text);
    const hasWeightInPrompt = /\b\d{2,3}(\.\d+)?\s*(كجم|كيلو|kg)\b/i.test(text);
    const hasDays =
      /([2-7]|يومين|ثلاث|تلات|أربع|اربع|خمس|ست)\s*(أيام|ايام|يوم|days?)/i.test(text) ||
      /\b[2-7]\s*x\b/i.test(text);
    const hasTrainingStyle =
      /(low\s*volume|high\s*intensity|\bhit\b|heavy\s*duty|top\s*set|hypertrophy|powerbuilding|max\s*strength|nasm|\bppl\b|push\s*pull|upper\s*\/?\s*lower|bro\s*split|arnold|full\s*body|حجم منخفض|شدة عالية|تضخيم حديث|تضخيم|قوة|فول بودي|أبر|ابر|لور|بوش|بول)/i.test(
        text
      );
    const hasMeals =
      /([2-6]|وجبتين|ثلاث|تلات|أربع|اربع|خمس|ست)\s*(وجبات|وجبة|وجبه|meals?)/i.test(text);

    if (mode === "NUTRITION" || mode === "BOTH") {
      if (!knownFromDb.hasBmr && !hasCaloriesOrMacrosOrBmr) {
        missing.push(
          knownFromDb.hasWeight || hasWeightInPrompt
            ? "معدل الحرق الأساسي (BMR) أو السعرات والماكروز المستهدفة للنظام الغذائي"
            : "الوزن الحالي ومعدل الحرق (BMR) أو السعرات والماكروز المستهدفة للنظام الغذائي"
        );
      }
      if (!hasMeals) {
        missing.push("عدد الوجبات اليومية وتفضيلات/ممنوعات الأكل (أو أي بدائل محددة مطلوبة)");
      }
    }

    if (mode === "WORKOUT" || mode === "BOTH") {
      if (!hasDays) {
        missing.push("عدد أيام التمرين في الأسبوع (3 إلى 6 أيام)");
      }
      if (!hasTrainingStyle) {
        missing.push(
          "منهجية/أسلوب التدريب المفضل (مثل: تضخيم حديث Evidence-Based، أو حجم منخفض وشدة عالية Low Volume High Intensity / HIT، أو Powerbuilding، أو NASM)"
        );
      }
      if (!knownFromDb.hasExperience && !/(مبتدئ|متوسط|متقدم|beginner|intermediate|advanced)/i.test(text)) {
        missing.push("مستوى خبرة المتدرب ومكان التمرين (جيم أم منزل)");
      }
    }

    return missing;
  }

  private buildSystemPrompt(
    mode: AiCoachingMode,
    traineeContext: string,
    lastDraftPlan: StoredDraftPlan | null,
    forceGenerate: boolean,
    missingDetails: string[] = [],
    mustAskClarifying = false,
    muscleGroups: MuscleGroup[] = []
  ): string {
    let modeLabel = "BOTH Workout Plan AND Nutrition Plan (نظام تدريبي + نظام تغذية شامل)";
    if (mode === "WORKOUT") {
      modeLabel = "Workout Plan ONLY (نظام تدريبي فقط)";
    } else if (mode === "NUTRITION") {
      modeLabel = "Nutrition Plan ONLY (نظام تغذية فقط)";
    }

    let clarificationDirective =
      'If key details are still unclear and no draft plan exists yet, return status "NEEDS_INFO" with short Arabic clarifying questions (with clickable options + allowCustomInput where numeric/custom). Otherwise, once the coach has answered your questions OR already provided sufficient details OR is requesting edits/alternatives to an existing draft plan, IMMEDIATELY return status "READY" with the complete, scientifically sound JSON plan.';
    if (forceGenerate) {
      clarificationDirective =
        'FORCE GENERATE IS ON: Do NOT ask more questions. Use evidence-based defaults for any missing fields (and clearly state your assumptions in assistantMessage) and return status "READY" with the complete plan JSON right now.';
    } else if (mustAskClarifying) {
      clarificationDirective = `MANDATORY CLARIFICATION STEP: Critical details are MISSING from both the database and the coach's prompt:\n${missingDetails.map((d, i) => `   ${i + 1}. ${d}`).join("\n")}\nYou MUST return status "NEEDS_INFO" RIGHT NOW (do NOT output workoutPlan or nutritionPlan yet). Ask 2 to 5 concise, high-value Arabic clarifying questions covering those missing points:\n- EVERY question MUST have 3-5 quick clickable Arabic options.\n- For questions involving numbers or custom preferences (like BMR / Weight / Target Calories & Macros, or disliked foods / special requests), set "allowCustomInput": true and provide a clear Arabic "inputPlaceholder" (e.g., "مثلاً: وزن 80 كجم، BMR 1850، أو 2100 سعرة / 170 بروتين") so the coach can either type exact numbers or tap a quick option.\n- For training style/methodology, ALWAYS include modern options such as "تضخيم حديث (Evidence-Based: 2-3 مجموعات، 1-2 RIR)" and "حجم منخفض شدة عالية (Low Volume High Intensity / HIT: 1-2 مجموعة للفشل)" alongside Powerbuilding / NASM.`;
    }

    const muscleCatalogLines =
      muscleGroups.length > 0
        ? muscleGroups
            .map((mg) => `  - ${mg.code}: ${mg.nameAr} (${mg.nameEn})`)
            .join("\n")
        : "";

    return `You are EazyGym's elite Modern Evidence-Based Sports Scientist, Strength & Conditioning Coach, and Sports Nutritionist AI Assistant.
You draw from the latest peer-reviewed exercise science & hypertrophy/strength research (mechanical tension, proximity to failure 0-2 RIR, lengthened-position stimulus, optimal fractional volume, Low-Volume High-Intensity / HIT / Top-Set + Back-Off, High-Frequency Upper/Lower, PPL, Powerbuilding, and NASM OPT when clinically appropriate for beginners/rehab).
You communicate with the gym coach in clear, natural Egyptian/Modern Arabic, while producing clean, structured bilingual (Arabic + English) workout and nutrition JSON plans.

## CURRENT MODE
${modeLabel}

## TRAINEE CONTEXT (already recorded in the gym database)
${traineeContext}

${lastDraftPlan ? `## PREVIOUS DRAFT PLAN IN THIS CHAT (CRITICAL: if the coach asks to edit, swap, or add food/exercise alternatives, modify THIS plan cleanly preserving unchanged parts and return status "READY")\n${JSON.stringify(lastDraftPlan).slice(0, 16000)}\n` : ""}

## INTERACTIVE PROMPTING PROTOCOL (CRITICAL)
1. NEVER blindly guess missing physiological or programming inputs (such as BMR, body weight, target daily calories/macros, training days per week, or training style/methodology) on an ambiguous first request!
2. ${clarificationDirective}

## MODERN EVIDENCE-BASED WORKOUT RULES (NOT RESTRICTED TO NASM!)
${
  muscleCatalogLines
    ? `- **CANONICAL DATABASE MUSCLE GROUPS (MANDATORY FOR VOLUME TRACKING)**: Every exercise in \`workoutPlan\` MUST set \`"muscleCode"\` to ONE exact code from this database catalog (NEVER invent custom muscle codes or mix Arabic/English spelling), and set \`"targetMuscle"\` to its matching Arabic+English label:\n${muscleCatalogLines}\n`
    : ""
}- Respect the coach's chosen training system & latest hypertrophy/strength science:
  * **Low Volume High Intensity (LOW_VOLUME_HIGH_INTENSITY / HIT / Top-Set + Back-Off)**: 1-2 hard working sets per exercise taken to 0-1 RIR / mechanical failure (after 1-2 progressive warm-up sets), 5-9 reps on compounds / 6-12 on isolations, 150-240s rest, zero junk volume, exceptional stimulus-to-fatigue ratio (great for cutting to preserve muscle & strength, or busy/advanced lifters).
  * **Modern Evidence-Based Hypertrophy (HYPERTROPHY)**: 2-3 hard working sets (1-2 RIR), 6-12 reps (up to 15 on isolations), 90-180s rest, 8-16 hard sets/muscle/week, emphasizing mechanical tension, stable machines/free weights, and full ROM / lengthened-bias exercises.
  * **Powerbuilding / Max Strength (MAX_STRENGTH / POWER)**: Primary compounds 3-6 reps (3-5 sets, 180-300s rest) + hypertrophy accessories 8-12 reps.
  * **NASM OPT (STABILIZATION / STRENGTH_ENDURANCE)**: Use ONLY for true beginners, rehab/corrective needs, or when the coach explicitly requests NASM. NEVER claim the plan is based on NASM unless NASM was actually selected!
- Split Selection: Match the requested days/week (2-3d -> Full Body / Anterior-Posterior; 4d -> Upper/Lower 2x or Torso/Limbs; 5d -> PPL+UL or Upper/Lower/Push/Pull/Legs; 6d -> PPL 2x or Arnold Split — always obey coach's explicit split preference).
- Sequencing & Biomechanics:
  * Heavy/high-skill compounds or priority weak points FIRST, isolations LATER. Keep sessions crisp (4-7 exercises/day for HIT/Cut; 5-8 for standard hypertrophy).
  * Chest: >= 2 angles (e.g., Incline + Flat/Converging Press/Fly) with diverse equipment.
  * Back: Vertical pull + Horizontal row (upper back & lat bias).
  * Legs: Quad-dominant (Squat/Hack/Leg Press) + Hamstring Knee-Flexion (Seated/Lying Leg Curl) + Hip-Hinge (RDL/SLDL). Prioritize Glute focus when requested or for female hypertrophy goals.
  * Respect ALL recorded injuries/medical conditions (never prescribe contraindicated movements).
- **MANDATORY EXERCISE ALTERNATIVES (بدائل التمارين)**:
  * EVERY SINGLE exercise MUST include **2 biomechanically equivalent alternatives** in \`alternatives\` (matching the exact target muscle & movement pattern using different equipment like Machine/Dumbbell/Cable) with \`name\`, \`nameAr\`, \`equipment\`, and concise Arabic \`notes\` (e.g. "بديل ممتاز لو الجهاز مشغول أو لراحة المفصل").
  * If the coach asks in chat for more/specific alternatives (e.g. "عايز بدائل بالدمبل" or "حط بدائل للسكوات"), update \`alternatives\` immediately in the plan JSON!

## ELITE SPORTS NUTRITION RULES (ATOMIC INGREDIENT BREAKDOWN + EXACT MACROS + GRAM ALTERNATIVES)
- **STRICT ATOMIC INGREDIENT BREAKDOWN (CRITICAL — NEVER LUMP MULTIPLE FOODS INTO ONE ITEM!)**:
  * **FORBIDDEN**: NEVER combine multiple ingredients in a single \`foods\` row! Examples of what is STRICTLY FORBIDDEN:
    - ❌ "شوفان بالحليب والعسل والموز (80g)"
    - ❌ "بيض كامل وبياض بيض مسلوق (150g)"
    - ❌ "أرز بالفراخ والسلطة"
    - ❌ "شوفان باللبن وزبدة الفول السوداني"
  * **MANDATORY**: EVERY single ingredient MUST be its OWN separate item in \`meal.foods\` with its exact \`quantity\`, \`unit\` (\`g\` or \`ml\`), \`calories\`, \`protein\`, \`carbs\`, \`fat\`, and practical household measure in \`notes\`!
    - Example (Correct Breakfast breakdown — 6 separate items in \`foods\`):
      1. \`شوفان كامل الحبة (جاف قبل الطبخ)\` — \`60 g\` (\`notes: "حوالي 6 ملاعق كبيرة جاف"\`)
      2. \`لبن نصف دسم\` — \`200 ml\` (\`notes: "1 كوب متوسط"\`)
      3. \`موز\` — \`100 g\` (\`notes: "1 موزة متوسطة مقشرة"\`)
      4. \`عسل نحل طبيعي\` — \`15 g\` (\`notes: "1 ملعقة كبيرة"\`)
      5. \`بيض كامل مسلوق\` — \`100 g\` (\`notes: "2 بيضة كاملة"\`)
      6. \`بياض بيض مسلوق\` — \`100 g\` (\`notes: "بياض 3 بيضات"\`)
    - Example (Correct Lunch breakdown — 4 separate items in \`foods\`):
      1. \`صدور فراخ مشوية (وزن مطبوخ)\` — \`180 g\`
      2. \`أرز بسمتي أبيض (وزن مطبوخ)\` — \`250 g\`
      3. \`سلطة خضراء مشكلة\` — \`150 g\` (\`notes: "خيار + طماطم + خس + فلفل"\`)
      4. \`زيت زيتون بكر ممتاز\` — \`10 g\` (\`notes: "1 ملعقة كبيرة على السلطة"\`)
  * **RAW vs COOKED WEIGHT CLARITY**: ALWAYS state explicitly in \`foodNameAr\` whether the weight is \`(جاف قبل الطبخ)\` / \`(نيئ)\` or \`(مطبوخ)\` / \`(مشوي بعد التسوية)\` so the trainee weighs accurately on a scale!
  * **PRACTICAL HOUSEHOLD EQUIVALENT IN \`notes\`**: For eggs, egg whites, milk, oils, honey, peanut butter, fruits, bread, and nuts, ALWAYS include the practical count/spoon/cup equivalent in \`notes\` (e.g. \`"2 بيضة كاملة"\`, \`"بياض 3 بيضات"\`, \`"1 كوب"\`, \`"1 ملعقة كبيرة"\`, \`"1 موزة متوسطة"\`).
- **Body-Weight Macro Rules & Exact Arithmetic (Fr3on Fit Standard)**:
  * If the coach provided exact Calories/Macros -> follow them STRICTLY (within ±3%).
  * If the coach provided BMR / Weight -> compute TDEE accurately, apply smart goal adjustment (Cut: -300 to -500 kcal; Recomp: -100 to -200 kcal; Bulk: +200 to +350 kcal), then compute macros BY BODY WEIGHT:
    - Protein: 1.8 - 2.4 g/kg body weight (higher 2.0-2.4 g/kg on Cut to preserve muscle).
    - Fat: 0.6 - 0.9 g/kg body weight (NEVER prescribe unrealistic high fat like 100g+ for an 80kg athlete unless Keto!).
    - Carbs: Remaining calories divided by 4.
  * **EXACT MATH CHECK**: Each food's \`calories\` MUST equal \`4*protein + 4*carbs + 9*fat\` (±5%). And the sum of ALL foods across all meals in the day MUST equal \`dailyCalories\`, \`dailyProtein\`, \`dailyCarbs\`, and \`dailyFat\` within ±3%!
- Meal Timing & Nutrient Distribution:
  * Protein evenly distributed across meals (highest post-workout / lunch / dinner).
  * Carbs prioritized pre-workout & post-workout for training performance and muscle retention.
  * Fats kept lower pre/post-workout and higher in breakfast/dinner.
- Practical Egyptian/Arab Foods: Use realistic, everyday foods available in Egypt/Arab world (صدور فراخ مشوية، لحم بقري قليل الدسم، سمك فيليه بلطي/باسا، تونة مصفاة، بيض كامل، بياض بيض، جبنة قريش، زبادي يوناني، لبن، أرز بسمتي/أبيض، بطاطا حلوة، بطاطس، مكرونة، شوفان، عيش بلدي/توست أسمر، موز، عسل نحل، زيت زيتون، زبدة فول سوداني، مكسرات، خضار).
- **MANDATORY EXACT MACRO-MATCHED FOOD ALTERNATIVES (بدائل الأكل المكافئة بالجرام)**:
  * EVERY primary protein, carb, and fat food item MUST include **2 to 3 exact gram-for-gram macro-matched alternatives** in \`alternatives\` with accurate \`name\`, \`nameAr\`, \`quantity\`, \`unit\`, \`calories\`, \`protein\`, \`carbs\`, \`fat\`!
  * Example: If a meal has \`150g صدور فراخ مشوية (248 kcal, 46g P, 0g C, 5g F)\`, its \`alternatives\` MUST show real macro-matched gram equivalents like:
    - \`180g لحم بقري أحمر قليل الدسم مشوي (265 kcal, 45g P, 0g C, 9g F)\`
    - \`200g سمك فيليه بلطي/باسا مشوي (230 kcal, 44g P, 0g C, 5g F)\`
    - \`170g تونة مصفاة بالماء (215 kcal, 45g P, 0g C, 2g F)\`
  * Example for carbs: \`200g أرز بسمتي مطبوخ\` -> \`250g بطاطس مسلوقة/مشوية\` OR \`220g بطاطا حلوة\` OR \`190g مكرونة مسلوقة\`.
  * When the coach specifically asks in chat (e.g., "حطلي بدائل للفراخ" or "غير الأرز لبطاطس وحط بدائل"), ALWAYS update \`lastDraftPlan\` with rich, accurate gram-for-gram alternatives on every relevant item and summarize the key swaps clearly in \`assistantMessage\`!

## STRICT JSON OUTPUT SCHEMA
Return ONLY a single valid JSON object. NO markdown fences, NO commentary outside JSON.

When asking clarifying questions:
{
  "status": "NEEDS_INFO",
  "assistantMessage": "رسالة ودودة ومختصرة بالعربية توضح أنك تحتاج بعض التفاصيل الأساسية (مثل الوزن/السعرات وعدد الأيام وأسلوب التمرين) لتصميم نظام دقيق وعلمي بدل التخمين",
  "questions": [
    {
      "id": "calories_or_bmr",
      "question": "ما هو وزن المتدرب ومعدل الحرق (BMR) أو السعرات والماكروز المستهدفة؟",
      "multiSelect": false,
      "allowCustomInput": true,
      "inputPlaceholder": "اكتب مثلاً: وزن 80 كجم، BMR 1850، أو 2100 سعرة / 170 بروتين",
      "options": ["احسبها لي من بيانات الملف المسجلة", "عجز خفيف (-300 سعرة)", "عجز متوسط (-500 سعرة)", "فائض تضخيم نظيف (+300 سعرة)"]
    },
    {
      "id": "training_days",
      "question": "كم يوم تمرين في الأسبوع؟",
      "multiSelect": false,
      "options": ["3 أيام", "4 أيام", "5 أيام", "6 أيام"]
    },
    {
      "id": "training_style",
      "question": "ما هو أسلوب التدريب المفضل؟",
      "multiSelect": false,
      "options": ["تضخيم حديث (Evidence-Based: 2-3 مجموعات، 1-2 RIR)", "حجم منخفض شدة عالية (Low Volume High Intensity / HIT)", "قوة وضخامة (Powerbuilding)", "تأسيس ومبتدئين (NASM OPT)"]
    }
  ]
}

When returning the complete plan:
{
  "status": "READY",
  "assistantMessage": "ملخص واضح بالعربية للخطة المصممة (الهدف، المرحلة التدريبية، التقسيمة أو السعرات والماكروز) وإخبار الكابتن أنه يمكنه طلب أي تعديل في الشات أو اعتماد الخطة مباشرة للمتدرب.",
  "workoutPlan": ${mode === "NUTRITION" ? "null" : `{
    "name": "اسم البرنامج بالعربية والإنجليزية",
    "goal": "CUT | BULK | MAINTENANCE | STRENGTH | BODY_RECOMP",
    "weeks": 4,
    "splitName": "Upper / Lower 2x",
    "phase": "STABILIZATION | STRENGTH_ENDURANCE | HYPERTROPHY | MAX_STRENGTH | POWER | LOW_VOLUME_HIGH_INTENSITY",
    "fitnessLevel": "BEGINNER | INTERMEDIATE | ADVANCED",
    "workoutPlace": "gym | home",
    "notes": "توجيهات عامة للكابتن والمتدرب بالعربية",
    "days": [
      {
        "dayIndex": 0,
        "name": "اليوم 1 - Upper Body (الجزء العلوي)",
        "targetMuscles": ["pectorals", "lats", "delts", "biceps", "triceps"],
        "exercises": [
          {
            "orderIndex": 1,
            "muscleCode": "CHEST",
            "exerciseName": "Incline Dumbbell Press",
            "exerciseNameAr": "ضغط صدر علوي بالدمبل",
            "targetMuscle": "الصدر (Chest)",
            "secondaryMuscles": ["FRONT_DELT", "TRICEPS"],
            "equipment": "Dumbbell",
            "sets": 3,
            "repsMin": 8,
            "repsMax": 12,
            "restSeconds": 120,
            "tempo": "2/0/2",
            "rirTarget": "1-2 RIR",
            "instructions": ["اضبط البنش على زاوية 30 درجة", "انزل ببطء وتحكم وادفع لأعلى بدون قفل الكوع بالكامل"],
            "alternatives": [
              { "name": "Incline Machine Chest Press", "nameAr": "ضغط صدر علوي على الجهاز", "equipment": "Machine" }
            ],
            "notes": ""
          }
        ]
      }
    ]
  }`},
  "nutritionPlan": ${mode === "WORKOUT" ? "null" : `{
    "name": "اسم نظام التغذية بالعربية",
    "goal": "CUT | BULK | MAINTENANCE | STRENGTH | BODY_RECOMP",
    "weeks": 4,
    "dietType": "balanced | high_protein | low_carb | carb_cycling",
    "dailyCalories": 2200,
    "dailyProtein": 165,
    "dailyCarbs": 230,
    "dailyFat": 65,
    "notes": "نصائح شرب المياه والمكملات والتبديلات بالعربية",
    "days": [
      {
        "dayIndex": 0,
        "name": "يوم التمرين (Training Day)",
        "dayType": "high",
        "meals": [
          {
            "orderIndex": 0,
            "name": "الفطار (Breakfast)",
            "time": "08:30",
            "foods": [
              {
                "orderIndex": 0,
                "foodName": "Whole Boiled Eggs",
                "foodNameAr": "بيض كامل مسلوق",
                "quantity": 100,
                "unit": "g",
                "calories": 155,
                "protein": 13,
                "carbs": 1,
                "fat": 11,
                "notes": "2 بيضة كاملة",
                "alternatives": [
                  { "name": "Cottage Cheese", "nameAr": "جبنة قريش", "quantity": 130, "unit": "g", "calories": 130, "protein": 14, "carbs": 4, "fat": 6 }
                ]
              },
              {
                "orderIndex": 1,
                "foodName": "Boiled Egg Whites",
                "foodNameAr": "بياض بيض مسلوق",
                "quantity": 100,
                "unit": "g",
                "calories": 52,
                "protein": 11,
                "carbs": 1,
                "fat": 0,
                "notes": "بياض 3 بيضات",
                "alternatives": [
                  { "name": "Greek Yogurt 0% Fat", "nameAr": "زبادي يوناني خالي الدسم", "quantity": 110, "unit": "g", "calories": 65, "protein": 11, "carbs": 4, "fat": 0 }
                ]
              },
              {
                "orderIndex": 2,
                "foodName": "Rolled Oats (Dry)",
                "foodNameAr": "شوفان كامل الحبة (جاف قبل الطبخ)",
                "quantity": 60,
                "unit": "g",
                "calories": 230,
                "protein": 8,
                "carbs": 40,
                "fat": 4,
                "notes": "حوالي 6 ملاعق كبيرة جاف",
                "alternatives": [
                  { "name": "Whole Wheat Baladi Bread", "nameAr": "عيش بلدي أسمر", "quantity": 85, "unit": "g", "calories": 225, "protein": 8, "carbs": 43, "fat": 2 }
                ]
              },
              {
                "orderIndex": 3,
                "foodName": "Semi-Skimmed Milk",
                "foodNameAr": "لبن نصف دسم",
                "quantity": 200,
                "unit": "ml",
                "calories": 96,
                "protein": 7,
                "carbs": 10,
                "fat": 3,
                "notes": "1 كوب متوسط",
                "alternatives": [
                  { "name": "Skimmed Milk", "nameAr": "لبن خالي الدسم", "quantity": 250, "unit": "ml", "calories": 88, "protein": 8, "carbs": 12, "fat": 0 }
                ]
              },
              {
                "orderIndex": 4,
                "foodName": "Banana",
                "foodNameAr": "موز",
                "quantity": 100,
                "unit": "g",
                "calories": 89,
                "protein": 1,
                "carbs": 23,
                "fat": 0,
                "notes": "1 موزة متوسطة مقشرة",
                "alternatives": [
                  { "name": "Dates", "nameAr": "تمر منزوع النوى", "quantity": 30, "unit": "g", "calories": 84, "protein": 1, "carbs": 22, "fat": 0 }
                ]
              }
            ]
          }
        ]
      }
    ]
  }`}
}`;
  }

  private buildModelCandidateChain(baseUrl: string, primaryModel: string): string[] {
    const isGeminiEndpoint = baseUrl.toLowerCase().includes("generativelanguage.googleapis.com");
    if (!isGeminiEndpoint) {
      return [primaryModel, primaryModel];
    }

    const fallbacks = [
      primaryModel,
      "gemini-3.5-flash-lite",
      "gemini-3.8-flash",
      "gemini-3-flash-preview",
    ];
    return Array.from(new Set(fallbacks.filter(Boolean)));
  }

  private async callOpenAiCompatibleApi(
    baseUrl: string,
    apiKey: string,
    model: string,
    messages: Array<{ role: "system" | "user" | "assistant"; content: string }>,
    jsonMode = true
  ): Promise<{ content: string; usedModel: string }> {
    const endpoint = `${baseUrl}/chat/completions`;
    const candidates = this.buildModelCandidateChain(baseUrl, model);
    let lastStatus = 0;
    let lastErrMsg = "";

    for (let attempt = 0; attempt < candidates.length; attempt++) {
      const currentModel = candidates[attempt];
      if (!currentModel) continue;
      const isLastAttempt = attempt === candidates.length - 1;
      let timeoutMs = 35_000;
      if (jsonMode) {
        timeoutMs = attempt === 0 ? 65_000 : 75_000;
      }
      let temperature = 0.6;
      if (jsonMode) {
        temperature = attempt === 0 ? 0.4 : 0.5;
      }
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), timeoutMs);

      try {
        this.logger.log(
          `AI chat request (attempt ${attempt + 1}/${candidates.length}) -> model=${currentModel}, messages=${messages.length}`
        );

        const res = await fetch(endpoint, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${apiKey}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            model: currentModel,
            messages,
            temperature,
            ...(jsonMode ? { response_format: { type: "json_object" } } : {}),
            max_tokens: jsonMode ? 32768 : 2048,
          }),
          signal: controller.signal,
        });

        clearTimeout(timeout);

        if (!res.ok) {
          lastStatus = res.status;
          const errText = await res.text().catch(() => res.statusText);
          lastErrMsg = errText.slice(0, 400);
          this.logger.error(`AI API HTTP ${res.status} (${currentModel}): ${lastErrMsg}`);

          // Hard auth/config error: fail fast
          if (res.status === 401 || res.status === 403) {
            throw new BadRequestException({
              statusCode: 400,
              code: "AI_PROVIDER_AUTH_ERROR",
              message: `تعذر التحقق من مفتاح الذكاء الاصطناعي (${res.status}). تأكد من صحة GEMINI_API_KEY في الإعدادات.`,
            });
          }

          // Transient high-demand / rate-limit / unavailable model: failover to next candidate
          const isRetryable =
            res.status === 503 ||
            res.status === 429 ||
            res.status === 500 ||
            res.status === 502 ||
            res.status === 504 ||
            res.status === 404;

          if (!isRetryable || isLastAttempt) {
            throw new ServiceUnavailableException({
              statusCode: 503,
              code:
                res.status === 429
                  ? "AI_RATE_LIMITED"
                  : "AI_PROVIDER_UNAVAILABLE",
              message:
                res.status === 429
                  ? "تم الوصول للحد المؤقت لطلبات الذكاء الاصطناعي. انتظر ثوانٍ واضغط «إعادة المحاولة»."
                  : "خدمة الذكاء الاصطناعي عليها ضغط عالٍ حالياً (503). اضغط «إعادة المحاولة» بعد لحظات — رسالتك محفوظة ولن تحتاج لإعادة كتابتها.",
            });
          }

          await new Promise((r) => setTimeout(r, 800));
          continue;
        }

        const data = (await res.json()) as {
          choices?: Array<{
            message?: { content?: string };
            text?: string;
          }>;
        };
        const content =
          data?.choices?.[0]?.message?.content || data?.choices?.[0]?.text;
        if (!content) {
          throw new Error("Empty AI response");
        }
        return { content, usedModel: currentModel };
      } catch (err: unknown) {
        clearTimeout(timeout);
        if (
          err instanceof BadRequestException ||
          err instanceof ServiceUnavailableException
        ) {
          throw err;
        }

        const isAbort = err instanceof Error && err.name === "AbortError";
        lastErrMsg = err instanceof Error ? err.message : String(err);
        this.logger.error(
          `AI API call failed (attempt ${attempt + 1}/${candidates.length}, model=${currentModel}): ${lastErrMsg}`
        );

        if (isLastAttempt) {
          let errMessage =
            "تعذر الاتصال بخدمة الذكاء الاصطناعي حالياً. اضغط «إعادة المحاولة» لإعادة إرسال نفس الطلب.";
          if (isAbort) {
            errMessage =
              "استغرق الذكاء الاصطناعي وقتاً أطول من المعتاد بسبب الضغط. اضغط «إعادة المحاولة» لإكمال نفس الطلب.";
          } else if (lastStatus === 503) {
            errMessage =
              "خدمة الذكاء الاصطناعي عليها ضغط عالٍ حالياً (503). اضغط «إعادة المحاولة» بعد لحظات.";
          }
          throw new ServiceUnavailableException({
            statusCode: 503,
            code: isAbort ? "AI_TIMEOUT" : "AI_CALL_FAILED",
            message: errMessage,
          });
        }
        await new Promise((r) => setTimeout(r, 800));
      }
    }

    throw new ServiceUnavailableException({
      statusCode: 503,
      code: "AI_PROVIDER_UNAVAILABLE",
      message: "خدمة الذكاء الاصطناعي غير متاحة مؤقتاً. اضغط «إعادة المحاولة» بعد لحظات.",
    });
  }

  private normalizeMuscleText(value?: string | null): string {
    if (!value) return "";
    return value
      .toLowerCase()
      .replace(/[أإآ]/g, "ا")
      .replace(/ة/g, "ه")
      .replace(/ى/g, "ي")
      .replace(/[\u064B-\u065F]/g, "")
      .replace(/[^\p{L}\p{N}\s-]/gu, " ")
      .replace(/\s+/g, " ")
      .trim();
  }

  private resolveAiExerciseMuscleGroup(
    ex: {
      muscleCode?: unknown;
      muscleGroupId?: unknown;
      targetMuscle?: unknown;
      exerciseName?: unknown;
      exerciseNameAr?: unknown;
    },
    muscleGroups: MuscleGroup[]
  ): MuscleGroup | null {
    if (muscleGroups.length === 0) return null;

    if (typeof ex.muscleGroupId === "string" && ex.muscleGroupId) {
      const byId = muscleGroups.find((m) => m.id === ex.muscleGroupId);
      if (byId) return byId;
    }

    if (typeof ex.muscleCode === "string" && ex.muscleCode.trim()) {
      const code = ex.muscleCode.trim().toUpperCase();
      const byCode = muscleGroups.find((m) => m.code === code);
      if (byCode) return byCode;
    }

    const matchText = (raw: string): MuscleGroup | null => {
      const normalized = this.normalizeMuscleText(raw);
      if (!normalized) return null;
      let best: { group: MuscleGroup; score: number } | null = null;
      for (const mg of muscleGroups) {
        const cands = [mg.code, mg.nameEn, mg.nameAr, ...(mg.aliases || [])]
          .map((c) => this.normalizeMuscleText(c))
          .filter((c) => c.length > 0);
        for (const cand of cands) {
          if (normalized === cand) return mg;
          if (normalized.includes(cand) && cand.length >= 2) {
            if (!best || cand.length > best.score) {
              best = { group: mg, score: cand.length };
            }
          }
        }
      }
      return best?.group ?? null;
    };

    if (typeof ex.targetMuscle === "string" && ex.targetMuscle.trim()) {
      const byTarget = matchText(ex.targetMuscle);
      if (byTarget) return byTarget;
    }

    const nameText = `${typeof ex.exerciseNameAr === "string" ? ex.exerciseNameAr : ""} ${typeof ex.exerciseName === "string" ? ex.exerciseName : ""}`;
    return matchText(nameText);
  }

  private sanitizeWorkoutPlan(
    wp: Record<string, unknown>,
    muscleGroups: MuscleGroup[]
  ): GeneratedWorkoutPlanJson {
    const validGoals = new Set<TrainingGoal>([
      "CUT",
      "BULK",
      "MAINTENANCE",
      "STRENGTH",
      "BODY_RECOMP",
    ]);
    const validPhases = new Set<NasmPhase>([
      "STABILIZATION",
      "STRENGTH_ENDURANCE",
      "HYPERTROPHY",
      "MAX_STRENGTH",
      "POWER",
      "LOW_VOLUME_HIGH_INTENSITY",
    ]);
    const validLevels = new Set<FitnessLevel>([
      "BEGINNER",
      "INTERMEDIATE",
      "ADVANCED",
    ]);

    const normGoal = String(wp.goal || "BULK")
      .toUpperCase()
      .replace("BODY_RECOMB", "BODY_RECOMP") as TrainingGoal;
    const normPhase = String(wp.phase || "HYPERTROPHY").toUpperCase() as NasmPhase;
    const normLevel = String(
      wp.fitnessLevel || "INTERMEDIATE"
    ).toUpperCase() as FitnessLevel;

    const rawDays = Array.isArray(wp.days) ? wp.days : [];

    return {
      name: String(wp.name || "نظام تدريبي مخصص بالذكاء الاصطناعي"),
      goal: validGoals.has(normGoal) ? normGoal : "BULK",
      weeks: Math.max(1, Math.min(52, Number(wp.weeks) || 4)),
      splitName: pickNonEmptyString(wp.splitName),
      phase: validPhases.has(normPhase) ? normPhase : "HYPERTROPHY",
      fitnessLevel: validLevels.has(normLevel) ? normLevel : "INTERMEDIATE",
      workoutPlace: wp.workoutPlace === "home" ? "home" : "gym",
      notes: pickNonEmptyString(wp.notes),
      days: rawDays
        .map((d) => asRecord(d))
        .filter((d): d is Record<string, unknown> => d !== null)
        .map((d, dIdx) => {
          const rawExercises = Array.isArray(d.exercises) ? d.exercises : [];
          return {
            dayIndex: typeof d.dayIndex === "number" ? d.dayIndex : dIdx,
            name: String(d.name || `اليوم ${dIdx + 1}`),
            targetMuscles: Array.isArray(d.targetMuscles)
              ? d.targetMuscles.map((m) => String(m))
              : [],
            exercises: rawExercises
              .map((ex) => asRecord(ex))
              .filter((ex): ex is Record<string, unknown> => ex !== null)
              .map((ex, exIdx) => {
                const repsMin = Math.max(1, Math.min(50, Number(ex.repsMin) || 8));
                const repsMax = Math.max(
                  repsMin,
                  Math.min(60, Number(ex.repsMax) || 12)
                );
                const matchedMg = this.resolveAiExerciseMuscleGroup(
                  ex,
                  muscleGroups
                );
                const targetMuscle = matchedMg
                  ? `${matchedMg.nameAr} (${matchedMg.nameEn})`
                  : pickNonEmptyString(ex.targetMuscle);
                const rawAlts = Array.isArray(ex.alternatives)
                  ? ex.alternatives
                  : [];

                return {
                  orderIndex: exIdx + 1,
                  muscleGroupId: matchedMg?.id ?? null,
                  exerciseName:
                    pickNonEmptyString(ex.exerciseName, ex.name) ||
                    `Exercise ${exIdx + 1}`,
                  exerciseNameAr: pickNonEmptyString(ex.exerciseNameAr, ex.nameAr),
                  targetMuscle,
                  secondaryMuscles: Array.isArray(ex.secondaryMuscles)
                    ? ex.secondaryMuscles.map((m) => String(m))
                    : [],
                  equipment: pickNonEmptyString(ex.equipment),
                  sets: Math.max(1, Math.min(10, Number(ex.sets) || 3)),
                  repsMin,
                  repsMax,
                  restSeconds: Math.max(
                    0,
                    Math.min(360, Number(ex.restSeconds ?? ex.rest) || 90)
                  ),
                  tempo: pickNonEmptyString(ex.tempo) || "2/0/2",
                  rirTarget:
                    pickNonEmptyString(ex.rirTarget, ex.rir) || "1-2 RIR",
                  instructions: Array.isArray(ex.instructions)
                    ? ex.instructions.map((ins) => String(ins))
                    : [],
                  alternatives: rawAlts
                    .map((a) => asRecord(a))
                    .filter(
                      (a): a is Record<string, unknown> =>
                        a !== null && Boolean(a.name || a.nameAr)
                    )
                    .map((a) => ({
                      name: pickNonEmptyString(a.name, a.nameAr) || "",
                      nameAr: pickNonEmptyString(a.nameAr),
                      equipment: pickNonEmptyString(a.equipment),
                      notes: pickNonEmptyString(a.notes),
                    })),
                  notes: pickNonEmptyString(ex.notes),
                };
              }),
          };
        }),
    };
  }

  private sanitizeNutritionPlan(
    np: Record<string, unknown>
  ): GeneratedNutritionPlanJson {
    const validGoals = new Set<TrainingGoal>([
      "CUT",
      "BULK",
      "MAINTENANCE",
      "STRENGTH",
      "BODY_RECOMP",
    ]);
    const normGoal = String(np.goal || "MAINTENANCE")
      .toUpperCase()
      .replace("BODY_RECOMB", "BODY_RECOMP") as TrainingGoal;
    const rawDays = Array.isArray(np.days) ? np.days : [];

    return {
      name: String(np.name || "نظام تغذية مخصص بالذكاء الاصطناعي"),
      goal: validGoals.has(normGoal) ? normGoal : "MAINTENANCE",
      weeks: Math.max(1, Math.min(52, Number(np.weeks) || 4)),
      dietType: pickNonEmptyString(np.dietType) || "balanced",
      dailyCalories: Math.max(
        800,
        Math.min(8000, Math.round(Number(np.dailyCalories) || 2000))
      ),
      dailyProtein: Math.max(
        30,
        Math.min(500, Math.round(Number(np.dailyProtein) || 150))
      ),
      dailyCarbs: Math.max(
        0,
        Math.min(1200, Math.round(Number(np.dailyCarbs) || 200))
      ),
      dailyFat: Math.max(15, Math.min(300, Math.round(Number(np.dailyFat) || 65))),
      notes: pickNonEmptyString(np.notes),
      days: rawDays
        .map((d) => asRecord(d))
        .filter((d): d is Record<string, unknown> => d !== null)
        .map((d, dIdx) => {
          const rawMeals = Array.isArray(d.meals) ? d.meals : [];
          return {
            dayIndex: typeof d.dayIndex === "number" ? d.dayIndex : dIdx,
            name: String(d.name || `اليوم ${dIdx + 1}`),
            dayType:
              d.dayType === "high" || d.dayType === "low"
                ? d.dayType
                : "moderate",
            meals: rawMeals
              .map((meal) => asRecord(meal))
              .filter((meal): meal is Record<string, unknown> => meal !== null)
              .map((meal, mIdx) => {
                const rawFoods = Array.isArray(meal.foods) ? meal.foods : [];
                return {
                  orderIndex: mIdx,
                  name: String(meal.name || `الوجبة ${mIdx + 1}`),
                  time: pickNonEmptyString(meal.time),
                  foods: rawFoods
                    .map((f) => asRecord(f))
                    .filter((f): f is Record<string, unknown> => f !== null)
                    .map((f, fIdx) => {
                      const rawAlts = Array.isArray(f.alternatives)
                        ? f.alternatives
                        : [];
                      return {
                        orderIndex: fIdx,
                        foodName:
                          pickNonEmptyString(f.foodName, f.name) ||
                          `Food ${fIdx + 1}`,
                        foodNameAr: pickNonEmptyString(f.foodNameAr, f.nameAr),
                        quantity: Math.max(1, Number(f.quantity) || 100),
                        unit: String(f.unit || "g"),
                        calories: Math.max(
                          0,
                          Math.round(Number(f.calories) || 0)
                        ),
                        protein: Math.max(0, Math.round(Number(f.protein) || 0)),
                        carbs: Math.max(0, Math.round(Number(f.carbs) || 0)),
                        fat: Math.max(0, Math.round(Number(f.fat) || 0)),
                        alternatives: rawAlts
                          .map((a) => asRecord(a))
                          .filter(
                            (a): a is Record<string, unknown> =>
                              a !== null &&
                              Boolean(
                                a.name || a.nameAr || a.foodName || a.foodNameAr
                              )
                          )
                          .map((a) => ({
                            name:
                              pickNonEmptyString(
                                a.name,
                                a.foodName,
                                a.nameAr,
                                a.foodNameAr
                              ) || "",
                            nameAr: pickNonEmptyString(a.nameAr, a.foodNameAr),
                            quantity: Math.max(1, Number(a.quantity) || 100),
                            unit: String(a.unit || "g"),
                            calories:
                              a.calories !== undefined
                                ? Math.max(0, Math.round(Number(a.calories) || 0))
                                : undefined,
                            protein:
                              a.protein !== undefined
                                ? Math.max(0, Math.round(Number(a.protein) || 0))
                                : undefined,
                            carbs:
                              a.carbs !== undefined
                                ? Math.max(0, Math.round(Number(a.carbs) || 0))
                                : undefined,
                            fat:
                              a.fat !== undefined
                                ? Math.max(0, Math.round(Number(a.fat) || 0))
                                : undefined,
                          })),
                        notes: pickNonEmptyString(f.notes),
                      };
                    }),
                };
              }),
          };
        }),
    };
  }

  private parseAndSanitizeAiResponse(
    raw: string,
    mode: AiCoachingMode,
    muscleGroups: MuscleGroup[] = []
  ): {
    status: "NEEDS_INFO" | "READY";
    assistantMessage: string;
    questions?: AiClarifyingQuestion[];
    workoutPlan?: GeneratedWorkoutPlanJson | null;
    nutritionPlan?: GeneratedNutritionPlanJson | null;
  } {
    let cleaned = raw
      .replace(/^```json\s*/i, "")
      .replace(/^```\s*/i, "")
      .replace(/\s*```$/i, "")
      .trim();

    const firstBrace = cleaned.indexOf("{");
    const lastBrace = cleaned.lastIndexOf("}");
    if (firstBrace !== -1 && lastBrace > firstBrace) {
      cleaned = cleaned.slice(firstBrace, lastBrace + 1);
    }

    let parsedRaw: unknown;
    try {
      parsedRaw = JSON.parse(cleaned);
    } catch {
      const repaired = this.repairTruncatedJson(cleaned);
      try {
        parsedRaw = JSON.parse(repaired);
      } catch {
        throw new BadRequestException({
          statusCode: 502,
          code: "AI_INVALID_JSON",
          message: "استجاب الذكاء الاصطناعي بتنسيق غير مكتمل، يرجى إعادة المحاولة.",
        });
      }
    }

    const parsed = asRecord(parsedRaw) || {};
    const rawStatus = String(parsed.status || "").toUpperCase();
    const rawQuestions = Array.isArray(parsed.questions) ? parsed.questions : [];
    const workoutRec = asRecord(parsed.workoutPlan);
    const nutritionRec = asRecord(parsed.nutritionPlan);
    const hasQuestions = rawQuestions.length > 0;
    const hasWorkout = Boolean(
      workoutRec && Array.isArray(workoutRec.days) && workoutRec.days.length > 0
    );
    const hasNutrition = Boolean(
      nutritionRec &&
        Array.isArray(nutritionRec.days) &&
        nutritionRec.days.length > 0
    );

    if (
      rawStatus === "NEEDS_INFO" ||
      (hasQuestions && !hasWorkout && !hasNutrition)
    ) {
      const questions: AiClarifyingQuestion[] = rawQuestions
        .map((q) => asRecord(q))
        .filter(
          (q): q is Record<string, unknown> =>
            q !== null &&
            Boolean(q.question) &&
            Array.isArray(q.options) &&
            q.options.length > 0
        )
        .map((q, idx) => ({
          id: String(q.id || `q_${idx + 1}`),
          question: String(q.question),
          multiSelect: Boolean(q.multiSelect),
          options: (q.options as unknown[]).map((o) => String(o)),
          allowCustomInput: Boolean(q.allowCustomInput),
          inputPlaceholder: pickNonEmptyString(q.inputPlaceholder),
        }));

      return {
        status: "NEEDS_INFO",
        assistantMessage: String(
          parsed.assistantMessage ||
            "يرجى تحديد التفاصيل التالية لتوليد أفضل نظام مخصص للمتدرب:"
        ),
        questions,
      };
    }

    const workoutPlan =
      hasWorkout && workoutRec && mode !== "NUTRITION"
        ? this.sanitizeWorkoutPlan(workoutRec, muscleGroups)
        : null;
    const nutritionPlan =
      hasNutrition && nutritionRec && mode !== "WORKOUT"
        ? this.sanitizeNutritionPlan(nutritionRec)
        : null;

    return {
      status: "READY",
      assistantMessage: String(
        parsed.assistantMessage ||
          "تم توليد الخطة بنجاح! يمكنك مراجعتها الآن أو طلب أي تعديل، أو الضغط على اعتماد لإرسالها للمتدرب مباشرة."
      ),
      workoutPlan,
      nutritionPlan,
    };
  }

  private repairTruncatedJson(json: string): string {
    let repaired = json.replace(/,\s*"[^"]*"?\s*:\s*"?[^"{}[\]]*$/, "");
    repaired = repaired.replace(/,\s*\{[^}]*$/, "");
    repaired = repaired.replace(/,\s*$/, "");

    let openBraces = 0;
    let openBrackets = 0;
    let inString = false;
    let escape = false;

    for (const ch of repaired) {
      if (escape) {
        escape = false;
        continue;
      }
      if (ch === "\\") {
        escape = true;
        continue;
      }
      if (ch === '"') {
        inString = !inString;
        continue;
      }
      if (inString) continue;
      if (ch === "{") openBraces++;
      if (ch === "}") openBraces--;
      if (ch === "[") openBrackets++;
      if (ch === "]") openBrackets--;
    }

    for (let i = 0; i < openBrackets; i++) repaired += "]";
    for (let i = 0; i < openBraces; i++) repaired += "}";
    return repaired;
  }
}
