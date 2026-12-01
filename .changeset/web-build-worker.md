---
"@beff/aula-cli": patch
---

Web app of `aula web`: the page no longer stops for a moment at each narrated cue and at each change of chapter, and the sound has no clicks. One build worker bundles the projects, draws the chapters with the engine, narrates, joins the audio and keeps the narrated cues. The page keeps only the picture, the controls and the sound. Each sound rises from silence when it starts and falls to silence before it stops. More narration of a chapter that plays continues after the sound that plays, with no restart. After an edit, the new narration of a chapter fades in while the old one fades out.
