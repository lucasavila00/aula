# ADR 40. Cloud videos start with a prepared voice

When `aula.json` sets `cloud`, each video must start with a voice that the install [prepares](../contracts/voices.md). The list of pre-narrators must include that voice, and each voice of the list must be one that the install prepares.

The default narrator of a language is such a voice: aula speaks it in the build, with no speech server. Thus a video that names no voice builds on each install.

Only the [narration step](32-cloud-narration-made-once-kept-by-cue.md) makes the speech. The lite player in `card.html` plays the saved cues. It can start the video without a request for speech.
