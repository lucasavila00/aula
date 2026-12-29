# ADR 82: Only the `linkId` is a stable reference to a video

A video has two names in `aula.json`:

```json
{ "id": "first-week", "linkId": "3q2-7wAAECk0NTY3ODkxMg", "title": "The First Week" }
```

| Name | What it is | How long it is right |
| --- | --- | --- |
| `id` | A local reference, for the people and the agents that work on the files | In one state of the files: one checkout, one commit, one build |
| `linkId` | The stable reference: which video it is | Always |

## The rule

> **The `id` is only a local reference for the work on a video. The `linkId`, and only the `linkId`, is a stable reference.**

- **The `id` can change at any time**, and another video can get it later. The same `id` in two builds does not say that it is the same video.
- **What must find the video again later has the `linkId`:** a row of the database, a link that a person keeps, a comparison of two builds.
- **There is no second try.** When no video has the `linkId`, the video is gone. aula does not look for it by the `id`, the title, the text or the place in the list.
- **An `id` is stored or sent only together with its build:** a commit, a revision, a version or a run. It then finds the video in that build, and in no other one.

## Examples

| Case | Reference |
| --- | --- |
| `aula check --video first-week` | `id`: the command reads the files that are there now |
| The files and the page of a video in one revision or version | `id`, with the revision or the version |
| The URL of a video on a site of `aula build` (`<site>/<id>/`) | `id`: a site is one build. A video with a new `id` has a new URL in the next build, and the old URL opens nothing |
| The public link of a video | `linkId` |
| The video of an issue or of a comment | `linkId` |
| The changes between a draft and the published version, and the page of the changes of one video | `linkId` |
| The merge of a new version into a draft ([ADR 81](81-a-merge-keeps-each-video-as-it-was.md)) | `linkId` |

| A draft changes | Result |
| --- | --- |
| The `id`, and keeps the `linkId` | The same video: its link and its issues stay |
| The `linkId`, and keeps the `id` | One video is removed, and another one is added. The link and the issues do not go to the new one |

## Why

- A person gives a folder and an `id` a better name while the video grows. This must not lose the link or the issues.
- A guess by the `id` is wrong without an error: it gives the issues of one video to another one.

[ADR 66](66-the-link-of-a-video-is-in-aula-json.md) says how a `linkId` is made, and which project owns it.
