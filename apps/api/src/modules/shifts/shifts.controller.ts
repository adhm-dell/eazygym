import {
  Controller,
  Get,
  Post,
  Body,
  Param,
  Query,
  UseGuards,
} from "@nestjs/common";
import { ShiftsService } from "./shifts.service";
import { JwtAuthGuard } from "../../common/guards/jwt-auth.guard";
import { RolesGuard } from "../../common/guards/roles.guard";
import { GymContextGuard } from "../../common/guards/gym-context.guard";
import { Roles } from "../../common/decorators/roles.decorator";
import { CurrentUser } from "../../common/decorators/current-user.decorator";
import { ZodValidationPipe } from "../../common/pipes/zod-validation.pipe";
import {
  OpenShiftSchema,
  type OpenShiftDto,
  CloseShiftSchema,
  type CloseShiftDto,
  CloseAllShiftsSchema,
  type CloseAllShiftsDto,
  AdminSettleShiftsSchema,
  type AdminSettleShiftsDto,
} from "@gym/contracts";

@Controller("shifts")
@UseGuards(JwtAuthGuard, RolesGuard, GymContextGuard)
export class ShiftsController {
  constructor(private readonly shiftsService: ShiftsService) {}

  @Post("open")
  @Roles("SUPER_ADMIN", "GYM_ADMIN", "RECEPTION", "BAR_CASHIER")
  async openShift(
    @CurrentUser() user: any,
    @Body(new ZodValidationPipe(OpenShiftSchema)) body: OpenShiftDto
  ) {
    return this.shiftsService.openShift(user.gymId, user.sub, body);
  }

  @Get("current")
  @Roles("SUPER_ADMIN", "GYM_ADMIN", "RECEPTION", "BAR_CASHIER")
  async getCurrentShift(@CurrentUser() user: any) {
    return this.shiftsService.getCurrentShift(user.gymId, user.sub);
  }

  @Post(":id/close")
  @Roles("SUPER_ADMIN", "GYM_ADMIN", "RECEPTION", "BAR_CASHIER")
  async closeShift(
    @CurrentUser() user: any,
    @Param("id") id: string,
    @Body(new ZodValidationPipe(CloseShiftSchema)) body: CloseShiftDto
  ) {
    return this.shiftsService.closeShift(user.gymId, user.sub, user.role, id, body);
  }

  @Post("close-all")
  @Roles("SUPER_ADMIN", "GYM_ADMIN")
  async closeAllShifts(
    @CurrentUser() user: any,
    @Body(new ZodValidationPipe(CloseAllShiftsSchema)) body: CloseAllShiftsDto
  ) {
    return this.shiftsService.closeAllShifts(user.gymId, user.sub, body);
  }

  @Post("admin-settle")
  @Roles("SUPER_ADMIN", "GYM_ADMIN")
  async adminSettleShifts(
    @CurrentUser() user: any,
    @Body(new ZodValidationPipe(AdminSettleShiftsSchema)) body: AdminSettleShiftsDto
  ) {
    return this.shiftsService.adminSettleShifts(user.gymId, user.sub, body);
  }

  @Post("admin-preview-settlement")
  @Roles("SUPER_ADMIN", "GYM_ADMIN")
  async adminPreviewSettlement(
    @CurrentUser() user: any,
    @Body() body: { shiftIds: string[] }
  ) {
    return this.shiftsService.adminPreviewSettlement(user.gymId, body?.shiftIds || []);
  }

  @Get()
  @Roles("SUPER_ADMIN", "GYM_ADMIN")
  async listShifts(
    @CurrentUser() user: any,
    @Query("staffId") staffId?: string,
    @Query("status") status?: string,
    @Query("hasVariance") hasVariance?: string,
    @Query("settled") settled?: string
  ) {
    return this.shiftsService.listShifts(user.gymId, { staffId, status, hasVariance, settled });
  }

  @Get("admin-settlements")
  @Roles("SUPER_ADMIN", "GYM_ADMIN")
  async listAdminSettlements(@CurrentUser() user: any) {
    return this.shiftsService.listAdminSettlements(user.gymId);
  }

  @Get("admin-settlements/:settlementId")
  @Roles("SUPER_ADMIN", "GYM_ADMIN")
  async getAdminSettlement(
    @CurrentUser() user: any,
    @Param("settlementId") settlementId: string
  ) {
    return this.shiftsService.getAdminSettlement(user.gymId, settlementId);
  }

  @Get(":id/report")
  @Roles("SUPER_ADMIN", "GYM_ADMIN", "RECEPTION", "BAR_CASHIER")
  async getShiftReport(
    @CurrentUser() user: any,
    @Param("id") id: string
  ) {
    return this.shiftsService.getShiftReport(user.gymId, id);
  }
}
