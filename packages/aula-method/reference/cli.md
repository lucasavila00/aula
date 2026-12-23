# CLI

The `aula` command is in `@beff/aula-cli`. Run it as `npx aula <command>`. `aula --help` lists the commands, and `aula <command> --help` gives the arguments and the options of each command. This page gives only what `--help` does not.

## Arguments

- The repository is the current folder. Its `aula.json` names the entry module, the theme module and the narration language: `{ "entry": "./video.ts", "theme": "./theme.ts", "language": "en" }`. The language is `en`, `pt-BR` or `es`. The optional `bundle` field is for [`build`](#build). The optional `"warningsAreErrors": true` makes each warning of each video an error ([Exit codes](#exit-codes)). The optional `"cloud": "https://videos.example.com"` names an aula-cloud install: aula downloads the voice files from it, and the pages of a site load them from it. When you set `cloud`, name only voices that aula-cloud prepares ([Voices](./narration.md#voices)). A missing or unknown field is `bad-aula-json`. `entry` and `theme` are relative paths ([The theme](./kits.md#the-theme-of-the-repository-and-the-two-contracts)).
- `--repository <folder>` reads the `aula.json` of `<folder>` in place of the current folder.
- `<chapter>` is the number of the chapter in the chapter list of the page: `1` is the first item of `chapters`, and `0` is the title card. A command loads only the chapters that it names.
- On a series, `timeline`, `preview` and `export` need `--video <id>`.

When a newer aula is on npm, `check`, `timeline`, `preview`, `export` and `build` print one line on stderr: `aula <version> is out of date`. Refer to [Update aula](../METHOD.md#update-aula).

`check`, `timeline` and `preview` make no sound. They time the moves on aula-voice's predicted clock, whatever the voice. `export` and the page of a site narrate with the real voice, so a timing finding near a limit can move a little.

## What to use for each check

| To check                                               | Use                                                                    |
| ------------------------------------------------------ | ---------------------------------------------------------------------- |
| Errors, open moves, timing warnings                    | `aula check`                                                           |
| The text, the moves in order, each finding at its item | `aula timeline`                                                        |
| The pictures                                           | `aula preview`                                                         |
| The narration and the whole video, with sound          | the person, on the page of `aula build` or in the MP4 of `aula export` |

Do not use `export` for your own checks. It is the slowest command, and it shows nothing new.

## Exit codes

- Exit code 1: an error, or a command that cannot run.
- The three aula packages have different versions: each command stops with `version-mismatch`. `--help` and `--version` still print.
- A warning does not change the exit code.
- Exception: with `"warningsAreErrors": true` in `aula.json`, `check`, `export` and `build` report each warning as an error.
- A note (a word with an unclear reading) is a finding with the severity `note`. It does not change the exit code.

## install

- Run it as `npx -y @beff/aula-cli@latest install`. It installs and updates. It saves the exact version of the three aula packages.
- It needs the aula program of the version on `PATH`. Refer to [Set up a repository](../METHOD.md#set-up-a-repository).
- The skills are links to `node_modules/@beff/aula-method/skills/`, never copies. It replaces a link that is there. It does not touch a file or a folder at that path: that step fails.
- A failed step does not stop the other steps. Each failed step is an `install-failed` error with the path, the reason and what to do next. The exit code is then 1.
- `--dry-run` prints each step that it would do, and changes nothing. It gives the same errors and the same exit code.

## Repository layout

The method has one layout for a repository. The rules `repository-layout` and `repository-import` of the method report each module or import that is not in it, and the rule `file-names` reports each code file whose name is not in `kebab-case`. The theme sets the severity of each rule and the styles of the names. Refer to [Rules of the repository](kits.md#rules-of-the-repository).

```text
finance/
├── aula.json  package.json  theme.ts
├── index.ts                    the list: AulaLibrary or AulaSeries of the videos
├── shared/                     code that any video can import
└── compound-interest/          one video: the folder has the name of the video id
    ├── index.ts                AulaVideo
    ├── thumbnail.ts
    ├── what-interest-is.ts     a chapter
    └── names.ts  chart.svg     the other files of the video
```

- The module of a video is `<id>/index.ts`. A chapter module is a file directly in the folder of its video (`repository-layout`).
- Each other module of the repository is in a video folder or in `shared/`, or is the entry or the theme (`repository-layout`).
- A file of a video imports only its own folder, `shared/` and packages. `shared/` and the theme import only `shared/` and packages (`repository-import`).
- A repository of one video with no folders (`aula.json` beside the chapters) gets no warning for this layout. The rules start when the entry is a series or a library.
- These two rules read only the modules that the entry, the theme or a video loads. A module of a package is not a module of the repository. `file-names` checks each code file, also one that no module imports.

## check

- It checks each video of the repository, or the one that `--video` names.
- With chapter numbers, it loads and runs only those chapters. Another chapter can be half-written.
- A clean video in a repository of more than one video prints no line. The last line gives the totals: `<name>: N videos, N errors, M warnings, T open moves, N notes`. The count line of one video is `<id>: N errors, M warnings, T open moves, N notes`.
- A run that is not clean ends with one `next:` line. With an error, it gives `aula check --video <id>` to fix the first error of each file. With a warning, a note or an open move, it gives `aula timeline --video <id>`.
- An open move (a `show` with no function) is a hold. It is not a finding.
- The core has only error rules. The style warnings come from the rules of the theme (`method` of `@beff/aula-method`, [Kits](./kits.md#editorial-rules)).
- `--json` gives one JSON object with `findings` and `notes`, also when an error stops the check. Assert on `code`, never on `message`.
- The cue clocks are kept in the `cues/` folder of the asset cache. If an entry does not parse, delete that folder.

## timeline

- It prints each chapter, each `paragraph`, `say`, `show`, `open` and `embed` with its line and its second, and each finding under its item.
- Search the output for the first line of a `check` finding (`warning[<code>]: …`) to find its item.
- The line of a move is the name of its still: item `131` is `stills/L0131.png` in `preview`. An `embed` is `E0131.png`.
- It prints the pace of each chapter and of the video: the words and the time of the narration, with no title card. A video of one chapter does not print the pace of the video.
- The line of a chapter gives its length and its start in the video: `What interest is (34.2 s, starts at 1 min 15 s)`.
- `Length: 4 min 52 s (title card 5 s)` is the length of the video, with the title card. You do not need an `export` for it. It is on the predicted clock ([Arguments](#arguments)): with the real voice, the file can be about 1 % shorter or longer. Keep that margin below a maximum length.
- With a chapter as target, only that chapter is timed: it has no start, and there is no `Length`.
- `--json` gives the same values in seconds: `start` of each chapter, and `length` with `seconds` and `titleCard`. A value that is not known is `null`.
- With an error, nothing is timed: each second is `-`.

## preview

- It runs the order pass of `check` first, and stops on an error. It prints one line for each chapter folder, then the thumbnail, and the count line when a count is not 0.
- It writes `<out>/<id>/` (or `<out>/<id>-L<line>/`), with the `id` of the chapter, and deletes its old contents.
- `stills/L<line>.png` is the end state of each move. `stills/sheet-*.png` are their contact sheets.
- `motion/t<seconds>s.png` is one frame each 0.5 seconds. `motion/sheet-*.png` are their contact sheets.
- `<chapter>:<line>` draws only the paragraph that holds that line. It is the fastest picture of one move.
- `thumbnail` writes `<out>/thumbnail.png`, the thumbnail of the video. With no target, it is written too.
- The stills show the safe area (blue dashed line) and the top of the caption band (amber dashed line). `--no-guides` removes them.

Open each contact sheet with your image tool. Refer to the picture review of [REVIEW.md](../REVIEW.md#the-picture-review).

## export

- Export when the person asks for a file, or as the watch gate when the person cannot open an address of your machine (Claude chat, a cloud session). Then export again after each change.
- It runs `check` first. An error or an open move stops it.
- It prints the report of `check`, then one line: `<file.mp4>: 4 min 12 s, music major-125`. The music part is there only when the video has a music bed.
- It narrates the video in the run, with `--voice` or the initial narrator.
- It writes the captions as a soft subtitle track in the MP4, on by default in the language of the video, and a clean picture: the player turns them on or off. `--captions picture` draws them in the picture, as the player shows them, with the size and colours of `theme.captions`; `--captions srt` gives a clean picture and `<file>.srt` next to the MP4, and `--captions off` no captions.
- The notice band is at the bottom of every frame, with or without a notice. The file shows the [notice](./kits.md#the-notice) of the video, and the notice of a non-commercial voice before it.
- It needs `ffmpeg` on the `PATH`.
- `--host-url <url>` is for a host such as aula-cloud: the host gives the audio and keeps the video of each chapter. The command then makes no speech, and draws only the chapters that the host does not have.

## build

- It writes a site: the videos as static files for any host.
- It runs `check` first. An error writes no file and exits with 1.
- The output folder must be outside the repository.
- To show the site to a person on this computer, serve the folder with a static file server ([Watch](../METHOD.md#watch)).
- With `--copy-cdn`, the site holds the aula voice, the music stems that the videos use, and the voices in `bundle.voices` of `aula.json` (a list of ids, or `"all"`), each at `aula-cdn/<key>`. A voice that a theme names must be in `bundle.voices`.
- It writes one bundle folder for each video: its manifest, its code and its media files.
- Refer to [A site](./site.md#a-site) for the pages and the files.

With `--json-metadata <file>`, the command also writes a metadata file. The file lists the cue keys and each video's initial narrator and pre-narrators. With `--thumbnails <folder>`, it writes a PNG for each video. The site has no audio.

## narrate

A host runs `aula narrate <list.json> <folder> --narrator-url <url>` with the same version of aula that made the site. Each entry gives the voice id, cue key and hash. The command checks all hashes before it writes a finished cue at `<folder>/<hash>`. It speaks the voices of aula itself. It asks the server at `<url>` for the speech of the English voices of Phonon. No host prepares another voice: it is an error. It needs no repository.

## tokens

Use it to [test a reading](./narration.md#test-a-reading).

With `<chapter>` or `<chapter>:<line>`, it writes one JSON line for each `say`: `{"file", "line", "text", "phonemes"}`. The heading is the first line of a chapter, and chapter `0` has the title.

```sh
npx aula tokens --video <id> 2
```

- The phonemes are those that the `aula` voices speak, with the video lexicon and each `pronounce`.
- A voice reads one sentence at a time. When a sentence continues in the next `say`, the line of the first `say` has the full sentence, and the next `say` has no line for it.
- An error in the text of the chapter, in the title or in the lexicon stops the command. The moves do not run.

With no chapter, it reads JSON lines `{"id"?, "text"}` on stdin and writes the phonemes and token ids on stdout. With `--video <id>`, it uses the language and the lexicon of that video.

```sh
echo '{"id": "a", "text": "It costs $5."}' | npx aula tokens --video <id>
```

## Files

- The asset cache is `~/.cache/aula/assets/`. `AULA_CACHE` moves it. The first command that times or narrates downloads the narrator (about 20 MB).
- A download that fails stops the command. Run the command again.
- In CI, cache the asset folder between runs:

  ```yaml
  - uses: actions/cache@v4
    with:
      path: ~/.cache/aula/assets
      key: aula-assets-${{ hashFiles('package-lock.json') }}
  ```

## Diagnostics

Each command prints each problem in one format. The findings of a file are below one line with its path:

```text
double-the-side.ts
  8:23 error[before-first-paragraph]: video errors, chapter 1: say: called before the first paragraph()
       fix: start the paragraph first: paragraph()
```

- A finding is one line: `<line>:<col> <severity>[<code>]: <message>`. The place can be a line only, as on a note (`21 note[ambiguous]: …`).
- A note is a finding with the severity `note`.
- A fix prints as `fix:` below the first finding that has it. A later finding with the same fix does not print it again.
- A video prints at most 5 lines of each code, then one line with a count such as `… 12 more layout-frame: aula check --video <id> --json gives all`. `--json` has no cap.
- Fix the first error first. A later error can come from it.

### The types

Each command that loads the videos checks their types before it runs their code. A type error stops the command, and the exit code is 1.

- aula checks the entry and the theme of `aula.json`, and each TypeScript file that they import. It does not check a file that no video imports, a package in `node_modules` or a JavaScript file.
- The settings are fixed. aula does not read the `tsconfig.json` of the project.
- There is nothing to install. The types of `@beff/aula` and `@beff/aula-method` are those of the `aula` program.
- A video has the names of the language (ES2024) and `console`. The other names of Node and of the browser, for example `process` and `document`, are errors.

### Finding codes

A code that is not in this list is a rule of the theme. The rules of the method are in [Editorial rules](./kits.md#editorial-rules).

| Group               | Codes                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Chapter items       | `before-first-paragraph`, `paragraph-no-say`, `last-paragraph-no-say`, `chapter-no-paragraph`, `paragraph-bad-lead`, `empty-say`, `say-latex`, `say-spaces`, `say-inline-form`, `show-no-timing`, `show-bad-timing`, `show-empty-note`, `show-before-say`, `show-after-embed`, `show-duplicate-move`, `embed-empty-note`, `embed-file`, `embed-before-say`, `embed-duplicate`, `chapter-no-camera`, `chapter-bad-camera`, `empty-heading`                                                                                                                                |
| The API             | `real-clock-change`, `wait-bad-duration`, `play-bad-runtime`, `chapter-reentrant`, `chapter-replace-not-on-stage`, `text-outside-chapter`, `heading-cue-no-narration`, `bad-argument`, `api-error`, `animation-consumed`, `move-to-target-no-target`, `path-boolean-empty`, `bad-curve`, `bad-color`, `svg-path-bad`, `mobject-bad-dim`, `mobject-bad-points`, `mobject-no-tip-path`, `mobject-no-points`, `mobject-no-saved-state`, `mobject-not-number`, `number-line-bad-range`, `image-no-size`, `image-svg`, `code-no-grammar`, `tex-bad-transform`, `tex-bad-path` |
| Types               | `TS<number>`: an error of the TypeScript compiler, for example `TS2345` ([The types](#the-types))                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| JavaScript errors   | `thrown`, `syntax-error`, `reference-error`, `type-error`, `range-error`, `rule-threw`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| Engine limits       | `limit-group-depth`, `limit-animation-depth`, `limit-curves`, `limit-shapes`, `limit-recording`, `sentence-too-long`                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| Slides              | `slide-empty` (off with `page.slides: false`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| Narration           | `empty-title`, `title-no-spoken`, `heading-no-spoken`, `paragraph-no-spoken`, `cue-no-spoken`, `pronounce-word`, `pronounce-symbols`, `pronounce-empty`, `pronounce-error`, `lexicon-symbols`, `lexicon-no-phonemes`, `lexicon-reading`, `lexicon-shape`, `lexicon-key`, `lexicon-empty-reading`, `g2p-read-error`                                                                                                                                                                                                                                                       |
| Video, files, fonts | `id-invalid`, `id-duplicate`, `thumbnail-missing`, `thumbnail-invalid`, `chapter-static-import`, `voice-unknown`, `voice-language`, `track-unknown`, `voice-download`, `pause-invalid`, `no-aula-json`, `bad-aula-json`, `bad-entry`, `no-chapter`, `import-missing`, `import-kind`, `asset-path`, `asset-kind`, `asset-missing`, `asset-file`, `font-file`, `unknown-font`, `missing-font-weight`, `missing-font-italic`                                                                                                                                                |
| Commands            | `wrong-argument`, `show-open-move`, `bundle-error`, `not-listed`, `version-mismatch`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |

These codes are bugs of aula, not of the video. Report them with the chapter line: `engine-error`, `engine-part-tape`, `unreachable`, `js-callback-threw`, `paragraph-no-cue`, `narration-speech-mismatch`, `narration-error`, `g2p-not-loaded`, `g2p-load-error`, `tts-error`, `tts-g2p`, `warp-error`, `music-error`, `music-load`, `task-in-task`.
