---
"@beff/aula-cli": patch
---

**Before:** when one speech server of aula-cloud was stopped, the tool `voices` gave an error, and each build with a voice of another speech server failed too.

**Now:** aula-cloud uses the last list of voices of the stopped server. Only a new sentence of its voices gives an error, which names the server. When the server comes back with another version of a voice, build again.
