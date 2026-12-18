---
"@beff/aula-cli": patch
---

The worker pool no longer exports `attempt`; the top handlers catch their own failures, and work that starts before the caller knows whether it needs the result settles to an `Either`. Behavior is unchanged.
