---
"@beff/aula": patch
"@beff/aula-cli": patch
"@beff/aula-method": patch
---

Every video reserves the notice band at the bottom of the frame, with or without a notice (ADR 22). The layout of a video no longer depends on its notice or its voice: `toEdge(m.DOWN)` and `toCorner` always stop above the band, and `notice-overlap` checks every video. A video with no notice draws nothing in the band, which stays the background of the theme. `noticeBand` is gone from `@beff/aula`, `stage.noticeBand` is always a rect, and the engine's generated `NOTICE_BAND` constant gives the band's share. The WIT drops `set-notice-band` and the `notice-band` field of the export options, and the renderer takes no notice band.
