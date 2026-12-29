import { Module } from "@nestjs/common";
import { PrismaService } from "../../prisma/prisma.service";
import { InvoicesModule } from "../invoices/invoices.module";
import { NotificationsModule } from "../notifications/notifications.module";
import { OnlinePaymentsController } from "./online-payments.controller";
import { OnlinePaymentsService } from "./online-payments.service";

@Module({
  imports: [InvoicesModule, NotificationsModule],
  controllers: [OnlinePaymentsController],
  providers: [OnlinePaymentsService, PrismaService],
  exports: [OnlinePaymentsService],
})
export class OnlinePaymentsModule {}
