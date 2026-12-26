---
name: writing-typescript
description: Conventions for readable, type-safe TypeScript. Covers naming conditions, early returns, modeling states as unions, returning Result for expected failures, and module layout. Use when writing, refactoring or reviewing .ts or .tsx code, including parsing untrusted input, designing a module's exports or error handling, or simplifying hard-to-read code. Not for plain JavaScript or runtime debugging.
license: MIT
metadata:
  author: nickrmurphy
---

# Writing TypeScript

A teammate should understand a function in one read, and a mistake should be a
build error where it was made. Follow the project's existing conventions when
they differ, and leave unrelated code alone.

## Start here

1. **Name your conditions.** Give a condition with two or more checks a name
   like `canSubmit`, so the `if` reads as a sentence. Keep separate questions,
   such as state and permission, in separate names. Map values to results with a
   `Record` lookup, not nested ternaries.
2. **Return early.** Handle exceptions in guard clauses, so the happy path is
   last and unindented.
3. **Model states with unions.** Flags and optional fields allow combinations
   that should not exist. List the real states:

   ```ts
   type EstimateRequest =
     | { kind: "loading" }
     | { kind: "failed"; error: Error }
     | { kind: "loaded"; estimate: Estimate };
   ```

## Functions

- Start with plain functions and plain data. Reach for a class, factory,
  provider or hook only when a function can't do the job.
- Pass dependencies as arguments. No hidden globals or singletons.
- Don't take boolean arguments; `save(estimate, true)` says nothing at the call
  site. Use separate functions, or a named option for a setting.
- Put side effects in the name: `findOrCreateUser`, not `getUser`.
- Keep one level of detail per function: all steps, or the mechanics of one.
- Don't extract a helper whose name says no more than its code, and don't
  abstract before the third use. Each helper costs the reader a jump.

## Names

- Use domain words (`lineItems`), not filler (`data`, `info`, `processItem`).
- Make booleans positive yes/no questions: `isDraft`, not `isNotReady`.
- Put units in names: `timeoutMs`, `priceCents`, `THIRTY_DAYS_MS`.

## Errors

Return expected failures, such as a failed lookup, so that callers can see and
must handle them. Throw only for bugs and broken setup.

```ts
type Result<T, E = Error> = { ok: true; value: T } | { ok: false; error: E };
```

Give errors callers react to a class or tagged union with a `code`. Don't match
on message text, which breaks when the wording changes.

Handle an error where something useful can be done; otherwise let it propagate.
Never swallow one or carry on in a broken state, and write messages that point
at the cause.

## Types

- Take untrusted input as `unknown` and check it once at the boundary. Don't
  silence the compiler with `any`, `as` or `!`.
- Annotate return types on exported functions, so an edit can't silently change
  the contract. React components are exempt.
- Prefer a plain type to a generic unless the type parameter links two things.

## Design

- Keep pure logic in the middle and I/O at the edges.
- Prefer declarative APIs, and configuration as data a reader can inspect, to
  imperative setup sequences.
- No magic: decorators, reflection, proxies, auto-registration, or functions
  that change behavior by the shape of their arguments.
- Don't tune performance without a profile.

## Modules

- One concept per file, named after it. No `helpers.ts` or `utils.ts`.
- Order: types, constants, main function, then helpers.
- Use named exports, and list them by name in barrel files, never `export *`.
- Use `reduce` only for simple totals; otherwise write a loop.
- Comments explain why (a constraint, workaround, tradeoff or invariant), and
  match the surrounding code's density. Update or delete a comment your change
  makes inaccurate.
- Write a TODO only when it names a ticket or a clear condition.

## Before finishing

- Can I summarize each function in one sentence?
- Does every complex condition have a name?
- Is the happy path easy to spot?
- Do the types prevent bad states?
- Would any helper be clearer inline?
