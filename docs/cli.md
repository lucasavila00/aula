# CLI

The `lonim` command is in `@beff/lonim-cli`. Run it in a workspace as `pnpm lonim <command>`. `pnpm lonim help` prints the usage.

## Arguments

- `<project>` is the slug of a project's title, such as `bank-funding-and-solvency`, or its index in the list that the entry module exports.
- `<chapter>` is a chapter name, such as `02-how-a-run-feeds-itself` (its number and the slug of its heading), or its number. Chapter 0 is the title card.

Each command reads the project's modules and writes only to its output folder, `<output>/<slug>/`. A command exits with code 0 when it finds no problem, and with code 1 when it finds a problem or cannot run.

## Commands

| Command | Description |
| --- | --- |
| [`build <project>`](#build) | The final video: narrate, check, lint, render and assemble. |
| [`web [--port N]`](./web.md) | The web app: watch any video in a browser, built while it plays. Also the narration API. |
| [`validate [--json]`](#validate) | Every check that draws no frames, on all the videos. CI runs it. |
| [`check <project> [--json]`](#check) | The script and storyboard rules. |
| [`lint <project> [--json] [<chapter> ...]`](#lint) | All chapter code and engine checks, with no frames. |
| [`guard <project> <git-ref>`](#guard) | The spoken text did not change. |
| [`script <project>`](#script-storyboard-and-timeline) | The narration, with lines. |
| [`storyboard <project>`](#script-storyboard-and-timeline) | The storyboard notes, with lines. |
| [`timeline <project> <chapter>`](#script-storyboard-and-timeline) | Each `say` and move, with its line and second. |
| [`narrate <project>`](#narrate) | The narration audio and the word timings. |
| [`render <project> [--frames] [--draft] [<chapter> ...]`](#render) | The chapter videos, then the assembled video. |
| [`chapter <project> <chapter> [--line N] [--final]`](#chapter) | Lint and a render of one chapter, with stills. |
| [`stills <project>`](#stills-sheet-and-review-pack) | One still for each storyboard move. |
| [`sheet <project>`](#stills-sheet-and-review-pack) | Contact sheets of the stills. |
| [`review-pack <project> [<chapter>]`](#stills-sheet-and-review-pack) | The files for a reviewer, one folder for each chapter. |
| [`status [<project>]`](#status) | The stages of each video. |

## build

`build` does these steps in order. It stops at the first failure with `E-BUILD-<STEP>` and the reason:

1. `todo`: it does not start while a move is still `todo`. It prints each open `todo` with its line.
2. `narrate`: refer to [narrate](#narrate).
3. `check`: refer to [check](#check).
4. `lint`: refer to [lint](#lint).
5. `render`: refer to [render](#render).

The output is `video.mp4`. Each step prints a line `== <step> (<time> elapsed)`.

## validate

`validate` runs `check` on each video. When a video has a narration of its current text, it also runs `lint`. It prints the diagnostics, one line for each video (`<slug>: N errors, M warnings, T open todos`) and a total. It fails on an error. Warnings do not make it fail.

## check

`check` validates the structure of the chapters and the timing of their moves. It needs no narration: without one, it estimates the timings from the text.

- Each chapter has a metaphor.
- Each paragraph has a minimum of one move.
- Moves of one paragraph are a minimum of 1.2 seconds apart.
- The narration is the chapters' current text.

Style rules, such as the length of labels or a final recap, belong to the kit. A kit reports them with `c.warn`, and `check` and `lint` print them (`W-KIT-*`). Refer to [Kits](./kits.md#editorial-rules).

It prints the narration length (4 to 6 minutes is a target, not a rule) and the number of open `todo` moves. It fails on any finding. Refer to [Errors](./errors.md#check-warnings).

## lint

`lint` runs the code of each chapter, or of the given chapters, on the narration clock. It runs all the engine checks and the `setCheck` rules of the kit, and it draws no frames. It needs a narration: run `narrate` first. It fails on any finding. Refer to [Errors](./errors.md#lint-warnings).

## guard

`guard` compares the spoken text of each paragraph with the Git revision `<git-ref>`, for example `origin/main`. A chapter author changes code, not words: a changed paragraph is `W-GUARD-TEXT-CHANGED`.

`guard` extracts the module files of `<git-ref>` into a temporary folder in `.cache/lonim/`, with the `node_modules` of this checkout, and loads the workspace's entry module there. The text pass of each chapter gives the texts that `lonim script` uses. The project matches by its slug, and each chapter by its heading, so a moved chapter module still compares. A chapter that only one side has is a finding too. The chapters of `<git-ref>` run with the installed lonim and kit: a revision with an older API is the error `E-GUARD-REVISION`. lonim runs `guard` only when you call it: a workspace that wants it runs `lonim guard <project> <git-ref>` in its own scripts.

## script, storyboard and timeline

- `script` prints the narration as Markdown for people to read, with the chapter line of each heading and paragraph. No tool reads this Markdown.
- `storyboard` prints the storyboard header and each note, with its line.
- `timeline` prints each `say` and move of one chapter, with its line and its second. Before narration, the times are an estimate, and the first line says so.

## narrate

`narrate` speaks the `say` texts with Kokoro and writes `narration.wav` and `narration.meta.json` (the word timings). A failure keeps the previous outputs. Refer to [Narration](./narration.md).

## render

`render` renders the chapters in parallel, then assembles the video with the narration and subtitles, and checks the sync.

- Without `--draft`, it renders at 15 fps into `chapters-15fps/` and writes `video.mp4`.
- With `--draft`, it renders at 5 fps into `chapters-5fps/` and writes `video-draft.mp4`.
- With `--frames`, it also saves the stills (refer to [stills](#stills-sheet-and-review-pack)).
- With chapters, it renders only those chapters. The other chapters must exist from an earlier render.

It fails while an engine warning remains.

## chapter

`chapter` lints one chapter and renders it at 5 fps (15 fps with `--final`), with one still for each move and motion sheets every 0.5 seconds. With `--line N`, it renders only the paragraph that holds chapter line `N`. The output goes to `polish/<chapter>/`, or `polish/<chapter>-L<N>/`. Use it to check a change to one chapter without a full build.

## stills, sheet and review-pack

- `stills` saves one still for each storyboard move in `frames/`. The file name has the chapter number and the line in the chapter module, for example `s02-L0131.png`.
- `sheet` makes contact sheets (3 × 3) of the stills in `frames/`.
- `review-pack` writes `review/<NN>-<chapter>/` for each chapter, or for one chapter: the move stills, the motion sheets, `moves.md` (each still with its line and note), and the chapter's storyboard and script. Give these folders to a reviewer. Refer to [GUIDE.md](../packages/lonim/GUIDE.md#reviewer-rubric).

## status

`status` prints one row for each video: the number of open `todo` moves, and whether it is narrated and rendered. The last column is the next step.

## Locks

`narrate`, `render` and `build` hold a lock for their video (`.cache/lonim/<slug>.lock`). A second command for the same video fails immediately. Narration and frame renders wait for the host-wide heavy lock (`~/.cache/lonim/heavy.lock`), so one heavy job runs on the machine at a time. `lonim web` holds it for one narrated text at a time. A command that waits prints the lock that it waits for. Do not write wait loops around these commands: the locks do the waiting. The operating system releases a lock when its process stops for any reason.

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
  project: string | null;
  diagnostics: DiagnosticJson[];
  summary: { errors: number; warnings: number };
}

/** `check --json`: with the open todos and the narration length line. */
export type CheckDocument = DiagnosticsDocument & {
  todos: number;
  narration: string;
};

/** `validate --json`: with one row per project. */
export type ValidateDocument = DiagnosticsDocument & {
  projects: { project: string; errors: number; warnings: number; todos: number }[];
};
```

## Outputs

All the output of a video goes to `<output>/<slug>/`:

| File | Command |
| --- | --- |
| `script.json`: the spoken texts that `narrate.py` reads | `narrate`, `build`, `web` |
| `narration.wav`, `narration.meta.json` | `narrate`, `build` |
| `video.mp4`, `video-draft.mp4`, `subtitles.srt` | `render`, `build` |
| `chapters-15fps/`, `chapters-5fps/`: one video and one Lottie file for each chapter | `render`, `build` |
| `frames/` | `stills`, `sheet`, `render --frames` |
| `polish/<chapter>/` | `chapter` |
| `review/<NN>-<chapter>/` | `review-pack` |
