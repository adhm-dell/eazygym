import { Module } from "@nestjs/common";
import { JobsController } from "./jobs.controller";
import { JobsService } from "./jobs.service";
import { PrismaService } from "../../prisma/prisma.service";
import { NotificationsModule } from "../notifications/notifications.module";
import { OnlinePaymentsModule } from "../online-payments/online-payments.module";
import { BackupsModule } from "../backups/backups.module";

@Module({
  imports: [NotificationsModule, OnlinePaymentsModule, BackupsModule],
  controllers: [JobsController],
  providers: [JobsService, PrismaService],
  exports: [JobsService],
})
export class JobsModule {}
