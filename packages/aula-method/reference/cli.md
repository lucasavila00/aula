# CLI

The `aula` command is in `@beff/aula-cli`. Run it as `npx aula <command>`. `aula --help` lists the commands, and `aula <command> --help` gives the arguments and the options of each command. This page gives only what `--help` does not.

## Arguments

- The project is the current folder. Its `aula.json` is [the project file](#the-project-file).
- `--project <folder>` reads the `aula.json` of `<folder>` in place of the current folder.
- `<chapter>` is the number of the chapter in the chapter list of the page: `1` is the first item of `chapters`, and `0` is the intro. A command loads only the chapters that it names.
- `timeline`, `preview`, `speak`, `export` and `check <chapter>` always need `--video <id>`: the `localId` of the video.

When a newer aula is on npm, `check`, `timeline`, `preview`, `export` and `build` print one line on stderr: `aula <version> is out of date`. Refer to [Update aula](../METHOD.md#update-aula).

`check`, `timeline` and `preview` make no sound. They time the moves on aula-voice's predicted clock, whatever the voice. `speak`, `export` and the page of a site narrate with the real voice, so a timing finding near a limit can move a little.

## The project file

`aula.json` says what the project is and which videos it has:

```json
{
  "language": "en",
  "theme": "theme.ts",
  "title": "A Course",
  "playlists": [
    {
      "id": "basics",
      "title": "Basics",
      "videos": [
        {
          "localId": "compound-interest",
          "title": "Compound Interest",
          "music": { "seed": "compound-interest" },
          "thumbnail": "compound-interest/thumbnail.ts",
          "intro": "compound-interest/intro.ts",
          "chapters": ["compound-interest/what-interest-is.ts", "compound-interest/interest-on-interest.ts"]
        }
      ]
    }
  ]
}
```

| Field               | Required | Value                                                                                                                                                                                                                                           |
| ------------------- | -------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `language`          | Yes      | The language of the narration: `en`, `pt-BR` or `es`.                                                                                                                                                                                           |
| `theme`             | Yes      | The path of the theme module ([The theme](./kits.md#the-theme-of-the-project-and-the-two-contracts)).                                                                                                                                           |
| `title`             | Yes      | The title of the project, on the first page of the site.                                                                                                                                                                                        |
| `description`       | No       | What the project is about.                                                                                                                                                                                                                      |
| `playlists`         | Yes      | One playlist or more, in the order of the site.                                                                                                                                                                                                 |
| `warningsAreErrors` | No       | `true` makes each warning of `check`, `export` and `build` an error ([Exit codes](#exit-codes)).                                                                                                                                                |
| `cloud`             | No       | The address of an aula-cloud install, for example `"https://videos.example.com"`. aula downloads the voice files from it, and the pages of a site load them from it. A build of the install uses the address of the install and not this value. |

A playlist:

| Field         | Required | Value                                                                                    |
| ------------- | -------- | ---------------------------------------------------------------------------------------- |
| `id`          | Yes      | Its URL.                                                                                 |
| `title`       | Yes      | Its title.                                                                               |
| `description` | No       | What the playlist is about.                                                              |
| `theme`       | No       | The path of a theme module for the videos of this playlist ([Themes](./kits.md#themes)). |
| `videos`      | Yes      | One video or more, in the order of the playlist.                                         |

### A video

| Field       | Required      | Value                                                                                                                                                                                 |
| ----------- | ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `localId`   | Yes           | Its name in the commands and in the files of one build. It is a local reference for the work on the video, and it can change. The [`linkId`](#the-link-of-a-video) is the stable one. |
| `title`     | Yes           | Its title, a plain text. The narrator speaks it. A word with another reading goes into the [lexicon](./narration.md#pronunciation) of the theme.                                      |
| `music`     | Yes           | `{ "seed": "…" }` for a music bed, or `false` ([The music bed](./narration.md#the-music-bed)).                                                                                        |
| `theme`     | No            | The path of a theme module for this video: only what this video changes ([Themes](./kits.md#themes)).                                                                                 |
| `thumbnail` | Yes           | The path of the module of its picture. The default export is an [`AulaDrawing`](./api.md#the-thumbnail).                                                                              |
| `intro`     | No            | The path of the module of its intro. The default export is an [`AulaIntro`](./chapters.md#the-intro). Without it, the intro is only the title.                                        |
| `chapters`  | Yes           | The paths of its chapter modules, in their order. The default export of each one is an [`AulaChapter`](./chapters.md#the-chapter-module).                                             |
| `linkId`    | On aula-cloud | Its link on aula-cloud ([The link of a video](#the-link-of-a-video)).                                                                                                                 |

- The `id` of a playlist and the `localId` of a video have lowercase letters and digits, in words joined by one `-`. Each one is unique in the project, for playlists and videos together. aula never makes or changes it, and has no redirect.
- `theme`, `thumbnail`, `intro` and each path of `chapters` start at the folder of `aula.json`, and name a file in this folder.
- A missing field, an unknown field or a wrong value is `bad-aula-json`. An optional field with `null` is also an error: write a value, or delete the field. Two equal names (the `id` of a playlist or the `localId` of a video), or one module two times in a video, are `id-duplicate`.
- A path with no file, or a module of an intro, a chapter or a theme with the wrong default export, is `bad-module`. For the module of `thumbnail`, a wrong default export is [`drawing-invalid`](./api.md#a-drawing).

### What a command needs

A command stops only for an error in a part that it uses. So you can check a chapter while another chapter or another video is not written yet.

| Part                                       | The commands that use it                                                                   |
| ------------------------------------------ | ------------------------------------------------------------------------------------------ |
| `aula.json`: its fields and its names      | Each command that runs the code of a project                                               |
| The theme of the project                   | The same commands, `draw` too                                                              |
| The theme of the playlist and of the video | Each command on the video                                                                  |
| A chapter, or the intro                    | A command on this chapter, or on the whole video                                           |
| The thumbnail                              | `check`, `preview`, `export` and `build` of the whole video, and `preview <out> thumbnail` |
| `linkId`                                   | `check` and `export` of the whole video, and `build`                                       |

- A file that one of these modules imports has the same rule.
- `check` and `build` with no `--video` use all the parts of all the videos. A video whose theme or chapter does not load does not hide the findings of the other videos.

### The link of a video

`linkId` is 22 random characters, for example `"3q2-7wAAECk0NTY3ODkxMg"`. It is the only stable reference to a video: aula-cloud never finds a video again by its `localId`.

- Never write one by hand. With `cloud` in `aula.json` and no `linkId`, the fix of `aula check` has a new one: copy it.
- Never change it: aula-cloud then removes one video and adds another one. The old link opens nothing, and the issues do not go to the new video. The `linkId` stays the same with a new `localId`, title or folder, and the link and the issues stay too.
- When you copy a video or a project, take a new one for each copy: remove the `linkId` and run `aula check`. On aula-cloud, the first build of a copied project fails for each `linkId` that another project of the organization has (`link-id-taken`), and the fix has a new one.

## Isolation

`check`, `timeline`, `preview`, `speak`, `draw`, `build` and `export` run the code of a video. The option `--isolation <level>` says in which process:

| Level                | The command runs in                                                                                             |
| -------------------- | --------------------------------------------------------------------------------------------------------------- |
| `none` (the default) | The background process, which all commands share                                                                |
| `process`            | A process of its own, which ends with the command                                                               |
| `sandbox`            | A process of its own, which ends with the command. The code of the video gets only its folders and one address. |

The result is the same:

```sh
npx aula check 3 --isolation process
```

Each other command takes no `--isolation`. `build-cloud` always runs in the sandbox.

### The level `sandbox`

It is for a project that you do not trust. The code gets this:

| What                  | What the code can use                                                                                                                                                                                                              |
| --------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Files                 | The current folder, and a new folder for temporary files, which the command makes and removes. The code reads the asset cache of aula, and only aula itself writes it. Each other path is the error `EACCES`, also through a link. |
| Addresses             | The origin of `--cloud`. Without `--cloud`: aula's host of the voice files.                                                                                                                                                        |
| Environment variables | None                                                                                                                                                                                                                               |
| Other programs        | None. `export` needs ffmpeg, so it ends with an error.                                                                                                                                                                             |
| Memory                | 4 GB, or [`limits.maxMemoryGigabytes`](#the-settings-of-the-computer). aula looks every 5 seconds, and ends a command that uses more.                                                                                              |
| Time                  | 60 minutes. Then the command ends.                                                                                                                                                                                                 |

- The asset cache cannot be in the current folder, and the current folder cannot be in it: the command then ends with an error.
- The packages of the project must be in the current folder. A package that is a link to another folder (a pnpm workspace) is not found.
- `build` and `speak` write their files outside the project, and these files must be in the current folder: `../speech` is an error. Run the command in the folder that has the two:

```sh
npx aula build site --project videos --isolation sandbox
npx aula speak speech --project videos --video banks --isolation sandbox
```

V8, the JavaScript engine, keeps the code inside. A defect of V8 can let it out.

### `--cloud <origin>`

The commands that run the code of a video get the voice files from this aula-cloud install, and not from the `cloud` of `aula.json`. The value is a scheme and a host, with no path: `https://videos.example.com`. A project in the sandbox whose `aula.json` has a `cloud` needs this option: the person decides which address the code reaches, and not the project.

### The background process

The first command starts the background process. It ends 10 minutes after the last command, so the next command starts faster. All projects with the same version of aula share it. It also keeps the type checker of the 10 projects used last open: each one until 10 minutes after the last command of its project. Each command runs the code of the video new: nothing that the code made stays.

| Command              | What it does                                                                                                                                                                                          | Exit code                               |
| -------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------- |
| `aula daemon status` | It prints the build and the version of TypeScript. Then it prints the process id (`pid`), the path of the log (`log`), and one line `running: <folder>: aula <arguments>` for each command that runs. | 0, or 1 when no background process runs |
| `aula daemon stop`   | It ends the background process and the commands that run in it.                                                                                                                                       | 0                                       |

## Exit codes

- Exit code 1: an error, or a command that cannot run.
- The three aula packages have different versions: each command stops with `version-mismatch`. `--help` and `--version` still print.
- A warning does not change the exit code.
- Exception: with `"warningsAreErrors": true` in `aula.json`, `check`, `export` and `build` report each warning as an error.

## install

- Run it as `npx -y @beff/aula-cli@latest install`. It installs and updates. It saves the exact version of the three aula packages.
- The skills are links to `node_modules/@beff/aula-method/skills/`, never copies. It replaces a link that is there. It does not touch a file or a folder at that path: that step fails.
- A failed step does not stop the other steps. Each failed step is an `install-failed` error with the path, the reason and what to do next. The exit code is then 1.
- `--dry-run` prints each step that it would do, and changes nothing. It gives the same errors and the same exit code.

## Project layout

Each file that a video uses is in the folder of `aula.json`, or in a folder below it: the videos, the chapters, the shared code, the theme, the pictures and the other files.

| Import                                                  | Result                                                       |
| ------------------------------------------------------- | ------------------------------------------------------------ |
| `"../shared/names.ts"` in `compound-interest/assets.ts` | Correct: the file is in the folder.                          |
| `"../other/names.ts"` in `theme.ts` beside `aula.json`  | The error `import-outside`: the path goes out of the folder. |
| `"/home/me/names.ts"`                                   | The error `import-outside`: an absolute path.                |

An import of a package gives a kit or a method. [What an import finds](./runtime.md#what-an-import-finds) gives each kind of import.

No setting turns off the error `import-outside`. Move the file into the folder. When two projects need the same file, each has its own copy. Each path in `aula.json` also names a file in the folder (`bad-module`).

### The layout of the method

Use this layout for a new video. No rule checks the folders. The rule `file-names` reports each code file whose name is not in `kebab-case`, also one that no module imports. The theme sets the severity of the rule and the styles of the names. Refer to [Rules of the project](kits.md#rules-of-the-project).

```text
finance/
├── aula.json                   the playlists and their videos
├── package.json  theme.ts
├── shared/                     code that any video can import
└── compound-interest/          one video: the folder has the name of the localId
    ├── thumbnail.ts
    ├── theme.ts                only when this video changes the theme
    ├── what-interest-is.ts     a chapter
    └── assets.ts  chart.svg    the other files of the video
```

## check

- It checks each video of the project, or the one that `--video` names.
- With `--video`, aula reads only the files of that video and its themes. The rules of the project read only these files, and say nothing about another file. A check with no `--video` reads all of them.
- With `--video` and chapter numbers, it loads and runs only those chapters. Another chapter can be half-written.
- After the findings of a video comes its count line: `<localId>: N errors, M warnings`. A clean video prints no line. The last count line gives the totals of the project: `<name>: N videos, N errors, M warnings`.
- A run that is not clean ends with a `next:` line. With an error, it says to fix the first error of each file, and gives the command that shows all the errors again: `aula check --video <id>` when one video has all of them, and `aula check` when they are of more videos or of the project. With only warnings, it gives `aula timeline --video <id>` for the first video that has one. When only the project has warnings, there is no `next:` line.
- An open move (a `show` with no function) is the error `show-open-move`, also in `build` and `export`. Use `timeline` and `preview` until each move has its function.
- The core has only error rules and the warning `sound-unclear` ([A sound that is not sure](./narration.md#a-sound-that-is-not-sure)). The style warnings come from the rules of the theme (`method` of `@beff/aula-method`, [Kits](./kits.md#editorial-rules)).
- `--json` gives one JSON object with `findings`, also when an error stops the check. `localId` is that of the video of a finding. A finding of the project has no `localId`. An error of a theme is a finding of the project. Assert on `code`, never on `message`.

## timeline

- It prints each chapter, each `paragraph`, `say`, `show`, `open` and `embed` with its line and its second, and each finding under its item.
- The first row of a chapter is its card: `4    0.0 s Double the side (card, not spoken)`. The card with the title is the first row of the intro. A card that the narrator speaks has only `(card)`.
- A finding in the file of its chapter has only its line. A finding in another file, or of a chapter that did not load, is below a line with its file.
- Search the output for the first line of a `check` finding (`warning[<code>]: …`) to find its item.
- The line of a move is the name of its still: item `131` is `stills/L0131.png` in `preview`. An `embed` is `E0131.png`.
- It prints the pace of each chapter and of the video: the words and the time of the narration, with no title and no silent card. A video with one chapter and no hook does not print the pace of the video: it is that of the chapter.
- The line of a chapter gives its length and its start in the video: `What interest is (34.2 s, starts at 75.0 s)`.
- `Length: 4 min 52 s (intro 15.0 s)` is the length of the video, and that of its intro. You do not need an `export` for it. It is on the predicted clock ([Arguments](#arguments)): with the real voice, the file can be about 1 % shorter or longer. Keep that margin below a maximum length.
- With a chapter as target, only that chapter is timed: it has no start, and there is no `Length`.
- With `<chapter>:<line>`, it prints only the paragraph that holds that line. It shows and counts each error of the chapter, because an error stops the time of the whole chapter. It shows and counts no warning or open move of another paragraph. `check` and `preview` do the same.
- An error in a file that more than one chapter imports is one error, below the title of the video.
- `--json` gives the same values in seconds: `start` of each chapter, and `length` with `seconds` and `intro`. A value that is not known is `null`.
- With an error, nothing is timed: each second is `-`.
- An open move is a hold. It is not a finding: the count line counts it, `<localId>: N errors, M warnings, T open moves`. The count line of `preview` is the same.
- `--words` prints only the spoken words, to read the script as a story: each paragraph of each chapter. A line before each chapter gives its number and its heading: `--- 2. Words become times (card, not spoken) ---`. A card that the narrator speaks has only `(card)`. A `pronounce` word has its written form. It prints no notes, times, sources or findings, and the exit code is 0 when the script can be read. You cannot use it with `--json`.

## preview

- It runs the order pass of `check` first, and draws nothing after an error. It prints the findings, then one line for each chapter folder and the thumbnail, then the count line.
- It writes `<out>/<id>/` (or `<out>/<id>-L<line>/`), with the `id` of the chapter (`intro` for chapter 0), and deletes its old contents.
- `stills/L<line>.png` is the end state of each move, and `stills/card.png` is the card of the chapter with its heading. `stills/sheet-*.png` are their contact sheets.
- `motion/t<seconds>s.png` is one frame each 0.5 seconds. `motion/sheet-*.png` are their contact sheets. A picture on these sheets is 480 × 270 pixels. The file of one frame is 854 × 480 pixels: open it to see a small detail.
- `<chapter>:<line>` draws only the paragraph that holds that line. It is the fastest picture of one move. In `0:<line>`, the line is one of the module of the intro.
- `thumbnail` writes `<out>/thumbnail.png`, the thumbnail of the video. With no target, it is written too.
- The stills show the safe area (blue dashed line) and the top of the caption band (amber dashed line). `--no-guides` removes them.

Open each contact sheet with your image tool. After a correction, open only the sheets that [What costs context](../METHOD.md#what-costs-context) names. Refer to the picture review of [REVIEW.md](../REVIEW.md#the-picture-review).

## speak

It speaks sentences and writes each one as a sound file. A person then hears a voice, a name or a number with no video:

```sh
npx aula speak ../speech --video banks 2                    # chapter 2
npx aula speak ../speech --video banks 2:131                # the sentence of line 131
npx aula speak ../speech --text "A bank owes deposits."     # a phrase, with no project
```

- With no `<chapter>`, it speaks the whole video, with the intro.
- It speaks at once. An open move or a finding of a picture does not stop it.
- An error of the text of a chapter stops only that chapter. The command speaks the others, then prints the error, and the exit code is 1.
- When the speech server refuses a sentence, the command writes the files and the page of the sentences that are spoken. Then it prints the error, and the exit code is 1.
- A sentence is always whole. When a sentence starts on one line and ends on another, each of the two lines gives its file.
- The voice is the narrator of the video. For `--text`, it is `aula/george`. `--narrator <voice>` gives another voice. Give the option more than one time to hear the same sentences in more than one voice.
- `--text` takes one language: its voices must all speak it. The text is one sentence, and it gets no reading of a lexicon of a project. It has the errors and the warnings of a [heading](./narration.md#pronunciation), with no project.
- A voice that is not of aula needs [`--speech-server <url>`](#a-voice-that-is-not-of-aula).
- The sound is that of the final video, with no music. It is in the asset cache, so `export` and `build` do not speak the sentence again.

| File             | What it is                                                                                 |
| ---------------- | ------------------------------------------------------------------------------------------ |
| `L0131.wav`      | The sentence that starts on line 131. The next sentence of the same line is `L0131-2.wav`. |
| `title.wav`      | The title of the video.                                                                    |
| `text.wav`       | The sentence of `--text`.                                                                  |
| `<chapter id>/…` | The files of a chapter, when the command speaks more than one chapter.                     |
| `<voice>/…`      | The files of a voice, when the command has more than one `--narrator`.                     |
| `index.html`     | The page that plays the files. A person opens it from the disk.                            |

It prints one line for each file: its path, the line of the source, its seconds and its text. The next line is the path of the page. With `--speech-server`, the last line can be [the cost of the new sentences](#a-voice-that-is-not-of-aula).

```
/home/ana/speech/L0131.wav  banks/deposits.ts:131  1.9 s  A bank owes deposits.
/home/ana/speech/index.html
```

Open the page for the person. The command plays no sound.

## music

It lists the tracks of [the music](./narration.md#the-music-bed), and makes a sound file of each one. It needs no project.

```sh
npx aula music                                    # the tracks, and what each one is good for
npx aula music ../music --seed banks              # a file of each track
npx aula music ../music --track minor-94 --seed banks --seed banks-2
```

- A file is the mix that a video with this track and this seed has. To get another mix, give another seed. No option chooses the take of an instrument or its level, because a video cannot do it.
- A file is one loop of the four instruments, louder than in a video: there, the voice is over it.
- `--track <id>` makes only this track. `--seed <text>` makes the mix of this seed, and you can give it more than one time. The default seed is `aula`. The two options need `<out>`.
- The file is `<out>/<track>/<takes>.wav`. `<out>/index.html` is the page that plays the files, as that of [speak](#speak). The command prints the path of each file with its track and its seed, then the path of the page.
- The takes are downloaded one time, into [the asset cache](#files).

`--json` prints one JSON object. The type is:

```ts
interface Music {
  license: string; // "Apache-2.0"
  licenseUrl: string;
  noticeUrl: string;
  credit: string; // The text that names the maker of the music.
  tracks: {
    id: "major-107" | "minor-94" | "major-125"; // The value of theme.music.track.
    key: string; // "E minor"
    bpm: number;
    loopSeconds: number;
    mood: string; // "Calm and thoughtful."
    goodFor: string; // "history, a problem or a serious subject"
    instruments: {
      name: "pulse" | "piano" | "pad" | "bass";
      takes: {
        name: string; // "pulse-0"
        url: string; // The WAV file: one loop of this instrument.
        bytes: number;
        sha256: string;
      }[];
    }[];
  }[];
  // Only with <out>: the files that the command made.
  files?: {
    path: string;
    track: string;
    seed: string;
    takes: string[]; // ["pulse-1", "piano-1", "pad-1", "bass-1"]
  }[];
}
```

A track that is not there is the error `track-unknown`.

## draw

It draws one object, from code on stdin, into one PNG file:

```sh
npx aula draw /tmp/scale.png <<'EOF'
import { AulaDrawing, m } from "@beff/aula";
import { balanceScale } from "./bikes/assets.ts";
import bicycle from "./bikes/bicycle.svg";

export default AulaDrawing(() =>
  m.VGroup(m.Image(bicycle, { height: 3 }), balanceScale(0), balanceScale(0.35)).arrange(m.RIGHT),
);
EOF
```

- The code is a module. Its default export is an [`AulaDrawing`](./api.md#a-drawing), as in the module of a thumbnail.
- The code can import the files of the videos and the kit. A path starts at the current folder.
- The picture is a full frame with the theme of the project (`theme` of `aula.json`), so each object has its real size. The part of a theme that a video or a playlist adds is not in it.
- It needs no script and no narration, and it loads no video. It checks the types of the code: a [type error](#the-types) is a warning on stderr, and the command draws the picture. An error or a warning names the file `<stdin>.ts`, with the line of the code.
- It prints the path of the picture. It writes no other file, and does not change the code of the video.
- `<<'EOF'`, with the quotes, keeps each backtick and each `$` of the code. A file works too, also the module of a thumbnail. Run the command in the folder of the file when it imports other files: `cd bikes`, then `npx aula draw /tmp/thumbnail.png --project .. < thumbnail.ts`.
- A default export that is not an `AulaDrawing` is the error [`drawing-invalid`](./api.md#a-drawing).

Open the picture with your image tool.

## export

- [Share](../METHOD.md#share) says when to use this command, and when the MCP tool `export` of aula-cloud makes the file.
- Export when the person asks for a file, or as the watch gate when the person cannot open an address of your machine (Claude chat, a cloud session). Then export again after each change.
- It runs `check` first. An error stops it.
- It prints the report of `check`, then one line: `<file.mp4>: 4 min 12 s, voice aula/george, music major-125`. The music part is there only when the video has a music bed. With `--speech-server`, the last line can be [the cost of the new sentences](#a-voice-that-is-not-of-aula).
- It narrates the video in the run, with the initial narrator. The speech of each sentence is kept in the `aula-speech/` folder of the asset cache: the next export speaks only the new sentences.
- It speaks the voice of aula of the language ([Voices](./narration.md#voices)). Each other voice needs [`--speech-server <url>`](#a-voice-that-is-not-of-aula).
- `--narrator <voice>` makes the file with this voice and does not change the source, for example `--narrator aula/george`. Ask the person before you use this option: the file then has another voice than the video. A voice that is not there is the error `wrong-argument`.
- It writes the captions in a caption track of the MP4 and keeps the picture clean. The track is in the language of the video and on by default: the player turns the captions on or off. `--captions picture` always draws them in the picture, with the size and the colours of `theme.captions`; `--captions srt` gives a clean picture and `<file>.srt` next to the MP4, and `--captions off` no captions.
- The notice band is at the bottom of every frame, with or without a notice. The file shows the [notice](./kits.md#the-notice) of the video.
- It needs `ffmpeg` on the `PATH`.
- It keeps the video of each chapter and the sound of the file in the asset cache. After a change, the next export makes only the chapters that changed, and the sound. Another `--resolution`, another `--fps`, captions in the picture or another `ffmpeg` makes them all again.
- `--resolution <720|1080|1440|2160>` gives the height of the picture (default: 1080).

A 4K export (`--resolution 2160`) needs 7 GB of memory. With less, it stops at once with the error `not-enough-memory`: aula could make only one or two chapters at a time, and the export would be very slow, or fail. The memory that aula can use is [`limits.maxMemoryGigabytes`](#the-settings-of-the-computer), which is 4 when no file sets it, or the memory of the computer or container when that is less. To export in 4K, do one of these:

- On your computer, set `"limits": { "maxMemoryGigabytes": 7 }` in `~/.config/aula/config.jsonc`.
- Use `--resolution 1440`.
- Pass `--ignore-memory` to export with the memory that is there. aula makes as many chapters at a time as fit. When one chapter does not fit, the export still stops with an error.

## build

- It writes a site: the videos as static files for any host.
- It runs `check` first. An error writes no file and exits with 1.
- The output folder must be outside the project.
- To show the site to a person on this computer, serve the folder with a static file server ([Watch](../METHOD.md#watch)).
- With `--copy-cdn`, the site holds the voice of aula for the language and the music stems that the videos use, each at `aula-cdn/<key>`. With `--prebuilt`, the site holds none of these files.
- The site has what each chapter draws, saved in `aula-mix/`. The page only paints it: it loads no engine and does not run the code of the video.
- The command keeps the check and the drawing of each chapter in the asset cache, with its warnings and its lines of `console.log`. The next build or export runs the code of only the chapters that changed: their files, the files that they import, the theme, or the times of their sentences. A chapter with an error is not kept. `aula check` of the whole project keeps and uses the same checks.
- A plain build has no speech in the site. The command speaks each sentence one time to measure it, and keeps the times in the asset cache: the next build speaks only the new sentences. The browser speaks each sentence to the length that the build saved, and mixes the music.
- With `--prebuilt`, the site also has the final sound of each chapter, the voice and the music, and the browser only plays it. The command speaks each sentence in each voice of [`theme.narration.prebuiltVoices`](./narration.md#voices) and mixes the chapters. It keeps the speech and the final sounds in the asset cache, as `export` does: the next build speaks only the new sentences, and mixes only the chapters whose speech, times or music changed. The page has no setting of the music. The web host must answer range requests (`206`): most do. The site is larger by about 2.9 MB for each minute of speech and each voice. A voice that is not of aula needs [`--speech-server <url>`](#a-voice-that-is-not-of-aula). A plain build does not take this option.
- It copies the clips and the pictures of the `embed` items into `aula-mix/`.
- Refer to [A site](./site.md#a-site) for the pages and the files.

## A voice that is not of aula

`aula export`, `aula speak` and `aula build --prebuilt` speak such a voice with a speech server:

```sh
aula export video.mp4 --speech-server "https://videos.example.com/acme/speech/<token>"
aula build out --prebuilt --speech-server "https://videos.example.com/acme/speech/<token>"
```

- For a voice of aula-cloud, make the URL with its MCP tool `make_narration_url`. The URL works for one hour: after that, make a new one and run the command again. Without the option, the error is `voice-not-live`.
- aula speaks its own voices itself, for example `aula/george`. It does not ask the server for them, also when the list of the server has them.
- The URL is a secret. Do not write it in a file of the project. The commands do not print it, and the code of a video does not get it.
- The server can take money for each sentence. At its end, also after an error, the command prints the sentences that the server spoke and their cost in US dollars: `12 new sentences, $0.05`. It prints no such line when it asked for no sentence. The command keeps each sentence in the asset cache, and does not ask for it again while [the file is there](#files).
- The command asks for 8 sentences at the same time. When the provider permits another number, a person can write it in [the settings of the computer](#the-settings-of-the-computer): `{ "limits": { "speechRequestsAtOnce": 2 } }`.
- An error of the server is `speech-server`, with the text of the server. It is also the error of a person who is over a limit of speech (HTTP 402): the command does not ask for the sentence again. A sentence that the server refuses is `sentence-refused`. A voice that is not in the list of the server is `voice-not-on-server`, and one that speaks another language than the project is `voice-language`. The error gives the voices that you can use.

## player

`aula player <folder>` writes the web player of this version of aula into a new or an empty folder, for a server that shows the videos of `aula build-cloud`. A site of a plain `aula build` has the player already. The command needs no project.

## export-cloud

A server runs `aula export-cloud <video> <file.mp4>` to make the MP4 file of a video that it has built. `<video>` is a folder with the saved files of the video. The command needs no project, runs no code of a video and makes no speech. It takes the options `--narrator` (one of the prebuilt voices of the video), `--resolution`, `--fps` and `--captions` of [`export`](#export). For a project on your machine, use `aula export`.

## build-cloud

A server that shows the videos, such as aula-cloud, runs `aula build-cloud` in the project. An author does not need it.

```sh
aula build-cloud <out> --cloud <origin> --speech-server <url>
```

| Argument                | Meaning                                                                                                       |
| ----------------------- | ------------------------------------------------------------------------------------------------------------- |
| `<out>`                 | A new or an empty folder outside the project.                                                                 |
| `--speech-server <url>` | The speech server. It speaks each voice that is not of aula. With none, a video can name only voices of aula. |
| `--cloud <origin>`      | The address of the server. The files that aula downloads come from it, also when `aula.json` has no `cloud`.  |

- It always runs in the sandbox.
- It checks the videos as `aula build` does. Each video must also have a [`linkId`](#the-link-of-a-video) that no other video has. With an error, the build fails and `<out>` has no video.
- It speaks each sentence that the asset cache does not have, in each voice of [`theme.narration.prebuiltVoices`](./narration.md#voices). The speech starts when the text of a video is there, and does not wait for the checks. A sentence that is complete stays in the asset cache, also when the build fails or the command stops.
- It writes into `<out>` what each video says and shows, the final sounds, the scenes, the pictures and the clips, and the record `build.json`.
- When the check finds an error, `build.json` has the errors and the exit code is 0. It is the same when a voice is not there (`voice-not-on-server`, or `voice-not-live` with no `--speech-server`), when it speaks another language (`voice-language`), when the speech server refuses a sentence (`sentence-refused`), and when the server does not work (`speech-server`). A failure of the save writes no `build.json`, and the exit code is 1.

## Files

- The asset cache is `~/.cache/aula/assets/`. `AULA_CACHE` moves it. Its folder `cdn/` has the files that aula downloads. The first command that times or narrates downloads the narrator (about 20 MB).
- aula removes the old results from it ([The size of the asset cache](#the-size-of-the-asset-cache)).
- A download that fails stops the command. Run the command again.
- In CI, cache the asset folder between runs:

  ```yaml
  - uses: actions/cache@v4
    with:
      path: ~/.cache/aula/assets
      key: aula-assets-${{ hashFiles('package-lock.json') }}
  ```

### The size of the asset cache

The background process removes old results from the asset cache. It does this when it starts, and then every 10 minutes. First it removes each file that no command used for `unusedDays`. When a folder is still larger than `maxGigabytes`, it removes the files with the oldest last use. aula makes a file again when a command needs it.

| Folder           | Setting    | What it has                                                                                      | `unusedDays` | `maxGigabytes` |
| ---------------- | ---------- | ------------------------------------------------------------------------------------------------ | ------------ | -------------- |
| `aula-speech/`   | `speech`   | The speech of each sentence                                                                      | 90           | 10             |
| `aula-measured/` | `measured` | The word times and the loudness of the speech of each sentence                                   | 30           | 0.5            |
| `aula-check/`    | `check`    | The check of each chapter, how the voice says each text, and the predicted time of each sentence | 30           | 0.5            |
| `aula-draw/`     | `draw`     | The drawing of each chapter                                                                      | 30           | 5              |
| `aula-mix/`      | `mix`      | The final sound of each chapter in each prebuilt voice                                           | 30           | 5              |
| `aula-render/`   | `render`   | The video of each chapter of an MP4 file                                                         | 30           | 5              |
| `aula-sound/`    | `sound`    | The sound of each MP4 file                                                                       | 30           | 1              |

- A file with a use in the last 2 days always stays, also when its folder is too large.
- The files of `cdn/` always stay. To remove them, delete the folder: the next command downloads what it needs.

[The settings of the computer](#the-settings-of-the-computer) can give other numbers.

### The settings of the computer

A person can write settings in the file `~/.config/aula/config.jsonc`. When `XDG_CONFIG_HOME` is set, the file is `$XDG_CONFIG_HOME/aula/config.jsonc`:

```jsonc
{
  // The size of the asset cache.
  "cache": {
    "speech": { "maxGigabytes": 30, "unusedDays": 365 },
  },
  "limits": {
    // The sentences that a command asks of the speech server at the same time.
    "speechRequestsAtOnce": 2,
    // More work at the same time.
    "maxMemoryGigabytes": 8,
  },
}
```

| Setting                       | What it is                                                                                                                                                                               | Without it                                  |
| ----------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------- |
| `cache.<setting>`             | The limits of a folder of [the asset cache](#the-size-of-the-asset-cache). An entry needs the two numbers. `maxGigabytes` is larger than 0. `unusedDays` is a whole number of 3 or more. | The numbers of the table of the asset cache |
| `limits.speechRequestsAtOnce` | The sentences that a command asks of [the speech server](#a-voice-that-is-not-of-aula) at the same time. It is a whole number of 1 or more.                                              | 8                                           |
| `limits.maxMemoryGigabytes`   | The most memory of one process of aula, with the programs that it starts. It is a number of 1 or more. When the computer or its container has less memory, that number is the limit.     | 4                                           |

- The file is for all the projects of the person. These are not settings of a project, so `aula.json` does not take them.
- With less memory, aula does less work at the same time, and is slower. Work that is larger than the limit is the error `not-enough-memory`, for example a video at 2160 in 1 GB. Only a command with `--isolation sandbox` ends when it uses more than `maxMemoryGigabytes`.
- A change needs no restart. A wrong file stops each command, with an error that names the setting.

## Diagnostics

Each command prints each problem in one format. The findings of a file are below one line with its path:

```text
double-the-side.ts
  8:23 error[before-first-paragraph]: say: called before the first paragraph()
       fix: start the paragraph first: paragraph()
```

- A finding is one line: `<line>:<col> <severity>[<code>]: <message>`.
- A fix prints as `fix:` below the first finding that has it. A later finding with the same fix does not print it again.
- A video prints at most 5 lines of each code, then one line with a count such as `… 12 more layout-frame: aula check --video <id> --json gives all`. `--json` has no cap.
- Fix the first error first. A later error can come from it. A type error is above the others, also when it is a warning, and it often gives the cause.
- A chapter whose code runs for 60 s ends the command. Only this text prints, with no place, and the exit code is 1:

```text
error: a chapter ran for 1 min 0 s and did not end
  fix: look for a loop with no end in the code of the chapter
```

- When the process that runs a command ends before the command, the exit code is 1. Run the command again: a new process starts. With `--isolation process`, the text of the crash is above the error, and the first line is `error: the process that ran this command ended`.

```text
error: the aula daemon ended while it ran this command
  the log: <path>
    <the last lines of the log>
  fix: run the command again. It starts a new one.
```

### The types

`check`, `timeline`, `preview`, `speak`, `export` and `build` check the types of the files that they use. The code runs with a type error too, and the command gives all its results.

| Command                                            | A type error is                                                                           |
| -------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| `check`, `build` (with `--prebuilt` too), `export` | An error `TS<number>`: the exit code is 1, and the command writes no site and no MP4 file |
| `build-cloud`                                      | An error `TS<number>`: the [build fails](#build-cloud)                                    |
| `preview`, `timeline`, `speak`, `draw`             | A warning `TS<number>`                                                                    |

An example of `aula preview`:

```text
shared/roads.ts
  3:31 warning[TS2551]: Property 'Sqare' does not exist on type 'typeof import("@beff/aula")'. Did you mean 'Square'?
bridges/the-bridge.ts
  12:16 error[type-error]: m.Sqare is not a function
```

- Correct each type error before a video is complete. aula ignores an option that does not exist, so its picture is wrong with no other message.
- The type errors are the first findings of the command. When the code fails too, they are above its error.
- A type error shows one time in a command, also when many chapters import its file.
- A file that is not correct TypeScript, for example with a missing bracket, is an error of each command (`module-error`). aula does not check the types of that file.
- An import that is only for a type, and that aula cannot use, has the code of the import, for example `import-missing`. Its level is that of a type error.
- aula checks the TypeScript files that the command loads: the themes, the videos and the chapters of the command, and each file that they import. `aula check --video <id> <chapter>` does not show a type error of another chapter or of another video. `aula check` with no chapter and no `--video` finds them all.
- It does not check a package in `node_modules` or a JavaScript file.
- The settings are fixed. aula does not read the `tsconfig.json` of the project.
- There is nothing to install. The types of `@beff/aula` and `@beff/aula-method` are those of the `aula` program.
- [The runtime of a video](./runtime.md) gives the names that the code can use. Each other name is a type error.

### Finding codes

A code that is not in this list is a rule of the theme. The rules of the method are in [Editorial rules](./kits.md#editorial-rules).

| Group               | Codes                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| ------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Chapter items       | `before-first-paragraph`, `paragraph-no-say`, `last-paragraph-no-say`, `chapter-no-paragraph`, `paragraph-bad-lead`, `empty-say`, `say-latex`, `say-spaces`, `say-inline-form`, `show-no-timing`, `show-bad-timing`, `show-empty-note`, `show-before-say`, `show-after-embed`, `show-duplicate-move`, `embed-empty-note`, `embed-file`, `embed-before-say`, `embed-duplicate`, `chapter-no-ambient-motion`, `chapter-bad-ambient-motion`, `empty-heading`                                                                                                                                                                                                                                       |
| The API             | `camera-frame-shape`, `camera-frame-child`, `zoomed-display-fixed`, `loop-no-formula`, `loop-shape`, `loop-in-function`, `wait-bad-duration`, `play-bad-runtime`, `chapter-reentrant`, `chapter-replace-not-on-stage`, `text-outside-chapter`, `heading-cue-no-narration`, `bad-argument`, `api-error`, `animation-consumed`, `move-to-target-no-target`, `path-boolean-empty`, `bad-curve`, `bad-color`, `svg-path-bad`, `mobject-bad-points`, `mobject-no-tip-path`, `mobject-not-on-path`, `mobject-zero-axis`, `group-cycle`, `mobject-no-points`, `mobject-no-saved-state`, `mobject-not-number`, `number-line-bad-range`, `image-no-size`, `image-svg`, `code-no-grammar`, `tex-bad-path` |
| Types               | `TS<number>`: an error of the TypeScript compiler, for example `TS2322` ([The types](#the-types))                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| JavaScript errors   | `thrown`, `syntax-error`, `reference-error`, `type-error`, `range-error`, `rule-threw`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| Engine limits       | `limit-group-depth`, `limit-animation-depth`, `limit-curves`, `limit-shapes`, `limit-recording`, `limit-scene`, `limit-memory`, `sentence-too-long`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| Slides              | `slide-empty`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| Narration           | `title-no-spoken`, `heading-no-spoken`, `paragraph-no-spoken`, `cue-no-spoken`, `say-unclear`, `sound-unclear` (a warning), `pronounce-word`, `pronounce-ipa`, `lexicon-shape`, `lexicon-key`, `lexicon-ipa`, `narration-too-long`                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| Video, files, fonts | `id-invalid`, `id-duplicate`, `link-id-missing`, `link-id-invalid`, `link-id-duplicate`, `drawing-invalid`, `voice-unknown`, `voice-language`, `track-unknown`, `voice-download`, `pause-invalid`, `no-aula-json`, `bad-aula-json`, `bad-module`, `no-chapter`, `import-missing`, `import-dynamic`, `import-outside`, `import-kind`, `import-form`, `module-error`, `asset-path`, `asset-kind`, `asset-missing`, `asset-file`, `font-file`, `unknown-font`, `missing-font-weight`, `missing-font-italic`                                                                                                                                                                                        |
| Commands            | `wrong-argument`, `show-open-move`, `version-mismatch`, `not-enough-memory`, `ffmpeg-stopped`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |

These codes are bugs of aula, not of the video. Report them with the chapter line: `engine-error`, `engine-part-tape`, `engine-stopped`, `paragraph-no-cue`, `narration-speech-mismatch`, `narration-error`, `g2p-not-loaded`, `g2p-load-error`, `tts-error`, `tts-g2p`, `warp-error`, `music-error`, `music-load`, `task-in-task`.
