---
"@beff/aula-method": minor
---

The skill `aula-video-improve` is now two skills, each with one job (#1227). The name `aula-video-improve` is removed, with no alias:

- `aula-video-edit` makes the changes that the person asks for (or applies a list of review findings), then does only the reviews that the Rewrites table names, one round, on the changed paragraphs and chapters.
- `aula-video-polish` raises the quality of a video that exists, with no specific request. It runs the reviews of the target level (default `normal`) on the video as it is. Only "full quality" sets `full`.

A project that links `skills/aula-video-improve` into its skills folder must remove that link and link the two new folders `skills/aula-video-edit` and `skills/aula-video-polish` in its place.
