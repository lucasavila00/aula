# CLI

The `lonim` command is in `@beff/lonim-cli`. Run it in a project as `pnpm lonim <command>`. `pnpm lonim help` prints the usage.

## Arguments

- `<project>` is the folder of one video, or its name in the folders of the `lonim` config. [lonim#12](https://github.com/lucasavila00/lonim/issues/12) changes this argument to the slug of the video's title, or its index. Until #12 is merged, the usage calls this argument `<recipe>`.
- `<section>` is a section folder name, such as `02-how-a-run-feeds-itself`, or its number. Section 0 is the title card.

Each command reads the video's files and writes only to its output folder, `<output>/<slug>/`. A command exits with code 0 when it finds no problem, and with code 1 when it finds a problem or cannot run.

## Commands

| Command | Description |
| --- | --- |
| [`build <project>`](#build) | The final video: narrate, check, lint, render and assemble. |
| [`web [--port N] [<folder> ...]`](./web.md) | A local page that plays any video while it builds. |
| [`validate [--json]`](#validate) | Every check that draws no frames, on all the videos. CI runs it. |
| [`check <project> [--json]`](#check) | The script and storyboard rules. |
| [`lint <project> [--json] [<section> ...]`](#lint) | All scene code and engine checks, with no frames. |
| [`guard <project> [<git-ref>]`](#guard) | The spoken text did not change. |
| [`script <project>`](#script-storyboard-and-timeline) | The narration, with sources and lines. |
| [`storyboard <project>`](#script-storyboard-and-timeline) | The storyboard notes, with lines. |
| [`timeline <project> <section>`](#script-storyboard-and-timeline) | Each `say` and move, with its line and second. |
| [`narrate <project>`](#narrate) | The narration audio and the word timings. |
| [`render <project> [--frames] [--draft] [<section> ...]`](#render) | The section videos, then the assembled video. |
| [`section <project> <section> [--line N] [--final]`](#section) | Lint and a render of one section, with stills. |
| [`stills <project>`](#stills-sheet-and-review-pack) | One still for each storyboard move. |
| [`sheet <project>`](#stills-sheet-and-review-pack) | Contact sheets of the stills. |
| [`review-pack <project> [<section>]`](#stills-sheet-and-review-pack) | The files for a reviewer, one folder for each section. |
| [`status [<project>]`](#status) | The stages of each video. |
| [`profile <project> [<section>]`](#profile) | One render from the start, with the time of each part. |

## build

`build` does these steps in order. It stops at the first failure with `E-BUILD-<STEP>` and the reason:

1. `todo`: it does not start while a move is still `todo`. It prints each open `todo` with its line.
2. `narrate`: refer to [narrate](#narrate).
3. `check`: refer to [check](#check).
4. `lint`: refer to [lint](#lint).
5. `render`: refer to [render](#render).

The output is `video.mp4`. Each step prints a line `== <step> (<time> elapsed)`.

## validate

`validate` runs `check` on each video. When a video has a narration of its current text, it also runs `lint`. When `origin/main` exists, it also runs `guard`. It prints the diagnostics, one line for each video (`<slug>: N errors, M warnings, T open todos`) and a total. It fails on an error. Warnings do not make it fail.

## check

`check` validates the text of the scenes. It needs no narration: without one, it estimates the timings from the text.

- Each paragraph needs a mechanism, sources and a minimum of one move.
- Labels have a maximum of three words, and they do not repeat the narration.
- Moves of one paragraph are a minimum of 1.2 seconds apart.
- Notes do not use slide words ("bullet", "caption", "pill", "text appears").
- A note that draws something dashed needs an attribution label: a label with "view", "claim", "forecast", "estimate", "proposed", "external", "schematic", or a name with "'s".
- The video ends with a recap paragraph.

It prints the narration length (4 to 6 minutes is a target, not a rule) and the number of open `todo` moves. It fails on any finding. Refer to [Errors](./errors.md#check-warnings).

## lint

`lint` runs the scene code of each section, or of the given sections, on the narration clock. It runs all the engine checks and the `setCheck` rules of the kit, and it draws no frames. It needs a narration: run `narrate` first. It fails on any finding. Refer to [Errors](./errors.md#lint-warnings).

## guard

`guard` compares the spoken text of each paragraph with `<git-ref>`. The default is `origin/main`. A scene author changes code, not words: a changed paragraph is `W-GUARD-TEXT-CHANGED`.

## script, storyboard and timeline

- `script` prints the narration as Markdown, with the sources after each paragraph and the scene line of each heading and paragraph.
- `storyboard` prints the storyboard header and each note, with its line.
- `timeline` prints each `say` and move of one section, with its line and its second. Before narration, the times are an estimate, and the first line says so.

## narrate

`narrate` speaks the script with Kokoro and writes `narration.wav`, `narration.mp3`, `narration.txt` and `narration.meta.json` (the word timings). A failure keeps the previous outputs. Refer to [Narration](./narration.md).

## render

`render` renders the sections in parallel, then assembles the video with the narration and subtitles, and checks the sync.

- Without `--draft`, it renders at 15 fps into `sections-15fps/` and writes `video.mp4`.
- With `--draft`, it renders at 5 fps into `sections-5fps/` and writes `video-draft.mp4`.
- With `--frames`, it also saves the stills (refer to [stills](#stills-sheet-and-review-pack)).
- With sections, it renders only those sections. The other sections must exist from an earlier render.

It fails while an engine warning remains.

## section

`section` lints one section and renders it at 5 fps (15 fps with `--final`), with one still for each move and motion sheets every 0.5 seconds. With `--line N`, it renders only the paragraph that holds scene line `N`. The output goes to `polish/<section>/`, or `polish/<section>-L<N>/`. Use it to check a change to one section without a full build.

## stills, sheet and review-pack

- `stills` saves one still for each storyboard move in `frames/`. The file name has the section and the scene line, for example `s02-L0131.png`.
- `sheet` makes contact sheets (3 × 3) of the stills in `frames/`.
- `review-pack` writes `review/<NN>-<section>/` for each section, or for one section: the move stills, the motion sheets, `moves.md` (each still with its line and note), and the section's storyboard and script with sources. Give these folders to a reviewer. Refer to [GUIDE.md](../packages/lonim/GUIDE.md#reviewer-rubric).

## status

`status` prints one row for each video: the number of open `todo` moves, and whether it is narrated, rendered and reviewed. A video is reviewed when its folder is on `origin/main` with no change. The last column is the next step.

## profile

`profile` renders the video, or one section, one time into an empty `profile/` folder at 15 fps. It prints the render time against the video length, and the split of the time between the scene code, the rasterizer and ffmpeg.

## Locks

`narrate`, `render` and `build` hold a lock for their video (`.cache/lonim/<slug>.lock`). A second command for the same video fails immediately. Narration and frame renders wait for the host-wide heavy lock (`~/.cache/lonim/heavy.lock`), so one heavy job runs on the machine at a time. `lonim web` holds it for one section at a time. A command that waits prints the lock that it waits for. Do not write wait loops around these commands: the locks do the waiting.

## JSON output

`check`, `lint` and `validate` take `--json`. Then they print one JSON document on one line, with sorted keys, and no other text. Each diagnostic has the same fields as the text form. Refer to [Errors](./errors.md).

<!-- snippet: packages/lonim-cli/src/problems.ts#LocationJson,DiagnosticJson -->
```ts
/** A location in the `--json` form. */
export interface LocationJson {
  file: string;
  line: number;
  column: number;
}

/** A diagnostic in the `--json` form. */
export interface DiagnosticJson {
  severity: "error" | "warning";
  code: string;
  message: string;
  location: LocationJson | null;
  source: string | null;
  stack: { function: string; location: LocationJson }[];
  hint: string | null;
  related: { label: string; location: LocationJson }[];
}
```

<!-- snippet: packages/lonim-cli/src/parsers.ts#DiagnosticsDocument,CheckDocument,ValidateDocument -->
```ts
/** The `--json` document of a command that prints diagnostics. */
export interface DiagnosticsDocument {
  command: string;
  recipe: string | null;
  diagnostics: DiagnosticJson[];
  summary: { errors: number; warnings: number };
}

/** `check --json`: with the open todos and the narration length line. */
export type CheckDocument = DiagnosticsDocument & {
  todos: number;
  narration: string;
};

/** `validate --json`: with one row per recipe. */
export type ValidateDocument = DiagnosticsDocument & {
  recipes: { recipe: string; errors: number; warnings: number; todos: number }[];
};
```

## Outputs

All the output of a video goes to `<output>/<slug>/`:

| File | Command |
| --- | --- |
| `script.md` | `narrate`, `build` |
| `narration.wav`, `narration.mp3`, `narration.txt`, `narration.meta.json` | `narrate`, `build` |
| `video.mp4`, `video-draft.mp4`, `subtitles.srt` | `render`, `build` |
| `sections-15fps/`, `sections-5fps/`: one video and one Lottie file for each section | `render`, `build` |
| `frames/` | `stills`, `sheet`, `render --frames` |
| `polish/<section>/` | `section` |
| `review/<NN>-<section>/` | `review-pack` |
| `profile/` | `profile` |
