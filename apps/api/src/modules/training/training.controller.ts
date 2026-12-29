import {
  Controller,
  Get,
  Post,
  Patch,
  Delete,
  Body,
  Param,
  Query,
  UseGuards,
} from "@nestjs/common";
import { ApiTags, ApiOperation, ApiBearerAuth } from "@nestjs/swagger";
import { JwtAuthGuard } from "../../common/guards/jwt-auth.guard";
import { RolesGuard } from "../../common/guards/roles.guard";
import { GymContextGuard } from "../../common/guards/gym-context.guard";
import { Roles } from "../../common/decorators/roles.decorator";
import { CurrentUser } from "../../common/decorators/current-user.decorator";
import { ZodValidationPipe } from "../../common/pipes/zod-validation.pipe";
import {
  AiChatRequestSchema,
  SaveWorkoutPlanSchema,
  SaveNutritionPlanSchema,
  UpdateWorkoutTemplateSchema,
  UpdateNutritionTemplateSchema,
  AssignPlanTemplateSchema,
  SaveExistingPlanAsTemplateSchema,
  LogWorkoutSessionSchema,
  LogBodyWeightSchema,
  MemberAiGeneratePlanSchema,
  MemberAiChatSchema,
  type AiChatRequestDto,
  type SaveWorkoutPlanDto,
  type SaveNutritionPlanDto,
  type UpdateWorkoutTemplateDto,
  type UpdateNutritionTemplateDto,
  type AssignPlanTemplateDto,
  type SaveExistingPlanAsTemplateDto,
  type LogWorkoutSessionDto,
  type LogBodyWeightDto,
  type MemberAiGeneratePlanDto,
  type MemberAiChatDto,
} from "@gym/contracts";
import { AiCoachingService } from "./ai-coaching.service";
import { TrainingService } from "./training.service";

@ApiTags("Training & AI Coaching")
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard, GymContextGuard)
@Controller("training")
export class TrainingController {
  constructor(
    private readonly aiCoachingService: AiCoachingService,
    private readonly trainingService: TrainingService
  ) {}

  // ---------------------------------------------------------------------------
  // Canonical Muscle Groups Catalog
  // ---------------------------------------------------------------------------

  @Get("muscle-groups")
  @Roles("COACH", "GYM_ADMIN", "SUPER_ADMIN", "MEMBER")
  @ApiOperation({ summary: "List canonical anatomical muscle groups for workout volume tracking" })
  async listMuscleGroups() {
    return this.trainingService.listMuscleGroups();
  }

  // ---------------------------------------------------------------------------
  // AI Interactive Chat & Plan Generation (Coach / Admin)
  // ---------------------------------------------------------------------------

  @Post("ai/chat")
  @Roles("COACH", "GYM_ADMIN", "SUPER_ADMIN")
  @ApiOperation({
    summary: "Interactive AI chat for generating/editing workout & nutrition plans with clarifying questions",
  })
  async aiChat(
    @CurrentUser() user: any,
    @Body(new ZodValidationPipe(AiChatRequestSchema)) body: AiChatRequestDto
  ) {
    return this.aiCoachingService.chat(user.gymId, user.sub, body);
  }

  @Get("ai/sessions")
  @Roles("COACH", "GYM_ADMIN", "SUPER_ADMIN")
  @ApiOperation({ summary: "List coach AI coaching chat sessions" })
  async listAiSessions(
    @CurrentUser() user: any,
    @Query("memberId") memberId?: string
  ) {
    return this.aiCoachingService.listSessions(user.gymId, user.sub, memberId);
  }

  @Get("ai/sessions/:id")
  @Roles("COACH", "GYM_ADMIN", "SUPER_ADMIN")
  @ApiOperation({ summary: "Get a single AI coaching chat session" })
  async getAiSession(@CurrentUser() user: any, @Param("id") id: string) {
    return this.aiCoachingService.getSession(user.gymId, user.sub, id);
  }

  @Delete("ai/sessions/:id")
  @Roles("COACH", "GYM_ADMIN", "SUPER_ADMIN")
  @ApiOperation({ summary: "Delete an AI coaching chat session" })
  async deleteAiSession(@CurrentUser() user: any, @Param("id") id: string) {
    return this.aiCoachingService.deleteSession(user.gymId, user.sub, id);
  }

  // ---------------------------------------------------------------------------
  // Save / Manage Workout & Nutrition Plans (Coach / Admin)
  // ---------------------------------------------------------------------------

  @Post("workout-plans")
  @Roles("COACH", "GYM_ADMIN", "SUPER_ADMIN")
  @ApiOperation({ summary: "Save & activate an AI-generated or custom workout plan for a member" })
  async saveWorkoutPlan(
    @CurrentUser() user: any,
    @Body(new ZodValidationPipe(SaveWorkoutPlanSchema)) body: SaveWorkoutPlanDto
  ) {
    return this.trainingService.saveWorkoutPlan(
      user.gymId,
      user.sub,
      user.role,
      body
    );
  }

  @Get("workout-plans/:id")
  @Roles("COACH", "GYM_ADMIN", "SUPER_ADMIN")
  @ApiOperation({ summary: "Get full details of a workout plan or template" })
  async getWorkoutPlan(@CurrentUser() user: any, @Param("id") id: string) {
    return this.trainingService.getWorkoutPlanById(
      user.gymId,
      user.sub,
      user.role,
      id
    );
  }

  @Patch("workout-plans/:id")
  @Roles("COACH", "GYM_ADMIN", "SUPER_ADMIN")
  @ApiOperation({ summary: "Update workout plan metadata, days, and exercises" })
  async updateWorkoutPlan(
    @CurrentUser() user: any,
    @Param("id") id: string,
    @Body(new ZodValidationPipe(UpdateWorkoutTemplateSchema))
    body: UpdateWorkoutTemplateDto
  ) {
    return this.trainingService.updateWorkoutPlan(
      user.gymId,
      user.sub,
      user.role,
      id,
      body
    );
  }

  @Delete("workout-plans/:id")
  @Roles("COACH", "GYM_ADMIN", "SUPER_ADMIN")
  @ApiOperation({ summary: "Delete a workout plan" })
  async deleteWorkoutPlan(@CurrentUser() user: any, @Param("id") id: string) {
    return this.trainingService.deleteWorkoutPlan(
      user.gymId,
      user.sub,
      user.role,
      id
    );
  }

  @Post("nutrition-plans")
  @Roles("COACH", "GYM_ADMIN", "SUPER_ADMIN")
  @ApiOperation({ summary: "Save & activate an AI-generated or custom nutrition plan for a member" })
  async saveNutritionPlan(
    @CurrentUser() user: any,
    @Body(new ZodValidationPipe(SaveNutritionPlanSchema)) body: SaveNutritionPlanDto
  ) {
    return this.trainingService.saveNutritionPlan(
      user.gymId,
      user.sub,
      user.role,
      body
    );
  }

  @Get("nutrition-plans/:id")
  @Roles("COACH", "GYM_ADMIN", "SUPER_ADMIN")
  @ApiOperation({ summary: "Get full details of a nutrition plan or template" })
  async getNutritionPlan(@CurrentUser() user: any, @Param("id") id: string) {
    return this.trainingService.getNutritionPlanById(
      user.gymId,
      user.sub,
      user.role,
      id
    );
  }

  @Patch("nutrition-plans/:id")
  @Roles("COACH", "GYM_ADMIN", "SUPER_ADMIN")
  @ApiOperation({ summary: "Update nutrition plan metadata, days, meals, and foods" })
  async updateNutritionPlan(
    @CurrentUser() user: any,
    @Param("id") id: string,
    @Body(new ZodValidationPipe(UpdateNutritionTemplateSchema))
    body: UpdateNutritionTemplateDto
  ) {
    return this.trainingService.updateNutritionPlan(
      user.gymId,
      user.sub,
      user.role,
      id,
      body
    );
  }

  @Delete("nutrition-plans/:id")
  @Roles("COACH", "GYM_ADMIN", "SUPER_ADMIN")
  @ApiOperation({ summary: "Delete a nutrition plan" })
  async deleteNutritionPlan(@CurrentUser() user: any, @Param("id") id: string) {
    return this.trainingService.deleteNutritionPlan(
      user.gymId,
      user.sub,
      user.role,
      id
    );
  }

  // ---------------------------------------------------------------------------
  // Saved Plan Templates Library & Multi-Assign (Workout & Nutrition)
  // ---------------------------------------------------------------------------

  @Get("templates/workout")
  @Roles("COACH", "GYM_ADMIN", "SUPER_ADMIN")
  @ApiOperation({ summary: "List coach's saved workout plan templates" })
  async listWorkoutTemplates(
    @CurrentUser() user: any,
    @Query("q") q?: string,
    @Query("goal") goal?: string,
    @Query("scope") scope?: string
  ) {
    return this.trainingService.listWorkoutTemplates(
      user.gymId,
      user.sub,
      user.role,
      { q, goal, scope }
    );
  }

  @Patch("templates/workout/:id")
  @Roles("COACH", "GYM_ADMIN", "SUPER_ADMIN")
  @ApiOperation({ summary: "Update a saved workout template metadata" })
  async updateWorkoutTemplate(
    @CurrentUser() user: any,
    @Param("id") id: string,
    @Body(new ZodValidationPipe(UpdateWorkoutTemplateSchema))
    body: UpdateWorkoutTemplateDto
  ) {
    return this.trainingService.updateWorkoutTemplate(
      user.gymId,
      user.sub,
      user.role,
      id,
      body
    );
  }

  @Post("templates/workout/:id/assign")
  @Roles("COACH", "GYM_ADMIN", "SUPER_ADMIN")
  @ApiOperation({ summary: "Clone and assign a saved workout template to one or more trainees" })
  async assignWorkoutTemplate(
    @CurrentUser() user: any,
    @Param("id") id: string,
    @Body(new ZodValidationPipe(AssignPlanTemplateSchema))
    body: AssignPlanTemplateDto
  ) {
    return this.trainingService.assignWorkoutTemplate(
      user.gymId,
      user.sub,
      user.role,
      id,
      body
    );
  }

  @Post("workout-plans/:id/save-as-template")
  @Roles("COACH", "GYM_ADMIN", "SUPER_ADMIN")
  @ApiOperation({ summary: "Save an existing member workout plan as a reusable template" })
  async saveWorkoutPlanAsTemplate(
    @CurrentUser() user: any,
    @Param("id") id: string,
    @Body(new ZodValidationPipe(SaveExistingPlanAsTemplateSchema))
    body: SaveExistingPlanAsTemplateDto
  ) {
    return this.trainingService.saveWorkoutPlanAsTemplate(
      user.gymId,
      user.sub,
      user.role,
      id,
      body
    );
  }

  @Get("templates/nutrition")
  @Roles("COACH", "GYM_ADMIN", "SUPER_ADMIN")
  @ApiOperation({ summary: "List coach's saved nutrition plan templates" })
  async listNutritionTemplates(
    @CurrentUser() user: any,
    @Query("q") q?: string,
    @Query("goal") goal?: string,
    @Query("scope") scope?: string
  ) {
    return this.trainingService.listNutritionTemplates(
      user.gymId,
      user.sub,
      user.role,
      { q, goal, scope }
    );
  }

  @Patch("templates/nutrition/:id")
  @Roles("COACH", "GYM_ADMIN", "SUPER_ADMIN")
  @ApiOperation({ summary: "Update a saved nutrition template metadata" })
  async updateNutritionTemplate(
    @CurrentUser() user: any,
    @Param("id") id: string,
    @Body(new ZodValidationPipe(UpdateNutritionTemplateSchema))
    body: UpdateNutritionTemplateDto
  ) {
    return this.trainingService.updateNutritionTemplate(
      user.gymId,
      user.sub,
      user.role,
      id,
      body
    );
  }

  @Post("templates/nutrition/:id/assign")
  @Roles("COACH", "GYM_ADMIN", "SUPER_ADMIN")
  @ApiOperation({ summary: "Clone and assign a saved nutrition template to one or more trainees" })
  async assignNutritionTemplate(
    @CurrentUser() user: any,
    @Param("id") id: string,
    @Body(new ZodValidationPipe(AssignPlanTemplateSchema))
    body: AssignPlanTemplateDto
  ) {
    return this.trainingService.assignNutritionTemplate(
      user.gymId,
      user.sub,
      user.role,
      id,
      body
    );
  }

  @Post("nutrition-plans/:id/save-as-template")
  @Roles("COACH", "GYM_ADMIN", "SUPER_ADMIN")
  @ApiOperation({ summary: "Save an existing member nutrition plan as a reusable template" })
  async saveNutritionPlanAsTemplate(
    @CurrentUser() user: any,
    @Param("id") id: string,
    @Body(new ZodValidationPipe(SaveExistingPlanAsTemplateSchema))
    body: SaveExistingPlanAsTemplateDto
  ) {
    return this.trainingService.saveNutritionPlanAsTemplate(
      user.gymId,
      user.sub,
      user.role,
      id,
      body
    );
  }

  // ---------------------------------------------------------------------------
  // Coach Smart Dashboard Summary
  // ---------------------------------------------------------------------------

  @Get("coach/dashboard-summary")
  @Roles("COACH", "GYM_ADMIN", "SUPER_ADMIN")
  @ApiOperation({
    summary: "Get informative coach dashboard KPIs, action radar, rotation rank, shift status, and recent trainee activity",
  })
  async getCoachDashboardSummary(@CurrentUser() user: any) {
    return this.trainingService.getCoachDashboardSummary(user.gymId, user.sub);
  }

  // ---------------------------------------------------------------------------
  // Coach Trainee Monitoring Overview
  // ---------------------------------------------------------------------------

  @Get("members/:memberId/overview")
  @Roles("COACH", "GYM_ADMIN", "SUPER_ADMIN")
  @ApiOperation({
    summary: "Get trainee active workout plan, nutrition plan, logged sessions, 1RM & weight trend",
  })
  async getTraineeOverview(
    @CurrentUser() user: any,
    @Param("memberId") memberId: string
  ) {
    return this.trainingService.getMemberTrainingOverview(user.gymId, memberId, {
      id: user.sub,
      role: user.role,
    });
  }

  // ---------------------------------------------------------------------------
  // Member Self-Service: Active Plans + Workout Logging + Body Weight Logging
  // ---------------------------------------------------------------------------

  @Get("my/overview")
  @Roles("MEMBER")
  @ApiOperation({
    summary: "Get logged-in member's active workout plan, nutrition plan, workout logs, smart recommendations & weight trend",
  })
  async getMyOverview(@CurrentUser() user: any) {
    return this.trainingService.getMemberTrainingOverview(user.gymId, user.sub, {
      id: user.sub,
      role: "MEMBER",
    });
  }

  @Post("my/workout-logs")
  @Roles("MEMBER")
  @ApiOperation({ summary: "Log a completed workout session with exercises, weights, reps, and RIR" })
  async logMyWorkout(
    @CurrentUser() user: any,
    @Body(new ZodValidationPipe(LogWorkoutSessionSchema)) body: LogWorkoutSessionDto
  ) {
    return this.trainingService.logWorkoutSession(user.gymId, user.sub, body);
  }

  @Post("my/body-weight")
  @Roles("MEMBER")
  @ApiOperation({ summary: "Log member body weight, SMM, and PBF" })
  async logMyBodyWeight(
    @CurrentUser() user: any,
    @Body(new ZodValidationPipe(LogBodyWeightSchema)) body: LogBodyWeightDto
  ) {
    return this.trainingService.logBodyWeight(user.gymId, user.sub, body);
  }

  @Post("my/ai-generate")
  @Roles("MEMBER")
  @ApiOperation({
    summary:
      "Auto-generate and activate personalized AI workout/nutrition plan for subscribed member",
  })
  async generateMyAiPlan(
    @CurrentUser() user: any,
    @Body(new ZodValidationPipe(MemberAiGeneratePlanSchema))
    body: MemberAiGeneratePlanDto
  ) {
    return this.trainingService.generateMemberAiPlan(
      user.gymId,
      user.sub,
      body
    );
  }

  @Post("my/ai-chat")
  @Roles("MEMBER")
  @ApiOperation({
    summary:
      "Free-form AI personal coach Q&A chat for subscribed member (counts toward daily AI limit)",
  })
  async chatWithMyAiCoach(
    @CurrentUser() user: any,
    @Body(new ZodValidationPipe(MemberAiChatSchema))
    body: MemberAiChatDto
  ) {
    return this.trainingService.memberAiChat(user.gymId, user.sub, body);
  }
}
