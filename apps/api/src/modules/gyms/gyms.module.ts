import { Module } from "@nestjs/common";
import { GymsService } from "./gyms.service";
import { GymsController, SuperAdminGymsController } from "./gyms.controller";
import { PlatformService } from "./platform.service";
import {
  SuperAdminPlatformController,
  PublicPlatformController,
} from "./platform.controller";
import { PrismaService } from "../../prisma/prisma.service";

@Module({
  controllers: [
    GymsController,
    SuperAdminGymsController,
    SuperAdminPlatformController,
    PublicPlatformController,
  ],
  providers: [GymsService, PlatformService, PrismaService],
  exports: [GymsService, PlatformService],
})
export class GymsModule {}
