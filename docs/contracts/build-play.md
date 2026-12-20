# Contract: build and play

A host builds a repository with the aula version that the repository pins, and serves the built site to viewers. The video code can change from one aula version to the next. This contract does not change, in both directions:

| Host | aula of the repository | Works |
| --- | --- | --- |
| Newer | Older | Yes. A host update does not break the videos that people made before it. |
| Older | Newer | Yes. A person gets each new aula release (fixes of aula, of `@beff/aula-method`, of the player) without an update of the host. |

The contract has a number: `CONTRACT` of `aula-cloud-core/src/contract.ts`. It is `1`. The Beff types of each record are in `aula-cloud-core/src/parsers.ts`.

## Terms

| Term | Meaning | Example |
| --- | --- | --- |
| The host | The program that builds the repository and serves the site. aula-cloud is a host. | |
| The player | The web app in `aula-npm/` of a built site. It plays the videos. | |
| `<hash>` | The hash of a narration cue: 64 lowercase hexadecimal characters. The aula of the video computes it. | `0a7f…` |
| `<site>` | The URL of the root of a site. It ends with `/`. | `https://media.example.com/s/k3j…/` |
| `<key>` | The key of a CDN file (`docs/contracts/cdn.md`). | `aula-ost/stems/4c1e…/pad-0.wav` |
| `<id>` | The id of a video. | `first-week` |

## Build

### The command

The host runs one command, in the folder of the repository:

```sh
aula site dist --narration --narrator-url <url> --json-metadata aula-build.json --thumbnails <folder>
```

| Argument | Meaning |
| --- | --- |
| The current folder | The repository. It has `aula.json`, `package.json` and `package-lock.json`. |
| `dist` | The folder where the command writes the site. |
| `--narration` | Narrate the site in this build. |
| `--narrator-url <url>` | The base URL of the narration service of the host. It needs `--narration`. |
| `--json-metadata <file>` | The file where the command writes the metadata (`BuildMetadata`). |
| `--thumbnails <folder>` | The folder where the command writes one PNG for each video: `<folder>/<id>.png`. |

The command checks the repository, narrates it, writes the site and draws the thumbnails, in one process. It skips a draft video.

| Result | Exit code | Metadata file | `dist/` |
| --- | --- | --- | --- |
| The check passed. | `0` | `result: "built"` | The site. |
| The check found errors, or a thumbnail cannot be drawn. | `0` | `result: "failed"`, with the errors. | Empty. |
| A defect of aula, a wrong argument, or a refusal of the narration service. | Not `0` | None. | Undefined. The last line of the output says why. |

### The narration service

The host serves it at the URL of `--narrator-url`. `--narration` turns the narration of this build on. `--narrator-url` needs `--narration`. Each JSON body has a Beff type. An error is a status of 400 or more, with one line of text.

| Request | Body | Answer | Why it is needed |
| --- | --- | --- | --- |
| `POST /start` | `NarrationStart` | `200` with `NarrationVoice`, or `409` with one line that tells why the host refuses the build. | The host refuses a contract or a language that it cannot build, before the check costs time. It also names the voice of the host. |
| `POST /cues` | `NarrationCuesRequest` | `200` with `NarrationCuesAnswer`. | The host keeps each finished cue for all builds. aula makes only the cues that the host does not have, so an edit pays only for what changed. |
| `POST /speech` | One sentence, as plain text. | `200` with its speech, a WAV file at 24 kHz. | Only the host can run its voice: the voice model is in the account of the host. aula cannot call it. |
| `PUT /cue/<hash>` | The bytes of one finished cue. | `204`. The host accepts only a hash of the `missing` list of this build. | aula turns the speech into a cue: the word times and the encoding come from the cue code of aula. The host stores the cue, and the player reads it from the host. |

`POST /start` is the first request. It comes before the check, so a refusal costs no time.

```ts
/** The languages that a host can narrate. */
type CloudLanguage = "en" | "es" | "pt-BR";

/** The body of POST /start. */
interface NarrationStart {
  /** The contract that this aula writes. */
  contract: 1;
  /** The version of the aula CLI. */
  aula: string;
  /** The `language` of aula.json. */
  language: CloudLanguage;
}

/** The answer of POST /start. */
interface NarrationVoice {
  /** The voice id that the player starts with. */
  narrator: string;
  /** The text that names the voice in each cue key. aula uses it as it is. */
  cueVoice: string;
}

/** The body of POST /cues. */
interface NarrationCuesRequest {
  /** The hash of each cue of the site. */
  cues: string[];
}

/** The answer of POST /cues. */
interface NarrationCuesAnswer {
  /** The hashes of the cues that the host does not have yet. */
  missing: string[];
}
```

### The metadata file

```ts
/** The metadata file: a union on `result`. */
type BuildMetadata = BuildBuilt | BuildFailed;

/** The check found errors. The command wrote no site. */
interface BuildFailed {
  contract: 1;
  /** The version of the aula CLI that wrote the file. */
  aula: string;
  result: "failed";
  /** The errors of the check. One or more. */
  errors: BuildError[];
  /** The time of the check, in milliseconds. */
  times: { check: number };
}

/** The check passed. The site is in dist/. */
interface BuildBuilt {
  contract: 1;
  /** The version of the aula CLI that wrote the file. */
  aula: string;
  result: "built";
  /** The time of each phase, in milliseconds. `narration` is null without --narration. */
  times: { check: number; narration: number | null; site: number };
  /** What the site lists. */
  site: BuildSite;
  /** Each video of the site, in the order of the site. One or more. */
  videos: BuildVideo[];
  /** The player: the files of aula-npm/. */
  npm: BuildNpm;
  /** Each CDN file that a player of this site can load. */
  cdn: BuildCdn[];
  /** The cloud voice of the site. Null without --narration. */
  narration: BuildNarration | null;
  /** The snapshot of the check: the input of the diff of two builds (`aula-cloud-core/src/diff.ts`). */
  snapshot: Snapshot;
}

/** One error of the check. */
interface BuildError {
  /** The id of the video. Null: an error of the repository. */
  video: string | null;
  /** The number of the chapter; the title card is 0. Null: an error of the video or of the repository. */
  chapter: number | null;
  /** What is wrong. */
  message: string;
  /** How to fix it. */
  fix: string | null;
}

/** What the site lists. */
interface BuildSite {
  /** What the root of the site is. */
  root: "video" | "series" | "library";
  /** Each series, with the ids of its videos, in order. */
  series: { title: string; videos: string[] }[];
}

/** One video of the site. */
interface BuildVideo {
  id: string;
  title: string;
  /** The first paragraph of its description. */
  description: string | null;
  /** How many chapters it has. */
  chapters: number;
  /** The path of the page of its player, from the root of the site. "" or a path that ends with "/". */
  page: string;
  /** The path of its PNG: `<folder>/<id>.png`. Null without --thumbnails. */
  thumbnail: string | null;
}

/** The player of the site. */
interface BuildNpm {
  /** The SHA-256 of the lines `<sha256>  <path>` of the files of aula-npm/, sorted by path (the output of sha256sum). */
  id: string;
  /** The path of the page of the lite player in aula-npm/. */
  lite: string;
}

/** One CDN file. */
interface BuildCdn {
  key: string;
  sha256: string;
  bytes: number;
}

/** The cloud voice of the site. */
interface BuildNarration {
  /** The `narrator` of NarrationVoice. */
  narrator: string;
  /** The `cueVoice` of NarrationVoice. */
  cueVoice: string;
  /** The build of aula that made the cues. It is in each cue key. */
  cueBuild: string;
  /** The hash of each cue of the site: the list of POST /cues. */
  cueHashes: string[];
}
```

### The site folder

The first folder of a path in `dist/` tells what the file is.

| Path | What it is | Constant |
| --- | --- | --- |
| `aula-npm/` | The player of the aula version. Two builds with the same aula version have the same files here. | `NPM_FOLDER` |
| `aula-cdn/<key>` | A copy of a CDN file. Only `aula site --copy-cdn` writes it, so a host build has none. | `CDN_FOLDER` |
| Every other path | The user content: the pages, the bundles of the videos, `isolation.js`, `llms.txt`. | |

## Play

A built player never changes. The host gives it what it reads, and nothing else.

### What the host serves

| URL | What it gives |
| --- | --- |
| `<site><path>` | Each file of `dist/` but `aula-cdn/`, at its path. A path that is empty or ends with `/` gives its `index.html`. |
| `<site>aula-host.json` | The host data (`HostData`). |
| The `narration.cueFolder` of the host data, then `<hash>` | One finished cue. |
| The `cdn` of the host data, then `<key>` | One CDN file. |
| `/aula-npm/<npm id>/<path>` | A file of the player, for anyone. The lite player gets its page here. |

| Route | Headers |
| --- | --- |
| The full player | `Cross-Origin-Opener-Policy: same-origin` and `Cross-Origin-Embedder-Policy: require-corp` on each file. `Cross-Origin-Resource-Policy: cross-origin` on each HTML page. |
| The lite player, the player files and the CDN files | `Access-Control-Allow-Origin: *` and `Cross-Origin-Resource-Policy: cross-origin`. No cookie. |

### The host data: `aula-host.json`

The player reads it when its page opens, before it picks a narrator.

```ts
interface HostData {
  /** The contract that the host follows. */
  contract: 1;
  /** The base URL of the CDN files. The URL of a file is `cdn` and then its key. Ends with "/". */
  cdn: string;
  /** The cloud voice of the site. */
  narration: {
    /** The voice id of the cues. The player uses the cues only for this voice. */
    narrator: string;
    /** The `cueVoice` of the build. */
    cueVoice: string;
    /** The `cueBuild` of the build. */
    cueBuild: string;
    /** The base URL of the finished cues. The URL of a cue is `cueFolder` and then its hash. Ends with "/". */
    cueFolder: string;
  };
}
```

A URL in the host data is absolute, or relative to the URL of `aula-host.json`.

### The lite start data: the `aula-lite` element

The card plays a video in a sandboxed `blob:` frame. That page has no URL of its own, so the card gives it its site and its video. The card:

1. Gets the lite page (`npm.lite`) from the folder of the player files.
2. Makes each `src` and `href` of the page absolute at that folder. The page gets no `<base>`.
3. Adds `<script id="aula-lite" type="application/json">` as the first element of the `<head>`, with `LiteStart`.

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
}
```

The lite player then reads `aula-host.json` at `site`, as the full player does.

### The URLs of the player

| Path, from `<site>` | What it shows |
| --- | --- |
| Empty | The list of the videos. A site of one video shows its player. |
| `<id>/` | The player of the video. |
| `<id>/article/` | The article of the video. |
| `<id>/slides/` | The slides of the video. The fragment names the slide: `#<slide>`. |

### The settings of the viewer

The player keeps each setting that the viewer picks in `localStorage`. The key is the path of the site, then the name: `/aula/en/aula.mode` for a site at `/aula/en/`. A value that the player cannot parse is ignored and kept.

```ts
interface ViewerSettings {
  "aula.narrator": { _tag: "picked"; narrator: string } | { _tag: "recommended" };
  "aula.captions": { on: boolean; size: "small" | "medium" | "large" };
  "aula.captions.colors": { colors: "white-on-dark" | "yellow-on-dark" };
  "aula.captionWords": { on: boolean };
  "aula.speed": { speed: 1 | 1.25 | 1.5 | 1.75 | 2 };
  "aula.pauses": { paragraphPauseSeconds: number; sentencePauseSeconds: number };
  /** MusicMix of aula-voice. */
  "aula.mix": MusicMix;
  "aula.mode": { mode: "light" | "dark" };
}
```

## The rules

| Rule | What it means |
| --- | --- |
| One number | A reader accepts only its own `CONTRACT`. There is no range of numbers. |
| An aula that is too old | The host refuses a repository whose aula is older than the first aula of the contract (`CONTRACT_AULA` of `aula-cloud-core`), before it runs `aula site`. |
| A built site | A built site never changes. |
| Validation | Each reader reads `contract` first. Then it parses the record with its Beff type. |

### Refusals

A refusal is one line: what is wrong, then the fix.

| Case | Who refuses | The line |
| --- | --- | --- |
| The repository has no aula CLI. | The host, before `aula site`. | `the repository has no @beff/aula-cli: add it to package.json` |
| The aula is too old. | The host, before `aula site`. | `aula <version> does not write contract 1: use @beff/aula-cli <first version> or later` |
| The aula writes another contract. | The host, at `POST /start` and at the metadata file. | `aula <version> writes contract <n>: this install reads contract 1: update aula-cloud` |
| The repository has a language that the host does not narrate. | The host, at `POST /start`. | `the repository is in <language>: this install builds repositories in <language>` |
| The metadata file is missing, is not JSON, or is not of its type. | The host, after `aula site`. | `aula site wrote no metadata file of contract 1 (aula-build.json): <the first error of the parser>` |
| The site fails a check of the host. | The host, when it stores the site. | `the site of aula site is refused: <the check>` |
| The host follows another contract than the player. | The player, when its page opens. | `aula-cloud follows contract <n>: the player of this video follows contract 1: build the video again` |
| The host data or the lite start data is not of its type. | The player, when its page opens. | `the host data (aula-host.json) is not of contract 1: <the first error of the parser>` |
