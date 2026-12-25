# ADR 66: the link of a video is in its code

## Decision

The code of a video has the id of its link:

```ts
export default AulaVideo({
  id: "first-week",
  linkId: "3q2-7wAAECk0NTY3ODkxMg",
  // …
});
```

On aula-cloud, `<app>/v/<link id>` and `<app>/embed/<link id>` open the published video that has this `linkId`.

A video has two ids:

| Field | What it names | Where it is unique | Can it change? |
| --- | --- | --- | --- |
| `id` | The folder, the commands and the paths in a site | In the repository | Yes. The link stays the same. |
| `linkId` | The link that people share | In the install | It can, but the link is then another one. |

## The rules

- A `linkId` is 22 characters of base64url: 128 random bits. It has no relation to `id`.
- `aula check` gives an error when a `linkId` has another form, or when two videos of the repository have the same one.
- When `aula.json` has `cloud`, a video with no `linkId` is an error too. With no `cloud`, the field is optional.
- The fix of each of these errors has a new random `linkId`. The author copies it into the code.
- The first project that publishes a `linkId` owns it forever, as with [an address](../contracts/public-urls.md#addresses). Publish refuses the `linkId` of another project: a person copied the repository, and each video of the copy needs a new one.

## What happens to a link

| Change | The link |
| --- | --- |
| Another `id`, title, folder or address of the project | Stays the same |
| Another `linkId` | The new link opens the video. The old link opens nothing. |
| The published version does not have the video | Opens nothing |

The page of a draft names each video whose link changes when the draft is published.

The `linkId` does not change [who can open a link](25-cloud-visibility.md#a-public-project).

## Why

- A person sees in the code, and in the diff of a draft, that a link changes.
- The link needs no hidden data of the install. A repository that moves to a new install keeps its links.
- A hash of the repository and the `id` is not a secret: a person can calculate it, and an unlisted video is then not hidden. It also changes with the `id`.

## Consequences

- Each video has one more line.
- A person who reads the source reads the link. In a public repository, an unlisted video is not hidden.
- aula cannot prove that a value is random. So aula makes the value, and nobody writes one by hand.
