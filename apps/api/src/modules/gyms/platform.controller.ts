import {
  Controller,
  Get,
  Post,
  Patch,
  Delete,
  Body,
  Param,
  UseGuards,
} from "@nestjs/common";
import { ApiTags, ApiOperation, ApiBearerAuth } from "@nestjs/swagger";
import { JwtAuthGuard } from "../../common/guards/jwt-auth.guard";
import { RolesGuard } from "../../common/guards/roles.guard";
import { Roles } from "../../common/decorators/roles.decorator";
import { Public } from "../../common/decorators/public.decorator";
import { NoGymContext } from "../../common/decorators/no-gym-context.decorator";
import { ZodValidationPipe } from "../../common/pipes/zod-validation.pipe";
import {
  CreateSaasPlanSchema,
  UpdateSaasPlanSchema,
  UpdateGymPlatformSubscriptionSchema,
  PublicGymSubscribeSchema,
  CreatePlatformLeadSchema,
  UpdatePlatformLeadSchema,
  UpdatePlatformConfigSchema,
  type CreateSaasPlanDto,
  type UpdateSaasPlanDto,
  type UpdateGymPlatformSubscriptionDto,
  type PublicGymSubscribeDto,
  type CreatePlatformLeadDto,
  type UpdatePlatformLeadDto,
  type UpdatePlatformConfigDto,
} from "@gym/contracts";
import { PlatformService } from "./platform.service";

@ApiTags("SuperAdmin Platform")
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@NoGymContext()
@Controller("admin/platform")
export class SuperAdminPlatformController {
  constructor(private readonly platformService: PlatformService) {}

  @Get("overview")
  @Roles("SUPER_ADMIN")
  @ApiOperation({
    summary:
      "Get rich Super Admin platform analytics, gyms with expiry dates, SaaS plans, leads, and landing config",
  })
  async getOverview() {
    return this.platformService.getPlatformOverview();
  }

  @Post("plans")
  @Roles("SUPER_ADMIN")
  @ApiOperation({ summary: "Create a new SaaS subscription plan for gyms" })
  async createPlan(
    @Body(new ZodValidationPipe(CreateSaasPlanSchema)) dto: CreateSaasPlanDto
  ) {
    return this.platformService.createPlan(dto);
  }

  @Patch("plans/:id")
  @Roles("SUPER_ADMIN")
  @ApiOperation({ summary: "Update an existing SaaS subscription plan" })
  async updatePlan(
    @Param("id") id: string,
    @Body(new ZodValidationPipe(UpdateSaasPlanSchema)) dto: UpdateSaasPlanDto
  ) {
    return this.platformService.updatePlan(id, dto);
  }

  @Delete("plans/:id")
  @Roles("SUPER_ADMIN")
  @ApiOperation({ summary: "Delete a SaaS subscription plan" })
  async deletePlan(@Param("id") id: string) {
    return this.platformService.deletePlan(id);
  }

  @Patch("gyms/:id/subscription")
  @Roles("SUPER_ADMIN")
  @ApiOperation({
    summary:
      "Assign or update a gym's SaaS plan, expiration date, extend duration, or contact notes",
  })
  async updateGymSubscription(
    @Param("id") id: string,
    @Body(new ZodValidationPipe(UpdateGymPlatformSubscriptionSchema))
    dto: UpdateGymPlatformSubscriptionDto
  ) {
    return this.platformService.updateGymSubscription(id, dto);
  }

  @Patch("leads/:id")
  @Roles("SUPER_ADMIN")
  @ApiOperation({ summary: "Update sales/customer service lead status or notes" })
  async updateLead(
    @Param("id") id: string,
    @Body(new ZodValidationPipe(UpdatePlatformLeadSchema))
    dto: UpdatePlatformLeadDto
  ) {
    return this.platformService.updateLead(id, dto);
  }

  @Delete("leads/:id")
  @Roles("SUPER_ADMIN")
  @ApiOperation({ summary: "Delete a sales lead" })
  async deleteLead(@Param("id") id: string) {
    return this.platformService.deleteLead(id);
  }

  @Patch("config")
  @Roles("SUPER_ADMIN")
  @ApiOperation({
    summary:
      "Update public landing page hero copy and customer service contact details",
  })
  async updateConfig(
    @Body(new ZodValidationPipe(UpdatePlatformConfigSchema))
    dto: UpdatePlatformConfigDto
  ) {
    return this.platformService.updateConfig(dto);
  }
}

@ApiTags("Public Platform Landing")
@Public()
@NoGymContext()
@Controller("public/platform")
export class PublicPlatformController {
  constructor(private readonly platformService: PlatformService) {}

  @Get("landing")
  @ApiOperation({
    summary: "Fetch active SaaS gym plans, landing page copy, and public stats",
  })
  async getLanding() {
    return this.platformService.getPublicLandingData();
  }

  @Post("subscribe")
  @ApiOperation({
    summary:
      "Automatic instant gym signup and provisioning from the public landing page",
  })
  async publicSubscribe(
    @Body(new ZodValidationPipe(PublicGymSubscribeSchema))
    dto: PublicGymSubscribeDto
  ) {
    return this.platformService.publicSubscribeGym(dto);
  }

  @Post("leads")
  @ApiOperation({
    summary: "Submit a customer service / sales inquiry from the landing page",
  })
  async createLead(
    @Body(new ZodValidationPipe(CreatePlatformLeadSchema))
    dto: CreatePlatformLeadDto
  ) {
    return this.platformService.createPublicLead(dto);
  }
}
