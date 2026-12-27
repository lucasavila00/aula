# ADR 66: The link of a video is in its code

```ts
export default AulaVideo({
  id: "first-week",
  linkId: "3q2-7wAAECk0NTY3ODkxMg",
  // …
});
```

On aula-cloud, `<app>/v/<link id>` opens the published video that has this `linkId`.

The `id` can change, and the link stays the same. With another `linkId`, the old link opens nothing. So a person sees in the code, and in the diff of a draft, that a link changes.

- **A `linkId` is 128 random bits**, with no relation to the `id`. A hash of the `id` would be no secret: a person could calculate the link of an unlisted video.
- **aula makes the value, and nobody writes one by hand.** The fix of the error of `aula check` has a new one.
- With `cloud` in `aula.json`, a video with no `linkId` is an error.
- **The first project that publishes a `linkId` owns it forever.** Publish refuses it for another project. So each video of a copied project needs a new one.
- A person who reads the source reads the link. In a public repository, an unlisted video is not hidden.
