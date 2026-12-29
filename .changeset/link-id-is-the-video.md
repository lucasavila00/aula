---
"@beff/aula-cli": minor
"@beff/aula-method": minor
---

aula-cloud finds a video again only by its `linkId`, and a publish deletes the `linkId`s that the project does not use.

**Before:** the link of a video used the `linkId` of `aula.json`, but the issues used the `id`. A video with a new `id` lost its issues, and a new video with an old `id` got the issues of another video. A `linkId` that a build used one time belonged to its project forever.

**Now:** a video with a new `id` and the same `linkId` keeps its link and its issues. A video with a new `linkId` is another video: the issues do not go to it, and the tab **Issues** says that their video is gone. A publish deletes each `linkId` that is not in the new version and not in the newest build that passed of an open draft. Another project of the organization can then use it.

aula-cloud also adds a new version to an open draft by itself when the version changed only the `id` of a video that the draft did not change. It does not do so when the version changed a `linkId`.

When you update the server: the first start writes the `linkId` of each issue in the database, from the build that the person watched. It reads the bucket for this. An issue whose build is not there stays, and the tab **Issues** says that its video is gone. The log names each one. Stop the old servers before you start the new ones: the old ones cannot read the issues after the update.
