# ADR 64: The sound of a player is dynamic or prebuilt

## Decision

Each player paints saved scenes. The build runs the code of each chapter and saves what it draws, with the time of each word, cue and chapter. **No code of a video runs in a page**, and a page never makes, measures or corrects a time.

Only the source of the sound has two modes. The mode is of the whole site, and it never changes while a page is open.

| | Dynamic | Prebuilt |
| --- | --- | --- |
| Where | A site of a plain `aula build` | A site of `aula build --prebuilt`, and each page of aula-cloud: the video page and the card in a chat |
| The picture | The saved scenes | The saved scenes |
| The voice | The browser speaks each sentence, to the length that the build saved | The build made the speech |
| The final sound | The browser mixes the voice and the music | The build mixed them |
| The voice that plays | The one live voice of the language. There is no choice | The initial narrator of the video, or the prebuilt voice that the viewer picks |
| Speed | Only the voice goes faster | The whole sound goes faster, the music too, with the same pitch |
| Music mix | The viewer can change it | There is no such setting |

**The two modes have one code for the picture.** One worker loads the saved files and paints the frames in each of them. It asks for the sound of a chapter, and only this part has two forms: a file, or the sentences to speak.

**There is no combination of the two.** A prebuilt page loads no voice, no model and no stem of the music: also not later, not for one setting, and not when a file is missing. A missing file is an error. A dynamic page has no saved sound.

The full player and the player lite follow the same rule. There is no option that joins the modes.

## The dynamic sound

- A chapter starts to play when its first sentences have their sound. The sound is final up to the first sentence that is missing.
- When the voice is late, the player waits at that place, as it waits for a file ([ADR 06](06-player-buffer.md)).
- The saved times are the times of the sound, to the sample. So the picture, the captions and the seek bar are correct before any sentence is spoken.

## Why

- The build already draws each chapter to check it. To draw it again in each page costs the viewer the engine, the code of the video and most of the time before the first picture.
- An error in the code of a chapter stops the build of the author, and never the page of a viewer.
- The scenes are small: 190 to 317 KB after gzip for a video of 5 to 8 minutes.
- A plain build stores no sound, so the site is small. It speaks each new sentence one time to measure it ([ADR 59](59-speech-is-one-sentence.md#the-two-clocks)), and the next build takes the times from the cache.
- With two modes, each rule of the sound has two cases. A combination adds a case to each setting: which sound plays now, what must load, and what happens to the other one.

## Consequences

- The length of a pause is in the saved scene, so no viewer can change it.
- A viewer of a prebuilt video cannot change the music mix.
- A new player setting that changes the sound is only for the dynamic mode, if it cannot work on the saved final sound.
- A dynamic player of a video whose narrator is a voice of the speech server speaks with the live voice of the language. To hear the video in its own voice, the author pushes it to aula-cloud.
