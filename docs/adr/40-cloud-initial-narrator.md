# ADR 40. Cloud videos start with a cloud voice

When `aula.json` sets `cloud`, each video must start with a [cloud voice](../contracts/voices.md#the-cloud-voices): a voice that the install makes. The list of prebuilt voices must include that voice, and each voice of the list must be a cloud voice.

The default narrator of a language is such a voice: aula speaks it in the build, with no speech server. Thus a video that names no voice builds on each install.

Only the [narration step](32-the-host-makes-the-speech-once.md) makes the speech. The player plays the final sound of each chapter. It can start the video without a request for speech.
