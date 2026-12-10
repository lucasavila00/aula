---
"@beff/aula-method": minor
---

The effort levels have new names (#1232): `draft` is now `fast`, `normal` is now `standard` (the default), and `full` is now `thorough`. The old names are removed, with no alias. The rounds of each level do not change. A level sets only the picture work: the research, the rules and the text review against the sources are the same at each level.

A new skill, `aula-video-research`, finds the sources for a video and saves one file of word-for-word extracts for each source in `notes/<video>/`. `aula-video-new` follows it first when a request gives a subject and no sources. A project must link the new folder `skills/aula-video-research` into its skills folder, as it links the other three.
