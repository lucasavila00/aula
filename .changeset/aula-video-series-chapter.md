---
"@beff/aula": minor
"@beff/aula-cli": minor
"@beff/aula-method": minor
---

The three kinds of value have names: `AulaVideo` (one video), `AulaSeries` (a series of videos and of series) and `AulaChapter` (one chapter). Each name is a plain function and the type of the value that it returns. Write `export default AulaVideo({ id, title, music, chapters })`, `export default AulaSeries({ id, title, videos })` and `export default AulaChapter({ id, heading, metaphor, camera, rows })`. There is no `new`.

Each value is a plain object with a tag: `_tag` is `"AulaVideo"`, `"AulaSeries"` or `"AulaChapter"`. It has no symbol key. aula recognizes a value only by its tag, so the value keeps its kind after a spread or a copy. `@beff/aula` exports `isAulaVideo`, `isAulaSeries` and `isAulaChapter`, which check the tag.

`AulaVideo` now checks each entry of `chapters`: `AulaVideo: chapters[1] is not an AulaChapter`. The errors name the kind: `AulaSeries: videos[2] is not an AulaVideo or an AulaSeries`, and `the default export of index.ts is not an AulaVideo or an AulaSeries`. A message that started with `defineProject:`, `defineSeries:` or `defineChapter:` now starts with `AulaVideo:`, `AulaSeries:` or `AulaChapter:`.

The old names are deleted, with no alias. Change each import:

| Old name | New name |
| --- | --- |
| `defineProject` | `AulaVideo` |
| `defineSeries` | `AulaSeries` |
| `defineChapter` | `AulaChapter` |
| `ProjectDefinition` | `AulaVideo` |
| `SeriesDefinition` | `AulaSeries` |
| `ChapterDefinition` | `AulaChapter` |
| `ProjectFields` | `AulaVideoFields` |
| `ProjectFieldsOf` | `AulaVideoFieldsOf` |
| `SeriesFields` | `AulaSeriesFields` |
| `ChapterFields` | `AulaChapterFields` |
| `ProjectFont` | `FontFile` |

The fields of the three values keep their names. In the docs and in the skill of `@beff/aula-method`, "project" now means only the whole work of a repository; one video is a "video", and the folder that a command gets is "the root".
