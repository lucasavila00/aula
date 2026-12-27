---
"@beff/aula-cli": minor
---

**Before:** in aula-cloud, a person wrote a comment on a published video, and the list of the comments was below that video. A project had no list for all its videos.

**Now:** two changes. What a person writes on a published video has the name issue: what must change. The page of a video works as before, with its list of issues at the same place.

An addition: a project has the new tab **Issues**, with the open and the closed issues of all its videos, the newest first. An open issue shows the draft that closes it. A closed issue shows the draft or the answer that closed it. A click on an issue opens the video at its sentence. An issue is in the list too when its sentence or its video is gone.

- The button of the player and its dialog have the name **New issue**, with the question "What must change?".
- A draft has the tab **Issues**, with the issues that it closes. A comment on a draft stays a comment, in the tab **Comments**.
- The MCP tools `comments` and `write_comment` are now `issues` and `write_issue`, and the tool `fixes` takes `issues`.
- The database tables changed: start the server with no data.
