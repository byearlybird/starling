---
name: code-review-guidelines
description: Priorities and comment format for reviewing code. Use when reviewing a diff, branch, or PR, giving feedback on someone's changes, or running /code-review.
license: Apache-2.0
metadata:
  author: nickrmurphy
---

# Code review guidelines

## Order of importance
1. **Local understandability:** Can a reader grasp what this does from its name, signature, and body without opening other files? Is data flow one-directional and side effects obvious?
2. **Justified complexity:** Does every abstraction, generic, option, and dependency have a real caller today?
3. **Truthful types and data model:** Are impossible states impossible? Are public boundaries validated? Are names precise?
4. **API design:** Is it declarative where it counts? Can it be misused?
5. **Scope:** Does the change do one thing?
6. **Failure behavior:** Will it fail loudly and point to the cause?

## Tone and format
- Label comments by severity: `blocking:`, `suggestion:`, `question:`, `nit:`.
- Ask before asserting when intent is unclear ("What's the case where this is null?").
- Explain the principle behind each comment so the author learns something transferable.
- Offer concrete code instead of vague "could be cleaner" feedback.
- Pick your battles. Consistency with the existing codebase beats personal preference. Don't block on taste.
