---
"@beff/aula-cli": patch
---

**Before:** after each publish on aula-cloud, the agent had to merge `main` into each other open draft, also when the drafts were about different videos.

**Now:** aula-cloud merges the new version into a draft by itself when the draft and `main` affect different videos. The draft gets the revision "Version 12 added", with its own build. A change affects a video when the video reaches a changed file through its imports. When both affect one same video, the agent merges as before. `aula build-cloud` writes the files and the `aula.json` entry of each video into `build.json`, so the project needs this version of aula.
