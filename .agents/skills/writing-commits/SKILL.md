---
name: writing-commits
description: Conventions for git commit messages. Covers choosing a Conventional Commits type and scope, marking breaking changes, and word limits for the description and body. Use when committing, amending, squashing or rewording commits, or when titling a pull request that will be squash-merged.
license: Apache-2.0
metadata:
  author: nickrmurphy
---

# Writing commits

Use Conventional Commits. Someone scanning `git log --oneline` should learn what
changed and whether it affects them. Follow the project's own commit rules when
they differ.

## Limits

- **Description** (after the colon): 10 words at most.
- **Body**: 50 words at most, and only when the diff can't show the reason.
  Footers don't count.

If the description won't fit, look for a second change and split the commit.
If it is one change, name the outcome and drop the details.

## Type

Choose by the effect on users of the project, not by the files touched:

- `feat`: they can do something new.
- `fix`: something broken now works.
- `refactor`: the code changed and behavior didn't.
- `docs`, `test`, `ci`, `build`, `perf`: only that area changed.
- `chore`: nothing else fits.

Add `!` when users must change something to upgrade, and say what in a
`BREAKING CHANGE:` footer.

## Scope

Add a scope only when the change sits in one named part of the project, such as
a package or skill. Reuse scopes from `git log` before inventing one.

## Wording

Write the description in the imperative, in lowercase except for names, with no
final period. Use the body for why: a constraint, tradeoff or rejected option.

One commit doing two things:

```
feat: update the Sheet component to merge in Drawer and also pin Base UI to 1.7.0
```

Split, with the breaking change marked:

```
feat(sheet)!: merge Drawer into Sheet

BREAKING CHANGE: replace Drawer with Sheet.
```

```
build: pin Base UI to 1.7.0

Sheet relies on its internals.
```

## Before committing

Count the words in the description and body. Cut or split if either is over.
