# The aula method: the shared steps

The four skills of `@beff/aula-method` use this file. [aula-video-research](skills/aula-video-research/SKILL.md) finds and saves the sources for a video. [aula-video-new](skills/aula-video-new/SKILL.md) makes a new video. [aula-video-edit](skills/aula-video-edit/SKILL.md) makes the changes that the person asks for in a video that exists. [aula-video-polish](skills/aula-video-polish/SKILL.md) raises the quality of a video that exists, with no specific request. Each skill gives its step 0 and the order of the steps. This file gives the words, the roles, the effort levels, the commands, steps 1 to 9, the briefs, the loop limits and the rewrites. [RULES.md](RULES.md) has the rules for scripts, storyboards and pictures. [REVIEW.md](REVIEW.md) has the review rubric.

The skills keep no state. `aula check` tells where a video is.

A project uses the skills through its own short skill. Read the project skill first when there is one. Refer to [How a project adds to the skills](#how-a-project-adds-to-the-skills).

## Words

The docs give the full format: [Chapters](https://github.com/lucasavila00/aula/blob/main/docs/agents/chapters.md), [API](https://github.com/lucasavila00/aula/blob/main/docs/agents/api.md) and [CLI](https://github.com/lucasavila00/aula/blob/main/docs/agents/cli.md).

- **Video**: one folder. Its `index.ts` is the video module, `AulaVideo({ id, title, music, theme, storyboard, draft, chapters })` (refer to [The video](https://github.com/lucasavila00/aula/blob/main/docs/agents/api.md#the-video-aulavideo)). `id` names the video in its URL and in the commands. `music` is required (Scripts 13). `lexicon` has the words with one reading in all of the video (Scripts 12). `draft: true` marks a video that is not complete. The folder also has one chapter module for each chapter, and the notes and pictures of the video. A video imports only the files of its folder and packages.
- **Series**: a group of videos with one voice and one look, `AulaSeries({ id, title, videos, … })`. A video takes each optional field that it does not give from the nearest series above it (refer to [A series](https://github.com/lucasavila00/aula/blob/main/docs/agents/api.md#a-series-aulaseries)).
- **Root**: the folder argument of a command, a video or a series. A command reads only its `index.ts`. Pass `.` for the current folder. Each command skips a draft unless you pass `--include-drafts`. `check`, `web` and `site` run on every video. `preview`, `export` and `timeline` need one video (`--video <id>` on a series). Refer to [Arguments](https://github.com/lucasavila00/aula/blob/main/docs/agents/cli.md#arguments).
- **Chapter**: one module, `export default AulaChapter({ id, heading, metaphor, camera, rows })` (refer to [The chapter module](https://github.com/lucasavila00/aula/blob/main/docs/agents/chapters.md#the-chapter-module)). `id` is the name of the chapter in the commands, for example `double-the-side`: lowercase words joined by `-`, unique in the video. `camera` is the camera mode (Storyboards 8). `rows` returns the rows in time order. The title card is the first scene of the video: it is not a chapter, and `check` and `preview` of the whole video include it.
- **Rows**: ``paragraph`mechanism`({ sources })`` starts a paragraph. ``say`text` `` is the next words of the narration. ``` show`note``25%` ``` is an **open move**: a storyboard note with its timing and no animation. ``` show`note``25%`((s) => { … }) ``` is a move with its animation. Each `show` gives its timing (Scripts 8). The text of a row is on one line, in backticks, with no `${…}`, except `pronounce` in a `say` (Scripts 12). Each paragraph has a minimum of one `show`, and a `say` a maximum of one (Storyboards 2). A file that the person gave you is an import at the top of the module: `import shot from "./pictures/shot.png"`, and the path starts at the folder of the module (refer to [Files](https://github.com/lucasavila00/aula/blob/main/docs/agents/api.md#files)). ``` embed`note`(demo) ``` plays a clip (refer to [Clips between says](https://github.com/lucasavila00/aula/blob/main/docs/agents/chapters.md#clips-between-says)). `m.Image(shot)` draws a picture (refer to [Images](https://github.com/lucasavila00/aula/blob/main/docs/agents/api.md#images)).
- **Pronunciation**: write each word as the screen and the code show it. A word that the narrator reads badly goes in the video lexicon (`theme.narration.lexicon`) or in a `pronounce` (Scripts 12).
- **Imports**: a chapter module imports `m`, `AulaChapter`, `say`, `show` and, when it needs it, `pronounce` from `@beff/aula`, and `paragraph` from `@beff/aula-method` (or `kit.paragraph` from the project's kit). A project module imports `AulaVideo` from `@beff/aula`, and `theme` and `lexicon` from the project's kit.
- **The paragraph of the method**: ``paragraph`mechanism`({ sources })`` of `@beff/aula-method`, or the `paragraph` of the project's kit, which wraps it. Do not use the core `paragraph()` of `@beff/aula`: it has no checks of the method.
- **Address**: `<chapter file>:<line>`. Each command prints it, and each finding cites it. Lines move when an animator adds functions. When a later step uses an earlier finding, find the row by its quoted text, not by its old line.
- **Clock**: the word times. `check`, `timeline` and `preview` time the moves on the narrator's clock, with no audio. `aula web` and `aula export` narrate. The narrator (aula-voice) gives the same times on both.

## Roles

- The **coordinator** starts the other agents, each with a [brief](#briefs), runs the commands of steps 0 and 9, and runs the gates.
- The **writer** writes the texts: the video module, and in each chapter the `heading`, the `metaphor`, the `camera` and the rows, with no functions.
- An **animator** writes the function of each `show` of a chapter, and applies the picture findings of that chapter (steps 5 and 7).
- A **reviewer** is a new agent in each round, and edits nothing. Refer to [The reviewer](REVIEW.md#the-reviewer).

**Who does what.** The coordinator decides how to give the work to agents. The rule is the context: an agent that animates a chapter must hold in its context the chapter module, the `aula timeline` output of the chapter and each contact sheet that it opens (refer to [What costs context](#what-costs-context)). When the chapters do not fit in one context, give each chapter its own animator. Chapters in parallel also save time. The coordinator can also take the writer and animator roles, and a project can join or split roles. It does not wait for a group of agents: each chapter goes to its next step when its agent finishes, and the coordinator acts on each report before other work.

The rule of the reviewer does not change: one new reviewer for each chapter, because it has no memory of the work and has room for each sheet of its chapter. If you cannot start other agents, do each role in turn, but start each review with no memory of the work: read only what the reviewer reads.

## Effort

The effort level sets the number of review rounds. Each round starts a new reviewer, so the rounds take most of the time and cost of a video. A round is the same at each level. After the last round, step 3 or step 7 applies its findings, and no review follows.

- A level sets the review rounds, the review of the whole video and the polish fixes. Nothing more.
- These are the same at each level: the research (when there is one), step 1, each rule of RULES.md (Scripts 2 to 4 included), and one text review of the full video against the sources. `thorough` only adds rounds after it. No level has less.
- A `fast` video has the same claims and the same sources as a `thorough` video. It has fewer picture reviews, and its open polish findings are listed for the person.
- A level never makes the research smaller or larger. A person who wants less content names a smaller subject or gives the sources.
- The research skill and the writer of step 1 do the same work at each level. The brief of a research gives no level.

| Level | Text review (step 2) | Picture review (step 6) | Polish findings (step 7) |
| --- | --- | --- | --- |
| `fast` | 1 round. | 1 round on each chapter. No review of the whole video. | Not fixed. |
| `standard` (default) | 1 round. | 1 round on each chapter, then the review of the whole video. | Fixed with the blocking findings. |
| `thorough` | 3 failed rounds at most. | 3 rounds at most on each chapter, then the review of the whole video. | Fixed with the blocking findings. |

[Loop limits](#loop-limits) tells what to do after the last round. The warnings of `aula check` are not review rounds (refer to [The warnings](#the-warnings)).

## The commands

The skill uses four commands, each with one job.

| Command | Job |
| --- | --- |
| `aula timeline` | **The view of the agent**: read the video here. The storyboard header, each chapter file, metaphor and camera mode, each paragraph with its notes, each `say` and move with its line, its second and its note, the findings (with the [warnings](#the-warnings)) and the notes under their rows, the pace, and the count line `<name>: N errors, M warnings, T open moves`. `<chapter>:<line>` prints only the paragraph that holds that line. |
| `aula check` | **The gate**: the same findings as `timeline`, with no rows, then the same count line. It runs on every video of the folder: use it for "is it clean?" and in CI. With chapters, it prints only the findings of those chapters, and the count line counts only those chapters: one line `other chapters: N errors, M warnings` counts the others. A `note:` line names a word whose reading is not clear: a note is not a finding. `--json` prints it all as one JSON object. |
| `aula preview` | **The pictures**, for the image tool: for each chapter, a folder with one still for each move (its end state, just before the next move, named by its line: `stills/L0131.png`), one frame each 0.5 seconds and contact sheets. `<chapter>:<line>` draws only the paragraph that holds that line. An error stops it. It prints the paths of the sheets and the count line, not the findings. |
| `aula web` | **For the person only**: a local page that plays each video of `<folder>`, in the order of its series, with its narration. The person watches and listens here. When a file changes, it builds the video again and replaces the chapters that changed. A move with no animation holds its picture. It prints no findings. The agent gives the person its address, and does not use it to check. |

`aula export` writes the video as one MP4 file (H.264 and AAC, 1280 × 720, 60 fps) that plays everywhere. Use it only to give a file to a person (refer to [What to use for each check](#what-to-use-for-each-check)). It runs `check` first and stops on an error or an open move, then narrates the video. It needs `ffmpeg` on the `PATH`.

The arguments and the options of each command are in [CLI](https://github.com/lucasavila00/aula/blob/main/docs/agents/cli.md#commands), and `aula <command> --help` prints them. Run the commands as `pnpm aula <command>` (or with the package runner of the repository), in the folder of `package.json`. Do not write wait loops around them.

### What to use for each check

| To check | Use |
| --- | --- |
| the text, the moves in time order, and each finding at its row | `aula timeline` |
| is it clean? (errors, open moves, timing warnings) | `aula check` |
| the pictures | `aula preview` (stills, motion stills, contact sheets) |
| the narration and the whole video, with sound | the person, in `aula web` (step 9) |

Keep the two audiences apart. The agent reads `timeline` and opens the `preview` pictures. The person watches and listens in `aula web`. Do not give the person `timeline` output. Do not use `aula web` to check the work.

Never use `aula export` to check. It is the slowest command: it narrates the whole video, draws each frame at 60 fps and encodes the file. It shows nothing that the commands of this table do not show: `check`, `preview`, `export` and `aula web` draw the same picture, and `export` and `aula web` use the same mixer.

### What costs context

`check`, `timeline` and `preview` are fast and do not narrate. Do not ration them: run `aula preview` after each change, as often as it helps.

The only cost is what an agent reads into its context: each picture that it opens and each long command output. `aula preview` writes one motion sheet for each 8 seconds of a chapter (16 frames, one each 0.5 s) and one still sheet for each 9 moves: about 10 sheets for each minute of a chapter. A video of 5 to 9 chapters has 50 to 90 sheets, too many for one context. So plan the reading, not the commands:

- After each preview, open the still sheets of the chapter.
- Open the motion sheets of the moves that you changed.
- Open a single frame at full size only when a sheet is too small to read.
- Give a command the chapter or the `<chapter>:<line>` that you work on, so that its output stays short.

### The warnings

When the order pass has no error, `aula timeline` times the moves on the narrator's clock and prints these warnings, each one under its row (`aula check` prints the same warnings). These rules passed when the count line has no warnings. They are not review findings: the writer and the animator fix them in their own steps, at each effort level. Refer to [How long a move takes](https://github.com/lucasavila00/aula/blob/main/docs/agents/chapters.md#how-long-a-move-takes).

| Warning | Who | Fix |
| --- | --- | --- |
| Long paragraph: `this paragraph speaks 66 words (19 s) with no pause` | writer | Split the paragraph into paragraphs of 2 to 4 sentences, one idea each (Scripts 8). |
| Fast chapter: `this chapter speaks 196 words a minute (204 words in 62 s)` | writer | Cut words, not pauses: remove words, or split a long paragraph (Scripts 8). |
| Narration wait: `the narration waits 2.1 s for this move` | animator | Give the move fewer parts or a smaller share. When only more words in its `say` fix it, report it to the writer. |
| Slow move: `this move runs 4.5 s, 4.5 times its 1.0 s in Manim: it moves slowly` | animator | Give the move a smaller share. |
| Safe area: `out of the safe area: "label"` | animator | Move the object into the safe area (Pictures 11). The camera mode does not change this check. |

An animator does not change the words: it reports a warning that only the writer can fix. A narration wait that the animator reported does not stop its step.

## The steps

Each step gives its role, its goal, the reason and its exit. The exit is the result of tool calls that the coordinator can check: the count line of `aula check` or `aula timeline`, the output of `aula preview`, a verdict, and one line for each contact sheet that the agent opened. Do the steps in their order only where the order is given.

## Step 1: write

**Role**: writer. **Edits**: the video module and the chapter modules, with no functions. **Goal**: a script and a storyboard that the sources support, for the ear, that obey RULES.md and the project guide.

1. Read the sources. List the claims, numbers and examples that the video can use. Do not search: only the skill [aula-video-research](skills/aula-video-research/SKILL.md) adds a source.
2. Choose the chapters: one idea for each chapter, a first move that shows the central object, a recap last (Scripts 9).
3. Write the video module: the `title`, the `music` (Scripts 13), the `storyboard` header (the recurring objects, symbols and colours, and what the sizes mean) and the `chapters` in order.
4. For each chapter, write the `heading`, the `metaphor`, the `camera` (Storyboards 8) and the rows. Write the `say` rows and the notes together (Scripts 6), for the ear (Scripts 5 and 14), in paragraphs of 2 to 4 sentences (Scripts 8). Pick the timing of each `show` for that move (Scripts 8).

**Exit**: `aula check <video>` has no error and no [warning](#the-warnings) of the writer. It also checks that each path in `sources` is a file. Then step 2.

## Step 2: review the text

**Role**: a new reviewer. **Edits**: nothing. **Goal**: find each defect of the text before any animation exists, because a text finding on an animated paragraph deletes its functions. Follow [The text review](REVIEW.md#the-text-review) on the output of `aula timeline <video>`.

**Exit**: `PASS`, or findings. With findings, go to step 3.

## Step 3: apply the text findings

**Role**: writer. **Edits**: the texts that the findings cite. **Goal**: fix each finding, with the change that it gives.

**Exit**: `aula check <video>` has no error and no warning of the writer. Then step 2 again, with a new reviewer, for the changed paragraphs only, if the [Effort](#effort) level has a round left. If not, go to step 4.

## Step 4: text gate

**Role**: coordinator. The person approves the text, if the project skill gives a text gate. With no gate, continue. The coordinator gives the person the `aula web` link. The person reads and listens to the script in `aula web`.

## Step 5: animate

**Role**: animator. **Edits**: the function of each open move of its chapter, and the rows that the writer sends (refer to [Rewrites](#rewrites)). The animator owns its chapter module until it reports. **Goal**: each note becomes the picture that it says, and nothing more.

**Order**: a chapter starts when the text review gives no finding on it, also when other chapters are still in step 3. Do not animate a paragraph before its text passes: a finding on it deletes the functions. Before the animators start, the coordinator makes one kit function for each recurring object of the storyboard header. Each chapter, and the recap, draws the object with that function, so that it looks the same in each chapter (Storyboards 5).

**Where to look**: the names and signatures of the API are in `node_modules/@beff/aula/dist/index.d.ts`: the mobjects, the animations and the scene `s`. The block `declare namespace m` at the end of the file lists the names of `m`. `grep` it; do not read it all. When `node_modules/@beff/aula` is a link to a source checkout of aula, which has no `dist/` folder, `grep` `packages/aula-core/src/engine.ts` and `packages/aula-core/src/manim.ts` of the checkout. The docs: [Timing on spoken words](https://github.com/lucasavila00/aula/blob/main/docs/agents/chapters.md#timing-on-spoken-words), [How long a move takes](https://github.com/lucasavila00/aula/blob/main/docs/agents/chapters.md#how-long-a-move-takes), [Run times](https://github.com/lucasavila00/aula/blob/main/docs/agents/api.md#run-times), [Safe area](https://github.com/lucasavila00/aula/blob/main/docs/agents/chapters.md#safe-area) and [Updaters in a move](https://github.com/lucasavila00/aula/blob/main/docs/agents/chapters.md#updaters-in-a-move) (for motion that goes on in a hold).

1. Give each ``` show`note``25%` ``` its function: ``` show`note``25%`((s) => { … }) ```. As Manim's `construct()`, the function runs one time for each drawing.
2. The frame is `m.FRAME_WIDTH` by `m.FRAME_HEIGHT` (about 14.2 by 8 units), with the origin at the center. Keep the content in the safe area, below the docked heading (Pictures 11). Objects for the whole chapter go before the `return [` of `rows`. An object that one move makes and a later move uses is a `let` before `return [`.
3. Write the plays as in Manim. The timing after the note gives the length of the move, and a `runTime` or a wait only changes the share of its part. To start a move on a later word, split its `say` at that word into two adjacent `say` rows. Change the share when the motion is too fast or too slow on the motion sheets. Do not change the words or the notes. If a note cannot be drawn, stop and report it (refer to [Where a finding goes](#where-a-finding-goes)).
4. `tsc --noEmit` finds a name that `m` or a mobject does not have. `aula check` gives only `… is not a function` for it.
5. After each change, run `aula timeline <video> <chapter>` for the findings, and fix each finding under its row. Then run `aula preview <video> <folder> <chapter>:<line>` (one paragraph) or `<chapter>` (the chapter) for the pictures, and open the still of the line (`stills/L<line>.png`). Open the contact sheets `sheet-*.png` of `stills/` and `motion/` in the chapter folder with your image tool (in Claude Code: `Read` on the PNG), as [What costs context](#what-costs-context) plans them. The file names are in [preview](https://github.com/lucasavila00/aula/blob/main/docs/agents/cli.md#preview). A line about a sheet proves that you read its pixels; a file name alone proves only the tool call, and a line that you could write with no picture ("looks fine") does not count.

**Exit**: `tsc --noEmit` has no error in the chapter module, the count line of `aula timeline <video> <chapter>` has no open move and no findings, other than the narration waits that the animator reported, and the report has one line for each contact sheet that it opened after its last preview: the file and what it shows, or the defect on it. A report with no such line is not done. Then step 6 for that chapter, also when other animators did not finish.

## Step 6: review the pictures

**Role**: a new reviewer for each chapter, as soon as its animator finishes. **Edits**: nothing. **Goal**: find what a viewer with the sound off would not learn, and each picture that breaks RULES.md. Follow [The picture review](REVIEW.md#the-picture-review) on the output of `aula preview <video> <folder> <chapter>`: open its contact sheets first, then run `aula timeline <video> <chapter>`.

**Exit**: the sound-off sentences, one line for each opened sheet, and `PASS` or findings, each blocking or polish. With findings, go to step 7 for that chapter.

When each chapter ended this step, and the [Effort](#effort) level has a review of the whole video, one more new reviewer reviews the whole video (refer to [The whole video](REVIEW.md#the-picture-review)). It reads the last preview folder of each chapter. Do not make a new preview of the whole video. Each of its findings goes to step 7 for its chapter.

## Step 7: apply the picture findings

**Role**: the animator of the chapter, as in step 5. **Goal**: fix the blocking findings and, when the [Effort](#effort) level has them, the polish findings, in one pass.

- A finding names one move, but its rule applies to the full chapter: fix each move of the chapter that breaks the same rule, in the same edit.
- When a blocking finding adds an object or changes what a move shows, change the note of that move in the same edit, so that the note says what the picture shows.
- A polish fix adds no object, does not change what a move shows, and adds no ideas. Report a polish finding that needs more, and do not fix it.
- Do not change the narration, other chapters or the kit. When no word of the narration changes, step 2 does not run again.

**Exit**: as step 5, after one more preview of the chapter, because the checks do not find each collision: no findings other than the reported narration waits, each finding fixed or reported, and one line for each sheet opened after the last preview. Then step 6 again for the chapter, with a new reviewer and the earlier blocking findings, only when there were blocking findings and the [Effort](#effort) level has a round left (only `thorough`).

## Step 8: polish

Step 8 is now part of step 7: the animator fixes the polish findings with the blocking findings, in one pass.

## Step 9: watch

**Role**: coordinator. Run `aula web <parent>` and give its address to the person. The person watches the video in `aula web`, and approves it or asks for changes. A change starts a rewrite (refer to [Rewrites](#rewrites)): the skill aula-video-edit makes it. The project skill can give a different watch gate. With no person and no gate, the video is done when step 7 is done.

**Share, only when the person asks**: after the person approved the video in `aula web`, run `aula export <video> <file.mp4>` and give the MP4 file to the person. It plays in browsers, chat apps and video players. Do not use `export` to check the video: step 9 is the check of the narration and the whole video.

## Briefs

The coordinator writes each brief. Each brief has:

- the name of the effort level (`fast`, `standard` or `thorough`), and the step to do, by its number in METHOD.md. Do not copy the words of the person about speed into a brief;
- the path of each file of the method (in a project, METHOD.md, RULES.md and REVIEW.md are in `node_modules/@beff/aula-method/`), and, with a project skill, its guide, its kit and its extra rubric items;
- the video, the chapter and its file, and the sources;
- the last line of `aula check <video>`;
- the preview folder of the chapter;
- for an animator: the kit functions of the recurring objects, the findings to apply, and "No review follows this round." in the last round of the level;
- for a reviewer in a later round: the earlier findings, and the changed paragraphs of a text review. Do not tell a reviewer what to find;
- "If aula is wrong, follow "When aula is wrong" in METHOD.md and say so in your report."

For the review of the whole video, give the last preview folder of each chapter in place of one folder.

## Where a finding goes

| Finding | Go to |
| --- | --- |
| Step 6: the animation is wrong, and the note is correct | step 7 |
| Step 6: the picture needs a new object, or a move must show something else, and the words stay | step 7, with a new note. No step 2. |
| Step 6: the note or the words are wrong, or the picture cannot show the mechanism | delete the function, correct the texts (step 3), and do step 2 for that paragraph. An animator does not hide a bad script. |
| A kit component could prevent the defect in all videos | correct the kit first, then step 7 |
| aula could prevent it with a check or a better default | report it on aula (refer to [When aula is wrong](#when-aula-is-wrong)), then continue with step 7 |
| A polish finding | step 7, with the blocking findings, when the [Effort](#effort) level has it. It does not block. |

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

- **Step 2**: the first round reads the full video. A later round (only `thorough`) reviews only the paragraphs that step 3 changed. With `fast` and `standard`, step 3 applies the findings of the one round, and no review follows. With `thorough`, a round fails when a finding repeats a finding of an earlier round. After three rounds that fail, stop. Report the open findings to the person who asked for the video. Do not animate a text that is not approved.
- **Step 6**: with `fast` and `standard`, step 7 applies the findings of the one round on a chapter, and no review follows. With `thorough`, when the same blocking finding stays after two rounds of step 7, open the move again: delete its function, write a new note, and go to step 2 for that paragraph. Do not try a third time. After three rounds of step 6 on a chapter, the coordinator stops and gives the open findings to the person who asked for the video. A round that writes the sound-off sentences, checks the fixes and finds no new blocking finding is a pass.
- **Open findings**: a finding that step 3 or step 7 did not fix, and a polish finding at `fast`, are open. The coordinator gives the open findings to the person with the video. It does not hide them.

## Rewrites

A rewrite uses the same steps. The size of the change selects the first step.

| Change | Edit | Do again |
| --- | --- | --- |
| A text change during step 5 | the writer sends the new rows to the animator of the chapter. The animator inserts them word for word, with no function | step 2 for that paragraph only; then the animator animates it (step 5) |
| The words of a sentence | the `say` text | step 2 for the paragraph; `preview <chapter>:<line>`, because the timing moved |
| Many spoken lines after the pictures exist | the `say` texts | step 2 for each changed paragraph; then step 6 for the chapter. A clean `aula check` is not enough |
| The narrator reads one word wrong in its context | wrap the word in `pronounce` (Scripts 12) | `preview <chapter>:<line>`, because the timing moved |
| One animation | the function of one `show` | `preview <chapter>:<line>`; step 6 for the chapter |
| The picture of one move | delete the function, write a new note | step 2 for the note; steps 5 and 6 for the chapter |
| Move or remove paragraphs | the rows from one `paragraph` to the next | step 2 for the chapter; step 6 for the moved paragraphs and each later paragraph of the chapter, because the picture state moves with them |
| Move or remove chapters | the `chapters` list | step 2 for the recap and for each sentence that refers to another chapter |
| A new script for a chapter | delete each function, then write | from step 2 |
| A new video | a new video folder | from step 1, with aula-video-new |

## How a project adds to the skills

A project writes its own short skill. It names the skill that it wraps: "follow the skill `aula-video-new`" (`node_modules/@beff/aula-method/skills/aula-video-new/SKILL.md`), `aula-video-edit`, `aula-video-polish` or `aula-video-research`. A project skill for more than one job names each of these skills, and says which request goes to which skill. It adds only what is about the project:

- **Where things are**: the folders of the videos, the kit, the project guide.
- **Sources**: what a source is, how a paragraph names it, and the place of the source files (with no place, `notes/<video>/`). `aula check` checks that a path is a file, not the reviewer.
- **Rules**: the project guide adds rules. A rule that replaces a rule of RULES.md names it.
- **Rubric**: extra review items. Each item is blocking or polish.
- **Pipeline**: extra inputs, commands or gates for a step, by the number of the step. The order of the steps does not change.
- **Gates**: what the text gate (step 4) and the watch gate (step 9) are. With no gate, the step continues.

The project's kit can add checks in code: its `paragraph` calls ``paragraph`…`(notes, check)`` of `@beff/aula-method` with a check that calls `findings(p, chapter, notes)` and adds or removes findings. These checks have no settings.

## Set up a repository

aula needs Node 24 or later. aula does not install Node. Install the packages with the package manager of the repository, for example `pnpm add @beff/aula @beff/aula-cli @beff/aula-method` and `pnpm add -D typescript @types/node`. Add the `tsconfig.json` of [Getting started](https://github.com/lucasavila00/aula/blob/main/docs/agents/getting-started.md#install-the-packages).

The skills are the four folders `skills/aula-video-research/`, `skills/aula-video-new/`, `skills/aula-video-edit/` and `skills/aula-video-polish/` of `@beff/aula-method`. To let the agent find them, link each folder into the skills folder of the agent, for example `ln -s ../../node_modules/@beff/aula-method/skills/aula-video-new .claude/skills/aula-video-new`. A skill reads METHOD.md, RULES.md and REVIEW.md from the package, so keep the folders in the package: a link, not a copy.

A repository has these files:

| File | Contents |
| --- | --- |
| `package.json` | The dependencies: the aula packages and the kit. It has no aula configuration. |
| `tsconfig.json` | The TypeScript settings. Relative imports end in `.ts`. |
| The kit | A package that exports `theme` (type `m.ThemePart`: its colours, fonts, card and lexicon), and the parts that two or more videos use. Refer to [Kits](https://github.com/lucasavila00/aula/blob/main/docs/agents/kits.md). |
| `<slug>/index.ts` | The video module of the video folder `<slug>/`, with `theme` from the kit. |
| `index.ts` | In a set of videos (a course): the series. The order of its `videos` is the order of the list. The web app numbers the videos: do not write a number in the `title`. Refer to [The order of the videos](https://github.com/lucasavila00/aula/blob/main/docs/agents/web.md#the-order-of-the-videos). |
| `<slug>/<chapter>.ts` | One chapter module for each chapter. |
| `notes/<video>/` | The sources of the video `<video>`, if the project skill gives no other place. |

For the setup, read [Getting started](https://github.com/lucasavila00/aula/blob/main/docs/agents/getting-started.md).
