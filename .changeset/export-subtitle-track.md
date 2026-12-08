---
"@beff/aula-cli": minor
---

`aula export` puts the captions into the MP4 as a subtitle track (#846): codec `mov_text`, the language of the narration (`en-GB`, as the ISO 639-2 code `eng`), and the `default` flag. The cues are the same as the captions of the web player. `export` does not write `<file>.srt` next to the MP4 now. To get an SRT file, give its path with the new option `--srt <file.srt>`. The path must end with `.srt`.
