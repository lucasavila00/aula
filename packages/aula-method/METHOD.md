# The aula method: the shared steps

The two skills of `@beff/aula-method` use this file. [aula-video-new](skills/aula-video-new/SKILL.md) makes a new video. [aula-video-improve](skills/aula-video-improve/SKILL.md) continues, changes or polishes a video that exists. Each skill gives its step 0 and the order of the steps. This file gives the words, the roles, the effort levels, the commands, steps 1 to 9, the briefs, the loop limits and the rewrites. [RULES.md](RULES.md) has the rules for scripts, storyboards and pictures. [REVIEW.md](REVIEW.md) has the review rubric.

The skills keep no state. `aula check` tells where a video is.

A project uses the skills through its own short skill. The project skill gives its sources, its guide, its kit, its extra rubric items and its gates. Read the project skill first when there is one. Refer to [How a project adds to the skills](#how-a-project-adds-to-the-skills).

## Words

- **Video**: one video, in one folder. Its `index.ts` is the video module (`AulaVideo({ id, title, music, theme, storyboard, lexicon, fonts, draft, chapters })`). `id` is required: lowercase letters and digits, in words joined by one `-`, that names the video in its URL, in `check` and in `--video`. The author owns the stability of the URL: aula never makes, changes or suggests an id, and has no redirect. `title` is a display string only. Its `fonts` are the font files of the video (one TTF or OTF file for each face of a family, or a variable file for its weights); a text names a family in `font`, and `m.Text(…, { font: "Monospace" })` gives monospaced labels. Its `music` is `{ seed: "<the folder name>" }` (aula's music bed) or `false` (no music), and it is required (Scripts 13). Its `lexicon` has the words with one reading in all of the video (Scripts 12). `draft: true` marks a work-in-progress: every command that resolves a root skips it unless `--include-drafts`, and prints `skipping <id> because it is a draft (pass --include-drafts to check it)`. The root is the folder argument; a command reads only its `index.ts`: a video, or a series (`AulaSeries`). Pass `.` for the current folder. `check`, `web` and `site` run on every video; `preview`, `export`, `script` and `timeline` need one video (`--video <id>` on a series); `tokens` takes no folder. The folder also has one chapter module for each chapter, and the notes and pictures of the video. A video imports only the files of its folder and packages.
- **Series**: a group of videos with one voice and one look, `export default AulaSeries({ id, title, videos, recommendedNarrator?, theme?, card?, fonts?, lexicon? })`. A voice id is `<provider>/<voice>`, for example `"aula/aula"` (the default) or `"phonon/maeve"`. It imports each video and each nested series and lists them in `videos`, in order. A video uses its own value of each optional field, else the value of the nearest series above it (a whole value, no merge).
- **Chapter**: one module, `export default AulaChapter({ id, heading, metaphor, camera, rows })`. `camera` is the camera mode: how the picture moves while the chapter plays: a slow pulse with a fixed period (`"push-in"`, `"drift"`, `"breathe"` or `"off"`, Storyboards 8). `rows` returns the rows in time order. `id` is required: lowercase letters and digits, in words joined by one `-`, unique in the video, and not `title`. Commands name a chapter by its id, for example `double-the-side`: the name has no number, so it stays when the order changes. `title` is not a chapter argument. The title card is the first scene of the video. It shows the video title from `AulaVideo({ title })`. It is not a chapter and it has no chapter id. A `check` or `preview` of the whole video includes the title card. The file name of the module is free, and it is not the chapter name.
- **Rows**: ``paragraph`mechanism`({ sources })`` starts a paragraph. ``say`text` `` is the next words of the narration. ``` show`note``25%` ``` is an **open move**: a storyboard note with its timing and no animation. ``` show`note``25%`((s) => { … }) ``` is a move with its animation. Each `show` gives its timing; there is no default. Pick the timing for each move: `` `25%` `` for a quick change and then a hold, `` `100%` `` for a motion that fills the `say`, `` `Ns` `` for a fixed length. Do not copy `` `25%` `` onto every move. The text of a row is on one line, in backticks, with no `${…}`, except `pronounce` in a `say` (below). Each paragraph has a minimum of one `show`. A `say` has a maximum of one `show`, and it can have none: then the picture stays still while it is spoken. A move takes the share of its `say`, or the seconds, that its timing gives (refer to [How long a move takes](https://github.com/lucasavila00/aula/blob/main/docs/agents/chapters.md#how-long-a-move-takes)). A note always says a change; to keep the picture still, write no `show`. ``` embed`note`("clips/demo.mp4") ``` plays a prepared clip (video, or sound with an optional picture) below a `say`, while the narration is silent: use it only for a clip that the person gave you (refer to [Clips between says](https://github.com/lucasavila00/aula/blob/main/docs/agents/chapters.md#clips-between-says)). ``m.Image("pictures/shot.png")`` puts a picture that the person gave you in a scene (PNG, JPEG, WebP, GIF, or an SVG such as a logo, drawn as one picture), as an object that moves and fades (refer to [Images](https://github.com/lucasavila00/aula/blob/main/docs/agents/api.md#images)). A file path starts at the folder of the file that has the call: in a chapter module, at the chapter module (refer to [Files](https://github.com/lucasavila00/aula/blob/main/docs/agents/api.md#files)).
- **Pronunciation**: write each word as it is written on the screen and in the code. The narrator reads technical words, units and symbols with aula's lexicon. When the reading of one word depends on the context (`4 GB` is "gigabytes", `sin` the function is "sine", `read` in the past is "red"), write ``say`… ${pronounce("GB", { aula: { say: "gigabytes" }, phonon: { say: "gigabytes" } })} …` ``: the word times and the script keep the written word, and the narrator says the reading. The title and a heading are plain strings, the usual form; when a word there needs `pronounce`, write the title or the heading as a `say`: ``heading: say`Why ${pronounce("lead", { aula: { say: "led" }, phonon: { say: "led" } })} pipes failed` ``. The cards show the written word. `pronounce` and the lexicon give one reading for each provider of voices: `aula` takes `{ say }` or `{ phonemes: "…" }` (misaki's phonemes in place of words), and `phonon` takes only `{ say }`. Give both: a viewer can pick a voice of each provider. The written part is one word. Use `pronounce` only for a word whose reading changes with the context: a word with one reading in the whole video goes in the video lexicon, `AulaVideo({ lexicon })` (Scripts 12), not in a `pronounce` at each place. Refer to [Narration](https://github.com/lucasavila00/aula/blob/main/docs/agents/narration.md#a-reading-that-depends-on-the-context).
- **Imports**: a chapter module imports `m`, `AulaChapter`, `say`, `show` and, when it needs it, `pronounce` from `@beff/aula`, and `paragraph` from `@beff/aula-method` (or `kit.paragraph` from the project's kit). A project module imports `AulaVideo` from `@beff/aula`, and `theme` and `lexicon` from the project's kit.
- **The paragraph of the method**: ``paragraph`mechanism`({ sources })`` of `@beff/aula-method`, or the `paragraph` of the project's kit, which wraps it. Do not use the core `paragraph()` of `@beff/aula`: it has no checks of the method.
- **Address**: `<chapter file>:<line>`. Each command prints it, and each finding cites it. Lines move when an animator adds functions. When a later step uses an earlier finding, find the row by its quoted text, not by its old line.
- **Clock**: the word times. After its order pass, `check` times the moves on the narrator's clock (`time`, no audio), as `timeline` and `preview` do. `aula web` and `aula export` narrate, and use the real word times. The narrator (aula-voice) gives the same times on both clocks.

## Roles

- The **coordinator** starts the other agents, runs the commands of steps 0 and 9, and runs the gates.
- The **writer** writes the texts: the video module, and in each chapter the `heading`, the `metaphor`, the `camera` and the rows, with no functions.
- One **animator** for each chapter writes the function of each `show` of its chapter, applies the picture findings of its chapter and polishes it (steps 5, 7 and 8).
- A **reviewer** has a new context, edits nothing, and is a new agent in each round. Refer to [REVIEW.md](REVIEW.md).

The coordinator starts each agent with its brief (refer to [Briefs](#briefs)). It does not wait for a group of agents: each chapter goes to its next step when its agent finishes.

The roles are a default. The coordinator can also take the writer and animator roles, and a project can join or split roles. With more than 3 chapters, the coordinator does not animate: it gives each chapter to an animator, and it acts on each report before other work. One rule does not change: a reviewer has a new context and does not edit. If you cannot start other agents, do each role in turn, but start each review with no memory of the work: read only what the reviewer reads.

## Effort

The effort level sets the number of review rounds. Each round starts a new reviewer, so the rounds take most of the time and cost of a video. A round is the same at each level (refer to [REVIEW.md](REVIEW.md)).

| Level | Text review (step 2) | Picture review (step 6) | Polish (step 8) |
| --- | --- | --- | --- |
| `draft` | 1 round. Step 3 fixes the findings, with no new review. | 1 round on each chapter. Step 7 fixes the blocking findings, with no new review. No review of the whole video. | No polish. |
| `normal` (default) | 2 rounds at most. | 2 rounds at most on each chapter, and the review of the whole video. | Only the polish findings of the first round. |
| `full` | 3 failed rounds at most. | 3 rounds at most on each chapter, and the review of the whole video. | Each polish finding. |

The findings of `aula check` and `aula preview` are not review rounds. Fix them at each level. [Loop limits](#loop-limits) tells what to do after the last round.

## The commands

| Command | Use |
| --- | --- |
| `aula check <folder> [<chapter> …] [--include-drafts]` | Every check that draws no frames. After the order pass, when there is no error, it times the moves on the narrator's clock and prints the timing warnings (narration waits, slow moves, long paragraphs and fast chapters), the same as `aula preview`. It prints the findings, then `<name>: N errors, M warnings, T open moves`. With chapters, it prints only the findings of those chapters, and N, M and T count only those chapters. One line `other chapters: N errors, M warnings` gives the count of the findings of the other chapters. Before the last line, it prints a `note:` line for each word of the narration whose reading is not clear (a word that no dictionary has, or a word whose reading the context decides). A note is not a finding. `--json` prints the counts, the findings and the notes as one JSON object. The folder is a video or a series of videos. Pass `.` for the current folder. The command skips drafts unless you pass `--include-drafts`. |
| `aula script <folder> [<chapter> …] [--include-drafts]` | The review script: each chapter with its length, each spoken beat and what is on screen. For people. Needs exactly one video after filtering. |
| `aula timeline <folder> [<chapter> …] [--include-drafts]` | The storyboard header, then each chapter file, metaphor and camera mode, each paragraph with its notes, and each `say` and move, with its line, its second and its note. Needs exactly one video after filtering. |
| `aula preview <folder> <out> [<chapter>[:<line>] …] [--include-drafts]` | It runs `check` first and prints its findings. Then PNG pictures of the frames of the scene, and a warning at each move that the narration waits for 1 second or more: for each chapter a folder with `moves.md` (the full chapter timeline, with the words of each move), one still for each move (its end state, just before the next move), one frame each 0.5 seconds and contact sheets. `<chapter>:<line>` draws only the paragraph that holds that line. Needs exactly one video after filtering. |
| `aula web <folder>` | A local page that plays each video of `<folder>`, in the order of its series, in a browser, with its narration. Pass `.` for the current folder. When a file changes, it builds the video again and replaces the chapters that changed. A move with no animation holds its picture. The person watches the video here. Timing warnings are not printed here: run `aula check` or `aula preview`. |
| `aula export <folder> <file.mp4> [--include-drafts]` | The video as one MP4 file (H.264 and AAC, 1280 × 720, 60 fps) that plays everywhere. It runs `check` first and stops on an error or an open move, then narrates the video. It needs `ffmpeg` on the `PATH`. Needs exactly one video after filtering. Only to give a file to a person. Never to check the work: use the command for the check. |

### What to use for each check

`aula export` is the slowest command: it narrates the whole video, draws each frame at 60 fps and encodes the file. It shows nothing that the commands of this table do not show: `check`, `preview`, `export` and `aula web` draw the same picture, and `export` and `aula web` use the same mixer.

| To check | Use | Not |
| --- | --- | --- |
| errors, open moves, timing warnings | `aula check` | `export` |
| the text and the moves in time order | `aula timeline`, `aula script` | `export` |
| the pictures | `aula preview` (stills, contact sheets, `moves.md`) | `export` |
| the narration and the whole video, with sound | the person, in `aula web` (step 9) | `export` |

Run the commands as `pnpm aula <command>` (or with the package runner of the repository), in the folder of `package.json`. Do not write wait loops around them.

## Step 1: write

**Role**: writer. **Reads**: the subject, the sources, RULES.md, the project guide. **Edits**: the video module and the chapter modules, with no functions.

1. Read the sources. List the claims, numbers and examples that the video can use.
2. Choose the chapters: one idea for each chapter, a first move that shows the central object, a recap last (Scripts 9).
3. Write the video module: the `title`, the `music` (`{ seed: "<the folder name>" }`, or `false` only when the request asks for no music: Scripts 13), the `storyboard` header (the recurring objects, symbols and colours, and what the sizes mean) and the `chapters` in order.
4. For each chapter, write the `heading`, the `metaphor`, the `camera` (Storyboards 8: choose it from the picture of the metaphor, and mix the modes from chapter to chapter) and the rows: ``paragraph`mechanism`({ sources })``, ``say`text` `` and ``` show`note``25%` ```. Write the `say` rows and the notes together (Scripts 6), for the ear (Scripts 5 and 14): active sentences of one breath, one idea each, with the key word last. Write each paragraph as 2 to 4 sentences, one mechanism, then a pause (Scripts 8). Pick the timing of each `show` for that move: `` `25%` `` for a quick change and then a hold, `` `100%` `` for a motion that fills the `say`, `` `Ns` `` for a fixed length. Do not copy `` `25%` `` onto every move. Refer to [How long a move takes](https://github.com/lucasavila00/aula/blob/main/docs/agents/chapters.md#how-long-a-move-takes).
5. Run `aula check <video>`. It also checks that each path in `sources` is a file. Fix each finding. A long-paragraph warning (`this paragraph speaks 66 words (19 s) with no pause`) is polish: split the paragraph into paragraphs of 2 to 4 sentences, one idea each, so that the viewer gets a pause after each idea. A fast-chapter warning (`this chapter speaks 196 words a minute (204 words in 62 s)`) is polish: cut words, not pauses. Remove words, or split a long paragraph. Refer to Scripts 8.

**Exit**: no findings. Then step 2.

## Step 2: review the text

**Role**: a new reviewer. **Reads**: `aula timeline <video>` (the rows, the notes and the sources of each paragraph) against REVIEW.md and RULES.md. It does not open the chapter modules. **Edits**: nothing.

The coordinator starts the reviewer with the [first-round brief](#briefs). The [Effort](#effort) level gives the number of rounds.

Follow [The text review](REVIEW.md#the-text-review). **Exit**: `PASS`, or findings. With findings, go to step 3.

## Step 3: apply the text findings

**Role**: writer. **Reads**: the findings. **Edits**: the texts that the findings cite. Run `aula check <video>`. Before the next round, read the items of [The text review](REVIEW.md#the-text-review) for each paragraph that you changed, and fix what they find. **Exit**: no findings. Then step 2 again, with a new reviewer and the [later-round brief](#briefs), for the changed paragraphs only, if the [Effort](#effort) level has a round left. If not, go to step 4.

## Step 4: text gate

**Role**: coordinator. The person approves the text, if the project skill gives a text gate. With no gate, continue. The coordinator gives the person `aula script <video>` (or its file) with the `aula web` link. The person listens to the script in `aula web`: it plays the video with its narration, and each move with no animation holds its picture.

## Step 5: animate

**Role**: one animator for each chapter, in parallel. A chapter starts when the text review gives no finding on it, also when other chapters are still in step 3. Do not animate a paragraph before its text passes: a finding on it deletes the functions. **Reads**: this step, its chapter module, `aula timeline <video> <chapter>`, the storyboard header, RULES.md (Pictures), the project guide and the kit, the timing rules ([Timing on spoken words](https://github.com/lucasavila00/aula/blob/main/docs/agents/chapters.md#timing-on-spoken-words), [How long a move takes](https://github.com/lucasavila00/aula/blob/main/docs/agents/chapters.md#how-long-a-move-takes) and [Run times](https://github.com/lucasavila00/aula/blob/main/docs/agents/api.md#run-times)), and the type declarations of `@beff/aula`. `grep` the file `node_modules/@beff/aula/dist/index.d.ts` of the repository for the names and signatures. It has all of the API: the mobjects, the animations and the scene `s`. The block `declare namespace m` at the end of the file lists the names of `m`. When `node_modules/@beff/aula` is a link to a source checkout of aula, that has no `dist/` folder: `grep` `packages/aula-core/src/engine.ts` (the mobjects, the animations and the scene) and `packages/aula-core/src/manim.ts` (the names of `m`) of the checkout. Do not read all of the Chapters and API pages. **Edits**: the function of each open move of its chapter, and the rows that the writer sends (refer to [Rewrites](#rewrites)). The animator owns its chapter module until it reports.

Before the animators start, the coordinator makes one kit function for each recurring object of the storyboard header. No animator starts before each of these functions exists. Each chapter, and the recap, draws the object with that function, so that it looks the same in each chapter (Storyboards 5). An animator does not draw a recurring object again in its own way.

1. Give each ``` show`note``25%` ``` its function: ``` show`note``25%`((s) => { … }) ```. The function makes the picture that the note says, and nothing more.
2. The frame is approximately 14.2 units wide and 8 units high, with the origin at the center. The chapter heading docks at the top left: keep the picture below it. Keep the content in the safe area (Pictures 11): x from −6.83 to 6.83 and y from −3.84 to 3.84, and 0.15 units clear of the docked heading. The stills of `preview` draw its edge. Objects for the whole chapter go before the `return [` of `rows`. An object that one move makes and a later move uses is a `let` before `return [`.
3. The timing after the note gives the length of the move: a share of its `say` (`` `25%` ``) or seconds (`` `3s` ``). The timing gives the length of the move. Write the plays as in Manim: a `runTime` or the seconds of a wait make a part longer or shorter than the other parts, and do not change the length of the move. To start a move on a later word, split its `say` at that word into two adjacent `say` rows. Change the share when the motion is too fast or too slow on the motion sheets. Use seconds only when a share does not fit. Do not change the words or the notes. If a note cannot be drawn, stop and report it (refer to [Where a finding goes](#where-a-finding-goes)).
4. Run `tsc --noEmit` and fix each error. `tsc` finds a name that `m` or a mobject does not have. `aula check` gives only `… is not a function` for it.
5. Run `aula preview <video> <folder> <chapter>:<line>` for one paragraph, or `<chapter>` for the chapter. `preview` runs `check` first and prints its findings: do not run `aula check` before it. Fix each finding. It prints only the findings of your chapter, and its line gives the open moves of your chapter only. A narration-wait warning (`the narration waits 2.1 s for this move`) is polish: give the move fewer parts or a smaller share. A slow-move warning (`this move runs 4.5 s, 4.5 times its 1.0 s in Manim: it moves slowly`) is polish: give the move a smaller share. A safe-area warning (`out of the safe area: "label"`) is a finding: move the object into the safe area (Pictures 11). Do not change the `camera` for it: the mode does not change the check. When only more words in its `say` fix it, report it: do not change the words. A long-paragraph or a fast-chapter warning is the writer's polish: report it, and do not change the words. Look at the stills and the contact sheets yourself before you report. As Manim's `construct()`, the function of a move runs one time for each drawing. An updater with `dt` runs on the real clock: after the first part of a move, the move does not read or change its object, while any `ValueTracker` that the move animates is replayed frame by frame for real-clock updaters (refer to [Updaters in a move](https://github.com/lucasavila00/aula/blob/main/docs/agents/chapters.md#updaters-in-a-move)). Use a real-clock `dt` updater on pooled objects for continuous ambient motion (such as a flowing stream), with `ValueTracker`s for rate, density, or fade, so it keeps flowing through holds and `say` rows with no `show` without changing move timings to `100%`; fade or drain it to `0` and call `s.remove` when it ends so no dots remain mid-transit.

**Exit**: no open move and no findings in the chapter, other than the narration waits that it reported, and the animator looked at its sheets. Then step 6 for that chapter, also when other animators did not finish.

## Step 6: review the pictures

**Role**: a new reviewer for each chapter, as soon as its animator finishes. Run `aula preview <video> <folder> <chapter>`. **Reads**: the contact sheets first, with no narration, then `moves.md` (the line, second, words and note of each move), RULES.md and REVIEW.md. **Edits**: nothing.

The [Effort](#effort) level gives the number of rounds on each chapter, and if the whole video gets a review.

Follow [The picture review](REVIEW.md#the-picture-review). **Exit**: the written sound-off sentences and no blocking finding (`PASS`). Each finding is blocking or polish. A finding that adds an object or changes what a move shows is blocking, also when it is small. A report that only says that the reviewer looked at the sheets is not a pass. With blocking findings, go to step 7. Then go to step 8 for that chapter.

When each chapter ended this step, and the level has a review of the whole video, one more new reviewer reviews the whole video, only for what crosses chapters (refer to [The picture review](REVIEW.md#the-picture-review)). It reads the last preview folder of each chapter. Do not make a new preview of the whole video. Polish does not wait for it. A blocking finding goes to step 7 for its chapter, and a polish finding to step 8 for its chapter.

## Step 7: apply the picture findings

**Role**: the animator of the chapter. As in step 5. A finding names one move, but its rule applies to the full chapter: find each move of the chapter that breaks the same rule, and fix it in the same edit. When a finding adds an object or changes what a move shows, change the note of that move in the same edit, so that the note says what the picture shows. Do not change the narration. When no word of the narration changes, step 2 does not run again. **Exit**: step 6 again, for the changed chapters only, with the [later-round brief](#briefs), if the [Effort](#effort) level has a round left. If not, step 8.

## Step 8: polish

**Role**: the animator of the chapter, as soon as the review of its chapter ends, one round. The [Effort](#effort) level gives the polish findings that it gets: with `draft`, skip this step. **Reads**: the polish findings, and the stills and motion sheets of its chapter (`aula preview <video> <folder> <chapter>`). **Edits**: the functions of its chapter.

The animator fixes only the polish findings that it gets: small, local defects, for example motion timing, leftovers, overlaps, a label that does not fit. It adds no object and does not change what a move shows. It adds no ideas. It does not change the narration, the notes, other chapters or the kit. It reports a problem that needs a larger change, and does not fix it. Then it runs one preview of its chapter and looks at the new sheets, because the checks do not find each collision. Polish needs no new review. **Exit**: each polish finding is fixed or reported, and `aula preview` of the chapter has no findings, other than the narration waits that it reported.

## Step 9: watch

**Role**: coordinator. Run `aula web <parent>` and give its address to the person. The person watches the video in `aula web`, and approves it or asks for changes. A change starts a rewrite (refer to [Rewrites](#rewrites)). The project skill can give a different watch gate. With no person and no gate, the video is done when step 8 is done, or skipped.

**Share, only when the person asks**: after the person approved the video in `aula web`, run `aula export <video> <file.mp4>` and give the MP4 file to the person. It plays in browsers, chat apps and video players. Do not use `export` to check the video: step 9 is the check of the narration and the whole video.

## Briefs

Copy the brief of the role. Name each file of the method with its path: in a project, METHOD.md, RULES.md and REVIEW.md are in `node_modules/@beff/aula-method/`. Put the names in place of `<video>`, `<chapter>`, `<file>` (the chapter module) and `<folder>`, and the other text in `<…>`. When there is a project skill, add its guide, its kit and its extra rubric items. Start each brief with "The effort level is `<level>`." In the last round of the level, add "No review follows this round." to the brief of the writer (step 3) or the animator (step 7). Do not tell a reviewer what to find.

**Text reviewer, first round** (step 2):

> You review the text of the aula video `<video>`. You edit nothing. Read REVIEW.md, RULES.md and the sources in `<sources>`. The last line of `aula check <video>` is: `<line>`. Run `aula timeline <video>`. Do not open the chapter modules. Follow "The text review" of REVIEW.md. Give `PASS`, or the findings. If aula is wrong, follow "When aula is wrong" in METHOD.md and say so in your report.

**Text reviewer, later round** (step 2 again):

> You review the changes to the text of the aula video `<video>`. You edit nothing. Read REVIEW.md, RULES.md and the sources of the changed paragraphs: `<sources>`. The changed paragraphs are: `<address and first words of each>`. The findings of the earlier round are: `<findings>`. Run `aula timeline <video> <chapter> ...` for the chapters that changed, and read only the changed paragraphs. Do not open the chapter modules. Follow "The text review" of REVIEW.md for a later round. Give `PASS`, or the findings. If aula is wrong, follow "When aula is wrong" in METHOD.md and say so in your report.

**Animator** (step 5):

> You animate chapter `<chapter>` of the aula video `<video>`, in `<file>`. Read step 5 of METHOD.md and only what it lists, then do step 5. For names and signatures, `grep` the type declarations in `node_modules/@beff/aula/dist/index.d.ts` (step 5 tells where the names are). Draw the recurring objects with their kit functions: `<functions>`. Edit only the functions of the open moves in `<file>`, and insert word for word the rows that the writer sends you. Preview into `<folder>`. `preview` runs `check`: do not run `aula check` before it. Report when the preview has no findings and you looked at the sheets. If aula is wrong, follow "When aula is wrong" in METHOD.md and say so in your report.

**Picture reviewer** (step 6):

> You review the pictures of chapter `<chapter>` of the aula video `<video>`. You edit nothing. Read REVIEW.md and RULES.md. Run `aula preview <video> <folder> <chapter>`. Look at its contact sheets first, with no narration. Write three sentences or fewer about what the chapter shows with the sound off. Then read `moves.md`. Do not open the chapter modules. Follow "The picture review" of REVIEW.md. Give `PASS` with the sound-off sentences, or `FAIL` with the sound-off sentences and the findings, each blocking or polish. List each polish defect that is cheap to fix, as a polish finding. A report that only says that you looked at the sheets is not a pass. If aula is wrong, follow "When aula is wrong" in METHOD.md and say so in your report.

**Picture reviewer, later round** (step 6 again): the same brief, and add: "The blocking findings of the earlier round are: `<findings>`. Write the sound-off sentences again. Say for each earlier finding if it is fixed."

For the review of the whole video, use the same brief with "the whole video" in place of the chapter, and `aula timeline <video>`. In place of `aula preview`, give the last preview folder of each chapter: `<folders>`. It follows "The whole video" in REVIEW.md.

**Animator, findings** (step 7):

> You apply the picture findings of chapter `<chapter>` of the aula video `<video>`, in `<file>`. Read step 7 of METHOD.md and do it. The blocking findings are: `<findings>`. Do only these, but apply the rule of each finding to each move of the chapter. Polish findings wait for step 8. Change the note of each move whose picture changes, in the same edit. Do not change the words of a `say`. Edit only `<file>`. Preview into `<folder>` and look at the sheets. `preview` runs `check`: do not run `aula check` before it. Report when the preview has no findings. If aula is wrong, follow "When aula is wrong" in METHOD.md and say so in your report.

**Animator, polish** (step 8, to the same animator):

> The review of chapter `<chapter>` ended. Read step 8 of METHOD.md and do it. The polish findings are: `<findings>`. Fix only these, in the functions of `<file>`. Report a problem that needs a larger change, and do not fix it. Then run one `aula preview <video> <folder> <chapter>` and look at the stills and the motion sheets. Report when the preview has no findings. If aula is wrong, follow "When aula is wrong" in METHOD.md and say so in your report.

## Where a finding goes

| Finding | Go to |
| --- | --- |
| Step 6: the animation is wrong, and the note is correct | step 7 |
| Step 6: the picture needs a new object, or a move must show something else, and the words stay | step 7. The animator changes the note in the same edit. No step 2. |
| Step 6: the note or the words are wrong, or the picture cannot show the mechanism | delete the function, correct the texts (step 3), and do step 2 for that paragraph. An animator does not hide a bad script. |
| A kit component could prevent the defect in all videos | correct the kit first, then step 7 |
| aula could prevent it with a check or a better default | report it on aula (refer to [When aula is wrong](#when-aula-is-wrong)), then continue with step 7 |
| A polish finding | step 8. It does not block. |

## When aula is wrong

aula can be wrong: an engine bug, a crash, a doc that names a file or an option that does not exist, or a missing feature that forces a workaround. Report it on GitHub, so that it gets fixed:

1. Make sure that the problem is in aula, not in the project. Read the error. Run `aula check <video>`.
2. Search the open issues for the same problem: `gh issue list -R lucasavila00/aula --search "<words>"`. When an issue has it, do not file a new one. Use its number in step 5.
3. Write the report in the form below.
4. Show the report to the person, and ask before you file it: the repository is public. With a yes, file it with `gh issue create -R lucasavila00/aula --title "<title>" --body "<report>"`. When `gh` is not available, give the person the text and the link https://github.com/lucasavila00/aula/issues/new.
5. Continue the work with a workaround. Put a code comment at the workaround that names the issue, for example `// Workaround for lucasavila00/aula#123: <what it does>`.

An agent that another agent started does not ask the person and does not file. It writes the report in its own report. The coordinator searches, asks and files.

**The form of a report**:

- **Title**: what is wrong, in one line.
- **Version**: the version of the aula packages (the three packages have one version: `pnpm list @beff/aula-cli`, or `npm ls @beff/aula-cli`), the OS, and the browser for a problem of the player.
- **What I ran**: the command, or the smallest chapter code that shows the problem.
- **What happened**: the error text, or what was wrong on the screen or in the sound.
- **Expected**: what aula must do.
- **Workaround**: what you did in its place, if anything.

**No private content.** The report has no text, names, logos or files of the person's project, unless the person says yes. Make the smallest example, with neutral content.

## Loop limits

The [Effort](#effort) table gives the number of rounds.

- **Step 2**: the first round reads the full video. A later round reviews only the paragraphs that step 3 changed (refer to [The text review](REVIEW.md#the-text-review)). With `draft` and `normal`, step 3 applies the findings of the last round, and no review follows. With `full`, a round fails when a finding repeats a finding of an earlier round. After three rounds that fail, stop. Report the open findings to the person who asked for the video. Do not animate a text that is not approved.
- **Step 6**: with `draft` and `normal`, step 7 applies the blocking findings of the last round on a chapter, and no review follows. With `full`, when the same blocking finding stays after two rounds of step 7, open the move again: delete its function, write a new note, and go to step 2 for that paragraph. Do not try a third time. After three rounds of step 6 on a chapter, the coordinator stops and gives the open findings to the person who asked for the video. A round that writes the sound-off sentences, checks the fixes and finds no new blocking finding is a pass.
- **Open findings**: a finding that step 3 or step 7 did not fix, and a polish finding that step 8 did not get, are open. The coordinator gives the open findings to the person with the video. It does not hide them.

## Rewrites

A rewrite uses the same steps. The size of the change selects the first step.

| Change | Edit | Do again |
| --- | --- | --- |
| A text change during step 5 | the writer sends the new rows to the animator of the chapter. The animator inserts them word for word, with no function | step 2 for that paragraph only; then the animator animates it (step 5) |
| The words of a sentence | the `say` text | step 2 for the paragraph; `preview <chapter>:<line>`, because the timing moved |
| Many spoken lines after the pictures exist | the `say` texts | step 2 for each changed paragraph; then step 6 for the chapter. A clean `aula check` is not enough |
| The narrator reads one word wrong in its context | wrap the word in `pronounce` in its `say`, or make the title or the heading a `say` with `pronounce` (refer to Pronunciation above) | `preview <chapter>:<line>`, because the timing moved |
| One animation | the function of one `show` | `preview <chapter>:<line>`; step 6 for the chapter |
| The picture of one move | delete the function, write a new note | step 2 for the note; steps 5 and 6 for the chapter |
| Move or remove paragraphs | the rows from one `paragraph` to the next | step 2 for the chapter; step 6 for the moved paragraphs and each later paragraph of the chapter, because the picture state moves with them |
| Move or remove chapters | the `chapters` list | step 2 for the recap and for each sentence that refers to another chapter |
| A new script for a chapter | delete each function, then write | from step 2 |
| A new video | a new video folder | from step 1, with aula-video-new |

## How a project adds to the skills

A project writes its own short skill. It names the skill that it wraps: "follow the skill `aula-video-new`" (`node_modules/@beff/aula-method/skills/aula-video-new/SKILL.md`), or `aula-video-improve`. A project skill for both jobs names both skills, and says which request goes to which skill. It adds only what is about the project:

- **Where things are**: the folders of the videos, the kit, the project guide.
- **Sources**: what a source is and how a paragraph names it. `aula check` checks that a path is a file, not the reviewer.
- **Rules**: the project guide adds rules. A rule that replaces a rule of RULES.md names it.
- **Rubric**: extra review items. Each item is blocking or polish.
- **Pipeline**: extra inputs, commands or gates for a step, by the number of the step. The order of the steps does not change.
- **Gates**: what the text gate (step 4) and the watch gate (step 9) are. With no gate, the step continues.

The project's kit can add checks in code: its `paragraph` calls ``paragraph`…`(notes, check)`` of `@beff/aula-method` with a check that calls `findings(p, chapter, notes)` and adds or removes findings. These checks have no settings.

## Set up a repository

aula needs Node 24 or later. The narration (aula-voice) needs no other tool. aula does not install Node. Install the packages with the package manager of the repository, for example `pnpm add @beff/aula @beff/aula-cli @beff/aula-method` and `pnpm add -D typescript @types/node`.

The skills are the folders `skills/aula-video-new/` and `skills/aula-video-improve/` of `@beff/aula-method`. To let the agent find them, link each folder into the skills folder of the agent, for example `ln -s ../../node_modules/@beff/aula-method/skills/aula-video-new .claude/skills/aula-video-new`. A skill reads METHOD.md, RULES.md and REVIEW.md from the package, so keep the folders in the package: a link, not a copy.

A repository has these files:

| File | Contents |
| --- | --- |
| `package.json` | The dependencies: the aula packages and the kit. It has no aula configuration. |
| `tsconfig.json` | `{ "compilerOptions": { "module": "nodenext", "target": "es2024", "strict": true, "noEmit": true, "allowImportingTsExtensions": true, "types": ["node"] } }`. Relative imports end in `.ts`. |
| The kit | A package that exports `theme` (type `m.Theme`): `background`, `heading`, `accent` and `docked` (colours, `"#RRGGBB"`), and `headingSize`, `kickerSize`, `dockedSize` and `numberSize` (text sizes, for example 52, 20, 24 and 16), and optional `headingFont`, `bodyFont` and `monoFont`: the default font of the heading role (the cards and the docked heading), the body role (every other text, the text parts of `m.Tex` too) and the mono role (`m.Code`), each a family of `AulaVideo({ fonts })`, with `headingWeight`, `bodyWeight` and `monoWeight` (700, 400 and 400 by default). It also has the parts that two or more videos use. It ships its own files, such as a logo and its font files, and names each with `asset("./brand/logo.svg")`: the path starts at the kit file. Refer to [Kits](https://github.com/lucasavila00/aula/blob/main/docs/agents/kits.md). |
| `<slug>/index.ts` | The video module of the video folder `<slug>/`: `export default AulaVideo({ id: "<slug>", title, theme, storyboard, chapters })`, with `theme` from the kit. The `id` is the video's name, not the folder name. |
| `index.ts` | In a set of videos (a course): the series, `export default AulaSeries({ id, title, videos })`. It imports each video (and each nested series, a section with a heading) and lists it in `videos`: the order of `videos` is the order of the list. A new video of a set is a new line in `videos`. The web app numbers the videos: do not write a number in the `title`. Refer to [The order of the videos](https://github.com/lucasavila00/aula/blob/main/docs/agents/web.md#the-order-of-the-videos). |
| `<slug>/<chapter>.ts` | One chapter module for each chapter: `export default AulaChapter({ id, heading, metaphor, camera, rows })`. |
| `notes/` | The sources, if the project skill gives no other place. |

For the setup, read [Getting started](https://github.com/lucasavila00/aula/blob/main/docs/agents/getting-started.md). [Chapters](https://github.com/lucasavila00/aula/blob/main/docs/agents/chapters.md), [API](https://github.com/lucasavila00/aula/blob/main/docs/agents/api.md) and [CLI](https://github.com/lucasavila00/aula/blob/main/docs/agents/cli.md) have the chapter format, the `m` API and the commands.
