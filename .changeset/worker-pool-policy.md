---
"@beff/aula-cli": patch
---

The worker pool now keeps its policy in one place (`aula-project`): the memory of one worker is 512 MB for both the CLI and the web player, the one-task-at-a-time loop and shutdown handling are shared, and the pool size rules (`physicalCores`, `browserSize`, `phononWorkers`) are in the core. The web player's pool sizes are unchanged.
