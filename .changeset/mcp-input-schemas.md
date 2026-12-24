---
"@beff/aula-cli": patch
---

aula-cloud: the input schema of each MCP tool comes from the Rust struct that reads the input. An optional field of the schema takes `null` too, as the server does.
