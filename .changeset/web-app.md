---
"@beff/aula-cli": minor
---

The web app builds and plays the videos in the browser. It has two builds:

- `aula web [<folder>]` shows each subfolder that has `index.ts`, and the folder itself. It reloads when a file changes, also a linked kit, and keeps the playback position. It also serves the narration API.
- The GitHub Pages build opens a folder on your computer, a project zip, or a zip from a link (`?src=<URL>`).

The narrator starts to load when the page opens. The status line names each step, with numbers: for example "Narrating chapter 1 of 9: downloading the narrator, 12 of 33 MB", then "cue 3 of 14". A step that does not change for 30 seconds gets "(longer than usual)".

Playback starts after a few seconds of narration, and the player waits where the narration is not ready yet, as a video that buffers. An error stops the playback, and an error screen shows the message, its `file:line:col` and the stack.
