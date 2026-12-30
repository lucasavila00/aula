---
"@beff/aula-cli": minor
---

**Info** in the menu **Advanced** of the player shows the voice of the video.

**Before:** Info had the version of aula, one version of aula-voice and the commit. The version of aula-voice was always that of the English voice, also for a video in Portuguese or Spanish.

**Now:** Info has the narrator that is selected, the id of the voice, its version, its provider and its language. The version is that of the voice that made the sounds of this build. The bug report has the same values.

- The version of a voice of aula is its release of aula-voice, for example `0.0.21-george`. A new release always makes the speech again. Before, a person had to change a second number, and with no change a video could have sounds of two releases.
- **The speech of the voices of aula is made again one time.** It is free.
- A speech server can give the optional text `provider` for each voice in `GET /voices`. aula-cloud gives the name of the server in `speechServers`.
