---
"@beff/aula-cli": patch
---

aula-cloud: a sign-in writes to the database only when it is complete, and the server keeps the discovery and the keys of the issuer for 5 minutes. After the update, each MCP client registers and signs in again. If a client does not do it itself, remove its sign-in in the client (Claude Code: `/mcp`, then **Clear authentication**) and connect again.
