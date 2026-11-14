import {
  Controller,
  Get,
  Post,
  Patch,
  Delete,
  Param,
  Query,
  Body,
  Req,
  UseGuards,
} from "@nestjs/common";
import { ApiTags, ApiOperation, ApiBearerAuth } from "@nestjs/swagger";
import { ServicesService } from "./services.service";
import { Roles } from "../../common/decorators/roles.decorator";
import { JwtAuthGuard } from "../../common/guards/jwt-auth.guard";
import { RolesGuard } from "../../common/guards/roles.guard";
import { GymContextGuard } from "../../common/guards/gym-context.guard";
import { ZodValidationPipe } from "../../common/pipes/zod-validation.pipe";
import {
  CreateServiceSchema,
  UpdateServiceSchema,
  RecordServiceUsageSchema,
  type CreateServiceDto,
  type UpdateServiceDto,
  type RecordServiceUsageDto,
} from "@gym/contracts";

@ApiTags("Services")
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard, GymContextGuard)
@Controller("services")
export class ServicesController {
  constructor(private readonly servicesService: ServicesService) {}

  @Get()
  @Roles("SUPER_ADMIN", "GYM_ADMIN", "RECEPTION", "BAR_CASHIER", "COACH")
  @ApiOperation({ summary: "List services with active filter" })
  async listServices(@Req() req: any, @Query("active") active?: string) {
    return this.servicesService.list(
      req.gymId,
      active !== undefined ? active === "true" : undefined
    );
  }

  @Get("usages")
  @Roles("SUPER_ADMIN", "GYM_ADMIN", "RECEPTION")
  @ApiOperation({ summary: "List service usage/attendance logs with date filter" })
  async listUsages(
    @Req() req: any,
    @Query("date") date?: string,
    @Query("memberId") memberId?: string,
    @Query("serviceId") serviceId?: string
  ) {
    return this.servicesService.listUsages(req.gymId, { date, memberId, serviceId });
  }

  @Get("member-allowances/:memberId")
  @Roles("SUPER_ADMIN", "GYM_ADMIN", "RECEPTION")
  @ApiOperation({ summary: "Get member included service allowances and subscriptions" })
  async getMemberAllowances(@Req() req: any, @Param("memberId") memberId: string) {
    return this.servicesService.getMemberAllowances(req.gymId, memberId);
  }

  @Post("record-usage")
  @Roles("SUPER_ADMIN", "GYM_ADMIN", "RECEPTION")
  @ApiOperation({ summary: "Record service attendance / usage (InBody, etc.)" })
  async recordUsage(
    @Req() req: any,
    @Body(new ZodValidationPipe(RecordServiceUsageSchema)) dto: RecordServiceUsageDto
  ) {
    return this.servicesService.recordUsage(
      req.gymId,
      req.user?.id || req.user?.sub,
      dto
    );
  }

  @Delete("usages/:id")
  @Roles("SUPER_ADMIN", "GYM_ADMIN", "RECEPTION")
  @ApiOperation({ summary: "Delete / cancel service usage attendance" })
  async deleteUsage(@Req() req: any, @Param("id") id: string) {
    return this.servicesService.deleteUsage(
      req.gymId,
      req.user?.id || req.user?.sub,
      id
    );
  }

  @Post()
  @Roles("GYM_ADMIN", "SUPER_ADMIN")
  @ApiOperation({ summary: "Create new gym service (InBody, locker, etc.)" })
  async createService(
    @Req() req: any,
    @Body(new ZodValidationPipe(CreateServiceSchema)) dto: CreateServiceDto
  ) {
    return this.servicesService.create(req.gymId, req.user?.id || req.user?.sub, dto);
  }

  @Patch(":id")
  @Roles("GYM_ADMIN", "SUPER_ADMIN")
  @ApiOperation({ summary: "Update gym service" })
  async updateService(
    @Req() req: any,
    @Param("id") id: string,
    @Body(new ZodValidationPipe(UpdateServiceSchema)) dto: UpdateServiceDto
  ) {
    return this.servicesService.update(req.gymId, req.user?.id || req.user?.sub, id, dto);
  }
}
