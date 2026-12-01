# CLI

The `aula` command is in `@beff/aula-cli`. Run it in a workspace as `pnpm aula <command>`. `pnpm aula help` prints the usage.

A workspace is a folder that has a `projects` folder. A project is a folder `projects/<name>/` with `index.ts`. The CLI finds the nearest workspace from the working directory upward. Refer to [Getting started](./getting-started.md#make-the-workspace).

## Arguments

- `<project>` is the slug of a project's title, such as `first-video`.
- `<chapter>` is a chapter name, such as `01-double-the-side` (its number and the slug of its heading), or `title` for the title card.

A wrong name gives a message that lists the names that you can use.

Each command reads the project's modules. A result goes to the path that the command takes. A command exits with code 1 when it finds an error or cannot run. Warnings are printed, but they do not change the exit code. An error stops `render`; a warning is advice.

## Commands

| Command | Description |
| --- | --- |
| [`check [<project> [<chapter> ...]] [--json]`](#check) | Every check that draws no frames. CI runs it. |
| [`preview <project> <folder> [<chapter>[:<line>] ...]`](#preview) | Pictures for review at 5 fps: videos, stills and contact sheets. |
| [`render <project> <file.mp4>`](#render) | The final video at 15 fps, narrated in the same run. |
| [`web [--port N]`](./web.md) | The web app: watch any video in a browser, built while it plays. Also the narration API. |
| [`bundle <project> <file.zip>`](#bundle) | The project zip: the project folder, and the packages that it imports. Share or host it. |
| [`script <project>`](#script-and-timeline) | Prints the narration text, with lines. |
| [`timeline <project> [<chapter> ...]`](#script-and-timeline) | Prints each paragraph with its notes, each `say` and each move, with its line, its second and its note. |

`render` narrates in its own run. `check`, `preview` and `timeline` do not narrate. They use the estimated clock, which has the word times that aula estimates from the text. aula keeps no narration on disk. `aula web` narrates on demand, and the browser keeps its narrations. Refer to [Narration](./narration.md).

## check

`check` runs the text rules on the chapters, then the code of each chapter with all the engine checks and the kit checks. It draws no frames and writes no files.

- With no project, it checks every project of the workspace.
- With chapters, it runs the code of only those chapters. The text rules always run on the whole project.
- A chapter that does not load is an error finding, with its load error. `check` still checks the other chapters, and the narration estimate counts that chapter as empty.
- **The clock**: `check` estimates the word times from the text. The pacing rules are approximate, so a finding near a limit can change on the narration. A person sees real pacing problems when they watch.
- **Open moves**: a ``show`note` `` with no move function runs as a hold. It is not a finding. `check` counts the open moves. With chapters, it counts only the open moves of those chapters.

The text rules:

- Each chapter has a metaphor.
- Each paragraph has a minimum of one move.
- Moves of one paragraph are a minimum of 1.2 seconds apart.

Style rules belong to the kit. A kit reports them from a paragraph check or with `s.warn`, and `check` prints them. Refer to [Kits](./kits.md#editorial-rules).

`check` prints the findings, then one line for each project: `<project>: N errors, M warnings, T open moves, narration <minutes> min`. The narration length of 4 to 6 minutes is a target, not a rule.

## preview

`preview` runs `check` on its chapters and prints the findings. When there is no error, it draws the chapters at 5 fps on the estimated clock. It does not narrate. An open move is drawn as a hold.

- A chapter that does not load stops only a preview that draws it.
- With no chapter, it draws all the chapters of the project, and it also writes `<folder>/preview.mp4`: the whole video at 5 fps, with the subtitles and no sound.
- `<chapter>:<line>` draws only the paragraph that holds line `<line>` of the chapter module. This is the cheapest picture of one move.
- It deletes the old contents of each chapter folder that it writes.
- It prints the paths that it wrote, one on each line.

For each chapter, it writes the folder `<folder>/<chapter>/`, or `<folder>/<chapter>-L<line>/`:

| File | Contents |
| --- | --- |
| `<chapter>.mp4` | The chapter at 5 fps, with no sound. |
| `moves.md` | Each move: its line, its second, its note and its still. |
| `stills/L0131.png` | One still for each move, at its end state: the last frame before the next move starts, or before the end of the chapter. The name is the line of the move in the chapter module. |
| `stills/sheet-00.jpg` | Contact sheets (3 × 3) of the stills. |
| `motion/t012.5s.png` | One frame every 0.5 seconds. The name is the second of the chapter. Open one at full size when a sheet is too small to read. |
| `motion/sheet-00.jpg` | Contact sheets (4 × 4) of these frames. |

Give the chapter folders to a reviewer, with the output of `script` and `timeline`. Refer to the picture review of [REVIEW.md](../../packages/aula-method/REVIEW.md#the-picture-review).

## render

`render` makes the final video:

1. It runs `check`. It stops on an error or on an open move.
2. It narrates the script with Kokoro. Refer to [Narration](./narration.md).
3. It draws all the chapters at 15 fps, in parallel, on the narration clock.
4. It assembles the video with the narration, and checks the sync. It writes `<file.mp4>`, and the subtitles next to it as `<file>.srt`.

It keeps no narration: each `render` narrates again.

It prints the name of each step, the progress counts and the two paths.

## bundle

`bundle` writes the project zip, to give a video to a person or to host it. The web app opens the zip and builds the video in the browser, as it builds a workspace folder. Refer to [Web app](./web.md#project-zips).

```bash
pnpm aula bundle first-video out/first-video.zip
```

The zip is the project folder, with its packages:

- The files of the project folder, at the root of the zip: `index.ts`, the chapter modules, the notes and the pictures. Hidden files stay out.
- `node_modules/<name>/` for each package that the project imports, such as its kit: the modules that the project uses, and the `package.json` of the package. The command finds them with a bundle run, so the list is always complete. A kit that is a package of the workspace is there too, as a package from npm.

The zip has no root `package.json` and no other configuration.

A project imports only the files of its own folder and packages. When a project imports a file that is outside its folder and in no package, `bundle` stops and names the file.

`@beff/aula` and `@beff/aula-method` are not in the zip: the web app provides them. A zip uses the engine of the web app that opens it. When the API of `@beff/aula` changes, an old zip can stop working. Its source is in the zip, so you can fix it.

To edit a zip that you get, unzip it and open the folder: `aula web`, or the folder button of the Pages site.

`bundle` prints the path of the zip, the file count and the size.

## script and timeline

- `script` prints the narration as Markdown for people to read, with the chapter line of each heading and paragraph. No tool reads this Markdown.
- `timeline` prints the storyboard header, then for each chapter (all, or the given chapters) its file and its metaphor, and each paragraph with its notes, each `say` and each move, with its line, its second and its note. The seconds are on the estimated clock, as in `check`.

## Files

- Work files (the narration audio of `render`, the Lottie files and the chapter videos) go to a new folder in the system's temporary folder. The command deletes it when it ends.
- The Kokoro model files go to the `models/` folder of aula's cache folder: `~/Library/Caches/aula/` on macOS, `$XDG_CACHE_HOME/aula/` or `~/.cache/aula/` on Linux, and `%LOCALAPPDATA%\aula\` on Windows.
- Results go to the paths that the commands take: `preview` writes to `<folder>`, `render` writes `<file.mp4>` and `<file>.srt`, and `bundle` writes `<file.zip>`.

## Locks

Narration and frame draws wait for the host-wide heavy lock (`~/.cache/aula/heavy.lock`), so one heavy job runs on the machine at a time. `aula web` holds it for one narrated text at a time. A command that waits prints the lock that it waits for. Do not write wait loops around these commands: the locks do the waiting. The operating system releases a lock when its process stops for any reason.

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
 --> packages/aula-cli/src/fixtures/errors/say-first.ts:6:19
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

## JSON output

`check --json` prints one JSON document on one line, with sorted keys, and no other text. The document has the same shape for one project and for all projects. Each diagnostic has the same fields as the text form.

```ts
/** A location in the `--json` form. */
interface LocationJson {
  file: string;
  line: number;
  column: number;
}

/** A diagnostic in the `--json` form. */
export interface DiagnosticJson {
  severity: "error" | "warning";
  message: string;
  location: LocationJson | null;
  source: string | null;
  stack: { function: string; location: LocationJson }[];
  hint: string | null;
  related: { label: string; location: LocationJson }[];
}
```

```ts
/** One project in `check --json`. */
export interface CheckProject {
  project: string;
  errors: number;
  warnings: number;
  /** The number of open moves (``show`note` `` with no move function) of the checked chapters. */
  open: number;
  /** The length of the estimated narration, in seconds. */
  narrationSeconds: number;
}

/** `check --json`: the same shape for one project and for all projects. */
export interface CheckDocument {
  diagnostics: DiagnosticJson[];
  projects: CheckProject[];
}
```
