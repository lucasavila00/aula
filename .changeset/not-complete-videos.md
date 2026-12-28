---
"@beff/aula-cli": patch
---

**aula-cloud says which videos are not complete.** A video is not complete when a `show` of it has no animation yet. The tab Videos of a draft and of a version marks it, the page of the video of a draft says it, and the tool `list` names it with the number of its open moves. **Publish** is disabled for a draft that adds or changes such a video, and the tool `export` refuses it.
