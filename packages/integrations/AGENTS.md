# Integration Adapter Guidelines

Follow the [repository guidelines](../../AGENTS.md). Run commands from the workspace root.

## SMTP

`src/mail.ts` exposes the `SendEmail` interface, SMTP transport, and mail mode. Keep the transport configurable through environment variables. Document new settings in the root `.env.example` using safe placeholders. Never log credentials, verification codes, or message bodies.

Preserve the distinction between `off`, `preview`, and `external`. Verification through Mailpit applies only to preview delivery. Switching to an external relay requires fresh verification. Keep connection and socket timeouts bounded so a stalled relay releases the Worker.

## Queue

Expose pg-boss through `@offermaster/integrations/queue`. Keep job payloads limited to the reminder ID. Use that ID as the singleton key so simultaneous scans cannot enqueue duplicate active deliveries.

The Worker owns reminder eligibility and SMTP backoff. Coordinate queue expiry changes with the delivery lease in `apps/worker/src/delivery.ts`. Sanitize errors before pg-boss persists them and stop consumers gracefully during shutdown.

Pass the test schema to `openReminderQueue` so integration tests cannot consume jobs from the running application.

## Verification

Run `docker compose run --rm --build test` for queue and mail-mode integration tests. For SMTP changes, use the [isolated QA environment](../../README.md#契约与回归) with Mailpit and run `pnpm e2e e2e/workspace.spec.ts`. Use synthetic accounts and keep test messages inside the preview environment.
