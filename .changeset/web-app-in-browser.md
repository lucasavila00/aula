---
"@beff/lonim": minor
"@beff/lonim-cli": minor
---

The web app builds and plays the videos in the browser, in two builds: `lonim web` and a GitHub Pages build that opens a workspace folder on your computer. A settings page chooses the narrator: Kokoro on WebGPU in the browser, or a narration server.

`lonim web` now serves only the app, the workspace's files (`GET /files/<path>`, `GET /folders/<path>`) and the narration API (`POST /speak`: a text in, the audio and word times out, with CORS). It no longer takes project arguments, and its `/videos`, `/watch`, `/progress` and chapter-file routes are gone. `narrate.py --serve` speaks single texts.

`@beff/lonim/run` holds the chapter passes (`textPass`, `renderPass`, `chapterMeta`) and `diagnosticOf`, which the CLI's runner and the web app share.
