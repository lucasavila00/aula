---
"@beff/aula": minor
"@beff/aula-cli": patch
"@beff/aula-method": patch
---

`@beff/aula` no longer exports the list of the voices and of the music of aula: `catalogVoice`, `catalogLanguage`, and the types `NarrationCatalog`, `LanguageInfo`, `LanguageFiles`, `Voice`, `Gender`, `MusicTrack`, `MusicInstrument`, `BedMix` and `BedDucks`. A video could not get the list that these functions read.

A command that needs a voice which the speech server does not have gives one error.

**Before:** `aula export` gave `wrong-argument`, and `aula build --prebuilt` gave `voice-not-on-cloud`, which said that aula-cloud does not make the voice.

**Now:** each of them, and `aula build-cloud`, gives `voice-not-on-server`. It names the video and the voice, and gives the list of the voices.

When a file of a voice does not download, the error always says to check the network.
