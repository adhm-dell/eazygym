import { Module } from "@nestjs/common";
import { PrismaService } from "../../prisma/prisma.service";
import { AuditModule } from "../audit/audit.module";
import { LegacyImportController } from "./legacy-import.controller";
import { LegacyImportService } from "./legacy-import.service";

@Module({
  imports: [AuditModule],
  controllers: [LegacyImportController],
  providers: [LegacyImportService, PrismaService],
  exports: [LegacyImportService],
})
export class LegacyImportModule {}
