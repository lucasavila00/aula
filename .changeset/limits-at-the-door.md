---
"@beff/aula-cli": patch
---

aula-cloud refuses a push of a person who started the most builds of the hour, before anything changes in git. Git shows the limit, its setting and the time to push again. A retry of a build gets the same answer. Before, the push passed and its build waited for hours. The setting `limits.buildsPerPersonPerHour` is only in the settings file of the frontend server: remove it from `aula-cloud-git-build.jsonc`.
