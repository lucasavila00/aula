# Contract: build and play

The host runs the CLI that the repository pins and serves the site it builds. This contract covers the data that the host exchanges with the CLI and the built player.

| Host  | aula of the repository | Works                                                                                                                          |
| ----- | ---------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| Newer | Older                  | Yes. A host update does not break the videos that people made before it. |
| Older | Newer                  | Yes. A person gets each new aula release (fixes of aula, of `@beff/aula-method`, of the player) without an update of the host. |

Both releases must use the same contract number and support the features the video needs. For example, the host must offer the requested pre-narrators. See [ADR 36](../adr/36-cloud-v1-build-contract.md).

Each reader accepts only its own contract number (`CONTRACT`). The number is `1` until aula v1: before it, a format changes in place ([ADR 27](../adr/27-cloud-reset-before-v1.md)). The Rust types of [`crates/aula-contract`](../../crates/aula-contract) define the data below. The TypeScript of aula comes from them.

## Terms

| Term             | Meaning                                                                                                      | Example                                       |
| ---------------- | ------------------------------------------------------------------------------------------------------------ | --------------------------------------------- |
| The host         | The program that builds the repository and serves the site. aula-cloud is a host.                            |                                               |
| The player       | The web app in `aula-npm/` of a built site. It plays the videos.                                             |                                               |
| `<hash>`         | The name of the speech of one sentence: 64 lowercase hexadecimal characters. The host and the player use the same hash. | `0a7f…`                                       |
| `<site>`         | The URL of the root of a site. It ends with `/`.                                                             | `https://media.example.com/s/k3j…/`           |
| `<key>`          | The key of a [CDN file](cdn.md).                                                                             | `aula-ost/stems/major-125-pad-0-4c1e09ab.wav` |
| `<id>`           | The id of a video.                                                                                           | `first-week`                                  |
| The web app      | The pages of aula-cloud. The page of a video shows the full player in a frame.                               |                                               |
| The card         | The view of aula-cloud in a chat. It shows the lite player in a sandboxed frame.                             |                                               |
| The app origin   | The origin of the web app: `app` of the host data.                                                           | `https://videos.example.com`                  |
| The media origin | The origin of `<site>`.                                                                                      | `https://media.example.com`                   |

## Build

### The command

After installing the locked dependencies, the host reads `version` from `node_modules/@beff/aula-cli/package.json`. The host also reads `language` from the repository's `aula.json`. It must be the language of the install. A repository with no `language`, or with another one, is refused before its packages are installed. For Brazilian Portuguese, the configuration uses `pt-BR` and the metadata uses `pt-br`. The host also reads the `cloud` URL. A repository without it is refused before `aula build`. Each pre-narrator of a video must be a [voice that the install prepares](voices.md), and the initial voice must be a pre-narrator. The pinned CLI interprets the rest of the repository.

The host runs this command in the repository.

```sh
aula build dist --json-metadata aula-build.json --thumbnails <folder>
```

| Argument                 | Meaning                                                                          |
| ------------------------ | -------------------------------------------------------------------------------- |
| The current folder       | The repository. It has `aula.json`, `package.json` and `package-lock.json`.      |
| `dist`                   | The folder where the command writes the site.                                    |
| `--json-metadata <file>` | The file where the command writes the metadata (`BuildMetadata`).                |
| `--thumbnails <folder>`  | The folder where the command writes one PNG for each video: `<folder>/<id>.png`. |

| Result                                                  | Exit code | Metadata file                        | `dist/`                                          |
| ------------------------------------------------------- | --------- | ------------------------------------ | ------------------------------------------------ |
| The check passed.                                       | `0`       | `result: "built"`                    | The site.                                        |
| The check found errors, or a thumbnail cannot be drawn. | `0`       | `result: "failed"`, with the errors. | Ignore any files.                                |
| A defect of aula, or a wrong argument.                  | Not `0`   | None.                                | Undefined. The last line of the output says why. |

Use the site and thumbnails only after exit code `0` and a valid `built` result. The host checks that `BuildBuilt.aula` matches the installed CLI version. On failure, a folder can contain files from a previous run or files written before a thumbnail failed. The host uses the snapshot (`Snapshot` of the same crate) in a successful result to compare builds and publish a version.

In the snapshot, the `head` of a video and the `fingerprint` of each of its chapters change when the video changes: what it shows, what it says, its captions, its notice and its music. Two builds with the same version of aula, the same `head` and the same list of fingerprints give the same MP4 for the narrator of the theme.

### The program

The package.json of `@beff/aula-cli` says how the version runs. The host reads it from `node_modules/@beff/aula-cli/package.json` after it installs the dependencies.

The `aula` command of the package runs the native program `aula-<version>`, which must be on `PATH`.

```ts
/** The field aulaProgram of package.json. */
interface AulaProgram {
  /** The commit of the build of the program. `aula-<version> --commit` prints it. The package refuses a program of another commit. */
  commit: string;
}
```

The program is in the release `v<version>` of aula on GitHub: `https://github.com/lucasavila00/aula/releases/download/v<version>/<file>`. `<version>` must be exactly `x.y.z`, with an optional prerelease.

| File | What it is |
| --- | --- |
| `aula-<version>-<system>.tar.gz`, where the system is `linux-x64`, `linux-arm64` or `macos-arm64` | An archive with the program `aula-<version>`, and the folder `aula-<version>-licenses` with the licenses of all that is in the program. |
| `SHA256SUMS` | One line for each archive: its SHA-256 in lowercase hexadecimal, two spaces and its name. |

The host checks the SHA-256 of the archive before it uses the program. A build fails when a file is not there or has another SHA-256.

#### The variable `AULA_SERVER`

A host that runs the program with no other sandbox sets the environment variable `AULA_SERVER`. Its value is JSON:

```ts
interface AulaServer {
  /** The origins that the program can send a request to, for example `https://videos.example.com`. */
  origins: string[];
  /** The most memory of the code in bytes: its JavaScript heap, array buffers and WebAssembly memories. */
  memory: number;
  /** The most time of the run in seconds. */
  seconds: number;
}
```

The program then permits only this to the code of the repository:

| What           | What the program permits                                                                                                             |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| Files          | The current folder, the folder of `AULA_CACHE` (the CDN files) and the folder of `TMPDIR`. The host gives the real path of each one. |
| Requests       | The `origins`.                                                                                                                       |
| Other programs | None: no ffmpeg and no `aula install`.                                                                                               |

A run that goes over a limit ends with an exit code that is not `0`. The host must also give the process a memory limit, and kill it at its deadline: the program does not count all of its own memory.

### The narration step

The CLI gives the host the cues of each video in `BuildBuilt.cues`, in the order of the video. The host pairs each sentence of a cue with the voice ID of each pre-narrator of that video.

```ts
interface BuildCue {
  video: string;
  /** The number of its chapter: the title card is 0, and the first chapter is 1. */
  chapterNumber: number;
  /** Its predicted length in seconds, with the default voice of the language. The times of the snapshot have this length. */
  seconds: number;
  /** The seconds of silence between two of its sentences: the pause of the theme, less the margins of the speech. */
  gap: number;
  sentences: SpokenSentence[];
}

/** The text of one sentence. */
interface SpokenSentence {
  /** Its text for a voice that reads text. */
  plain: string;
  /** Its words with their readings, for a voice that reads phonemes. */
  words: string[];
}

/** One speech that the host lacks. */
interface MissingSpeech {
  hash: string;
  key: SpeechKey;
}

/** All that the name of a speech is made from. */
interface SpeechKey {
  /** The cache number of the voice: `cacheNumbers` of the metadata. */
  cache: number;
  /** `language` of the metadata. */
  language: "en" | "es" | "pt-br";
  sentence: SpokenSentence;
  /** The id of the voice. */
  voice: string;
}
```

The hash is SHA-256 in lowercase hex of the UTF-8 bytes of `key` in canonical JSON ([RFC 8785](https://www.rfc-editor.org/rfc/rfc8785)): the names of each object are in lexicographic order, as above, and there is no extra space. The hash has no pause, position, setting or version of aula ([ADR 59](../adr/59-speech-is-one-sentence.md)).

The length of a cue with a voice is the sum of the lengths of its speeches, and `gap` between each two of them.

The host writes a JSON array to `missing.json` with one `MissingSpeech` for each distinct hash it lacks. If the array has entries, the host runs this command with the CLI that made the site.

```sh
aula narrate missing.json out --narrator-url http://narration
```

The CLI checks every requested hash. The field `prepare` of the voice in the [catalogue](voices.md#who-speaks-a-voice) gives what it does then:

| `prepare` | What the CLI does |
| --- | --- |
| `engine` | It speaks the sentence itself. |
| `server` | It asks the host for the speech of each sentence, and adds the word times. |
| None | It stops with the error `aula narrate cannot prepare <id>`. |

For the speech of a sentence, the CLI sends its UTF-8 text to `POST /speech?voice=<id>` at the base URL of `--narrator-url`. The voice ID is URL-encoded, with its slash. The CLI sends each sentence of the array one time, and the host can refuse any other request with `403`. The text of a sentence is its `plain`. The host returns a WAV file with 16-bit PCM or 32-bit floating-point samples.

The CLI writes one speech to `out/<hash>` for each entry. A failed command or a missing output fails the build. The host must store and serve each speech unchanged. It can read the length of a speech from the start of the file:

| Bytes | What they are |
| --- | --- |
| 8 | `aulaspk1` |
| 4 | The length of the clock in bytes, little-endian |
| The clock | JSON: `samples` is the length of the speech in samples at 24,000 a second, and `words` is the sample where each word of `key.sentence.words` starts |
| The rest | The samples, mono, as signed 16-bit PCM, little-endian. A sample from -1 to 1 is multiplied by 32,767 and rounded. A reader divides by 32,767 |

### The MP4

The host runs this command in the repository to make the MP4 of a video. It needs ffmpeg.

```sh
aula export <file.mp4> --video <id> --host-url http://export
```

The narrator is the initial narrator of the video. `--voice <id>` gives another one. The host serves two addresses at the base URL of `--host-url`:

| Request                       | Answer of the host                                                                                                 |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| `GET /aula-speech/<hash>`     | `200` and the speech of [the narration step](#the-narration-step), or `404`.                                       |
| `GET /chapter/<chapter hash>` | `200` and the kept file, or `404`.                                                                                 |
| `PUT /chapter/<chapter hash>` | A `2xx` status when the host keeps the file: the body is an MP4 file with the picture of one chapter and no sound. |

Any other answer stops the command with an error, and so does a speech that the host does not have. The command makes no speech.

The command asks for the file of each chapter before it draws it. After `200`, it uses the file and does not draw the chapter. After `404`, it draws the chapter and sends the file.

The chapter hash is 64 lowercase hexadecimal characters. It is the SHA-256 of all that makes the file: the scene, the frames, the captions in the picture, the format, the arguments of ffmpeg, the renderer and the version of ffmpeg. The CLI computes it, and the host does not. The host must keep only a complete file, and serve it unchanged.

### The metadata file

```ts
/** The metadata file: a union on `result`. */
type BuildMetadata = BuildBuilt | BuildFailed;

/** The check found errors, or a thumbnail cannot be drawn. `dist/` can have files: ignore them. */
interface BuildFailed {
  contract: 1;
  /** The version of the aula CLI that wrote the file. */
  aula: string;
  result: "failed";
  /** The errors of the check or of the thumbnail. One or more. */
  errors: Finding[];
  /** The warnings of the check. */
  warnings: Finding[];
  /** The time of the check, in milliseconds. */
  times: { check: number };
}

/** The check passed. The site is in dist/. */
interface BuildBuilt {
  contract: 1;
  /** The version of the aula CLI that wrote the file. */
  aula: string;
  result: "built";
  /** The warnings of the check. They do not stop a build. */
  warnings: Finding[];
  /** The time of each phase, in milliseconds. */
  times: { check: number; site: number };
  /** What the site lists. */
  site: BuildSite;
  /** Each video of the site, in the order of the site. The host refuses a build with no video. */
  videos: BuildVideo[];
  /** Each CDN file that a player of this site can load. */
  cdn: BuildCdn[];
  /** The narration language of the repository. */
  language: "en" | "es" | "pt-br";
  /** The cache number of each pre-narrator, by its id. */
  cacheNumbers: Record<string, number>;
  /** The cues of each video: see [the narration step](#the-narration-step). */
  cues: BuildCue[];
  /** The snapshot of the check. */
  snapshot: Snapshot;
}

/** One error or one warning of the check: the same findings as `aula check` prints. */
interface Finding {
  /** The id of the video. Null: a finding of the repository. */
  video: string | null;
  /** The number of the chapter; the title card is 0. Null: a finding of the video or of the repository. */
  chapterNumber: number | null;
  /** What is wrong. */
  message: string;
  /** How to fix it. */
  fix: string | null;
  /** The name of the rule of a warning. An error has none. */
  rule: string | null;
}

/** What the site lists. */
interface BuildSite {
  /** What the root of the site is. */
  root: "video" | "series" | "library";
  /** Each series, in order. */
  series: BuildSeries[];
}

/** One series of the site. */
interface BuildSeries {
  id: string;
  title: string;
  /** What it is about. */
  description: string | null;
  /** The ids of its videos, in order. */
  videos: string[];
}

/** One video of the site. */
interface BuildVideo {
  /** The default initial narrator ID. */
  narrator: string;
  /** The default set of voices whose speech the host prepares. */
  preNarrators: string[];
  id: string;
  title: string;
  /** The first paragraph of its description. */
  description: string | null;
  /** How many chapters it has. */
  chapters: number;
  /** The path of the page of its player, from the root of the site: `<id>/`. */
  page: string;
  /** The path of its PNG: `<folder>/<id>.png`. Null without --thumbnails. */
  thumbnail: string | null;
}

/** One CDN file. */
interface BuildCdn {
  /** The CDN key without the aula-cdn/ path segment. */
  key: string;
  /** The SHA-256 of the bytes of the file. Check a download with it: the key has only its first 8 characters. */
  sha256: string;
  /** The size in bytes. */
  bytes: number;
}
```

### The site folder

The first folder of a path in `dist/` tells what the file is.

| Path             | What it is                                                                                                             |
| ---------------- | ---------------------------------------------------------------------------------------------------------------------- |
| `aula-npm/`      | The player of this aula version. The host does not use these files: it gets [the player](#the-player-on-npm) from npm. |
| `aula-cdn/<key>` | A copy of a CDN file. The host command above omits these files.                                                        |
| Every other path | Site content.                                                                                                          |

With `--json-metadata`, the only pages of the site are those of the videos: `<id>/`, `<id>/article/` and `<id>/slides/`. The site has no page at its root and no page of a series. The player shows one video, and has no link to another page: the host shows the lists.

### The player on npm

The version of aula fixes its player. The host gets the player from the npm package `@beff/aula-cli` of the version that the repository installed, one time for each version. The host refuses a version that is not exactly `x.y.z`, with an optional prerelease (`x.y.z-<prerelease>`).

The `package.json` of the package has the field `aulaPlayer`. `https://registry.npmjs.org/@beff/aula-cli/<version>` gives this `package.json`, and the URL of the archive in `dist.tarball`.

```ts
/** The field aulaPlayer of package.json. */
interface AulaPlayer {
  /** The path of the page of the lite player in aula-npm/. */
  lite: string;
  /** Each path in aula-npm/, and the file of the package that has its bytes. */
  files: Record<string, AulaPlayerFile>;
}

/** One file of the player. */
interface AulaPlayerFile {
  /** The path from the root of the package. Two paths of the player can have the same file. */
  file: string;
  /** The SHA-256 of its bytes, in lowercase hexadecimal. */
  sha256: string;
}
```

## Play

| Player | Where it runs       | Narrators it offers                                                                                                                       |
| ------ | ------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| Full   | Every site          | With a host, the video's one pre-narrator, or its two or more pre-narrators and the live voices of the page. Without a host, live voices. |
| Lite   | The aula-cloud card | Only the video's pre-narrators.                                                                                                           |

On a site with a host, a video with one pre-narrator always plays with it, and the settings menu has no **Narrator** row.

The player takes the name and the description of each voice from the catalogue of its site. Both players fetch the speech of the pre-narrators from `speechFolder` followed by the hash, even if the full player could run the same voice live. A site without a host has only live voices and uses the initial narrator in the video theme. See the [player guide](../../packages/aula-player/README.md) for standalone playback.

### What the host serves

| URL                                                       | What it gives                                                                                                    |
| --------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| `<site><path>`                                            | Each file of `dist/` but `aula-cdn/`, at its path. A path that is empty or ends with `/` gives its `index.html`. |
| `<site>aula-host.json`                                    | The host data (`HostData`).                                                                                      |
| The `narration.speechFolder` of the host data, then `<hash>` | The speech of one sentence.                                                                                   |
| The `cdn` of the host data, then `<key>`                  | One CDN file.                                                                                                    |

The host can add a start to the URL of the page of a video:

| Query | Where the full player starts |
| --- | --- |
| `?chapterNumber=3&sentence=2` | At the start of sentence 2 of chapter 3 |
| `?chapterNumber=3` | At the start of chapter 3 |

- The numbers are those of [`aula-go`](#the-messages-of-a-player-in-a-frame): the first chapter is 1, and the first sentence of a chapter is 1.
- The video starts at that sentence with each narrator. It is paused.
- The player reads the start one time, when its page loads. It never changes it.
- A redirect of the host to this URL must keep the start.

The web app of aula-cloud makes this start from the `?at=` of a [video link](public-urls.md#video-links). [ADR 57](../adr/57-a-link-has-a-sentence-not-a-time.md) has the reason.

### The host data: `aula-host.json`

The host gives the player the voices of each video ID. The initial `narrator` must be one of that video's pre-narrators. The player requests each speech by the hash defined in [the narration step](#the-narration-step).

```ts
interface HostData {
  /** The contract that the host follows. */
  contract: 1;
  /** The app origin: the origin of the page that shows the full player in a frame. */
  app: string;
  /** The base URL of the CDN files. The URL of a file is `cdn` and then its key. Ends with "/". */
  cdn: string;
  narration: {
    /** For each video ID: the initial narrator, and the voices whose speech the host prepared. */
    videos: Record<string, { narrator: string; preNarrators: string[] }>;
    /** The base URL of the speech. The URL of a speech is `speechFolder` and then its hash. Ends with "/". */
    speechFolder: string;
  };
}
```

A URL in the host data is absolute, or relative to the URL of `aula-host.json`.

### The lite start data: the `aula-lite` element

The host supplies the lite player with `LiteStart` as JSON in `<script id="aula-lite" type="application/json">`.

```ts
interface LiteStart {
  /** The contract that the host follows. */
  contract: 1;
  /** The root of the site: an absolute URL that ends with "/". */
  site: string;
  /** The id of the video. */
  video: string;
  /** The `page` of the video in the metadata file. */
  page: string;
  /** The card takes a comment on the video: the player shows the comment button, and says where the video pauses. */
  comment: boolean;
}
```

### The messages of a player in a frame

A player in a frame and the page that shows it send messages with `postMessage`. A page of aula-cloud then can do its part of a feature ([ADR 53](../adr/53-the-player-plays-the-web-app-does-the-rest.md)).

| Message             | From             | To                          | It says                                                                           |
| ------------------- | ---------------- | --------------------------- | --------------------------------------------------------------------------------- |
| `aula-file-missing` | Each player      | The page that shows it      | A file did not load. The page can get a new version of itself or of the player.   |
| `aula-comment`      | Each player      | The page that shows it      | A person pressed the comment button. The player stopped and left full screen.     |
| `aula-paused`       | The lite player  | The card                    | The video paused.                                                                 |
| `aula-narrator`     | Each player      | The page that shows it      | The voice that the player has now.                                                |
| `aula-go`           | The web app      | The full player             | Move to the start of a sentence. The player does not start and does not stop.     |
| `aula-mode` | The web app | The full player | The page is in light or dark mode. |

```ts
/** A message of a player to the page that shows it in a frame. */
type PlayerMessage = PlayerFileMissing | PlayerComment | PlayerPaused | PlayerNarrator;

/** A file of the player or of the video did not load. */
interface PlayerFileMissing {
  /** The contract that the player follows. */
  contract: 1;
  type: "aula-file-missing";
  /** The name of the file, with no folder. The URL of a file can have a token, so it is not in the message. */
  file: string;
}

/** A person pressed the comment button. */
interface PlayerComment {
  /** The contract that the player follows. */
  contract: 1;
  type: "aula-comment";
  /** The sentence of the position: the last one that starts at or before it. Before the first sentence of the video, it is the first one. */
  at: Sentence;
}

/** The video paused. */
interface PlayerPaused {
  /** The contract that the player follows. */
  contract: 1;
  type: "aula-paused";
  /** The sentence of the position, as in `PlayerComment`. */
  at: Sentence;
}

/** The player has this voice now. It sends this when a video opens, and when the person changes the voice or the pauses. */
interface PlayerNarrator {
  /** The contract that the player follows. */
  contract: 1;
  type: "aula-narrator";
  /** The voice ID. Null: the host does not know the times of the player, because it did not prepare the voice or the person changed the pauses. */
  narrator: string | null;
}

/** A message of the page that shows a player in a frame to that player. */
type PageMessage = PageGo | PageMode;

/** Move to the start of a sentence. */
interface PageGo {
  /** The contract that the web app follows. */
  contract: 1;
  type: "aula-go";
  /** The sentence to move to. */
  at: Sentence;
}

/** The page is in this mode: the player shows in it too. */
interface PageMode {
  /** The contract that the web app follows. */
  contract: 1;
  type: "aula-mode";
  mode: "light" | "dark";
}

/** The place of a sentence in a video. A sentence is a paragraph of narration. */
interface Sentence {
  /** The number of its chapter. The first is 1: the title card is 0, and it has no sentence. */
  chapterNumber: number;
  /** Its number in the chapter. The first is 1. */
  number: number;
}
```

Examples:

```json
{ "contract": 1, "type": "aula-file-missing", "file": "pool-worker-3f9a1c2b.js" }
{ "contract": 1, "type": "aula-comment", "at": { "chapterNumber": 2, "number": 3 } }
{ "contract": 1, "type": "aula-paused", "at": { "chapterNumber": 2, "number": 3 } }
{ "contract": 1, "type": "aula-narrator", "narrator": "aula/george" }
{ "contract": 1, "type": "aula-go", "at": { "chapterNumber": 2, "number": 3 } }
{ "contract": 1, "type": "aula-mode", "mode": "dark" }
```

#### Who sends it

| Sender      | Its origin       | The receiver    | The target origin                                                                                  |
| ----------- | ---------------- | --------------- | -------------------------------------------------------------------------------------------------- |
| Full player | The media origin | The web app     | The app origin, never `*`.                                                                         |
| Lite player | An opaque origin | The card        | `*`. The chat gives the card its origin, and the player cannot know it. The message has no secret. |
| The web app | The app origin   | The full player | The origin of the URL of the frame, never `*`.                                                     |

A message has the sentence and no time: the time of a sentence depends on the narrator and the pauses of the viewer. The page has the start of each sentence with each voice that the host prepared, and shows the one of the last `aula-narrator`. With `null`, it shows the chapter and no time ([ADR 57](../adr/57-a-link-has-a-sentence-not-a-time.md)).

No sender waits for an answer. For a missing file, the player shows its error by itself.

A player shows the comment button only when the video has a sentence. The full player also needs [host data](#the-host-data-aula-hostjson) on its page, and the lite player needs `comment` in its [start data](#the-lite-start-data-the-aula-lite-element). With no `comment`, the lite player also does not send `aula-paused` and `aula-narrator`. The end of the video is not a pause.

The lite player sends no message when its entry script is the file that is missing.

#### What the receiver checks

The frame runs the code of a video, so it can send any message. The receiver ignores a message that fails one of these checks:

| Check          | The web app                            | The card                                                                                                   | The full player                       |
| -------------- | -------------------------------------- | ---------------------------------------------------------------------------------------------------------- | ------------------------------------- |
| `event.source` | The window of the frame of the player. | The window of the frame of the player that it shows now. It never reads such a message as one of the chat. | Its parent window.                    |
| `event.origin` | The origin of the URL of that frame.   | No check: the origin of the frame is opaque.                                                               | The `app` of the host data.           |
| `event.data`   | A `PlayerMessage` of its own contract. | The same.                                                                                                  | A `PageMessage` of its own contract.  |

#### What the receiver does

| Message                          | The web app                                                                                                                      | The card                                                                                                                                                                                                 |
| -------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `aula-file-missing`              | It asks the host if the web app has a new version.                                                                               | It calls the tool `watch` again and makes a new frame, one time for each click on Play. The second time, or when `watch` fails, it removes the frame and shows the error. The button of the card stays. |
| `aula-comment`                   | It opens the dialog of a comment on that sentence, or of a new thread on the video of a draft. It ignores a sentence that is not in its own list of the sentences of the video. | It opens its text box for that sentence. It takes the words of the sentence from the answer of `watch`, never from the frame, and ignores a sentence that is not there. |
| `aula-narrator` | It shows the times of that voice. For a voice that has no times, it shows the chapter. | The same. It also gives the voice to the agent with each time. |
| `aula-paused` | Nothing. | It tells the agent the place, with the words from the answer of `watch`. It ignores a sentence that is not there. |
| Another type or another contract | Nothing.                                                                                                                         | Nothing.                                                                                                                                                                                                 |

For `aula-go`, the full player shows the video at the start of the sentence. If the video does not have the sentence, or the player does not have the video yet, it does not move.

When the web app has a new version, the browser loads its page in full. The video starts from its start. When the version is the same, the page and the frame do not change.

### The mode of the page

On a page of aula-cloud, the full player has the mode of the web app: light or dark. It has no setting **Appearance** there.

| When                                      | How the web app gives the mode                                                                               |
| ----------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| At the start, before the first paint      | The name of the frame: `aula-mode-light` or `aula-mode-dark`. The player reads `window.name`.                |
| At each change, and when the frame loaded | The message [`aula-mode`](#the-messages-of-a-player-in-a-frame). |

The lite player follows the browser, and listens to no message.
