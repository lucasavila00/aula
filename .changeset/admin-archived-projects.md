---
"@beff/aula-cli": patch
---

aula-cloud: an admin can read the archived projects. The agent of an admin always reads them through MCP: `list` shows them last, with the mark `ARCHIVED`, and `show`, `comments`, `threads` and `warnings` read them. In the web app, an admin turns on **Show archived projects** in the profile menu. Nobody can change an archived project. A database table changed: start the server with no data.
