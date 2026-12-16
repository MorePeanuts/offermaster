# Repository Guidelines

## Project Structure & Module Organization

OfferMaster uses a pnpm workspace. Each app keeps source in `src/`.

- `apps/web` contains the React/Vite dashboard. Put static assets in `apps/web/public/`.
- `apps/api` contains NestJS controllers, guards, and application services.
- `apps/worker` processes reminders through pg-boss.
- `packages/domain` holds shared stage, calendar, and reminder rules. Keep these independent of React and NestJS.
- `packages/contracts` holds Zod schemas and generated API types. Use `packages/db` for Prisma models and migrations, and `packages/integrations` for SMTP and queue adapters.

## Build, Test, and Development Commands

Run commands from the repository root. Use Node.js 24 and pnpm 10.34.10 for host tooling.

- `docker compose up -d --build --wait` builds the stack, applies migrations, and starts the [dashboard](http://127.0.0.1:3180). Preview email in [Mailpit](http://127.0.0.1:8180).
- `pnpm install --frozen-lockfile` installs locked dependencies.
- `pnpm check` generates Prisma Client, compiles workspace projects, and checks types. `pnpm build` also bundles the Web app.
- After API changes, run `pnpm openapi` and commit both `docs/openapi.json` and `packages/contracts/src/openapi.ts`. Verify with `pnpm openapi:check`.

## Coding Style & Naming Conventions

Use strict TypeScript, two-space indentation, single quotes, no semicolons, and a 100-column print width. Run `pnpm format:check` to check Prettier formatting. Use PascalCase for React components, camelCase for functions, and NestJS suffixes such as `applications.service.ts`. Use `python` by default for Python commands.

## Testing Guidelines

Keep Vitest `*.test.ts` files beside the code they exercise. Put cross-service tests in `tests/` and Playwright `*.spec.ts` scenarios in `e2e/`. Cover changed behavior and add regression cases for bug fixes. No numeric coverage threshold is configured.

`pnpm test` skips database tests without `TEST_DATABASE_URL`. Run `docker compose run --rm --build test` for the full Vitest suite. Browser tests create accounts. Follow the [README](README.md#契约与回归) to start the isolated QA stack and set `BASE_URL` and `MAILPIT_URL` before running `pnpm e2e` with Chrome.

## Commit & Pull Request Guidelines

Keep commits focused. Follow the existing `type(scope): imperative summary` convention, for example `fix(worker): suppress cancelled reminders`. In pull requests, describe the behavior change, link relevant issues, list tests run, and flag migration or configuration changes. Include screenshots with synthetic data for visible UI changes.
