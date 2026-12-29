---
"@beff/aula-cli": patch
"@beff/aula-method": patch
---

While aula-cloud makes an MP4 file, the MCP tool `download` answers with the state of the file and says when to call it again. Before, it refused, and the agent called `run` to wait. `retry`, `export`, `run` and `git push` now name the tool that gives the result: `draft`, `project` or `download`.
