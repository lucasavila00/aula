---
"@beff/aula-cli": patch
---

Each server of aula-cloud reads its own settings file: the frontend server reads `aula-cloud-bff.jsonc`, and the git + build server reads `aula-cloud-git-build.jsonc`. No server reads `aula-cloud.jsonc`. The error of an MP4 export that needs more memory names `aula-cloud-git-build.jsonc` as the file of `limits.maxMemoryGigabytes`.
