# EazyGym Mandatory Project Rules

Always follow the full `eazygym-system-standards` skill (`.agents/skills/eazygym-system-standards/SKILL.md`) when working anywhere in this repository.

## Non-Negotiable Guardrails
1. **All selects MUST be searchable**: NEVER write raw `<select>` tags in any app (`apps/staff`, `apps/coach`, `apps/member`). ALWAYS use `<SearchableSelect>` (or `<Select>`) from `@gym/ui`.
2. **Paginated & lightweight dropdowns**: Large entity pickers (members, visitors, invoices) MUST use debounced server-side pagination (`limit=20`, infinite scroll, `compact=true` for member pickers).
3. **Multi-tenant & integer piasters**: Always scope every DB query by `gymId`, and do all monetary math in integer piasters (`Minor`) converting at the Prisma boundary via `decimalToPiasters` / `piastersToDecimal`.
4. **Dual independent rotation queues**: Keep `FITNESS_PROFILE` (pure GYM plans) and `PT` (PT + Premium/Bundle Gym+PT plans) queues strictly isolated; advancing one MUST NEVER alter the other.
5. **Bundle commission split**: For Premium/Bundle plans with `commissionBasePrice`, compute `CommissionEntry` and coach-attributed `PaymentAllocation` strictly on `commissionBasePrice` (splitting the non-commissionable Gym slice to `coachId: null`).
6. **Manual barcodes**: Honor user-entered member barcodes on creation (never overwrite with auto-generation) and keep barcodes editable with gym-unique validation.
7. **Single PT sessions & walk-in day pass**: Support guest `name`, `phone`, `nationalId` in `Visitor` with automatic `AccessLog(DAY_PASS)` check-in, and support optional `coachId` on `SERVICE` items creating `PaymentAllocation(coachId)` + `EARNED` `CommissionEntry(invoiceItemId)`.
8. **Prisma migrations are mandatory (NEVER `db push` alone)**: Every change to `packages/db/prisma/schema.prisma` MUST produce a committed versioned SQL migration under `packages/db/prisma/migrations/<timestamp>_<name>/migration.sql` via `pnpm --filter @gym/db exec prisma migrate dev --name <descriptive_name>` (or `prisma migrate diff` + `prisma migrate deploy` when needed). NEVER use `prisma db push` as a substitute for migrations.
9. **Build shared packages**: Rebuild `@gym/ui`, `@gym/contracts`, and `@gym/db` whenever their source/schema changes, and verify `typecheck` on affected apps.
