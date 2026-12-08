# CLI

The `aula` command is in `@beff/aula-cli`. Run it as `pnpm aula <command>`. `pnpm aula help` prints the usage.

A project is a folder with `index.ts`. The root of a command is the folder argument: no config file and no search. `.` means the current folder. A project folder is a list of one; a playlist folder is the list of its subprojects (and section folders). Drafts are skipped unless `--include-drafts`. `check`, `web` and `site` run on that list; `preview`, `export`, `bundle`, `script` and `timeline` need exactly one project after filtering; `tokens` takes no folder. Refer to [Getting started](./getting-started.md#make-the-project).

The name of a project is the name of its folder without the order prefix (digits and a hyphen, such as `01-`): `projects/01-from-request-to-video` is `from-request-to-video`. The prefix sets the order of the videos in the web app ([The order of the videos](./web.md#the-order-of-the-videos)). The commands print and use the name without the prefix.

## Arguments

- `<folder>` is the root: the path you pass, such as `.`, `first-video`, `examples/two-columns` or `projects/01-from-request-to-video`. A project folder has `index.ts`. For `check`, `web` and `site`, `<folder>` may also be a playlist folder.
- `<chapter>` is a chapter id, such as `01-double-the-side` (its number and the slug of its heading). It is not `title`. The title card is the first scene of the video. It shows the project title from `defineProject({ title })`. It is not a chapter and it has no chapter id. A `check` or `preview` of the whole project includes the title card.

A wrong chapter id gives a message that lists the chapter ids that you can use. Messages name files by their paths from the working directory.

Each command reads the project's modules. A result goes to the path that the command takes. A command exits with code 1 when it finds an error or cannot run. Warnings are printed, but they do not change the exit code. An error stops `preview`; a warning is advice.

## Commands

| Command | Description |
| --- | --- |
| [`check <folder> [<chapter> …] [--json] [--include-drafts]`](#check) | Every check that draws no frames, and a note for each word whose reading is not clear. It skips `draft: true` unless you pass `--include-drafts`. CI runs it. |
| [`preview <folder> <out> [<chapter>[:<line>] …] [--include-drafts]`](#preview) | PNG pictures for review: stills, motion stills and contact sheets. Needs exactly one project after filtering. |
| [`export <folder> <file.mp4> [--srt <file.srt>] [--include-drafts]`](#export) | The video file to send: narrated in this run, H.264 and AAC at 1280 × 720 and 60 fps, with the captions as a subtitle track. It plays in browsers, chat apps and video players. Needs exactly one project after filtering. |
| [`web <folder> [--port N] [--host H] [--include-drafts]`](./web.md) | The web app for a project or playlist folder. Pass `.` for the current folder. Do not point it at a monorepo root that also holds kits. It skips drafts unless you pass `--include-drafts`. `--host` defaults to `127.0.0.1`. Use `0.0.0.0` to listen on all interfaces. |
| [`bundle <folder> <file.zip> [--include-drafts]`](#bundle) | The project zip: the project folder, and the packages that it imports. Send it when the receiver must edit the video. Needs exactly one project after filtering. |
| [`script <folder> [<chapter> …] [--include-drafts]`](#script-and-timeline) | The review script: each chapter with its length, each spoken beat and what is on screen. |
| [`timeline <folder> [<chapter> …] [--json] [--include-drafts]`](#script-and-timeline) | Prints each paragraph with its notes, each `say` and each move, with its line, its second and its note, and the [pace](#the-pace-report) of each chapter and of the video. |
| [`tokens`](#tokens) | Kokoro v1.0's token ids of texts. For the training data of the aula-voice narrator. |

`check`, `script`, `preview` and `timeline` do not narrate.
`export` narrates in its run.
After the order pass, `check` times the moves on the clock of the narrator (`time`, with no audio).
`script`, `preview` and `timeline` use the same clock.
The narrator is aula-voice on WebAssembly.
aula keeps no narration on disk.
`aula web` narrates in the browser (aula-voice in a worker of the page).
The browser keeps no narration either.
Refer to [Narration](./narration.md#word-timings).

## check

`check` runs the text rules on each chapter that loads. When there is no error, it runs the moves of each chapter in order, with no clock (the order pass): each animation jumps to its end, and the engine checks look at the picture after each play. Then the paragraph checks of the kit run one time, with what was on screen. When there is still no error, it times the moves on the narrator's clock (`time`, no audio) with no frames (`lint: true`), and prints the timing warnings: each move that the narration waits for 1 second or more, and each move that runs 3 times its Manim length or more. Those are the same warnings as `aula preview`. It writes no files.

The folder is the root. Pass `.` for the current folder. `aula check` finds projects the same way as [`aula web`](./web.md) and `aula site`. A project folder gives one project. A playlist folder gives the projects in its subfolders. The command skips drafts unless you pass `--include-drafts`. For each draft that it skips, it prints one line. It prints the result for each project that it checks. If any project fails, the exit code is 1. If every project is a draft, the exit code is 0. You can pass chapter ids only when the folder gives one project. If the folder has no project, the message is the same as for `aula web`.

When the folder lists more than one project, `check` prints progress on stderr: one line `checking N/M <folder>` before each project, in the same count for drafts that it skips. At the end it prints a short summary on stderr: how many projects passed, failed and were skipped, and the total time. A single-project run does not print those lines. Progress and the summary stay on stderr so `--json` on stdout stays valid. The projects run at the same time, up to the CPU count. Each project's result still prints in playlist order.

- With chapter ids, it runs the code of only those chapters. The text rules always run on the whole project. It prints only the findings of those chapters, and only their errors change the result. When the other chapters have findings, one line gives their count: `other chapters: N errors, M warnings`.
- **Sources**: a paragraph check can ask if a path, from the working directory, is a file. The paragraph of `@beff/aula-method` reports each path in its `sources` that is not a file. Run `check` from the folder that the paths start from. Refer to [Kits](./kits.md#check-the-sources).
- A chapter that does not load is an error finding, with its load error. `check` still checks the other chapters.
- **Narration waits, slow moves, long paragraphs, fast chapters and held pictures**: when the order pass has no error, `check` times the moves and prints them. Refer to [Chapters](./chapters.md#how-long-a-move-takes).
- **Clips**: `check` reads the header of the file of each [`embed`](./chapters.md#clips-between-says) (its format, its codec and its length), and reports at the line that gave the path (refer to [Files](./api.md#files)) a file that is missing (`asset-missing`), outside its owner root (`asset-outside`), in a format that aula does not play (`asset-kind`), above 50 MB or with no length (`asset-file`). It warns when the `say` above an `embed` does not end a sentence.
- **Pictures**: `check` reads each file of an [`m.Image`](./api.md#images) and reports at the line that gave the path, with the codes of [Files](./api.md#files), a file that is missing, outside its owner root, in a format that aula does not draw, a picture that depends on the viewer (an animated WebP, an EXIF rotation, an SVG with text or a script), above 10 MB or above 36 million pixels.
- **Safe area**: after each move, `check` warns when a text or a shape of the content is out of the safe area: the frame less the margin of the camera modes, and clear of the docked heading by the same margin (`layout-frame`). The rule is the same for every camera mode, so the mode never changes the findings. Refer to [Chapters](./chapters.md#safe-area).
- **Open moves**: a ``` show`note``25%` ``` with no move function runs as a hold. It is not a finding. `check` counts the open moves. With chapters, it counts only the open moves of those chapters.

The text rules:

- The project title, each chapter heading and each paragraph have words that the narrator can say.
- **Music**: when the folder gives more than one project, `check` warns when two of them have the same music seed, or get the same music bed. Refer to [Narration](./narration.md#the-music-bed).
- Each chapter has a metaphor.
- Each chapter has a camera mode (`camera`), and it is one of the modes. Refer to [Chapters](./chapters.md#camera-modes).
- Each paragraph has a minimum of one move.
- **Sparse pictures**: when a chapter has more than two spoken lines for each picture change (`show` or `embed`), `check` warns (`sparse-pictures`). When two or more spoken lines in a row have no new picture, it warns (`held-picture-says`). These two warnings need no narrator clock: they run with the other text rules. When one picture covers two or more spoken lines for more than 14 seconds of speech, it warns (`held-picture-speech`). The seconds come from the narrator's word times, so this warning comes with the timing warnings. A short quiet hold with no speech does not warn.

Style rules belong to the kit. A kit reports them from a paragraph check or with `s.warn`, and `check` prints them. Refer to [Kits](./kits.md#editorial-rules).

`check` prints the findings, then one line for the project: `<name>: N errors, M warnings, T open moves`. With chapters, N and M count only the findings of those chapters.

After the findings, `check` prints a note for each word of the narration whose reading is not clear: a word that no dictionary has, and a word whose reading the context decides. A note is one line, and it is not a finding: it does not change N, M or the exit code. With chapters, the notes are those of the narration of those chapters. `preview` and `export` do not print the notes. Refer to [Narration](./narration.md#words-whose-reading-is-not-clear).

```
note: "Lottie": no dictionary has it, and eSpeak NG says /lˈɒti/ (2 uses, the first at chapters/drawing.ts:172)
1 note: a note is not an error. Give each word its reading with pronounce or in the project lexicon
```

`check --json` prints one JSON object in place of the text, for a program or an agent: `name`, `errors`, `warnings`, `openMoves`, `others` (the counts of the other chapters), `findings` (the diagnostics) and `notes`. Each finding has a stable `code` (for example `show-no-timing` or `method-no-mechanism`): assert on `code`, never on `message` — the text of a message can change in any release. A kit's own findings use the `code` that the kit gives. Each note has `word`, `kind` (`"unknown"` or `"ambiguous"`), `reading` (phonemes for an unknown word, words for an ambiguous word), `uses` and `place` (`file:line` of the first use, or `null` for the title). The exit code is the same as without `--json`.

## preview

`preview` runs `check` on its chapters and prints the findings. When there is no error, it draws the chapters on the predicted clock, with the narration waits. It does not narrate. An open move is drawn as a hold. Then it prints the narration-wait warnings: one for each move that the narration waits for 1 second or more, and the slow-move warnings: one for each move that runs 3 times its Manim length, or more. Refer to [Chapters](./chapters.md#how-long-a-move-takes).

The pictures are PNG files of the frames of the scene, at the frames that the engine gives. aula needs no video tool.

- With chapters, it prints only the findings of those chapters, as `check` does, and times only those chapters. An error in another chapter, also a chapter whose `rows` does not load, does not stop it. When a syntax or import error in another chapter module stops Node from loading `index.ts`, the diagnostic says `stopped by an error in <chapter>: …`.
- With no chapter, it draws all the chapters of the project.
- `<chapter>:<line>` draws only the paragraph that holds line `<line>` of the chapter module: the frames from the start of that paragraph to the start of the next one. This is the cheapest picture of one move.
- It deletes the old contents of each chapter folder that it writes.
- It prints the paths that it wrote, one on each line.

For each chapter, it writes the folder `<out>/<chapter>/`, or `<out>/<chapter>-L<line>/`:

| File | Contents |
| --- | --- |
| `moves.md` | The full chapter timeline: the metaphor and the camera mode, then each `say` and move with its line, its second, its words and its note (and each [`embed`](./chapters.md#clips-between-says)). Stills stay in `stills/`, named by line. |
| `stills/L0131.png` | One still for each move, at its end state: the last frame before the next move starts, or before the end of the chapter. The name is the line of the move in the chapter module. |
| `stills/sheet-00.png` | Contact sheets (3 × 3) of the stills. |
| `motion/t012.5s.png` | One frame every 0.5 seconds (frame `floor(k × 60 / 2)`). The name is the second of the chapter. Open one at full size when a sheet is too small to read. |
| `motion/sheet-00.png` | Contact sheets (4 × 4) of these frames. |

Each still and each motion still shows the edge of the [safe area](./chapters.md#safe-area) as a thin blue dashed line. Keep the content inside it. The guide is only in the pictures of `preview`: `export` and `aula web` do not draw it.

Give the chapter folders to a reviewer, with the output of `script` and `timeline`. Refer to the picture review of [REVIEW.md](../../packages/aula-method/REVIEW.md#the-picture-review).

## export

`export` writes one MP4 file that plays everywhere. Send it to a person who only watches the video. It has one format, with no options: H.264 video at 1280 × 720 and 60 fps (`yuv420p`), AAC-LC audio at 48 kHz, 256 kb/s, mono, and the index at the start of the file (`+faststart`).

```bash
pnpm aula export first-video out/first-video.mp4
```

1. It runs `check` on the whole project and prints the findings. An error or an open move stops it, so an unfinished video is never exported.
2. It narrates the script with aula-voice (the voice `bf_emma`), as `aula web` does. The narration is the clock of the video: each move starts on its spoken word, as in `aula web`. It makes the cues in parallel on the worker pool (up to one worker for each core), with the same bytes as one process. It prints one line for each cue, in the order of the script. It keeps no narration on disk.
3. It draws each chapter on the narration, in parallel (one task on the worker pool for each chapter), and encodes it with `ffmpeg`. The engine records the scene at 60 fps, and the renderer samples and draws it at 60 fps. For a project with [clips](./chapters.md#clips-between-says), `ffmpeg` also lays each video, or the picture of each sound, over the chapter at the second of its `embed`, fitted to 1280 × 720 on the background of the theme, and mixes its sound into the silence of the narration (the narration and the sound of each clip are resampled to 48 kHz mono before the mix, so a clip keeps its top band). A project with no clip is encoded as before.
4. It puts the narration waits into the audio as silence. The engine mixes the audio of each chapter (the narration, and for a project with `music: { seed }` the [music bed](./narration.md#the-music-bed) under it) and joins the chapters. The mix goes to `ffmpeg` as 32-bit float samples, with no clipping and no rounding. `ffmpeg` resamples it once from 24 kHz to 48 kHz with a long filter and encodes it as AAC-LC at 256 kb/s, mono. With music it prints `Music: <bed> (seed "<seed>")`. It prints the length of the narration, and stops when the video and the narration differ by more than one frame.
5. It puts the captions into the MP4 as a subtitle track: the written words of the narration, on the same clock as the picture and the audio (narration waits included), the same cues as the captions of the web player. The track has the codec `mov_text` (the subtitle codec of MP4), the language of the narration, and the `default` flag. The language is `NARRATION_LANGUAGE` in `packages/aula-narration/src/aula-voice.ts` (a BCP 47 tag, `en-GB` today), as its ISO 639-2 code (`eng`). It prints the MP4 path.

With `--srt <file.srt>`, it also writes the same cues to that path as an SRT file (UTF-8, no BOM), for example for a YouTube upload, and prints that path. The path must end with `.srt`. Without `--srt`, `export` writes the MP4 and no other file.

```bash
pnpm aula export first-video out/first-video.mp4 --srt out/first-video.srt
```

The video has the title card and each chapter in order. The captions are soft: they are not burned into the frames. `mov_text` holds plain text only, with no style and no position. Some players do not show a subtitle track until the viewer turns it on, even with the `default` flag.

Requirements: `ffmpeg` on the `PATH` (aula does not install it), and the [narration requirements](./narration.md#requirements). When ffmpeg is not on the `PATH`, `export` stops before the narration, with the error `ffmpeg is not on the PATH`.

## bundle

`bundle` writes the project zip, to give a video to a person who edits it, or to host it. To send a video that a person only watches, use [`export`](#export). The web app opens the zip and builds the video in the browser, as it builds a folder. Refer to [Web app](./web.md#project-zips).

```bash
pnpm aula bundle first-video out/first-video.zip
```

The zip is the project folder, with its packages:

- The files of the project folder, at the root of the zip: `index.ts`, the chapter modules, the notes and the pictures. Hidden files stay out.
- `node_modules/<name>/` for each package that the project imports, such as its kit: the modules that the project uses, the asset files of the package (the extensions of [Files](./api.md#files): its pictures, clips and fonts), and the `package.json` of the package. The command finds them with a bundle run, so the list is always complete. A kit that is a package of a pnpm or npm workspace is there too, as a package from npm.

The zip has no root `package.json` and no other configuration.

A project imports only the files of its own folder and packages. When a project imports a file that is outside its folder and in no package, `bundle` stops and names the file.

`@beff/aula` and `@beff/aula-method` are not in the zip: the web app provides them. A zip uses the engine of the web app that opens it. When the API of `@beff/aula` changes, an old zip can stop working. Its source is in the zip, so you can fix it.

To edit a zip that you get, unzip it and open the folder with `aula web <folder>`.

`bundle` prints the path of the zip, the file count and the size.

## site

`site` makes a website of the projects of a folder, to host them. The page lists the videos in order, narrates and plays the one that you choose, and needs no server code: any static host serves it.

```bash
pnpm aula site videos site-out
pnpm aula site videos site-out --title "My videos" --base /my-videos/
```

The first folder is the root (a project or a playlist of projects — the same folder `aula web` would take; not a monorepo root that also holds kits). The order, the titles and the sections are those of [`aula web`](./web.md#the-order-of-the-videos). `site` writes the website into the second folder. Only that folder as a whole is the output: its files and names can change. Refer to [Web app](./web.md#a-site-of-a-playlist-folder). The first run that needs the narrator downloads the model (about 34 MB).

Options: `--title <text>` is the title of the page (default: the name of the folder). `--base <path>` is the path that the site has on its host, such as `/my-videos/`. It must start and end with `/`. With no `--base`, every URL of the site is relative to the page, so the site works in any folder of a host. `--include-drafts` keeps projects with `draft: true` in the list. `aula check` and `aula web` use the same flag. `--copy-assets` copies the voice files and the music stems that the projects use from the asset cache into `<out>/aula-assets/`, and the page loads them from there, so the site works with no network to aula's hosts. With no `--copy-assets`, the page loads them from aula's hosts. `--voice <voice>` is the voice of "Use recommended" in the player for each project, in place of its `recommendedNarrator` (a page that cannot run it plays aula-voice). With `--copy-assets`, the site also has the Phonon files of each project that recommends a Phonon voice, and of the `--voice` voice. The output folder must be outside the root folder. Files of an older run in it (the site's own files) are replaced.

Each video has its own page, `<out>/<video>/index.html`, where `<video>` is the name of the project: its URL opens that video, ready to play. A click on a video in the list changes the URL of the page. Each video page has the title of the video and Open Graph tags (`og:title`, and `og:description` from its first paragraph). Refer to [Web app](./web.md#a-site-of-a-playlist-folder).

`site` prints the output folder, the number of projects and files, and the size.

The public website is made in this way: the Pages workflow runs `aula site projects/ <out>`.

## script and timeline

- `script` prints the review script for people: the video title and total length, each chapter with its length, and each beat in order (the spoken words in quotes, then one `On screen:` line with the notes of that `say`; an `embed` is a beat with its note). With no chapter ids, it prints the whole video (without the title card). Redirect to a file with `> file` (no `--out` flag). The engine gives the time of each say and each embed. The CLI only writes the text.
- `timeline` prints the storyboard header, then for each chapter (all, or the given chapter ids) its file, its metaphor (`Metaphor: …`) and its [camera mode](./chapters.md#camera-modes) (`Camera: drift`), and each paragraph with its notes, each `say` and each move, with its line, its second and its note. The seconds are on the predicted clock, with the narration waits, as in `preview`. It is the agent view: mechanism, sources and storyboard stay here. After each chapter, and at the end for the video, it prints the [pace report](#the-pace-report).
- Both commands load the same timed chapters on the engine clock. `<chapter>` is a chapter id. It is not `title`. The title card is the first scene of the video. It is not a chapter and it has no chapter id. `preview` writes that full chapter view into `moves.md` so the picture review has the words of each move next to the stills.

### The pace report

`timeline` prints the pace of each chapter after its lines, and the pace of the video (the chapters that it prints) at the end. `timeline --json` prints only these numbers and the camera mode of each chapter, as one JSON object: `{ "title", "chapters": [{ "name", "heading", "camera", "pace" }], "video" }`. `check` does not print the report: it keeps only its [density warnings](./chapters.md), which use the same numbers.

```text
Pace: 170 words a minute (214 words in 1 min 16 s)
  Longest paragraph: 41 words, 12.3 s  words-set-the-clock.ts:257
  Silence: 24% (17.9 s)
  Longest silence: 1.5 s at 74.6 s  words-set-the-clock.ts:305
  Longest still picture: 8.1 s at 30.2 s  words-set-the-clock.ts:231
  Mean shot length: 5.4 s (13 shots)
  Waits: 0 (0.0 s)
```

The engine computes each number on the narrator's clock, the clock of `check`: the real narrator's spoken words ("1,024" is the words that it says) and its word times, with the pauses and the narration waits. A chapter whose narration has no word counts prints `Pace: none`.

| Number | What it is |
| --- | --- |
| Words a minute | The spoken words (the heading and the paragraphs) over the full length, pauses and waits included. |
| Longest paragraph | The paragraph that speaks the most words: its words, the seconds of its speech and its `paragraph` row. |
| Silence | The share and the seconds of the time with no speech: the pauses between cues and the waits for a move. Speech is the time from the first word of a cue to the end of its speech. The clip of an `embed` is neither. |
| Longest silence | Its length, its start (seconds from the chapter start) and its row: the heading or paragraph before it, or the move that the narration waits for. |
| Longest still picture | The longest time with no move start (the chapter start counts as a change), its start and the move that starts it. |
| Mean shot length | The mean time between the starts of two moves that follow each other, and the number of these shots. |
| Waits | The number and the total seconds of the narration waits for a move. |

For the video, the numbers are the sums of the chapters, and the longest stretches are the longest of all chapters, with the time and the row in their chapter.

## tokens

`tokens` gives Kokoro v1.0's token ids of texts: the British English phonemes of misaki's G2P (in the engine, with eSpeak NG for the words that its dictionaries do not have, and with aula's [pronunciation lexicon](./narration.md#pronunciation)), batches of at most 510 phonemes, and Kokoro's token table (`packages/aula-narration/src/tokens.ts`). It runs no model. It is for training data that must match the narration of the aula-voice narrator ([aula-voice](https://github.com/lucasavila00/aula-voice), [#434](https://github.com/lucasavila00/aula/issues/434)). Kokoro is not a narrator of aula, but its token table stays: the aula-voice narrator uses it. The token table is in the code (`packages/aula-narration/src/vocab.ts`), so the command downloads nothing.

It reads JSON lines on stdin and writes one JSON line on stdout for each:

```sh
echo '{"id": "a", "text": "It costs $5."}' | pnpm aula tokens
# {"id":"a","batches":[{"phonemes":"ɪt kˈɒsts fˈaɪv dˈɒləz.","ids":[...]}]}
```

- An input line is `{"id"?: string, "text": string}`. The output line repeats the `id`, if there is one. Blank lines are skipped.
- `batches` has one item for each model run of the text: its phonemes, and their token ids without the pad token 0 at the two ends. Most texts are one batch.
- A line that is not valid stops the command with exit code 1.

## Files

- Work files (the scene files, and for `export` the narration audio and the chapter videos) go to a new folder in the system's temporary folder. The command deletes it when it ends, also when an error stops it.
- The asset cache is `~/.cache/aula/assets/<sha256>/<file>`. The variable `AULA_CACHE` moves it. The CLI downloads a file from its host only when the file is not there, and checks its SHA-256.
- The first command that narrates or times the video downloads the narrator's weight file (about 34 MB) into the asset cache. Those commands are `check`, `script`, `timeline`, `preview`, `export` and `aula web`. The npm package has no model file. `aula web` narrates in the browser and serves the weight file to its page. The license and the attribution of the model are in its [model card](https://github.com/lucasavila00/aula-voice/releases/download/v0.2.11/MODEL_CARD.md). When the narrator cannot load, the command stops with the error. It has no other clock.
- A command with a Phonon voice (`--voice phonon/<name>`, or the project's `recommendedNarrator`) downloads the Phonon model (about 65 MB) and the file of the voice into the asset cache, on top of aula-voice's weight file: aula-voice gives the word times of each voice. `aula web` serves the files of each voice to its page. Refer to [Narration](./narration.md#voices).
- The first command that needs the music of a project downloads the stems of its bed (4 files of 1.7 MB) from their host into the asset cache. Those commands are `export` and `aula web` (when the page asks for them). `aula site` writes no stems (the page loads them from the host), unless you pass `--copy-assets`. Refer to [Narration](./narration.md#the-music-bed).
- Results go to the paths that the commands take: `preview` writes to `<out>`, `export` writes `<file.mp4>`, and `bundle` writes `<file.zip>`.

## Diagnostics

Every command prints problems in one format: JS errors, engine rules, kit findings, and command failures. This chapter has a `say` before the first `paragraph`:

```ts
import { defineChapter, say } from "@beff/aula";

export default defineChapter({
  heading: "Say first",
  metaphor: "a sheet",
  camera: "off",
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
