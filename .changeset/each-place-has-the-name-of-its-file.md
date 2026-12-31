---
"@beff/aula": patch
"@beff/aula-cli": patch
---

An error names its file from the current folder, also with `--project <folder>`.

Before: with `aula check --project lesson`, an error in a thumbnail had no folder, and an unknown rule in the theme of a video had the folder two times.

```text
x/thumbnail.ts
lesson/lesson/x/theme.ts
```

Now: each file has its folder one time.

```text
lesson/x/thumbnail.ts
lesson/x/theme.ts
```

`build.json` of `aula build-cloud` had the same two errors.
