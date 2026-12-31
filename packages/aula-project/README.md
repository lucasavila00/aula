# aula-project

## What it is

The loader of the code of a project: it imports the modules that an `aula.json` names, and gives the videos. It also draws what is no chapter: a thumbnail, the text of a slide, and the code of `aula draw`.

It knows the words of a project: video, chapter, theme, thumbnail, slide, playlist.

## What it refuses

- **A step of a command.** What `aula check` asks for looks right here, because each step starts with a load. It is in `packages/aula-cli`, because only the program asks for it.
- **The disk.** The caller gives the function that loads a module and the files of the host.

## What it exports

| Export | Why a loader has it |
| --- | --- |
| `projectVideos`, `loadedVideo` | The videos of a project, each with the problems of its load as an `Either` |
| `drawingScene`, `drawnCode`, `DrawInput` | The scene of a thumbnail, and of the code that a person gives to `aula draw` |
| `slideTextScene`, `slideTextScenes` | The scene of the text of each slide |
| `playlistChecks` | It runs the hook `playlist` of the rules on the loaded videos |

Only for tests: `./test/loaded-fixture` loads a fixture video, and `./test/texts` has the texts that it needs.

## What it does not do

| Work | Who does it |
| --- | --- |
| Run a chapter | `@beff/aula` |
| Decide what is right in an `aula.json` | `crates/aula-check` |
| Read the files, and start the JavaScript | `crates/aula-runtime` |
