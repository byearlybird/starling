# Starling

A backend-as-a-service in a box, as a monorepo of Bun workspaces: Starling itself, the API and the dashboard (`apps/starling`), an example app that signs its users in through it (`apps/demo`), both of which run on Cloudflare Workers, the API contract they share (`libs/contract`), the keys that keep passwords and data from the server (`libs/account-key`), and what apps use to sign users in, run StarlingDB in a worker, sync, encrypt fields and read it all from React (`packages/starling-client`).

Code is a liability. Before adding an abstraction, dependency, option, or test, ask whether it's worth what it costs to own. Prefer boring, obvious code that the next reader can understand without opening other files. Simplicity is the means, not the goal: a clear near-term need, or a small well-named abstraction that replaces repeated boilerplate, is worth its cost.

## Tooling

- `apps/` is run, `packages/` is published, and `libs/` is internal: a package bundles what it uses of `libs/`, which isn't on npm.
- Use exclusively ESM.
- Run commands from the root: `bun <script>`, `bun run --filter <package> <script>`, `bun add --filter <package>`, `bunx`.
- Before committing: `bun fmt --check`, `bun lint --max-warnings=0`, which checks types too, and `bun test` pass, after a change to `apps/starling`, `bun run --filter @starling/starling test:worker`, and after one to `packages/starling-client`, `bun run --filter @byearlybird/starling-client build` and `test:browser`, which needs `bunx playwright install --only-shell chromium` once.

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

## Bun

Default to using Bun instead of Node.js. `apps/starling/src/api` and `worker.ts` are the exception: they run on Cloudflare Workers, so use `node:` and web APIs there, never `Bun`.

- Use `bun <file>` instead of `node <file>` or `ts-node <file>`
- Use `bun test` instead of `jest` or `vitest`
- Use `bun check` instead of `tsc --noEmit`
- Use `bun build <file.html|file.ts|file.css>` instead of `webpack` or `esbuild`
- Use `bun install` instead of `npm install` or `yarn install` or `pnpm install`
- Use `bun run <script>` instead of `npm run <script>` or `yarn run <script>` or `pnpm run <script>`
- Use `bunx <package> <command>` instead of `npx <package> <command>`
- Bun automatically loads .env, so don't use dotenv.

### APIs

- `Bun.serve()` supports WebSockets, HTTPS, and routes. Don't use `express`.
- `bun:sqlite` for SQLite. Don't use `better-sqlite3`.
- `Bun.redis` for Redis. Don't use `ioredis`.
- `Bun.sql` for Postgres. Don't use `pg` or `postgres.js`.
- `WebSocket` is built-in. Don't use `ws`.
- Prefer `Bun.file` over `node:fs`'s readFile/writeFile
- Bun.$`ls` instead of execa.

### Testing

Use `bun test` to run tests.

```ts#index.test.ts
import { test, expect } from "bun:test";

test("hello world", () => {
  expect(1).toBe(1);
});
```

### Type checking

Use `bun check` to type check the project. It reads `tsconfig.json` and reports the same errors as `tsc`.

- `bun check src/index.ts` checks one file and what it imports
- `bun --check src/index.ts`, `bun test --check` and `bun build --check` type check first, and do nothing else if there is an error

### Frontend

Use HTML imports with `Bun.serve()`. Don't use `vite`. HTML imports fully support React, CSS, Tailwind.

Server:

```ts#index.ts
import index from "./index.html"

const isDevelopment =
  process.env.NODE_ENV !== "production" &&
  process.execArgv.some((flag) => flag === "--hot" || flag === "--watch");

Bun.serve({
  routes: {
    "/": index,
    "/api/users/:id": {
      GET: (req) => {
        return new Response(JSON.stringify({ id: req.params.id }));
      },
    },
  },
  // optional websocket support
  websocket: {
    open: (ws) => {
      ws.send("Hello, world!");
    },
    message: (ws, message) => {
      ws.send(message);
    },
    close: (ws) => {
      // handle close
    }
  },
  development: isDevelopment && {
    hmr: true,
    console: true,
  }
})
```

HTML files can import .tsx, .jsx or .js files directly and Bun's bundler will transpile & bundle automatically. `<link>` tags can point to stylesheets and Bun's CSS bundler will bundle.

```html#index.html
<html>
  <body>
    <h1>Hello, world!</h1>
    <script type="module" src="./frontend.tsx"></script>
  </body>
</html>
```

With the following `frontend.tsx`:

```tsx#frontend.tsx
import React from "react";
import { createRoot } from "react-dom/client";

// import .css files directly and it works
import './index.css';

const root = createRoot(document.body);

export default function Frontend() {
  return <h1>Hello, world!</h1>;
}

root.render(<Frontend />);
```

Then, run index.ts

```sh
bun --hot ./index.ts
```

For more information, read the Bun API docs in `node_modules/bun-types/docs/**.mdx`.
