import { Module } from "@nestjs/common";
import { ClassesService } from "./classes.service";
import { ClassesController } from "./classes.controller";
import { PrismaService } from "../../prisma/prisma.service";
import { AuditModule } from "../audit/audit.module";
import { CommissionsModule } from "../commissions/commissions.module";

@Module({
  imports: [AuditModule, CommissionsModule],
  controllers: [ClassesController],
  providers: [ClassesService, PrismaService],
  exports: [ClassesService],
})
export class ClassesModule {}
