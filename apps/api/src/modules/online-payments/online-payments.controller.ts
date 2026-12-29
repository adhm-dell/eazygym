import {
  Controller,
  Get,
  Post,
  Patch,
  Param,
  Body,
  Headers,
  UseGuards,
} from "@nestjs/common";
import { ApiTags, ApiOperation, ApiBearerAuth } from "@nestjs/swagger";
import { JwtAuthGuard } from "../../common/guards/jwt-auth.guard";
import { RolesGuard } from "../../common/guards/roles.guard";
import { GymContextGuard } from "../../common/guards/gym-context.guard";
import { Roles } from "../../common/decorators/roles.decorator";
import { Public } from "../../common/decorators/public.decorator";
import { NoGymContext } from "../../common/decorators/no-gym-context.decorator";
import { CurrentUser } from "../../common/decorators/current-user.decorator";
import { ZodValidationPipe } from "../../common/pipes/zod-validation.pipe";
import {
  CreateKashierCheckoutSchema,
  ToggleAutoRenewSchema,
  VerifyKashierPaymentSchema,
  type CreateKashierCheckoutDto,
  type ToggleAutoRenewDto,
  type VerifyKashierPaymentDto,
} from "@gym/contracts";
import { OnlinePaymentsService } from "./online-payments.service";

@ApiTags("Online Payments (Kashier)")
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard, GymContextGuard)
@Controller("online-payments")
export class OnlinePaymentsController {
  constructor(private readonly onlinePaymentsService: OnlinePaymentsService) {}

  @Get("my/summary")
  @Roles("MEMBER")
  @ApiOperation({
    summary:
      "Get member dashboard summary: attendance stats, auto-renew settings, Kashier status & online orders",
  })
  async getMySummary(@CurrentUser() user: { gymId: string; sub: string }) {
    return this.onlinePaymentsService.getMemberDashboardSummary(
      user.gymId,
      user.sub
    );
  }

  @Get("my/coaches")
  @Roles("MEMBER")
  @ApiOperation({
    summary: "List active coaches in the member's gym for online PT plan selection",
  })
  async listMyGymCoaches(@CurrentUser() user: { gymId: string }) {
    return this.onlinePaymentsService.listActiveCoaches(user.gymId);
  }

  @Post("kashier/checkout")
  @Roles("MEMBER")
  @ApiOperation({
    summary:
      "Create a Kashier hosted payment checkout session for subscription renewal, new plan, or installment",
  })
  async createCheckout(
    @CurrentUser() user: { gymId: string; sub: string },
    @Body(new ZodValidationPipe(CreateKashierCheckoutSchema))
    body: CreateKashierCheckoutDto
  ) {
    return this.onlinePaymentsService.createKashierCheckout(
      user.gymId,
      user.sub,
      body
    );
  }

  @Post("kashier/verify")
  @Roles("MEMBER")
  @ApiOperation({
    summary:
      "Verify Kashier redirect callback (or test sandbox) and settle invoice & renewed subscription",
  })
  async verifyPayment(
    @CurrentUser() user: { gymId: string; sub: string },
    @Body(new ZodValidationPipe(VerifyKashierPaymentSchema))
    body: VerifyKashierPaymentDto
  ) {
    return this.onlinePaymentsService.verifyMemberCallback(
      user.gymId,
      user.sub,
      body
    );
  }

  @Patch("subscriptions/:id/auto-renew")
  @Roles("MEMBER")
  @ApiOperation({
    summary: "Enable or disable automatic Kashier renewal for a member subscription",
  })
  async toggleAutoRenew(
    @CurrentUser() user: { gymId: string; sub: string },
    @Param("id") subscriptionId: string,
    @Body(new ZodValidationPipe(ToggleAutoRenewSchema)) body: ToggleAutoRenewDto
  ) {
    return this.onlinePaymentsService.toggleAutoRenew(
      user.gymId,
      user.sub,
      subscriptionId,
      body
    );
  }

  @Public()
  @NoGymContext()
  @Post("kashier/webhook")
  @ApiOperation({
    summary: "Public Kashier server-to-server webhook for payment confirmation",
  })
  async kashierWebhook(
    @Body() body: Record<string, unknown>,
    @Headers("x-kashier-signature") signatureHeader?: string
  ) {
    return this.onlinePaymentsService.handleKashierWebhook(
      body,
      signatureHeader
    );
  }
}
