# ADR 64: A player is dynamic or prebuilt

## Decision

A player gets its sound in one of two modes. The mode is of the whole site, and it never changes while a page is open.

| | Dynamic | Prebuilt |
| --- | --- | --- |
| Where | A site of a plain `aula build` | A site of `aula build --prebuilt`, and each page of aula-cloud: the video page and the card in a chat |
| The voice | The browser speaks | The build made the speech |
| The final sound | The browser mixes the voice and the music | The build mixed them |
| The voice that plays | The one live voice of the language. There is no choice | The initial narrator of the video, or the prebuilt voice that the viewer picks |
| Speed | Only the voice goes faster | The whole sound goes faster, the music too, with the same pitch |
| Pauses and music mix | The viewer can change them | There is no such setting |
| The picture | The engine runs the code of each chapter in the page | The build saved the scene of each chapter, and the page draws its frames. There is no engine and no chapter code |

**There is no combination of the two.** A prebuilt player never speaks, never mixes and never runs a chapter, and it never loads the code or the files for it: also not later, not for one setting, and not when a file is missing. A missing file is an error. A dynamic player has no saved sound and no saved scene.

The full player and the player lite follow the same rule. There is no option that joins the modes.

## Why

- A prebuilt video must open fast. The code and the files to speak, to mix and to run the chapters are most of what a page downloads. The scenes are small: 190 to 317 KB after gzip for a video of 5 to 8 minutes.
- With two modes, each rule of the player has two cases. A combination adds a case to each setting: which sound plays now, what must load, and what happens to the other one.

## Consequences

- A viewer of a prebuilt video cannot change the pauses or the music mix.
- A new player setting that changes the sound is only for the dynamic mode, if it cannot work on the saved final sound.
- A dynamic player of a video whose narrator is a voice of the speech server speaks with the live voice of the language. To hear the video in its own voice, the author pushes it to aula-cloud.
- The two modes have two workers: `pool-worker` has the build and the engine, and `saved-worker` has the saved scenes. Code that both pages load does not import the engine or `m`: `aula build --prebuilt` leaves those files out.
