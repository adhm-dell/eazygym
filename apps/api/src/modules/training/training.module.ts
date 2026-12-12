import { Module } from "@nestjs/common";
import { PrismaService } from "../../prisma/prisma.service";
import { NotificationsModule } from "../notifications/notifications.module";
import { AiCoachingService } from "./ai-coaching.service";
import { TrainingService } from "./training.service";
import { TrainingController } from "./training.controller";

@Module({
  imports: [NotificationsModule],
  controllers: [TrainingController],
  providers: [AiCoachingService, TrainingService, PrismaService],
  exports: [AiCoachingService, TrainingService],
})
export class TrainingModule {}
