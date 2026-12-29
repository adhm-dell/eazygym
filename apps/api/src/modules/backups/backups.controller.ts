import {
  Controller,
  Get,
  Post,
  Patch,
  Delete,
  Param,
  Query,
  Body,
  Res,
  UseGuards,
} from "@nestjs/common";
import { ApiTags, ApiOperation, ApiBearerAuth } from "@nestjs/swagger";
import type { Response } from "express";
import { JwtAuthGuard } from "../../common/guards/jwt-auth.guard";
import { RolesGuard } from "../../common/guards/roles.guard";
import { GymContextGuard } from "../../common/guards/gym-context.guard";
import { Roles } from "../../common/decorators/roles.decorator";
import { CurrentUser } from "../../common/decorators/current-user.decorator";
import { ZodValidationPipe } from "../../common/pipes/zod-validation.pipe";
import {
  UpdateBackupConfigSchema,
  type UpdateBackupConfigDto,
} from "@gym/contracts";
import { BackupsService } from "./backups.service";

@ApiTags("Backups")
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard, GymContextGuard)
@Controller("backups")
export class BackupsController {
  constructor(private readonly backupsService: BackupsService) {}

  @Get()
  @Roles("GYM_ADMIN", "SUPER_ADMIN")
  @ApiOperation({ summary: "List all backups and auto-backup config for current gym" })
  async listBackups(@CurrentUser() user: any) {
    return this.backupsService.listBackups(user.gymId);
  }

  @Post("create")
  @Roles("GYM_ADMIN", "SUPER_ADMIN")
  @ApiOperation({ summary: "Create an immediate manual full backup for current gym" })
  async createBackup(@CurrentUser() user: any) {
    return this.backupsService.createBackup(user.gymId, "MANUAL", user.sub);
  }

  @Patch("config")
  @Roles("GYM_ADMIN", "SUPER_ADMIN")
  @ApiOperation({ summary: "Update daily auto-backup toggle and retention days" })
  async updateConfig(
    @CurrentUser() user: any,
    @Body(new ZodValidationPipe(UpdateBackupConfigSchema))
    dto: UpdateBackupConfigDto
  ) {
    return this.backupsService.updateConfig(user.gymId, dto);
  }

  @Get(":id/download")
  @Roles("GYM_ADMIN", "SUPER_ADMIN")
  @ApiOperation({ summary: "Download a gym backup file to local device (json or gz)" })
  async downloadBackup(
    @CurrentUser() user: any,
    @Param("id") id: string,
    @Query("format") format: string | undefined,
    @Res() res: Response
  ) {
    const resolvedFormat: "gz" | "json" = format === "gz" ? "gz" : "json";
    const file = await this.backupsService.getBackupDownload(
      user.gymId,
      id,
      resolvedFormat
    );
    res.setHeader("Content-Type", file.contentType);
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="${file.fileName}"`
    );
    res.setHeader("Content-Length", String(file.buffer.length));
    res.send(file.buffer);
  }

  @Delete(":id")
  @Roles("GYM_ADMIN", "SUPER_ADMIN")
  @ApiOperation({ summary: "Delete a backup file and record" })
  async deleteBackup(@CurrentUser() user: any, @Param("id") id: string) {
    return this.backupsService.deleteBackup(user.gymId, id);
  }
}
