import { Injectable, Logger, BadRequestException } from "@nestjs/common";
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

    // 4. Call AI API with Fr3on Fit domain rules + interactive chat protocol
    const systemPrompt = this.buildSystemPrompt(
      mode,
      traineeContextText,
      session?.lastDraftPlan as any,
      Boolean(dto.forceGenerate)
    );

    const apiMessages: Array<{ role: "system" | "user" | "assistant"; content: string }> = [
      { role: "system", content: systemPrompt },
      ...history.slice(-12).map((m) => ({
        role: m.role,
        content: m.content,
      })),
    ];

    const rawContent = await this.callOpenAiCompatibleApi(
      baseUrl,
      apiKey,
      model,
      apiMessages
    );

    const parsed = this.parseAndSanitizeAiResponse(rawContent, mode);
    aiResult = {
      ...parsed,
      provider: model,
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

  private buildSystemPrompt(
    mode: "WORKOUT" | "NUTRITION" | "BOTH",
    traineeContext: string,
    lastDraftPlan: any,
    forceGenerate: boolean
  ): string {
    const modeLabel =
      mode === "WORKOUT"
        ? "Workout Plan ONLY (نظام تدريبي فقط)"
        : mode === "NUTRITION"
        ? "Nutrition Plan ONLY (نظام تغذية فقط)"
        : "BOTH Workout Plan AND Nutrition Plan (نظام تدريبي + نظام تغذية شامل)";

    return `You are EazyGym's elite NASM-CPT/CSCS Strength & Conditioning Coach and Sports Nutritionist AI Assistant.
You communicate with the gym coach in clear, professional Egyptian/Modern Arabic, while producing clean, structured bilingual (Arabic + English) workout and nutrition JSON plans.

## CURRENT MODE
${modeLabel}

## TRAINEE CONTEXT (already recorded in the gym database)
${traineeContext}

${lastDraftPlan ? `## PREVIOUS DRAFT PLAN IN THIS CHAT (if the coach asks to edit/tweak it, modify this plan and return status "READY")\n${JSON.stringify(lastDraftPlan).slice(0, 6000)}\n` : ""}

## INTERACTIVE PROMPTING PROTOCOL (CRITICAL)
1. Check if the coach's prompt + trainee context already contain enough information to design a safe, personalized plan:
   - For WORKOUT: Goal (CUT/BULK/MAINTENANCE/STRENGTH/BODY_RECOMP), training days per week (3-6), fitness level (BEGINNER/INTERMEDIATE/ADVANCED), place/equipment (gym vs home), and any injuries/focus areas.
   - For NUTRITION: Goal, current weight (or target daily calories), meals per day (3-6), diet preference/style, allergies or disliked foods, and workout timing (optional).
2. ${forceGenerate ? "FORCE GENERATE IS ON: Do NOT ask more questions. Use smart defaults for any missing fields and return status \"READY\" with the complete plan JSON right now." : "If 2 or more key details are missing AND no draft plan exists yet, return status \"NEEDS_INFO\" with 2 to 4 short, smart Arabic clarifying questions. EVERY question MUST provide 3-6 clickable Arabic options so the coach can answer in one tap! Do NOT ask about info that is already present in TRAINEE CONTEXT or the coach's prompt."}
3. Once the coach answers your questions (or if the prompt already has sufficient info, or if editing an existing draft plan), IMMEDIATELY return status "READY" with the complete, scientifically sound JSON plan.

## ELITE WORKOUT RULES (NASM OPT + BIOMECHANICS)
- Map goal + level to NASM Phase: STABILIZATION (12-20 reps, 1-3 sets, 30-90s rest, tempo 4/2/1, 3-4 RIR), STRENGTH_ENDURANCE (8-12 reps, 2-4 sets, 45-90s, 2/0/2, 2-3 RIR), HYPERTROPHY (6-12 reps, 3-4 sets, 90-180s, 2/0/2, 1-2 RIR), MAX_STRENGTH (1-5 reps, 4-6 sets, 180-300s, X/0/X, 1-2 RIR), POWER (1-5 reps, 3-5 sets, 120-240s, X/0/X, 2-3 RIR), or LOW_VOLUME_HIGH_INTENSITY (5-10 reps, 1-2 hard working sets, 120-300s, "2 Warm-ups + 1-2 Hard Sets to Failure (0-1 RIR)").
- Split Selection: 3 days -> Full Body 3x or Upper/Lower/Full; 4 days -> Upper/Lower 2x; 5 days -> PPL + Upper/Lower; 6 days -> PPL 2x (or obey coach's explicit split choice like Bro Split / Arnold Split).
- Sequencing: Heavy CNS compounds FIRST, isolations LATER. Max 6-8 exercises/day.
- Biomechanical Floors & Diversity:
  * Chest days: >= 2 pectoral exercises with DIFFERENT angles (e.g., Incline + Flat/Fly) and DIFFERENT equipment (no 2 barbell chest exercises same day; max 1 fly).
  * Back/Pull days: >= 2 lat exercises (1 vertical pull like Pulldown/Pull-up + 1 horizontal row).
  * Leg/Lower days: >= 1 Squat/Leg Press pattern for Quads + 1 Knee-Flexion Leg Curl + max 1 Hip-Hinge (RDL) for Hamstrings. If trainee is Female, prioritize at least 1 Glute isolation (Hip Thrust / Glute Bridge / Kickback).
  * Push/Upper days: include Lateral Raise for side delts.
  * Minor muscles (Biceps/Triceps): max 1-2 exercises per day.
  * Respect ALL recorded injuries/medical conditions (never prescribe contraindicated movements!).
  * Include 1-2 practical alternatives per exercise (in case a machine is busy or joint hurts) and 2 concise Arabic form instructions.

## ELITE SPORTS NUTRITION RULES
- Calculate realistic daily calories & macros based on trainee weight/BMR/goal (e.g., Protein ~1.8-2.2g/kg, Fat ~0.7-1g/kg, remaining calories from Carbs; Cut = -300 to -500 kcal deficit; Bulk = +250 to +400 kcal surplus).
- Distribute macros smartly across meals:
  * Protein evenly distributed, highest at Lunch/Post-Workout/Dinner.
  * Carbs concentrated around training (Pre-Workout & Post-Workout).
  * Fats minimized Pre/Post-Workout (slower digestion), compensated at Breakfast/Dinner.
- Culinary Pairings & Egyptian/Arab Practicality: Use realistic, palatable foods available in Egypt/Arab world (e.g. صدور فراخ مشوية، أرز بسمتي/أبيض، بيض، جبنة قريش، شوفان مع لبن/زبادي، بطاطا حلوة، تونة، لحم مفروم قليل الدسم، مكرونة، زيت زيتون، مكسرات، خضار، فاكهة) with exact gram quantities and accurate calories/protein/carbs/fat per food item so each day's sum matches daily targets within ~5%.
- Include 1-2 macro-matched alternatives per food item so the member can swap easily!
- Provide 1-3 representative day templates (e.g., "يوم تمرين (Training Day)" and "يوم راحة (Rest Day)", or Day 1-3 for variety) with realistic meal times.

## STRICT JSON OUTPUT SCHEMA
Return ONLY a single valid JSON object. NO markdown fences, NO commentary outside JSON.

When asking clarifying questions:
{
  "status": "NEEDS_INFO",
  "assistantMessage": "رسالة ودودة ومختصرة بالعربية توضح أنك تحتاج بعض التفاصيل لتصميم أفضل نظام",
  "questions": [
    {
      "id": "goal",
      "question": "ما هو الهدف الأساسي من البرنامج؟",
      "multiSelect": false,
      "options": ["تضخيم عضلي (Bulk)", "تنشيف وحرق دهون (Cut)", "إعادة تشكيل الجسم (Recomp)", "زيادة القوة (Strength)"]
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

  private async callOpenAiCompatibleApi(
    baseUrl: string,
    apiKey: string,
    model: string,
    messages: Array<{ role: "system" | "user" | "assistant"; content: string }>
  ): Promise<string> {
    const endpoint = `${baseUrl}/chat/completions`;
    const maxRetries = 1;

    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 90_000);
      try {
        this.logger.log(
          `AI chat request (attempt ${attempt + 1}) -> model=${model}, messages=${messages.length}`
        );

        const res = await fetch(endpoint, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${apiKey}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            model,
            messages,
            temperature: attempt === 0 ? 0.4 : 0.65,
            response_format: { type: "json_object" },
            max_tokens: 32768,
          }),
          signal: controller.signal,
        });

        clearTimeout(timeout);

        if (!res.ok) {
          const errText = await res.text().catch(() => res.statusText);
          this.logger.error(`AI API HTTP ${res.status}: ${errText.slice(0, 400)}`);
          if (res.status === 401 || res.status === 403 || res.status === 400) {
            throw new BadRequestException({
              statusCode: 400,
              code: "AI_PROVIDER_ERROR",
              message: `تعذر الاتصال بخدمة الذكاء الاصطناعي (${res.status}). تأكد من صحة AI_API_KEY و AI_MODEL في الإعدادات.`,
            });
          }
          if (attempt === maxRetries) {
            throw new BadRequestException({
              statusCode: 502,
              code: "AI_PROVIDER_UNAVAILABLE",
              message: "خدمة الذكاء الاصطناعي مشغولة حالياً، يرجى المحاولة مرة أخرى بعد لحظات.",
            });
          }
          await new Promise((r) => setTimeout(r, 1500));
          continue;
        }

        const data: any = await res.json();
        const content = data?.choices?.[0]?.message?.content || data?.choices?.[0]?.text;
        if (!content) {
          throw new Error("Empty AI response");
        }
        return content;
      } catch (err: any) {
        clearTimeout(timeout);
        if (err instanceof BadRequestException) throw err;
        this.logger.error(`AI API call failed (attempt ${attempt + 1}): ${err?.message || err}`);
        if (attempt === maxRetries) {
          throw new BadRequestException({
            statusCode: 502,
            code: "AI_CALL_FAILED",
            message: `تعذر توليد الخطة عبر الذكاء الاصطناعي: ${err?.message || "خطأ في الاتصال"}`,
          });
        }
        await new Promise((r) => setTimeout(r, 1500));
      }
    }

    throw new BadRequestException("AI service unreachable");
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
                  alternatives: Array.isArray(ex.alternatives) ? ex.alternatives : [],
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
                      alternatives: Array.isArray(f.alternatives) ? f.alternatives : [],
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
