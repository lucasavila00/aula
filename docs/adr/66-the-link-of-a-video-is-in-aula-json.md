# ADR 66: The link of a video is in `aula.json`

```json
{ "id": "first-week", "linkId": "3q2-7wAAECk0NTY3ODkxMg", "module": "./first-week/index.ts" }
```

On aula-cloud, `<app>/<org>/v/<link id>` opens the published video that has this `linkId`.

The `id` can change, and the link stays the same. With another `linkId`, the old link opens nothing. So a person sees in the file, and in the diff of a draft, that a link changes.

- **A `linkId` is 128 random bits**, with no relation to the `id`. A hash of the `id` would be no secret: a person could calculate the link of an unlisted video.
- **aula makes the value, and nobody writes one by hand.** The fix of the error of `aula check` has a new one.
- With `cloud` in `aula.json`, a video with no `linkId` is an error.
- **The first project of an organization with a build that passed owns the `linkId`s of its videos forever**, also when nobody publishes it. The build of another project of the organization with one of them fails, and its error has a new one. So the first push of a copied project shows that each of its videos needs a new `linkId`, and no person finds it at the publish.
- A person who reads the source reads the link. In a public repository, an unlisted video is not hidden.
