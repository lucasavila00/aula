---
"@beff/aula-cli": patch
---

aula-cloud: the log and the result of each build are in Postgres, in the table `build_log` and the column `result` of `builds`, in place of two files in the volume `builds`. This volume has now only the speech and the programs, which the builds make again: when it is lost, each video continues to play. A start with no data needs only the two new names, and not an empty `builds`.
