# CLI

The `aula` command is in `@beff/aula-cli`. Run it as `pnpm aula <command>`. `aula help` (or `aula --help`) prints the list of the commands, and `aula <command> --help` (or `aula help <command>`) prints the arguments and the options of one command. `aula --version` prints the version of `@beff/aula-cli`. `aula` with no command prints the list on stderr and exits with code 1.

## Arguments

- `<folder>` is the root: the path you pass, such as `.` (the current folder), `first-video` or `projects/en`. A command loads the entry module its nearest `aula.json` declares (the next bullet), or `<folder>/index.ts` with none: no folder scan. Its default export is `AulaVideo(...)` (one video) or `AulaSeries(...)` (the videos that it imports, in the order of `videos`; refer to [API](./api.md#a-series-aulaseries) and [Getting started](./getting-started.md#lay-out-the-videos)). With no `index.ts`, a command stops with `no index.ts in <folder>: export default AulaVideo(...) or AulaSeries(...)`. `check`, `web` and `site` run on every video. `tokens` takes no folder, or one video to read the texts with its lexicon.
- `aula.json` beside a root folder declares that root (#1427): `{ "entry": "./index.ts", "theme": "./theme.ts", "language": "en" }`, three required fields, and the optional `bundle` ([`site`](#site)) — any other field, or a missing one, is an error (`bad-aula-json`, with the error of the format). `entry` is the root's entry module and `theme` its theme module (#1435, #1433), paths relative to the file; no file name is special, and the composition of a video's theme is `m.theme`, then that theme module, then the `theme` parts of its series and its own ([Kits](./kits.md#the-theme-of-the-root-and-the-two-contracts)). `theme` may instead be a package specifier (#1444): any value that does not start with `./` or `../` is resolved like an import from the folder of the file (`exports` included), as in `{ "entry": "./index.ts", "theme": "my-kit/theme", "language": "en" }`, where the kit exposes its theme as the default export of that subpath. `entry` stays a relative path. A specifier that does not resolve, or whose default export is not a theme part, is a `bad-entry` error naming the specifier. `language` is the language of the narration of every video of the root (#1429): `"en"` for English, `"pt-BR"` for Brazilian Portuguese (#1449) or `"es-419"` for Latin American Spanish (#1418); any other value is an error naming the `aula.json` (`bad-aula-json`). It is not in the theme: it picks the model and the phonemizer of the narrator for the whole root (refer to [Narration](./narration.md#languages)). From the folder given, aula looks for `aula.json` there and then in each parent, and stops at the first folder with a `.git` (that folder's own `aula.json` is read first) or at the filesystem root; the nearest file wins, and aula never looks for a parent `index.ts`. When one is found, the folder given must be its folder: otherwise the command fails and runs nothing, with the command that selects its video on the root, such as `error[not-root]: fixtures/first-video is not the root that fixtures/aula.json declares: run aula check fixtures --video first-video`. A nested folder with its own `aula.json` is its own root. With no `aula.json` found, the command loads `<folder>/index.ts` with no root theme, as before.
- `--video <id>` picks one video of a series. `preview`, `export` and `timeline` need one video, so on a series with no `--video` they stop and list the ids. `check` with no `--video` on a series checks every video and takes no chapters; with `--video`, it checks only that video (and chapters are allowed with it), loaded from the series module the folder gives, so the root theme and the `warningsAreErrors` of the series apply to it. Chapter names with no `--video` on a series stop `check` with the same give-`--video` message and the list of ids. On a folder that gives one video, `--video` must name that video, as in the other commands. The id is the `id` of `AulaVideo({ id })`. Use `--video` for a video of a series: a command on the folder of the video itself uses only the fields of that video (its own `warningsAreErrors` for `check`, and no root theme), so the video does not get the `theme`, `card`, `fonts`, `lexicon`, voice and pauses of its series ([API](./api.md#a-series-aulaseries)). No command looks for a series folder above the folder it is given. With an `aula.json` above it, the command refuses instead of running on the folder given (the bullet before this one).
- `<chapter>` is a chapter name: its `id` from `AulaChapter({ id })`, such as `double-the-side`. The name has no number, so it stays when the order of `chapters` changes. The title card is the first scene of the video, but it is not a chapter: `title` is not a chapter name. A `check` or `preview` of the whole video includes the title card.
- `--include-drafts` keeps the videos with `draft: true`. With no flag, each command skips them. `site` only hides a draft: its code stays in the files of the site ([Draft videos](./web.md#draft-videos)).
- `--voice <voice>` gives the voice of the run of `export`: `aula/aula` or `phonon/<name>`. With no `--voice`, the voice is the narrator of the theme of the video (`theme.narration.narrator`: its own part, else the nearest series above it that gives one, else `aula/aula`). `check`, `timeline` and `preview` take no `--voice` and do not read the narrator of the theme (#1384): they time the narration only with the durations of aula-voice. Refer to [Narration](./narration.md#voices).

A wrong chapter name gives a message that lists the chapter names that you can use. Messages name files by their paths from the working directory.

The CLI reads the arguments of each command from one table in the code (`packages/aula-cli/src/args.ts`), so each argument error has one form, with the hint ``run `aula <command> --help` ``:

| Error | Example |
| --- | --- |
| A missing argument | `error[wrong-argument]: missing <out>` |
| An extra argument | `error[wrong-argument]: unexpected argument extra` |
| An unknown option, long or short | `error[wrong-argument]: unknown option -j` |
| An option two times | `error[wrong-argument]: --json is given two times` |
| An option of another command | `error[wrong-argument]: aula check takes no --voice` |
| An option with no value | `error[wrong-argument]: missing <port> after --port` |
| A folder that is not the root its `aula.json` declares | `error[not-root]: fixtures/first-video is not the root that fixtures/aula.json declares: run aula check fixtures --video first-video` |
| A malformed `aula.json` | `error[bad-aula-json]: fixtures/aula.json: (extra) extra property. Allowed: "bundle", "entry", "language", "theme", received: 1` |

Each command reads the video's modules. A result goes to the path that the command takes. A command exits with code 1 when it finds an error or cannot run. Warnings do not change the exit code, except in `check` with the warnings-are-errors mode (#1409, refer to [`check`](#check)): there each warning counts as an error and the exit code is 1. An error stops `preview`; a warning is advice.

## Commands

| Command | Description |
| --- | --- |
| [`aula check <folder> [<chapter> ...] [--video <id>] [--json] [--include-drafts]`](#check) | The gate: every check that draws no frames, on every video of the folder, or on the one video `--video` names. Only the findings, the notes and the count line. CI runs it. |
| [`aula timeline <folder> [<chapter>[:<line>] ...] [--json] [--video <id>] [--include-drafts]`](#timeline) | The video as text, for the agent: each item with its line and its second, the findings of `check` under their items, the notes, the [pace](#the-pace-report) and the count line. |
| [`aula preview <folder> <out> [<chapter>[:<line>] ...] [--video <id>] [--include-drafts] [--no-guides]`](#preview) | The pictures: PNG stills, motion stills and contact sheets. |
| [`aula export <folder> <file.mp4> [--srt <file.srt>] [--notice <text>] [--resolution <720|1080|1440|2160>] [--fps <30|60>] [--video <id>] [--include-drafts] [--voice <voice>]`](#export) | The video file to send to a person, never a check: narrated in this run, H.264 and AAC at 1280 × 720 and 60 fps by default, with the captions as a subtitle track. It plays in browsers, chat apps and video players. |
| [`aula web <folder> [--port <port>] [--host <host>] [--include-drafts]`](./web.md) | The web app for a video or a series. Do not point it at a monorepo root that also holds kits. `--host` defaults to `127.0.0.1`. Use `0.0.0.0` to listen on all interfaces. After each change of the files, it prints one line for each fact that it saw: a video added or removed, a new order or new titles in the list, the changed files of each video, and each changed file that no video folder holds. |
| [`aula site <folder> <out> [--base <path>] [--include-drafts] [--copy-assets]`](#site) | A website of the videos of the folder, as plain files for any static host. |
| [`aula tokens [<folder>] [--language <language>] [--video <id>] [--include-drafts]`](#tokens) | Kokoro v1.0's token ids of texts. For the training data of the aula-voice narrator, and with a folder, to test a reading with the lexicon of the video. |

`check`, `timeline` and `preview` do not narrate and make no audio. They time the moves only on the predicted clock (#1362, #1384: aula-voice's duration predictor alone, with no sound head and with no other voice), whatever the narrator of the theme, so their result does not change with the voice of a run, and a check of a whole series is fast. The predicted clock is close to the clock of the sound, so a timing finding near a limit can move by the difference between the two clocks. `export` narrates in its run, and `aula web` in the browser. aula keeps no narration sound on disk. Refer to [Narration](./narration.md#word-timings).

The clock of each cue (its word times and its length) is kept between runs in `node_modules/.cache/aula/cues/` of the aula install. The key of a cue is its voice, its words and its pauses, so the next `check`, `timeline` or `preview` times only the cues that changed; their predicted clocks have no voice in their key, because the predicted clock is the same for each voice. A new version of aula times each cue again. An entry that does not parse stops the command with its path: delete `node_modules/.cache/aula` to clear the kept cues. A source checkout of aula keeps nothing.

## What to use for each check

`export` is only to give a file to a person. Never use it to check the work. It is the slowest command: it narrates the whole video, draws each frame at the frame rate of the export (60 fps by default) and encodes the file with `ffmpeg`. It shows nothing that the other commands do not show: `check`, `preview`, `export` and the web app draw the same picture (refer to [Chapters](./chapters.md)), and `export` and the web app use the same mixer.

| To check | Use | Not |
| --- | --- | --- |
| is it clean? (errors, open moves, timing warnings), every video | `aula check` | `export` |
| the text, the moves in time order, and each finding at its item | `aula timeline` | `export` |
| the pictures | `aula preview` (stills, motion stills, contact sheets) | `export` |
| the narration and the whole video, with sound | the person, in `aula web` (refer to [Watch](../../packages/aula-method/METHOD.md#watch)) | `export` |

## check

`check` runs the text rules on each chapter that loads. When there is no error, it runs the moves of each chapter in order, with no clock (the order pass): each animation jumps to its end, and the rules of the theme (`theme.ruleSet`, refer to [Kits](./kits.md#editorial-rules)) see the picture after each animation, each paragraph after its last move and the chapter at its end. The predicted clock (#1362: aula-voice's duration predictor alone, with no audio and with no other voice) times the cues while the order pass runs, and the order pass lets the worker pool run between chapters. When there is still no error, it runs the moves on that clock with no frames (`lint: true`), and the rules of the theme see the seconds of each move and of each paragraph. Last, the rules see the videos of the folder one time. It makes no sound, and it writes no files.

The core has no style rule: the engine reports only its errors (the codes of the chapter items, the files, the fonts, the narration and `slide-empty`). The style rules are in [`@beff/aula-method`](../../packages/aula-method/RULES.md), and the theme of the method gives them (`method()` in the root's `theme.ts`, named by its `aula.json`). The rules below with a code of [The rules of `@beff/aula-method`](#finding-codes) run only with them.

`aula check` finds the videos the same way as [`aula web`](./web.md) and `aula site`: a video, or the videos of a series and of its nested series, in the order of `videos`. For each draft that it skips, it prints one line. It prints the result for each video that it checks. If any video fails, the exit code is 1. If every video is a draft, the exit code is 0. You can pass chapter names when the folder is one video, or with `--video <id>` on a series: then `check` checks only that video, loaded from the series module the folder gives, so the root theme and the `warningsAreErrors` of the series apply to it, and it prints no progress lines. With no `--video`, a series is checked every video and chapter names stop with an error that lists the ids of the videos and says to give `--video <id>`, as `timeline` does. `--video` must name a video that the folder gives (on a folder of one video, that video), and naming a draft needs `--include-drafts`, as in `timeline`, `preview` and `export`.

When the folder lists more than one video and no `--video` picks one, `check` prints progress on stderr: one line `checking N/M <id>` before each video, in the same count for drafts that it skips. Each result prints as its video finishes, headed on stderr by a line `checked N/M <id>, <time>` with that video's time (a skipped draft prints `skipped N/M <id>, <time>` and its skip line at once, before any video still running). At the end it prints a short summary on stderr: how many videos passed, failed and were skipped, and the total time. A single-video run does not print those lines. Progress, the per-video lines and the summary stay on stderr so `--json` on stdout stays valid. The videos run at the same time, up to the CPU count.

- With chapter ids, it reads and runs the code of only those chapters: the `timeline` of another chapter is not called. This is for the subagent that writes one chapter: it checks only its own work, and a half-written chapter of another subagent does not stop it. It prints only the findings of those chapters, and only their errors change the result.
- **Sources**: a rule can ask if a path, from the working directory, is a file. The rules of `@beff/aula-method` report each path in the `sources` of a paragraph that is not a file. Run `check` from the folder that the paths start from. Refer to [Kits](./kits.md#check-the-sources).
- A chapter whose code throws is an error finding, with its error. Its message starts with `video <id>, chapter <id>: ` (the title card is chapter `title`). `check` still checks the other chapters.
- **Narration waits, slow moves, long paragraphs, fast chapters and held pictures**: when the order pass has no error, `check` times the moves, and the rules of the method warn. Refer to [Chapters](./chapters.md#how-long-a-move-takes).
- **Clips**: `check` reads the header of the file of each [`embed`](./chapters.md#clips-between-says) (its format, its codec and its length), and reports at the line of the `embed` a file in a format that aula does not play (`asset-kind`), above 50 MB or with no length (`asset-file`). An import of a file that is not there stops at the line of the import (`import-missing`, refer to [Files](./api.md#files)). The rules of the method warn when the `say` above an `embed` does not end a sentence.
- **Pictures**: `check` reads each file of an [`m.Image`](./api.md#images) and reports at the line of the call, with the codes of [Files](./api.md#files), a file in a format that aula does not draw, a picture that depends on the viewer (an animated WebP, an EXIF rotation, an SVG with text or a script), above 10 MB or above 36 million pixels.
- **Safe area**: after each animation, the rules of the method warn when a text or a shape of the content is out of the [safe area](./chapters.md#safe-area) (`layout-frame`), or in the band of the [notice](./kits.md#the-notice) of the video (`notice-overlap`), or when a text is in the [caption band](./chapters.md#caption-band) (`caption-overlap`).
- **Open moves**: a ``` show`note``25%` ``` with no move function runs as a hold. It is not a finding. `check` counts the open moves. With chapters, it counts only the open moves of those chapters.

The text rules:

- The video title, each chapter heading and each paragraph have words that the narrator can say.
- Each chapter has a camera mode (`camera`), and it is one of the modes. Refer to [Chapters](./chapters.md#camera-modes).

The rules of the method on the text (with the rules of the method in the theme):

- **Music**: when the folder gives more than one video, two of them with the same music seed, or with the same music bed, are a warning. Refer to [Narration](./narration.md#the-music-bed).
- Each chapter has a metaphor, and each paragraph a minimum of one move.
- **Sparse pictures**: a chapter with more than two spoken lines for each picture change (`show` or `embed`) is a warning (`sparse-pictures`), and so are two or more spoken lines in a row with no new picture (`held-picture-says`). One picture over two or more spoken lines for more than 14 seconds of speech is a warning (`held-picture-speech`). Its seconds come from the narrator's word times, so it comes with the timing warnings. A short quiet hold with no speech does not warn.

Style rules belong to the kit: the rules of its theme, and `s.warn` in a component. `check` prints their findings. Refer to [Kits](./kits.md#editorial-rules).

`check` prints the findings in the order of [`timeline`](#timeline), then one line for the project, the count line: `<name>: N errors, M warnings, T open moves`. With chapters, N and M count only the findings of those chapters. `timeline` and `preview` end with the same line. `check` and `timeline` read one model of the video, so the first line of a finding (`warning[<code>]: …`) is the same in the two commands: search for it in the output of `timeline` to see its item.

With the warnings-are-errors mode (#1409: `warningsAreErrors: true` on the video, or on the nearest series above it; refer to [API](./api.md#a-series-aulaseries)), `check` reports each warning as an error instead: it prints as `error[<code>]: …`, N counts it, `check --json` gives `severity: "error"`, and the exit code is 1 when there is one. A rule that is off gives no finding, so it gives no error either; a note is not a warning and does not change. The mode is a field of the video, not a flag, so a local `check` and CI see the same errors. `timeline`, `preview` and `export` do not take it: there the warnings stay warnings, with the same count line as before.

After the findings, `check` prints a note for each word of the narration whose reading is not clear: a word that no dictionary has, and a word whose reading the context decides. A note is one line, and it is not a finding: it does not change N, M or the exit code. With chapters, the notes are those of the narration of those chapters. `timeline` prints each note under the item of its first use. `preview` and `export` do not print the notes. Refer to [Narration](./narration.md#words-whose-reading-is-not-clear).

```
note: "Lottie": no dictionary has it, and eSpeak NG says /lˈɒti/ (2 uses, the first at chapters/drawing.ts:172)
1 note: a note is not an error. Give each word its reading with pronounce or in the video lexicon
```

`check --json` prints one JSON object in place of the text, for a program or an agent: `name`, `errors`, `warnings`, `openMoves`, `findings` (the diagnostics) and `notes`. Each finding has a stable `code` (for example `show-no-timing` or `method-no-mechanism`): assert on `code`, never on `message` — the text of a message can change in any release. A kit's own findings use the `code` that the kit gives. Each note has `word`, `kind` (`"unknown"`, `"ambiguous"`, `"provider"` or `"missing-data"`), `reading` (phonemes for an unknown word, words for an ambiguous word, the provider with no reading for a provider note, and the missing data for a missing-data note, whose `word` is the language and whose `uses` are its cues), `uses` and `place` (`file:line` of the first use, or `null` for the title). The exit code is the same as without `--json`.

## preview

`preview` draws the pictures. It runs the order pass of `check` on its chapters as its gate: on an error, it prints the errors and stops. When there is no error, it draws the chapters on the narrator's clock, with the narration waits. An open move is drawn as a hold. It prints no warnings and no notes: run [`timeline`](#timeline) to see them under their items.

The pictures are PNG files of the frames of the scene, at the frames that the engine gives. aula needs no video tool.

- With chapters, it reads, times and draws only those chapters: the `timeline` of another chapter is not called. A syntax or import error in a module stops Node from loading `index.ts`: that is Node's own error, at its line.
- With no chapter, it draws all the chapters of the video.
- `<chapter>:<line>` draws only the paragraph that holds line `<line>` of the chapter module: the frames from the start of that paragraph to the start of the next one. This is the cheapest picture of one move.
- It deletes the old contents of each chapter folder that it writes. It writes only PNG files.
- It prints the paths of the contact sheets, one on each line, then the count line of `check`. A count that is not zero tells you to run `timeline`.

For each chapter, it writes the folder `<out>/<chapter>/`, or `<out>/<chapter>-L<line>/`:

| File | Contents |
| --- | --- |
| `stills/L0131.png` | One still for each move, at its end state: the last frame before the next move starts, or before the end of the chapter. The name is the line of the move in the chapter module. The still of an `embed` item is `stills/E0131.png`. |
| `stills/sheet-00.png` | Contact sheets (3 × 3) of the stills. |
| `motion/t012.5s.png` | One frame every 0.5 seconds (frame `floor(k × 60 / 2)`). The name is the second of the chapter. Open one at full size when a sheet is too small to read. |
| `motion/sheet-00.png` | Contact sheets (4 × 4) of these frames. |

Each still and each motion still shows the edge of the safe area as a thin blue dashed line, and the top of the caption band as a thin amber dashed line. Keep the content inside it. The guide is only in the pictures of `preview`: `export` and `aula web` do not draw it. With `--no-guides`, `preview` leaves the guides out, and each still is the frame as the player and the export show it, for example to show a still to a person.

```bash
pnpm aula preview fixtures out --video first-video --no-guides
```

A reviewer opens the contact sheets of the chapter folders, then runs `timeline` on the chapter. Refer to the picture review of [REVIEW.md](../../packages/aula-method/REVIEW.md#the-picture-review).

## export

`export` writes one MP4 file that plays everywhere. Send it to a person who only watches the video. It is for sharing, after the person approved the video in `aula web`: it is not a check (refer to [What to use for each check](#what-to-use-for-each-check)). Its format is H.264 video (`yuv420p`) with AAC-LC audio at 48 kHz, 256 kb/s, mono, and the index at the start of the file (`+faststart`). By default the video is 1280 × 720 at 60 fps. `--resolution <720|1080|1440|2160>` gives its height in pixels (its width is the height × 16 / 9: 1280, 1920, 2560 or 3840 pixels), and `--fps <30|60>` gives its frame rate. The scene is recorded at 60 fps; at 30 fps the export takes every second frame. A video with no `--resolution` and no `--fps` is the same file as before these options.

```bash
pnpm aula export first-video out/first-video.mp4
```

1. It runs `aula check` on the whole video first (the same checks, with `warningsAreErrors`) and prints its output. An error stops it, and so does an open move, so an unfinished video is never exported ([ADR 10](../adr/10-node-catches-the-browser-reports.md)).
2. It narrates the script with the voice of the run, as `aula web` does. The narration is the clock of the video: each move starts on its spoken word, as in `aula web`. It makes the cues in parallel on the worker pool (up to one worker for each core), with the same bytes as one process. It prints one line for each cue, in the order of the script. It keeps no narration on disk.
3. It draws each chapter on the narration, in parallel (one task on the worker pool for each chapter), and encodes it with `ffmpeg`. The engine records the scene at 60 fps, and the renderer samples and draws it at the size and frame rate of the export. For a video with [clips](./chapters.md#clips-between-says), `ffmpeg` also lays each video, or the picture of each sound, over the chapter at the second of its `embed`, fitted to the export size (less the notice band, which keeps its share of the height) on the background of the theme, and mixes its sound into the silence of the narration (the narration and the sound of each clip are resampled to 48 kHz mono before the mix, so a clip keeps its top band). A video with no clip is encoded as before.
4. It puts the narration waits into the audio as silence. The engine mixes the audio of each chapter (the narration, and for a video with `music: { seed }` the [music bed](./narration.md#the-music-bed) under it) and joins the chapters. The mix goes to `ffmpeg` as 32-bit float samples, with no clipping and no rounding. `ffmpeg` resamples it once from 24 kHz to 48 kHz with a long filter and encodes it as AAC-LC at 256 kb/s, mono. With music it prints `Music: <bed> (seed "<seed>")`. It prints the length of the narration, and stops when the video and the narration differ by more than one frame.
5. It puts the captions into the MP4 as a subtitle track: the written words of the narration, on the same clock as the picture and the audio (narration waits included), the same cues as the captions of the web player. The track has the codec `mov_text` (the subtitle codec of MP4), the language of the narration, and the `default` flag. The language is the `language` of the root (`en`, `pt-BR` or `es-419`), as its ISO 639-2 code (`eng`, `por` or `spa`). It prints the MP4 path.

With `--srt <file.srt>`, it also writes the same cues to that path as an SRT file (UTF-8, no BOM), for example for a YouTube upload, and prints that path. The path must end with `.srt`. Without `--srt`, `export` writes the MP4 and no other file.

With `--notice <text>`, the file has that text as its [notice](./kits.md#the-notice), in place of `theme.picture.notice` of the video: for example a text for the person who gets this file. A video with no notice gets one. The text is one line that is not empty. No option removes the notice of a video: only `notice: false` in its theme does. The MP4 of a video with a notice has the text in its `comment` and `copyright` tags.

```bash
pnpm aula export first-video out/first-video.mp4 --notice "Internal — do not distribute"
```

```bash
pnpm aula export first-video out/first-video.mp4 --srt out/first-video.srt
```

The video has the title card and each chapter in order. The captions are soft: they are not burned into the frames. `mov_text` holds plain text only, with no style and no position. Some players do not show a subtitle track until the viewer turns it on, even with the `default` flag.

Requirements: `ffmpeg` on the `PATH` (aula does not install it), and the [narration requirements](./narration.md#requirements). When ffmpeg is not on the `PATH`, `export` stops before the narration, with the error `ffmpeg is not on the PATH`.

## site

`site` makes a website of the videos of a folder, to host them. The page lists the videos in order, narrates and plays the one that you choose, and needs no server code: any static host serves it.

```bash
pnpm aula site videos site-out
pnpm aula site videos site-out --base /my-videos/
```

The first folder is the root: a video or a series, the same folder `aula web` takes. The title of the page, the order and the sections come from its `index.ts` ([`aula web`](./web.md#the-order-of-the-videos)). `site` writes the website into the second folder. Only that folder as a whole is the output: its files and names can change. Each video whose theme has `page.article` (the default) has its article too, at `<out>/<video>/article/` (the app page; the app reads its text from the loaded video): all its text on one page, with the still of each paragraph below its text, which the app paints in the browser (the site writes no picture files). Each video whose theme has `page.slides` (the default) has its slides at `<out>/<video>/slides/` (the same app page): one slide for the title, one for each chapter and one for each paragraph, painted live in the browser (the site writes no slide picture files). It also has `<out>/<video>/index.md`: the same text as Markdown (title, chapter headings, paragraphs), for an agent to read with one request; the site root has `llms.txt` listing those files. Refer to [Web app](./web.md#a-site). The first run that needs the narrator downloads the model (about 34 MB).

Options: `--base <path>` is the path that the site has on its host, such as `/my-videos/`. It must start and end with `/`. With no `--base`, every URL of the site is relative to the page, so the site works in any folder of a host. `--copy-assets` copies voice files and music stems from the asset cache into `<out>/aula-assets/`, and the page loads them from there, so the site works with no network to aula's hosts. With no `--copy-assets`, the page loads them from aula's hosts. With `--copy-assets`, the site bundles the aula voice, the voices in `bundle.voices` of `aula.json`, and the music stems that the videos use, and no other stem (the build finds them from the videos; no setting adds or removes one). `bundle.voices` is `"all"` or a list of voice ids, and it is the full list of the bundled voices besides the aula voice:

```json
{
  "entry": "./index.ts",
  "theme": "./theme.ts",
  "language": "en",
  "bundle": { "voices": ["phonon/hugh"] }
}
```

A voice that a video uses or recommends (`theme.narration.narrator`) must be in `bundle.voices`, or `bundle.voices` is `"all"`. If not, the command stops: `video "intro" recommends "phonon/hugh", but --copy-assets bundles only the voices in bundle.voices of aula.json, and "phonon/hugh" is not there`. With no `bundle` field, the site bundles only the aula voice. An unknown id is `bad-aula-json`, which lists the known ids. The dialog of the voices of a copied site lists only the bundled voices. `bundle` has no effect without `--copy-assets`. To give every video of a site one voice, set `theme.narration.narrator` on its series. The output folder must be outside the root folder. Files of an older run in it (the site's own files) are replaced.

Each video has its own page, `<out>/<video>/index.html`, where `<video>` is the id of the video: its URL opens that video, ready to play. A click on a video in the list changes the URL of the page. Each video page has the title of the video and Open Graph tags (`og:title`, and `og:description` from its first paragraph). Refer to [Web app](./web.md#a-site).

`site` prints the output folder, the number of videos and files, and the size.

`site` runs `aula check` on the videos of the root first (the same checks, with `warningsAreErrors`; drafts only with `--include-drafts`), and prints its output. A draft has no row and no page, but its code stays in the files of the site. To keep a video out of a site, remove its import from the root's entry module, the module that [`aula.json`](#arguments) names ([Draft videos](./web.md#draft-videos)). An error means no site: it writes no file and exits with 1. A warning does not stop it. When a chapter of any video fails (its `timeline` throws, or its text is longer than the narrator reads), `site` writes no site: it writes no file in the output folder, prints the diagnostics of every failed chapter, each with its `video <id>, chapter <id>: ` prefix, and exits with 1. A build does not finish with something that fails ([ADR 10](../adr/10-node-catches-the-browser-reports.md)).

The public website is made in this way: the Pages workflow runs `aula site projects/<lang> <out>/<lang>` for each language, after it draws the pictures of the homepage with `aula preview --no-guides` and builds the homepage into `<out>`.

## timeline

`timeline` is the one text view of a video, for the agent that makes it and for its reviewers. It prints all that `check` finds, each finding at its item. The person who asked for the video reads and hears it in [`aula web`](./web.md), not here.

It runs the passes of `check` one time on the chapters (all, or the given ones): the order pass, and with no error the clock of the narrator with no frames. Then it prints:

1. The storyboard header (`# <title>` and the storyboard), with the findings of the video under it (the fonts, the lexicon, the title, the title card) and the notes of the words of the title.
2. For each chapter: `## <chapter>`, its metaphor (`Metaphor: …`), its [camera mode](./chapters.md#camera-modes) (`Camera: drift`), and the chapter line (the heading, the length and the file). The findings of the chapter that no item owns (no metaphor, a fast chapter) are under the chapter line.
3. Each item of the chapter: each `paragraph` with its notes (`mechanism:`, `sources:`), each `say`, each move (`show`, or `open` when it has no function) and each [`embed`](./chapters.md#clips-between-says), with its line, its second and its text or note. The seconds are on the narrator's clock, with the narration waits, as in `preview`.
4. Under each item, its findings, and the notes of the words whose first use is in its paragraph.
5. The [pace report](#the-pace-report) of each chapter and of the video.
6. The line that counts the notes, and the count line of `check`.

```text
## a-bank-in-two-columns
Metaphor: the bank as a two-column balance sheet.
Camera: drift
A bank in two columns (9.0 s)  fixtures/two-columns/a-bank-in-two-columns.ts
   22    2.9s paragraph
              note: "Lottie": no dictionary has it, and eSpeak NG says /lˈɒti/ (1 use, at fixtures/two-columns/a-bank-in-two-columns.ts:22)
   23    3.0s   say  A bank owns loans. On the other side,
   24    3.0s   show the loans block rises on the left, matched by gold equity on the right (25%)
              warning[slow-move]: this move runs 6.0 s, 3.0 times its 2.0 s in Manim: it moves slowly
                --> fixtures/two-columns/a-bank-in-two-columns.ts:26:9
   28    5.6s   say  it owes deposits.
```

- A finding has the text of `check`, with no source block: the item above it is the source. It has its `-->` line only when its line is not the line of its item, for example a `play` inside the function of a move. A finding goes to the last item of its file at or before its line.
- With an error in the chapters, nothing is timed: each item has `-` in place of its second, and there is no pace. A chapter that does not load prints its `##` line and its error, and no items. A cue that the narrator cannot say (`cue-no-spoken`) is an error under its item.
- `<chapter>:<line>` prints the chapter header and only the items of the paragraph that holds line `<line>` of the chapter module, with their findings, and no pace. The counts are those of the chapter.
- The exit code is 1 when its chapters have an error, as for `check`.
- On a series, give `--video <id>`: `timeline` prints one video.

How an item finds its pictures in the output of `preview`:

- The line of a move is the name of its still: item `131` is `<out>/<chapter>/stills/L0131.png`. An `embed` item is `E0131.png`. `--json` gives the name in `still`.
- The second of an item is near the name of a motion still: `12.6s` is in `motion/t012.5s.png` (one frame each 0.5 seconds).
- `aula preview <folder> <out> <chapter>:<line>` writes `<out>/<chapter>-L<line>/`, with the same names.

`timeline --json` prints the same model as one JSON object. A `Diagnostic` is a finding of `check --json`, a `WordNote` is a note of `check --json`, and a `Pace` is a [pace report](#the-pace-report):

```ts
interface VideoTimeline {
  name: string; // the id of the video, as in `check --json`
  title: string;
  storyboard: string;
  voice: string; // aula/aula: `check`, `timeline` and `preview` time the cues with it
  errors: number;
  warnings: number;
  openMoves: number;
  findings: Diagnostic[]; // the findings of the video: no chapter owns them
  notes: WordNote[];
  chapters: ChapterTimeline[];
  video: Pace | null; // the pace of the video (of the chapters that it prints)
}

interface ChapterTimeline {
  name: string;
  heading: string;
  file: string; // the chapter module, from the working directory
  metaphor: string;
  camera: "push-in" | "drift" | "breathe" | "off";
  seconds: number | null; // null when the chapter is not timed
  findings: Diagnostic[]; // the findings and the notes that no item owns
  notes: WordNote[];
  items: ChapterItem[];
  pace: Pace | null;
  line?: number; // `<chapter>:<line>`: the line whose paragraph the items are
}

interface ChapterItem {
  kind: "paragraph" | "say" | "show" | "open" | "embed";
  line: number;
  col: number;
  seconds: number | null; // from the start of the chapter
  text: string; // the words of a say, or the note of a move or an embed; empty for a paragraph
  timing?: string; // show and open: the timing as written (`25%`, `2s`)
  notes?: [key: string, values: string[]][]; // paragraph: the notes of the kit
  clip?: { path: string; length: string }; // embed
  still?: string; // show, open and embed: the name of its still in `preview` (`L0131`, `E0020`)
  findings: Diagnostic[];
  unclear: WordNote[];
}
```

Each finding is in one place only: on its item, on its chapter, or on the video.

### The pace report

`timeline` prints the pace of each whole chapter that it times after its items, and the pace of the video (the chapters that it prints) at the end. `timeline --json` gives them in `pace` and `video`. `check` does not print the report: it keeps only its [density warnings](./chapters.md), which use the same numbers.

```text
Pace: 170 words a minute (214 words in 1 min 16 s)
  Longest paragraph: 41 words, 12.3 s  words-set-the-clock.ts:257
  Silence: 24% (17.9 s)
  Longest silence: 1.5 s at 74.6 s  words-set-the-clock.ts:305
  Longest still picture: 8.1 s at 30.2 s  words-set-the-clock.ts:231
  Mean shot length: 5.4 s (13 shots)
  Waits: 0 (0.0 s)
```

The engine computes each number on the predicted clock (aula-voice's duration predictor: the spoken words ("1,024" is the words that aula-voice says) and its word times, with the pauses and the narration waits). A chapter whose narration has no word counts prints `Pace: none`. The pace is printed by `timeline` only; the density warnings of `check` use the same numbers on the same clock.

| Number | What it is |
| --- | --- |
| Words a minute | The spoken words (the heading and the paragraphs) over the full length, pauses and waits included. |
| Longest paragraph | The paragraph that speaks the most words: its words, the seconds of its speech and its `paragraph` item. |
| Silence | The share and the seconds of the time with no speech: the pauses between cues and the waits for a move. Speech is the time from the first word of a cue to the end of its speech. The clip of an `embed` is neither. |
| Longest silence | Its length, its start (seconds from the chapter start) and its item: the heading or paragraph before it, or the move that the narration waits for. |
| Longest still picture | The longest time with no move start (the chapter start counts as a change), its start and the move that starts it. |
| Mean shot length | The mean time between the starts of two moves that follow each other, and the number of these shots. |
| Waits | The number and the total seconds of the narration waits for a move. |

For the video, the numbers are the sums of the chapters, and the longest stretches are the longest of all chapters, with the time and the item in their chapter.

## tokens

`tokens` gives Kokoro v1.0's token ids of texts: the British English phonemes of misaki's G2P (in the engine, with eSpeak NG for the words that its dictionaries do not have, and with aula's [pronunciation lexicon](./narration.md#pronunciation)), batches of at most 510 phonemes, and Kokoro's token table (`packages/aula-voice/src/tokens.ts`). It runs no model. It is for training data that must match the narration of the aula-voice narrator ([aula-voice](https://github.com/lucasavila00/aula-voice), [#434](https://github.com/lucasavila00/aula/issues/434)). Kokoro is not a narrator of aula, but its token table stays: the aula-voice narrator uses it. The token table is in the code (`packages/aula-voice/src/vocab.ts`), so the command downloads nothing.

It reads JSON lines on stdin and writes one JSON line on stdout for each:

```sh
echo '{"id": "a", "text": "It costs $5."}' | pnpm aula tokens
# {"id":"a","batches":[{"phonemes":"ɪt kˈɒsts fˈaɪv dˈɒləz.","ids":[...]}]}
```

- An input line is `{"id"?: string, "text": string}`. The output line repeats the `id`, if there is one. Blank lines are skipped.
- `batches` has one item for each model run of the text: its phonemes, and their token ids without the pad token 0 at the two ends. Most texts are one batch.
- A line that is not valid stops the command with exit code 1.

`aula tokens <folder> [--video <id>] [--include-drafts]` reads the texts with the lexicon of the video of the folder: it gives the phonemes that the narrator reads in that video. Use it to test a reading (refer to [Test a reading](./narration.md#test-a-reading)).

`aula tokens --language pt-BR` is the Brazilian Portuguese path ([#1422](https://github.com/lucasavila00/aula/issues/1422)). The phonemes are eSpeak NG `pt-br` through misaki 0.9.4 `EspeakG2P`, in the engine (no Python), with the version left unset, so a nasal vowel stays, with the [Portuguese rules](./narration.md#the-portuguese-and-spanish-rules) of the spoken step. The batches and the token table are the same as the British path. The flag takes no folder. With no `--language`, the command is the British path above — except with a folder whose root declares `"language": "pt-BR"` or `"es-419"` in its `aula.json`: then `aula tokens <folder>` reads that language with the lexicon of its video, as the British path reads English with its folder's lexicon (#1429). `aula tokens --language es-419` is the Latin American Spanish path (#1418): eSpeak NG `es-419` through misaki 0.9.4 `EspeakG2P`, with the [Spanish rules](./narration.md#the-portuguese-and-spanish-rules) of the spoken step, and the same batches and token table.

## Files

- Work files (the scene files, and for `export` the narration audio and the chapter videos) go to a new folder in the system's temporary folder. The command deletes it when it ends, also when an error stops it.
- The asset cache is `~/.cache/aula/assets/<sha256>/<file>`. The variable `AULA_CACHE` moves it. The CLI downloads a file from its host only when the file is not there, and checks its SHA-256 (a kept file too). A download is one try, with no retry and no fallback ([#1530](https://github.com/lucasavila00/aula/issues/1530)): a download that fails, that is short or that has another SHA-256 stops the command with an error that names the file, its URL and the reason (for a transport failure, the code of its cause). Run the command again to download the file again. Only a whole file with its SHA-256 is kept: the CLI writes it to a temporary file in the same folder and renames it into place, so several commands, or the workers of one command, can download the same file at once.
- In CI, keep the asset cache between runs, so that a run does not download the files again. On GitHub Actions:

  ```yaml
  - uses: actions/cache@v4
    with:
      path: ~/.cache/aula/assets
      key: aula-assets-${{ hashFiles('pnpm-lock.yaml') }}
  ```

  The key changes with the lock file, so a new version of aula, with new pinned files, starts a new cache. A miss downloads the files that the run needs and saves them; a hit downloads nothing, and aula still checks the SHA-256 of each file. With `AULA_CACHE`, cache that folder. aula's own CI keeps its cache the same way (`.github/actions/asset-cache`).
- The first command that narrates or times the video downloads the narrator's weight file into the asset cache. Those commands are `check`, `timeline`, `preview`, `export` and `aula web`. Refer to [Narration](./narration.md#the-release-and-the-download) for the release, its model card and the download. When the narrator cannot load, the command stops with the error. It has no other clock.
- A command with a Phonon voice (`export --voice`, or its narrator of the theme) downloads the Phonon model (about 65 MB) and the file of the voice into the asset cache, on top of aula-voice's weight file: aula-voice gives the word times of each voice. `check`, `timeline` and `preview` download neither: they time the cues with aula-voice's duration predictor and do not read the narrator of the theme (#1384). `aula web` serves the files of each voice to its page. Refer to [Narration](./narration.md#voices).
- The first command that needs the music of a video downloads the stems of its bed (4 files of 1.7 MB) from their host into the asset cache. Those commands are `export` and `aula web` (when the page asks for them). `aula site` writes no stems (the page loads them from the host), unless you pass `--copy-assets`. Refer to [Narration](./narration.md#the-music-bed).
- Results go to the paths that the commands take: `preview` writes to `<out>`, and `export` writes `<file.mp4>`.

## Diagnostics

Every command prints problems in one format: JS errors, engine rules, kit findings, and command failures. This chapter has a `say` before the first `paragraph`:

```ts
import { AulaChapter, say } from "@beff/aula";

export default AulaChapter({
  id: "say-first",
  heading: say`Say first`,
  metaphor: "a sheet",
  camera: "off",
  timeline: () => [say`Words before the paragraph.`],
});
```

The diagnostic:

```text
error[before-first-paragraph]: say: called before the first paragraph()
 --> packages/aula-cli/test/fixtures/errors/say-first.ts:6:23
  |
6 |   timeline: () => [say`Words before the paragraph.`],
  |                       ^
  = hint: start the paragraph first: paragraph()
```

- The first line is `<severity>[<code>]: <message>`, the same in `check`, `timeline` and `preview`. The severity is `error` or `warning`. The code is stable: search for it in [Finding codes](#finding-codes). The message says what is wrong and how to fix it, and its text can change in a release. A problem with no code, such as a file that a command cannot write, has the first line `error: <message>`.
- The place (`-->`) is the chapter line, with the source line and a caret under the called name (for an item, under the opening backtick of its text). When a kit function fails, the kit frames follow as `= in <function> (<file>:<line>:<col>)`.
- Other places follow as `= <label>: <file>:<line>:<col>`.
- The hint (`= hint:`) gives the near name or the fix.
- A `check` finding points at the `play`, `say`, `show` or `paragraph` line that caused it.

Fix the first error first: a later error can come from it. An error stops the chapter; a warning does not stop it.

### Finding codes

This is the one list of the codes of aula. `check --json` and `timeline --json` give the code in the `code` field of each finding. Tests assert on the code, never on the message ([Kits](./kits.md#tests)). A kit gives its own codes (`s.warn(code, …)` and the id of a rule of its `ruleSet`: [Kits](./kits.md#editorial-rules)): a code that is not in this list comes from a kit of the video. The numbers in the messages (seconds, words, sizes) are the limits of this release.

**Chapter items and the author API**

| Code | Severity | Meaning | Fix |
| --- | --- | --- | --- |
| `before-first-paragraph` | error | A `say`, `show` or `embed` comes before the first `paragraph()`. | Start the paragraph first: `paragraph()`. |
| `paragraph-no-say` | error | The paragraph before has no `say`. | Give each paragraph at least one `say`: a paragraph is one narration cue. |
| `last-paragraph-no-say` | error | The last paragraph has no `say`. | Give it at least one `say`. |
| `chapter-no-paragraph` | error | The chapter has no paragraph. | Add `paragraph()` and its `say` items. |
| `paragraph-bad-lead` | error | The lead of the paragraph is not a number of 0 or more. | Give seconds, for example `0.1`, or `0`. |
| `empty-say` | error | A `say` has no text. | Give the next words, or delete the say. |
| `say-latex` | error | A `say` has LaTeX. | Write the math as words, and draw the formula with `m.MathTex`. |
| `say-spaces` | error | A `say` has spaces at its start or end. | Remove the outer spaces. |
| `say-inline-form` | error | A `say` has misaki's inline form `[…](/…/)`. | Use `pronounce("word", { say })`, `pronounce("word", { phonemes: { aula } })` or both. |
| `show-no-timing` | error | A `show` has no timing. | Give a share of the say (`25%`) or seconds (`3s`) after the note ([Chapters](./chapters.md#how-long-a-move-takes)). |
| `show-bad-timing` | error | The timing of a `show` is not a timing. | A share above 0 and at most 100%, or seconds above 0, with no space: `` `12.5%` ``, `` `0.8s` ``. |
| `show-empty-note` | error | The note of a `show` is empty. | Say what changes on screen, in one line. |
| `show-before-say` | error | A `show` comes before the first `say` of its paragraph. | Put the `show` below the first `say`. |
| `show-after-embed` | error | The `say` above the `show` has an `embed`. | Put the `show` below the next `say`. |
| `show-duplicate-move` | error | The `say` above already has a move. | A `say` has one move: split the `say` at the second word, or join the moves. |
| `embed-empty-note` | error | The note of an `embed` is empty. | Say what the clip shows, in one line. |
| `embed-file` | error | aula cannot read the clip file. | Give an MP4 or WebM, or a WAV or MP3 with a PNG or JPEG image. |
| `embed-before-say` | error | An `embed` comes before the first `say`. | Put the `embed` below a `say`. |
| `embed-duplicate` | error | The `say` above already has an `embed`. | Put the second `embed` after another `say`. |
| `chapter-no-camera` | error | The chapter has no `camera`. | Give `camera: "push-in"`, `"drift"`, `"breathe"` or `"off"` ([Chapters](./chapters.md#camera-modes)). |
| `chapter-bad-camera` | error | The `camera` is not a camera mode. | Use one of the modes above. |
| `empty-heading` | error | The chapter heading is empty. | The heading is spoken first: give it a few words. |
| `real-clock-change` | error | `s.play` or `s.add` changes an object on the real clock in a move. | Animate a `ValueTracker` that its updater reads, then `s.remove` the object, or give an updater with no `dt`. |
| `wait-bad-duration` | error | The duration of `s.wait` is wrong: above 0 in a move, 0 or more outside one. | `s.wait(0.5)`, or `s.wait()` for 1 second. |
| `play-bad-runtime` | error | `runTime` is not above 0. | `{ runTime: 2 }`, or leave out `runTime`. |
| `chapter-reentrant` | error | A call of `s` comes from inside an updater or an animation function. | Make the call in the move. |
| `chapter-replace-not-on-stage` | error | `s.replace`: the old object is not on the stage. | `s.add` it first. |
| `text-outside-chapter` | error | A text was made outside the chapter, before the fonts were set. | Make the text in the timeline, or in a function that the timeline calls. |
| `heading-cue-no-narration` | error | `headingCue`: the chapter has no narration. | The card runs only when the chapter is drawn. |
| `bad-argument` | error | A parameter has the wrong value or type. | Give the value that the message names. |
| `api-error` | error | A call of the API is wrong. The message names the call and the fix. | Follow the message and the hint. |
| `animation-consumed` | error | The animation was already played, or used in another animation. | Make a new animation for each play. |
| `move-to-target-no-target` | error | `MoveToTarget`: the object has no target. | Call `mob.generateTarget()` first. |
| `path-boolean-empty` | error | A path boolean (`Union`, `Intersection`, …) has no result. | Change the shapes. |
| `cubic-partial-bad-curve` | error | `cubicPartial`: the curve does not have 4 points. | `[anchor, handle, handle, anchor]`. |
| `mobject-bad-dim` | error | `stretch` or `replace`: `dim` is not 0 or 1. | Use 0 (x) or 1 (y). |
| `mobject-bad-points` | error | `setPoints`: the count of points is not 1 or a multiple of 4. | Each curve is `[anchor, handle, handle, anchor]`. |
| `mobject-no-tip-path` | error | `addTip`: the object has no path of its own. | Put the tip on a path object. |
| `mobject-no-points` | error | `getStart`, `getEnd` or `pointFromProportion` on an object with no points of its own (a group), as in Manim. | Call it on a part that has points. |
| `mobject-no-saved-state` | error | `restore` with no saved state. | Call `mob.saveState()` first. |
| `mobject-not-number` | error | A number method on an object that is not a `DecimalNumber` or an `Integer`. | Call it on a number object. |
| `number-line-bad-range` | error | The `xRange` of a `NumberLine` is not `[min, max, step]` with `min < max` and `step > 0`. | Give a valid range. |
| `image-no-size` | error | The image has no size. | Give a valid image file. |
| `image-svg` | error | aula cannot draw the SVG. | Simplify or fix the SVG. |
| `code-no-grammar` | error | `m.Code`: no grammar for the `language`. | Use a grammar that the message lists, or no `language`. |
| `tex-bad-transform`, `tex-bad-path` | error | A glyph of a formula does not draw. | Change the formula. |

**Errors that JavaScript throws** (in a chapter, a kit or a theme: the error is at the chapter line)

| Code | Severity | Meaning | Fix |
| --- | --- | --- | --- |
| `thrown` | error | The code threw an `Error`, or a value that is not an `Error`. | Fix the error that the message names. Throw `new Error(message)`, not other values. |
| `syntax-error` | error | A module does not parse, or imports a name that its module does not export. | Run `tsc`, and fix the syntax or the import. |
| `reference-error` | error | A name is not defined. | Run `tsc`: it finds wrong names before aula runs. |
| `type-error` | error | A value is not a function, or the value before a dot is `undefined` or `null`. | Run `tsc`, and check that the value was made. |
| `range-error` | error | A `RangeError`, for example a call stack that is too deep. | Look for recursion with no end, or a loop that never ends. |
| `rule-threw` | error | A rule of the theme threw in one of its hooks. The message names the rule and the hook. | Fix the rule: a rule reports its findings, and never throws ([Kits](./kits.md#editorial-rules)). |

**Limits of the engine**

| Code | Severity | Meaning | Fix |
| --- | --- | --- | --- |
| `limit-group-depth` | error | Groups are nested more than 500 levels deep. | Add the objects to one group as a flat list. |
| `limit-animation-depth` | error | Animations are nested more than 100 levels deep. | Use one `Succession` or `AnimationGroup` with a flat list. |
| `limit-curves` | error | An object has more than 100,000 curves. | Draw fewer points. |
| `limit-shapes` | error | A move shows more than 20,000 shapes at one time. | Draw many small marks as one object: one path (`m.VMobject().setPointsAsCorners(points)`), or one path with many parts. |
| `limit-recording` | error | The recording of the chapter is above 1 GiB. | Use fewer objects or points, or a shorter move. |
| `limit-narration-text` | error | A title, a heading or a paragraph is above the token limit of the narrator. | Make the title or the heading shorter, or split the paragraph. |
| `sentence-too-long` | error | A sentence has more than 22 spoken words: the words after the lexicon and `pronounce`, with each number as its words. | Split it into shorter sentences ([Narration](./narration.md)). |

**The slides** (after each paragraph)

| Code | Severity | Meaning | Fix |
| --- | --- | --- | --- |
| `slide-empty` | error | The last frame of a paragraph has no object of the author on the stage (the chrome does not count): its slide is empty. Only with `page.slides` on. | Keep the picture to the end of the paragraph, and remove it in the first move of the next paragraph; or set `page.slides: false`. |

**Narration**

| Code | Severity | Meaning | Fix |
| --- | --- | --- | --- |
| `empty-title` | error | The video title is empty. | Give the title a few words. |
| `title-no-spoken`, `heading-no-spoken`, `paragraph-no-spoken`, `cue-no-spoken` | error | The title, a heading, a paragraph or a cue has no words that the narrator can say. | Give it words that the narrator can say. |
| `pronounce-word` | error | The written part of `pronounce` is not one word. | One word, with no space and no `[ ]`, apart from the words around it. |
| `pronounce-symbols`, `lexicon-symbols` | error | A reading has symbols that are not in Kokoro's token table. | Use misaki's symbols ([`aula tokens`](#tokens)), or `{ say: "…" }`. |
| `pronounce-empty`, `lexicon-no-phonemes` | error | A reading has no phonemes. | Give the phonemes or the words. |
| `pronounce-error`, `lexicon-reading` | error | aula cannot read a reading. | Fix the reading that the message names. |
| `lexicon-shape` | error | A reading of the lexicon of the theme of the video has the wrong shape: a key that is not `say` or `phonemes`, no `say` and no phonemes, or phonemes for a provider that reads text (`phonon`). | Fix the entry that the message names ([Narration](./narration.md)). |
| `lexicon-key` | error | A word of the lexicon is not one word. | One word, with no space and no `[ ]`. |
| `lexicon-empty-reading` | error | A reading of the lexicon is empty. | Give `{ say: "…" }` or the phonemes. |
| `misaki-read-error` | error | The reader cannot read the text. | Change the text, or `pronounce` the word. |

**The video, its files and its fonts**

| Code | Severity | Meaning | Fix |
| --- | --- | --- | --- |
| `id-invalid` | error | An `id` is missing, is not lowercase letters and digits joined by `-`, or is the id of the title card. | Give an id such as `bank-funding`. |
| `id-duplicate` | error | Two chapters or two videos have the same id, or a series has a video two times. | Give each one its own id. |
| `voice-unknown` | error | `theme.narration.narrator` or `--voice` is not a voice of aula. | Use a voice that the message lists, or leave it out ([Narration](./narration.md#voices)). |
| `track-unknown` | error | `theme.music.track` is not a track of aula's music. | Use a track that the message lists, or leave it out for `"major-125"` ([The music bed](./narration.md#the-music-bed)). |
| `voice-download` | error | aula cannot download the voice model. | Check the network, and run the command again. |
| `accent-contrast` | error | A colour of `theme.page.accent` is less than 4.5:1 on the page of its mode, or on its chosen row. | Give a darker colour for the light mode, a lighter one for the dark mode ([Kits](./kits.md#themes)). |
| `pause-invalid` | error | A `…PauseSeconds` of `theme.narration` is not a number of 0 or more. | Give a number, or leave it out. |
| `not-index` | error | The default export of `index.ts` is not an `AulaVideo` or an `AulaSeries`. | `export default AulaVideo(...)` or `AulaSeries(...)` ([API](./api.md#a-series-aulaseries)). |
| `no-chapter` | error | The video has no chapter with that number. | Use a chapter of the video. |
| `import-missing`, `import-kind` | error | An import names no file, or a file that is not a module and not a file that aula loads. `check` stops at the line of the import. | Refer to [Files](./api.md#files). |
| `asset-path`, `asset-kind`, `asset-missing`, `asset-file` | error | A file of an `m.Image`, an `embed` or a font is wrong. | Refer to [Files](./api.md#files). |
| `font-file` | error | A font file is not TTF or OTF, is too large, or does not load. | Give one TTF or OTF file for each face ([Fonts](./api.md#fonts)). |
| `unknown-font` | error | No font family has that name. | Use a family that the message lists, or give its files in `theme.picture.fonts`. |
| `missing-font-weight` | error | The family has no face of that weight. | Use a weight that it has, or add the file. |
| `missing-font-italic` | error | The family has no italic face. | Give the italic file. |

**Commands**

| Code | Severity | Meaning | Fix |
| --- | --- | --- | --- |
| `wrong-argument` | error | An argument of the command is wrong: a missing argument, an unknown option, a chapter or a video that is not there. | Follow the message, or run `aula <command> --help` ([Arguments](#arguments)). |
| `show-open-move` | error | `aula export`: a `show` has no move function yet. | Give the `show` its function, or make it a hold: `(() => {})`. |
| `bundle-error` | error | A file of the video does not bundle. | Fix the source at the place of the error. |
| `not-listed` | error | The web app: the video is not in the list (a draft, renamed or removed). | Choose a video of the list, or pass `--include-drafts`. |

**The rules of `@beff/aula-method`** (the `ruleSet` of the theme: [Kits](./kits.md#editorial-rules)). The core has no style rule: these codes come only from a video whose theme gives the rules of the method, as `example-kit` does. Each rule has the code of its id.

The picture, after each animation of `check`:

| Code | Severity | Meaning | Fix |
| --- | --- | --- | --- |
| `layout-frame` | warning | A text or a shape is out of the safe area, or nearer to the docked heading than the margin. | Move it into the [safe area](./chapters.md#safe-area). |
| `notice-overlap` | warning | A text or a shape is in the notice band of a video with a notice, or nearer to it than the margin. | Move it up: `toEdge` and `toCorner` take the top of the band as the bottom edge. Refer to [The notice](./kits.md#the-notice). |
| `caption-overlap` | warning | A text is in the caption band: the bottom quarter of the frame, where captions show. | Move it above y −2. Refer to [Caption band](./chapters.md#caption-band). |
| `layout-overlap` | warning | Two texts overlap, or are too near. | Move one of the texts. |
| `layout-shape` | warning | A text touches the edge of a box or a shape. | Move the text clear of the box, or fade the box first. |
| `layout-arrow` | warning | An arrow crosses a text. | Move the arrow or the text. |
| `layout-tiny` | warning | The font size is below 28. | Make the font size larger. |
| `layout-contrast` | warning | A text has a contrast below 4.5:1 on its background (WCAG 2.2). | Use a colour with a contrast of 4.5:1 or more on its background; to dim a text, change its colour to a grey, not its opacity. |
| `layout-glyph` | error | No font has a glyph for a character, so it shows as a box. | Use characters that the font has, or draw the symbol as a shape. |
| `layout-brief` | warning | A text leaves in the move that shows it, so it is never on screen at the end of a move. | Keep the text until a later move, or do not show it. |
| `picture-too-large` | warning | A picture needs more than 8192 pixels for a side in the export. | Show the picture smaller ([Images](./api.md#images)). |
| `shared-object-play` | warning | Two animations of one `play` change the same object, so the change of the first is lost. | Use two plays, or animate the parts apart. |

The storyboard, after each paragraph and at the end of the chapter:

| Code | Severity | Meaning | Fix |
| --- | --- | --- | --- |
| `no-metaphor` | warning | The chapter has no `metaphor`. | Name the one picture that recurs in the chapter. |
| `paragraph-no-move` | warning | The paragraph has no move. | Add a `` show`…` ``. |
| `sparse-pictures` | warning | The chapter has more than two spoken lines for each picture change. | About one line for each change: split long holds. |
| `held-picture-says` | warning | Two or more spoken lines in a row have no new picture. | Add a `show`, or join the lines. |
| `embed-no-sentence` | warning | The `say` above an `embed` does not end a sentence. | End it with `.`, `!` or `?`, or move the `embed`. |

The narrator's clock (`check`, `timeline`, `preview` and `export`):

| Code | Severity | Meaning | Fix |
| --- | --- | --- | --- |
| `narration-waits` | warning | The narration waits 1 s or more for a move. | Give the `say` more words, or the move fewer parts or a smaller share. |
| `slow-move` | warning | A move runs 3 or more times its length in Manim. | Use a smaller share. For slow motion on purpose, give `{ runTime }`. |
| `text-brief` | warning | A text is on screen for less than its reading time: 2 s and 0.2 s for each word (3 s and 0.2 s from 10 words), the words of all the texts that its move shows. | Keep it until a later move, or show it earlier in its `say`. |
| `long-paragraph` | warning | A paragraph has more than 45 words with no pause. | Split it: 2 to 4 sentences, one idea. |
| `fast-chapter` | warning | The chapter is faster than 185 words a minute. | Cut words, not pauses. |
| `held-picture-speech` | warning | One picture holds more than 14 s of speech over two or more lines. | Add a `show` for a later line, or say fewer words. |

The videos of the checked folder:

| Code | Severity | Meaning | Fix |
| --- | --- | --- | --- |
| `music-same-seed` | warning | Two videos of the folder have the same music seed. | Change one seed. |
| `music-same-bed` | warning | Two videos get the same music bed. | Change one seed ([Narration](./narration.md#the-music-bed)). |

The notes of the paragraph of the method:

| Code | Severity | Meaning | Fix |
| --- | --- | --- | --- |
| `method-no-mechanism` | warning | The paragraph names no mechanism. | Name the one mechanism that the viewer must understand. |
| `method-missing-source` | warning | A path of `sources` is not a file. | Correct the path, or add the file ([Kits](./kits.md#check-the-sources)). |

**Bugs of aula.** These codes mean a bug of aula, not of the video: report them with the chapter line. `engine-error`, `engine-part-tape`, `unreachable`, `js-callback-threw`, `paragraph-no-cue`, `narration-speech-mismatch`, `narration-error`, `g2p-not-loaded`, `g2p-load-error`, `tts-error`, `warp-error`, `music-error`, `music-load`, `task-in-task`.
