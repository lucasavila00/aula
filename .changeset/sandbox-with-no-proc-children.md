---
"@beff/aula-cli": patch
---

`aula build --isolation sandbox` and `aula export-cloud` work on a Linux kernel without `CONFIG_PROC_CHILDREN`, with their limit of the memory. Before, the run ended after 5 seconds with `No such file or directory (os error 2)`.
