# Starling

A backend-as-a-service in a box, as a monorepo of pnpm workspaces: Starling itself, the API and the dashboard (`apps/starling`), an example app that signs its users in through it (`apps/demo`), both of which run on Cloudflare Workers, the API contract they share (`libs/contract`), the keys that keep passwords and data from the server (`libs/account-key`), and what apps use to sign users in, run StarlingDB in a worker, sync, encrypt fields and read it all from React (`packages/starling-client`).

Code is a liability. Before adding an abstraction, dependency, option, or test, ask whether it's worth what it costs to own. Prefer boring, obvious code that the next reader can understand without opening other files. Simplicity is the means, not the goal: a clear near-term need, or a small well-named abstraction that replaces repeated boilerplate, is worth its cost.

## Tooling

- `apps/` is run, `packages/` is published, and `libs/` is internal: a package bundles what it uses of `libs/`, which isn't on npm.
- Use exclusively ESM.
- Run commands from the root: `vp run <script>`, `vp run --filter <package> <script>`, `vp add --filter <package>`, `vp exec`.
- Before committing: `vp check`, which checks formatting, lint and types, and `vp run test` pass, and after a change to `packages/starling-client`, `vp run --filter @byearlybird/starling-client build` and `vp run test:browser`, which needs `vp exec --filter @byearlybird/starling-client playwright install --only-shell chromium` once.

## Skills

- Writing or reviewing TypeScript: `writing-typescript`.
- Styling a component: `styling-components`.
- Designing a React component's API: `vercel-composition-patterns`.
- Committing: `writing-commits`.
- Reviewing code: `code-review-guidelines`.

## Writing code

- Name source files in kebab-case, components included.
- In an app's UI, each file in `routes/` declares its page or layout with `createPage` or `createLayout`, beside its component. `router.tsx` gives every page its path, and adds the guards and layouts around them. A component that's shared, or big enough to stand alone, goes in `components/`.
- Colocate things that change together; design features to be cleanly deletable.
- Standard library before a dependency; if it's ~30 clear lines, don't install a package.
- One purpose per change, so a behavior change is never hidden inside a refactor.
- An expected failure is returned, not thrown, by plain functions: `null` when there is one obvious reason, a `Result` union otherwise. Route handlers turn it into an `ORPCError`, or an error the contract declares. Unions carry a `kind` field, and every `switch` over one is exhaustive.
- Parse input where it enters from outside: requests, responses, third-party replies and URLs. Trust it after that; IDs are plain strings. `libs/contract` does this for the API's requests. Call a `zod/mini` schema's `safeParse`, or `parse` where a failure should throw, and infer the type from the schema. Data that never crosses a boundary needs only a type.

## Tests

A test earns its place when it fails only if something real is broken, and survives a behavior-preserving refactor.

- Write behavioral tests through public interfaces, tests of tricky logic (parsers, state machines, date math, rate limits, token expiry), regressions pinned to real bugs, integration tests at key boundaries, and property tests for invariants. Keep them fast and deterministic.
- Suggest deleting tests that fail that bar: ones that mirror the implementation, verify their own mocks, or test the framework or the type system. Keep enough that refactoring stays safe.
- Fix a flaky test or delete it; a retry hides the cause.

## Documentation

Docs that drift from the code are worse than none, so keep them few and beside the code they describe.

- Document public API boundaries (exported library surfaces, wire protocols, schemas) where callers can't reasonably read the source. If an API needs extensive docs to use correctly, simplify the API.
- Prefer executable docs (tests, type-checked examples) to prose that can go stale.
- Keep READMEs lean: what it is, how to run it, how to test it, where things live.

## Product and scope

- Treat requirements as proposals with costs. Separate the user need from the proposed solution.
- When a request looks expensive for its value, say so with alternatives and tradeoffs: propose the 80% version, make long-term costs visible, and suggest cheaper ways to learn first. When it doesn't, just do it.
- Be skeptical of rarely used settings, "make it configurable" instead of a decision, and speculative data model commitments.
- Once a decision is made, commit to it.

## Vite+

[Vite+](https://viteplus.dev/guide/) is the one toolchain: `vp` manages Node and pnpm, runs scripts, formats, lints, checks types, tests with Vitest, and builds the apps with Vite and the client with tsdown. Its settings are in the root `vite.config.ts`, and its docs in `node_modules/vite-plus/docs`.

None of the apps run in Node: Starling runs on Cloudflare Workers, and the pages in browsers. So use web APIs, and `node:` modules in `apps/starling/src/api`.

`apps/starling/src/api` is Starling's core, and knows nothing of Cloudflare, so that it could move to another host. `src/cloudflare` passes in what it needs: a `Database`, a way to find each `SyncedDatabase`, and the client's address.

- `vp install`, `vp run <script>` and `vp exec <command>`, never their `npm`, `npx`, `yarn`, `pnpm` or `bun` equivalents.
- `vp check`, never `tsc`. `vp check --fix` also fixes what it can.
- `vp run test`, never `vp test`, which also runs the tests that need a browser.
- Import from `vite-plus` and `vite-plus/test`, never `vite` or `vitest`.
- Vite+ brings its own Vite and Vitest, so their versions in `pnpm-workspace.yaml` go together. `vp migrate` updates them.
