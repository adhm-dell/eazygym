import { Module } from "@nestjs/common";
import { APP_GUARD } from "@nestjs/core";
import { JwtModule } from "@nestjs/jwt";
import { ScheduleModule } from "@nestjs/schedule";
import { PrismaService } from "./prisma/prisma.service";
import { ENV } from "./config/env";

import { JwtAuthGuard } from "./common/guards/jwt-auth.guard";
import { RolesGuard } from "./common/guards/roles.guard";
import { GymContextGuard } from "./common/guards/gym-context.guard";

import { AuthModule } from "./modules/auth/auth.module";
import { GymsModule } from "./modules/gyms/gyms.module";
import { StaffModule } from "./modules/staff/staff.module";
import { MembersModule } from "./modules/members/members.module";
import { WalletModule } from "./modules/wallet/wallet.module";
import { PlansModule } from "./modules/plans/plans.module";
import { ServicesModule } from "./modules/services/services.module";
import { ProductsModule } from "./modules/products/products.module";
import { PromotionsModule } from "./modules/promotions/promotions.module";
import { InvoicesModule } from "./modules/invoices/invoices.module";
import { SubscriptionsModule } from "./modules/subscriptions/subscriptions.module";
import { AccessModule } from "./modules/access/access.module";
import { ClassesModule } from "./modules/classes/classes.module";
import { ShiftsModule } from "./modules/shifts/shifts.module";
import { ExpensesModule } from "./modules/expenses/expenses.module";
import { VouchersModule } from "./modules/vouchers/vouchers.module";
import { VisitorsModule } from "./modules/visitors/visitors.module";
import { CommissionsModule } from "./modules/commissions/commissions.module";
import { PayrollModule } from "./modules/payroll/payroll.module";
import { NotificationsModule } from "./modules/notifications/notifications.module";
import { ReportsModule } from "./modules/reports/reports.module";
import { AuditModule } from "./modules/audit/audit.module";
import { JobsModule } from "./modules/jobs/jobs.module";
import { NumberingModule } from "./modules/numbering/numbering.module";
import { CoachOpsModule } from "./modules/coach-ops/coach-ops.module";
import { DashboardModule } from "./modules/dashboard/dashboard.module";
import { SetupModule } from "./modules/setup/setup.module";
import { TrainingModule } from "./modules/training/training.module";
import { ChatModule } from "./modules/chat/chat.module";
import { OnlinePaymentsModule } from "./modules/online-payments/online-payments.module";
import { RealtimeModule } from "./modules/realtime/realtime.module";
import { BackupsModule } from "./modules/backups/backups.module";
import { LegacyImportModule } from "./modules/legacy-import/legacy-import.module";
import { ReviewsModule } from "./modules/reviews/reviews.module";
import { AppController } from "./app.controller";

@Module({
  imports: [
    ScheduleModule.forRoot(),
    JwtModule.register({
      global: true,
      secret: ENV.JWT_SECRET,
      signOptions: { expiresIn: "7d" },
    }),
    NumberingModule,
    RealtimeModule,
    AuditModule,
    AuthModule,
    GymsModule,
    StaffModule,
    MembersModule,
    WalletModule,
    PlansModule,
    ServicesModule,
    ProductsModule,
    PromotionsModule,
    InvoicesModule,
    SubscriptionsModule,
    AccessModule,
    ClassesModule,
    ShiftsModule,
    ExpensesModule,
    VouchersModule,
    VisitorsModule,
    CoachOpsModule,
    CommissionsModule,
    PayrollModule,
    NotificationsModule,
    ReportsModule,
    JobsModule,
    DashboardModule,
    SetupModule,
    TrainingModule,
    ChatModule,
    OnlinePaymentsModule,
    BackupsModule,
    LegacyImportModule,
    ReviewsModule,
  ],
  controllers: [AppController],
  providers: [
    PrismaService,
    {
      provide: APP_GUARD,
      useClass: JwtAuthGuard,
    },
    {
      provide: APP_GUARD,
      useClass: RolesGuard,
    },
    {
      provide: APP_GUARD,
      useClass: GymContextGuard,
    },
  ],
})
export class AppModule {}
