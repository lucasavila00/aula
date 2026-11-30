---
name: aula-video
description: Make or change one narrated explainer video with aula - write the script and the storyboard, review them, narrate, animate each move, review the pictures, polish, and have the person watch it. Use when asked to make a new aula video, to continue one, or to change the script or the pictures of a video.
---

# Make a video with aula

This skill makes or changes one video. It keeps no state: each run starts at step 0, and `aula check` tells which step is next. [RULES.md](RULES.md) has the rules for scripts, storyboards and pictures. [REVIEW.md](REVIEW.md) has the review rubric.

A project uses this skill through its own short skill. The project skill gives its sources, its guide, its kit, its extra rubric items and its gates. Read the project skill first when there is one. Refer to [How a project adds to this skill](#how-a-project-adds-to-this-skill).

## Words

- **Project**: one video. One project module (`defineProject({ title, storyboard, chapters })`) and one chapter module for each chapter. Commands name a project by the slug of its title (`My Video` is `my-video`).
- **Chapter**: one module, `export default defineChapter({ heading, metaphor, rows })`. `rows` returns the rows in time order. Commands name a chapter as `NN-<heading slug>`, for example `01-double-the-side`: `NN` is its place in `chapters`. The file name of the module is free, and it is not the chapter name.
- **Rows**: `paragraph(notes)` starts a paragraph. `say(text)` is the next words of the narration. `show(note)` is an **open move**: a storyboard note with no animation. `show(note, (s) => { … })` is a move with its animation. Write each row at the start of a line, with one string literal. Each paragraph has a minimum of one `show`. A `say` can have no `show` under it: then the picture stays still while it is spoken. A note always says a change; to keep the picture still, write no `show`.
- **Imports**: a chapter module imports `m`, `defineChapter`, `say` and `show` from `@beff/aula`, and `paragraph` from `@beff/aula-method` (or `kit.paragraph` from the project's kit). A project module imports `defineProject` from `@beff/aula`.
- **The paragraph of the method**: `paragraph({ sources, mechanism, labels })` of `@beff/aula-method`, or the `paragraph` of the project's kit, which wraps it. Do not use the core `paragraph()` of `@beff/aula`: it has no checks of the method.
- **Address**: `<chapter file>:<line>`. Each command prints it, and each finding cites it. Lines move when an animator adds functions. When a later step uses an earlier finding, find the row by its quoted text, not by its old line.
- **Clock**: the word times. Before narration, `check` and `timeline` estimate them from the text (`clock: estimate`). After `aula narrate`, they use the real word times (`clock: narration`).

## Roles

- The **coordinator** starts the other agents, runs the commands of steps 0, 5 and 10, and runs the gates.
- The **writer** writes the strings: the project module, and in each chapter the `heading`, the `metaphor` and the rows, with no functions.
- One **animator** for each chapter writes the function of each `show` of its chapter.
- A **reviewer** has a new context, edits nothing, and is a new agent in each round. Refer to [REVIEW.md](REVIEW.md).
- One **polish** agent for each chapter does step 9.

The roles are a default. The coordinator can also take the writer, animator and polish roles, and a project can join or split roles. One rule does not change: a reviewer has a new context and does not edit. If you cannot start other agents, do each role in turn, but start each review with no memory of the work: read only what the reviewer reads.

## The commands

| Command | Use |
| --- | --- |
| `aula check [<project> [<chapter> ...]]` | Every check that draws no frames. It prints the findings, then `<project>: N errors, M warnings, T open moves, clock: <estimate or narration>, narration <minutes> min`. With chapters, T counts only the open moves of those chapters. |
| `aula script <project>` | The narration text, with the line of each paragraph. |
| `aula timeline <project> [<chapter> ...]` | The storyboard header, then each metaphor, `say` and move, with its line, its second and its note. |
| `aula narrate <project>` | The narration audio and the real word times. It does nothing when the narration of the current text exists. |
| `aula preview <project> <folder> [<chapter>[:<line>] ...]` | Pictures at 5 fps: for each chapter a folder with `moves.md`, one still for each move and contact sheets. `<chapter>:<line>` draws only the paragraph that holds that line. |
| `aula web` | A local page that plays each video in a browser, with its narration. It builds a chapter again when its files change. A move with no animation holds its picture. The person watches the video here. |
| `aula render <project> <file.mp4>` | An MP4 file of the video and its subtitles, only when a file is necessary. It stops on an error or an open move. |

Run the commands from the workspace, as `pnpm aula <command>` (or with the package runner of the workspace). Do not write wait loops around them: they wait for their locks.

## Step 0: start

Run `aula check <project>`. Continue at the step that its output gives:

| `check` prints | Continue at |
| --- | --- |
| `No project '<slug>'`, with exit code 1 | step 1. In a new workspace, first make the workspace (refer to [Set up a workspace](#set-up-a-workspace)). |
| Findings, and each move is open | step 1 (step 3, if a review gave findings) |
| No findings, each move is open, `clock: estimate` | step 2 |
| No findings, each move is open, `clock: narration` | step 6 |
| Some moves are open | step 6, for the chapters that have open moves |
| No move is open, with findings | step 8 |
| No move is open, no findings | step 7 |

"Findings" are errors and warnings. `check` cannot know if a review passed. When you do not know, do the review again: a review is cheap and edits nothing.

If the workspace does not exist, make it first. Refer to [Set up a workspace](#set-up-a-workspace).

## Step 1: write

**Role**: writer. **Reads**: the subject, the sources, RULES.md, the project guide. **Edits**: the project module and the chapter modules, with no functions.

1. Read the sources. List the claims, numbers and examples that the video can use.
2. Choose the chapters: one idea for each chapter, a first move that shows the central object, a recap last (Scripts 9).
3. Write the project module: the `title`, the `storyboard` header (the recurring objects, symbols and colours, and what the sizes mean) and the `chapters` in order.
4. For each chapter, write the `heading`, the `metaphor` and the rows: `paragraph({ sources, mechanism, labels })`, `say(text)` and `show(note)`. Write the `say` rows and the notes together (Scripts 6).
5. Run `aula check <project>` and the sources check of the workspace (`check-sources.ts`). Fix each finding.

**Exit**: no findings, on the estimated clock. Then step 2.

## Step 2: review the text

**Role**: a new reviewer. **Reads**: `aula script <project>` against the sources, `aula timeline <project>` against REVIEW.md and RULES.md, and the notes of each paragraph. It does not open the chapter modules. **Edits**: nothing.

The coordinator gives the reviewer what [The reviewer](REVIEW.md#the-reviewer) lists. `script` and `timeline` do not print the notes of a paragraph (`sources`, `mechanism`, `labels`): the coordinator copies them for the reviewer, with the line of each `paragraph` row.

Follow [The text review](REVIEW.md#the-text-review). **Exit**: `PASS`, or findings. With findings, go to step 3.

## Step 3: apply the text findings

**Role**: writer. **Reads**: the findings. **Edits**: the strings that the findings cite. Run `aula check <project>`. **Exit**: no findings. Then step 2 again, with a new reviewer, for the changed paragraphs only.

## Step 4: text gate

**Role**: coordinator. The project approves the text, if its skill gives a text gate. With no gate, continue. The person listens to the script in `aula web`: it plays the video with its narration, and each move with no animation holds its picture.

## Step 5: narrate

**Role**: coordinator. Run `aula narrate <project>`, then `aula check <project>`. **Exit**: no findings, on the narration clock.

When the narration clock gives a finding, for example two moves too close: if the words must change, go to step 3 for that paragraph, then step 2 for that paragraph, then narrate again.

## Step 6: animate

**Role**: one animator for each chapter, in parallel. **Reads**: its chapter module, `aula timeline <project> <chapter>`, the storyboard header, RULES.md (Pictures), the project guide and the kit, and the [Chapters](https://github.com/lucasavila00/aula/blob/main/docs/agents/chapters.md) and [API](https://github.com/lucasavila00/aula/blob/main/docs/agents/api.md) pages: the `m` API, the scene calls (`s.play`, `s.wait`), state across moves and the timing rules. **Edits**: the function of each open move of its chapter.

1. Give each `show(note)` its function: `show(note, (s) => { … })`. The function makes the picture that the note says, and nothing more.
2. The frame is approximately 14.2 units wide and 8 units high, with the origin at the center. The chapter heading docks at the top left: keep the picture below it. Objects for the whole chapter go before the `return [` of `rows`. An object that one move makes and a later move uses is a `let` before `return [`.
3. To start a move on a later word, split its `say` at that word into two adjacent `say` rows. Do not change the words or the notes. If a note cannot be drawn, stop and report it (refer to [Where a finding goes](#where-a-finding-goes)).
4. Run `aula check <project> <chapter>` and fix each finding. Its line gives the open moves of your chapter only.
5. Run `aula preview <project> <folder> <chapter>:<line>` for one paragraph, or `<chapter>` for the chapter. Look at the stills and the contact sheets yourself before you report.

**Exit**: no open move and no findings in the chapter, and the animator looked at its sheets.

## Step 7: review the pictures

**Role**: a new reviewer. Run `aula preview <project> <folder>`. **Reads**: the contact sheets first, with no narration, then `moves.md`, `aula timeline <project>`, the notes, RULES.md and REVIEW.md. **Edits**: nothing.

Follow [The picture review](REVIEW.md#the-picture-review). **Exit**: no blocking finding. Each finding is blocking or polish. A finding that adds an object or changes what a move shows is blocking, also when it is small. With blocking findings, go to step 8. Then go to step 9.

## Step 8: apply the picture findings

**Role**: the animator of the chapter. As in step 6. When a finding adds an object or changes what a move shows, change the note of that move in the same edit, so that the note says what the picture shows. Do not change the narration. When no word of the narration changes, step 2 does not run again. **Exit**: step 7 again, for the changed chapters only.

## Step 9: polish

**Role**: one polish agent for each chapter, in parallel, one round. **Reads**: the polish findings, and the stills and motion sheets of its chapter (`aula preview <project> <folder> <chapter>`). **Edits**: the functions of its chapter.

The polish agent fixes small, local defects: motion timing, leftovers, overlaps, a label that does not fit. It adds no object and does not change what a move shows. It reads the sheets, because the checks do not find each collision. It adds no ideas. It does not change the narration, the notes, other chapters or the kit. It reports a problem that needs a larger change, and does not fix it. It previews its chapter again and looks at the new sheets. Polish needs no new review. **Exit**: the chapter has no defect that is cheap to fix, and `aula check <project> <chapter>` has no findings.

## Step 10: watch

**Role**: coordinator. Run `aula web` and give its address to the person. The person watches the video in `aula web`, and approves it or asks for changes. A change starts a rewrite (refer to [Rewrites](#rewrites)). The project skill can give a different watch gate. With no person and no gate, the video is done when step 9 is done.

**Render, only when a file is necessary**: run `aula render <project> <file.mp4>`. It writes the MP4 file and its subtitles. The video is done without it.

## Where a finding goes

| Finding | Go to |
| --- | --- |
| Step 5: the narration clock gives a finding, and the words must change | step 3, then step 2 for that paragraph, then step 5 |
| Step 7: the animation is wrong, and the note is correct | step 8 |
| Step 7: the picture needs a new object, or a move must show something else, and the words stay | step 8. The animator changes the note in the same edit. No step 2. |
| Step 7: the note or the words are wrong, or the picture cannot show the mechanism | delete the function, correct the strings (step 3), and do step 2 for that paragraph. An animator does not hide a bad script. |
| A kit component could prevent the defect in all videos | correct the kit first, then step 8 |
| aula could prevent it with a check or a better default | open an issue on aula, then continue with step 8 |
| A polish finding | step 9. It does not block. |

## Loop limits

- **Step 2**: the first round reads the full video. A later round reviews only the paragraphs that step 3 changed. It reads the full output for context, and it gives a finding on other text only when the change made that text wrong. A round fails when a finding repeats a finding of an earlier round. After three rounds that fail, stop. Report the open findings to the person who asked for the video. Do not animate a text that is not approved.
- **Step 7**: when the same blocking finding stays after two rounds of step 8, open the move again: delete its function, write a new note, and go to step 2 for that paragraph. Do not try a third time.

## Rewrites

A rewrite uses the same steps. The size of the change selects the first step.

| Change | Edit | Do again |
| --- | --- | --- |
| The words of a sentence | the `say` string | step 2 for the paragraph; step 5; `check` and `preview <chapter>:<line>`, because the timing moved |
| One animation | the function of one `show` | `check` and `preview <chapter>:<line>`; step 7 for the chapter |
| The picture of one move | delete the function, write a new note | step 2 for the note; steps 6 and 7 for the chapter |
| Move or remove paragraphs | the rows from one `paragraph` to the next | step 2 for the chapter; step 5; step 7 for the moved paragraphs and each later paragraph of the chapter, because the picture state moves with them |
| Move or remove chapters | the `chapters` list | step 2 for the recap and for each sentence that refers to another chapter; step 5 |
| A new script for a chapter | delete each function, then write | from step 2 |
| A new video | a new project | from step 1 |

## How a project adds to this skill

A project writes its own short skill. It says "follow the aula skill", and adds only what is about the project:

- **Where things are**: the project folder, the kit, the project guide.
- **Sources**: what a source is and how a paragraph names it. A path is checked by the sources check, not by the reviewer.
- **Rules**: the project guide adds rules. A rule that replaces a rule of RULES.md names it.
- **Rubric**: extra review items. Each item is blocking or polish.
- **Pipeline**: extra inputs, commands or gates for a step, by the number of the step. The order of the steps does not change.
- **Gates**: what the text gate (step 4) and the watch gate (step 10) are. With no gate, the step continues.

The project's kit can add checks in code: its `paragraph` calls `paragraph(notes, check)` of `@beff/aula-method` with a check that calls `findings(p, chapter, notes)` and adds or removes findings. The method has no settings.

## Set up a workspace

aula needs Node 24 or later and ffmpeg on the `PATH`. On Apple Silicon, the narration also needs [uv](https://docs.astral.sh/uv/) and Python 3.11 or later. aula does not install these tools. Install the packages with the package manager of the workspace, for example `pnpm add @beff/aula @beff/aula-cli @beff/aula-method`.

A workspace has these files:

| File | Contents |
| --- | --- |
| `package.json` | An `aula` field: `{ "entry": "./index.ts", "theme": "./theme.ts" }`. Each value is a module specifier, resolved from the workspace root: a relative path or a package name. |
| `index.ts` | The entry module. Its default export is the list of the projects, in order. Start with `export default []`, so that `aula check` runs. Add each new project to it. |
| `theme.ts` | Exports `theme` (type `m.Theme`): `background`, `heading`, `accent` and `docked` (colours, `"#RRGGBB"`), and `headingSize`, `kickerSize`, `dockedSize` and `numberSize` (text sizes, for example 52, 20, 24 and 16). A project with a kit uses the kit's theme. |
| `projects/<slug>/index.ts` | The project module: `export default defineProject({ title, storyboard, chapters })`. |
| `projects/<slug>/<chapter>.ts` | One chapter module for each chapter: `export default defineChapter({ heading, metaphor, rows })`. |
| `notes/` | The sources, if the project skill gives no other place. |
| `check-sources.ts` | The sources check: each path in a paragraph's `sources` is a file of the workspace. The workspace's `check` script runs it. Refer to [Kits](https://github.com/lucasavila00/aula/blob/main/docs/agents/kits.md#check-the-sources). |

For the setup, read [Getting started](https://github.com/lucasavila00/aula/blob/main/docs/agents/getting-started.md). [Chapters](https://github.com/lucasavila00/aula/blob/main/docs/agents/chapters.md), [API](https://github.com/lucasavila00/aula/blob/main/docs/agents/api.md) and [CLI](https://github.com/lucasavila00/aula/blob/main/docs/agents/cli.md) have the chapter format, the `m` API and the commands.
