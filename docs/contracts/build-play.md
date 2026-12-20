# Contract: build and play

| | |
| --- | --- |
| Number | `CONTRACT = 1` (`aula-cloud-core/src/contract.ts`) |
| Builder | A host that runs `aula site` (aula-cloud) |
| Player | The player in `aula-npm/` of a built site |
| Types | `aula-cloud-core/src/parsers.ts` (Beff) |
| Detail | `packages/aula-method/reference/build.md` |

## Build

### Command

```sh
aula site dist --narration <url> --json-metadata aula-build.json --thumbnails <folder>
```

| Input | Value |
| --- | --- |
| Current folder | The repository: `aula.json`, `package.json`, `package-lock.json` |
| `<out>` | `dist` |
| `--narration` | Base URL of the narration service |
| `--json-metadata` | Path of `BuildMetadata` |
| `--thumbnails` | Folder of `<id>.png` |

| Exit | Meaning |
| --- | --- |
| `0`, `result: "built"` | Site in `dist/` |
| `0`, `result: "failed"` | Check errors; no site |
| not `0` | Defect, bad argument, or refusal of the narration service; last output line says why |

### Narration service

| Request | Body | Answer |
| --- | --- | --- |
| `POST /start` | `NarrationStart` | `200 NarrationVoice` \| `409` one line |
| `POST /cues` | `NarrationCuesRequest` | `200 NarrationCuesAnswer` |
| `POST /speech` | one sentence, `text/plain` | `200` WAV, 24 kHz |
| `PUT /cue/<hash>` | finished cue bytes | `204` |

```ts
type CloudLanguage = "en" | "es" | "pt-BR";
type Hash = string; // 64 lowercase hex

interface NarrationStart { contract: 1; aula: string; language: CloudLanguage }
interface NarrationVoice { narrator: string; cueVoice: string }
interface NarrationCuesRequest { cues: Hash[] }
interface NarrationCuesAnswer { missing: Hash[] }
```

### Metadata file

```ts
type BuildMetadata = BuildBuilt | BuildFailed;

interface BuildFailed {
  contract: 1;
  aula: string; // CLI version
  result: "failed";
  errors: BuildError[]; // 1 or more
  times: { check: number }; // ms
}

interface BuildBuilt {
  contract: 1;
  aula: string;
  result: "built";
  times: { check: number; narration: number | null; site: number }; // ms; narration: null without --narration
  site: BuildSite;
  videos: BuildVideo[]; // site order, 1 or more
  npm: BuildNpm;
  cdn: BuildCdn[];
  narration: BuildNarration | null; // null without --narration
  snapshot: Snapshot; // aula-cloud-core/src/diff.ts
}

interface BuildError {
  video: string | null; // null: the repository
  chapter: number | null; // 0: title card; null: the video or the repository
  message: string;
  fix: string | null;
}

interface BuildSite {
  root: "video" | "series" | "library";
  series: { title: string; videos: string[] }[];
}

interface BuildVideo {
  id: string;
  title: string;
  description: string | null;
  chapters: number;
  page: string; // "" or ends with "/"
  thumbnail: string | null; // <folder>/<id>.png; null without --thumbnails
}

interface BuildNpm {
  id: Hash; // sha256 of `sha256sum` lines of aula-npm/, sorted by path
  lite: string; // path in aula-npm/
}

interface BuildCdn { key: string; sha256: Hash; bytes: number } // key: docs/contracts/cdn.md

interface BuildNarration { narrator: string; cueVoice: string; cueBuild: string; cueHashes: Hash[] }
```

### Site folder

| Path in `dist/` | Kind | Constant |
| --- | --- | --- |
| `aula-npm/` | Player of the aula version | `NPM_FOLDER` |
| `aula-cdn/<key>` | CDN copies (only with `--copy-cdn`) | `CDN_FOLDER` |
| every other path | User content | |

## Play

### Served by the host

`<site>`: site root, ends with `/`.

| URL | Answer |
| --- | --- |
| `<site><path>` | File of `dist/` but `aula-cdn/`; `""` or `…/` gives `index.html` |
| `<site>aula-host.json` | `HostData` |
| `<HostData.narration.cueFolder><hash>` | One finished cue |
| `<HostData.cdn><key>` | One CDN file |
| `/aula-npm/<npm.id>/<path>` | One player file |

| Route | Headers |
| --- | --- |
| Full player | `Cross-Origin-Opener-Policy: same-origin`, `Cross-Origin-Embedder-Policy: require-corp`; HTML: `Cross-Origin-Resource-Policy: cross-origin` |
| Lite player, player files, CDN files | `Access-Control-Allow-Origin: *`, `Cross-Origin-Resource-Policy: cross-origin`, no cookie |

### Records

```ts
interface HostData {
  contract: 1;
  cdn: string; // base URL, ends with "/"
  narration: {
    narrator: string;
    cueVoice: string;
    cueBuild: string;
    cueFolder: string; // base URL, ends with "/"
  };
} // URLs: absolute, or relative to aula-host.json

interface LiteStart {
  contract: 1;
  site: string; // absolute, ends with "/"
  video: string;
  page: string; // BuildVideo.page
} // <script id="aula-lite" type="application/json">, first element of <head>
```

### Player URLs

| Path from `<site>` | View |
| --- | --- |
| `` | List |
| `<video>/` | `video` |
| `<video>/article/` | `article` |
| `<video>/slides/#<slide>` | `slides` |

### Viewer settings (`localStorage`)

Key: `<site path><name>` (`/aula/en/aula.mode`).

```ts
interface ViewerSettings {
  "aula.narrator": { _tag: "picked"; narrator: string } | { _tag: "recommended" };
  "aula.captions": { on: boolean; size: "small" | "medium" | "large" };
  "aula.captions.colors": { colors: "white-on-dark" | "yellow-on-dark" };
  "aula.captionWords": { on: boolean };
  "aula.speed": { speed: 1 | 1.25 | 1.5 | 1.75 | 2 };
  "aula.pauses": { paragraphPauseSeconds: number; sentencePauseSeconds: number };
  "aula.mix": MusicMix; // aula-voice
  "aula.mode": { mode: "light" | "dark" };
} // a value that does not parse is ignored and kept
```

## Rules

| Rule | |
| --- | --- |
| Version | A reader accepts only its own `CONTRACT`. No range. |
| Too old | aula older than `CONTRACT_AULA[1].first` is refused before `aula site`. |
| Built site | Never changes (ADR 33). |
| Validation | Every record is parsed with its Beff type after `contract`. |

| Refusal | Line |
| --- | --- |
| No CLI | `the repository has no @beff/aula-cli: add it to package.json` |
| Too old | `aula <v> does not write contract 1: use @beff/aula-cli <first> or later` |
| Other contract (builder) | `aula <v> writes contract <n>: this install reads contract 1: update aula-cloud` |
| Other language | `the repository is in <lang>: this install builds repositories in <lang>` |
| Bad metadata | `aula site wrote no metadata file of contract 1 (aula-build.json): <parser error>` |
| Bad site | `the site of aula site is refused: <check>` |
| Other contract (player) | `aula-cloud follows contract <n>: the player of this video follows contract 1: build the video again` |
| Bad host data | `the host data (aula-host.json) is not of contract 1: <parser error>` |
