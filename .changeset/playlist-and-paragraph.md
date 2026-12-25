---
"@beff/aula": patch
"@beff/aula-cli": patch
"@beff/aula-method": patch
---

A series of videos is now a playlist in each name of the API, a paragraph of narration has the name `paragraph` in the data, and Brazilian Portuguese has the one tag `pt-BR`.

Change these names in your code:

| Before | Now |
| --- | --- |
| `AulaSeries({ … })` | `AulaPlaylist({ … })` |
| `AulaLibrary({ series: [ … ] })` | `AulaLibrary({ playlists: [ … ] })` |
| `isAulaSeries` | `isAulaPlaylist` |
| The types `AulaSeriesFields` and `ResolvedSeries` | `AulaPlaylistFields` and `ResolvedPlaylist` |
| The hook `series(videos, report)` of a rule of your own | `playlist(videos, report)` |
| `seriesFindings` | `playlistFindings` |
| `languages: { "pt-br": { … } }` of a rule of your own | `languages: { "pt-BR": { … } }` |
| `"pt-br"` in each other `NarrationLanguage` | `"pt-BR"`, as in `aula.json` |

`aula.json` does not change. The next build makes the speech of Portuguese videos again, one time, because the name of the stored speech has the language.

In aula-cloud, `?chapterNumber=3&sentence=2` of the player is `?chapterNumber=3&paragraph=2`, and the column `sentence` of `comments` is `paragraph`. Reset the install.
