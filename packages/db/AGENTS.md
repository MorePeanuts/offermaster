# Database Guidelines

Follow the [repository guidelines](../../AGENTS.md). Run commands from the workspace root.

## Schema and Migrations

Maintain PostgreSQL models in `prisma/schema.prisma`. Add a new ordered directory under `prisma/migrations/` with a reviewed `migration.sql`. Preserve applied migrations, especially `0001_workspace`. The legacy upgrade in `migrate.mjs` uses its SQL to verify existing columns before recording the baseline.

Review SQL for check constraints, partial indexes, and backfills. Test both empty databases and populated upgrades in isolated environments. Back up existing data before upgrading. Run `pnpm generate` to refresh Prisma Client. Leave `src/generated/` out of Git.

## Persistence Rules

Use `src/applications.ts` for mapping between relational rows and shared models. Preserve activity IDs and display order. Store date-only values as PostgreSQL dates and exact times as timestamps with time zone. Retain the original IANA zone.

Pass the caller's transaction into activity and reminder synchronization. In `src/schedule.ts`, preserve existing deliveries on unrelated edits and invalidate obsolete reminders when timing changes.

Include the owner ID in application lookups and composite foreign keys to preserve account isolation.

## Verification

Run `pnpm check` and `docker compose run --rm --build test`. Import `setupTestDb` from `@offermaster/db/testing` for isolated integration tests and call its cleanup function even on failure. Use the [legacy fixture](../../scripts/legacy-fixture.mjs) to check login, snapshots, and reminders across upgrades.
