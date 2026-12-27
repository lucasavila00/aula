---
"@beff/aula-cli": patch
---

aula-cloud: the git + build server compares git with Postgres each minute, and repairs what is different. When Postgres does not answer after a push, the pages now show the new head and the build starts at most about two minutes after Postgres works again. Before, this needed another push, a Retry or a restart. Each repair writes one line in the log. A closed draft gets no build from this check.
