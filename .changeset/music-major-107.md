---
"@beff/aula": minor
"@beff/aula-cli": minor
"@beff/aula-method": minor
---

`theme.music.track` is required for a video with music (#1629): there is no default track, and a video with music and no track is the error `track-missing`. The tracks are `"major-107"`, `"major-125"` and `"minor-94"`. `"major-107"` is aula's original music (D major, D A Bm G, 107 BPM), the only music of aula 0.33.0 and older; `"major-125"` and `"minor-94"` are new in this release. When you upgrade, set the track that your videos should keep in the root's theme: `m.mergeTheme(method(), { music: { track: "major-107" } })` keeps the music of aula 0.33.0.
