---
"@beff/aula": patch
"@beff/aula-cli": patch
"@beff/aula-method": patch
---

`aula.json` lists the videos of a project, in its playlists, and the entry file goes away.

```json
{
  "language": "en",
  "theme": "./theme.ts",
  "title": "Aula videos",
  "playlists": [
    {
      "id": "basics",
      "title": "Basics",
      "theme": "./basics-theme.ts",
      "videos": [{ "id": "first-video", "module": "./first-video/index.ts" }]
    }
  ]
}
```

- The `id` and the `linkId` of a video are in `aula.json`. `AulaVideo` has no `id` and no `linkId`.
- `AulaPlaylist` and `AulaLibrary` go away. The theme of a playlist is a file.
- A new video in the list changes no other video. `aula check --video <id>` loads only that video.
- The first page of a site is always the page of the project, with a part for each playlist.
- `aula timeline`, `aula preview`, `aula export` and `aula check <chapter>` always need `--video <id>`.
- The rules `project-layout` and `project-import` also check a project of one video.
