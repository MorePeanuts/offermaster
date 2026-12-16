# NestJS API Guidelines

Follow the [repository guidelines](../../AGENTS.md). Run commands from the workspace root.

## Request Handling

`src/api.ts` configures the application and the `/api` prefix. Group endpoints under the relevant feature in `src/auth/` or `src/applications/`. Keep HTTP decorators and parameter parsing in controllers. Put authorization decisions and transactional operations in services.

The global `SessionGuard` protects routes by default. Use `@Public()` only for intentionally anonymous endpoints. Derive the owner from `@CurrentUser()` and scope every user-owned lookup and mutation to that account.

## Writes and Contracts

Check the submitted version in the database update itself. Return 409 for stale writes. Keep application changes, activity synchronization, history, and reminder updates in one transaction. Preserve consistent lock ordering for batch edits.

Register request and response schemas in `src/openapi.ts`. Use `@Input()` for validated bodies and document the status and response schema, including empty 204 responses.

Use the shared filter in `src/errors.ts` to translate failures into client messages. Keep raw database errors and SMTP diagnostics out of responses.

## Verification

Run `pnpm check` and `pnpm exec vitest run apps/api`. For endpoint changes, update `src/openapi.test.ts`, run `pnpm openapi`, and verify with `pnpm openapi:check`. Exercise ownership, invalid input, and concurrent writes in `tests/integration.test.ts` using `docker compose run --rm --build test`.
