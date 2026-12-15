---
"@beff/aula": minor
"aula-music": minor
---

The music has two new tracks, each with its own key, tempo and chords (#1379): `"major-125"` (F major, 125 BPM, the default) and `"minor-94"` (E minor, 93.75 BPM). They replace the one D major track of aula-ost v0.1.0, so every video with music gets a new bed. The theme picks the track with a new group, `theme.music.track`: a kit, a series or a video sets it in its theme part (`theme: { music: { track: "minor-94" } }`). The seed of `AulaVideo({ music: { seed } })` still picks the takes, now in the track. A track that aula does not have is the error `track-unknown`. The track is fixed when the video is built; the player has no setting for it. `pickBed(track, seed)` and `bedName(track, files)` take the track, and the name of a bed starts with it (`major-125: pulse-2 piano-0 …`), so `music-same-bed` compares beds of one track only.
