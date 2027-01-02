# Contract: build and play

What a host and aula give each other. A host is a program that builds a project and shows its videos, such as aula-cloud. A file host with a site of `aula build` needs only [the range requests](#range-requests).

- Each record is [serde JSON](README.md#the-rules). [`crates/aula-contract`](../../crates/aula-contract/src/lib.rs) has the types, with the meaning of each field.
- **A host reads only what is on this page.** aula has more files, for its own player and its own commands. A host keeps and serves their bytes ([ADR 61](../adr/61-the-api-can-break-a-built-video-plays.md)).

## Terms

| Term | Meaning | Example |
| --- | --- | --- |
| The player | The web page that plays a video. The program of each version of aula has its own. | |
| The full player | The player with every feature, in a page of the web app | |
| The lite player | The player of one video, in a card or in a page of another site | |
| The web app | The pages of aula-cloud. The page of a video shows the full player in a frame. | |
| The card | The view of aula-cloud in a chat. It shows the lite player in a sandboxed frame. | |
| The app origin | The origin of the web app | `https://videos.example.com` |
| `<page>` | The URL of the page of a video. It ends with `/`. | `https://videos.example.com/acme/s/5d1c…/first-week/` |
| `<files>` | The URL of the folder of the files of a video. It ends with `/`. | `https://videos.example.com/acme/s/5d1c…/first-week/` |

## Build

### The command

The host installs the locked packages, and runs this command in the project. One process checks the videos, speaks their sentences and saves what plays them.

```sh
AULA_CACHE=<cache> HOME=<temp> TMPDIR=<temp> \
aula build-cloud <out> --speech-server <url> --cloud <origin>
```

| Argument | Meaning |
| --- | --- |
| The current folder | The project. It has `aula.json`, `package.json` and `package-lock.json`. `language` of `aula.json` is the language of its videos. |
| `<out>` | A new or an empty folder outside the project. The command writes [its files](#the-files-of-a-build) there. |
| `--speech-server <url>` | The URL of [the speech server](speech-server.md). An install with none does not give it: its videos can name only the voices of aula. In aula-cloud, it is [the git + build server](speech-server.md#aula-cloud-is-a-speech-server), also when the install has more than one speech server. |
| `--cloud <origin>` | The origin of the install. The program gets each [CDN file](cdn.md) from it. It takes the place of the `cloud` of `aula.json`, so an old commit builds after a change of the host name. |
| `AULA_CACHE` | [The asset cache](#the-asset-cache) |
| `TMPDIR` | A folder of this build, for the temporary files |
| `HOME` | The same folder. The host writes `.config/aula/config.jsonc` in it, with `limits.speechRequestsAtOnce` and `limits.maxMemoryGigabytes` of [its own config](../cloud/install.md#the-config-files). |

The command does this work at the same time. The speech [does not wait for the checks](../adr/79-speech-never-waits-for-the-checks.md):

| Work | What it does |
| --- | --- |
| Check | It checks the videos, as `aula build` does. |
| Speak | It makes each sentence that the asset cache does not have, by each prebuilt voice of its video. |
| Save | It writes the files that play the videos. |

These stop the build before the first sentence is spoken:

- a prebuilt voice that is not a [cloud voice](voices.md#the-cloud-voices)
- a prebuilt voice that does not speak the language of the project

These are errors of the check:

- a video with no `linkId`, or with the `linkId` of another video
- an initial voice that is not a prebuilt voice

| Result | Exit code | `<out>/build.json` |
| --- | --- | --- |
| The videos are saved. | `0` | `result: "built"` |
| The author can fix it: the check found errors, a voice is not there or speaks another language, or the speech server refused a sentence. | `0` | `result: "failed"`, with the errors |
| The person who runs the install can fix it: the speech server does not work. | `0` | `result: "stopped"`, with the errors |
| The save failed, a defect of aula, or a wrong argument | Not `0` | Do not read it. The last lines of stderr say why. |

**The output.** The command writes its progress on stdout, one line at a time. The lines are text for a person, and the code of a video can print there too.

**A stop.** The host can kill the command at each moment. The complete sentences stay in the asset cache.

### The files of a build

| File | What it is | Who reads it |
| --- | --- | --- |
| `<out>/build.json` | A `BuildJson` | The host |
| `<out>/texts/<sha256>` | A `SnapshotVideo`: what one video says and shows | The host |
| `<out>/plays/<sha256>` | A `PlayFile`: what plays one video | The host |
| `<out>/files/<name>` | A file of a video | Only the player and the program of the same version |

`<sha256>` is the SHA-256 of the bytes of the file, in lowercase hexadecimal. A `<name>` is the same. A clip, the picture of a sound and the thumbnail have their extension after it, for example `<sha256>.mp4`. Each other file has none.

With a result that is not `built`, `<out>` has only `build.json`.

`build.json` names the text file and the play file of each video. **When the text file has the same name in two builds, the video did not change.** Another voice or another version of aula changes only the play file.

`files` of a video in `build.json` has the files of the project that the video reaches through its imports, and `package.json` and `package-lock.json`. The host uses it to [add a new version to a draft](../adr/81-a-merge-keeps-each-video-as-it-was.md).

| Field of a `PlayFile` | What the host does with it |
| --- | --- |
| `starts` | It shows the start of each chapter and of each paragraph by each prebuilt voice. |
| `player` | It gives it to the player in [the start](#the-start-of-the-player), and to [`aula export-cloud`](#the-mp4-file-of-a-video). It changes and reads nothing of it. It has the facts of each voice that made the sounds, with [its version](voices.md#terms). |
| `files` | It keeps each file by its name, and serves it with its type. The video has no other file. |

The host refuses a build with one of these:

- another contract number, or another version of aula than the installed one
- the result `built` with no video, or another result with no error
- a file whose name is not the hash of its bytes
- a file whose type is not that of its extension. The types are PNG, JPEG, SVG, MP4, WebM, WAV and MP3, and `application/octet-stream` with no extension. A project chooses the bytes of its clips, so a browser must run none of them ([ADR 25](../adr/25-cloud-visibility.md#one-origin)).

**The same MP4 file.** Two builds of one version of aula give the same MP4 file for the narrator of the theme when `head` and the `fingerprint` of each chapter are the same in their text files.

**The number of a paragraph.** A paragraph of a chapter is the `say` items after one `paragraph` item of its text file, with one space between their texts. A paragraph with no text does not count. The starts, the messages and the issues have these numbers, so the count never changes.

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

The code of the videos comes from other people. So `aula build-cloud` always runs in [the sandbox](../adr/45-files-of-the-cli-and-the-cloud.md): the code sends requests only to `<origin>`, and it cannot reach `<out>`, the speech or the speech server.

| Limit | Value |
| --- | --- |
| The memory of the process | [`limits.maxMemoryGigabytes`](../../packages/aula-method/reference/cli.md#the-settings-of-the-computer) of the settings file in `HOME` |
| The time of the command | 60 minutes |

The program ends a run that goes over a limit, with an exit code that is not `0`. aula-cloud also gives a whole build 60 minutes.

### The asset cache

`AULA_CACHE` is a folder of the host for the files that the program keeps: the CDN files, the speech, the times of the words, the checks, the drawings and the final sounds of the chapters, and the parts of the MP4 files. The host keeps it between the builds, and reads none of these files. It can remove a file that nobody used in the last 2 days: aula-cloud [removes the old results](stored-data.md#the-size-of-the-asset-cache). Several builds can use it at the same time: each CDN file is downloaded one time, each sentence and each drawing is made one time, and the other builds wait for it. For this, the file system of the folder must have locks (`flock`). When it is lost, the next build makes its files again.

aula-cloud also keeps the npm packages of the projects there, in `aula-packages/`. It installs them before it starts the program, and the program never uses this folder. Each file is the archive of one package, as npm gives it. Its name is the SHA-256 of two values of `package-lock.json`, `resolved` and `integrity`, so another version of a package is another file.

### The player of a version

The host runs this command one time for each version of aula:

```sh
aula player <folder>
```

`<folder>` is a new or an empty folder. The command writes the files of the player, and then `player.json`, a `PlayerList`: the path of each file, of the page of the full player and of the page of the lite player. It needs no project and runs no code of a video, so a project cannot change the player.

### The MP4 file of a video

```sh
aula export-cloud <video> <file.mp4>
```

The host runs the program of the version that built the video. `<video>` is a folder that the host makes:

| File | What it has |
| --- | --- |
| `<name>` | Each file of `files` of the [`PlayFile`](#the-files-of-a-build), with its name |
| `video.json` | `player` of the `PlayFile` |

| Option | Values | Default |
| --- | --- | --- |
| `--narrator` | One of the prebuilt voices of the video | The narrator of the video |
| `--resolution` | The height in pixels: `720`, `1080`, `1440` or `2160` | `1080` |
| `--fps` | `30` or `60` frames each second | `60` |
| `--captions` | `track`: a caption track. `picture`: in the picture. `srt`: an SRT file next to the MP4 file. `off`: none. | `track` |

- The command needs `ffmpeg` on the `PATH`, with the encoders `libx264` and `aac`. `ffmpeg` reads only files, and a clip only as MP4, WebM, WAV or MP3. It needs no project and no network.
- It keeps the video of each chapter and the sound of the file in [the asset cache](#the-asset-cache). The next export of the same video makes only the parts that changed, and `ffmpeg` copies the others.
- The exit code is `0` when the file is complete. With another exit code, the host ignores the file, and the error is on stderr.
- It keeps its work files in `TMPDIR`. A signal that kills it can leave them and its `ffmpeg` processes. So the host stops the process group and removes `TMPDIR`.
- Its progress is on stdout. The line `drew <n>/<count> frames` has a fixed form, and comes at most each 5 seconds. The other lines are text for a person.

## Play

The page of a video on a host is always [prebuilt](../adr/64-a-player-is-dynamic-or-prebuilt.md): the player loads the saved files, and never speaks.

### What the host serves

| URL | What it gives |
| --- | --- |
| `<page>`, `<page>article/` and `<page>slides/` | [The page](#what-the-player-needs-of-its-page) of the video, with the full player |
| `<files><name>` | A file of `files` of the [`PlayFile`](#the-files-of-a-build) of this video |

The folder has only the files of its video. So the host can ask for each file if this person can watch this video.

The player loads a file in one request, and the answer is `200`. A final sound is different:

#### Range requests

A prebuilt player loads [a final sound](../adr/06-player-buffer.md#a-prebuilt-sound) in parts. So each host of a prebuilt page, also a file host with a site of `aula build --prebuilt`, must answer a range request:

| | |
| --- | --- |
| The request | `Range: bytes=<first>-<last>` |
| The answer | `206`, with exactly these bytes |
| For the lite player | The host also answers the `OPTIONS` request of the browser: `Access-Control-Allow-Origin: *` and `Access-Control-Allow-Headers: range` |

With another answer, also `200` with the full file, the player shows an error that says so.

### What the player needs of its page

`player.json` names the page of each player. The page has the start tag `<head>` with no attribute. The host writes these elements directly after it:

| Element | Page |
| --- | --- |
| `<base>` with the URL of the folder of the player | The full player, and the lite player in the [embed page](public-urls.md#the-player-in-a-page-of-another-site). The card has none: it makes each `src` and `href` of the page absolute. |
| [The start](#the-start-of-the-player) | Each page |
| A `<script>` with `STARTED_SCRIPT`: it sends [`aula-started`](#the-messages-of-a-player-in-a-frame) | Each page |

The loading screen of a page has one empty `<div class="splash-still"></div>`. The host puts an `<img>` in it, with the picture of the video and its title as the text. The player fades it out over its first picture. The host puts none in the page of the article or of the slides.

| Player | Its frame | Its files |
| --- | --- | --- |
| Full | `allow="autoplay *; fullscreen *; screen-wake-lock *"` | |
| Lite | In the card, `sandbox="allow-scripts"` on a `srcdoc` document. The embed page has [its sandbox in a header](public-urls.md#the-player-in-a-page-of-another-site). | Those of the video and of the player have `Access-Control-Allow-Origin: *`: the origin of the frame is opaque. |

### The start of the player

The host puts a `Start` in `<script id="aula-start" type="application/json">` of the page. The player asks the host for no list: its first request is for a file of the video.

```json
{
  "app": "https://videos.example.com",
  "files": "https://videos.example.com/acme/s/5d1c…/first-week/",
  "language": "en",
  "player": { "localId": "first-week", "title": "The first week", "…": "…" }
}
```

| Field | Meaning |
| --- | --- |
| `app` | The app origin |
| `files` | `<files>` |
| `language` | `en`, `pt-BR` or `es`: the language of the controls. It is that of the person who is signed in, or the first language of the browser when nobody is. The text, the captions and the voice of the video keep the language of the video. |
| `player` | `player` of the [`PlayFile`](#the-files-of-a-build) of the video |
| `takes` | What a person can write on the video: `issue` or `comment`. Only the lite player reads it. |
| `fills` | `true`: the player fills its frame. Only the lite player reads it. |
| `page` | The URL of the page of the full video. The aula button of the lite player opens it in a new tab. The [embed page](public-urls.md#the-player-in-a-page-of-another-site) has it, and a card does not. |
| `chapters` | The id of each chapter of the video, in order: the first one is chapter 1. Only the lite player reads it. The [embed page](public-urls.md#the-chapter-of-the-player) has it, and a card does not. |

The full player reads the view (the video, its article or its slides) from the URL of its page.

The host also gives the `Start` of the full player as a JSON file: `start.json` in the folder of the page of the video, for example `https://videos.example.com/acme/s/5d1c…/first-week/start.json`. The player reads this file to open [another video of the playlist](#another-video-in-the-open-player).

### The start of a video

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

The lite player with `chapters` in its start reads a start from the URL of its page too:

| Query | Where the lite player starts |
| --- | --- |
| `?chapter=loans` | At the start of the chapter with this id |
| `?chapterNumber=3` | At the start of chapter 3. With 0, at the intro |

- It reads no `paragraph`. With `chapter`, it does not read `chapterNumber`.
- The video is paused, and the player shows the picture of the video.
- A chapter that the video does not have gives no start.

### The messages of a player in a frame

A player in a frame and the page that shows it send messages with `postMessage` ([ADR 53](../adr/53-the-player-plays-the-web-app-does-the-rest.md)). A message of a player, or of the script of the host in its page, is a `PlayerMessage`, and a message to a player is a `PageMessage`: the JavaScript object of the serde JSON, not its text. No sender waits for an answer.

| Message | From | To | It says |
| --- | --- | --- | --- |
| `aula-started` | [The script of the host](#what-the-player-needs-of-its-page) in the page of each player | The page around it | The page of the player runs: the browser did not refuse the frame. It is the first message, before the player loads a script or the video. |
| `aula-file-missing` | Each player | Its page | A file did not load. The player shows its error by itself. |
| `aula-write` | Each player | Its page | A person pressed the write button at this paragraph. The player stopped and left full screen. |
| `aula-narrator` | Each player | Its page | The player has this voice now. |
| `aula-view` | The full player | The web app | The player shows this view now: `video`, `article`, `slides` or `markdown`. It says it when it opens, and at each change. |
| `aula-video` | The full player | The web app | A person opened [another video](#another-video-in-the-open-player) of the playlist: the player shows it now. `localId` is its id. |
| `aula-paused` | The lite player | The card | The video paused at this paragraph. The end of the video is not a pause. |
| `aula-open` | The lite player | The card | A person pressed the aula button. The card opens the page of the video, as its own button does. The message has no URL. |
| `aula-go` | The web app | The full player | Move to the start of this paragraph. The player does not start and does not stop. It ignores a paragraph that it does not have. |
| `aula-chapter` | The page of another site | The lite player of the embed page | Move to the start of this chapter: `chapter` is its id, or `chapterNumber` is its number, and 0 is the intro. With the two, the player reads only `chapter`. The player does not start and does not stop. It ignores a chapter that it does not have. Before it has its video, it keeps the last message. |
| `aula-mode` | The web app | The full player | The page is in light or dark mode. |
| `aula-takes` | The web app | The full player | What a person can write on the video: an `issue` or a `comment`. The web app sends it when the frame loads, and after `aula-video`. |
| `aula-playlist` | The web app | The full player | [The playlist of the video](#the-playlist-of-a-video). The web app sends it when the frame loads, and after `aula-video`. |

- **The write button** shows only when the video has a paragraph and a person can write on it: the message `aula-takes` for the full player, and `takes` of [the start](#the-start-of-the-player) for the lite player. Its name is **New issue** on a published video, and **Comment** on a draft.
- **Only the text scrolls in the Article and the Markdown.** The page then gives the frame all its height below the top bar, and hides what is below the frame. In the other views, the start of that is in the window.
- **A frame that shows nothing.** A browser that refuses a frame shows an empty box, and not each browser tells the page. So the web app and the card show an error when `aula-started` does not come in 10 seconds. The frame stays below the error, and the player takes its place when the message comes later.
- With no `takes`, the lite player sends only `aula-file-missing`, and `aula-open` in a card. It sends nothing when its entry script is the missing file.
- With no `chapters` in its start, the lite player listens to no message.
- With no `aula-playlist`, the player shows no other video: no list, and nothing at the end of the video. The lite player gets no such message.
- **A message has the paragraph and no time** ([ADR 57](../adr/57-a-link-has-a-paragraph-not-a-time.md)). The page knows the times from `starts` and the last `aula-narrator`.

| Sender | The target origin | What the receiver checks |
| --- | --- | --- |
| The full player | The app origin | `event.source` is the window of the frame, and `event.origin` is the origin of its URL. |
| The script of the host | `*`: the message has no secret. | The same as for a message of that player. |
| The lite player | `*`: the player cannot know the origin of the card. The message has no secret. | `event.source` is the window of the frame that the card shows now. The origin is opaque. |
| The page of another site | `*`: the origin of the embed page is opaque. | `event.source` is the parent window. The origin can be any: each site can show the page, and the message has no secret. |
| The web app | The origin of the URL of the frame | `event.source` is the parent window, and `event.origin` is `app` of the start. |

The receiver ignores a message that fails a check, and a message that it does not know. The page also ignores a paragraph that its own list does not have.

### The playlist of a video

A `VideoPlaylist` has the other videos that the player shows and opens. The site of `aula build` and aula-cloud have the same rule: it is the first playlist that has the video.

| Field | Value |
| --- | --- |
| `title` | The title of the playlist |
| `videos` | Each video of the playlist, in order, also the video of the player. Each one is a `ListedVideo`. |
| `after` | [What comes after the video](#what-comes-after-a-video) |

A `ListedVideo` has only what a list shows. A page with 100 videos then stays small, and the server reads the `PlayFile` of no other video.

| Field | Value |
| --- | --- |
| `localId` | The id of the video in its project |
| `title` | The title of the video |
| `link` | The page of the video: a URL, or a path of the web app |
| `frame` | The URL of the page of the full player with this video. It ends in `/`, and [`start.json`](#the-start-of-the-player) is in this folder. |
| `still` | The URL of its picture |

- The player shows the list next to the video, below the chapters. On a narrow screen, a row with the title and the position opens it. A playlist with one video shows no list.
- All the videos are of the same build. A page of a draft or of a version gives the videos of that draft or version.
- aula-cloud gives no playlist for an unlisted project to a person with no sign-in, and none to [an embed](public-urls.md#the-player-in-a-page-of-another-site): no title, no picture and no address of another video.

### What comes after a video

An `AfterVideo` says what the player shows at the end of a video, of its article and of its slides. The site of `aula build` and aula-cloud have the same rule: the order is that of the page of the project, and a playlist with no video does not count.

| `type` | When | It has |
| --- | --- | --- |
| `video` | The playlist has a next video | `next`, and its `number` in the playlist. The first is 1. |
| `playlist` | The video is the last one of its playlist, and the project has another playlist | `next`: the first video of the next playlist, and `playlist`: the title of that playlist. After the last playlist comes the first one. |
| `end` | The video is the last one of the only playlist | `playlist`: its title |

A `next` is a `ListedVideo`.

### Another video in the open player

A browser plays sound only in a document that a person clicked. So the frame of the web app does not load again for another video. A click in the list, a click on the next video at the end, and the end of the countdown to the next video do the same.

1. A person clicks a video, or the countdown ends.
2. The player plays that video in the same document. It reads `start.json` of the video: that of the next video in the last chapter of this one, and that of each other video after the click. When the file of the next video does not load, the person continues to watch this video. The player tries again when it opens the next video, and only then shows the error. The voice, the sound, the speed, the captions and the full screen stay.
3. The player forgets the last `aula-takes` and what comes after the video: they are about the video before. The list stays when it has the new video. It sends `aula-video`.
4. The web app finds the `localId` in the playlist that its own server gave, and opens the `link` of that video. It ignores another `localId`. The address, the title and all around the frame are then those of the video. The element of the frame and its `src` stay.
5. The web app sends `aula-takes` and `aula-playlist` of that video. Each later message is about it.

- The player changes the URL of its frame to `frame` of the video. It adds no entry to the history of the browser: the web app adds the one entry.
- Back, Forward, a reload and each other link give a new frame, and the video is paused.
- When the URL of the frame in the page of the video is not `frame`, the frame loads that URL. An example is a new version of the video that a person published in that moment.
- A click with a key, or with the middle button, opens `link` in a new tab, as each link does.

### The mode of the page

On a page of aula-cloud, the full player has the mode of the web app, and no setting for it. The lite player follows the browser.

| When | How the web app gives the mode |
| --- | --- |
| Before the first paint | The name of the frame: `aula-mode-light` or `aula-mode-dark` |
| When the frame loaded, and at each change | The message `aula-mode` |

## What can change

The host is the newest program of an install: a project never uses an aula newer than its install. The host builds a project with the aula that it pins, and each built video plays with the player of its build. So from aula v1, each part has one of three rules. Before v1, each part [changes in place](../adr/27-cloud-reset-before-v1.md).

| Rule | What a release can do |
| --- | --- |
| Private | Change it. One release writes it and reads it. |
| Stable | Add a field that can be absent, or a message. A reader ignores a field and a message that it does not know. Nothing is removed, and nothing gets another meaning. |
| Fixed | Nothing. |

| What | Who writes it | Who reads it | Rule |
| --- | --- | --- | --- |
| Each file of `files/`, and `player` of a `PlayFile` | The program | The player and the program of the same release | Private |
| `build.json`, `texts/`, and `starts` and `files` of a `PlayFile`. The lines of the steps. `player.json`. The line `drew <n>/<count> frames` | The program | The host | Stable |
| `version` of the package. The name and the file `aula` of the package of the program | The packages | The host | Stable |
| The command lines | The host | The program | Fixed |
| `AULA_CACHE`, `TMPDIR`, and the folder `<video>` of `aula export-cloud` | The host | The program | Stable |
| What the host serves, and what the player needs of its page. `Start`, but not its `player`. The start of a video. `PageMessage`. The mode of the page | The host | The player | Stable |
| `PlayerMessage` | The player | The page of the host | Stable |
| The number of a paragraph | The program | The host, and each release of the program and of the player | Fixed |

### The contract number

`contract` of `build.json` is the number of what the program and the host exchange (`CONTRACT`). A host has one number, and refuses a build with another one.

- A release that follows the rules above keeps the number.
- A release that must change a stable or a fixed part between the program and the host gets the next number. The host then says to update aula in the project.
- What a player and its host exchange has no number, and its rule has no end. So the videos that a project built before continue to play.

A new number is the last choice: the host cannot build an older version again.
