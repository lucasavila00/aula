# ADR 66: The link of a video is in `aula.json`

```json
{ "localId": "first-week", "linkId": "3q2-7wAAECk0NTY3ODkxMg", "title": "The First Week" }
```

On aula-cloud, `<app>/<org>/v/<link id>` opens the published video that has this `linkId`.

The `localId` can change, and the link stays the same. With another `linkId`, the old link opens nothing. So a person sees in the file, and in the diff of a draft, that a link changes.

- **Only the `linkId` says which video it is.** The `localId` is a local reference for the work on the files ([ADR 82](82-only-the-link-id-is-a-stable-reference.md)).
- **A `linkId` is 128 random bits**, with no relation to the `localId`. A hash of the `localId` would be no secret: a person could calculate the link of an unlisted video.
- **aula makes the value, and nobody writes one by hand.** The fix of the error of `aula check` has a new one.
- Each video of a project of aula-cloud needs a `linkId`. With none, the build of aula-cloud has an error, and also `aula check` with `cloud` in `aula.json`.
- **One project of an organization owns a `linkId`, [from its first build that passed](../contracts/public-urls.md#video-links) until the project does not use it.** A publish deletes each `linkId` of the project that is not in the new version and not in the newest build that passed of an open draft. The next build that passes with it owns it, in this project or in another one. A push can open a closed draft again. If its commit has no build, the new build takes the `linkId`s. If its commit has a build, there is no new build: the publish checks the `linkId`s and takes them. The error of the build of another project has a new one. So the first push of a copied project shows that each of its videos needs a new `linkId`, and no person finds it at the publish.
- A person who reads the source reads the link. In a public repository, an unlisted video is not hidden.
