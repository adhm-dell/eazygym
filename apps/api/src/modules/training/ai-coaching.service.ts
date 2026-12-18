import {
  Injectable,
  Logger,
  BadRequestException,
  ServiceUnavailableException,
} from "@nestjs/common";
import { PrismaService } from "../../prisma/prisma.service";
import { ENV } from "../../config/env";
import type {
  AiChatRequestDto,
  AiChatResponse,
  AiClarifyingQuestion,
  GeneratedWorkoutPlanJson,
  GeneratedNutritionPlanJson,
} from "@gym/contracts";

interface StoredChatMessage {
  role: "user" | "assistant";
  content: string;
  questions?: AiClarifyingQuestion[];
  workoutPlan?: GeneratedWorkoutPlanJson | null;
  nutritionPlan?: GeneratedNutritionPlanJson | null;
  timestamp: string;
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
      const msgs = Array.isArray(s.messages) ? (s.messages as any[]) : [];
      const draft = (s.lastDraftPlan || {}) as any;
      const workoutPlanName =
        draft?.workoutPlan?.name ||
        [...msgs].reverse().find((m) => m?.workoutPlan?.name)?.workoutPlan?.name ||
        null;
      const nutritionPlanName =
        draft?.nutritionPlan?.name ||
        [...msgs].reverse().find((m) => m?.nutritionPlan?.name)?.nutritionPlan?.name ||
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
    const mode = dto.mode || (session?.mode as any) || "WORKOUT";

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
        const latestInbody = member.assessments[0]?.metrics as any;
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
    const history: StoredChatMessage[] = Array.isArray(session?.messages)
      ? ([...(session!.messages as any[])] as StoredChatMessage[])
      : [];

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

    let aiResult: {
      status: "NEEDS_INFO" | "READY";
      assistantMessage: string;
      questions?: AiClarifyingQuestion[];
      workoutPlan?: GeneratedWorkoutPlanJson | null;
      nutritionPlan?: GeneratedNutritionPlanJson | null;
      provider: string;
    };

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

    // 5. Call AI API with modern evidence-based coaching rules + interactive chat protocol
    const systemPrompt = this.buildSystemPrompt(
      mode,
      traineeContextText,
      session?.lastDraftPlan as any,
      Boolean(dto.forceGenerate),
      missingDetails,
      mustAskClarifying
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

    const parsed = this.parseAndSanitizeAiResponse(rawContent, mode);
    aiResult = {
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

    const nextDraft =
      aiResult.status === "READY"
        ? {
            workoutPlan: aiResult.workoutPlan ?? (session?.lastDraftPlan as any)?.workoutPlan ?? null,
            nutritionPlan:
              aiResult.nutritionPlan ?? (session?.lastDraftPlan as any)?.nutritionPlan ?? null,
          }
        : session?.lastDraftPlan ?? null;

    const title =
      session?.title ||
      aiResult.workoutPlan?.name ||
      aiResult.nutritionPlan?.name ||
      formattedUserMsg.slice(0, 60);

    if (session) {
      session = await this.prisma.aiCoachingSession.update({
        where: { id: session.id },
        data: {
          mode,
          memberId: targetMemberId,
          title,
          messages: history as any,
          lastDraftPlan: nextDraft as any,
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
          messages: history as any,
          lastDraftPlan: nextDraft as any,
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
    mode: "WORKOUT" | "NUTRITION" | "BOTH",
    traineeContext: string,
    lastDraftPlan: any,
    forceGenerate: boolean,
    missingDetails: string[] = [],
    mustAskClarifying = false
  ): string {
    const modeLabel =
      mode === "WORKOUT"
        ? "Workout Plan ONLY (نظام تدريبي فقط)"
        : mode === "NUTRITION"
        ? "Nutrition Plan ONLY (نظام تغذية فقط)"
        : "BOTH Workout Plan AND Nutrition Plan (نظام تدريبي + نظام تغذية شامل)";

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
2. ${
      forceGenerate
        ? 'FORCE GENERATE IS ON: Do NOT ask more questions. Use evidence-based defaults for any missing fields (and clearly state your assumptions in assistantMessage) and return status "READY" with the complete plan JSON right now.'
        : mustAskClarifying
        ? `MANDATORY CLARIFICATION STEP: Critical details are MISSING from both the database and the coach's prompt:\n${missingDetails.map((d, i) => `   ${i + 1}. ${d}`).join("\n")}\nYou MUST return status "NEEDS_INFO" RIGHT NOW (do NOT output workoutPlan or nutritionPlan yet). Ask 2 to 5 concise, high-value Arabic clarifying questions covering those missing points:\n- EVERY question MUST have 3-5 quick clickable Arabic options.\n- For questions involving numbers or custom preferences (like BMR / Weight / Target Calories & Macros, or disliked foods / special requests), set "allowCustomInput": true and provide a clear Arabic "inputPlaceholder" (e.g., "مثلاً: وزن 80 كجم، BMR 1850، أو 2100 سعرة / 170 بروتين") so the coach can either type exact numbers or tap a quick option.\n- For training style/methodology, ALWAYS include modern options such as "تضخيم حديث (Evidence-Based: 2-3 مجموعات، 1-2 RIR)" and "حجم منخفض شدة عالية (Low Volume High Intensity / HIT: 1-2 مجموعة للفشل)" alongside Powerbuilding / NASM.`
        : 'If key details are still unclear and no draft plan exists yet, return status "NEEDS_INFO" with short Arabic clarifying questions (with clickable options + allowCustomInput where numeric/custom). Otherwise, once the coach has answered your questions OR already provided sufficient details OR is requesting edits/alternatives to an existing draft plan, IMMEDIATELY return status "READY" with the complete, scientifically sound JSON plan.'
    }

## MODERN EVIDENCE-BASED WORKOUT RULES (NOT RESTRICTED TO NASM!)
- Respect the coach's chosen training system & latest hypertrophy/strength science:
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

## ELITE SPORTS NUTRITION RULES (BODY-WEIGHT BASED + EXACT GRAM-FOR-GRAM ALTERNATIVES)
- **Body-Weight Macro Rules (Fr3on Fit Standard)**:
  * If the coach provided exact Calories/Macros -> follow them STRICTLY (within ±3%).
  * If the coach provided BMR / Weight -> compute TDEE accurately, apply smart goal adjustment (Cut: -300 to -500 kcal; Recomp: -100 to -200 kcal; Bulk: +200 to +350 kcal), then compute macros BY BODY WEIGHT:
    - Protein: 1.8 - 2.4 g/kg body weight (higher 2.0-2.4 g/kg on Cut to preserve muscle).
    - Fat: 0.6 - 0.9 g/kg body weight (NEVER prescribe unrealistic high fat like 100g+ for an 80kg athlete unless Keto!).
    - Carbs: Remaining calories divided by 4.
- Meal Timing & Nutrient Distribution:
  * Protein evenly distributed across meals (highest post-workout / lunch / dinner).
  * Carbs prioritized pre-workout & post-workout for training performance and muscle retention.
  * Fats kept lower pre/post-workout and higher in breakfast/dinner.
- Practical Egyptian/Arab Foods: Use realistic, everyday foods available in Egypt/Arab world (صدور فراخ مشوية، لحم بقري قليل الدسم، سمك فيليه بلطي/باسا، تونة مصفاة، بيض، جبنة قريش، زبادي يوناني، أرز بسمتي/أبيض، بطاطا حلوة، بطاطس، مكرونة، شوفان، عيش بلدي/توست أسمر، زيت زيتون، مكسرات، أفوكادو، خضار، فاكهة) with accurate cooked/raw weight clarity and realistic macros summing within ±5% of daily targets.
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
            "exerciseName": "Incline Dumbbell Press",
            "exerciseNameAr": "ضغط صدر علوي بالدمبل",
            "targetMuscle": "الصدر العلوي (Upper Chest)",
            "secondaryMuscles": ["الكتف الأمامي", "الترايسبس"],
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
                "foodName": "Whole Eggs",
                "foodNameAr": "بيض مسلوق كامل",
                "quantity": 150,
                "unit": "g",
                "calories": 232,
                "protein": 19,
                "carbs": 1,
                "fat": 16,
                "alternatives": [
                  { "name": "Cottage Cheese", "nameAr": "جبنة قريش", "quantity": 180, "unit": "g", "calories": 180, "protein": 20, "carbs": 5, "fat": 8 }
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
      "gemini-2.5-flash",
      "gemini-2.5-flash-lite",
      "gemini-2.0-flash",
    ];
    return Array.from(new Set(fallbacks.filter(Boolean)));
  }

  private async callOpenAiCompatibleApi(
    baseUrl: string,
    apiKey: string,
    model: string,
    messages: Array<{ role: "system" | "user" | "assistant"; content: string }>
  ): Promise<{ content: string; usedModel: string }> {
    const endpoint = `${baseUrl}/chat/completions`;
    const candidates = this.buildModelCandidateChain(baseUrl, model);
    let lastStatus = 0;
    let lastErrMsg = "";

    for (let attempt = 0; attempt < candidates.length; attempt++) {
      const currentModel = candidates[attempt]!;
      const isLastAttempt = attempt === candidates.length - 1;
      const timeoutMs = isLastAttempt ? 45_000 : 22_000;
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
            temperature: attempt === 0 ? 0.4 : 0.5,
            response_format: { type: "json_object" },
            max_tokens: 32768,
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

        const data: any = await res.json();
        const content = data?.choices?.[0]?.message?.content || data?.choices?.[0]?.text;
        if (!content) {
          throw new Error("Empty AI response");
        }
        return { content, usedModel: currentModel };
      } catch (err: any) {
        clearTimeout(timeout);
        if (
          err instanceof BadRequestException ||
          err instanceof ServiceUnavailableException
        ) {
          throw err;
        }

        const isAbort = err?.name === "AbortError";
        lastErrMsg = err?.message || String(err);
        this.logger.error(
          `AI API call failed (attempt ${attempt + 1}/${candidates.length}, model=${currentModel}): ${lastErrMsg}`
        );

        if (isLastAttempt) {
          throw new ServiceUnavailableException({
            statusCode: 503,
            code: isAbort ? "AI_TIMEOUT" : "AI_CALL_FAILED",
            message: isAbort
              ? "استغرق الذكاء الاصطناعي وقتاً أطول من المعتاد بسبب الضغط. اضغط «إعادة المحاولة» لإكمال نفس الطلب."
              : lastStatus === 503
              ? "خدمة الذكاء الاصطناعي عليها ضغط عالٍ حالياً (503). اضغط «إعادة المحاولة» بعد لحظات."
              : "تعذر الاتصال بخدمة الذكاء الاصطناعي حالياً. اضغط «إعادة المحاولة» لإعادة إرسال نفس الطلب.",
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

  private parseAndSanitizeAiResponse(
    raw: string,
    mode: "WORKOUT" | "NUTRITION" | "BOTH"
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

    let parsed: any;
    try {
      parsed = JSON.parse(cleaned);
    } catch {
      const repaired = this.repairTruncatedJson(cleaned);
      try {
        parsed = JSON.parse(repaired);
      } catch {
        throw new BadRequestException({
          statusCode: 502,
          code: "AI_INVALID_JSON",
          message: "استجاب الذكاء الاصطناعي بتنسيق غير مكتمل، يرجى إعادة المحاولة.",
        });
      }
    }

    const rawStatus = String(parsed.status || "").toUpperCase();
    const hasQuestions = Array.isArray(parsed.questions) && parsed.questions.length > 0;
    const hasWorkout = parsed.workoutPlan && Array.isArray(parsed.workoutPlan.days) && parsed.workoutPlan.days.length > 0;
    const hasNutrition = parsed.nutritionPlan && Array.isArray(parsed.nutritionPlan.days) && parsed.nutritionPlan.days.length > 0;

    if (rawStatus === "NEEDS_INFO" || (hasQuestions && !hasWorkout && !hasNutrition)) {
      const questions: AiClarifyingQuestion[] = (parsed.questions || [])
        .filter((q: any) => q && q.question && Array.isArray(q.options) && q.options.length > 0)
        .map((q: any, idx: number) => ({
          id: String(q.id || `q_${idx + 1}`),
          question: String(q.question),
          multiSelect: Boolean(q.multiSelect),
          options: q.options.map((o: any) => String(o)),
          allowCustomInput: Boolean(q.allowCustomInput),
          inputPlaceholder: q.inputPlaceholder ? String(q.inputPlaceholder) : undefined,
        }));

      return {
        status: "NEEDS_INFO",
        assistantMessage:
          String(parsed.assistantMessage || "يرجى تحديد التفاصيل التالية لتوليد أفضل نظام مخصص للمتدرب:"),
        questions,
      };
    }

    const validGoals = new Set(["CUT", "BULK", "MAINTENANCE", "STRENGTH", "BODY_RECOMP"]);
    const validPhases = new Set([
      "STABILIZATION",
      "STRENGTH_ENDURANCE",
      "HYPERTROPHY",
      "MAX_STRENGTH",
      "POWER",
      "LOW_VOLUME_HIGH_INTENSITY",
    ]);
    const validLevels = new Set(["BEGINNER", "INTERMEDIATE", "ADVANCED"]);

    let workoutPlan: GeneratedWorkoutPlanJson | null = null;
    if (hasWorkout && mode !== "NUTRITION") {
      const wp = parsed.workoutPlan;
      const normGoal = String(wp.goal || "BULK").toUpperCase().replace("BODY_RECOMB", "BODY_RECOMP");
      const normPhase = String(wp.phase || "HYPERTROPHY").toUpperCase();
      const normLevel = String(wp.fitnessLevel || "INTERMEDIATE").toUpperCase();

      workoutPlan = {
        name: String(wp.name || "نظام تدريبي مخصص بالذكاء الاصطناعي"),
        goal: (validGoals.has(normGoal) ? normGoal : "BULK") as any,
        weeks: Math.max(1, Math.min(52, Number(wp.weeks) || 4)),
        splitName: wp.splitName ? String(wp.splitName) : undefined,
        phase: (validPhases.has(normPhase) ? normPhase : "HYPERTROPHY") as any,
        fitnessLevel: (validLevels.has(normLevel) ? normLevel : "INTERMEDIATE") as any,
        workoutPlace: wp.workoutPlace === "home" ? "home" : "gym",
        notes: wp.notes ? String(wp.notes) : undefined,
        days: wp.days.map((d: any, dIdx: number) => ({
          dayIndex: typeof d.dayIndex === "number" ? d.dayIndex : dIdx,
          name: String(d.name || `اليوم ${dIdx + 1}`),
          targetMuscles: Array.isArray(d.targetMuscles)
            ? d.targetMuscles.map((m: any) => String(m))
            : [],
          exercises: Array.isArray(d.exercises)
            ? d.exercises.map((ex: any, exIdx: number) => {
                const repsMin = Math.max(1, Math.min(50, Number(ex.repsMin) || 8));
                const repsMax = Math.max(repsMin, Math.min(60, Number(ex.repsMax) || 12));
                return {
                  orderIndex: exIdx + 1,
                  exerciseName: String(ex.exerciseName || ex.name || `Exercise ${exIdx + 1}`),
                  exerciseNameAr: ex.exerciseNameAr
                    ? String(ex.exerciseNameAr)
                    : ex.nameAr
                    ? String(ex.nameAr)
                    : undefined,
                  targetMuscle: ex.targetMuscle ? String(ex.targetMuscle) : undefined,
                  secondaryMuscles: Array.isArray(ex.secondaryMuscles)
                    ? ex.secondaryMuscles.map((m: any) => String(m))
                    : [],
                  equipment: ex.equipment ? String(ex.equipment) : undefined,
                  sets: Math.max(1, Math.min(10, Number(ex.sets) || 3)),
                  repsMin,
                  repsMax,
                  restSeconds: Math.max(0, Math.min(360, Number(ex.restSeconds ?? ex.rest) || 90)),
                  tempo: ex.tempo ? String(ex.tempo) : "2/0/2",
                  rirTarget: ex.rirTarget ? String(ex.rirTarget) : ex.rir ? String(ex.rir) : "1-2 RIR",
                  instructions: Array.isArray(ex.instructions)
                    ? ex.instructions.map((ins: any) => String(ins))
                    : [],
                  alternatives: Array.isArray(ex.alternatives)
                    ? ex.alternatives
                        .filter((a: any) => a && (a.name || a.nameAr))
                        .map((a: any) => ({
                          name: String(a.name || a.nameAr),
                          nameAr: a.nameAr ? String(a.nameAr) : undefined,
                          equipment: a.equipment ? String(a.equipment) : undefined,
                          notes: a.notes ? String(a.notes) : undefined,
                        }))
                    : [],
                  notes: ex.notes ? String(ex.notes) : undefined,
                };
              })
            : [],
        })),
      };
    }

    let nutritionPlan: GeneratedNutritionPlanJson | null = null;
    if (hasNutrition && mode !== "WORKOUT") {
      const np = parsed.nutritionPlan;
      const normGoal = String(np.goal || "MAINTENANCE").toUpperCase().replace("BODY_RECOMB", "BODY_RECOMP");

      nutritionPlan = {
        name: String(np.name || "نظام تغذية مخصص بالذكاء الاصطناعي"),
        goal: (validGoals.has(normGoal) ? normGoal : "MAINTENANCE") as any,
        weeks: Math.max(1, Math.min(52, Number(np.weeks) || 4)),
        dietType: np.dietType ? String(np.dietType) : "balanced",
        dailyCalories: Math.max(800, Math.min(8000, Math.round(Number(np.dailyCalories) || 2000))),
        dailyProtein: Math.max(30, Math.min(500, Math.round(Number(np.dailyProtein) || 150))),
        dailyCarbs: Math.max(0, Math.min(1200, Math.round(Number(np.dailyCarbs) || 200))),
        dailyFat: Math.max(15, Math.min(300, Math.round(Number(np.dailyFat) || 65))),
        notes: np.notes ? String(np.notes) : undefined,
        days: np.days.map((d: any, dIdx: number) => ({
          dayIndex: typeof d.dayIndex === "number" ? d.dayIndex : dIdx,
          name: String(d.name || `اليوم ${dIdx + 1}`),
          dayType: d.dayType === "high" || d.dayType === "low" ? d.dayType : "moderate",
          meals: Array.isArray(d.meals)
            ? d.meals.map((meal: any, mIdx: number) => ({
                orderIndex: mIdx,
                name: String(meal.name || `الوجبة ${mIdx + 1}`),
                time: meal.time ? String(meal.time) : undefined,
                foods: Array.isArray(meal.foods)
                  ? meal.foods.map((f: any, fIdx: number) => ({
                      orderIndex: fIdx,
                      foodName: String(f.foodName || f.name || `Food ${fIdx + 1}`),
                      foodNameAr: f.foodNameAr
                        ? String(f.foodNameAr)
                        : f.nameAr
                        ? String(f.nameAr)
                        : undefined,
                      quantity: Math.max(1, Number(f.quantity) || 100),
                      unit: String(f.unit || "g"),
                      calories: Math.max(0, Math.round(Number(f.calories) || 0)),
                      protein: Math.max(0, Math.round(Number(f.protein) || 0)),
                      carbs: Math.max(0, Math.round(Number(f.carbs) || 0)),
                      fat: Math.max(0, Math.round(Number(f.fat) || 0)),
                      alternatives: Array.isArray(f.alternatives)
                        ? f.alternatives
                            .filter((a: any) => a && (a.name || a.nameAr || a.foodName || a.foodNameAr))
                            .map((a: any) => ({
                              name: String(a.name || a.foodName || a.nameAr || a.foodNameAr),
                              nameAr: a.nameAr
                                ? String(a.nameAr)
                                : a.foodNameAr
                                ? String(a.foodNameAr)
                                : undefined,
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
                            }))
                        : [],
                      notes: f.notes ? String(f.notes) : undefined,
                    }))
                  : [],
              }))
            : [],
        })),
      };
    }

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
