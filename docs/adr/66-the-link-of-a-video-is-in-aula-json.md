# ADR 66: The link of a video is in `aula.json`

```json
{ "id": "first-week", "linkId": "3q2-7wAAECk0NTY3ODkxMg", "title": "The First Week" }
```

On aula-cloud, `<app>/<org>/v/<link id>` opens the published video that has this `linkId`.

The `id` can change, and the link stays the same. With another `linkId`, the old link opens nothing. So a person sees in the file, and in the diff of a draft, that a link changes.

- **aula-cloud finds the same video in two builds only by its `linkId`.** This is the rule for the changes of a draft, for the issues of a video and for [the merge of a new version](81-a-merge-keeps-each-video-as-it-was.md). In one build, the `id` finds a video: the files and the URLs of a revision, a version and a download. A draft that changes the `id` changes the video. With another `linkId`, it removes one video and adds another one, also when the `id`, the title and the words are the same. The issues do not go to the new one.
- **A `linkId` is 128 random bits**, with no relation to the `id`. A hash of the `id` would be no secret: a person could calculate the link of an unlisted video.
- **aula makes the value, and nobody writes one by hand.** The fix of the error of `aula check` has a new one.
- Each video of a project of aula-cloud needs a `linkId`. With none, the build of aula-cloud has an error, and also `aula check` with `cloud` in `aula.json`.
- **One project of an organization owns a `linkId`, [from its first build that passed](../contracts/public-urls.md#video-links) until the project does not use it.** A publish deletes each `linkId` of the project that is not in the new version and not in the newest build that passed of an open draft. The next build that passes with it owns it, in this project or in another one. A closed draft that a push opens again takes its `linkId`s with its new build. The error of the build of another project has a new one. So the first push of a copied project shows that each of its videos needs a new `linkId`, and no person finds it at the publish.
- A person who reads the source reads the link. In a public repository, an unlisted video is not hidden.
