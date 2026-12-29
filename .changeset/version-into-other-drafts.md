---
"@beff/aula-cli": patch
---

**Before:** after each publish on aula-cloud, the agent had to merge `main` into each other open draft, also when the drafts were about different videos. The commit of a version had only the version before it as a parent, so git did not know that `main` has the commits of the draft: a merge of `main` could keep a text that a later version removed.

**Now:** the commit of a version has two parents: the version before it, and the head of the draft. After a publish, and after each build of a draft that passed, aula-cloud merges the newest version into the open drafts that do not have it. It keeps the merge only when each video of the draft and of the new version is in it, the same as in the draft or the same as in the new version. The draft then gets the revision "Version 12 added", with its own build. Else the agent merges `main` as before. `aula build-cloud` writes the files that each video reaches into `build.json`, so the project needs this version of aula.
