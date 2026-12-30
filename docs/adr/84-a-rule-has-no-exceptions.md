# 84. A rule has no exceptions

## Context

A lint rule or a structure test exists for one reason: when it passes, the code is right, and nobody has to look. An agent can then trust the structure, and a mistake fails before a person reads it.

A list of exceptions beside the rule removes this. The check passes, but the code is wrong. Each person must read the rule, then the list, and then decide what is true. The list needs its own rules, its own tests and its own reviews. All of this takes time from people and from CI, and no code gets better.

## Decision

- A rule has no exceptions: no list of known violations, no "undecided", no second level of rules.
- A rule covers only the code that is right today. The other code has no line in the rule.
- To cover more code, first correct that code. Then add it to the rule.
- When a rule finds a mistake, correct the code, not the rule.
- If we cannot keep a rule, delete it.

[`packages/dev-scripts/imports.ts`](../../packages/dev-scripts/imports.ts) works in this way: a crate or a package has a line when its imports are right.

## Consequences

A new mistake in code that the rule does not cover does not fail CI. The answer is to correct that code and add it, not to list its mistakes.
