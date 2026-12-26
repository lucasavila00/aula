---
"@beff/aula-cli": patch
---

The player picks each picture for the time when it is on the screen, and not for the time when it asks for it. Before, the picture came about two refreshes of the screen (33 ms at 60 Hz) after its sound, so a move that starts 0.1 s before its word started too near to it. The player measures the delay while it plays: the refresh interval of the screen, and the refreshes that a paint takes.
