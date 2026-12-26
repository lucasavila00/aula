# Contract: build and play

The host runs the CLI that the repository pins and serves the site it builds. This contract covers the data that the host exchanges with the CLI and the built player.

The host must support the features the video needs. For example, it must offer the requested prebuilt voices. See [ADR 36](../adr/36-cloud-v1-build-contract.md).

The metadata of a build has the contract number (`CONTRACT`), and a host accepts only its own number. The number is `1` until aula v1: before it, a format changes in place ([ADR 27](../adr/27-cloud-reset-before-v1.md)). [What can change](#what-can-change) has the rule from aula v1. The Rust types of [`crates/aula-contract`](../../crates/aula-contract/src/lib.rs) define the data below. Each record is [serde JSON](README.md#the-rules). The TypeScript of aula comes from them.

## Terms

| Term             | Meaning                                                                                                      | Example                                       |
| ---------------- | ------------------------------------------------------------------------------------------------------------ | --------------------------------------------- |
| The host         | The program that builds the repository and serves the site. aula-cloud is a host.                            |                                               |
| The player       | The web app in `aula-npm/` of a built site. It plays the videos.                                             |                                               |
| `<hash>`         | The name of the speech of one sentence: 64 lowercase hexadecimal characters. | `0a7f…`                                       |
| The final sound  | The voice and the music of one chapter, mixed by the build. | |
| The saved scene  | The drawing of one chapter, made by the build. The player paints each frame from it, with no engine. | |
| `<site>`         | The URL of the root of a site. It ends with `/`.                                                             | `https://videos.example.com/s/k3j…/`           |
| `<id>`           | The id of a video.                                                                                           | `first-week`                                  |
| The web app      | The pages of aula-cloud. The page of a video shows the full player in a frame.                               |                                               |
| The card         | The view of aula-cloud in a chat. It shows the lite player in a sandboxed frame.                             |                                               |
| The app origin   | The origin of the web app: `app` of the host data.                                                           | `https://videos.example.com`                  |

## Build

### The command

After installing the locked dependencies, the host reads `version` from `node_modules/@beff/aula-cli/package.json`. The host also reads `language` from the repository's `aula.json`. It must be the language of the install. A repository with no `language`, or with another one, is refused before its packages are installed. Each program writes a language as this file does: `en`, `pt-BR` or `es`. The host also reads the `cloud` URL. A repository without it is refused before its packages are installed. The build does not use its value: the [address of the server](#the-variable-aula_server) takes its place, so an old commit builds after a change of the host name. The host reads `aula.json` with the reader of the CLI ([`AulaJson`](../../crates/aula-contract/src/aula_json.rs)), and ignores a field that it does not know. Each prebuilt voice of a video must be a [cloud voice](voices.md#the-cloud-voices), and the initial voice must be a prebuilt voice. The pinned CLI interprets the rest of the repository.

The host runs this command in the repository.

```sh
aula build dist --for-server aula-build.json --thumbnails <folder>
```

| Argument                 | Meaning                                                                          |
| ------------------------ | -------------------------------------------------------------------------------- |
| The current folder       | The repository. It has `aula.json`, `package.json` and `package-lock.json`.      |
| `dist`                   | The folder where the command writes the site.                                    |
| `--for-server <file>`    | The file where the command writes the metadata (`BuildMetadata`).                |
| `--thumbnails <folder>`  | The folder where the command writes one PNG for each video: `<folder>/<id>.png`. |

| Result                                                  | Exit code | Metadata file                        | `dist/`                                          |
| ------------------------------------------------------- | --------- | ------------------------------------ | ------------------------------------------------ |
| The check passed.                                       | `0`       | `result: "built"`                    | The site.                                        |
| The check found errors, the site cannot be written, or a thumbnail cannot be drawn. | `0`       | `result: "failed"`, with the errors. | Ignore any files.                                |
| A defect of aula, or a wrong argument.                  | Not `0`   | None.                                | Undefined. The last line of the output says why. |

Use the site and thumbnails only after exit code `0` and a valid `built` result. The host checks that `BuildBuilt.aula` matches the installed CLI version. On failure, a folder can contain files from a previous run or files written before a thumbnail failed. The host uses the snapshot (`Snapshot` of the same crate) in a successful result to compare builds and publish a version.

In the snapshot, the `head` of a video and the `fingerprint` of each of its chapters change when the video changes: what it shows, what it says, its captions, its notice and its music. Two builds with the same version of aula, the same `head` and the same list of fingerprints give the same MP4 for the narrator of the theme.

A paragraph of a chapter is the `say` items after one `paragraph` item of its snapshot, with one space between their texts. A paragraph with no text does not count. The CLI, the player and the host count the paragraphs in this way, and the starts, the messages and the comments have these numbers. So the count never changes.

### The program

aula is a native program. The version of aula that the repository installed fixes the program, and npm has it in one package for each system:

| Package | System |
| --- | --- |
| `@beff/aula-cli-linux-x64` | Linux, x64 |
| `@beff/aula-cli-linux-arm64` | Linux, arm64 |
| `@beff/aula-cli-darwin-arm64` | macOS, Apple silicon |

Each package has the version of `@beff/aula-cli`, which has the three packages as optional dependencies. The program is the file `aula` of the package. It starts `typescript/tsc` of the package, the native TypeScript, so the host keeps the folder `typescript` next to `aula`. The folder `licenses` has the licenses of both.

The host gets the package of its own system [from npm](#a-package-from-npm), one time for each version. It never takes the program from `node_modules` of the repository: other people wrote that lock file.

#### A package from npm

The host gets the program and [the player](#the-player-on-npm) in the same way:

1. `version` of `node_modules/@beff/aula-cli/package.json` is the version. The host refuses a version that is not exactly `x.y.z`, with an optional prerelease (`x.y.z-<prerelease>`).
2. `https://registry.npmjs.org/<package>/<version>` gives the `package.json` of the package, the URL of the archive in `dist.tarball` and its hash in `dist.integrity`.
3. The host downloads the archive and checks its [integrity](https://www.w3.org/TR/SRI/).

A build fails when npm does not have the version, or when the archive has another hash.

#### The variable `AULA_SERVER`

A host that runs the program with no other sandbox sets the environment variable `AULA_SERVER`. Its value is a [`Server`](../../crates/aula-cli/src/server.rs), serde JSON.

`cloud` is the origin of the server. The program gets each CDN file from it, and the site that it makes loads the CDN files from it. The `cloud` of `aula.json` does not count.

The program then permits only this to the code of the repository:

| What           | What the program permits                                                                                                             |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| Files          | The current folder, the folder of `AULA_CACHE` (the CDN files) and the folder of `TMPDIR`. The host gives the real path of each one. |
| Requests       | The `origins`: `cloud`, and for `aula narrate` also the origin of `--narrator-url`.                                                  |
| Other programs | None: no ffmpeg and no `aula install`. aula itself starts `tsc`, which gets each file from aula, by the same rule. |

Between two steps of a build, the host keeps a file of the folder of `AULA_CACHE` only when the name of its folder is the SHA-256 of its bytes. It deletes each other file. So the CLI can keep its own files there, and the host knows none of their names.

With `AULA_SERVER`, each command writes its progress on stdout, one line at a time, while it runs. An error that stops the command is on stderr. The lines are text for a person: their words can change, and the code of a video can print there too.

A run that goes over a limit ends with an exit code that is not `0`. The host must also give the process a memory limit, and kill it at its deadline: the program does not count all of its own memory, and none of `tsc`.

### The narration step

The CLI gives the host the cues of each video in `BuildBuilt.cues`, in the order of the video. The host pairs each sentence of a cue with the ID of each prebuilt voice of that video.

A cue is a [`BuildCue`](../../crates/aula-contract/src/lib.rs). A speech that the host lacks is a [`MissingSpeech`](../../crates/aula-contract/src/lib.rs): its hash, and all that the hash is made from (`SpeechKey`).

The hash is the SHA-256, in lowercase hexadecimal, of the serde JSON of `key`. The bytes are important here: the fields are in the order of the type, with no space between them. This is also the canonical JSON of [RFC 8785](https://www.rfc-editor.org/rfc/rfc8785). For example:

```text
{"cache":3,"language":"en","sentence":{"plain":"A bank owes deposits.","words":["A","bank","owes","deposits."]},"voice":"aula/george"}
e17d8ff1830e57589db944a646c7d6c96128062157e31eca35defb3cbdfc45d3
```

The hash has no pause, position, setting or version of aula ([ADR 59](../adr/59-speech-is-one-sentence.md)).

The host computes the name of each speech, and the CLI of each release computes it again. So the fields of `SpeechKey`, and of its sentence, never change.

The length of a cue with a voice is the sum of the lengths of its speeches, and `gap` between each two of them.

The host writes a list to `missing.json` (`Vec<MissingSpeech>`, serde JSON) with one `MissingSpeech` for each distinct hash it lacks. If the array has entries, the host runs this command with the CLI that made the site.

```sh
aula narrate missing.json out --narrator-url http://narration
```

The CLI checks every requested hash. The [catalogue](voices.md#who-speaks-a-voice) gives what it does then:

| Voice | What the CLI does |
| --- | --- |
| The live voice of the language | It speaks the sentence itself. |
| Each other voice | It asks the host for the speech of each sentence, and adds the word times. |

For the speech of a sentence, the CLI sends its UTF-8 text to `POST /speech?voice=<id>` at the base URL of `--narrator-url`. The voice ID is URL-encoded, with its slash. The CLI sends each sentence of the array one time, and the host can refuse any other request with `403`. The text of a sentence is its `plain`. The host returns a WAV file with 16-bit PCM or 32-bit floating-point samples.

The CLI writes one speech to `out/<hash>` for each entry. It writes the file under another name and then moves it, so a file with the name `<hash>` is complete. The host can store it while the command runs, and also when the command fails. A failed command or a missing output fails the build.

The host can stop the command with `SIGTERM`. The CLI then starts no other sentence, writes the speech of those that it started, and ends with the code 0.

The host must store each speech unchanged. It can read the length of a speech from the start of the file:

| Bytes | What they are |
| --- | --- |
| 8 | `aulaspk1` |
| 4 | The length of the clock in bytes, little-endian |
| The clock | A [`SpeechClock`](../../crates/aula-contract/src/lib.rs), serde JSON. The samples are 24,000 a second |
| The rest | The samples, mono, as signed 16-bit PCM, little-endian. A sample from -1 to 1 is multiplied by 32,767 and rounded. A reader divides by 32,767 |

### The mix step

After the narration step, the host runs this command in the repository, with the CLI that made the site.

```sh
aula mix <speech> <out>
```

| Argument | Meaning |
| --- | --- |
| `<speech>` | A folder with [the speech](#the-narration-step) of each sentence of the site by each prebuilt voice of its video: `<speech>/<hash>` |
| `<out>` | The folder where the command writes the files below |

The command runs the code of the videos, so it needs the same sandbox as `aula build`. It makes no speech: a speech that is not there stops it. It does not check the types again: run it only on a repository that `aula build` accepted.

| File | What it is |
| --- | --- |
| `<out>/mix.json` | A [`SiteMix`](../../crates/aula-contract/src/lib.rs), serde JSON, for the host. For each video: `files`, `starts` and `player` |
| `<out>/<name>`, times | [The times](#the-times-of-a-video) of one video by one voice |
| `<out>/<name>`, sound | [The final sound](#the-file-of-a-final-sound) of one chapter by one voice |
| `<out>/<name>`, scene | A scene, with gzip: that of one chapter by one voice, that of the slide texts of one chapter, or that of the thumbnail of one video |
| `<out>/<name>`, picture | The bytes of one picture file. Each scene that shows it names this one file |

A `<name>` is the SHA-256, in lowercase hexadecimal, of the bytes of the file.

| Field of a video | Meaning | What the host does |
| --- | --- | --- |
| `files` | The name of each file of the video in `<out>` | It checks that each name is the SHA-256 of that file, and keeps the file. For a person with no sign-in, the key of the video opens only these names. |
| `starts` | For each prebuilt voice: the start of each chapter and of each paragraph, and the length of the video, in seconds | It refuses a video with no starts of a prebuilt voice, or with another number of paragraphs than the snapshot. It shows these times around the player. |
| `player` | What the player of this build reads of the video: its voices, and the names of its times and of its thumbnail | It gives it back in [the host data](#the-host-data-aula-hostjson), with no change. It reads nothing of it. |

`mix.json` is the only file of `<out>` that the host reads. The code of the videos can write each file there, so the host uses a file only after the check of its name.

`player` names the times and the thumbnail of a video. The times name each other file. The player computes no name.

#### The times of a video

A [`VideoTimes`](../../crates/aula-contract/src/lib.rs), serde JSON, has each chapter of the video in order. The first one is the title card. The build computes each time, and a player only reads it. For each chapter it gives:

| What | Meaning |
| --- | --- |
| `title`, `width`, `height`, `background` | What the player shows before the scene is there |
| `samples` | The length of the chapter, in samples |
| `sound`, `kind: "saved"` | `file`, the name of its final sound, and `tail`, the samples of the music that goes on into the next chapter |
| `sound`, `kind: "spoken"` | [What the voice of the browser says](#the-speech-of-the-browser), and where |
| `scene` | The name and the size of its scene, and of each picture in it |
| `cues`, `clips`, `captions` | The start and the end of each one, in samples from the start of the video |
| `cardFrame` | The frame of the scene that the slide of the chapter shows |
| `paragraphs` | For the article and the slides: the text of each paragraph, its frames in the scene and the text of its picture |
| `slideTexts` | The scene with the texts of the slides of the chapter |

It also has the language, the notice, the music that the browser plays (`music`: only with the sound `spoken`), the captions of the theme, the outlines of the letters and the Markdown of the article.

The times, a saved scene and a final sound are only for the player of their own build. Their form can change in each version of aula. A host does not read them.

#### The speech of the browser

A plain `aula build` puts no sound in the site. It speaks each sentence to measure it, and saves what the voice of the browser says, with the length of each sentence. The page speaks each sentence to that length, and mixes the music as `aula mix` does. So a chapter with the sound `spoken` has its cues:

| Field of a cue | Meaning |
| --- | --- |
| `pieces` | The parts of the speech of the cue, and the place of each one in the chapter, in samples |
| `gap` | The silence after each sentence, in samples |
| `loudness` | The loudness of the speech of the cue, in LUFS, or -70 for less. The level of the music under the cue comes from it |
| `sentences` | For each sentence: `samples`, the length of its speech. `sound`, where the sound starts and ends in the audio of the voice. `tokens`, what the voice reads. `frames`, the length of each token |

The page makes no text, no token and no time from them: it makes only the samples.

#### The file of a final sound

The file has [Opus](https://www.rfc-editor.org/rfc/rfc6716) packets, one after the other. It has no header and no container such as Ogg.

| What | Value |
| --- | --- |
| The sound | One channel, 24,000 samples a second |
| The bitrate | 96 kb/s, constant |
| A packet | 480 samples (20 ms), always 240 bytes |
| The pre-skip | The first 156 decoded samples, which are not of the sound |
| The sound after the pre-skip | `samples` samples of the chapter, then `tail` samples |
| The number of packets | `(156 + samples + tail) / 480`, rounded up |
| The end | Silence fills the last packet. The reader drops it |

A player adds the tail to the start of the next chapter.

Each packet has the same size, so a time gives a byte with no index. For example, sample 240,000 of a sound (10 seconds) is decoded sample 240,156. It is in packet 500, which starts at byte 120,000.

An Opus decoder continues from the packets before. To start in the middle, a player decodes the 10 packets before the first one that it needs, and drops their samples. In the tests, each sample then differs by at most 0.001 of the full scale from a decode from the start.

The encoder is a part of the WebAssembly engine, so the same samples give the same file on each computer. If two computers made different bytes, a host would only keep a second file: the times name the file of their own build.

#### In a site of `aula build`

`aula build <out> --prebuilt` makes the speech for its own site, with no host ([ADR 63](../adr/63-aula-build-and-aula-cloud-share-each-step.md)). It runs the same steps as a host, in one command:

| What | Where |
| --- | --- |
| The sentences to speak | The same list: each sentence by each prebuilt voice of its video, one time for each hash. |
| The voices | The computer speaks each one, so each must be a [live voice](voices.md#who-speaks-a-voice). |
| The speech that the command keeps | The folder `aula-speech/` of its asset cache. The next build speaks only the new sentences. |
| The saved scenes, the final sounds and the times of each video | `aula-mix/<name>`, as [`aula mix`](#the-mix-step) makes them. The site has no speech of a sentence. |
| The voices of each video | `saved` of the data of each page: a `SavedSite`, as in [the host data](#the-host-data-aula-hostjson). Its `mixFolder` is relative to the root of the site. |

The site is still a site of a static host: it has no `aula-host.json`. Its web host must answer [range requests](#range-requests). `--prebuilt` with `--for-server` is an error, because a host makes the sound of that site.

A plain `aula build <out>` writes the same files, but no final sound: the times have [the speech of the browser](#the-speech-of-the-browser), by the live voice of the language. The data of each page also has `live`, the weight file of that voice.

### The MP4

The host runs this command in the repository to make the MP4 of a video. It needs ffmpeg.

```sh
aula export <file.mp4> --video <id> --host-url http://export
```

The narrator is the initial narrator of the video. The host serves two addresses at the base URL of `--host-url`:

| Request                       | Answer of the host                                                                                                 |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| `GET /aula-speech/<hash>`     | `200` and the speech of [the narration step](#the-narration-step), or `404`.                                       |
| `GET /chapter/<chapter hash>` | `200` and the kept file, or `404`.                                                                                 |
| `PUT /chapter/<chapter hash>` | A `2xx` status when the host keeps the file: the body is an MP4 file with the picture of one chapter and no sound. |

Any other answer stops the command with an error, and so does a speech that the host does not have. The command makes no speech.

The command asks for the file of each chapter before it draws it. After `200`, it uses the file and does not draw the chapter. After `404`, it draws the chapter and sends the file.

The chapter hash is 64 lowercase hexadecimal characters. It is the SHA-256 of all that makes the file: the scene, the frames, the captions in the picture, the format, the arguments of ffmpeg, the renderer and the version of ffmpeg. The CLI computes it, and the host does not. The host must keep only a complete file, and serve it unchanged.

### The metadata file

The file is a [`BuildMetadata`](../../crates/aula-contract/src/lib.rs), serde JSON. The CLI writes it, and the host reads it after exit code `0`. The host refuses a file of another contract, a `built` result with no video and a `failed` result with no error.

The errors and the warnings have one type, `Finding`. It has the video, the chapter, the message, the fix, the rule, and the file with its line. The CLI writes each field that it knows. `file` is a path from the root of the repository.

### The site folder

The first folder of a path in `dist/` tells what the file is.

| Path             | What it is                                                                                                             |
| ---------------- | ---------------------------------------------------------------------------------------------------------------------- |
| `aula-npm/`      | The player of this aula version. It has no file that makes speech in the browser. The host does not use these files: it gets [the player](#the-player-on-npm) from npm. |
| Every other path | Site content.                                                                                                          |

aula-cloud refuses a site that is larger than 500 MB, without `aula-npm/`.

With `--for-server`, the site has no HTML page. The host writes [the page of a video](#the-full-start-data-the-aula-full-element). `page` of the metadata of a video is the path of the data of this page: `<id>/page-<hash>.json`. The player shows one video, and has no link to another page: the host shows the lists.

Each video also has its own site list, `<id>/site-<hash>.json`, which the data of its page names. It has only this video, and `files` has only the folder of the video and the files of the player. So a host can give a person one video from the folder `<id>/`, `aula-host.json` and the saved files of the video, and no data of a page and no list names another video.

The folder `<id>/` has only JSON files, PNG, JPEG and SVG pictures, and MP4, WebM, WAV and MP3 clips. aula-cloud refuses a site with another file there ([ADR 25](../adr/25-cloud-visibility.md#one-origin)).

A site has no code of a video, no source map and no narration script, because no page loads one. `<id>/media/` has only the clips and the pictures of the `embed` items. The page finds them in `media` of the manifest, `<id>/aula-bundle-<hash>.json`.

### The player on npm

The version of aula fixes its player. The host gets the player [from npm](#a-package-from-npm), in the package `@beff/aula-cli`, one time for each version.

The `package.json` of the package has the field `aulaPlayer`. It is an [`AulaPlayer`](../../crates/aula-contract/src/lib.rs), serde JSON.

The package has no file that makes speech in the browser: each page of a host is [prebuilt](#play).

A build fails when the package, with no compression, is larger than 200 MB.

## Play

Each page plays [saved files](#the-times-of-a-video): the pages of a host, and those of a static site. Its data has a `SavedSite`, from the host data or in the page. The player fetches the times of the video by the chosen voice, and then the scenes in parts, from `mixFolder` followed by the name. It paints each frame from the saved scenes: it loads no engine, no MathJax and no code of the video. The times give the length of the video, so the seek bar is correct before any sound is there.

The sound of the site is [dynamic or prebuilt](../adr/64-a-player-is-dynamic-or-prebuilt.md):

| | Dynamic | Prebuilt |
| --- | --- | --- |
| The data of the page | `live` has the weight file of the voice | No `live` |
| The sound of a chapter | `spoken`: the browser speaks and mixes | `saved`: the final sound, in a file |
| The voices | The live voice of the language | The `voices` of the video. The player starts with its `narrator` |
| The settings | A mix of the music. No **Narrator** row | No mix. A **Narrator** row for more than one voice |

The player takes the name and the description of each voice from the catalogue of its site. See the [player guide](../../packages/aula-player/README.md) for standalone playback.

### The shaped captions

The engine shapes the words of the captions one time, and a player draws them with no font. The timeline of a video (`TimedVideo` in [engine.wit](../../crates/aula-engine/wit/engine.wit)) has the data, as two kinds of lists of whole numbers:

| List | What it has |
| --- | --- |
| `outlines` of the video | The outline of each glyph of its captions, one time |
| `shape` of each caption block | The lines and the words of the block, and the place of each glyph |

One em is 3,000 units, and y goes up. A list has its numbers in this order:

| `outlines`, for each outline | `shape` of a block |
| --- | --- |
| The number of its paths | The number of lines |
| For each path: the number of its points, then 1 (the path is closed) | For each line: the number of its words |
| For each point: x and y, from the origin of the glyph. The first point is the start. Then each curve has its two handles and its end | For each word: its width, the gap to the next word, 1 when it ends with a comma, a semicolon or a colon (else 0), and the number of its glyphs |
| | For each glyph: the index in `outlines` where its outline starts, then x and y of its origin from the start of the word |

For example, this is a block of one line with the words "A B":

```json
{"shape":[1, 2, 2187,771,0,1, 0,0,0, 2028,0,0,1, 81,0,0]}
```

- The gap has the space and the kerning at both sides of it. So a small player can break the lines again, and each new line has its exact width.
- The size, the colours, the word that is spoken and the place of the box are not in the data. [`aula-caption`](../../crates/aula-caption/README.md) adds them when it draws, for the player and for the export.

### What the host serves

| URL                                                       | What it gives                                                                                                    |
| --------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| `<site><id>/`, `<site><id>/article/` and `<site><id>/slides/` | The page of the video, with the full player. The host [writes it](#the-full-start-data-the-aula-full-element). |
| `<site><id>/<path>`                                       | Each file of the folder of the video, at its path. |
| `<site>aula-host.json`                                    | The host data (`HostData`).                                                                                      |
| The `saved.mixFolder` of the host data, then `<name>` | One saved scene, one picture, one final sound, or [the times](#the-times-of-a-video) of one video by one voice. |

#### Range requests

A prebuilt player loads a final sound in parts of at most 10 seconds ([ADR 06](../adr/06-player-buffer.md#a-prebuilt-player)). So a host of a prebuilt site, also a static one, must answer a range request for a final sound:

| | |
| --- | --- |
| The request | `Range: bytes=<first>-<last>` |
| The answer | `206`, with exactly these bytes |
| For the lite player | The host also answers the `OPTIONS` request of the browser: `Access-Control-Allow-Origin: *` and `Access-Control-Allow-Headers: range` |

With another answer, also `200` with the full file, the player shows an error that says so.

The player loads each other file in `mixFolder` in one request, with no range. The answer is `200`.

#### The start of a video

The host can add a start to the URL of the page of a video:

| Query | Where the full player starts |
| --- | --- |
| `?chapterNumber=3&paragraph=2` | At the start of paragraph 2 of chapter 3 |
| `?chapterNumber=3` | At the start of chapter 3 |

- The numbers are those of [`aula-go`](#the-messages-of-a-player-in-a-frame): the first chapter is 1, and the first paragraph of a chapter is 1.
- The video starts at that paragraph with each narrator. It is paused.
- The player reads the start one time, when its page loads. It never changes it.
- A redirect of the host to this URL must keep the start.

The web app of aula-cloud makes this start from the `?at=` of a [video link](public-urls.md#video-links). [ADR 57](../adr/57-a-link-has-a-paragraph-not-a-time.md) has the reason.

### What the player needs of its page

| Player | What it needs | Value |
| --- | --- | --- |
| Full | The `allow` of its frame | `autoplay`, `fullscreen` and `screen-wake-lock`, each with `*` |
| Full | Its page, from [the package](#the-player-on-npm) | The host puts a `<base>` with the folder of the player, then [`aula-full`](#the-full-start-data-the-aula-full-element), first in the head. |
| Lite | Its page, from [the package](#the-player-on-npm) | The host puts [`aula-lite`](#the-lite-start-data-the-aula-lite-element) first in the head. Each `src` and `href` is relative to the URL of the page: the card makes them absolute, and the [embed page](public-urls.md#the-player-in-a-page-of-another-site) has a `<base>`. |
| Lite | Its frame | In the card, `sandbox="allow-scripts"` on a `blob:` document. The embed page has [its sandbox in a header](public-urls.md#the-player-in-a-page-of-another-site). |
| Lite | The files of the site and of the player, and the saved files | `Access-Control-Allow-Origin: *`: the origin of the frame is opaque |

The page of each player has the start tag `<head>` exactly, with no attribute: the host writes its elements after this text.

The page needs no special header.

### The host data: `aula-host.json`

`saved.videos` has, for each video ID, the `player` of [`mix.json`](#the-mix-step) as the CLI wrote it. The host adds `mixFolder`. The player requests each file by the name that `player` and [the times](#the-times-of-a-video) give.

The file is a [`HostData`](../../crates/aula-contract/src/lib.rs), serde JSON.

A URL in the host data is absolute, or relative to the URL of `aula-host.json`.

### The full start data: the `aula-full` element

The host supplies the full player with a [`FullStart`](../../crates/aula-contract/src/lib.rs), serde JSON, in `<script id="aula-full" type="application/json">`. For example:

```json
{"site":"https://videos.example.com/s/k3j…/","page":"first-week/page-4c1e09ab.json"}
```

`page` is that of the metadata of the video. The player reads the view (the video, its article or its slides) from the URL of the page.

### The lite start data: the `aula-lite` element

The host supplies the lite player with a [`LiteStart`](../../crates/aula-contract/src/lib.rs), serde JSON, in `<script id="aula-lite" type="application/json">`.

### The messages of a player in a frame

A player in a frame and the page that shows it send messages with `postMessage`. A page of aula-cloud then can do its part of a feature ([ADR 53](../adr/53-the-player-plays-the-web-app-does-the-rest.md)).

| Message             | From             | To                          | It says                                                                           |
| ------------------- | ---------------- | --------------------------- | --------------------------------------------------------------------------------- |
| `aula-file-missing` | Each player      | The page that shows it      | A file did not load. The page can get a new version of itself or of the player.   |
| `aula-comment`      | Each player      | The page that shows it      | A person pressed the comment button. The player stopped and left full screen.     |
| `aula-paused`       | The lite player  | The card                    | The video paused.                                                                 |
| `aula-narrator`     | Each player      | The page that shows it      | The voice that the player has now.                                                |
| `aula-go`           | The web app      | The full player             | Move to the start of a paragraph. The player does not start and does not stop.    |
| `aula-mode` | The web app | The full player | The page is in light or dark mode. |
| `aula-takes-comment` | The web app | The full player | The page takes a comment on the video. The web app sends it when the frame loads. |

A message of a player is a [`PlayerMessage`](../../crates/aula-contract/src/lib.rs). A message to a player is a `PageMessage` of the same file. `postMessage` sends the JavaScript object that the serde JSON gives, not its text.

#### Who sends it

| Sender      | Its origin       | The receiver    | The target origin                                                                                  |
| ----------- | ---------------- | --------------- | -------------------------------------------------------------------------------------------------- |
| Full player | The app origin   | The web app     | The app origin, never `*`.                                                                         |
| Lite player | An opaque origin | The card        | `*`. The chat gives the card its origin, and the player cannot know it. The message has no secret. |
| The web app | The app origin   | The full player | The origin of the URL of the frame, never `*`.                                                     |

A message has the paragraph and no time: the time of a paragraph depends on the narrator of the viewer. The page has the start of each paragraph with each prebuilt voice, and shows the one of the last `aula-narrator`. For a voice that has no times, it shows the chapter and no time ([ADR 57](../adr/57-a-link-has-a-paragraph-not-a-time.md)).

No sender waits for an answer. For a missing file, the player shows its error by itself.

A player shows the comment button only when the video has a paragraph. The full player also needs the message `aula-takes-comment`, and the lite player needs `comment` in its [start data](#the-lite-start-data-the-aula-lite-element). With no `comment`, the lite player also does not send `aula-paused` and `aula-narrator`. The end of the video is not a pause.

On the embed page, `comment` is false, and the page around the player needs no message.

The lite player sends no message when its entry script is the file that is missing.

#### What the receiver checks

The receiver ignores a message that fails one of these checks:

| Check          | The web app                            | The card                                                                                                   | The full player                       |
| -------------- | -------------------------------------- | ---------------------------------------------------------------------------------------------------------- | ------------------------------------- |
| `event.source` | The window of the frame of the player. | The window of the frame of the player that it shows now. It never reads such a message as one of the chat. | Its parent window.                    |
| `event.origin` | The origin of the URL of that frame.   | No check: the origin of the frame is opaque.                                                               | The `app` of the host data.           |
| `event.data`   | A `PlayerMessage`. | The same.                                                                                                  | A `PageMessage`.  |

#### What the receiver does

| Message                          | The web app                                                                                                                      | The card                                                                                                                                                                                                 |
| -------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `aula-file-missing`              | It asks the host if the web app has a new version.                                                                               | It calls the tool `watch` again and makes a new frame, one time for each click on Play. The second time, or when `watch` fails, it removes the frame and shows the error. The button of the card stays. |
| `aula-comment`                   | It opens the dialog of a comment on that paragraph, or of a new thread on the video of a draft. It ignores a paragraph that is not in its own list of the paragraphs of the video. | It opens its text box for that paragraph. It takes the words of the paragraph from the answer of `watch`, never from the frame, and ignores a paragraph that is not there. |
| `aula-narrator` | It shows the times of that voice. For a voice that has no times, it shows the chapter. | The same. It also gives the voice to the agent with each time. |
| `aula-paused` | Nothing. | It tells the agent the place, with the words from the answer of `watch`. It ignores a paragraph that is not there. |
| Another type | Nothing.                                                                                                                         | Nothing.                                                                                                                                                                                                 |

The web app sends `aula-takes-comment` for the published video and for a video of an open draft. It sends none for a published or closed draft, for an archived project, and on the [link for anyone](public-urls.md#video-links).

For `aula-go`, the full player shows the video at the start of the paragraph. If the video does not have the paragraph, or the player does not have the video yet, it does not move.

When the web app has a new version, the browser loads its page in full. The video starts from its start. When the version is the same, the page and the frame do not change.

### The mode of the page

On a page of aula-cloud, the full player has the mode of the web app: light or dark. It has no setting **Appearance** there.

| When                                      | How the web app gives the mode                                                                               |
| ----------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| At the start, before the first paint      | The name of the frame: `aula-mode-light` or `aula-mode-dark`. The player reads `window.name`.                |
| At each change, and when the frame loaded | The message [`aula-mode`](#the-messages-of-a-player-in-a-frame). |

The lite player follows the browser, and listens to no message.

## What can change

An install has programs of different versions of aula. The host is the newest: a repository never uses an aula newer than its install. A repository pins its aula: the host builds it with that CLI, and each built video plays with the player of its build ([ADR 61](../adr/61-the-api-can-break-a-built-video-plays.md)). So from aula v1, each part has one of three rules.

| Rule | What a release can do |
| --- | --- |
| Private | Change it. One release writes it and reads it. The host keeps and serves its bytes, and does not read them. |
| Stable | Add a field that can be absent, or a message. A reader ignores a field and a message that it does not know. Nothing is removed, and nothing gets another meaning. |
| Fixed | Nothing. |

| What | Who writes it | Who reads it | Rule |
| --- | --- | --- | --- |
| Each file of `dist/` and of `aula-mix/`. `player` of `mix.json`, which is also the value of a video in `saved.videos` of the host data. The files that the CLI keeps in `AULA_CACHE` | The CLI | The player and the CLI of the same release | Private |
| `BuildMetadata`. `files` and `starts` of `mix.json`. `version` and `aulaPlayer` of the package. The name and the file `aula` of the package of the program. `language` and `cloud` of `aula.json`. In `dist/`: the folder `aula-npm/`, and the kinds of the files of `<id>/` | The CLI | The host | Stable |
| `AULA_SERVER`, `AULA_CACHE` and `TMPDIR`. `missing.json`. The answer to `POST /speech` | The host | The CLI | Stable |
| The rest of `HostData`, and the name `aula-host.json`. `FullStart` and `LiteStart`, and the names `aula-full` and `aula-lite`. `PageMessage`. The start of a video (`?chapterNumber=&paragraph=`). The mode of the page (`aula-mode-…`). What the host serves, with the range requests. What the player needs of its page | The host | The player | Stable |
| `PlayerMessage` | The player | The page of the host | Stable |
| The settings of the viewer in the storage of the browser | A player | The player of each release on the same origin | Stable: a key keeps its form, and a new form gets a new key |
| The command lines of `aula build`, `aula narrate` and `aula mix` | The host | The CLI | Fixed |
| The stored speech and its name. The count of the paragraphs of a chapter | The CLI | The host, and the CLI and the player of each release | Fixed |

### The contract number

The number is for what the CLI and the host exchange. A host builds a repository only when the metadata has its own number.

| When | What happens to the number |
| --- | --- |
| A release follows the rules above | It stays. A host builds with each release that has its number. |
| A release must change a stable or a fixed part between the CLI and the host | It gets the next number. |

A host has one number, and no code for another one. It refuses a repository with an older number, and says to update aula in the repository.

A new number has a cost, so it is the last choice:

- The videos that a repository built before continue to play. What a player and its host exchange has no number, and its rule has no end.
- The host cannot build again a version that an older number published. If the bucket of the install is lost, **Retry** does not bring such a video back: someone publishes a new version with a newer aula.
