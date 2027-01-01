import {
  Controller,
  Post,
  Body,
  UseGuards,
  UseInterceptors,
  UploadedFile,
  BadRequestException,
} from "@nestjs/common";
import { FileInterceptor } from "@nestjs/platform-express";
import { ApiTags, ApiOperation, ApiBearerAuth, ApiConsumes } from "@nestjs/swagger";
import { diskStorage } from "multer";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { randomUUID } from "crypto";
import { JwtAuthGuard } from "../../common/guards/jwt-auth.guard";
import { RolesGuard } from "../../common/guards/roles.guard";
import { GymContextGuard } from "../../common/guards/gym-context.guard";
import { Roles } from "../../common/decorators/roles.decorator";
import { CurrentUser } from "../../common/decorators/current-user.decorator";
import {
  LegacyImportService,
  type LegacyImportOptions,
} from "./legacy-import.service";

const multerSqlOptions = {
  storage: diskStorage({
    destination: (_req, _file, cb) => {
      const dir = path.join(os.tmpdir(), "eazygym-legacy-import");
      fs.mkdirSync(dir, { recursive: true });
      cb(null, dir);
    },
    filename: (_req, file, cb) => {
      const ext = path.extname(file.originalname || ".sql").toLowerCase() || ".sql";
      cb(null, `${randomUUID()}${ext}`);
    },
  }),
  limits: {
    fileSize: 150 * 1024 * 1024, // 150 MB max SQL dump
  },
  fileFilter: (_req: any, file: Express.Multer.File, cb: any) => {
    const ext = path.extname(file.originalname || "").toLowerCase();
    if (ext !== ".sql" && ext !== ".txt") {
      return cb(
        new BadRequestException("يُسمح فقط برفع ملفات بامتداد .sql"),
        false
      );
    }
    cb(null, true);
  },
};

function parseOptionsField(raw: unknown): LegacyImportOptions {
  if (!raw) return {};
  if (typeof raw === "object") return raw as LegacyImportOptions;
  if (typeof raw === "string") {
    try {
      return JSON.parse(raw) as LegacyImportOptions;
    } catch {
      throw new BadRequestException("صيغة خيارات الاستيراد غير صالحة (JSON)");
    }
  }
  return {};
}

@ApiTags("Legacy Import")
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard, GymContextGuard)
@Controller("legacy-import")
export class LegacyImportController {
  constructor(private readonly legacyImportService: LegacyImportService) {}

  @Post("preview")
  @Roles("GYM_ADMIN", "SUPER_ADMIN")
  @ApiConsumes("multipart/form-data")
  @ApiOperation({
    summary: "Dry-run preview of a legacy Gym_db.sql file before importing into current gym",
  })
  @UseInterceptors(FileInterceptor("file", multerSqlOptions))
  async previewImport(
    @CurrentUser() user: any,
    @UploadedFile() file: Express.Multer.File | undefined,
    @Body("options") optionsRaw?: string
  ) {
    if (!file?.path) {
      throw new BadRequestException("يرجى اختيار ملف SQL لرفعه وفحصه");
    }
    try {
      const options = parseOptionsField(optionsRaw);
      return await this.legacyImportService.preview(user.gymId, file.path, options);
    } finally {
      fs.promises.unlink(file.path).catch(() => {});
    }
  }

  @Post("execute")
  @Roles("GYM_ADMIN", "SUPER_ADMIN")
  @ApiConsumes("multipart/form-data")
  @ApiOperation({
    summary: "Import members, accounts, plans, coaches, and current subscriptions from legacy Gym_db.sql",
  })
  @UseInterceptors(FileInterceptor("file", multerSqlOptions))
  async executeImport(
    @CurrentUser() user: any,
    @UploadedFile() file: Express.Multer.File | undefined,
    @Body("options") optionsRaw?: string
  ) {
    if (!file?.path) {
      throw new BadRequestException("يرجى اختيار ملف SQL لرفعه وتنفيذ الاستيراد");
    }
    try {
      const options = parseOptionsField(optionsRaw);
      return await this.legacyImportService.execute(
        user.gymId,
        user.sub,
        file.path,
        options
      );
    } finally {
      fs.promises.unlink(file.path).catch(() => {});
    }
  }
}
