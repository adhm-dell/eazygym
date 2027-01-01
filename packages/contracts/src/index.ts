import { z } from "zod";
import type { PlanKind, AccessReason } from "@gym/domain";

// ---------------------------------------------------------------------------
// Enums
// ---------------------------------------------------------------------------

export const StaffRoleSchema = z.enum([
  "SUPER_ADMIN",
  "GYM_ADMIN",
  "RECEPTION",
  "BAR_CASHIER",
  "COACH",
]);
export type StaffRole = z.infer<typeof StaffRoleSchema>;

export const UserRoleSchema = z.enum([
  "SUPER_ADMIN",
  "GYM_ADMIN",
  "RECEPTION",
  "BAR_CASHIER",
  "COACH",
  "MEMBER",
]);
export type UserRole = z.infer<typeof UserRoleSchema>;

export const PlanKindSchema = z.enum(["GYM", "PT", "CLASS"]);

export const SubscriptionStatusSchema = z.enum([
  "PENDING_PAYMENT",
  "ACTIVE",
  "FROZEN",
  "SUSPENDED_UNPAID",
  "EXPIRED",
  "CANCELLED",
]);
export type SubscriptionStatus = z.infer<typeof SubscriptionStatusSchema>;

export const PaymentMethodSchema = z.enum([
  "CASH",
  "INSTAPAY",
  "CARD",
  "WALLET",
]);
export type PaymentMethod = z.infer<typeof PaymentMethodSchema>;

export const InvoiceStatusSchema = z.enum(["OPEN", "PAID", "VOID"]);
export type InvoiceStatus = z.infer<typeof InvoiceStatusSchema>;

export const ShiftStatusSchema = z.enum(["OPEN", "CLOSED"]);
export type ShiftStatus = z.infer<typeof ShiftStatusSchema>;

// ---------------------------------------------------------------------------
// Auth DTOs
// ---------------------------------------------------------------------------

export const LoginRequestSchema = z.object({
  email: z.string().email(),
  password: z.string().min(6),
});
export type LoginRequest = z.infer<typeof LoginRequestSchema>;

export const MemberLoginRequestSchema = z.object({
  phone: z.string().min(4),
  password: z.string().min(4),
});
export type MemberLoginRequest = z.infer<typeof MemberLoginRequestSchema>;

export const SetMemberPasswordSchema = z.object({
  password: z.string().min(4),
});
export type SetMemberPasswordDto = z.infer<typeof SetMemberPasswordSchema>;

export const CreateStaffSchema = z.object({
  name: z.string().min(1),
  email: z.string().email(),
  phone: z.string().optional(),
  role: StaffRoleSchema,
  baseSalary: z.number().int().nonnegative().optional(),
  password: z.string().min(10),
});
export type CreateStaffDto = z.infer<typeof CreateStaffSchema>;

export const UpdateStaffSchema = z.object({
  name: z.string().optional(),
  phone: z.string().optional(),
  role: StaffRoleSchema.optional(),
  baseSalary: z.number().int().nonnegative().optional(),
  isActive: z.boolean().optional(),
  password: z.string().min(6).optional(),
});
export type UpdateStaffDto = z.infer<typeof UpdateStaffSchema>;

export const BulkUpdateStaffSchema = z
  .object({
    ids: z.array(z.string().min(1)).min(1),
    isActive: z.boolean().optional(),
    role: StaffRoleSchema.optional(),
    baseSalary: z.number().int().nonnegative().optional(),
  })
  .refine(
    (v) => v.isActive !== undefined || v.role !== undefined || v.baseSalary !== undefined,
    { message: "At least one field (isActive, role, or baseSalary) must be provided" }
  );
export type BulkUpdateStaffDto = z.infer<typeof BulkUpdateStaffSchema>;

export const UpdateGymSettingsSchema = z.object({
  name: z.string().optional(),
  defaultMinUpfrontPercent: z.number().min(0).max(100).optional(),
  defaultDueAfterDays: z.number().int().nonnegative().nullable().optional(),
  defaultDueAfterPercent: z.number().min(0).max(100).nullable().optional(),
  classEntryMode: z.enum(["RECEPTION_STARTS", "SCHEDULED"]).optional(),
  classCheckinEarlyMinutes: z.number().int().nonnegative().optional(),
  classCommissionPercent: z.number().min(0).max(100).optional(),
  expiryNotifyDays: z.array(z.number().int().nonnegative()).optional(),
  maxCoachBreaksPerDay: z.number().int().nonnegative().optional(),
  coachBreakDurationMinutes: z.number().int().nonnegative().optional(),
  freeSessionsOnFitnessProfile: z.number().int().nonnegative().optional(),
  manualDiscountLimitPercent: z.number().min(0).max(100).optional(),
  aiPlansEnabled: z.boolean().optional(),
  aiPlanPrice: z.number().int().nonnegative().optional(),
  aiPlanDurationDays: z.number().int().min(1).max(365).optional(),
  aiPlanDailyLimit: z.number().int().min(0).max(100).optional(),
  timezone: z.string().optional(),
});
export type UpdateGymSettingsDto = z.infer<typeof UpdateGymSettingsSchema>;

export const AuditQuerySchema = z.object({
  entityType: z.string().optional(),
  actorId: z.string().optional(),
  fromDate: z.string().optional(),
  toDate: z.string().optional(),
  page: z.coerce.number().int().positive().default(1),
  limit: z.coerce.number().int().positive().max(100).default(20),
});
export type AuditQueryDto = z.infer<typeof AuditQuerySchema>;

export const AuthUserDtoSchema = z.object({
  id: z.string(),
  gymId: z.string().nullable(),
  name: z.string(),
  email: z.string().email(),
  role: StaffRoleSchema,
});
export type AuthUserDto = z.infer<typeof AuthUserDtoSchema>;

export const AuthResponseSchema = z.object({
  accessToken: z.string(),
  user: AuthUserDtoSchema,
});
export type AuthResponse = z.infer<typeof AuthResponseSchema>;

// ---------------------------------------------------------------------------
// Member DTOs
// ---------------------------------------------------------------------------

export const CreateMemberSchema = z.object({
  code: z.string().trim().min(1).max(64).optional(),
  name: z.string().min(2),
  phone: z.string().min(10),
  email: z.string().email().optional().nullable(),
  birthDate: z.string().optional().nullable(),
  gender: z.enum(["MALE", "FEMALE"]).optional().nullable(),
  notes: z.string().optional().nullable(),
  photoUrl: z.string().optional().nullable(),
});
export type CreateMemberDto = z.infer<typeof CreateMemberSchema>;

export const UpdateMemberSchema = z.object({
  code: z.string().trim().min(1).max(64).optional(),
  name: z.string().min(2).optional(),
  phone: z.string().min(10).optional(),
  email: z.string().email().optional().nullable(),
  birthDate: z.string().optional().nullable(),
  gender: z.enum(["MALE", "FEMALE"]).optional().nullable(),
  notes: z.string().optional().nullable(),
  photoUrl: z.string().optional().nullable(),
});
export type UpdateMemberDto = z.infer<typeof UpdateMemberSchema>;

export const BlockMemberSchema = z.object({
  reason: z.string().min(1),
});
export type BlockMemberDto = z.infer<typeof BlockMemberSchema>;

export const MemberDtoSchema = z.object({
  id: z.string(),
  gymId: z.string(),
  code: z.string(),
  name: z.string(),
  phone: z.string(),
  email: z.string().nullable(),
  birthDate: z.string().nullable(),
  gender: z.string().nullable(),
  notes: z.string().nullable(),
  isBlocked: z.boolean(),
  blockedReason: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type MemberDto = z.infer<typeof MemberDtoSchema>;

// ---------------------------------------------------------------------------
// Subscription Management & Actions DTOs
// ---------------------------------------------------------------------------

export const FreezeSubscriptionSchema = z.object({
  days: z.number().int().min(1).optional(),
  startsAt: z.string().optional(),
  reason: z.string().optional().nullable(),
});
export type FreezeSubscriptionDto = z.infer<typeof FreezeSubscriptionSchema>;

export const UnfreezeSubscriptionSchema = z.object({
  endedAt: z.string().optional(),
});
export type UnfreezeSubscriptionDto = z.infer<
  typeof UnfreezeSubscriptionSchema
>;

export const CancelSubscriptionSchema = z.object({
  reason: z.string().min(1),
});
export type CancelSubscriptionDto = z.infer<typeof CancelSubscriptionSchema>;

export const ChangeCoachSchema = z.object({
  newCoachId: z.string().min(1),
  effectiveAt: z.string().optional(),
  reason: z.string().optional().nullable(),
});
export type ChangeCoachDto = z.infer<typeof ChangeCoachSchema>;

export const ChangeClassSlotSchema = z.object({
  classSlotIds: z.array(z.string().min(1)).min(1),
  reason: z.string().optional().nullable(),
});
export type ChangeClassSlotDto = z.infer<typeof ChangeClassSlotSchema>;

export const LogPtSessionSchema = z.object({
  notes: z.string().optional().nullable(),
});
export type LogPtSessionDto = z.infer<typeof LogPtSessionSchema>;

// ---------------------------------------------------------------------------
// Visitor Invitations DTOs
// ---------------------------------------------------------------------------

export const CreateVisitorSchema = z.object({
  name: z.string().min(2),
  phone: z.string().min(10),
  nationalId: z.string().trim().min(6).max(20).optional().nullable(),
  notes: z.string().optional().nullable(),
});
export type CreateVisitorDto = z.infer<typeof CreateVisitorSchema>;

export const CheckInVisitorSchema = z.object({
  visitorId: z.string().optional().nullable(),
  invitedByMemberId: z.string().min(1),
  subscriptionId: z.string().optional().nullable(),
  newVisitor: z
    .object({
      name: z.string().min(1),
      phone: z.string().min(1),
      nationalId: z.string().trim().min(6).max(20).optional().nullable(),
      notes: z.string().optional().nullable(),
    })
    .optional()
    .nullable(),
  guestMemberId: z.string().optional().nullable(),
});
export type CheckInVisitorDto = z.infer<typeof CheckInVisitorSchema>;

export const VisitorDtoSchema = z.object({
  id: z.string(),
  gymId: z.string(),
  name: z.string(),
  phone: z.string(),
  nationalId: z.string().nullable().optional(),
  notes: z.string().nullable(),
  createdAt: z.string(),
});
export type VisitorDto = z.infer<typeof VisitorDtoSchema>;

// ---------------------------------------------------------------------------
// Access / Scan DTOs
// ---------------------------------------------------------------------------

export const ScanRequestSchema = z.object({
  code: z.string().min(1),
  timestamp: z.string().optional(),
  subscriptionId: z.string().optional(),
  confirmDuplicate: z.boolean().optional(),
});
export type ScanRequest = z.infer<typeof ScanRequestSchema>;

export const ScanResponseSchema = z.object({
  allowed: z.boolean(),
  reason: z.string(),
  member: MemberDtoSchema.optional(),
  planName: z.string().optional(),
  daysLeft: z.number().optional(),
  expiringSoon: z.boolean().optional(),
  hasMultipleSubscriptions: z.boolean().optional(),
  activeSubscriptions: z.array(z.any()).optional(),
});
export type ScanResponse = z.infer<typeof ScanResponseSchema>;

// ---------------------------------------------------------------------------
// Shift DTOs
// ---------------------------------------------------------------------------

export const OpenShiftSchema = z.object({
  openingCash: z.number().int().min(0), // in integer piasters
});
export type OpenShiftDto = z.infer<typeof OpenShiftSchema>;

export const CloseShiftSchema = z.object({
  countedCash: z.number().int().min(0), // in integer piasters
  note: z.string().optional(),
});
export type CloseShiftDto = z.infer<typeof CloseShiftSchema>;

export const AdminSettleShiftsSchema = z.object({
  shiftIds: z.array(z.string()).min(1, "يرجى اختيار وردية واحدة على الأقل"),
  collectedCash: z.number().int().min(0).optional(),
  note: z.string().optional(),
});
export type AdminSettleShiftsDto = z.infer<typeof AdminSettleShiftsSchema>;

export const ShiftDtoSchema = z.object({
  id: z.string(),
  gymId: z.string(),
  staffId: z.string(),
  status: ShiftStatusSchema,
  openedAt: z.string(),
  closedAt: z.string().nullable(),
  openingCash: z.number().int(),
  expectedCash: z.number().int().nullable(),
  countedCash: z.number().int().nullable(),
  variance: z.number().int().nullable(),
  note: z.string().nullable(),
  isSettled: z.boolean().optional(),
  settledAt: z.string().nullable().optional(),
  settledById: z.string().nullable().optional(),
  settledByName: z.string().nullable().optional(),
  settledNote: z.string().nullable().optional(),
});
export type ShiftDto = z.infer<typeof ShiftDtoSchema>;

// ---------------------------------------------------------------------------
// POS & Invoicing DTOs
// ---------------------------------------------------------------------------

export const InvoiceItemKindSchema = z.enum([
  "SUBSCRIPTION",
  "SERVICE",
  "PRODUCT",
]);
export type InvoiceItemKind = z.infer<typeof InvoiceItemKindSchema>;

export const CreateInvoiceItemSchema = z.object({
  kind: InvoiceItemKindSchema,
  planId: z.string().optional(),
  serviceId: z.string().optional(),
  productId: z.string().optional(),
  coachId: z.string().optional().nullable(),
  isAiPlan: z.boolean().optional(),
  description: z.string().trim().min(1).optional(),
  quantity: z.number().int().min(1),
  unitPrice: z.number().int().min(0).optional(),
  subscription: z
    .object({
      startDate: z.string().optional(),
      coachId: z.string().optional(),
      classSlotIds: z.array(z.string()).optional(),
      freezeMaxCount: z.number().int().min(0).optional(),
      freezeMaxTotalDays: z.number().int().min(0).optional(),
      bundleId: z.string().optional(),
      skipFitnessRotation: z.boolean().optional(),
      countInRotation: z.boolean().optional(),
      overrideReason: z.string().trim().max(300).optional().nullable(),
    })
    .optional(),
});
export type CreateInvoiceItemDto = z.infer<typeof CreateInvoiceItemSchema>;

export const PaymentRowSchema = z.object({
  method: PaymentMethodSchema,
  amount: z.number().int().min(1),
  reference: z.string().optional().nullable(),
  isInternalWallet: z.boolean().optional(),
});
export type PaymentRowDto = z.infer<typeof PaymentRowSchema>;

export const InvoiceVisitorInputSchema = z.object({
  id: z.string().optional().nullable(),
  name: z.string().trim().min(2),
  phone: z.string().trim().min(10),
  nationalId: z.string().trim().min(6).max(20).optional().nullable(),
  notes: z.string().optional().nullable(),
});
export type InvoiceVisitorInputDto = z.infer<typeof InvoiceVisitorInputSchema>;

export const CreateInvoiceSchema = z.object({
  memberId: z.string().optional().nullable(),
  visitor: InvoiceVisitorInputSchema.optional().nullable(),
  checkInVisitor: z.boolean().optional(),
  items: z.array(CreateInvoiceItemSchema).min(1),
  promotionCode: z.string().optional().nullable(),
  promotionId: z.string().optional().nullable(),
  manualDiscount: z
    .object({
      amount: z.number().int().min(0),
      note: z.string(),
    })
    .optional()
    .nullable(),
  payments: z.array(PaymentRowSchema).default([]),
  useWallet: z.boolean().default(true),
  note: z.string().optional().nullable(),
});
export type CreateInvoiceDto = z.infer<typeof CreateInvoiceSchema>;

export const CollectPaymentSchema = z.object({
  payments: z.array(PaymentRowSchema).min(1),
});
export type CollectPaymentDto = z.infer<typeof CollectPaymentSchema>;

export const VoucherTypeSchema = z.enum(["RECEIPT", "DISBURSEMENT"]);
export type VoucherType = z.infer<typeof VoucherTypeSchema>;

export const CreateVoucherSchema = z.object({
  type: VoucherTypeSchema,
  memberId: z.string().optional().nullable(),
  method: z.enum(["CASH", "INSTAPAY", "CARD", "WALLET"]),
  amount: z.number().int().min(1),
  reason: z.string().min(1),
  creditToWallet: z.boolean().optional(),
  reference: z.string().optional().nullable(),
});
export type CreateVoucherDto = z.infer<typeof CreateVoucherSchema>;

// ---------------------------------------------------------------------------
// Shift & Expense DTOs
// ---------------------------------------------------------------------------

export const AdminCloseAllShiftsSchema = z.object({
  note: z.string().min(1),
});
export type AdminCloseAllShiftsDto = z.infer<typeof AdminCloseAllShiftsSchema>;

export const ExpenseCategorySchema = z.enum([
  "CLEANING",
  "MAINTENANCE",
  "OFFICE_SUPPLIES",
  "BEVERAGES",
  "MARKETING",
  "OTHER",
]);
export type ExpenseCategory = z.infer<typeof ExpenseCategorySchema>;

export const CreateExpenseSchema = z.object({
  category: z.string().min(1),
  amount: z.number().int().min(1),
  description: z.string().optional().nullable(),
  paidFromDrawer: z.boolean().default(true),
});
export type CreateExpenseDto = z.infer<typeof CreateExpenseSchema>;

export const VoidExpenseSchema = z.object({
  voidReason: z.string().min(1),
});
export type VoidExpenseDto = z.infer<typeof VoidExpenseSchema>;

// ---------------------------------------------------------------------------
// Common DTOs
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// Health & Catalog DTOs
// ---------------------------------------------------------------------------

export const PlanIncludedServiceItemSchema = z.object({
  serviceId: z.string(),
  quantity: z.number().int().nonnegative().nullable().optional(),
});
export type PlanIncludedServiceItemDto = z.infer<
  typeof PlanIncludedServiceItemSchema
>;

export const CreatePlanSchema = z.object({
  name: z.string().min(1),
  kind: PlanKindSchema,
  category: z.string().trim().max(100).nullable().optional(),
  price: z.number().int().nonnegative(),
  durationDays: z.number().int().positive(),
  grantsFloorAccess: z.boolean().optional(),
  totalSessions: z.number().int().positive().nullable().optional(),
  sessionsPerWeek: z.number().int().positive().nullable().optional(),
  classScheduleId: z.string().nullable().optional(),
  freezeMaxCount: z.number().int().nonnegative().default(0),
  freezeMaxTotalDays: z.number().int().nonnegative().default(0),
  minUpfrontPercent: z.number().min(0).max(100).nullable().optional(),
  dueAfterDays: z.number().int().nonnegative().nullable().optional(),
  dueAfterPercent: z.number().min(0).max(100).nullable().optional(),
  maxInvitations: z.number().int().nonnegative().default(0),
  freePtSessions: z.number().int().nonnegative().default(0),
  commissionable: z.boolean().optional(),
  commissionBasePrice: z.number().int().nonnegative().nullable().optional(),
  commissionMilestones: z.number().int().positive().default(1),
  isActive: z.boolean().optional(),
  includedServices: z.array(PlanIncludedServiceItemSchema).optional(),
});
export type CreatePlanDto = z.infer<typeof CreatePlanSchema>;

export const UpdatePlanSchema = CreatePlanSchema.partial();
export type UpdatePlanDto = z.infer<typeof UpdatePlanSchema>;

export const CreateServiceSchema = z.object({
  name: z.string().min(1),
  price: z.number().int().nonnegative(),
  sellableAtPos: z.boolean().default(true),
});
export type CreateServiceDto = z.infer<typeof CreateServiceSchema>;

export const UpdateServiceSchema = z.object({
  name: z.string().optional(),
  price: z.number().int().nonnegative().optional(),
  sellableAtPos: z.boolean().optional(),
  isActive: z.boolean().optional(),
});
export type UpdateServiceDto = z.infer<typeof UpdateServiceSchema>;

export const RecordServiceUsageSchema = z.object({
  memberId: z.string().min(1),
  serviceId: z.string().min(1),
  subscriptionId: z.string().optional().nullable(),
  usedAt: z.string().optional(),
});
export type RecordServiceUsageDto = z.infer<typeof RecordServiceUsageSchema>;

export const CreateProductSchema = z.object({
  name: z.string().min(1),
  price: z.number().int().nonnegative(),
  stock: z.number().int().nonnegative().default(0),
});
export type CreateProductDto = z.infer<typeof CreateProductSchema>;

export const UpdateProductSchema = z.object({
  name: z.string().optional(),
  price: z.number().int().nonnegative().optional(),
  stock: z.number().int().nonnegative().optional(),
  isActive: z.boolean().optional(),
});
export type UpdateProductDto = z.infer<typeof UpdateProductSchema>;

export const PromotionTypeSchema = z.enum(["PERCENT", "FIXED"]);
export type PromotionType = z.infer<typeof PromotionTypeSchema>;

export const CreatePromotionSchema = z.object({
  name: z.string().min(1),
  code: z.string().nullable().optional(),
  type: PromotionTypeSchema,
  value: z.number().nonnegative(),
  maxDiscount: z.number().int().nonnegative().nullable().optional(),
  minSubtotal: z.number().int().nonnegative().nullable().optional(),
  itemKinds: z
    .array(z.enum(["SUBSCRIPTION", "SERVICE", "PRODUCT"]))
    .default([]),
  planIds: z.array(z.string()).default([]),
  startsAt: z.string().nullable().optional(),
  endsAt: z.string().nullable().optional(),
  maxUses: z.number().int().positive().nullable().optional(),
  perMemberLimit: z.number().int().positive().nullable().optional(),
});
export type CreatePromotionDto = z.infer<typeof CreatePromotionSchema>;

export const UpdatePromotionSchema = CreatePromotionSchema.partial().extend({
  isActive: z.boolean().optional(),
});
export type UpdatePromotionDto = z.infer<typeof UpdatePromotionSchema>;

export const CartItemSchema = z.object({
  id: z.string(),
  kind: z.enum(["SUBSCRIPTION", "SERVICE", "PRODUCT"]),
  planId: z.string().nullable().optional(),
  total: z.number().int().nonnegative(),
});
export type CartItemDto = z.infer<typeof CartItemSchema>;

export const PromotionPreviewSchema = z.object({
  promotionId: z.string().optional(),
  code: z.string().optional(),
  memberId: z.string().optional(),
  items: z.array(CartItemSchema).min(1),
});
export type PromotionPreviewDto = z.infer<typeof PromotionPreviewSchema>;

// ---------------------------------------------------------------------------
// Classes & Exceptions DTOs
// ---------------------------------------------------------------------------

export const CreateClassScheduleSchema = z.object({
  name: z.string().min(1),
  coachId: z.string().min(1),
  dayOfWeek: z.number().int().min(0).max(6),
  startTime: z.string().regex(/^\d{2}:\d{2}$/),
  endTime: z.string().regex(/^\d{2}:\d{2}$/),
  capacity: z.number().int().positive().default(20),
});
export type CreateClassScheduleDto = z.infer<typeof CreateClassScheduleSchema>;

export const UpdateClassScheduleSchema =
  CreateClassScheduleSchema.partial().extend({
    isActive: z.boolean().optional(),
  });
export type UpdateClassScheduleDto = z.infer<typeof UpdateClassScheduleSchema>;

export const CreateClassExceptionSchema = z.object({
  date: z.string(), // YYYY-MM-DD
  isCancelled: z.boolean().default(false),
  newStartTime: z
    .string()
    .regex(/^\d{2}:\d{2}$/)
    .optional()
    .nullable(),
  newEndTime: z
    .string()
    .regex(/^\d{2}:\d{2}$/)
    .optional()
    .nullable(),
  substituteCoachId: z.string().optional().nullable(),
});
export type CreateClassExceptionDto = z.infer<
  typeof CreateClassExceptionSchema
>;

export const StartClassSchema = z.object({
  actualCoachId: z.string().optional().nullable(),
  note: z.string().optional().nullable(),
});
export type StartClassDto = z.infer<typeof StartClassSchema>;

export const CloseAllShiftsSchema = z.object({
  note: z.string().min(1),
});
export type CloseAllShiftsDto = z.infer<typeof CloseAllShiftsSchema>;

// ---------------------------------------------------------------------------
// Coach Operations DTOs (B07 & Phase 10)
// ---------------------------------------------------------------------------

export const CreateCoachShiftSchema = z.object({
  coachId: z.string().min(1),
  dayOfWeek: z.number().int().min(0).max(6),
  startTime: z.string().regex(/^\d{2}:\d{2}$/),
  endTime: z.string().regex(/^\d{2}:\d{2}$/),
});
export type CreateCoachShiftDto = z.infer<typeof CreateCoachShiftSchema>;

export const CreateCoachWeeklyScheduleSchema = z.object({
  coachId: z.string().min(1),
  daysOfWeek: z.array(z.number().int().min(0).max(6)).min(1),
  startTime: z.string().regex(/^\d{2}:\d{2}$/),
  endTime: z.string().regex(/^\d{2}:\d{2}$/),
  replaceExisting: z.boolean().optional().default(true),
});
export type CreateCoachWeeklyScheduleDto = z.infer<
  typeof CreateCoachWeeklyScheduleSchema
>;

export const UpdateCoachShiftSchema = CreateCoachShiftSchema.partial().extend({
  isActive: z.boolean().optional(),
});
export type UpdateCoachShiftDto = z.infer<typeof UpdateCoachShiftSchema>;

export const RequestCoachBreakSchema = z.object({
  coachId: z.string().min(1),
  reason: z.string().optional().nullable(),
});
export type RequestCoachBreakDto = z.infer<typeof RequestCoachBreakSchema>;

export const RejectCoachBreakSchema = z.object({
  reason: z.string().min(1),
});
export type RejectCoachBreakDto = z.infer<typeof RejectCoachBreakSchema>;

export const NotifyBreakReturnSchema = z.object({
  coachId: z.string().min(1),
});
export type NotifyBreakReturnDto = z.infer<typeof NotifyBreakReturnSchema>;

export const UpdateFitnessProfileSchema = z.object({
  goals: z.string().optional().nullable(),
  medicalConditions: z.string().optional().nullable(),
  injuries: z.string().optional().nullable(),
  previousGymExperience: z.string().optional().nullable(),
  notes: z.string().optional().nullable(),
});
export type UpdateFitnessProfileDto = z.infer<
  typeof UpdateFitnessProfileSchema
>;

export const FitnessAssessmentMetricsSchema = z.object({
  weight: z.number().optional(),
  bodyFatPercent: z.number().optional(),
  muscleMass: z.number().optional(),
  waterPercent: z.number().optional(),
  visceralFatLevel: z.number().optional(),
  bmr: z.number().optional(),
  notes: z.string().optional(),
});
export type FitnessAssessmentMetrics = z.infer<
  typeof FitnessAssessmentMetricsSchema
>;

export const CreateFitnessAssessmentSchema = z.object({
  metrics: FitnessAssessmentMetricsSchema,
  assessmentDate: z.string().optional(),
});
export type CreateFitnessAssessmentDto = z.infer<
  typeof CreateFitnessAssessmentSchema
>;

export const AssignFitnessProfileSchema = z.object({
  coachId: z.string().min(1),
  countInRotation: z.boolean().optional().default(false),
  overrideReason: z.string().trim().max(300).optional().nullable(),
});
export type AssignFitnessProfileDto = z.infer<
  typeof AssignFitnessProfileSchema
>;

export const RejectFitnessAssignmentSchema = z.object({
  reason: z.string().min(1),
});
export type RejectFitnessAssignmentDto = z.infer<
  typeof RejectFitnessAssignmentSchema
>;

export const RotationQueueKindSchema = z.enum(["FITNESS_PROFILE", "PT"]);
export type RotationQueueKind = z.infer<typeof RotationQueueKindSchema>;

export const UpdateRotationQueueSchema = z.object({
  queueKind: RotationQueueKindSchema.optional(),
  queue: z.array(
    z.object({
      coachId: z.string().min(1),
      position: z.number().int().min(0),
    }),
  ),
});
export type UpdateRotationQueueDto = z.infer<typeof UpdateRotationQueueSchema>;

export const CoachSessionTypeSchema = z.enum(["PRIVATE", "GROUP"]);
export type CoachSessionType = z.infer<typeof CoachSessionTypeSchema>;

export const CreateCoachSessionSchema = z.object({
  coachId: z.string().min(1),
  type: CoachSessionTypeSchema,
  startTime: z.string(),
  endTime: z.string(),
  capacity: z.number().int().positive().optional().nullable(),
  classScheduleId: z.string().optional().nullable(),
  notes: z.string().optional().nullable(),
});
export type CreateCoachSessionDto = z.infer<typeof CreateCoachSessionSchema>;

export const AddSessionParticipantSchema = z.object({
  memberId: z.string().min(1),
  source: z.enum(["FREE_GRANT", "PT_LINKED", "CLASS_LINKED"]),
  subscriptionId: z.string().optional().nullable(),
});
export type AddSessionParticipantDto = z.infer<
  typeof AddSessionParticipantSchema
>;

export const RecordSessionAttendanceSchema = z.object({
  attendedMemberIds: z.array(z.string()),
});
export type RecordSessionAttendanceDto = z.infer<
  typeof RecordSessionAttendanceSchema
>;

// ---------------------------------------------------------------------------
// Commissions & Payroll (B08 & Phase 07)
// ---------------------------------------------------------------------------

export const CommissionTierItemSchema = z.object({
  minRevenue: z.number(),
  percent: z.number(),
});
export type CommissionTierItem = z.infer<typeof CommissionTierItemSchema>;

export const SetCommissionTiersSchema = z.object({
  coachId: z.string().optional().nullable(),
  tiers: z.array(CommissionTierItemSchema),
});
export type SetCommissionTiersDto = z.infer<typeof SetCommissionTiersSchema>;

export const CreatePayrollRunSchema = z.object({
  year: z.number().int().min(2020).max(2100),
  month: z.number().int().min(1).max(12),
});
export type CreatePayrollRunDto = z.infer<typeof CreatePayrollRunSchema>;

export const AddPayrollLineSchema = z.object({
  staffId: z.string().min(1),
  kind: z.enum(["BONUS", "DEDUCTION"]),
  amount: z.number().positive(),
  description: z.string().min(1),
});
export type AddPayrollLineDto = z.infer<typeof AddPayrollLineSchema>;

export const ClosePayrollRunSchema = z.object({
  note: z.string().optional(),
});
export type ClosePayrollRunDto = z.infer<typeof ClosePayrollRunSchema>;

export const HealthCheckResponseSchema = z.object({
  status: z.literal("ok"),
  timestamp: z.string(),
  uptime: z.number(),
});
export type HealthCheckResponse = z.infer<typeof HealthCheckResponseSchema>;

// ---------------------------------------------------------------------------
// Shared Domain Entity Types for Frontends (No @gym/mock-data dependency)
// ---------------------------------------------------------------------------

export type Minor = number;

export interface Gym {
  id: string;
  name: string;
  slug: string;
  timezone: string;
  currency: string;
  defaultMinUpfrontPercent: number;
  defaultDueAfterDays: number | null;
  defaultDueAfterPercent: number | null;
  classEntryMode: "RECEPTION_STARTS" | "SCHEDULED";
  classCheckinEarlyMinutes: number;
  expiryNotifyDays: number[];
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface Staff {
  id: string;
  gymId: string;
  name: string;
  email: string;
  role: StaffRole;
  baseSalary: Minor;
  isActive: boolean;
  lastLoginAt: string | null;
  createdAt: string;
}

export interface Plan {
  id: string;
  gymId: string;
  name: string;
  kind: PlanKind;
  category?: string | null;
  price: Minor;
  durationDays: number;
  grantsFloorAccess: boolean;
  totalSessions: number | null;
  sessionsPerWeek: number | null;
  classScheduleId?: string | null;
  classScheduleName?: string | null;
  freezeMaxCount: number;
  freezeMaxTotalDays: number;
  minUpfrontPercent: number | null;
  dueAfterDays: number | null;
  dueAfterPercent: number | null;
  commissionable: boolean;
  commissionBasePrice?: Minor | null;
  commissionMilestones: number;
  isActive: boolean;
  maxInvitations?: number;
  freePtSessions?: number;
  activeSubscribersCount?: number;
  totalSubscribersCount?: number;
  includedServices?: {
    serviceId: string;
    serviceName: string;
    quantity: number | null;
  }[];
  createdAt: string;
  updatedAt: string;
}

export interface Member {
  id: string;
  gymId: string;
  code: string;
  name: string;
  phone: string;
  email: string | null;
  birthDate: string | null;
  gender: "MALE" | "FEMALE" | null;
  notes: string | null;
  photoUrl?: string | null;
  isBlocked: boolean;
  blockedReason: string | null;
  createdAt: string;
  updatedAt: string;
  derivedStatus?: string;
  walletBalance?: Minor;
  activeSubscriptionsCount?: number;
  totalRemainingDebt?: Minor;
  activePlanName?: string;
  daysLeft?: number;
  currentCoachName?: string;
  activeSubscriptions?: Subscription[];
  isExpiredUnrenewed?: boolean;
  lastPlanName?: string | null;
  lastPlanKind?: string | null;
  lastEndedAt?: string | null;
}

export interface Visitor {
  id: string;
  gymId: string;
  name: string;
  phone: string;
  notes: string | null;
  createdAt: string;
  attendances?: any[];
}

export interface MemberProfileDetail extends Member {
  walletBalance: Minor;
  activeSubscriptions: Subscription[];
  allSubscriptions: Subscription[];
  invoices: InvoiceDetail[];
  attendance: AccessLog[];
  freezeHistory: SubscriptionFreeze[];
  visitorAttendances: any[];
  totalVisits: number;
  totalSpent: Minor;
  totalRemainingDebt: Minor;
  derivedStatus: string;
}

export interface SubscriptionFreeze {
  id: string;
  subscriptionId: string;
  startedAt: string;
  plannedEndAt: string | null;
  endedAt: string | null;
  days: number | null;
  reason: string | null;
  createdById: string;
  createdAt: string;
  createdByName?: string;
}

export interface CoachAssignment {
  id: string;
  subscriptionId: string;
  coachId: string;
  fromDate: string;
  toDate: string | null;
  reason: string | null;
  createdAt: string;
  coach?: Staff;
}

export interface Subscription {
  id: string;
  gymId: string;
  memberId: string;
  planId: string;
  invoiceItemId: string | null;
  bundleId: string | null;
  kind: PlanKind;
  status: SubscriptionStatus;
  price: Minor;
  durationDays: number;
  startDate: string;
  endDate: string;
  originalEndDate: string;
  activatedAt: string | null;
  cancelledAt?: string | null;
  cancelledReason?: string | null;
  totalSessions?: number | null;
  usedSessions?: number;
  sessionsLeft?: number | null;
  freezeMaxCount?: number;
  freezeMaxTotalDays?: number;
  freezeUsedCount?: number;
  freezeUsedDays?: number;
  minUpfrontPercent?: number;
  dueAfterDays?: number | null;
  dueAfterPercent?: number | null;
  commissionBasePrice?: Minor | null;
  commissionMilestones?: number;
  maxInvitations?: number;
  usedInvitations?: number;
  freePtSessions?: number;
  createdById?: string;
  planName?: string;
  coachName?: string | null;
  isFutureRenewal?: boolean;
  plan?: Plan;
  member?: Member;
  currentCoach?: Staff | null;
  coachAssignment?: CoachAssignment | null;
  freezes?: SubscriptionFreeze[];
  collected?: Minor;
  remaining?: Minor;
  isOverdue?: boolean;
  balanceDueDate?: string | null;
  daysLeft?: number;
}

export interface Wallet {
  id: string;
  gymId: string;
  memberId: string;
  balance: Minor;
  updatedAt: string;
}

export interface CashVoucher {
  id: string;
  gymId: string;
  type: VoucherType;
  memberId: string | null;
  method: "CASH" | "INSTAPAY" | "CARD";
  amount: Minor;
  reason: string;
  shiftId: string;
  createdById: string;
  createdAt: string;
  walletTxId?: string | null;
}

export interface Service {
  id: string;
  gymId: string;
  name: string;
  price: Minor;
  sellableAtPos: boolean;
  isActive: boolean;
  createdAt: string;
}

export interface Product {
  id: string;
  gymId: string;
  name: string;
  price: Minor;
  stock: number;
  barcode?: string;
  isActive: boolean;
  createdAt: string;
}

export interface Promotion {
  id: string;
  gymId: string;
  name: string;
  code: string | null;
  type: "PERCENT" | "FIXED";
  value: Minor;
  maxDiscount?: Minor | null;
  minSubtotal?: Minor | null;
  itemKinds: ("SUBSCRIPTION" | "SERVICE" | "PRODUCT")[];
  planIds?: string[];
  startsAt?: string | null;
  endsAt?: string | null;
  maxUses?: number | null;
  usedCount: number;
  perMemberLimit?: number | null;
  isActive: boolean;
  createdAt: string;
}

export interface InvoiceItem {
  id: string;
  invoiceId: string;
  kind: "SUBSCRIPTION" | "SERVICE" | "PRODUCT";
  description: string;
  quantity: number;
  unitPrice: Minor;
  total: Minor;
  planId?: string | null;
  serviceId?: string | null;
  productId?: string | null;
}

export interface Payment {
  id: string;
  gymId: string;
  invoiceId: string;
  method: PaymentMethod;
  amount: Minor;
  shiftId: string;
  receivedById: string;
  attributedCoachId: string | null;
  reference: string | null;
  note: string | null;
  createdAt: string;
}

export interface Invoice {
  id: string;
  gymId: string;
  number: number;
  memberId: string | null;
  status: InvoiceStatus;
  subtotal: Minor;
  discount: Minor;
  promotionId: string | null;
  discountNote: string | null;
  discountApprovedById: string | null;
  total: Minor;
  note: string | null;
  createdById: string;
  shiftId: string;
  createdAt: string;
  voidedAt: string | null;
  items?: InvoiceItem[];
}

export interface InvoiceDetail extends Invoice {
  items: InvoiceItem[];
  payments: Payment[];
  collectedAmount: Minor;
  remainingAmount: Minor;
  member?: Member | null;
  isOverdue?: boolean;
  balanceDueDate?: string | null;
  canActivate?: boolean;
  activationShortfall?: Minor;
  createdByName?: string;
  pendingApproval?: boolean;
  rotation?: {
    profileId: string;
    assignmentId?: string;
    coachId?: string;
    coachName?: string;
    status: "PENDING" | "NO_COACH_AVAILABLE";
  };
}

export interface Shift {
  id: string;
  gymId: string;
  staffId: string;
  status: ShiftStatus;
  openedAt: string;
  closedAt: string | null;
  closedById?: string | null;
  openingCash: Minor;
  expectedCash: Minor | null;
  countedCash: Minor | null;
  variance: Minor | null;
  note: string | null;
  staff?: Staff;
  closedBy?: Staff | null;
  isSettled?: boolean;
  settledAt?: string | null;
  settledById?: string | null;
  settledByName?: string | null;
  settledNote?: string | null;
}

export interface Expense {
  id: string;
  gymId: string;
  shiftId: string;
  category: string;
  amount: Minor;
  description: string | null;
  paidFromDrawer: boolean;
  voidedAt: string | null;
  voidReason: string | null;
  createdById: string;
  createdAt: string;
  createdBy?: { id: string; name: string };
  shift?: Shift;
}

export interface AccessLog {
  id: string;
  gymId: string;
  memberId: string | null;
  subscriptionId: string | null;
  allowed: boolean;
  reason: string;
  scannedAt: string;
  scannedById: string | null;
  memberName?: string;
  memberCode?: string | null;
  memberPhone?: string | null;
  planName?: string;
  planKind?: string | null;
  isDuplicateToday?: boolean;
  scansCountToday?: number;
  memberRemainingDebt?: number;
}

export interface ClassSession {
  id: string;
  gymId: string;
  classScheduleId: string;
  date: string;
  startedAt: string;
  startedById: string;
  endedAt: string | null;
  endedById: string | null;
  actualCoachId: string | null;
  note: string | null;
}

export interface ClassScheduleWithDetails {
  id: string;
  gymId: string;
  name: string;
  coachId: string;
  dayOfWeek: number;
  startTime: string;
  endTime: string;
  capacity: number;
  isActive: boolean;
  coachName: string;
  enrolledMembersCount: number;
  todaySession: ClassSession | null;
  isCancelledToday: boolean;
  effectiveStartTime: string;
  effectiveEndTime: string;
  status: "NOT_STARTED" | "IN_PROGRESS" | "ENDED" | "CANCELLED";
}

export interface ShiftReport {
  shift: Shift & { staff?: Staff; closedBy?: Staff | null };
  openingCash: Minor;
  cashPayments: Minor;
  cashReceiptVouchers: Minor;
  expensesFromDrawer: Minor;
  cashDisbursementVouchers: Minor;
  expectedCash: Minor;
  countedCash: Minor | null;
  variance: Minor | null;
  instapayPayments: Minor;
  cardPayments: Minor;
  walletPayments: Minor;
  walletCreditsCreated: Minor;
  invoicesCount: number;
  invoicesTotal: Minor;
  discountsTotal: Minor;
  salesByKind: {
    subscriptions: Minor;
    services: Minor;
    products: Minor;
  };
  records: {
    payments: Payment[];
    vouchers: CashVoucher[];
    expenses: Expense[];
    invoices: InvoiceDetail[];
  };
}

export interface ScanResult {
  allowed: boolean;
  reason: string;
  requiresDuplicateConfirmation?: boolean;
  member?: {
    id: string;
    code: string;
    name: string;
    phone?: string;
    photoUrl?: string | null;
    isBlocked?: boolean;
    blockedReason?: string | null;
    remainingDebt?: number;
    walletBalance?: number;
  };
  subscription?: any;
  subscriptionId?: string;
  planName?: string;
  planKind?: string;
  daysLeft?: number;
  sessionsLeft?: number | null;
  totalSessions?: number | null;
  coachName?: string | null;
  className?: string | null;
  classTime?: string | null;
  expiringSoon?: boolean;
  nextAction?: string | null;
  duplicate?: boolean;
  hasPreviousScanToday?: boolean;
  scansCountToday?: number;
  lastScanTimeToday?: string | null;
  lastScanAllowedToday?: boolean | null;
  hasMultipleSubscriptions?: boolean;
  activeSubscriptions?: Array<{
    id: string;
    kind: string;
    planName: string;
    daysLeft?: number;
    sessionsLeft?: number | null;
    className?: string | null;
    classTime?: string | null;
    coachName?: string | null;
  }>;
  subscriptionWarnings?: Array<{
    subscriptionId: string;
    kind: "GYM" | "PT" | "CLASS";
    status: "EXPIRED" | "NO_SESSIONS_LEFT" | "PAYMENT_OVERDUE" | "PENDING_PAYMENT";
    planName: string;
    endDate: string;
    daysSinceExpired: number;
    totalSessions?: number | null;
    usedSessions?: number;
    coachId?: string | null;
    coachName?: string | null;
    className?: string | null;
    message: string;
  }>;
}

// ---------------------------------------------------------------------------
// AI Coaching Chat, Workout Plans, Nutrition Plans, Workout & Weight Logging
// ---------------------------------------------------------------------------

export const TrainingGoalSchema = z.enum([
  "CUT",
  "BULK",
  "MAINTENANCE",
  "STRENGTH",
  "BODY_RECOMP",
]);
export type TrainingGoal = z.infer<typeof TrainingGoalSchema>;

export const FitnessLevelSchema = z.enum(["BEGINNER", "INTERMEDIATE", "ADVANCED"]);
export type FitnessLevel = z.infer<typeof FitnessLevelSchema>;

export const NasmPhaseSchema = z.enum([
  "STABILIZATION",
  "STRENGTH_ENDURANCE",
  "HYPERTROPHY",
  "MAX_STRENGTH",
  "POWER",
  "LOW_VOLUME_HIGH_INTENSITY",
]);
export type NasmPhase = z.infer<typeof NasmPhaseSchema>;

export const AiCoachingModeSchema = z.enum(["WORKOUT", "NUTRITION", "BOTH"]);
export type AiCoachingMode = z.infer<typeof AiCoachingModeSchema>;

export const AiChatRequestSchema = z.object({
  sessionId: z.string().optional(),
  memberId: z.string().optional().nullable(),
  mode: AiCoachingModeSchema.default("WORKOUT"),
  message: z.string().min(1),
  selectedAnswers: z
    .array(
      z.object({
        questionId: z.string(),
        question: z.string(),
        answers: z.array(z.string()),
      })
    )
    .optional(),
  forceGenerate: z.boolean().optional(),
});
export type AiChatRequestDto = z.infer<typeof AiChatRequestSchema>;

export interface AiClarifyingQuestion {
  id: string;
  question: string;
  multiSelect?: boolean;
  options: string[];
  allowCustomInput?: boolean;
  inputPlaceholder?: string;
}

export interface GeneratedExerciseAlternative {
  name: string;
  nameAr?: string;
  equipment?: string;
  notes?: string;
}

export interface MuscleGroupItem {
  id: string;
  code: string;
  nameEn: string;
  nameAr: string;
  bodyRegion: string; // UPPER | LOWER | CORE
  aliases: string[];
  minWeeklySets: number;
  maxWeeklySets: number;
  sortOrder: number;
}

export interface MuscleWeeklyVolumeItem {
  muscleGroupId: string | null;
  code: string;
  nameAr: string;
  nameEn: string;
  bodyRegion: string;
  weeklySets: number;
  exercisesCount: number;
  daysCount: number;
  minRecommendedSets: number;
  maxRecommendedSets: number;
  status: "LOW" | "OPTIMAL" | "HIGH";
}

export interface GeneratedWorkoutExerciseJson {
  orderIndex: number;
  muscleGroupId?: string | null;
  exerciseName: string;
  exerciseNameAr?: string;
  targetMuscle?: string;
  secondaryMuscles?: string[];
  equipment?: string;
  sets: number;
  repsMin: number;
  repsMax: number;
  restSeconds: number;
  tempo?: string;
  rirTarget?: string;
  instructions?: string[];
  alternatives?: GeneratedExerciseAlternative[];
  videoUrl?: string | null;
  notes?: string;
}

export interface GeneratedWorkoutDayJson {
  dayIndex: number;
  name: string;
  targetMuscles?: string[];
  exercises: GeneratedWorkoutExerciseJson[];
}

export interface GeneratedWorkoutPlanJson {
  name: string;
  goal: TrainingGoal;
  weeks: number;
  splitName?: string;
  phase?: NasmPhase;
  fitnessLevel?: FitnessLevel;
  workoutPlace?: "gym" | "home";
  notes?: string;
  days: GeneratedWorkoutDayJson[];
}

export interface GeneratedFoodAlternative {
  name: string;
  nameAr?: string;
  quantity: number;
  unit: string;
  calories?: number;
  protein?: number;
  carbs?: number;
  fat?: number;
}

export interface GeneratedNutritionFoodJson {
  orderIndex: number;
  foodName: string;
  foodNameAr?: string;
  quantity: number;
  unit: string;
  calories: number;
  protein: number;
  carbs: number;
  fat: number;
  alternatives?: GeneratedFoodAlternative[];
  notes?: string;
}

export interface GeneratedNutritionMealJson {
  orderIndex: number;
  name: string;
  time?: string;
  foods: GeneratedNutritionFoodJson[];
}

export interface GeneratedNutritionDayJson {
  dayIndex: number;
  name: string;
  dayType?: "high" | "moderate" | "low";
  meals: GeneratedNutritionMealJson[];
}

export interface GeneratedNutritionPlanJson {
  name: string;
  goal: TrainingGoal;
  weeks: number;
  dietType?: string;
  dailyCalories: number;
  dailyProtein: number;
  dailyCarbs: number;
  dailyFat: number;
  notes?: string;
  days: GeneratedNutritionDayJson[];
}

export interface AiChatResponse {
  sessionId: string;
  status: "NEEDS_INFO" | "READY";
  assistantMessage: string;
  questions?: AiClarifyingQuestion[];
  workoutPlan?: GeneratedWorkoutPlanJson | null;
  nutritionPlan?: GeneratedNutritionPlanJson | null;
  provider?: string;
}

export const SaveWorkoutPlanSchema = z
  .object({
    memberId: z.string().optional().nullable(),
    isTemplate: z.boolean().optional().default(false),
    alsoSaveAsTemplate: z.boolean().optional().default(false),
    templateName: z.string().optional().nullable(),
    tags: z.array(z.string()).optional().default([]),
    sourceTemplateId: z.string().optional().nullable(),
    name: z.string().min(1),
    goal: TrainingGoalSchema.default("BULK"),
    weeks: z.number().int().min(1).max(52).default(4),
    splitName: z.string().optional().nullable(),
    phase: NasmPhaseSchema.optional().nullable(),
    fitnessLevel: FitnessLevelSchema.optional().nullable(),
    workoutPlace: z.string().optional().nullable(),
    notes: z.string().optional().nullable(),
    days: z
      .array(
        z.object({
          dayIndex: z.number().int().min(0),
          name: z.string().min(1),
          targetMuscles: z.array(z.string()).optional(),
          exercises: z.array(
            z.object({
              orderIndex: z.number().int().min(1),
              muscleGroupId: z.string().optional().nullable(),
              exerciseName: z.string().min(1),
              exerciseNameAr: z.string().optional().nullable(),
              targetMuscle: z.string().optional().nullable(),
              secondaryMuscles: z.array(z.string()).optional(),
              equipment: z.string().optional().nullable(),
              sets: z.number().int().min(1).max(12).default(3),
              repsMin: z.number().int().min(1).max(100).default(8),
              repsMax: z.number().int().min(1).max(100).default(12),
              restSeconds: z.number().int().min(0).max(600).default(90),
              tempo: z.string().optional().nullable(),
              rirTarget: z.string().optional().nullable(),
              instructions: z.array(z.string()).optional(),
              alternatives: z.any().optional(),
              videoUrl: z
                .string()
                .trim()
                .max(1000, "رابط الفيديو طويل جداً")
                .refine(
                  (v) => !v || /^https?:\/\/.+/i.test(v),
                  "يجب أن يبدأ رابط الفيديو بـ http:// أو https://"
                )
                .optional()
                .nullable(),
              notes: z.string().optional().nullable(),
            })
          ),
        })
      )
      .min(1),
  })
  .refine((data) => data.isTemplate || (data.memberId && data.memberId.trim().length > 0), {
    message: "يجب اختيار متدرب أو تفعيل الحفظ كقالب في المكتبة",
    path: ["memberId"],
  });
export type SaveWorkoutPlanDto = z.infer<typeof SaveWorkoutPlanSchema>;

export const SaveNutritionPlanSchema = z
  .object({
    memberId: z.string().optional().nullable(),
    isTemplate: z.boolean().optional().default(false),
    alsoSaveAsTemplate: z.boolean().optional().default(false),
    templateName: z.string().optional().nullable(),
    tags: z.array(z.string()).optional().default([]),
    sourceTemplateId: z.string().optional().nullable(),
    name: z.string().min(1),
    goal: TrainingGoalSchema.default("MAINTENANCE"),
    weeks: z.number().int().min(1).max(52).default(4),
    dietType: z.string().optional().nullable(),
    dailyCalories: z.number().int().min(800).max(10000).default(2000),
    dailyProtein: z.number().int().min(20).max(600).default(150),
    dailyCarbs: z.number().int().min(0).max(1500).default(200),
    dailyFat: z.number().int().min(10).max(400).default(65),
    notes: z.string().optional().nullable(),
    days: z
      .array(
        z.object({
          dayIndex: z.number().int().min(0),
          name: z.string().min(1),
          dayType: z.string().optional().default("moderate"),
          meals: z.array(
            z.object({
              orderIndex: z.number().int().min(0),
              name: z.string().min(1),
              time: z.string().optional().nullable(),
              foods: z.array(
                z.object({
                  orderIndex: z.number().int().min(0),
                  foodName: z.string().min(1),
                  foodNameAr: z.string().optional().nullable(),
                  quantity: z.number().positive(),
                  unit: z.string().default("g"),
                  calories: z.number().nonnegative().default(0),
                  protein: z.number().nonnegative().default(0),
                  carbs: z.number().nonnegative().default(0),
                  fat: z.number().nonnegative().default(0),
                  alternatives: z.any().optional(),
                  notes: z.string().optional().nullable(),
                })
              ),
            })
          ),
        })
      )
      .min(1),
  })
  .refine((data) => data.isTemplate || (data.memberId && data.memberId.trim().length > 0), {
    message: "يجب اختيار متدرب أو تفعيل الحفظ كقالب في المكتبة",
    path: ["memberId"],
  });
export type SaveNutritionPlanDto = z.infer<typeof SaveNutritionPlanSchema>;

export const WorkoutPlanDaysSchema = z
  .array(
    z.object({
      dayIndex: z.number().int().min(0),
      name: z.string().min(1),
      targetMuscles: z.array(z.string()).optional(),
      exercises: z.array(
        z.object({
          orderIndex: z.number().int().min(1),
          muscleGroupId: z.string().optional().nullable(),
          exerciseName: z.string().min(1),
          exerciseNameAr: z.string().optional().nullable(),
          targetMuscle: z.string().optional().nullable(),
          secondaryMuscles: z.array(z.string()).optional(),
          equipment: z.string().optional().nullable(),
          sets: z.number().int().min(1).max(12).default(3),
          repsMin: z.number().int().min(1).max(100).default(8),
          repsMax: z.number().int().min(1).max(100).default(12),
          restSeconds: z.number().int().min(0).max(600).default(90),
          tempo: z.string().optional().nullable(),
          rirTarget: z.string().optional().nullable(),
          instructions: z.array(z.string()).optional(),
          alternatives: z.any().optional(),
          videoUrl: z
            .string()
            .trim()
            .max(1000, "رابط الفيديو طويل جداً")
            .refine(
              (v) => !v || /^https?:\/\/.+/i.test(v),
              "يجب أن يبدأ رابط الفيديو بـ http:// أو https://"
            )
            .optional()
            .nullable(),
          notes: z.string().optional().nullable(),
        })
      ),
    })
  )
  .min(1);

export const NutritionPlanDaysSchema = z
  .array(
    z.object({
      dayIndex: z.number().int().min(0),
      name: z.string().min(1),
      dayType: z.string().optional().default("moderate"),
      meals: z.array(
        z.object({
          orderIndex: z.number().int().min(0),
          name: z.string().min(1),
          time: z.string().optional().nullable(),
          foods: z.array(
            z.object({
              orderIndex: z.number().int().min(0),
              foodName: z.string().min(1),
              foodNameAr: z.string().optional().nullable(),
              quantity: z.number().positive(),
              unit: z.string().default("g"),
              calories: z.number().nonnegative().default(0),
              protein: z.number().nonnegative().default(0),
              carbs: z.number().nonnegative().default(0),
              fat: z.number().nonnegative().default(0),
              alternatives: z.any().optional(),
              notes: z.string().optional().nullable(),
            })
          ),
        })
      ),
    })
  )
  .min(1);

export const UpdateWorkoutTemplateSchema = z.object({
  name: z.string().min(1).optional(),
  goal: TrainingGoalSchema.optional(),
  weeks: z.number().int().min(1).max(52).optional(),
  splitName: z.string().optional().nullable(),
  phase: NasmPhaseSchema.optional().nullable(),
  fitnessLevel: FitnessLevelSchema.optional().nullable(),
  workoutPlace: z.string().optional().nullable(),
  notes: z.string().optional().nullable(),
  tags: z.array(z.string()).optional(),
  days: WorkoutPlanDaysSchema.optional(),
});
export type UpdateWorkoutTemplateDto = z.infer<typeof UpdateWorkoutTemplateSchema>;

export const UpdateNutritionTemplateSchema = z.object({
  name: z.string().min(1).optional(),
  goal: TrainingGoalSchema.optional(),
  weeks: z.number().int().min(1).max(52).optional(),
  dietType: z.string().optional().nullable(),
  dailyCalories: z.number().int().min(800).max(10000).optional(),
  dailyProtein: z.number().int().min(20).max(600).optional(),
  dailyCarbs: z.number().int().min(0).max(1500).optional(),
  dailyFat: z.number().int().min(10).max(400).optional(),
  notes: z.string().optional().nullable(),
  tags: z.array(z.string()).optional(),
  days: NutritionPlanDaysSchema.optional(),
});
export type UpdateNutritionTemplateDto = z.infer<typeof UpdateNutritionTemplateSchema>;

export const AssignPlanTemplateSchema = z.object({
  memberIds: z.array(z.string().min(1)).min(1),
  customName: z.string().optional().nullable(),
  notes: z.string().optional().nullable(),
});
export type AssignPlanTemplateDto = z.infer<typeof AssignPlanTemplateSchema>;

export const SaveExistingPlanAsTemplateSchema = z.object({
  name: z.string().min(1).optional(),
  tags: z.array(z.string()).optional().default([]),
});
export type SaveExistingPlanAsTemplateDto = z.infer<
  typeof SaveExistingPlanAsTemplateSchema
>;

export interface CoachDashboardSummary {
  kpis: {
    activeTraineesCount: number;
    ptTraineesCount: number;
    classTraineesCount: number;
    todaySessionsCount: number;
    todayClassesCount: number;
    pendingAssignmentsCount: number;
    unreadMessagesCount: number;
    unreadNotificationsCount: number;
    savedWorkoutTemplatesCount: number;
    savedNutritionTemplatesCount: number;
    traineesWithoutWorkoutCount: number;
    traineesWithoutNutritionCount: number;
    expiringSoonCount: number;
    lowSessionsCount: number;
    inactiveTraineesCount: number;
    breaksUsedToday: number;
    dailyBreakLimit: number;
  };
  rotation: {
    pt: { position: number; total: number } | null;
    fitnessProfile: { position: number; total: number } | null;
  };
  shiftStatus: {
    isOnShiftNow: boolean;
    todaySlots: Array<{ startTime: string; endTime: string }>;
    currentSlot: { startTime: string; endTime: string; remainingMinutes: number } | null;
  };
  traineesStatus: Array<{
    memberId: string;
    memberName: string;
    memberCode: string;
    memberPhone: string;
    hasWorkoutPlan: boolean;
    workoutPlanName: string | null;
    hasNutritionPlan: boolean;
    nutritionPlanName: string | null;
    sessionsRemaining: number | null;
    daysRemaining: number | null;
    planName: string | null;
    planKind: string | null;
    lastWorkoutAt: string | null;
    daysSinceLastWorkout: number | null;
    latestWeight: number | null;
    latestWeightAt: string | null;
    needsAttentionReasons: Array<
      "NO_WORKOUT" | "NO_NUTRITION" | "LOW_SESSIONS" | "EXPIRING_SOON" | "INACTIVE"
    >;
  }>;
  recentActivity: Array<{
    id: string;
    kind: "WORKOUT_LOG" | "BODY_WEIGHT";
    memberId: string;
    memberName: string;
    title: string;
    subtitle: string;
    timestamp: string;
  }>;
}

export const LogWorkoutSessionSchema = z.object({
  workoutDayId: z.string().optional().nullable(),
  dayName: z.string().min(1),
  startedAt: z.string().optional(),
  finishedAt: z.string().optional(),
  totalDuration: z.number().int().nonnegative().optional(),
  notes: z.string().optional().nullable(),
  exercises: z
    .array(
      z.object({
        workoutDayExerciseId: z.string().optional().nullable(),
        exerciseName: z.string().min(1),
        orderIndex: z.number().int().min(1),
        notes: z.string().optional().nullable(),
        sets: z
          .array(
            z.object({
              setNumber: z.number().int().min(1),
              reps: z.number().int().min(0).max(500),
              weight: z.number().nonnegative().max(1000),
              rir: z.number().min(0).max(10).optional().nullable(),
              restAfter: z.number().int().nonnegative().optional().nullable(),
            })
          )
          .min(1),
      })
    )
    .min(1),
});
export type LogWorkoutSessionDto = z.infer<typeof LogWorkoutSessionSchema>;

export const LogBodyWeightSchema = z.object({
  weight: z.number().positive().max(400),
  smm: z.number().positive().max(200).optional().nullable(),
  pbf: z.number().min(1).max(80).optional().nullable(),
  notes: z.string().optional().nullable(),
  loggedAt: z.string().optional(),
});
export type LogBodyWeightDto = z.infer<typeof LogBodyWeightSchema>;

// ---------------------------------------------------------------------------
// Direct Coach <-> Member Chat
// ---------------------------------------------------------------------------

export const StartChatConversationSchema = z.object({
  memberId: z.string().optional(),
  coachId: z.string().optional(),
});
export type StartChatConversationDto = z.infer<typeof StartChatConversationSchema>;

export const SendChatMessageSchema = z
  .object({
    body: z.string().trim().max(2000).optional().default(""),
    attachmentUrl: z.string().trim().max(1000).optional().nullable(),
    attachmentType: z.enum(["IMAGE"]).optional().nullable(),
  })
  .refine((d) => Boolean(d.body?.trim() || d.attachmentUrl), {
    message: "يجب كتابة رسالة أو إرفاق صورة",
  });
export type SendChatMessageDto = z.infer<typeof SendChatMessageSchema>;

export interface ChatConversationItem {
  id: string | null; // null if contact has no messages yet (auto-created on first open/send)
  coachId: string;
  coachName: string;
  memberId: string;
  memberName: string;
  memberCode: string;
  memberPhone?: string;
  lastMessageAt: string | null;
  lastMessagePreview: string | null;
  unreadCount: number;
}

export interface ChatMessageItem {
  id: string;
  conversationId: string;
  senderType: "COACH" | "MEMBER";
  senderId: string;
  body: string;
  attachmentUrl?: string | null;
  attachmentType?: "IMAGE" | null;
  readAt: string | null;
  createdAt: string;
}

// ---------------------------------------------------------------------------
// Online Payments (Kashier Gateway), Auto-Renewal & Member Dashboard Summary
// ---------------------------------------------------------------------------

export const OnlinePaymentPurposeSchema = z.enum([
  "RENEWAL",
  "NEW_SUBSCRIPTION",
  "INSTALLMENT",
  "AI_PLAN",
]);
export type OnlinePaymentPurpose = z.infer<typeof OnlinePaymentPurposeSchema>;

export const MemberAiGeneratePlanSchema = z.object({
  mode: z.enum(["WORKOUT", "NUTRITION", "BOTH"]).default("BOTH"),
  goal: z
    .enum(["BULK", "CUT", "RECOMP", "STRENGTH", "ENDURANCE", "MAINTAIN"])
    .default("RECOMP"),
  weightKg: z.number().positive().max(350).optional().nullable(),
  heightCm: z.number().positive().max(260).optional().nullable(),
  age: z.number().int().min(10).max(100).optional().nullable(),
  gender: z.enum(["MALE", "FEMALE"]).optional().nullable(),
  fitnessLevel: z
    .enum(["BEGINNER", "INTERMEDIATE", "ADVANCED"])
    .optional()
    .nullable(),
  trainingDaysPerWeek: z.number().int().min(2).max(7).optional().nullable(),
  workoutPlace: z.enum(["GYM", "HOME"]).optional().nullable(),
  trainingStyle: z.string().trim().max(200).optional().nullable(),
  preferredMealsCount: z.number().int().min(2).max(7).optional().nullable(),
  favoriteFoods: z.array(z.string().trim().min(1).max(80)).optional().default([]),
  dislikedFoods: z.array(z.string().trim().min(1).max(80)).optional().default([]),
  allergies: z.string().trim().max(400).optional().nullable(),
  injuries: z.string().trim().max(500).optional().nullable(),
  medicalConditions: z.string().trim().max(500).optional().nullable(),
  extraNotes: z.string().trim().max(1000).optional().nullable(),
});
export type MemberAiGeneratePlanDto = z.infer<typeof MemberAiGeneratePlanSchema>;

export const MemberAiChatSchema = z.object({
  message: z.string().trim().min(1).max(2000),
  history: z
    .array(
      z.object({
        role: z.enum(["user", "assistant"]),
        content: z.string().max(4000),
      })
    )
    .max(16)
    .optional()
    .default([]),
});
export type MemberAiChatDto = z.infer<typeof MemberAiChatSchema>;

export const CreateKashierCheckoutSchema = z.object({
  purpose: OnlinePaymentPurposeSchema.default("RENEWAL"),
  subscriptionId: z.string().optional().nullable(),
  planId: z.string().optional().nullable(),
  coachId: z.string().optional().nullable(),
  classSlotIds: z.array(z.string().min(1)).optional().default([]),
  enableAutoRenew: z.boolean().optional().default(false),
  returnOrigin: z.string().optional().nullable(),
});
export type CreateKashierCheckoutDto = z.infer<typeof CreateKashierCheckoutSchema>;

export const ToggleAutoRenewSchema = z.object({
  enabled: z.boolean(),
  planId: z.string().optional().nullable(),
});
export type ToggleAutoRenewDto = z.infer<typeof ToggleAutoRenewSchema>;

export const VerifyKashierPaymentSchema = z.object({
  merchantOrderId: z.string().min(1),
  paymentStatus: z.string().optional().nullable(),
  transactionId: z.string().optional().nullable(),
  signature: z.string().optional().nullable(),
  amount: z.string().optional().nullable(),
  currency: z.string().optional().nullable(),
  rawParams: z.record(z.string(), z.unknown()).optional(),
  simulateSandboxSuccess: z.boolean().optional().default(false),
});
export type VerifyKashierPaymentDto = z.infer<typeof VerifyKashierPaymentSchema>;

export interface OnlinePaymentOrderItem {
  id: string;
  merchantOrderId: string;
  provider: string;
  purpose: OnlinePaymentPurpose;
  amount: Minor;
  currency: string;
  status: "PENDING" | "PAID" | "FAILED" | "CANCELLED" | "EXPIRED";
  enableAutoRenew: boolean;
  checkoutUrl: string | null;
  planId: string | null;
  planName: string | null;
  subscriptionId: string | null;
  invoiceId: string | null;
  createdSubscriptionId: string | null;
  paidAt: string | null;
  failedReason: string | null;
  createdAt: string;
}

export interface KashierCheckoutResponse {
  orderId: string;
  merchantOrderId: string;
  amount: Minor;
  amountMajor: string;
  currency: string;
  mode: "test" | "live";
  isSandboxSimulation: boolean;
  checkoutUrl: string;
  planName: string;
  purpose: OnlinePaymentPurpose;
  enableAutoRenew: boolean;
}

export interface MemberDashboardSummary {
  kashier: {
    configured: boolean;
    mode: "test" | "live";
    sandboxSimulationAllowed: boolean;
  };
  aiSubscription: {
    enabledByGym: boolean;
    price: Minor;
    durationDays: number;
    dailyLimit: number; // 0 = unlimited
    usedToday: number;
    remainingToday: number | null;
    hasActiveSubscription: boolean;
    expiresAt: string | null;
    daysLeft: number;
  };
  attendance: {
    visitsThisMonth: number;
    visitsLast30Days: number;
    totalVisits: number;
    lastCheckInAt: string | null;
    recentCheckIns: Array<{
      id: string;
      scannedAt: string;
      reason: string;
      allowed: boolean;
    }>;
  };
  autoRenew: {
    enabledCount: number;
    subscriptions: Array<{
      subscriptionId: string;
      planId: string;
      planName: string;
      autoRenewEnabled: boolean;
      autoRenewPlanId: string | null;
      endDate: string;
    }>;
  };
  onlineOrders: OnlinePaymentOrderItem[];
}

// ---------------------------------------------------------------------------
// Super Admin SaaS Platform Plans, Gym Subscriptions & Public Landing
// ---------------------------------------------------------------------------

export const CreateSaasPlanSchema = z.object({
  name: z.string().trim().min(2).max(120),
  slug: z
    .string()
    .trim()
    .min(2)
    .max(60)
    .regex(/^[a-z0-9-]+$/i, "Slug must contain letters, numbers, and hyphens only"),
  tagline: z.string().trim().max(200).optional().nullable(),
  description: z.string().trim().max(1000).optional().nullable(),
  price: z.number().int().nonnegative(), // integer piasters (Minor)
  durationDays: z.number().int().min(1).max(1825).default(30),
  maxMembers: z.number().int().positive().optional().nullable(),
  maxStaff: z.number().int().positive().optional().nullable(),
  features: z.array(z.string().trim().min(1).max(200)).optional().default([]),
  isPopular: z.boolean().optional().default(false),
  allowSelfSignup: z.boolean().optional().default(true),
  isActive: z.boolean().optional().default(true),
  sortOrder: z.number().int().min(0).max(1000).optional().default(0),
});
export type CreateSaasPlanDto = z.infer<typeof CreateSaasPlanSchema>;

export const UpdateSaasPlanSchema = CreateSaasPlanSchema.partial();
export type UpdateSaasPlanDto = z.infer<typeof UpdateSaasPlanSchema>;

export const UpdateGymPlatformSubscriptionSchema = z.object({
  saasPlanId: z.string().optional().nullable(),
  subscriptionStartedAt: z.string().optional().nullable(),
  subscriptionExpiresAt: z.string().optional().nullable(),
  extendDays: z.number().int().min(1).max(1825).optional(),
  ownerPhone: z.string().trim().max(40).optional().nullable(),
  subscriptionNotes: z.string().trim().max(1000).optional().nullable(),
  isActive: z.boolean().optional(),
});
export type UpdateGymPlatformSubscriptionDto = z.infer<
  typeof UpdateGymPlatformSubscriptionSchema
>;

export const PublicGymSubscribeSchema = z.object({
  saasPlanId: z.string().min(1),
  gymName: z.string().trim().min(2).max(120),
  slug: z
    .string()
    .trim()
    .min(2)
    .max(60)
    .regex(/^[a-z0-9-]+$/i, "المعرف يجب أن يحتوي على حروف إنجليزية وأرقام وشرطة فقط"),
  timezone: z.string().default("Africa/Cairo"),
  ownerName: z.string().trim().min(2).max(120),
  ownerPhone: z.string().trim().min(8).max(40),
  adminEmail: z.string().trim().email(),
  adminPassword: z.string().min(10).max(100),
});
export type PublicGymSubscribeDto = z.infer<typeof PublicGymSubscribeSchema>;

export const CreatePlatformLeadSchema = z.object({
  gymName: z.string().trim().min(2).max(120),
  contactName: z.string().trim().min(2).max(120),
  phone: z.string().trim().min(8).max(40),
  email: z.string().trim().email().optional().nullable().or(z.literal("")),
  city: z.string().trim().max(80).optional().nullable(),
  membersEstimate: z.string().trim().max(80).optional().nullable(),
  saasPlanId: z.string().optional().nullable(),
  notes: z.string().trim().max(1000).optional().nullable(),
});
export type CreatePlatformLeadDto = z.infer<typeof CreatePlatformLeadSchema>;

export const UpdatePlatformLeadSchema = z.object({
  status: z.enum(["NEW", "CONTACTED", "CONVERTED", "CLOSED"]).optional(),
  notes: z.string().trim().max(1000).optional().nullable(),
});
export type UpdatePlatformLeadDto = z.infer<typeof UpdatePlatformLeadSchema>;

export const UpdatePlatformConfigSchema = z.object({
  brandName: z.string().trim().min(1).max(80).optional(),
  supportPhone: z.string().trim().min(5).max(40).optional(),
  supportWhatsapp: z.string().trim().min(5).max(40).optional(),
  supportEmail: z.string().trim().email().optional(),
  heroTitle: z.string().trim().min(5).max(200).optional(),
  heroSubtitle: z.string().trim().min(5).max(500).optional(),
});
export type UpdatePlatformConfigDto = z.infer<typeof UpdatePlatformConfigSchema>;

export const UpdateBackupConfigSchema = z.object({
  autoBackupEnabled: z.boolean().optional(),
  autoBackupRetentionDays: z.number().int().min(1).max(365).optional(),
});
export type UpdateBackupConfigDto = z.infer<typeof UpdateBackupConfigSchema>;

// ---------------------------------------------------------------------------
// Audit Log Contracts
// ---------------------------------------------------------------------------

export interface AuditLogActorInfo {
  id: string;
  name: string;
  email: string | null;
  role: string;
}

export interface AuditLogItem {
  id: string;
  gymId: string | null;
  actorId: string | null;
  actor: AuditLogActorInfo | null;
  action: string;
  entityType: string;
  entityId: string;
  before: Record<string, unknown> | null;
  after: Record<string, unknown> | null;
  createdAt: string;
}

export interface AuditLogListResponse {
  items: AuditLogItem[];
  total: number;
  page: number;
  limit: number;
  stats: {
    totalToday: number;
    rotationOverridesToday: number;
    subscriptionEditsToday: number;
    adminAccessToday: number;
  };
}


// ---------------------------------------------------------------------------
// Member Feedback, Reviews & Automatic Monthly Coach Scorecard
// ---------------------------------------------------------------------------

export const ReviewTargetTypeSchema = z.enum(["GYM", "COACH"]);
export type ReviewTargetType = z.infer<typeof ReviewTargetTypeSchema>;

export const SubmitMemberReviewItemSchema = z.object({
  subscriptionId: z.string().min(1),
  targetType: ReviewTargetTypeSchema,
  coachId: z.string().optional().nullable(),
  overallRating: z.number().int().min(1).max(5),
  subRatings: z.record(z.string(), z.number().int().min(1).max(5)).optional(),
  comment: z.string().trim().max(1500).optional().nullable(),
  isAnonymous: z.boolean().optional().default(false),
});
export type SubmitMemberReviewItemDto = z.infer<typeof SubmitMemberReviewItemSchema>;

export const SubmitMemberReviewsBatchSchema = z.object({
  reviews: z.array(SubmitMemberReviewItemSchema).min(1).max(10),
});
export type SubmitMemberReviewsBatchDto = z.infer<typeof SubmitMemberReviewsBatchSchema>;

export interface PendingReviewPrompt {
  subscriptionId: string;
  planName: string;
  planKind: PlanKind;
  grantsFloorAccess: boolean;
  startDate: string;
  daysSinceStart: number;
  targetType: ReviewTargetType;
  coachId: string | null;
  coachName: string | null;
}

export interface MemberReviewItem {
  id: string;
  gymId: string;
  memberId: string;
  memberName: string;
  memberCode: string;
  subscriptionId: string;
  planName: string;
  targetType: ReviewTargetType;
  coachId: string | null;
  coachName: string | null;
  overallRating: number;
  subRatings: Record<string, number> | null;
  comment: string | null;
  isAnonymous: boolean;
  createdAt: string;
}

export interface PendingReviewsResponse {
  pending: PendingReviewPrompt[];
  submitted: MemberReviewItem[];
}

export interface ReviewsSummary {
  totalReviews: number;
  avgOverallRating: number;
  gymReviewsCount: number;
  avgGymRating: number;
  coachReviewsCount: number;
  avgCoachRating: number;
  lowRatingCount: number;
  ratingDistribution: Record<number, number>;
}

export interface AdminReviewsListResponse {
  summary: ReviewsSummary;
  items: MemberReviewItem[];
}

export interface CoachMonthlyScorecardItem {
  rank: number;
  coachId: string;
  coachName: string;
  coachEmail: string;
  isActive: boolean;
  totalScore: number; // 0..100
  grade: "ممتاز" | "جيد جداً" | "جيد" | "يحتاج متابعة";
  isTopPerformer: boolean;
  reviewsScore: number; // 0..40
  salesScore: number; // 0..35
  disciplineScore: number; // 0..25
  metrics: {
    reviewsCount: number;
    avgRating: number;
    positiveReviewsCount: number;
    lowReviewsCount: number;
    collectedRevenueMinor: Minor;
    activeTraineesCount: number;
    deductionsCount: number;
    deductionsTotalMinor: Minor;
    bonusesCount: number;
    bonusesTotalMinor: Minor;
    rejectedAssignmentsCount: number;
    completedSessionsCount: number;
    noShowSessionsCount: number;
  };
  highlights: string[];
  warnings: string[];
}

export interface CoachMonthlyScorecardResponse {
  year: number;
  month: number;
  weights: {
    reviews: number;
    sales: number;
    discipline: number;
  };
  topCoach: CoachMonthlyScorecardItem | null;
  coaches: CoachMonthlyScorecardItem[];
}

export interface CoachOwnReviewsResponse {
  avgRating: number;
  totalReviews: number;
  lowRatingCount: number;
  positiveReviewsCount: number;
  subRatingAverages: Record<string, number>;
  recentReviews: MemberReviewItem[];
  monthlyScorecard: CoachMonthlyScorecardItem | null;
}
