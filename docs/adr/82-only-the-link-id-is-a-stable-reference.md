# ADR 82: Only the `linkId` is a stable reference to a video

A video has two names in `aula.json`:

```json
{ "localId": "first-week", "linkId": "3q2-7wAAECk0NTY3ODkxMg", "title": "The First Week" }
```

| Name | What it is | How long it is right |
| --- | --- | --- |
| `localId` | A local reference, for the people and the agents that work on the files | In one state of the files: one checkout, one commit, one build |
| `linkId` | The stable reference: which video it is | Always |

## The rule

> **The `localId` is only a local reference for the work on a video. The `linkId`, and only the `linkId`, is a stable reference.**

- **The `localId` can change at any time**, and another video can get it later. The same `localId` in two builds does not say that it is the same video.
- **What must find the video again later has the `linkId`:** a row of the database, a link that a person keeps, a comparison of two builds.
- **There is no second try.** When no video has the `linkId`, the video is gone. aula does not look for it by the `localId`, the title, the text or the place in the list.
- **A `localId` is stored or sent only together with its build:** a commit, a revision, a version or a run. It then finds the video in that build, and in no other one.

## Examples

| Case | Reference |
| --- | --- |
| `aula check --video first-week` | `localId`: the command reads the files that are there now |
| The files and the page of a video in one revision or version | `localId`, with the revision or the version |
| The URL of a video on a site of `aula build` (`<site>/<localId>/`) | `localId`: a site is one build. A video with a new `localId` has a new URL in the next build, and the old URL opens nothing |
| The public link of a video | `linkId` |
| The video of an issue or of a comment | `linkId` |
| The changes between a draft and the published version, and the page of the changes of one video | `linkId` |
| The merge of a new version into a draft ([ADR 81](81-a-merge-keeps-each-video-as-it-was.md)) | `linkId` |

| A draft changes | Result |
| --- | --- |
| The `localId`, and keeps the `linkId` | The same video: its link and its issues stay |
| The `linkId`, and keeps the `localId` | One video is removed, and another one is added. The link and the issues do not go to the new one |

## Why

- A person gives a folder and a `localId` a better name while the video grows. This must not lose the link or the issues.
- A guess by the `localId` is wrong without an error: it gives the issues of one video to another one.

## Its name in the files of a build

aula-cloud keeps the files of each build, and never changes one. In the [site file and the text files](../contracts/stored-data.md#the-files-of-a-build), the field `id` of a video is its `localId`, and so is the field `video` of a finding. These two names are a part of the format: the address of a site is the hash of its file, so another name in the file is another address.

[ADR 66](66-the-link-of-a-video-is-in-aula-json.md) says how a `linkId` is made, and which project owns it.
