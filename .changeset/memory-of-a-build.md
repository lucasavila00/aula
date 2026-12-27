---
"@beff/aula-cli": patch
"@beff/aula-method": patch
---

The most memory of a process of aula is the setting `limits.maxMemoryGigabytes`.

**Before:** `--isolation sandbox` and each build of aula-cloud could use 4 GB, a fixed number. The other commands, and an export of an MP4 file in aula-cloud, had no limit.

**Now:** `limits.maxMemoryGigabytes` counts for all of them.

- On a computer, it is in `~/.config/aula/config.jsonc`. Without it, the value is 4, for each command. With less memory, aula does less work at the same time. Only `--isolation sandbox` ends a command that uses more. The memory of the JavaScript objects is half of the setting, and 4 GB at most.
- In aula-cloud, it is required in `aula-cloud.jsonc`. It is the most memory of one build and of one export.
