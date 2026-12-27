---
"@beff/aula-cli": patch
---

aula-cloud: Retry works only when the newest build of the commit failed, was stopped or was refused, or when the commit has no build.

**Before:** a person or an agent could also retry a build that passed. The web app showed Retry on its page, and a disabled Retry while a newer build of the commit was not ended.

**Now:** the web app shows Retry only when it works. The MCP tool `retry` refuses a build that passed: "the build <id> passed: its links play. To change the video, push a commit".
