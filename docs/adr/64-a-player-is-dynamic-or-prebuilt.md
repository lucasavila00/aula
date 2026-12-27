# ADR 64: The sound of a player is dynamic or prebuilt

**No code of a video runs in a page.** The build runs the code of each chapter, and saves the scene and the time of each word. Each player paints these saved scenes. A page never makes, measures or corrects a time.

So an error in a chapter stops the build of the author, and never the page of a viewer.

Only the source of the sound has two modes. The mode is of the whole site, and never changes while a page is open.

| | Dynamic | Prebuilt |
| --- | --- | --- |
| Where | A plain `aula build` | `aula build --prebuilt`, and each page and card of aula-cloud |
| The voice | The browser speaks, to the lengths that the build saved | The build made the speech |
| The final sound | The browser mixes the voice and the music | The build mixed it |
| Which voice | The one live voice of the language | The initial narrator, or a prebuilt voice that the viewer picks |
| Another speed | Only the voice is faster | All the sound is faster, with the same pitch |
| The mix of the music | The viewer can change it | It is fixed |

- **There is no combination of the two.** A prebuilt page never loads a voice, a model or a music file: not later, not for one setting, and not when a file is missing. A combination would add a case to each setting.
- The two modes have one code for the picture.
- A new setting that changes the sound is only for the dynamic mode, if it cannot work on the saved sound.
- No viewer can change the length of a pause, because it is in the scene.
