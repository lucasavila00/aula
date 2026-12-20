# Contract 1 of aula-cloud

aula-cloud talks to the aula of a video through one versioned contract (ADR 36). The contract has
two parts: the build API (what aula-cloud runs, and what the build gives back) and the player API
(what the host gives a built player). Its number is `CONTRACT` of `aula-cloud-core`: `1`. Each JSON
record of the contract has a Beff type in `aula-cloud-core`, which the CLI, the Worker and the
player share.

## The build API

### The command

The cloud runs `aula site` with `--narration`, `--narrator-url`, `--json-metadata` and `--thumbnails`. Refer to [`site`](./cli.md#site) and [A site](./site.md#a-site).

```sh
aula site dist --narration --narrator-url http://narration --json-metadata aula-build.json --thumbnails /tmp/aula-thumbnails
```

| Rule | Detail |
| --- | --- |
| The repository is the current folder. | |
| The site goes into `dist/` of the current folder. | |
| The command checks, narrates, makes the site and draws the thumbnails, in one process. | A draft video is skipped. |
| A failed check is not a failed command. | The metadata file has `result: "failed"`, no site is written, and the exit code is 0. |
| A thumbnail that cannot be drawn gives `result: "failed"`. | |
| A defect of aula, a wrong argument or a refusal of the narration service is a failed command. | The exit code is not 0. The last line of the output says why. |

### The narration service

The base URL is the value of `--narrator-url`. `--narration` turns the narration of this build on. `--narrator-url` needs `--narration`. Each JSON body has a Beff type in `aula-cloud-core`. An error answer is a status of 400 or more and one line of text.

| Request | Body | Answer |
| --- | --- | --- |
| `POST /start` | `NarrationStart` (JSON) | `200` with `NarrationVoice` (JSON), or `409` with a one-line refusal |
| `POST /cues` | `{ "cues": string[] }`: the hash of each cue of the site | `200` with `{ "missing": string[] }`: the hashes that the install does not have |
| `POST /speech` | One sentence, as text | `200` with its speech, a 24 kHz WAV file |
| `PUT /cue/<hash>` | The bytes of one finished cue | `204`. The service accepts only a hash of the `missing` list of this build. |

`POST /start` is the first request of the command. It runs before the check, so a refusal costs no time.

`NarrationStart`:

| Field | Type | Required | Meaning | Example |
| --- | --- | --- | --- | --- |
| `contract` | integer | Yes | The contract that this aula writes. | `1` |
| `aula` | string | Yes | The version of the CLI. | `"0.44.0"` |
| `language` | `"en"` \| `"es"` \| `"pt-BR"` | Yes | The `language` of the `aula.json` of the repository. | `"en"` |

`NarrationVoice`:

| Field | Type | Required | Meaning | Example |
| --- | --- | --- | --- | --- |
| `narrator` | string | Yes | The voice id of the install, in the voice registry of aula. The player starts with it. | `"cloud-aura2/pandora"` |
| `cueVoice` | string | Yes | The text that names the voice in each cue key. The CLI uses it as it is and does not parse it. | `"cloud-aura2/pandora:@cf/deepgram/aura-2-en:pandora"` |

The hash of a cue is 64 lowercase hexadecimal characters. The aula of the video computes it. The Worker never computes it.

### The metadata file

The file is JSON. Each field in the tables is required. A field that can have no value is `null`; it is never absent.

Fields of every metadata file:

| Field | Type | Meaning | Example |
| --- | --- | --- | --- |
| `contract` | integer | The contract that the file follows. | `1` |
| `aula` | string | The version of the CLI that wrote the file. | `"0.44.0"` |
| `result` | `"built"` \| `"failed"` | `"built"`: the check passed and `dist/` has the site. `"failed"`: the check found errors and there is no site. | `"built"` |

More fields when `result` is `"failed"`:

| Field | Type | Meaning | Example |
| --- | --- | --- | --- |
| `errors` | list of `BuildError`, 1 or more | The errors of the check. | See below |
| `times` | `{ "check": number }` | The time of the check, in milliseconds. | `{ "check": 5120 }` |

`BuildError`:

| Field | Type | Meaning | Example |
| --- | --- | --- | --- |
| `video` | string \| null | The id of the video. `null`: an error of the repository. | `"first-week"` |
| `chapter` | integer \| null | The number of the chapter; the title card is 0. `null`: an error of the video or of the repository. | `2` |
| `message` | string | What is wrong. | `"the move has no target"` |
| `fix` | string \| null | How to fix it. | `"name a node of the scene"` |

More fields when `result` is `"built"`:

| Field | Type | Meaning |
| --- | --- | --- |
| `times` | `{ "check": number, "narration": number \| null, "site": number }` | The time of each phase, in milliseconds. `narration` is `null` when the command has no `--narration`. |
| `site` | `BuildSite` | What the site lists. The web app shows it. |
| `videos` | list of `BuildVideo`, 1 or more | Each video of the site, in the order of the site. |
| `npm` | `BuildNpm` | The player: the files of `aula-npm/` of `dist/`. |
| `cdn` | list of `BuildCdn` | Each file of aula's CDN that a player of this site can load. The install has each of them before the build passes. |
| `narration` | `BuildNarration` \| null | The cloud voice of the site. It is `null` when the command has no `--narration`. The Worker refuses a cloud file whose `narration` is `null`. |
| `snapshot` | `Snapshot` | The snapshot of the check: the input of the diff of two builds. Its shape does not change: `aula`, and `videos` with `id`, `title`, `head` and `chapters` (`id`, `heading`, `fingerprint`, `items`). The Worker stores it and gives it to the diff as it is. |

`BuildSite`:

| Field | Type | Meaning | Example |
| --- | --- | --- | --- |
| `root` | `"video"` \| `"series"` \| `"library"` | What the site root is. | `"series"` |
| `series` | list of `{ "title": string, "videos": string[] }` | Each series, with the ids of its videos, in order. | `[{ "title": "Onboarding", "videos": ["first-week"] }]` |

`BuildVideo`:

| Field | Type | Meaning | Example |
| --- | --- | --- | --- |
| `id` | string | The id of the video. | `"first-week"` |
| `title` | string | Its title. | `"Your first week"` |
| `description` | string \| null | Its first paragraph. | `null` |
| `chapters` | integer | How many chapters it has. | `4` |
| `page` | string | The path of the page of its player, from the site root. It is `""` or it ends with `/`. A link of the app opens it. | `"first-week/"` |
| `thumbnail` | string \| null | The path of the PNG of the video, from `--thumbnails`. It is `null` when the command has no `--thumbnails`. The Worker reads this file and refuses a cloud file whose `thumbnail` is `null`. | `"/tmp/aula-thumbnails/first-week.png"` |

`BuildNpm`:

| Field | Type | Meaning | Example |
| --- | --- | --- | --- |
| `id` | string | The SHA-256 of the lines `<sha256>  <path>` of the files of `aula-npm/`, sorted by path (the output of `sha256sum`). `<path>` is the path in `aula-npm/`. | `"5e…"` |
| `lite` | string | The path of the page of the lite player in `aula-npm/`. | `"lite.html"` |

`BuildCdn`:

| Field | Type | Meaning | Example |
| --- | --- | --- | --- |
| `key` | string | The key of the file on aula's CDN (ADR 38): `<prefix><sha256>/<name>`. | `"aula-ost/stems/4c…/pad-1.opus"` |
| `sha256` | string | The SHA-256 of its bytes. | `"4c…"` |
| `bytes` | integer | Its size. | `512000` |

`BuildNarration`:

| Field | Type | Meaning | Example |
| --- | --- | --- | --- |
| `narrator` | string | The `narrator` of `NarrationVoice`. | `"cloud-aura2/pandora"` |
| `cueVoice` | string | The `cueVoice` of `NarrationVoice`. | `"cloud-aura2/pandora:@cf/deepgram/aura-2-en:pandora"` |
| `cueBuild` | string | The build of aula that made the cues. It is in each cue key. | `"7d1c…"` |
| `cueHashes` | list of string | The hash of each cue of the site: the list of `POST /cues`. | `["0a…", "1b…"]` |

Example of a build that passed (the snapshot is cut):

```json
{
  "contract": 1,
  "aula": "0.44.0",
  "result": "built",
  "times": { "check": 5120, "narration": 20400, "site": 3100 },
  "site": { "root": "series", "series": [{ "title": "Onboarding", "videos": ["first-week"] }] },
  "videos": [
    { "id": "first-week", "title": "Your first week", "description": null, "chapters": 4, "page": "first-week/", "thumbnail": "/tmp/aula-thumbnails/first-week.png" }
  ],
  "npm": { "id": "5e…", "lite": "lite.html" },
  "cdn": [{ "key": "aula-ost/stems/4c…/pad-1.opus", "sha256": "4c…", "bytes": 512000 }],
  "narration": {
    "narrator": "cloud-aura2/pandora",
    "cueVoice": "cloud-aura2/pandora:@cf/deepgram/aura-2-en:pandora",
    "cueBuild": "7d1c…",
    "cueHashes": ["0a…", "1b…"]
  },
  "snapshot": { "aula": "0.44.0", "videos": [] }
}
```

Example of a failed check:

```json
{
  "contract": 1,
  "aula": "0.44.0",
  "result": "failed",
  "times": { "check": 5120 },
  "errors": [{ "video": "first-week", "chapter": 2, "message": "the move has no target", "fix": "name a node of the scene" }]
}
```

### The site folder

`dist/` has the files of the site and the player, and nothing else. The first folder of a path gives its kind:

| Path | Kind | What the install does with it |
| --- | --- | --- |
| `aula-npm/` | npm | It keeps one copy for each `npm.id`, for anyone. The Container sends the folder only when the install does not have the id. |
| `aula-cdn/` | CDN | The cloud build has none: `aula site` writes it only with `--copy-cdn`. The install gets each row of `cdn` from aula's CDN. |
| Every other path | User content | It keeps one tar for each build, behind sign-in. |

The build writes no `aula-cloud-voice.json` and no `aula-cue/` folder: each finished cue goes to the install with `PUT /cue/<hash>`, and the host answers the cues (see the player API).

## The player API

A built player never changes (ADR 33). So a newer install must give an older player what that player reads. The host gives it this, and nothing else.

### What the host serves

`<site>` is the URL of the site root. It ends with `/`. In aula-cloud it is `/s/<id>/`, and `/card/<token>/s/<id>/` for a card.

| URL | What it answers |
| --- | --- |
| `<site><path>` | Each file of `dist/` but `aula-cdn/`, at its path: the files of the site and the player. A path that is `""` or ends with `/` answers its `index.html`. |
| `<site>aula-host.json` | The host data (`HostData`). |
| The `cueFolder` of the host data, then `<hash>` | One finished cue. |
| The `cdn` of the host data, then `<key>` | One file of aula's CDN. In aula-cloud it is `/aula-cdn/<key>`. |
| `/aula-npm/<npm.id>/<path>` | A file of the player in `aula-npm/`, for anyone. The card gets the lite page here. |

Headers:

| Route | Headers |
| --- | --- |
| The full player (`<site>` in a frame of the app) | `Cross-Origin-Opener-Policy: same-origin` and `Cross-Origin-Embedder-Policy: require-corp` on each file. `Cross-Origin-Resource-Policy: cross-origin` on each HTML page. |
| The lite player (the card route), the player and the CDN files | `Access-Control-Allow-Origin: *` and `Cross-Origin-Resource-Policy: cross-origin`. No cookie. |

### The host data: `aula-host.json`

The host writes it for each site. The player reads it when its page opens, before it picks a narrator.

| Field | Type | Required | Meaning | Example |
| --- | --- | --- | --- | --- |
| `contract` | integer | Yes | The contract that the host follows. | `1` |
| `cdn` | string (URL) | Yes | The base URL of the files of aula's CDN on this host. The URL of a file is `cdn` and then its key. | `"/aula-cdn/"` |
| `narration` | object | Yes | The cloud voice of the site. | |
| `narration.narrator` | string | Yes | The voice id of the cues. The player uses the cues only for this voice. | `"cloud-aura2/pandora"` |
| `narration.cueVoice` | string | Yes | The `cueVoice` of the build. | `"cloud-aura2/pandora:@cf/deepgram/aura-2-en:pandora"` |
| `narration.cueBuild` | string | Yes | The `cueBuild` of the build. | `"7d1c…"` |
| `narration.cueFolder` | string (URL) | Yes | The base URL of the finished cues. The URL of a cue is `cueFolder` and then its hash. | `"aula-cue/"` |

A URL of the host data is absolute, or relative to the URL of `aula-host.json`. Each base URL ends with `/`.

```json
{
  "contract": 1,
  "cdn": "/aula-cdn/",
  "narration": {
    "narrator": "cloud-aura2/pandora",
    "cueVoice": "cloud-aura2/pandora:@cf/deepgram/aura-2-en:pandora",
    "cueBuild": "7d1c…",
    "cueFolder": "aula-cue/"
  }
}
```

### The lite start data: the `aula-lite` element

The card plays a video in a sandboxed `blob:` frame. That page has no URL of its own, so the card gives it its site and its video.

The card does three things to the lite page (`npm.lite` of the build):

1. It gets the page from the folder where the host serves the player files.
2. It makes each `src` and each `href` of the page absolute at that folder. The page gets no `<base>` (the CSP of Claude has `base-uri 'self'`).
3. It adds `<script id="aula-lite" type="application/json">` as the first element of the head, with `LiteStart`.

`LiteStart`:

| Field | Type | Required | Meaning | Example |
| --- | --- | --- | --- | --- |
| `contract` | integer | Yes | The contract that the host follows. | `1` |
| `site` | string (absolute URL) | Yes | The site root. It ends with `/`. | `"https://media.example.com/card/eyJ…/s/abcd…/"` |
| `video` | string | Yes | The id of the video. | `"first-week"` |
| `page` | string | Yes | The `page` of the video in the metadata file: the path of its page from the site root. | `"first-week/"` |

The lite player then reads `aula-host.json` at `site`, like the full player. It posts no message to its parent and listens to none.

## The rules

### Validation

| Reader | Rule |
| --- | --- |
| Worker, metadata file | It reads `contract` first. Then it parses the file with the Beff type of `aula-cloud-core`. The output of a Container is user input. |
| Worker, the site | It stores the bytes of `dist/`. It checks: each `page` of `videos` has an `index.html` in the site; the tar of the site has no path in `aula-npm/` or `aula-cdn/`; when the install has no player of `npm.id`, the files of `aula-npm/` have that id; `npm.lite` is a file of `aula-npm/`; aula's CDN gives each `key` of `cdn` with its SHA-256; `cueHashes` is the list of `POST /cues` of this build, and R2 has each cue. |
| Worker, narration requests | It parses each JSON body with its Beff type. |
| CLI, narration answers | It parses each JSON answer with its Beff type. |
| Player, host data and lite start data | It reads `contract` first. Then it parses the record with the Beff type of `aula-cloud-core`. |

### Refusals

A refusal is one line: what is wrong, then the fix. The build of the commit fails with that line as its error. The player shows it on its error screen.

| Case | Who refuses, and when | The line |
| --- | --- | --- |
| The repository has no aula CLI. | Worker, before `aula site` | `the repository has no @beff/aula-cli: add it to package.json` |
| The aula is older than the first aula of contract 1. | Worker, before `aula site` | `aula 0.43.1 does not write contract 1: use @beff/aula-cli 0.44.0 or later` |
| The aula writes another contract. | Worker, at `POST /start` (409) and at the metadata file | `aula 0.50.0 writes contract 2: this install reads contract 1: update aula-cloud` |
| The repository has another language. | Worker, at `POST /start` (409) | `the repository is in pt-BR: this install builds repositories in en` |
| The metadata file is missing, is not JSON or is not of its type. | Worker, after `aula site` | `aula site wrote no metadata file of contract 1 (aula-build.json): <the first error of the parser>` |
| The site fails a check. | Worker, at the store | `the site of aula site is refused: <the check>` |
| A video has no thumbnail, or its PNG is missing. | Worker, after `aula site` | `the site of aula site is refused: the video <id> has no thumbnail` or `… has no thumbnail file of <id>` |
| The host follows another contract than the player. | Player, when the page opens | `aula-cloud follows contract 2: the player of this video follows contract 1: build the video again` |
| The host data or the lite start data is not of its type. | Player, when the page opens | `the host data (aula-host.json) is not of contract 1: <the first error of the parser>` |

### How a version mismatch is reported

- A reader accepts one number: its own `CONTRACT`. There is no range and no "reads up to".
- The Worker knows the version of the installed CLI before the build: the `version` of `node_modules/@beff/aula-cli/package.json`. `CONTRACT_AULA` of `aula-cloud-core` gives the first aula of contract 1. This is the only fact that the Worker reads outside the metadata file, because an aula that is too old cannot write a metadata file.
- 0.44.0 is an example. The first aula of contract 1 is the first release that writes it. `pnpm version-packages` writes it into `CONTRACT_AULA`.
