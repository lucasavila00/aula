---
"@beff/aula-cli": patch
---

**Before:** a key or a click on the seek bar started from the last value that the bar had, which was up to one second old. So a click just behind the position could do nothing, and End just after **Watch again** played the video from its start.

**Now:** each key starts from the position of the player, and each click goes to the place that the label of the bar names.
