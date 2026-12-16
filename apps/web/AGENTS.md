# Web Dashboard Guidelines

Follow the [repository guidelines](../../AGENTS.md). Run commands from the workspace root.

## Where Changes Belong

- Use `src/main.tsx` for navigation and the authenticated shell. Keep account controls in `Account.tsx`.
- Put board, table, and application editor changes in `src/applications/`. Keep calendar, activity forms, and ICS export in `src/schedule/`.
- Keep CSV parsing and mapping in `src/csv.ts` so tests can exercise them independently of `Transfer.tsx`.

## Data and Interaction

Use the typed HTTP client in `src/client.ts` and TanStack Query hooks in `src/queries.ts`. Pass cancellation signals through reads. On a 409 conflict, refresh the workspace and let the user review the latest version before saving again.

Use application IDs as keys. Two applications can share a company and role. Keep user-facing copy in Simplified Chinese. Preserve both mouse and touch dragging in `lanes.tsx` and keep the stage menu accessible without dragging.

Scope saved filters to the signed-in account. When changing session handling, verify that switching accounts clears the previous user's workspace and history from view.

## Verification

Run `pnpm build` and `pnpm exec vitest run apps/web`. For interaction changes, use the [isolated QA setup](../../README.md#契约与回归) and run the relevant Playwright spec, for example `pnpm e2e e2e/applications.spec.ts`. Check the saved state after reloading.
