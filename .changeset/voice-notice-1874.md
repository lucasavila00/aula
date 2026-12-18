---
"@beff/aula": minor
"@beff/aula-cli": patch
"@beff/aula-method": patch
---

The notice of a voice is decided in one place: the catalog of the engine. `voice.notice` gives the notice of a voice when its licence needs one, and `run-notice(voice, video)` gives the notice of the voice, the notice of the video, or both (with the voice notice first). `renderChapter` takes the required `voice` option and draws its notice in the fixed notice band; `aula check` draws only the notice of the video.

`resolveVideos` no longer takes a voice or a notice: `theme.narration.narrator` is only a recommendation and `theme.picture.notice` is only what the author wrote. The build resolves the voice with `effectiveVoice`, the export uses `run-voice`, and the player draws the chapters again for a new voice without resolving the entry again. `withVoiceNotice`, `VOICE_NOTICE`, `nonCommercial`, `recommendedVoice`, `LazyVideo.recommended` and `--notice` are removed. `picture.notice: false` removes only the notice of the video; the notice of a non-commercial voice still shows. The MP4 tags and log line use `run-notice` and `voice.notice`.
