---
"@beff/aula-cli": patch
---

aula-cloud keeps the npm packages of the projects on the disk of the builds. A build downloads only the packages that no build used before, so it also passes when npm is down. The settings file of the git + build server needs the new setting `cache.packages`, for example `{ "maxGigabytes": 1, "unusedDays": 30 }`.
