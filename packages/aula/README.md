# @beff/aula

The types of [aula](https://github.com/lucasavila00/aula): narrated explainer videos from chapter modules. Chapters and kits import it: `import { m, AulaChapter } from "@beff/aula"`. Everything Manim is `m.<ManimName>` (`m.Circle`, `m.FadeIn`, `m.UP`, the type `m.Mobject`).

The npm package has only types, for `tsc` and the editor. The code is in the `aula` program of the same version, which runs the chapters.

The `aula` command is in [`@beff/aula-cli`](https://www.npmjs.com/package/@beff/aula-cli). Read the [documentation](https://github.com/lucasavila00/aula#documentation) before you write a chapter. The production steps and the rules for scripts and pictures are in [`@beff/aula-method`](https://www.npmjs.com/package/@beff/aula-method).

## What it is

The authoring API of a narrated video: a TypeScript library in the form of [Manim](https://www.manim.community). It knows the words of a drawing (object, animation, scene) and those of a script (chapter, paragraph, sentence, theme, rule).

## What it refuses

- **A choice of how to make a video.** A list of sources for each paragraph looks right here, but another project can work in another way. It is in a method, for example `@beff/aula-method`.
- **An object of one subject.** A bar of a balance sheet looks right here. It is in a kit: a package or a folder of a project.
- **In `@beff/aula`, a function that loads, checks or draws a video.** It looks right here, but a chapter only describes the video, and a command runs it. These functions are in `./commands`, which a video cannot import.
- **A file, a clock or the network.** The code of a chapter only describes the video.

## What it exports

| Export | Why an author calls it |
| --- | --- |
| `m` | All of Manim that aula has, with the theme and the chapter card. The names are those of Manim |
| `AulaChapter`, `paragraph`, `say`, `show`, `embed`, `pronounce` | A chapter: what the narrator says, what moves at each sentence, a clip, and how a word sounds |
| `AulaDrawing` | One still picture, for example the thumbnail |
| `NOTICE_BAND_SHARE` | The share of the height of the picture that the notice can cover. A kit keeps this band empty |
| `tagText` | The text of a template string. A kit or a method makes its own form of `paragraph` with it |
| `endsSentence`, `matchesGlob` | Two questions that a rule of a method or of a project asks |
| `count`, `durationText` | A number in the message of a rule, in the form of the other messages of aula |
| `TRACKS` | The names of the music that a theme can choose |
| The types | A kit, a theme and a rule name them in their own code |

The source of aula has two more entries. npm has neither, and the `aula` program gives a video only `@beff/aula`.

| Entry | What it has |
| --- | --- |
| `./commands` | What a command does with the code of a video. `videoRun` opens an aula run: `m` and the functions that run a chapter work only in it. `resolveVideo` and `resolveChapters` load a video. `readChapter`, `checkChapter`, `renderChapter` and `renderDrawing` read, check and draw its parts. `projectFindings` and `playlistFindings` run the rules of a theme |
| `./test` | The videos of a test, and how a test draws them |

## What it does not do

| Work | Who does it |
| --- | --- |
| Read the files of a project, narrate a video, and write its files | The `aula` program, in `@beff/aula-cli` |
| Say which script and which picture are good | `@beff/aula-method` |
| The objects and the look of one project | The kit and the theme of the project |

## Upgrading

Read [CHANGELOG.md](CHANGELOG.md) in this package: it lists the changes of each release.
