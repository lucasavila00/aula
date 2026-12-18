---
"@beff/aula-cli": patch
---

The worker pool gives a failed task as a value (`tryRun`) with no rejection, and the narrator tasks of the CLI use it. The commands behave the same.
