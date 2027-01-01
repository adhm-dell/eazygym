import { Controller, Get, Query, Req, UseGuards } from "@nestjs/common";
import { ApiTags, ApiOperation, ApiBearerAuth } from "@nestjs/swagger";
import { AuditService } from "./audit.service";
import { Roles } from "../../common/decorators/roles.decorator";
import { JwtAuthGuard } from "../../common/guards/jwt-auth.guard";
import { RolesGuard } from "../../common/guards/roles.guard";
import { GymContextGuard } from "../../common/guards/gym-context.guard";

@ApiTags("Audit")
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard, GymContextGuard)
@Controller("audit")
export class AuditController {
  constructor(private readonly auditService: AuditService) {}

  @Get()
  @Roles("GYM_ADMIN", "SUPER_ADMIN")
  @ApiOperation({
    summary: "List audit logs filtered by category, action, entity, actor, date, or search query",
  })
  async getAuditLogs(
    @Req() req: { gymId: string },
    @Query("category") category?: string,
    @Query("action") action?: string,
    @Query("entityType") entityType?: string,
    @Query("actorId") actorId?: string,
    @Query("fromDate") fromDate?: string,
    @Query("toDate") toDate?: string,
    @Query("q") q?: string,
    @Query("page") page?: string,
    @Query("limit") limit?: string
  ) {
    return this.auditService.list({
      gymId: req.gymId,
      category,
      action,
      entityType,
      actorId,
      fromDate,
      toDate,
      q,
      page: page ? parseInt(page, 10) : 1,
      limit: limit ? parseInt(limit, 10) : 25,
    });
  }
}
