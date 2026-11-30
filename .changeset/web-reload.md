---
"@beff/lonim-cli": minor
---

`lonim web` watches the workspace files. When a file changes, the server imports only the changed modules again, builds the changed chapters again and tells the page with a `changed` event in the progress answer. The page loads those chapters again and keeps the playback position, without a reload. The server no longer imports the entry module again on each page load and each build.
