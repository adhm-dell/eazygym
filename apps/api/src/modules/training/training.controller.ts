import {
  Controller,
  Get,
  Post,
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
  LogWorkoutSessionSchema,
  LogBodyWeightSchema,
  type AiChatRequestDto,
  type SaveWorkoutPlanDto,
  type SaveNutritionPlanDto,
  type LogWorkoutSessionDto,
  type LogBodyWeightDto,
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
}
