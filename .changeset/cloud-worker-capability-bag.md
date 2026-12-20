---
"@beff/aula-cloud": patch
---

The Worker of aula-cloud reads the clock and the network only through one capability bag. Each entry that workerd calls makes the bag one time and passes it down. The behaviour of the Worker does not change.
