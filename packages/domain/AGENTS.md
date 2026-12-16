# Domain Rules Guidelines

Follow the [repository guidelines](../../AGENTS.md). Run commands from the workspace root.

## Module Boundaries

Keep rules reusable by the Web app, API, and Worker. Use shared types from `@offermaster/contracts`. Keep framework components, database queries, and external services out of this package. Export public functions through `src/index.ts`.

- `src/applications.ts` owns stage templates, transitions, and follow-ups. Preserve parallel activities when changing the main stage.
- `src/calendar.ts` groups activities and checks conflicts. Identify an activity by both application ID and activity ID.
- `src/time.ts` calculates target times. `src/schedule.ts` converts reminder offsets into delivery and expiry times.

## Time Semantics

Pass the current time explicitly to time-sensitive calculations so tests can use fixed inputs. A date-only task receives a morning reminder in its own zone and remains due throughout that day.

For a timed assessment, subtract the required duration from the closing time. A 90-minute test closing at 18:00 has a latest start of 16:30. Keep appointment end times exclusive when checking overlaps.

Check that adjacent interviews ending and starting at 15:00 produce no conflict warning.

## Verification

Add focused `*.test.ts` cases beside new rules. Cover midnight boundaries, time zones, and rescheduling where relevant. Run `pnpm test` from the root to compile shared code and exercise existing Web and Worker consumers.
