# Contract: build and play

The host runs the CLI that the project pins and shows the videos. This contract covers the data that the host exchanges with the CLI and the built player.

The host must support the features the video needs. For example, it must offer the requested prebuilt voices. See [ADR 61](../adr/61-the-api-can-break-a-built-video-plays.md).

The result of a build (`build.json`) has the contract number (`CONTRACT`), and a host accepts only its own number. The number is `1` until aula v1: before it, a format changes in place ([ADR 27](../adr/27-cloud-reset-before-v1.md)). [What can change](#what-can-change) has the rule from aula v1. The Rust types of [`crates/aula-contract`](../../crates/aula-contract/src/lib.rs) define the data below. Each record is [serde JSON](README.md#the-rules). The TypeScript of aula comes from them.

## Terms

| Term             | Meaning                                                                                                      | Example                                       |
| ---------------- | ------------------------------------------------------------------------------------------------------------ | --------------------------------------------- |
| The host         | The program that builds the project and shows the videos. aula-cloud is a host.                            |                                               |
| The player       | The web app in `aula-npm/` of a built site. It plays the videos.                                             |                                               |
| `<hash>`         | The name of the speech of one sentence: 64 lowercase hexadecimal characters. | `0a7f…`                                       |
| The final sound  | The voice and the music of one chapter, mixed by the build. | |
| The saved scene  | The drawing of one chapter, made by the build. The player paints each frame from it, with no engine. | |
| `<page>`         | The URL of the page of a video. It ends with `/`.                                                            | `https://videos.example.com/s/5d1c…/first-week/` |
| `<files>`        | The URL of the folder of the files of a video. It ends with `/`.                                             | `https://videos.example.com/s/5d1c…/first-week/` |
| The web app      | The pages of aula-cloud. The page of a video shows the full player in a frame.                               |                                               |
| The card         | The view of aula-cloud in a chat. It shows the lite player in a sandboxed frame.                             |                                               |
| The app origin   | The origin of the web app: `app` of [the start](#the-start-of-the-player).                                    | `https://videos.example.com`                  |

## Build

### The command

After installing the locked dependencies, the host reads `version` from `node_modules/@beff/aula-cli/package.json`. It also reads the `cloud` URL from the project's `aula.json`, with the reader of the CLI ([`AulaJson`](../../crates/aula-contract/src/aula_json.rs)). A project without `cloud` is refused before its packages are installed. The build does not use its value: the option `--cloud` takes its place, so an old commit builds after a change of the host name.

The host runs this command in the project. It is one process, with one result: it checks the videos, speaks their sentences and saves what plays them.

```sh
AULA_CACHE=<cache> TMPDIR=<temp> \
aula build-cloud <out> --speech-server <url> --language <language> --cloud <origin>
```

| Argument | Meaning |
| --- | --- |
| The current folder | The project. It has `aula.json`, `package.json` and `package-lock.json`. |
| `<out>` | A new or an empty folder outside the project. The command writes [its files](#the-files-of-a-build) there. The code of a video cannot reach it. |
| `--speech-server <url>` | The URL of [the speech server](speech-server.md). An install with none does not give it: its videos can name only the voices of aula. In aula-cloud, it is [the git + build server](speech-server.md#aula-cloud-is-a-speech-server). |
| `--language <language>` | The language of the install, as `aula.json` writes it: `en`, `pt-BR` or `es`. |
| `--cloud <origin>` | The origin of the install. The program gets each CDN file from it. |
| `AULA_CACHE` | [The asset cache](#the-asset-cache). All the builds of a host can share it. |
| `TMPDIR` | A folder of this build. The program makes its temporary folder in it. |

| Step | What it does |
| --- | --- |
| Check | It checks the videos, as `aula build` does. |
| Speak | It checks the voices, then makes each sentence that the asset cache does not have, by each prebuilt voice of its video. |
| Save | It makes the scenes, the times and the final sounds, and writes `<out>`. |

The check also refuses these, before the first sentence is spoken:

- a project in a language that is not `<language>`
- a video with no `linkId`, or with the `linkId` of another video
- an initial voice that is not a prebuilt voice

When a video names a voice that is not of aula, the command reads [the list of the speech server](speech-server.md#the-voices) one time, after the check. A prebuilt voice that is not a [cloud voice](voices.md#the-cloud-voices) stops the build before the first sentence.

| Result | Exit code | `<out>/build.json` |
| --- | --- | --- |
| The videos are saved. | `0` | `result: "built"` |
| The check found errors, or a video names a voice that is not there, or the speech server refused a sentence. The author can fix it. | `0` | `result: "failed"`, with the errors. `<out>` has no other file. |
| The speech server does not work. The person who runs the install can fix it. | `0` | `result: "stopped"`, with the errors. `<out>` has no other file. |
| The save failed, a defect of aula, or a wrong argument. | Not `0` | Do not read it. The last lines of stderr say why. |

The command writes its progress on stdout, one line at a time, while it runs. The lines are text for a person: their words can change, and the code of a video can print there too. Two lines say that a step starts: `step: speak` and `step: save`. The host uses them only to show the step and its time.

The host can kill the command at each moment. The complete sentences stay in the asset cache.

### The files of a build

| File | What it is |
| --- | --- |
| `<out>/build.json` | A [`BuildJson`](../../crates/aula-contract/src/lib.rs), serde JSON |
| `<out>/texts/<sha256>` | What one video says and shows: a `SnapshotVideo` of the same crate, serde JSON |
| `<out>/plays/<sha256>` | What plays one video: a `PlayFile` of the same crate, serde JSON |
| `<out>/files/<name>` | The files of the videos: [the times](#the-times-of-a-video), the scenes, [the final sounds](#the-file-of-a-final-sound), the pictures and the clips |

`<sha256>` is the SHA-256, in lowercase hexadecimal, of the bytes of the file. A `<name>` is the same. A clip and a picture have their extension after it, for example `<sha256>.mp4`: a file host gives the type of a file by its extension. The extension is in lowercase.

The host reads `build.json`, `texts/` and `plays/`. It reads no file of `files/`.

`build.json` with `result: "built"` has `aula`, the version of the command, the warnings, the playlists, and one `SiteVideo` for each video:

| Field of a video | Meaning |
| --- | --- |
| `id`, `linkId`, `title`, `description` | Those of its source |
| `seconds` | Its length by its first voice |
| `narrator`, `voices` | Its initial voice and its prebuilt voices |
| `picture` | The PNG file of its thumbnail, 960 × 540 pixels, for a list of videos: a name of `files/` |
| `chapters` | The id, the heading and the start of each chapter |
| `text` | The name of its file in `texts/`. When two builds have the same name, the video did not change. |
| `play` | The name of its file in `plays/` |

A `PlayFile` has these fields:

| Field | Meaning | What the host does |
| --- | --- | --- |
| `starts` | For each prebuilt voice: the start of each chapter and of each paragraph, and the length of the video, in seconds | It shows these times around the player. |
| `player` | What the player of this build reads of the video before it loads a file: its id, title, language and voices, and the names of its times and of its thumbnail | It gives it back in [the start](#the-start-of-the-player), with no change. It reads nothing of it. |
| `files` | The size and the type of each file of the video, by its name | It keeps each file by its name. For a person with no sign-in, the key of the video opens only these names. |

The host refuses a result with another contract or another version of aula than the installed one, a `built` result with no video, and another result with no error. It makes the hash of each file that it stores, and refuses a file with another name.

The errors and the warnings have one type, `Finding`. It has the video, the chapter, the message, the fix, the rule, and the file with its line. The CLI writes each field that it knows. `file` is a path from the root of the project.

A project chooses the bytes of its clips, so the host gives a `Content-Type` only by the extension. aula-cloud refuses a build with a file that is not an MP4, WebM, WAV or MP3 clip, or a PNG, JPEG or SVG picture ([ADR 25](../adr/25-cloud-visibility.md#one-origin)). A file with no extension has `application/octet-stream`: only the player reads it. aula-cloud also refuses a build whose clips and pictures with an extension have more than 500 MB.

In the text of a video, its `head` and the `fingerprint` of each chapter change when the video changes: what it shows, what it says, its captions, its notice and its music. Two builds with the same version of aula, the same `head` and the same list of fingerprints give the same MP4 for the narrator of the theme.

A paragraph of a chapter is the `say` items after one `paragraph` item of its text, with one space between their texts. A paragraph with no text does not count. The CLI, the player and the host count the paragraphs in this way, and the starts, the messages and the comments have these numbers. So the count never changes.

### The program

aula is a native program. The version of aula that the project installed fixes the program, and npm has it in one package for each system:

| Package | System |
| --- | --- |
| `@beff/aula-cli-linux-x64` | Linux, x64 |
| `@beff/aula-cli-linux-arm64` | Linux, arm64 |
| `@beff/aula-cli-darwin-arm64` | macOS, Apple silicon |

Each package has the version of `@beff/aula-cli`, which has the three packages as optional dependencies. The program is the file `aula` of the package. It starts `typescript/tsc` of the package, the native TypeScript, so the host keeps the folder `typescript` next to `aula`. The folder `licenses` has the licenses of both.

The host gets the package of its own system [from npm](#a-package-from-npm), one time for each version. It never takes the program from `node_modules` of the project: other people wrote that lock file.

#### A package from npm

The host gets the program in this way:

1. `version` of `node_modules/@beff/aula-cli/package.json` is the version. The host refuses a version that is not exactly `x.y.z`, with an optional prerelease (`x.y.z-<prerelease>`).
2. `https://registry.npmjs.org/<package>/<version>` gives the `package.json` of the package, the URL of the archive in `dist.tarball` and its hash in `dist.integrity`.
3. The host downloads the archive and checks its [integrity](https://www.w3.org/TR/SRI/).

A build fails when npm does not have the version, or when the archive has another hash.

#### The sandbox

The code of the videos comes from other people. So `aula build-cloud` always runs in [the sandbox](../../packages/aula-method/reference/cli.md#the-level-sandbox). The code reads only the project, a new temporary folder and the folder `cdn/` of the asset cache. It sends requests only to `<origin>`. It cannot read the options of the command, and it cannot reach the speech server or the speech ([ADR 45](../adr/45-files-of-the-cli-and-the-cloud.md)). Two builds share no process ([ADR 67](../adr/67-one-aula-process-stays-open.md)).

| Limit | Value |
| --- | --- |
| The memory of the process | 4 GB |
| The time of the check | 15 minutes |
| The time of the save | 15 minutes |

The program ends a run that goes over a limit, with an error and an exit code that is not `0`. The speech has no limit of its own: the host has a limit for the whole build. aula-cloud gives a build 60 minutes.

`aula player` and `aula export-cloud` run no code of a video. They do not take the options of the sandbox.

### The asset cache

The program keeps its own files in the folder `AULA_CACHE`:

| Folder | What it has |
| --- | --- |
| `cdn/` | The CDN files, each after a check of its hash |
| `aula-speech/` | [The speech](#the-speech) of each sentence |
| `aula-times/` | The word times that a voice predicts for a sentence |

The host keeps the folder between the builds, and changes nothing in it. Several builds can use it at the same time. When it is lost, the next build makes its files again.

### The speech

The command makes one speech for each sentence and each prebuilt voice of its video. The file `aula-speech/<hash>` has it. A file is written under another name and then gets its own name, so a file with the name `<hash>` is complete. The first one stays.

The hash is the SHA-256, in lowercase hexadecimal, of the serde JSON of a [`SpeechKey`](../../crates/aula-contract/src/lib.rs). The bytes are important here: the fields are in the order of the type, with no space between them. This is also the canonical JSON of [RFC 8785](https://www.rfc-editor.org/rfc/rfc8785). For example:

```text
{"language":"en","sentence":{"plain":"A bank owes deposits.","words":["A","bank","owes","deposits."]},"version":"11","voice":"aula/george"}
f14edf2294599658bf0e35cc995182994c7e41c1bbc0caf033fb150f2e92b5b5
```

`version` is the version of the voice. For a voice of aula, the program has it. For each other voice, [the list of the speech server](speech-server.md#the-voices) has it.

The hash has no pause, position, setting or version of aula ([ADR 59](../adr/59-speech-is-one-sentence.md)).

The length of a cue with a voice is the sum of the lengths of its speeches, and `gap` between each two of them.

A speech has these bytes:

| Bytes | What they are |
| --- | --- |
| 8 | `aulaspk1` |
| 4 | The length of the clock in bytes, little-endian |
| The clock | A [`SpeechClock`](../../crates/aula-contract/src/lib.rs), serde JSON. The samples are 24,000 a second |
| The rest | The samples, mono, as signed 16-bit PCM, little-endian. A sample from -1 to 1 is multiplied by 32,767 and rounded. A reader divides by 32,767 |

### Who speaks a sentence

| Voice | What the command does |
| --- | --- |
| The voice of aula | It speaks the sentence itself. |
| Each other voice | It asks [the speech server](speech-server.md) for the sound, and adds the word times. |

### The saved video

`player` names the times of a video and the scene of its thumbnail. The times name each other file. The player computes no name.

#### The times of a video

A [`VideoTimes`](../../crates/aula-contract/src/lib.rs), serde JSON, has each chapter of the video in order. The first one is the title card. The build computes each time, and a player only reads it. For each chapter it gives:

| What | Meaning |
| --- | --- |
| `title`, `width`, `height`, `background` | What the player shows before the scene is there |
| `samples` | The length of the chapter, in samples |
| `sound`, `kind: "saved"` | `file`, the name of its final sound, and `tail`, the samples of the music that goes on into the next chapter |
| `sound`, `kind: "spoken"` | [What the voice of the browser says](#the-speech-of-the-browser), and where |
| `scene` | The name and the size of its scene, and of each picture in it |
| `cues`, `clips`, `captions` | The start and the end of each one, in samples from the start of the video. A clip also has the name of its file (`file`), the name of the picture of its sound (`image`), and its path in the project for a message (`path`) |
| `cardSeconds` | The second of the scene that the slide of the chapter shows |
| `paragraphs` | For the article and the slides: the text of each paragraph, its times in the scene (in seconds) and the text of its picture |
| `slideTexts` | The scene with the texts of the slides of the chapter |

It also has the language, the notice, the music that the browser plays (`music`: only with the sound `spoken`), the captions of the theme, the outlines of the letters and the Markdown of the article.

The times, a saved scene and a final sound are only for the player of their own build. Their form can change in each version of aula. A host does not read them.

#### The speech of the browser

A plain `aula build` puts no sound in the site. It speaks each sentence to measure it, and saves what the voice of the browser says, with the length of each sentence. The page speaks each sentence to that length, and mixes the music as the build does for a final sound. So a chapter with the sound `spoken` has `lights` and its cues. `lights` gives the start and the end of each time that the camera has a light, in samples from the start of the chapter: the music is quieter there.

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

The encoder uses no vector instructions of the processor. So the same samples give the same bytes, and the same name, on each computer.

#### In a site of `aula build`

`aula build <out> --prebuilt` makes the speech for its own site, with no host ([ADR 63](../adr/63-aula-build-and-aula-cloud-share-each-step.md)). It has the same steps as `aula build-cloud`:

| What | Where |
| --- | --- |
| The sentences to speak | The same list: each sentence by each prebuilt voice of its video, one time for each hash. |
| The voices | The computer speaks each one, so each must be a [live voice](voices.md#who-speaks-a-voice). |
| The speech that the command keeps | The folder `aula-speech/` of its asset cache. The next build speaks only the new sentences. |
| The saved scenes, the clips, the final sounds and the times of each video | `aula-mix/<name>`, as [`aula build-cloud`](#the-files-of-a-build) makes them. The site has no speech of a sentence. |
| The thumbnail of each video | `thumbnail` of the video in the site list: the path of its PNG file, from the root of the site. The pages of the lists show it. |
| What the player reads of each video | `videos` of the data of each page: the same `player` as in [the start](#the-start-of-the-player), for each video of the site. `files` is `aula-mix/`, relative to the root of the site. |

The web host of the site must answer [range requests](#range-requests).

A plain `aula build <out>` writes the same files, but no final sound: the times have [the speech of the browser](#the-speech-of-the-browser), by the live voice of the language. The data of each page also has `live`, the weight file of that voice.

### The player of a version

The version of aula fixes its player, and the program of the version has it. The host runs this command one time for each version:

```sh
aula player <folder>
```

`<folder>` is a new or an empty folder. The command writes the files of the player there, and then `player.json`, a [`PlayerList`](../../crates/aula-contract/src/lib.rs), serde JSON: the paths of all the files, of the page of the full player and of the page of the lite player. It needs no project, and it runs no code of a video. So the code of a project cannot change the player.

The folder has no file that makes speech in the browser: each page of a host is [prebuilt](#play).

### The MP4 file of a video

This command makes the MP4 file of one video from its saved files:

```sh
aula export-cloud <video> <file.mp4>
```

`<video>` is a folder that the host makes. It has each file of `files` of the [`PlayFile`](#the-files-of-a-build) of the video, with its name, and one more file:

| File | What it has |
| --- | --- |
| `video.json` | `player` of the `PlayFile`, as the CLI wrote it |

The files are private to the version of aula, so the host runs the program of the version that built the video.

| Option | Values | Default |
| --- | --- | --- |
| `--narrator` | The id of one of the prebuilt voices of the video | The narrator of the video |
| `--resolution` | The height in pixels: `720` or `1080`. The width is the height × 16 / 9. | `1080` |
| `--fps` | `30` or `60` frames each second | `60` |
| `--captions` | `track`: a subtitle track. `picture`: in the picture. `off`: none. | `track` |

- The picture comes from the saved scenes, and the sound from the final sounds. The command loads no project, runs no code of a video, makes no speech and uses no network. It reads no asset cache.
- It draws and encodes the file with the code of `aula export`. With the same options and the same voice, the frames are the same. The sound is that of the site, which is Opus.
- It needs `ffmpeg` on the `PATH`, with the encoders `libx264` and `aac`.
- It keeps its work files in a folder of `TMPDIR`, and removes the folder at its end. A signal that kills the command leaves the folder and can leave its `ffmpeg` processes. So the host stops the process group and removes `TMPDIR`.
- The exit code is `0` when the file is complete. With another exit code, the host ignores the file, and the error is on stderr.

It writes its progress on stdout, one line at a time. During the drawing, a line comes at most each 5 seconds:

```text
reading the saved files
drew 7200/18000 frames
drew 18000/18000 frames
writing the MP4 file
/work/out/video.mp4: 5 min 7 s, voice aula/george
```

The line `drew <n>/<count> frames` has a fixed form: a host can show it as a percentage. The other lines are text for a person.

## Play

Each page plays [saved files](#the-times-of-a-video): the pages of a host, and those of a static site. The page has the data `player` of the video, so the first request of the player is for the times of the video by the chosen voice. Then it loads the scenes in parts. The URL of each file is the folder `files`, then the name. It paints each frame from the saved scenes: it loads no engine, no MathJax and no code of the video. The times give the length of the video, so the seek bar is correct before any sound is there.

The sound of the site is [dynamic or prebuilt](../adr/64-a-player-is-dynamic-or-prebuilt.md):

| | Dynamic | Prebuilt |
| --- | --- | --- |
| The data of the page | `live` has the weight file of the voice | No `live` |
| The sound of a chapter | `spoken`: the browser speaks and mixes | `saved`: the final sound, in a file |
| The voices | The live voice of the language | The `voices` of the video. The player starts with its `narrator` |
| The settings | A mix of the music. No **Narrator** row | No mix. A **Narrator** row for more than one voice |

The name and the description of each voice are in `player`. See the [player guide](../../packages/aula-player/README.md) for standalone playback.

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
| `<page>`, `<page>article/` and `<page>slides/`            | The page of the video, with the full player. The host [writes it](#the-start-of-the-player).                     |
| `<files><name>`                                           | One saved scene, one picture, one clip, one final sound, or [the times](#the-times-of-a-video) by one voice.      |

The folder has only the files of its video, so the URL of a file says which video it is of. The host can then ask for each file if this person can watch this video.

#### Range requests

A prebuilt player loads a final sound in parts of at most 10 seconds ([ADR 06](../adr/06-player-buffer.md#a-prebuilt-sound)). So a host of a prebuilt site, also a static one, must answer a range request for a final sound:

| | |
| --- | --- |
| The request | `Range: bytes=<first>-<last>` |
| The answer | `206`, with exactly these bytes |
| For the lite player | The host also answers the `OPTIONS` request of the browser: `Access-Control-Allow-Origin: *` and `Access-Control-Allow-Headers: range` |

With another answer, also `200` with the full file, the player shows an error that says so.

The player loads each other file in one request, with no range. The answer is `200`.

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
| Full | Its page, `full` of [the player](#the-player-of-a-version) | The host puts a `<base>` with the folder of the player, then [the start](#the-start-of-the-player), first in the head. |
| Lite | Its page, `lite` of [the player](#the-player-of-a-version) | The host puts [the start](#the-start-of-the-player) first in the head. Each `src` and `href` is relative to the URL of the page: the card makes them absolute, and the [embed page](public-urls.md#the-player-in-a-page-of-another-site) has a `<base>`. |
| Lite | Its frame | In the card, `sandbox="allow-scripts"` on a `blob:` document. The embed page has [its sandbox in a header](public-urls.md#the-player-in-a-page-of-another-site). |
| Lite | The files of the video and of the player | `Access-Control-Allow-Origin: *`: the origin of the frame is opaque |

The page of each player has the start tag `<head>` exactly, with no attribute: the host writes its elements after this text.

The page needs no special header.

### The start of the player

The host gives each player a [`Start`](../../crates/aula-contract/src/lib.rs), serde JSON, in `<script id="aula-start" type="application/json">` of its page. It has all that the player needs to start: the player asks the host for no list. For example:

```json
{
  "app": "https://videos.example.com",
  "files": "https://videos.example.com/s/5d1c…/first-week/",
  "player": { "id": "first-week", "title": "The first week", "…": "…" }
}
```

| Field | Meaning |
| --- | --- |
| `app` | The app origin |
| `files` | `<files>`: the URL of a file of the video is this text, then its name |
| `player` | `player` of the [`PlayFile`](#the-files-of-a-build) of the video, as the CLI wrote it |
| `comment` | `true`: the page takes a comment. Only the lite player reads it. |
| `fills` | `true`: the player fills its frame. Only the lite player reads it. |

The full player reads the view (the video, its article or its slides) from the URL of its page.

A page of a static site has the same `player` for each video of the site, in the data of the page.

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

A player shows the comment button only when the video has a paragraph. The full player also needs the message `aula-takes-comment`, and the lite player needs `comment` in [the start](#the-start-of-the-player). With no `comment`, the lite player also does not send `aula-paused` and `aula-narrator`. The end of the video is not a pause.

The embed page has no `comment`, and the page around the player needs no message.

The lite player sends no message when its entry script is the file that is missing.

#### What the receiver checks

The receiver ignores a message that fails one of these checks:

| Check          | The web app                            | The card                                                                                                   | The full player                       |
| -------------- | -------------------------------------- | ---------------------------------------------------------------------------------------------------------- | ------------------------------------- |
| `event.source` | The window of the frame of the player. | The window of the frame of the player that it shows now. It never reads such a message as one of the chat. | Its parent window.                    |
| `event.origin` | The origin of the URL of that frame.   | No check: the origin of the frame is opaque.                                                               | The `app` of [the start](#the-start-of-the-player). |
| `event.data`   | A `PlayerMessage`. | The same.                                                                                                  | A `PageMessage`.  |

#### What the receiver does

| Message                          | The web app                                                                                                                      | The card                                                                                                                                                                                                 |
| -------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `aula-file-missing`              | It asks the host if the web app has a new version.                                                                               | It calls the tool `watch` again and makes a new frame, one time for each card that opens. The second time, or when `watch` fails, it removes the frame and shows the error. The button of the card stays. |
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

An install has programs of different versions of aula. The host is the newest: a project never uses an aula newer than its install. A project pins its aula: the host builds it with that CLI, and each built video plays with the player of its build ([ADR 61](../adr/61-the-api-can-break-a-built-video-plays.md)). So from aula v1, each part has one of three rules.

| Rule | What a release can do |
| --- | --- |
| Private | Change it. One release writes it and reads it. The host keeps and serves its bytes, and does not read them. |
| Stable | Add a field that can be absent, or a message. A reader ignores a field and a message that it does not know. Nothing is removed, and nothing gets another meaning. |
| Fixed | Nothing. |

| What | Who writes it | Who reads it | Rule |
| --- | --- | --- | --- |
| Each file of `<out>/files/`. `player` of a `PlayFile`, which is also `player` of the start. The files that the CLI keeps in `AULA_CACHE` | The CLI | The player and the CLI of the same release | Private |
| `build.json`. The files of `texts/`. `starts` and `files` of a `PlayFile`. `version` of the package. `player.json`. The name and the file `aula` of the package of the program. `cloud` of `aula.json` | The CLI | The host | Stable |
| `AULA_CACHE` and `TMPDIR`. The answer to `POST /speech` | The host | The CLI | Stable |
| The rest of `Start`, and the name `aula-start`. `PageMessage`. The start of a video (`?chapterNumber=&paragraph=`). The mode of the page (`aula-mode-…`). What the host serves, with the range requests. What the player needs of its page | The host | The player | Stable |
| `PlayerMessage` | The player | The page of the host | Stable |
| The settings of the viewer in the storage of the browser | A player | The player of each release on the same origin | Stable: a key keeps its form, and a new form gets a new key |
| The command lines of `aula build-cloud`, `aula player` and `aula export-cloud` | The host | The CLI | Fixed |
| `video.json` of `aula export-cloud`. The folder has it with the files of `files` of the `PlayFile` | The host, with `player` of the `PlayFile` | The CLI of the same release | Stable |
| The line `drew <n>/<count> frames` of `aula export-cloud` | The CLI | The host | Stable |
| The stored speech and its name | The CLI | The CLI of each release | Fixed |
| The count of the paragraphs of a chapter | The CLI | The host, and the CLI and the player of each release | Fixed |

### The contract number

The number is for what the CLI and the host exchange. A host builds a project only when `build.json` has its own number.

| When | What happens to the number |
| --- | --- |
| A release follows the rules above | It stays. A host builds with each release that has its number. |
| A release must change a stable or a fixed part between the CLI and the host | It gets the next number. |

A host has one number, and no code for another one. It refuses a project with an older number, and says to update aula in the project.

A new number has a cost, so it is the last choice:

- The videos that a project built before continue to play. What a player and its host exchange has no number, and its rule has no end.
- The host cannot build again a version that an older number published. If the bucket of the install is lost, **Retry** does not bring such a video back: someone publishes a new version with a newer aula.
