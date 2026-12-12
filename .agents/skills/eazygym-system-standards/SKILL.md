---
name: eazygym-system-standards
description: >-
  Core engineering, UI/UX, performance, and domain business rules for the EazyGym
  (Power Core Gym System) monorepo. Activate whenever building, modifying, or
  reviewing any frontend component, page, form, API endpoint, Prisma schema,
  commission/payroll calculation, POS flow, check-in scan flow, or coach rotation
  feature in this repository.
---

# EazyGym System Standards & Core Rules

Follow these mandatory standards on every change across `gym-system` (`apps/api`, `apps/staff`, `apps/coach`, `apps/member`, `packages/*`).

---

## 1. Mandatory UI & UX Standards

### 1.1 Every Select Input MUST Be Searchable (Zero Raw `<select>`)
- **NEVER** use raw HTML `<select>` elements anywhere in `apps/staff`, `apps/coach`, `apps/member`, or `packages/ui`.
- **ALWAYS** use `<SearchableSelect>` (or `<Select>`, which wraps `<SearchableSelect>`) imported from `@gym/ui`.
- `<SearchableSelect>` renders via a `document.body` portal (`z-[9999]`), supports RTL Arabic normalization (`أ/إ/آ -> ا`, `ة -> ه`, `ى -> ي`), keyboard navigation (`ArrowUp`/`ArrowDown`/`Enter`/`Escape`), and works with both `options={[...]}` props and `<option>` children.
- When integrating with `react-hook-form`, pass controlled props `value={watch("field") || ""}` and `onValueChange={(val) => setValue("field", val)}` instead of `{...register("field")}`.
- **Verification check** after any frontend edit:
  ```powershell
  Get-ChildItem -Path "gym-system\apps\staff\src","gym-system\apps\coach\src","gym-system\apps\member\src" -Recurse -Include *.tsx | Select-String -Pattern "<select\b"
  ```
  Must return **0 matches**.

### 1.2 Large Entity Pickers MUST Be Server-Side Paginated & Lightweight
- Never load unbounded lists (e.g., all members or all invoices) into memory for dropdowns or search bars.
- Member pickers (Check-in Scan `/`, POS `/pos`, modals) MUST use:
  - Debounced server-side search (`200-250ms`) with stale-request cancellation.
  - DB-level pagination (`page`, `limit=20`) with infinite scroll / "load more".
  - `compact=true` on `GET /members` whenever only picker fields (`id, code, name, phone, photoUrl, isBlocked`) are needed, skipping heavy subscription/wallet/allocation joins.
- On the Check-in Scan page (`/`), never auto-open the member dropdown on programmatic `autoFocus` so hardware barcode scanners and the result banner stay unobstructed; only highlight dropdown index `0` on explicit `ArrowDown` or ambiguous multi-match search.

### 1.3 RTL Arabic First
- All staff, coach, and member UI copy, validation errors, toast messages, and placeholders MUST be clear Arabic with `dir="rtl"`.
- Keep EazyGym visual design tokens consistent (`#14181F`, `#C6F24E`, `#F2F4F1`, `#E1E5DF`, `#5B6470`).

---

## 2. Core Architecture & Monorepo Rules

### 2.1 Multi-Tenancy (`gymId`)
- Every business table carries `gymId`.
- Every query, update, delete, and uniqueness check MUST scope by `gymId` from the authenticated request context (`GymContextGuard`). Never trust a client-supplied `gymId`.

### 2.2 Money & Precision
- Store money in PostgreSQL as `Decimal(12, 2)`.
- Operate in integer **piasters (`Minor`)** across `@gym/domain`, `@gym/contracts`, API DTOs, and frontend calculations.
- Convert strictly at the Prisma boundary using `decimalToPiasters()` and `piastersToDecimal()` from `@gym/db`.

### 2.3 Single Invoice Model + Append-Only Financial Ledger + Open Shift Gate
- Everything sold (subscriptions, services, single sessions, bar products) goes through ONE `Invoice` + `InvoiceItem` + `Payment` + `PaymentAllocation` pipeline.
- Money records (`Payment`, `WalletTransaction`, `CashVoucher`, `Expense`) are append-only; reversals/voids create negative offsetting rows.
- Every financial or attendance action requires an **OPEN `Shift`** (`shiftId` is mandatory on invoices, payments, vouchers, and expenses).

### 2.4 Database Schema Changes MUST Use Prisma Migrations (NEVER `db push` Alone)
- **NEVER** rely on `prisma db push` alone for schema changes. Every modification to `packages/db/prisma/schema.prisma` **MUST** generate a versioned SQL migration file in `packages/db/prisma/migrations/<timestamp>_<descriptive_name>/migration.sql` so changes are tracked in Git and safely deployable across environments via `prisma migrate deploy`.
- Standard workflow after editing `packages/db/prisma/schema.prisma`:
  1. Run `pnpm --filter @gym/db exec prisma migrate dev --name <descriptive_name>` (use `--create-only` if you need to inspect or customize the SQL before applying, then apply with `prisma migrate dev` or `prisma migrate deploy`).
  2. Never write UTF-8 BOM into `.sql` or `.prisma` files on Windows PowerShell.
  3. Verify clean migration state with `pnpm --filter @gym/db exec prisma migrate status` (`Database schema is up to date!`).
  4. On Windows, if the local API dev server locks `query_engine-windows.dll.node` (`EPERM` during client generation), create/apply the migration SQL with `--skip-generate` or `prisma migrate deploy`, then remind the user to stop the API server, run `pnpm --filter @gym/db prisma:generate`, and restart.

### 2.5 Shared Package Build Discipline
`@gym/contracts`, `@gym/db`, `@gym/ui`, and `@gym/domain` export compiled `./dist` files:
- After editing `packages/contracts/src/*` -> run `pnpm --filter @gym/contracts build`.
- After editing `packages/ui/src/*` -> run `pnpm --filter @gym/ui build`.
- After editing `packages/db/prisma/schema.prisma` -> create & apply a Prisma migration (see 2.4), run `pnpm --filter @gym/db prisma:generate` (with API server stopped on Windows if locked), and run `pnpm --filter @gym/db build`.
- Always verify with `typecheck` on every affected workspace package (`@gym/api`, `@gym/staff`, `@gym/coach`, `@gym/member`, `@gym/ui`).

---

## 3. Core Gym Domain Business Rules

### 3.1 Member Barcodes / Codes
- If staff enters a manual barcode/code during member creation, **save it as-is** after checking gym-scoped case-insensitive uniqueness (`409 CODE_EXISTS`); **never** overwrite a manual barcode with auto-generation.
- Auto-generate a unique code ONLY when the barcode field is left empty.
- Barcodes MUST remain editable via `PATCH /members/:id` (`EditMemberDialog`), enforcing non-empty + gym-scoped case-insensitive uniqueness.

### 3.2 Dual Independent Coach Rotation Queues (`RotationQueueKind`)
- `CoachRotationQueue` maintains **two strictly isolated queues** per gym:
  1. `FITNESS_PROFILE`: used ONLY for new members purchasing pure `GYM` plans.
  2. `PT`: used ONLY for `PT` plans and **Premium / Bundle (`GYM + PT`)** plans (`kind: "PT"` with `grantsFloorAccess: true`).
- Advancing (`moveToBack`) a coach in the `PT` queue MUST NEVER modify their position or turn count in `FITNESS_PROFILE`, and vice versa.
- Manual coach assignments requested by a member MUST NEVER consume a rotation turn or move the coach in either queue.

### 3.3 Premium / Bundle Plans (`commissionBasePrice`)
- A Premium / Bundle plan (Gym + PT sold together at a bundled price, e.g., `1500 EGP = 400 Gym + 1100 PT`) is modeled as `kind: "PT"`, `grantsFloorAccess: true`, `commissionable: true`, with `commissionBasePrice` set to the PT portion (`1100 EGP`).
- Both `CommissionEntry.baseAmount` and coach-attributed `PaymentAllocation` rows MUST be calculated on `commissionBasePrice` (scaled proportionally on invoice discounts and partial/installment payments), splitting the non-commissionable Gym portion into a separate `PaymentAllocation` row with `coachId: null`.
- Premium / Bundle plans MUST route through the `PT` rotation queue and MUST NOT trigger `FITNESS_PROFILE` intake/rotation.

### 3.4 Single Sessions / Walk-In Day Pass & Single PT Sessions
- Single sessions are sold as `SERVICE` items (from `/catalog` or custom single-session price) via POS (`/pos`) or the Quick Action (`SingleSessionDialog`) on Check-in Scan (`/`).
- Walk-in single-session guests record `name`, `phone`, and `nationalId` in `Visitor`, link `Invoice.visitorId`, and automatically record check-in in both `AccessLog` (`reason: "DAY_PASS"`, `allowed: true`) and `VisitorAttendance` (`invitedByMemberId: null`, `invoiceId`).
- When a coach (`coachId`) is assigned to a single PT `SERVICE` item:
  - Persist `InvoiceItem.coachId`.
  - Attribute `PaymentAllocation.coachId` to that coach (counts toward monthly tier revenue).
  - Create an immediately `EARNED` `CommissionEntry` linked to `invoiceItemId` (`subscriptionId: null`) so it flows into monthly commission reports, Coach Portal, and Payroll automatically (and voids cleanly if the invoice is voided).

### 3.5 Class Subscriptions & Class Coach Commissions (`classCommissionPercent`)
- Every `CLASS` subscription MUST link the member to its `ClassSchedule` (`SubscriptionClassSlot`) AND to that schedule's instructor (`CoachAssignment` with `reason: "CLASS_INSTRUCTOR"`, `CoachTrainee`, `InvoiceItem.coachId`, `PaymentAllocation.coachId`, and `CommissionEntry` rows).
- When a `CLASS` plan already has a fixed `plan.classScheduleId`, POS adds it directly to the cart without an unnecessary class-picker modal, `QuickSubscribeDialog` displays the linked class/coach read-only, and the backend enforces `plan.classScheduleId`.
- Class commissions use the gym's configurable `Gym.classCommissionPercent` (default `50%`, range `0..100`, editable in `/settings`) applied to collected class subscription milestones — strictly separate from PT revenue tiers (class revenue MUST NOT skew PT tier thresholds, and closing a payroll run freezes class entries at `classCommissionPercent` and PT entries at the coach's PT tier `%`).

### 3.6 AI-Powered Workout & Nutrition Plans + Member Workout Logging
- Workout Plans (`WorkoutPlan` -> `WorkoutDay` -> `WorkoutDayExercise`) and Nutrition Plans (`NutritionPlan` -> `NutritionDay` -> `NutritionMeal` -> `NutritionDayFood`) are AI-first (storing exercise/food details, macros, instructions, and alternatives directly without requiring pre-seeded catalogs).
- `POST /training/ai/chat` follows an interactive clarifying protocol: when prompt details are missing (taking auto-loaded `FitnessProfile` & latest `FitnessAssessment` into account), it returns `status: "NEEDS_INFO"` with clickable Arabic option chips; when complete, it returns `status: "READY"` with strict JSON adhering to NASM OPT 6-phase, biomechanical diversity, and sports-nutrition macro distribution rules.
- Members log sessions via `POST /training/my/workout-logs` (weight, reps, RIR) and weights via `POST /training/my/body-weight`; the API computes Progressive Overload diffs, Epley 1RM, goal-aware Smart Weight Recommendations, and Deload detection, notifying the assigned coach automatically.
