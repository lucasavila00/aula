---
"@beff/aula-cli": patch
"@beff/aula-method": patch
---

The code of a video has the time zone UTC and the language `en-US` on each computer: `new Date().getHours()` and `toLocaleString()` give the same text for each person. Before, they had those of the computer.

The program also has the first part of a process that stays open between commands: `aula daemon status` and `aula daemon stop`. No command uses that process yet.
