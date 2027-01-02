# The aula method

The two skills of `@beff/aula-method` use this file. [aula-video-research](skills/aula-video-research/SKILL.md) finds and saves the sources for a video. [aula-video](skills/aula-video/SKILL.md) makes a video, or changes a video that exists. This file gives the words, the steps of the work and the check of each one, the commands, the effort levels, when a new agent pays off, the rewrites, and how a project adds to the skills. [RULES.md](RULES.md) has the rules for scripts, storyboards and pictures. [REVIEW.md](REVIEW.md) has the text review and the picture review.

The skills keep no state. `aula timeline` tells where a video is.

A project uses the skills through its own short skill. Read the project skill first when there is one. Refer to [How a project adds to the skills](#how-a-project-adds-to-the-skills).

## Words

The files of `reference/` give the full format: [Chapters](reference/chapters.md), [API](reference/api.md), [CLI](reference/cli.md), [Runtime](reference/runtime.md), [Kits](reference/kits.md), [Narration](reference/narration.md) and [Web app and site](reference/site.md). Read a file only when you need it.

- **Video**: one folder named by its `localId`. `aula.json` has all of the video that is not code: `localId`, `title`, `music`, `theme`, `thumbnail`, `intro` and `chapters` (refer to [A video](reference/cli.md#a-video)). `localId` is a local reference: it names the video in the commands and in the URLs of a site. `linkId` is its stable reference on aula-cloud, for its link and its issues: `aula check` makes it. `music` is required (Scripts 13). `intro` is the path of the module of the intro. `chapters` lists the paths of the chapter modules in order, each as `"<localId>/double-the-side.ts"`. `thumbnail` is the path of the module that draws the picture of the video in the lists of the site: it shows the main object of the video, made with the video's own functions, and no title (the card writes the title under it). The thumbnail module imports only what it draws. `theme` is the path of a theme module, which has only what this video changes; the words with one reading in all of the video are in its `narration.lexicon` (Scripts 12). The folder also has one chapter module for each chapter, directly in the folder, and the notes and pictures of the video. A video imports only the files of its folder, `shared/` and packages.
- **Playlist**: a group of videos with one look and one initial voice. `aula.json` lists the playlists, and the videos of each one. A video takes each theme value that it does not give from its playlist (refer to [Themes](reference/kits.md#themes)).
- **Project**: the folder of an `aula.json`. Run each command in it. `check` and `build` run on every video (with `--video <id>`, `check` runs only on that video). `preview`, `export`, `timeline` and `check <chapter>` need one video (`--video <id>`). `aula.json` lists the playlists and the videos (refer to [The project file](reference/cli.md#the-project-file)), and code that two or more videos import is in `shared/`. Refer to [Project layout](reference/cli.md#project-layout), [The order of the videos](reference/site.md#the-order-of-the-videos) and [Arguments](reference/cli.md#arguments).
- **Chapter**: one module, `export default AulaChapter({ id, heading, metaphor, ambientMotion, timeline })` (refer to [The chapter module](reference/chapters.md#the-chapter-module)). `id` is the name of its folder of `aula preview`, for example `double-the-side`: lowercase words joined by `-`, unique in the video. A command takes the number of the chapter, not its `id`: `aula timeline 1`, or `aula timeline 1:42` for only the paragraph at line 42 of its module. `ambientMotion` is the ambient motion (Storyboards 8). `timeline` returns the items in time order.
- **Intro**: chapter 0 of the video: the title, and then the **hook**, the first paragraph, in the module `intro.ts`: `export default AulaIntro({ metaphor, ambientMotion, timeline })` (refer to [The intro](reference/chapters.md#the-intro)). Its name is `intro`, and its number in a command is 0: `aula timeline 0`. With no `intro` in `aula.json`, it has only the title.
- **Items**: ``paragraph`mechanism`({ sources })`` starts a paragraph. ``say`text` `` is the next words of the narration. A sentence ends only at the end of a `say`, so each sentence has one or more `say` items of its own ([A sentence](./reference/narration.md#a-sentence)). ``` show`note``25%` ``` is an **open move**: a storyboard note with its timing and no animation. `aula timeline` and `aula preview` count it, and it is an error of `aula check` and `aula build`. ``` show`note``25%`((s) => { … }) ``` is a move with its animation. Each `show` gives its timing (Scripts 8). The text of an item is on one line, in backticks, with no `${…}`, except `pronounce` in a `say` (Scripts 12). Each paragraph has a minimum of one `show`, and a `say` a maximum of one (Storyboards 2). A file that the person gave you is an import at the top of the module: `import shot from "./pictures/shot.png"`, and the path starts at the folder of the module (refer to [Files](reference/api.md#files)). ``` embed`note`(demo) ``` plays a clip (refer to [Clips between says](reference/chapters.md#clips-between-says)). `m.Image(shot)` draws a picture (refer to [Images](reference/api.md#images)).
- **Pronunciation**: refer to [Pronunciation](reference/narration.md#pronunciation) (Scripts 12).
- **Imports**: a chapter module imports `m`, `AulaChapter` (or `AulaIntro`), `say`, `show` and, when it needs it, `pronounce` from `@beff/aula`, and `paragraph` from `@beff/aula-method`. A video imports no theme: the project's `theme.ts` gives the theme of the kit to each video.
- **The paragraph of the method**: ``paragraph`mechanism`({ sources })`` of `@beff/aula-method`. Do not use the core `paragraph()` of `@beff/aula`: it has no notes of the method.
- **The rules of the method**: `method` of `@beff/aula-method` is the theme part of the rules of the method, given by the project's `theme.ts` (`export default method`, named by its `aula.json`): it gives the rules of the method; the style values are in `m.theme`, and a project theme of `export default {}` reports none of the [check] rules of RULES.md. Refer to [RULES.md](RULES.md) for who changes a rule, and to [Arguments](reference/cli.md#arguments) for `warningsAreErrors`.
- **Address**: `<chapter file>:<line>`. Each command prints it, and each finding cites it. Lines move when an agent adds functions. When a later fix uses an earlier finding, find the item by its quoted text, not by its old line.
- **Clock**: the word times. `check`, `timeline` and `preview` time the moves on the predicted clock, with no audio. The page of `aula build` and `aula export` narrate. Refer to [Arguments](reference/cli.md#arguments).

## The steps

The work on a video has five steps. Each one uses the result of the one before it:

| Step | What the agent makes | Where it is |
| --- | --- | --- |
| 1. Sources | the extracts that the facts come from | `notes/<video>/`, or the place that the project skill gives |
| 2. Plan | the chapters, and the list of the objects that come back, with the states and the sizes of each one | the chapter files with their `metaphor`, and the comments of `asset-examples.ts` |
| 3. Objects | an SVG file for each icon, a function for each object, and one picture of all of them | `assets.ts`, `asset-examples.ts` and `thumbnail.ts` in the folder of the video, and the kit |
| 4. Script and storyboard | the spoken words, and what each move shows | each `paragraph` and `say`; each `metaphor`, `ambientMotion`, and the note and the timing of each `show` |
| 5. Animation | the code that draws each move | the function of each `show` |

**The look** (the theme, the initial voice, the music and the title, in `aula.json` and the theme module of the video) is outside the steps. No step uses it, and it uses none.

This order matters: each step is checked before the next one starts. A defect that a check finds late deletes the work of each step after it. Inside a step, the order of the work is free. A thing that comes back in the video, for example a phone or a bank, is an **object**.

### The cost of rework

When a person rejects a step, that step and each later step that uses the rejected part are made again. The rest stays as it is.

| The person rejects | Made again | Kept | Cost |
| --- | --- | --- | --- |
| Some items ("the date is wrong", "that arrow points the wrong way", "it says G-B") | those items, with the checks of [Rewrites](#rewrites) | everything else | lowest |
| An object ("this phone is ugly") | that object, with the check of [Objects](#objects) | everything else | low: a preview of each chapter that shows it |
| The look ("a darker background", "a male voice") | the theme module of the video | everything else | low: the pictures are drawn again, and nothing is written again |
| The animation, and the notes are fine ("keep the plan, the moves are ugly") | the animation | the rest | medium: the picture review of each chapter is most of the time of a video |
| The pictures ("the pictures are bad", "redo the animation from scratch") | the storyboard and the animation, and the objects that do not show the idea | the sources, the chapters and the spoken words | medium, plus the text review of the new notes |
| The script ("the facts are right, but it explains nothing") | the plan and each step after it; an object that the new plan also has stays | the sources | high |
| The research ("it missed the main paper") | everything | nothing | highest |

The size of the part multiplies the cost: some rows < a paragraph < a chapter < the video. A picture change also reaches past its paragraph: the later paragraphs of the chapter start from the picture that it leaves, so they are drawn and checked again too.

The right response is the latest step that is wrong, in the smallest part that holds the problem. Too far back loses what the person liked. Not far enough back loops: each new review finds the same defect in another move.

## Make each step

### Sources

The sources are the files that the script states facts from. The request gives them (files, a folder, a repository, links or a pasted text), or `notes/<video>/` already has them, or the skill [aula-video-research](skills/aula-video-research/SKILL.md) finds them. Save a pasted text as a file in `notes/<video>/`, so that the text review can read it. An example from another subject needs a source too: a video about a telescope that shows the Moon needs one for its facts about the Moon. Only aula-video-research adds a source: do not search while you write the script.

**Check**: each file has a URL or a path, and word-for-word extracts (refer to aula-video-research). The script states only what the sources say.

### Plan

The plan says what the video explains, and with which objects. Its two parts are the chapter files and the comments of `asset-examples.ts`, in the folder of the video.

- Read the sources. List the claims, numbers and examples that the video can use.
- Choose the chapters. The recap is the last paragraph of the last chapter, not one more chapter (Scripts 9). Write a module for each one, with its `heading` and its `metaphor`: the central object, and how it shows the idea of the chapter (Storyboards 1).
- Give each chapter its `heading`: the name of the chapter. A viewer uses it to find the chapter, to go to it with a click, and to talk about it. It is not a part of the story.

  | | |
  | --- | --- |
  | The viewer | Reads it on the card while the narrator is silent: the card stays as long as the voice needs to say the heading ([the pauses](./reference/narration.md#pauses)) |
  | The story | Is complete without the headings. No sentence needs one, points to one or answers one (Scripts 9) |
  | A good heading | Says what the chapter is about in a few words, also alone in a list |

- In `asset-examples.ts`, write a comment for each object that comes back in the video, with each state that it needs ("the lamp: off, on") and its largest and smallest size. If its name is on the screen, write the name here, and again in the note that shows it. At the top of the file, write what each symbol and colour means (Storyboards 5).

**Check**: each chapter has its central object, and the object can show the idea of the chapter with no text (Storyboards 1 and 4).

### Objects

Draw the objects before you write the script: a note can then use only what works in a picture. For each object of the plan, take the first of these that is true:

1. The kit or `shared/` has it: use it. But when the old objects of a video are rejected and they are in the kit, draw new ones. When a form or a state is missing, add an option. The default value of the option keeps the old pictures.
2. It is an icon: draw an SVG file, and show it with [`m.Image`](reference/api.md#images) (Pictures 14).
3. Its parts move, change colour or show a quantity, for example a tank whose level falls: build it from shapes of `m`.

Each object has one function in `assets.ts`, a usual module in the folder of the video. When a second video needs the object, move it to the kit. An object that one chapter shows one time stays in that chapter. `thumbnail.ts` draws the main object with its function.

Draw all of them in one picture with [`aula draw`](reference/cli.md#draw), in each state and at the smallest size of the plan. Write the code of the picture in `asset-examples.ts`, with the comment of each object at its import:

```ts
// bikes/asset-examples.ts
// Yellow is light. Grey is a thing that no one uses.
import { AulaDrawing, m } from "@beff/aula";
import {
  // From the side, with two wheels. 3 to 0.7.
  bicycle,
  // Off: grey. On: yellow, with three rays. 1.
  lamp,
} from "./assets.ts";

export default AulaDrawing(() => m.VGroup(bicycle(3), bicycle(0.7), lamp(false), lamp(true)).arrange(m.RIGHT));
```

```sh
cd bikes
npx aula draw /tmp/assets.png --project .. < asset-examples.ts
```

**Check**: open the picture with your image tool, and correct the objects until a viewer can name each one at its smallest size and see the difference between its states. Then compare each object and state with the sources: does it say something that they do not say? Gold bars that move between banks are false when the source says that two accounts change.

When a later step needs a new object or a new state, come back to this step for it: add the function or the option, add it to `asset-examples.ts` with its comment, and draw the picture again. A chapter only calls the function: it does not draw the object again (Storyboards 5).

### Script and storyboard

The script and the storyboard are written together (Scripts 6), in the chapter modules, with no functions. The goal: a script that the sources support, for the ear, and a storyboard whose pictures show each mechanism with no text, that obey RULES.md and the project guide.

- Complete the video in `aula.json`: the `title`, the `music` (Scripts 13), the `intro` and the `chapters` in order.
- For each chapter, complete the module: the `ambientMotion` (Storyboards 8) and the items. Write the `say` items and the notes together, for the ear (Scripts 5 and 14), in paragraphs of 2 to 4 sentences (Scripts 8). Pick the timing of each `show` for that move (Scripts 8). A note uses the objects of `asset-examples.ts`, or a thing that only this chapter shows, one time.
- Write the intro last, when the chapters are written: choose its first sentence from the table of Scripts 9. Then remove from chapter 1 each sentence that says the same.
- For each `say`, ask: "Does the viewer know where to look, and can they see it?" The answer is usually yes, because the part moves or is new. If not, follow Storyboards 9.

**Check**: `aula timeline` has no error and no script [warning](#the-warnings). It also checks that each path in `sources` is a file. Do not run `aula check` or `aula build` yet: each move with no function is an error there. Then one [text review](REVIEW.md#the-text-review) of the finished text, against the sources and RULES.md.

**Listen**: speak the sentences with a name, a number or a term, and open the page of the sounds for the person: [`aula speak <out> --video <id> <chapter>:<line>`](reference/cli.md#speak). When a word sounds wrong, change the words of the sentence, or give the word a reading ([Pronunciation](reference/narration.md#pronunciation), Scripts 12). Then speak the sentence again. The final video uses the same sound, so a sentence is never paid two times.

When the project skill has a text gate, the person approves the text here: give the person the script and the notes of each chapter, as `aula timeline` prints them. `aula timeline --words` prints only the spoken words, to read the script as a story. A line between two chapters gives the name of the chapter, which is not spoken.

### Animation

The animation is the function of each `show`, with the functions of [Objects](#objects). The goal: each note becomes the picture that it says, and nothing more.

A chapter starts when the text review gives no finding on it. Do not animate a paragraph before its text passes: a finding on it deletes the functions.

**Where to look**: the names and signatures of the API are in the `.d.ts` files of `node_modules/@beff/aula/dist/`: the mobjects, the animations and the scene `s` (`class Scene` of `engine.d.ts`). Search the folder for the name; do not read the files. This command gives the file and the line of the signature of `m.FadeIn`. For `m.Circle` or `s.play`, put `Circle` or `play` in place of `FadeIn`:

```sh
grep -rnE "^ *(export declare (function|const|class) )?FadeIn\b" node_modules/@beff/aula/dist --include="*.d.ts"
```

The docs: [Timing on spoken words](reference/chapters.md#timing-on-spoken-words), [How long a move takes](reference/chapters.md#how-long-a-move-takes), [Run times](reference/api.md#run-times), [Safe area](reference/chapters.md#safe-area), [Motion that repeats or follows](reference/chapters.md#motion-that-repeats-or-follows) (a wheel that turns, an arrow that follows, a number that counts) and [The camera](reference/chapters.md#the-camera) (the camera, the zoomed camera, the light, the focus and the active colour).

- Give each ``` show`note``25%` ``` its function: ``` show`note``25%`((s) => { … }) ```. As Manim's `construct()`, the function runs one time for each drawing.
- The frame is `m.FRAME_WIDTH` by `m.FRAME_HEIGHT` (about 14.2 by 8 units), with the origin at the center. Keep the content in the safe area (Pictures 11), and each text and the object of each move above the caption band (Pictures 12). Objects for the whole chapter go before the `return [` of `timeline`. An object that one move makes and a later move uses is a `let` before `return [`.
- Write the plays as in Manim. The timing after the note gives the length of the move, and a `runTime` or a wait only changes the share of its part. To start a move on a later word, split its `say` at that word into two adjacent `say` items. Change the share when the motion is too fast or too slow on the motion sheets. Do not change the words or the notes, but remove a way of Storyboards 9, also from its note, when the picture does not need it. When a note cannot be drawn, the storyboard is wrong: refer to [Checks and findings](#checks-and-findings).
- Each command that loads the videos checks their types. A name that `m` or a mobject does not have, an option that does not exist and a missing field are type errors `TS<number>` at their line. They are errors of `aula check`, `aula build` and `aula export`, and warnings of the commands of the work, such as `aula preview`: the code runs, but its picture can be wrong, because aula ignores an option that does not exist. Correct each type error before you look at the pictures. Do not run `tsc`.
- After each change, run `aula timeline <chapter>` for the findings, and fix each finding under its item. Then run `aula preview <new folder> <chapter>:<line>` (one paragraph) or `<chapter>` (the chapter) for the pictures, and open the still of the line (`stills/L<line>.png`) and the contact sheets `sheet-*.png` of `stills/` and `motion/` with your image tool (in Claude Code: `Read` on the PNG), as [What costs context](#what-costs-context) plans them. The file names are in [preview](reference/cli.md#preview).

**Check**: the count line of `aula timeline <chapter>` has no open move and no findings, other than the narration waits that only new words can fix. Then one [picture review](REVIEW.md#the-picture-review) of each finished chapter, against its notes and the picture of [`asset-examples.ts`](#objects). The picture review of a chapter checks the recurring objects against this picture, so the chapters agree with no review of the whole video.

### The look

The look is the theme, the initial voice, the music and the title, in `aula.json` and the theme module of the video. A change of the look writes no script and no note, but each picture is drawn again.

**The narrators** are the initial narrator and the [prebuilt voices](reference/narration.md#voices). The theme sets both. When the person wants to choose, speak some sentences of the video in the voices that fit it, with one `--narrator` for each voice, and open the page for the person: [speak](reference/cli.md#speak).

**The music**: run [`aula music`](reference/cli.md#music) and read what each track is good for. Take the track that fits the subject, and tell the person which one and why. When the person wants to choose, do this:

1. Make a file of each track with the seed of the video: `aula music <out> --seed <seed>`.
2. Open `<out>/index.html` for the person. If you cannot open a page on their computer, give them the sound files.
3. For another mix of a track, make files with other seeds.
4. Write the choice into the video: the track in its theme module, and the seed in `aula.json` ([The music bed](reference/narration.md#the-music-bed)).

**Check**: `aula check` has no error; a preview of each chapter when a colour or a font changed. The person listens for the voice and the music on the page of `aula build`, or in the MP4 of `aula export`.

### Watch

Give the video to the person in one of two ways.

**On the person's computer**: build the site into a folder outside the project, and start a file server on that folder in the background:

```sh
npx aula build ../dist
npx -y serve --listen 8000 ../dist
```

Another static file server works too, if it answers range requests: a `--prebuilt` site needs them. Give the person the link of the video, with the address that the server prints: `http://localhost:8000/<video>/`. After an edit, run `aula build` again and tell the person to reload the page. The server stays on.

**In Claude chat or a cloud session**, where the person cannot open an address of your machine: run `aula export <file.mp4>` and give the MP4 file, which has the captions. Export again after each change.

The person watches the video, and approves it or asks for changes. A change goes to the step that it rejects (refer to [The cost of rework](#the-cost-of-rework)). The project skill can give a different watch gate. With no person and no gate, the video is done when each check passed or its open findings are listed.

### Share

Make a file only when the person asks for one. An MP4 file plays in browsers, chat apps and video players.

For a video that is not on aula-cloud, run `aula export <file.mp4>`. A video on aula-cloud has two ways:

| | On your computer: `aula export <file.mp4>` | On aula-cloud: the MCP tool `export` |
| --- | --- | --- |
| Size | Up to 4K (`--resolution 2160`) | Up to 1080p, 60 fps |
| Needs | `ffmpeg` and the source of the project (the MCP tool `remote`). For 4K, 7 GB of memory or more | Nothing |
| Voices | Each voice of the video. A voice of the server needs `--speech-server <url>` | Each voice of the video |
| Captions in an SRT file | Yes (`--captions srt`) | No |

Choose in this order:

1. Look at your computer: its memory, and if `ffmpeg` is there.
2. With 7 GB of memory or more, and `ffmpeg`: use your computer.
3. With less memory, or no `ffmpeg`: use aula-cloud.
4. For 4K, 1440p or an SRT file, only your computer can do it. When it cannot, say why, and ask before you make a different file.
5. Say which of the two you used, and give the file or its link.

aula uses only 4 GB of memory when no file sets it, also on a computer that has more. For 4K, set `"limits": { "maxMemoryGigabytes": 7 }`, or more, in `~/.config/aula/config.jsonc`, from the memory that the computer has.

aula-cloud makes the file after the tool `export` answers: call the MCP tool `download` until it gives the link.

The link of a file of aula-cloud needs no sign-in and works for 15 minutes: call the MCP tool `download` for a new one. The file is also on the page **Downloads** of the project, until the time that the answer gives.

The `<url>` for a voice of the server is a narration URL of aula-cloud: make it with the MCP tool `make_narration_url`. It works for one hour.

Do not make a smaller file, or a file with a different voice, in place of the one that the person wants. Ask first. [export](reference/cli.md#export) has the options.

Do not use an export to check the video yourself: the person who watches is the check of the narration and the whole video.

## Checks and findings

Each step has one check, and it runs on the finished step, not on parts of it while they are made. A finding goes to the step that it rejects:

- The animation is wrong, and the note is correct: fix the function.
- The picture needs a new object, or a move must show something else, and the words stay: the object ([Objects](#objects)), a new note and a new function. The note always says what the picture shows. The new note gets the text review of [Rewrites](#rewrites).
- The note or the words are wrong, or the picture cannot show the mechanism: the script or the storyboard of that paragraph is made again, with its text review, and then its animation. Do not hide a bad script with a picture.
- A finding names one move, but its rule applies to the full chapter: fix each move of the chapter that breaks the same rule, in the same edit.
- A kit component could prevent the defect in all videos: correct the kit first.
- aula could prevent it with a check or a better default: report it (refer to [When aula is wrong](#when-aula-is-wrong)), then continue.

A check that fails sends its specific findings back to the agent that did the step. That agent fixes them, and the check runs again on the changed parts, with the earlier findings. After 3 checks of one step, stop: the findings that are left are **open findings**. Give the open findings, and the polish findings that the [effort](#effort) level does not fix, to the person with the video. Do not hide them.

## Effort

The effort level says whether to finish fast or to use the time and the resources that the work can use. Read it from the words of the person: "quick", "fast" or "rough" is `quick`; "thorough", "full quality" or "best quality" is `thorough`. A draft is a draft of aula-cloud, and says nothing about the level. With no such words, the level is `standard`.

| Level | Polish findings | Time |
| --- | --- | --- |
| `quick` | Not fixed: they go to the person as open findings. | Finish fast. |
| `standard` (default) | Fixed with the blocking findings. | Use the time that the checks need. |
| `thorough` | Fixed with the blocking findings. | Use more time on each step. |

- Each check runs at each level, and each blocking finding is fixed. A `quick` video has the same claims and the same sources as a `thorough` video.
- A level never makes the research smaller or larger. A person who wants less content names a smaller subject or gives the sources. The research skill does the same work at each level.

## When a new agent pays off

No role is fixed. Divide the work by the context that each part needs:

- **A check needs no memory of the work.** An agent that did the work reads what it meant, not what is there. So a check runs in a context that did not do the work: a new agent, or, with no way to start one, a pass that reads only what [the reviewer](REVIEW.md#the-reviewer) reads.
- **The pictures of a chapter fill a context.** `aula preview` writes about 10 contact sheets for each minute of a chapter, so one agent can hold the sheets of a chapter or two, not of a video (refer to [What costs context](#what-costs-context)).
- **Chapters are independent after the objects and the storyboard.** They can be animated, and their pictures reviewed, in parallel. Do not wait for a group: each chapter goes on when its agent finishes.
- **A new version must not see the old version.** An agent that reads the old version makes a small variation of it.

A new agent knows only its brief. Give it the goal and the reasons, the step and the part (the video, the chapter and its file), the effort level, the paths of the method files (in a project, METHOD.md, RULES.md and REVIEW.md are in `node_modules/@beff/aula-method/`), the project skill with its guide, its kit and its extra rubric items, the `assets.ts` of the video, the sources, the count line of `aula timeline`, and the findings to fix. Do not tell an agent that checks what to find. End each brief with: "If aula is wrong, follow "When aula is wrong" in METHOD.md and say so in your report."

## The commands

The skill uses seven commands, each with one job.

| Command | Job |
| --- | --- |
| `aula timeline` | **The view of the agent**: read the video here. The title, each chapter file, metaphor and ambient motion, each paragraph with its notes, each `say` and move with its line, its second and its note, the findings (with the [warnings](#the-warnings)) and the notes under their items, the pace, the start of each chapter, the length of the video, and the count line `<name>: N errors, M warnings, T open moves, N notes`. |
| `aula check` | **The gate**: the same findings as `timeline`, with no items, and an error for each open move and each [type error](reference/cli.md#the-types). Then the count line for each video that is not clean, and the totals of the project. It runs on every video (with `--video <id>`, only on that video): use it for "is it complete and clean?" and in CI, when each move has its function. With chapters, it runs only those chapters, prints only their findings, and the count line counts only those chapters. A note is a finding with the severity `note`: it does not change the exit code. `--json` prints it all as one JSON object. `warningsAreErrors` in `aula.json` applies here ([Exit codes](reference/cli.md#exit-codes)). |
| `aula preview` | **The pictures**, for the image tool: for each chapter, a folder with one still for each move (its end state, just before the next move, named by its line: `stills/L0131.png`), one frame each 0.5 seconds and contact sheets. An error stops it. It prints the [type warnings](reference/cli.md#the-types), one line for each chapter folder, the thumbnail and the count line, not the other warnings. |
| `aula draw <file.png>` | **One object alone**, for the image tool: an [`AulaDrawing`](reference/api.md#a-drawing) on stdin gives an icon or a component, and the command draws it in a full frame. |
| `aula speak <out>` | **The sounds of the narration**, for the person: a file of each sentence of a video, or of a phrase, and a page that plays them. |
| `aula music` | **The music**: the tracks and what each one is good for. With `<out>`, a file of each one for the person, and a page that plays them. |
| `aula build <out>` | **For the person only**: a site that plays each video of the project, in the order of its playlists, with its narration. The person watches and listens here. The agent serves the folder, gives the person the link, and does not use it to check. After an edit, the agent builds again and tells the person to reload the page. When the person cannot open an address of the agent's machine, give the MP4 of `aula export` instead (refer to [Watch](#watch)). |

`aula export` writes the video as one MP4 file that plays everywhere. Use it only to give a file to a person, also as the watch gate when the person cannot open the site of `aula build`. It runs `check` first and stops on an error, then narrates the video. It needs `ffmpeg` on the `PATH`. `aula export --help` gives the options for the resolution, the frame rate and the captions.

The arguments and the options of each command are in [CLI](reference/cli.md), and `aula <command> --help` prints them. Run the commands as `npx aula <command>`, in the project. Do not write wait loops around them.

### What to use for each check

The table of [The commands](#the-commands) gives the command for each check: `timeline` for the text and each step, `check` for "is it complete and clean?", `preview` for the pictures. The person checks the sound.

Keep the two audiences apart. The agent reads `timeline` and opens the `preview` pictures. The person watches and listens on the page of `aula build`, or in the MP4 of `aula export`, and hears one sentence or the music alone on the page of `aula speak` or of `aula music`. Give the person `timeline` output only at a [text gate](#script-and-storyboard). Do not use the page to check the work.

Never use `aula export` for your own checks. It is the slowest command: it narrates the whole video, draws each frame at 60 fps and encodes the file. It shows nothing that the other commands do not show: `check`, `preview`, `export` and the page draw the same picture, and `export` and the page use the same mixer.

### What costs context

`check`, `timeline` and `preview` are fast and do not narrate. Do not ration them: run `aula preview` after each change, as often as it helps.

The only cost is what an agent reads into its context: each picture that it opens and each long command output. `aula preview` writes one motion sheet for each 8 seconds of a chapter (16 frames, one each 0.5 s) and one still sheet for each 9 moves: about 10 sheets for each minute of a chapter. A video of 5 to 9 chapters has 50 to 90 sheets, too many for one context. So plan the reading, not the commands:

- After each preview, open the still sheets of the chapter.
- After each correction, draw the whole chapter into a new folder. Do not draw again into the folder of the last review. `diff -rq <old folder>/<id>/motion <new folder>/<id>/motion | grep sheet`, with the `id` of the chapter, lists the motion sheets that changed. Open them. A camera move can change each sheet of its chapter a little: then open those at the time of the move.
- Open a single frame at full size only when a sheet is too small to read.
- Give a command the chapter or the `<chapter>:<line>` that you work on, so that its output stays short.

### The warnings

`aula timeline` prints each finding of the rules of the method under its item, and `aula check` prints the same findings. A clock or storyboard rule is for the script, and a picture rule is for the animation. The agent that does the step fixes each warning at each effort level. [Editorial rules](reference/kits.md#editorial-rules) gives each rule of the method and its defaults.

The warning `sound-unclear` is of a word whose sounds the voice can have wrong, such as a name. Listen to its sentence with `aula speak`. Then copy the line of the warning into the script, or correct its sounds first ([A sound that is not sure](reference/narration.md#a-sound-that-is-not-sure)).

aula-cloud runs the same check on each pushed commit, and its tool `warnings` gives the warnings of the build. Read them, and correct those that are right.

## Rewrites

A small change gets the checks of what it changed, not a new review of the step. It gets a text review only when it adds a claim or changes what a picture shows. A way of Storyboards 9 does not change that.

| Change | Edit | Check again |
| --- | --- | --- |
| The words of a sentence | the `say` text | `aula check`; `preview <chapter>:<line>`, because the timing moved. A text review of the paragraph only when the sentence adds a claim |
| Many spoken lines after the pictures exist | the `say` texts | a text review of each changed paragraph; then the picture review of the chapter. A clean `aula check` is not enough |
| The narrator reads one word wrong in its context | give the word a reading ([Pronunciation](reference/narration.md#pronunciation), Scripts 12) | `aula speak` of the sentence, for the person; `preview <chapter>:<line>`, because the timing moved |
| One animation, or a way of Storyboards 9 (add, change or remove) | the function of one `show`, and for a way its words in the note | `preview <chapter>:<line>`; the picture review of the chapter |
| The picture of one move | delete the function, write a new note | a text review of the note; then the animation and the picture review of the chapter |
| Move or remove paragraphs | the items from one `paragraph` to the next | a text review of the chapter; the picture review of the moved paragraphs and each later paragraph of the chapter, because the picture state moves with them |
| Move or remove chapters | the `chapters` list | a text review of the intro, of the recap and of each sentence that refers to another chapter |
| The theme, the initial voice, the music or the title | the video in `aula.json`, or its theme module | `aula check`; a preview of each chapter when a colour or a font changed; the person listens for the voice and the music |

## When aula is wrong

aula can be wrong: an engine bug, a crash, a doc that names a file or an option that does not exist, or a missing feature that forces a workaround. Report it on GitHub, so that it gets fixed:

1. Make sure that the problem is in aula, not in the project. Read the error. Run `aula check`.
2. Search the open issues for the same problem: `gh issue list -R lucasavila00/aula --search "<words>"`. When an issue has it, do not file a new one. Use its number in step 5.
3. Write the report in the form below.
4. Show the report to the person, and ask before you file it: the repository is public. With a yes, file it with `gh issue create -R lucasavila00/aula --title "<title>" --body "<report>"`. When `gh` is not available, give the person the text and the link https://github.com/lucasavila00/aula/issues/new.
5. Continue the work with a workaround. Put a code comment at the workaround that names the issue, for example `// Workaround for lucasavila00/aula#123: <what it does>`.

An agent that another agent started does not ask the person and does not file. It writes the report in its own report. The agent that talks to the person searches, asks and files.

**The form of a report**:

- **Title**: what is wrong, in one line.
- **Version**: the version of the aula packages (the three packages have one version: `npx aula --version`), the OS, and the browser for a problem of the player.
- **What I ran**: the command, or the smallest chapter code that shows the problem.
- **What happened**: the error text, or what was wrong on the screen or in the sound.
- **Expected**: what aula must do.
- **Workaround**: what you did in its place, if anything.

**No private content.** The report has no text, names, logos or files of the person's project, unless the person says yes. Make the smallest example, with neutral content.

## How a project adds to the skills

A project writes its own short skill. It names the skill that it wraps: "follow the skill `aula-video`" (`node_modules/@beff/aula-method/skills/aula-video/SKILL.md`), or `aula-video-research`. A project skill for both names each one, and says which request goes to which skill. It adds only what is about the project:

- **Where things are**: the folders of the videos, the kit, the project guide.
- **Sources**: what a source is, how a paragraph names it, and the place of the source files (with no place, `notes/<video>/`). `aula timeline` checks that a path is a file, not the reviewer.
- **Rules**: the project guide adds rules. A rule that replaces a rule of RULES.md names it.
- **Rubric**: extra review items, each blocking or polish, and the review that has them (the text review or the picture review).
- **Pipeline**: extra inputs, commands or gates for a step. The order of the steps does not change.
- **Gates**: the text gate (after the check of the script and the storyboard) and the watch gate. With no gate, the work continues.

The project's kit can add checks in code: its theme gives its own rules in `rules`, which adds up over the rules of the project theme (`method` of `@beff/aula-method` in the project's `theme.ts`), written on the same API. Refer to [RULES.md](RULES.md) for who changes a rule, and to [Editorial rules](reference/kits.md#editorial-rules) for how to set it.

## Set up a project

aula needs Node 22.15, or 24 or later. aula does not install Node. When `node --version` is older, put Node 24 first on `PATH`: `export PATH="$(dirname "$(npx -y node@24 -p process.execPath)"):$PATH"`. Then run `npx -y @beff/aula-cli@latest install`.

aula is a native program. npm installs it with `@beff/aula-cli`, as the optional package of the system: Linux (x64 and arm64) or macOS on Apple silicon. When the command says that the program is not installed, npm did not install the optional packages: run `npm install --include=optional`.

`install` installs the three aula packages at one version, writes `package.json`, `.gitignore` and `tsconfig.json` when they are not there, and links the skills into `.claude/skills/` and `.agents/skills/`. When a step fails, the error tells why and what to do next. Give it to the person.

A project has these files:

| File | Contents |
| --- | --- |
| `package.json` | The dependencies: the aula packages. It has no aula configuration. It has `"type": "module"`. |
| `.gitignore` | The files that git does not keep: `node_modules/`. |
| `tsconfig.json` | The TypeScript settings for the editor. aula has the same settings in it and does not read this file. Relative imports end in `.ts`. |
| The kit | A module in `shared/` that exports `theme` (type `m.ThemePart`: its colours, fonts, card and lexicon), and the parts that two or more videos use. Refer to [Kits](reference/kits.md). |
| `theme.ts` | `method`, then the `theme` of the kit, then the values of this project, laid over each other one time for all the videos. `aula.json` names it. |
| `aula.json` | The language, the theme, the title, and the playlists with their videos. The order of `videos` is the order of the list. The web app numbers the videos: do not write a number in the `title`. Refer to [The project file](reference/cli.md#the-project-file). |
| `<slug>/theme.ts` | Only for a video that changes something of the theme: it has only what this video changes. |
| `<slug>/<chapter>.ts` | One chapter module for each chapter. |
| `notes/<video>/` | The sources of the video `<video>`, if the project skill gives no other place. |

The files of a first video are in [Chapters](reference/chapters.md#the-chapter-module), [A video](reference/cli.md#a-video), [The thumbnail](reference/api.md#the-thumbnail) and [The theme of the project](reference/kits.md#the-theme-of-the-project-and-the-two-contracts).

## Update aula

1. The line `aula <version> is out of date` prints on each run until the packages are updated. An agent that another agent started does not update. It puts the line in its report. The agent that talks to the person updates.
2. Write down the version now (`npx aula --version`).
3. Run `npx -y @beff/aula-cli@latest install`.
4. Read `node_modules/@beff/aula/CHANGELOG.md`, `node_modules/@beff/aula-cli/CHANGELOG.md` and `node_modules/@beff/aula-method/CHANGELOG.md`: each section above the section of the old version.
5. Change the code of the project as the entries say. Change nothing else in a video that exists.
6. Read the skill, METHOD.md and RULES.md again: they changed too. Run `aula check` in each project, and fix the new errors with the changelogs.
