---
"@beff/aula": minor
"@beff/aula-cli": minor
"@beff/aula-method": minor
---

The field `id` of a video in `aula.json` is now `localId`.

**Before:**

```json
{ "id": "first-week", "linkId": "3q2-7wAAECk0NTY3ODkxMg", "title": "The First Week" }
```

**Now:**

```json
{ "localId": "first-week", "linkId": "3q2-7wAAECk0NTY3ODkxMg", "title": "The First Week" }
```

The `localId` is a local reference for the work on the files. The stable reference to a video is its `linkId`.

When you update a project: change `id` to `localId` in each video of `aula.json`. A playlist keeps its `id`. Until then, each command says `unknown field id` with the line, and shows the new form. The option `--video` has the same values.

The other places with the new name:

- `aula check --json`: the field `video` of a finding and of a note is `localId`.
- `aula timeline --json`: the field `name` of the video is `localId`.
- A rule of a theme: `VideoFacts.id` is `VideoFacts.localId`.
- The MCP tools `project` and `draft` say `localId`. The tool `warnings` keeps the field `video`, which has the `localId`.

When you update the server: the old builds, their links and their pages stay the same. An open draft whose `aula.json` still has `id` does not get a new version by itself: change the field in the draft.
