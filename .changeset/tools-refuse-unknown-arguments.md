---
"@beff/aula-cli": patch
---

Each tool of the MCP server of aula-cloud refuses an argument that it does not have.

**Before:** a tool dropped an argument that it did not know, with no message. An agent that called `export` with `narator` in place of `narrator` got the video with the first voice.

**Now:** the tool gives an error with the name of the wrong argument and the arguments that the tool has. The schema of each tool also says that it takes no other argument.
