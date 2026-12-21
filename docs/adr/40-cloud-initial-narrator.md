# ADR 40. Cloud videos start with a prepared cloud voice

Each aula-cloud install must offer at least one cloud speech provider with a voice for its language.

When `aula.json` sets `cloud`, each video must use an offered cloud voice as its initial narrator. The list of pre-narrators must include that voice. This rule also applies when an editor changes the narrator.

Only the [narration step](32-cloud-narration-made-once-kept-by-cue.md) calls the provider. The lite player in `card.html` plays the saved cues. It can start the video without a provider call.
