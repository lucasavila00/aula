---
"@beff/aula": minor
"@beff/aula-cli": patch
"@beff/aula-method": patch
---

Breaking: the style of a video is one field, `theme` (#1157). A theme has four groups: `picture` (the colours, sizes and fonts of today's theme, and the font files `fonts` and the `card`), `narration` (`narrator`, `paragraphPauseSeconds`, `sentencePauseSeconds` and the `lexicon`), `captions` (`on`, `size`) and `page` (`accent`). `m.theme` is the complete default theme. `AulaVideo` and `AulaSeries` take a part of a theme (`m.ThemePart`): the parts are laid over `m.theme`, from the root series down to the video, and for each field the nearest part wins; the font files and the words of the lexicon add up. `m.mergeTheme(...parts)` lays parts over each other in code, for a kit with a video.

`aula check` (and each define call) reports a group, a field or a value that a theme does not have, at its line.

To upgrade:

- `AulaVideo({ theme, card, fonts, lexicon, recommendedNarrator, pauseBetweenParagraphsSeconds, pauseBetweenSentencesSeconds })` becomes `AulaVideo({ theme: { picture: { ...theme, card, fonts }, narration: { lexicon, narrator, paragraphPauseSeconds, sentencePauseSeconds } } })`; the same in `AulaSeries`.
- A kit exports one part of a theme: `export const theme: m.ThemePart = { picture: { … }, narration: { lexicon } }`. A video that adds to it: `theme: m.mergeTheme(kit.theme, { narration: { narrator: "phonon/maeve" } })`.
- `Heading.theme` is the complete theme of the video: read `heading.theme.picture.accent`, not `heading.theme.accent`.
