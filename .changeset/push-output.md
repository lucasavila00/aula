---
"@beff/aula-cli": patch
"@beff/aula-method": patch
---

aula-cloud: the server sends lines to git after a push, so the output of `git push` gives the id of the build that started, the next step of the agent (call `list`), and the link of the draft page for the person. Before, the output had only the lines of git, and the agent had to call `list` to find the build and the page. The instructions of the MCP server and the tool `remote` say it too. A refused push has the same message as before. A warning of a build does not stop a review or a publish, so the texts for the agent give it as advice: read the warnings, and correct those that are right.
