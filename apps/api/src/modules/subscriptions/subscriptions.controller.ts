import {
  Controller,
  Get,
  Post,
  Param,
  Query,
  Body,
  Req,
  UseGuards,
} from "@nestjs/common";
import { ApiTags, ApiOperation, ApiBearerAuth } from "@nestjs/swagger";
import { SubscriptionsService } from "./subscriptions.service";
import { Roles } from "../../common/decorators/roles.decorator";
import { JwtAuthGuard } from "../../common/guards/jwt-auth.guard";
import { RolesGuard } from "../../common/guards/roles.guard";
import { GymContextGuard } from "../../common/guards/gym-context.guard";
import { ZodValidationPipe } from "../../common/pipes/zod-validation.pipe";
import {
  FreezeSubscriptionSchema,
  UnfreezeSubscriptionSchema,
  CancelSubscriptionSchema,
  ChangeCoachSchema,
  ChangeClassSlotSchema,
  LogPtSessionSchema,
  type FreezeSubscriptionDto,
  type UnfreezeSubscriptionDto,
  type CancelSubscriptionDto,
  type ChangeCoachDto,
  type ChangeClassSlotDto,
  type LogPtSessionDto,
} from "@gym/contracts";

@ApiTags("Subscriptions")
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard, GymContextGuard)
@Controller("subscriptions")
export class SubscriptionsController {
  constructor(private readonly subscriptionsService: SubscriptionsService) {}

  @Get()
  @Roles("GYM_ADMIN", "RECEPTION", "MEMBER", "SUPER_ADMIN")
  @ApiOperation({ summary: "List subscriptions with filtering" })
  async listSubscriptions(
    @Req() req: any,
    @Query("status") status?: string,
    @Query("kind") kind?: string,
    @Query("planId") planId?: string,
    @Query("coachId") coachId?: string,
    @Query("memberId") memberId?: string,
    @Query("search") search?: string,
    @Query("expiringInDays") expiringInDays?: string,
    @Query("overdue") overdue?: string,
    @Query("startDate") startDate?: string,
    @Query("endDate") endDate?: string,
    @Query("page") page?: string,
    @Query("limit") limit?: string,
  ) {
    const finalMemberId = req.user?.role === "MEMBER" ? (req.user?.sub || req.user?.id) : memberId;
    return this.subscriptionsService.list(req.gymId, {
      status,
      kind,
      planId,
      coachId,
      memberId: finalMemberId,
      search,
      expiringInDays: expiringInDays ? parseInt(expiringInDays, 10) : undefined,
      overdue: overdue === "true" || overdue === "1",
      startDate,
      endDate,
      page: page ? parseInt(page, 10) : undefined,
      limit: limit ? parseInt(limit, 10) : undefined,
    });
  }

  @Get("early-renewal-preview")
  @Roles("GYM_ADMIN", "RECEPTION", "SUPER_ADMIN")
  @ApiOperation({
    summary:
      "Preview automatic early-renewal chaining dates for a member and plan",
  })
  async previewEarlyRenewal(
    @Req() req: any,
    @Query("memberId") memberId: string,
    @Query("planId") planId: string,
    @Query("classSlotId") classSlotId?: string,
    @Query("startDate") startDate?: string,
  ) {
    return this.subscriptionsService.previewEarlyRenewal(
      req.gymId,
      memberId,
      planId,
      classSlotId,
      startDate,
    );
  }

  @Post(":id/freeze")
  @Roles("GYM_ADMIN", "RECEPTION", "MEMBER", "SUPER_ADMIN")
  @ApiOperation({ summary: "Freeze subscription within plan allowance" })
  async freezeSubscription(
    @Req() req: any,
    @Param("id") id: string,
    @Body(new ZodValidationPipe(FreezeSubscriptionSchema)) dto: FreezeSubscriptionDto
  ) {
    return this.subscriptionsService.freeze(
      req.gymId,
      req.user?.id || req.user?.sub,
      id,
      dto
    );
  }

  @Post(":id/unfreeze")
  @Roles("GYM_ADMIN", "RECEPTION", "MEMBER", "SUPER_ADMIN")
  @ApiOperation({ summary: "Unfreeze subscription and push end date forward" })
  async unfreezeSubscription(
    @Req() req: any,
    @Param("id") id: string,
    @Body(new ZodValidationPipe(UnfreezeSubscriptionSchema)) dto: UnfreezeSubscriptionDto
  ) {
    return this.subscriptionsService.unfreeze(
      req.gymId,
      req.user?.id || req.user?.sub,
      id,
      dto
    );
  }

  @Post(":id/cancel")
  @Roles("GYM_ADMIN", "SUPER_ADMIN")
  @ApiOperation({ summary: "Cancel subscription" })
  async cancelSubscription(
    @Req() req: any,
    @Param("id") id: string,
    @Body(new ZodValidationPipe(CancelSubscriptionSchema)) dto: CancelSubscriptionDto
  ) {
    return this.subscriptionsService.cancel(
      req.gymId,
      req.user?.id || req.user?.sub,
      id,
      dto
    );
  }

  @Post([":id/change-coach", ":id/transfer-coach"])
  @Roles("GYM_ADMIN", "SUPER_ADMIN")
  @ApiOperation({ summary: "Change PT coach assignment with commission split" })
  async changeCoach(
    @Req() req: any,
    @Param("id") id: string,
    @Body(new ZodValidationPipe(ChangeCoachSchema)) dto: ChangeCoachDto
  ) {
    return this.subscriptionsService.changeCoach(
      req.gymId,
      req.user?.id || req.user?.sub,
      id,
      dto
    );
  }

  @Post(":id/change-class-slot")
  @Roles("GYM_ADMIN", "SUPER_ADMIN", "RECEPTION")
  @ApiOperation({ summary: "Assign or change class schedule slot for a CLASS subscription" })
  async changeClassSlot(
    @Req() req: any,
    @Param("id") id: string,
    @Body(new ZodValidationPipe(ChangeClassSlotSchema)) dto: ChangeClassSlotDto
  ) {
    return this.subscriptionsService.changeClassSlots(
      req.gymId,
      req.user?.id || req.user?.sub,
      id,
      dto
    );
  }

  @Post([":id/change-coach/preview", ":id/transfer-coach/preview"])
  @Roles("GYM_ADMIN", "SUPER_ADMIN", "RECEPTION")
  @ApiOperation({ summary: "Preview PT coach transfer milestone splits" })
  async previewCoachTransfer(
    @Req() req: any,
    @Param("id") id: string,
    @Body() dto: { newCoachId?: string; effectiveAt?: string }
  ) {
    return this.subscriptionsService.previewCoachTransfer(
      req.gymId,
      id,
      dto
    );
  }

  @Post(":id/log-session")
  @Roles("COACH", "GYM_ADMIN", "SUPER_ADMIN")
  @ApiOperation({ summary: "Log completed PT session" })
  async logSession(
    @Req() req: any,
    @Param("id") id: string,
    @Body(new ZodValidationPipe(LogPtSessionSchema)) dto: LogPtSessionDto
  ) {
    return this.subscriptionsService.logSession(
      req.gymId,
      req.user?.id || req.user?.sub,
      id,
      dto
    );
  }

  @Post(":id/renew")
  @Roles("GYM_ADMIN", "RECEPTION", "SUPER_ADMIN")
  @ApiOperation({ summary: "Renew subscription (chains immediately after current period)" })
  async renewSubscription(
    @Req() req: any,
    @Param("id") id: string,
    @Body() dto: any
  ) {
    return this.subscriptionsService.renew(
      req.gymId,
      req.user?.id || req.user?.sub,
      req.user?.role,
      id,
      dto || {}
    );
  }
}
