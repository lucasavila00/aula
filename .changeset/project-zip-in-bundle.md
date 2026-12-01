---
"@beff/aula-cli": patch
---

The project zip moves to `@beff/aula-bundle/zip`, in both directions: the package files of a project (`packageFiles`), the zip bytes of `aula bundle` (`zipBytes`) and the files of a zip that the web app opens (`zipTree`). The CLI and the web app use the same code. The zips do not change.
