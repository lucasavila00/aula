---
"@beff/aula": minor
"@beff/aula-cli": minor
---

A notice on every frame of a video ([#1319](https://github.com/lucasavila00/aula/issues/1319)): `theme.picture.notice`, a short text that says who can see the video, such as `"Confidential — do not share"`. A kit, a series or a video sets it in its theme: `theme: { picture: { notice: "Confidential — do not share" } }`. The value is a text, `{ text }` or `false`; `false` in the theme of a video removes the notice of its series. The default is no notice.

- The engine draws the text on every frame, the title card and the chapter cards too, in a band 0.4 units high at the bottom edge of the frame: at the left, in the `docked` colour at `numberSize`. So `aula web`, `aula site`, `aula preview` and `aula export` show it.
- The content stays above the band. With a notice, `toEdge` and `toCorner` take the top of the band as the bottom edge of the frame, and `aula check` warns at content in the band (`notice-overlap`). The guide of `aula preview` ends above the band, and a clip of an `embed` fits above it.
- The page shows the text in the title block, under the title of the video. The article has it at its top in a print, `index.md` has it as its first line, and `llms.txt` after the link of the video.
- `aula export --notice "<text>"` gives the file that text in place of the notice of the theme. No option removes a notice. The MP4 of a video with a notice has the text in its `comment` and `copyright` tags.

A notice is a visible mark: a person can crop it out of a copy. The access to a video stays the job of the host.
