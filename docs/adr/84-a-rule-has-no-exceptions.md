# ADR 84: A rule has no exceptions

A lint rule or a structure test has no list of exceptions: no known violations, no "undecided", no second level of rules.

## Why

- A rule saves time: when it passes, the code is right, and nobody has to look.
- With a list of exceptions, the rule passes on wrong code. Each person must read the rule and the list, and then decide what is true.
- The list needs its own tests and reviews. This takes the time of people and of CI, and no code gets better.

## The rules

1. **A rule covers only the code that is right today.** It does not name the other code.
2. **To cover more code, first correct that code.** Then add it to the rule.
3. **When a rule finds a mistake, correct the code**, not the rule.
4. **If we cannot keep a rule, delete it.**

**Example:** [`imports.ts`](../../packages/dev-scripts/imports.ts) has a line for each crate and package whose imports are right. A crate with a wrong import has no line. When its imports are correct, it gets one, with the reason why they are correct.

## Tradeoffs

A new mistake in code that a rule does not cover does not fail CI.
