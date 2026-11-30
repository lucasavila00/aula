---
"@beff/lonim-cli": minor
---

`lonim web` reloads when a file changes. The scenes run in one process for each project. The server watches the folders of the modules that these processes import, also linked packages such as the kit. After a change, it starts new processes, builds again only the chapters whose text or picture changed, and tells the page with a `changed` event in the progress answer. The page loads those chapters again and keeps the playback position, without a reload. The server no longer imports the entry module again on each page load and each build.
