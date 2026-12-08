---
"@beff/aula-cli": patch
---

The commands free their resources with `using` and `await using`. When an error stops a command, the command also removes its temporary folders and stops its bundler (#941).
