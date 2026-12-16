# Shared Contract Guidelines

Follow the [repository guidelines](../../AGENTS.md). Run commands from the workspace root.

## Public Interfaces

Keep shared TypeScript models, stage names, and draft defaults in `src/model.ts`. Define reusable Zod validators in `src/validation.ts` and request bodies in `src/requests.ts`. Export shared runtime definitions through `src/index.ts`. Keep these modules usable in a browser.

When adding a field, update the model, validator, and applicable defaults together. Check how older history snapshots and CSV imports behave when the field is missing. Preserve the distinction between an editable `Draft` and server-managed `Application` fields such as ID and version.

## Generated API Types

The API registers HTTP schemas in `apps/api/src/openapi.ts`. Clients import generated types from `@offermaster/contracts/api`. Do not edit `src/openapi.ts` by hand.

1. Run `pnpm generate` on a fresh checkout to prepare Prisma Client.
2. Run `pnpm openapi` after changing the HTTP contract. Review and commit both `docs/openapi.json` and `packages/contracts/src/openapi.ts`.
3. Run `pnpm check` and `pnpm openapi:check` to catch incompatible consumers and stale output.

## Tests

Add validator cases beside the affected schema. Include valid input and rejected boundary values. Update `apps/api/src/openapi.test.ts` when endpoint shapes or response codes change.

For example, accept parallel activities with distinct IDs and reject repeated IDs within a single application, even when UUID casing differs.
