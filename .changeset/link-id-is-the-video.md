---
"@beff/aula": minor
"@beff/aula-cli": minor
"@beff/aula-method": minor
---

The `id` of a video is only a local reference for the work on its files. aula-cloud finds a video again only by its `linkId`, and a publish deletes the `linkId`s that the project does not use.

**Before:** the link of a video used the `linkId` of `aula.json`, but the issues used the `id`. A video with a new `id` lost its issues, and a new video with an old `id` got the issues of another video. A `linkId` that a build used one time belonged to its project forever.

**Now:** a video with a new `id` and the same `linkId` keeps its link and its issues. A video with a new `linkId` is another video: the issues do not go to it, and the tab **Issues** says that their video is gone. A publish deletes each `linkId` that is not in the new version and not in the newest build that passed of an open draft. Another project of the organization can then use it.

aula-cloud also adds a new version to an open draft by itself when the version changed only the `id` of a video that the draft did not change. It does not do so when the version changed a `linkId`.

The MCP tools and the web app use the `linkId` too:

| Part | Before | Now |
| --- | --- | --- |
| The tool `export` | Takes `address`, `video` (an `id`) and `commit` | Takes `link`, the link of the video that `project` or `draft` gives. The link of a published video gives the published version, and the link of a video of a draft gives that revision |
| The tool `issues` | Gives the `id` of the video in `video` | Gives its `linkId`: find the video in `aula.json` by it |
| The page of the changes of one video | Its URL has the `id` | Its URL has the `linkId`. So a removed video and an added video with the same `id` each have a page |

On a site of `aula build`, a video with a new `id` has a new URL in the next build, and the old URL opens nothing.

When you update the server: the first start writes the `linkId` of each issue in the database, from the build that the person watched. It reads the bucket for this. An issue whose build is not there stays, and the tab **Issues** says that its video is gone. The log names each one. Stop the old servers before you start the new ones: the old ones cannot read the issues after the update.
