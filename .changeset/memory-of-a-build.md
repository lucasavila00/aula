---
"@beff/aula-cli": patch
"@beff/aula-method": patch
---

The most memory of a process of aula is the setting `maxMemoryGigabytes`.

**Before:** `--isolation sandbox` and each build of aula-cloud could use 4 GB, a fixed number. The other commands, and an export of an MP4 file in aula-cloud, had no limit.

**Now:** on a computer, a person can write `maxMemoryGigabytes` in `~/.config/aula/config.jsonc`. aula then does less work at the same time. Without it, the numbers of before count. In aula-cloud, `maxMemoryGigabytes` is required in `aula-cloud.jsonc`, and it is the most memory of one build and of one export.
