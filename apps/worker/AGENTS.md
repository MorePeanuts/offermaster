# Reminder Worker Guidelines

Follow the [repository guidelines](../../AGENTS.md). Run commands from the workspace root.

## Delivery Lifecycle

- `src/main.ts` starts the consumer, scans the outbox, reports readiness, and handles shutdown.
- `src/outbox.ts` publishes due reminder IDs through the queue adapter. Repeated scans must be safe when multiple workers run.
- `src/delivery.ts` claims reminders, creates inbox notices, and handles SMTP delivery and retries.

## Concurrency and Recovery

Claim only the reminder identified by the queued job. Recheck cancellation, expiry, and the current activity before delivery. Merge missed offsets for the same activity revision. A stale job must never deliver a replacement reminder.

Keep network calls outside database transactions. Verify the lease and account preferences before sending. Match the lease token when recording success or failure so a delayed response cannot overwrite a newer attempt. Keep SMTP retry timing in the reminder record.

Update readiness only after a successful scan. A running process can still lose its database connection.

## Verification

After `pnpm check`, run `pnpm exec vitest run apps/worker/src/schedule.test.ts`. Use `docker compose run --rm --build test` for PostgreSQL and pg-boss coverage, including cancellation and lease takeover.

For startup or recovery changes, start the [isolated QA stack](../../README.md#契约与回归) and run `node scripts/check-restart.mjs`. This stops and restarts services in `offermaster-qa`.
