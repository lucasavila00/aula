---
"@beff/aula-cli": patch
"@beff/aula-method": patch
---

aula-cloud: the server is now two programs with two Docker images. `ghcr.io/lucasavila00/aula-cloud-bff` has the web app, the videos, MCP and the sign-in: it needs no volume, and an install can run more than one copy. `ghcr.io/lucasavila00/aula-cloud-git-build` has the git repositories and the builds, with the two volumes. The image `aula-cloud` ends. The two programs read one settings file, `aula-cloud.jsonc` ([the install page](https://github.com/lucasavila00/aula/blob/main/docs/cloud/install.md)). The videos and the lists work while the git + build server is stopped, and what needs git says "Try again after 30 seconds." The two servers compare a hash of the types of their calls, not their versions: two releases with the same calls work together, so a deploy can replace the servers one at a time. The database tables changed: start the servers with no data.
