# CLI

The `aula` command is in `@beff/aula-cli`. Run it as `pnpm aula <command>`. `pnpm aula help` prints the usage.

A project is a folder with `index.ts`. Each command takes the path of the project folder. Refer to [Getting started](./getting-started.md#make-the-project).

## Arguments

- `<folder>` is the path of a project folder, such as `first-video` or `examples/two-columns`. It has `index.ts`.
- `<chapter>` is a chapter name, such as `01-double-the-side` (its number and the slug of its heading), or `title` for the title card.

A wrong chapter name gives a message that lists the names that you can use. Messages name files by their paths from the working directory.

Each command reads the project's modules. A result goes to the path that the command takes. A command exits with code 1 when it finds an error or cannot run. Warnings are printed, but they do not change the exit code. An error stops `preview`; a warning is advice.

## Commands

| Command | Description |
| --- | --- |
| [`check <folder> [<chapter> ...]`](#check) | Every check that draws no frames. CI runs it. |
| [`preview <folder> <out> [<chapter>[:<line>] ...]`](#preview) | PNG pictures for review: stills, motion stills and contact sheets. |
| [`export <folder> <file.mp4>`](#export) | The video file to send: narrated in this run, H.264 and AAC at 1280 × 720 and 30 fps. It plays in browsers, chat apps and video players. |
| [`web [<folder>] [--port N]`](./web.md) | The web app: watch the videos of each subfolder with `index.ts`, and of the folder itself, in a browser, built while they play. Also the narration API. |
| [`bundle <folder> <file.zip>`](#bundle) | The project zip: the project folder, and the packages that it imports. Send it when the receiver must edit the video. |
| [`script <folder>`](#script-and-timeline) | Prints the narration text, with lines. |
| [`timeline <folder> [<chapter> ...]`](#script-and-timeline) | Prints each paragraph with its notes, each `say` and each move, with its line, its second and its note. |

Each command uses the narrator that the project names (`defineProject({ narrator })`, tiny-voca M2 by default). No command has a narrator option. `check`, `preview` and `timeline` do not narrate. `export` narrates in its run. `check`, `preview`, `timeline` and the check of `export` use the clock of the narrator: its word times, with no audio. Refer to [Narration](./narration.md#the-narrator-of-a-project). aula keeps no narration on disk. `aula web` narrates on demand, and the browser keeps its narrations. Refer to [Narration](./narration.md#word-timings).

## check

`check` runs the text rules on each chapter that loads. When there is no error, it runs the code of each chapter with all the engine checks, then the paragraph checks of the kit, one time, with what was on screen. It draws no frames and writes no files, other than the download of the narrator's model files on first use.

- With chapters, it runs the code of only those chapters. The text rules always run on the whole project. It prints only the findings of those chapters, and only their errors change the result. When the other chapters have findings, one line gives their count: `other chapters: N errors, M warnings`.
- **Sources**: a paragraph check can ask if a path, from the working directory, is a file. The paragraph of `@beff/aula-method` reports each path in its `sources` that is not a file. Run `check` from the folder that the paths start from. Refer to [Kits](./kits.md#check-the-sources).
- A chapter that does not load is an error finding, with its load error. `check` still checks the other chapters, and the clock counts that chapter as empty.
- **The clock**: `check` uses the word times of the project's narrator. Refer to [Narration](./narration.md#word-timings).
- **The model files**: the first run downloads the files of the narrator's clock into `~/.cache/aula/models/` (tiny-voca: 29 MB; Kokoro: its duration predictor, 56 MB). When they cannot load, `check`, `preview` and `timeline` stop with the error. They have no other clock.
- **The last line**: one line for the project, with its narrator: `<project>: 0 errors, 0 warnings, 0 open moves, narration 5.6 min (kokoro-v1.0 bf_emma)`.
- **Open moves**: a ``show`note` `` with no move function runs as a hold. It is not a finding. `check` counts the open moves. With chapters, it counts only the open moves of those chapters.

The text rules:

- Each chapter has a metaphor.
- Each paragraph has a minimum of one move.
- Moves of one paragraph are a minimum of 1.2 seconds apart.

Style rules belong to the kit. A kit reports them from a paragraph check or with `s.warn`, and `check` prints them. Refer to [Kits](./kits.md#editorial-rules).

`check` prints the findings, then one line for the project: `<folder name>: N errors, M warnings, T open moves, narration <minutes> min`. With chapters, N and M count only the findings of those chapters. The narration length of 4 to 6 minutes is a target, not a rule.

## preview

`preview` runs `check` on its chapters and prints the findings. When there is no error, it draws the chapters on the narrator's clock. It does not narrate. An open move is drawn as a hold.

The pictures are PNG files of the frames of the Lottie file, at the frames that the engine gives. aula needs no video tool.

- With chapters, it prints only the findings of those chapters, as `check` does. An error in another chapter, also a chapter that does not load, does not stop it.
- With no chapter, it draws all the chapters of the project.
- `<chapter>:<line>` draws only the paragraph that holds line `<line>` of the chapter module: the frames from the start of that paragraph to the start of the next one. This is the cheapest picture of one move.
- It deletes the old contents of each chapter folder that it writes.
- It prints the paths that it wrote, one on each line.

For each chapter, it writes the folder `<out>/<chapter>/`, or `<out>/<chapter>-L<line>/`:

| File | Contents |
| --- | --- |
| `moves.md` | Each move: its line, its second, its note and its still. |
| `stills/L0131.png` | One still for each move, at its end state: the last frame before the next move starts, or before the end of the chapter. The name is the line of the move in the chapter module. |
| `stills/sheet-00.png` | Contact sheets (3 × 3) of the stills. |
| `motion/t012.5s.png` | One frame every 0.5 seconds (frame `floor(k × 15 / 2)`). The name is the second of the chapter. Open one at full size when a sheet is too small to read. |
| `motion/sheet-00.png` | Contact sheets (4 × 4) of these frames. |

Give the chapter folders to a reviewer, with the output of `script` and `timeline`. Refer to the picture review of [REVIEW.md](../../packages/aula-method/REVIEW.md#the-picture-review).

## export

`export` writes one MP4 file that plays everywhere. Send it to a person who only watches the video. It has one format, with no options: H.264 video at 1280 × 720 and 30 fps (`yuv420p`), AAC audio, and the index at the start of the file (`+faststart`).

```bash
pnpm aula export first-video out/first-video.mp4
```

1. It runs `check` on the whole project and prints the findings. An error or an open move stops it, so an unfinished video is never exported.
2. It narrates the script with the project's narrator (Kokoro on MLX on Apple Silicon, else on the CPU; tiny-voca on the CPU). The narration is the clock of the video: each move starts on its spoken word, as in `aula web`. It prints one line for each cue. It keeps no narration on disk.
3. It draws each chapter on the narration, in parallel, and encodes it with `ffmpeg`. The engine records the Lottie file at 15 fps. The renderer draws it at 30 fps: the Lottie player gives the frames between two keyframes.
4. It joins the chapters with the narration audio. It prints the length of the video and of the narration, and stops when they differ by more than one frame.

The video has the title card and each chapter in order, with no subtitles.

Requirements: `ffmpeg` on the `PATH` (aula does not install it), and the [narration requirements](./narration.md#requirements). When ffmpeg is not on the `PATH`, `export` stops before the narration, with the error `ffmpeg is not on the PATH`.

## bundle

`bundle` writes the project zip, to give a video to a person who edits it, or to host it. To send a video that a person only watches, use [`export`](#export). The web app opens the zip and builds the video in the browser, as it builds a folder. Refer to [Web app](./web.md#project-zips).

```bash
pnpm aula bundle first-video out/first-video.zip
```

The zip is the project folder, with its packages:

- The files of the project folder, at the root of the zip: `index.ts`, the chapter modules, the notes and the pictures. Hidden files stay out.
- `node_modules/<name>/` for each package that the project imports, such as its kit: the modules that the project uses, and the `package.json` of the package. The command finds them with a bundle run, so the list is always complete. A kit that is a package of a pnpm or npm workspace is there too, as a package from npm.

The zip has no root `package.json` and no other configuration.

A project imports only the files of its own folder and packages. When a project imports a file that is outside its folder and in no package, `bundle` stops and names the file.

`@beff/aula` and `@beff/aula-method` are not in the zip: the web app provides them. A zip uses the engine of the web app that opens it. When the API of `@beff/aula` changes, an old zip can stop working. Its source is in the zip, so you can fix it.

To edit a zip that you get, unzip it and open the folder: `aula web <folder>`, or the folder button of the Pages site.

`bundle` prints the path of the zip, the file count and the size.

## script and timeline

- `script` prints the narration as Markdown for people to read, with the chapter line of each heading and paragraph. No tool reads this Markdown.
- `timeline` prints the storyboard header, then for each chapter (all, or the given chapters) its file and its metaphor, and each paragraph with its notes, each `say` and each move, with its line, its second and its note. The seconds are on the narrator's clock, as in `check`.

## Files

- Work files (the Lottie files, and for `export` the narration audio and the chapter videos) go to a new folder in the system's temporary folder. The command deletes it when it ends.
- The narrators' model files go to `~/.cache/aula/models/`: `tiny-voca/<revision>/` for tiny-voca; for Kokoro, the model and the voice when a command narrates, and the duration predictor when a command times the video.
- Results go to the paths that the commands take: `preview` writes to `<out>`, `export` writes `<file.mp4>`, and `bundle` writes `<file.zip>`.

## Locks

Narration and frame draws (`preview` and `export`) wait for the host-wide heavy lock (`~/.cache/aula/heavy.lock`), so one heavy job runs on the machine at a time. `aula web` holds it for one narrated text at a time. A command that waits prints the lock that it waits for. Do not write wait loops around these commands: the locks do the waiting. The operating system releases a lock when its process stops for any reason.

## Diagnostics

Every command prints problems in one format: JS errors, engine rules, kit findings, and command failures. This chapter has a `say` before the first `paragraph`:

```ts
import { defineChapter, say } from "@beff/aula";

export default defineChapter({
  heading: "Say first",
  metaphor: "a sheet",
  rows: () => [say`Words before the paragraph.`],
});
```

The diagnostic:

```text
error: say: called before the first paragraph()
 --> packages/aula-cli-src/src/fixtures/errors/say-first.ts:6:19
  |
6 |   rows: () => [say`Words before the paragraph.`],
  |                   ^
  = hint: start the paragraph first: paragraph()
```

- The first line is `<severity>: <message>`. The severity is `error` or `warning`. The message says what is wrong and how to fix it.
- The place (`-->`) is the chapter line, with the source line and a caret under the called name (for a row, under the opening backtick of its text). When a kit function fails, the kit frames follow as `= in <function> (<file>:<line>:<col>)`.
- Other places follow as `= <label>: <file>:<line>:<col>`.
- The hint (`= hint:`) gives the near name or the fix.
- A `check` finding points at the `play`, `say`, `show` or `paragraph` line that caused it.

Fix the first error first: a later error can come from it. An error stops the chapter; a warning does not stop it.
