# CLI

The `aula` command is in `@beff/aula-cli`. Run it as `pnpm aula <command>`. `aula <command> --help` gives the arguments and the options of each command. This page gives only what `--help` does not.

## Arguments

- The root is the current folder. Its `aula.json` names the entry module, the theme module and the narration language: `{ "entry": "./video.ts", "theme": "./theme.ts", "language": "en" }`. The language is `en`, `pt-BR` or `es`. The optional `bundle` field is for [`site`](#site). The optional `"warningsAreErrors": true` makes each warning of each video an error ([Exit codes](#exit-codes)). A missing or unknown field is `bad-aula-json`. The theme can be a package specifier, such as `"my-kit/theme"` ([Kits](./kits.md#the-theme-of-the-root-and-the-two-contracts)).
- `--root <folder>` reads the `aula.json` of `<folder>` in place of the current folder.
- `<chapter>` is the number of the chapter in the chapter list of the page: `1` is the first item of `chapters`, and `0` is the title card. A command loads only the chapters that it names.
- On a series, `timeline`, `preview` and `export` need `--video <id>`.

## Commands

| Command | Use |
| --- | --- |
| [`aula install [--dry-run]`](#install) | Installs or updates aula, and links the skills. |
| [`aula check [<chapter> ...] [--video <id>] [--include-drafts] [--json]`](#check) | The gate. CI runs it. |
| [`aula timeline [<chapter>[:<line>] ...] [--video <id>] [--include-drafts] [--json]`](#timeline) | The video as text, with each finding under its item. |
| [`aula preview <out> [<chapter>[:<line>] ...] [--video <id>] [--include-drafts] [--no-guides]`](#preview) | PNG stills and contact sheets. |
| [`aula export <file.mp4> [--video <id>] [--include-drafts] [--captions <picture|track|srt|off>] [--notice <text>] [--resolution <720|1080|1440|2160>] [--fps <30|60>] [--voice <voice>]`](#export) | The MP4 file for a person. Never a check. Needs `ffmpeg`. |
| [`aula web [--include-drafts] [--port <port>] [--host <host>]`](./web.md) | The web player, for the person. |
| [`aula site <out> [--include-drafts] [--base <path>] [--copy-assets]`](#site) | A static website of the videos. |
| [`aula tokens [--video <id>] [--include-drafts] [--language <language>]`](#tokens) | Kokoro token ids of texts. |

When a newer aula is on npm, `check`, `timeline`, `preview`, `export`, `site` and `web` print one line on stderr: `aula <version> is out of date`. Refer to [Update aula](../../packages/aula-method/METHOD.md#update-aula).

`check`, `timeline` and `preview` make no sound. They time the moves on aula-voice's predicted clock, whatever the voice. `export` and `aula web` narrate with the real voice, so a timing finding near a limit can move a little.

## What to use for each check

| To check | Use |
| --- | --- |
| Errors, open moves, timing warnings | `aula check` |
| The text, the moves in order, each finding at its item | `aula timeline` |
| The pictures | `aula preview` |
| The narration and the whole video, with sound | the person, in `aula web` or in the MP4 of `aula export` |

Do not use `export` for your own checks. It is the slowest command, and it shows nothing new.

## Exit codes

- Exit code 1: an error, or a command that cannot run.
- The three aula packages have different versions: each command stops with `version-mismatch` ([ADR 15](../adr/15-one-version-of-aula.md)). `--help` and `--version` still print.
- A warning does not change the exit code.
- Exception: with `"warningsAreErrors": true` in `aula.json`, `check`, `export` and `site` report each warning as an error.
- A note (a word with an unclear reading) is not a finding. It does not change the exit code.
- A root where each video is a draft exits with 0.

## install

- Run it as `npx -y @beff/aula-cli@latest install`. It installs and updates. It saves the exact version of the three aula packages.
- The skills are links to `node_modules/@beff/aula-method/skills/`, never copies. It replaces a link that is there. It does not touch a file or a folder at that path: that step fails.
- A failed step does not stop the other steps. Each failed step is an `install-failed` error with the path, the reason and what to do next. The exit code is then 1.
- `--dry-run` prints each step that it would do, and changes nothing. It gives the same errors and the same exit code.

## check

- It checks each video of the root, or the one that `--video` names.
- With chapter numbers, it loads and runs only those chapters. Another chapter can be half-written.
- It ends with the count line: `<name>: N errors, M warnings, T open moves`.
- An open move (a `show` with no function) is a hold. It is not a finding.
- The core has only error rules. The style warnings come from the rules of the theme (`method()` of `@beff/aula-method`, [Kits](./kits.md#editorial-rules)).
- `--json` gives one JSON object with `findings` and `notes`, also when an error stops the check. Assert on `code`, never on `message`.
- The cue clocks are kept in the `cues/` folder of the asset cache. If an entry does not parse, delete that folder.

## timeline

- It prints each chapter, each `paragraph`, `say`, `show`, `open` and `embed` with its line and its second, and each finding under its item.
- Search the output for the first line of a `check` finding (`warning[<code>]: …`) to find its item.
- The line of a move is the name of its still: item `131` is `stills/L0131.png` in `preview`. An `embed` is `E0131.png`.
- It prints the pace of each chapter and of the video.
- With an error, nothing is timed: each second is `-`.

## preview

- It runs the order pass of `check` first, and stops on an error. It prints no warnings: run `timeline`.
- It writes `<out>/<id>/` (or `<out>/<id>-L<line>/`), with the `id` of the chapter, and deletes its old contents.
- `stills/L<line>.png` is the end state of each move. `stills/sheet-*.png` are their contact sheets.
- `motion/t<seconds>s.png` is one frame each 0.5 seconds. `motion/sheet-*.png` are their contact sheets.
- `<chapter>:<line>` draws only the paragraph that holds that line. It is the fastest picture of one move.
- `thumbnail` writes `<out>/thumbnail.png`, the thumbnail of the video. With no target, it is written too.
- The stills show the safe area (blue dashed line) and the top of the caption band (amber dashed line). `--no-guides` removes them.

Open each contact sheet with your image tool. Refer to the picture review of [REVIEW.md](../../packages/aula-method/REVIEW.md#the-picture-review).

## export

- Export when the person asks for a file, or as the watch gate when the person cannot open an address of your machine (Claude chat, a cloud session). Then export again after each change.
- It runs `check` first. An error or an open move stops it.
- It narrates the video in the run, with `--voice` or the narrator of the theme.
- It draws the captions in the picture, as the player shows them, with the size and colours of `theme.captions`. `--captions track` gives a clean picture and a soft subtitle track, `--captions srt` a clean picture and `<file>.srt` next to the MP4, and `--captions off` no captions.
- `--notice <text>` replaces the [notice](./kits.md#the-notice) of the theme in this file. No option removes a notice.
- It needs `ffmpeg` on the `PATH`.

## site

- It runs `check` first. An error writes no file and exits with 1.
- The output folder must be outside the root.
- A draft has no row and no page, but its code stays in the files. To keep a video out, remove its import from the entry module ([Draft videos](./web.md#draft-videos)).
- With `--copy-assets`, the site holds the aula voice, the music stems that the videos use, and the voices in `bundle.voices` of `aula.json` (a list of ids, or `"all"`). A voice that a theme names must be in `bundle.voices`.
- Refer to [A site](./web.md#a-site) for the pages.

## tokens

It reads JSON lines `{"id"?, "text"}` on stdin and writes the phonemes and token ids on stdout. With `--video <id>`, it uses the language and the lexicon of that video: use it to [test a reading](./narration.md#test-a-reading).

```sh
echo '{"id": "a", "text": "It costs $5."}' | pnpm aula tokens --language en
```

## Files

- The asset cache is `~/.cache/aula/assets/`. `AULA_CACHE` moves it. The first command that times or narrates downloads the narrator (about 17 MB).
- A download that fails stops the command. Run the command again.
- In CI, cache the asset folder between runs:

  ```yaml
  - uses: actions/cache@v4
    with:
      path: ~/.cache/aula/assets
      key: aula-assets-${{ hashFiles('pnpm-lock.yaml') }}
  ```

## Diagnostics

Each command prints each problem in one format:

```text
error[before-first-paragraph]: video errors, chapter 1: say: called before the first paragraph()
 --> packages/aula-cli/test/fixtures/errors/say-first.ts:8:23
  |
8 |   timeline: () => [say`Words before the paragraph.`],
  |                       ^
  = hint: start the paragraph first: paragraph()
```

- The first line is `<severity>[<code>]: <message>`. It is the same in `check`, `timeline` and `preview`.
- The message and the hint give the fix.
- Fix the first error first. A later error can come from it.

### Finding codes

A code that is not in this list comes from a kit or a rule of the theme.

| Group | Codes |
| --- | --- |
| Chapter items | `before-first-paragraph`, `paragraph-no-say`, `last-paragraph-no-say`, `chapter-no-paragraph`, `paragraph-bad-lead`, `empty-say`, `say-latex`, `say-spaces`, `say-inline-form`, `show-no-timing`, `show-bad-timing`, `show-empty-note`, `show-before-say`, `show-after-embed`, `show-duplicate-move`, `embed-empty-note`, `embed-file`, `embed-before-say`, `embed-duplicate`, `chapter-no-camera`, `chapter-bad-camera`, `empty-heading` |
| The API | `real-clock-change`, `wait-bad-duration`, `play-bad-runtime`, `chapter-reentrant`, `chapter-replace-not-on-stage`, `text-outside-chapter`, `heading-cue-no-narration`, `bad-argument`, `api-error`, `animation-consumed`, `move-to-target-no-target`, `path-boolean-empty`, `bad-curve`, `bad-color`, `svg-path-bad`, `mobject-bad-dim`, `mobject-bad-points`, `mobject-no-tip-path`, `mobject-no-points`, `mobject-no-saved-state`, `mobject-not-number`, `number-line-bad-range`, `image-no-size`, `image-svg`, `code-no-grammar`, `tex-bad-transform`, `tex-bad-path` |
| JavaScript errors (run `tsc` first) | `thrown`, `syntax-error`, `reference-error`, `type-error`, `range-error`, `rule-threw` |
| Engine limits | `limit-group-depth`, `limit-animation-depth`, `limit-curves`, `limit-shapes`, `limit-recording`, `limit-narration-text`, `sentence-too-long` |
| Slides | `slide-empty` (off with `page.slides: false`) |
| Narration | `empty-title`, `title-no-spoken`, `heading-no-spoken`, `paragraph-no-spoken`, `cue-no-spoken`, `pronounce-word`, `pronounce-symbols`, `pronounce-empty`, `pronounce-error`, `lexicon-symbols`, `lexicon-no-phonemes`, `lexicon-reading`, `lexicon-shape`, `lexicon-key`, `lexicon-empty-reading`, `misaki-read-error` |
| Video, files, fonts | `id-invalid`, `id-duplicate`, `thumbnail-missing`, `thumbnail-invalid`, `chapter-static-import`, `voice-unknown`, `track-missing`, `track-unknown`, `voice-download`, `accent-contrast`, `pause-invalid`, `no-aula-json`, `bad-aula-json`, `bad-entry`, `no-chapter`, `import-missing`, `import-kind`, `asset-path`, `asset-kind`, `asset-missing`, `asset-file`, `font-file`, `unknown-font`, `missing-font-weight`, `missing-font-italic` |
| Commands | `wrong-argument`, `show-open-move`, `bundle-error`, `not-listed`, `version-mismatch` |
| Method: picture | `layout-frame`, `notice-overlap`, `caption-overlap`, `layout-overlap`, `layout-shape`, `layout-arrow`, `layout-tiny`, `layout-contrast`, `layout-glyph` (error), `layout-brief`, `picture-too-large`, `shared-object-play` |
| Method: storyboard | `no-metaphor`, `paragraph-no-move`, `sparse-pictures`, `held-picture-says`, `embed-no-sentence` |
| Method: clock | `narration-waits`, `slow-move`, `text-brief`, `long-paragraph`, `fast-chapter`, `held-picture-speech` |
| Method: root | `music-same-seed`, `music-same-bed` |
| Method: paragraph notes | `method-no-mechanism`, `method-missing-source` |

The method codes are warnings unless marked. They come only from `method()` in the theme.

These codes are bugs of aula, not of the video. Report them with the chapter line: `engine-error`, `engine-part-tape`, `unreachable`, `js-callback-threw`, `paragraph-no-cue`, `narration-speech-mismatch`, `narration-error`, `g2p-not-loaded`, `g2p-load-error`, `tts-error`, `warp-error`, `music-error`, `music-load`, `task-in-task`.
