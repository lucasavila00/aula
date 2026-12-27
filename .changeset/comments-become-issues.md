---
"@beff/aula-cli": minor
---

**Before:** in aula-cloud, a person wrote a comment on a published video. Each video had its own list, and a project had no list of all of them.

**Now:** what a person writes on a published video is an issue: what must change. A project has the tab **Issues**, with the open and the closed issues of all its videos, the newest first. An open issue shows the draft that closes it. A closed issue shows the draft or the answer that closed it. A click on an issue opens the video at its sentence. An issue is in the list too when its sentence or its video is gone.

- The button of the player and its dialog have the name **New issue**, with the question "What must change?".
- A draft has the tab **Issues**, with the issues that it closes. A comment on a draft stays a comment, in the tab **Comments**.
- The MCP tools `comments` and `write_comment` are now `issues` and `write_issue`, and the tool `fixes` takes `issues`.
- The database tables changed: start the server with no data.
