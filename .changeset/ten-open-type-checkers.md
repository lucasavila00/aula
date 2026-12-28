---
"@beff/aula-cli": patch
"@beff/aula-method": patch
---

The background process keeps the type checker of the 10 projects used last. Before, it kept one for each project that had a command in the last 10 minutes, and 12 small projects used about 500 MB.
