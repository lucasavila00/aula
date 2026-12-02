# Web app

This page is the technical reference. For how the person watches the video, refer to [Watch the video](../humans/watch.md).

The web app builds and plays the video of a project in the browser: the projects of a folder (each subfolder with `index.ts`, and the folder itself if it has `index.ts`). It has two builds of the same app:

- **`aula web [<folder>]`** serves it for a folder on your computer (the default is the current folder), with the folder's files and a narration server.
- **The GitHub Pages build** (https://lucasavila00.github.io/aula/) runs fully in the browser. It lists the real videos of this repository. You can open a folder on your computer, and the page builds and plays its projects without a server.

Both builds open a [project zip](#project-zips), the file that `aula bundle` makes.

```bash
pnpm aula web
pnpm aula web examples --port 8080
```

- `--port N` sets the port. The default is a free port.

The command prints the address (`http://127.0.0.1:<port>/`). It listens only on `127.0.0.1`. Ctrl-C stops it.

## The page

The page lists the projects of the folder: the folder itself when it has `index.ts` (a project folder, or a project zip), then each subfolder that has `index.ts`, in the order of the folder names. A package that a project imports, such as its kit, is in the `node_modules` folder of the folder or of the project. Packages above the folder are out of reach: the page reads only the files of the folder. An open move (a `show` with no move function) holds the picture.

The sidebar has three parts, in the same layout in both builds:

1. **Videos**, at the top: each video one time. The selected video is highlighted. Its chapters show under the player.
2. **Your own video**, near the bottom: **Open a folder** (the Pages build only) and **Open a .zip file**, with one short line about them.
3. **Narrator**, at the bottom: the narrators that run in this browser. Refer to [The narrator](#the-narrator).

One click builds and plays the video in the page:

- The page narrates the video one cue (a heading or a paragraph) at a time, with the engine's narration script. It keeps the speech of each narrated cue in the browser, keyed by its text, its speed and the narrator (the model, its revision, the voice and the backend). A cue that did not change is not narrated again.
- The build (the bundle, the engine, the narration and the kept speech) runs in a worker, not on the page's thread. So the picture and the sound do not stop at a new cue or at a change of chapter. No sound starts or stops at full level, so the sound has no clicks. Refer to [The web app](./development.md#the-web-app).
- After a cue, the page draws the chapter again up to the narrated end. The frames are the same as the frames of the whole chapter. Playback starts after a few seconds of narration, not after a whole chapter.
- When a move is longer than its `say`, the page puts the narration wait into the audio as silence, as `aula export` does. Under the player, the page shows the timing warnings of the drawn chapters: each move that the narration waits for 1 second or more, and each play that runs 3 times the run time of its animations or more. Refer to [Chapters](./chapters.md#how-long-a-move-takes).
- It plays the whole video as one timeline. Where the narration stops, playback waits, like a video that buffers. It starts, and continues after a wait, when 3 seconds are ready after the position, when the rest of the video is ready, or when the build stops.
- A seek into a chapter that is not built makes the page build that chapter next, from its first cue. The page can change the chapter between two cues.
- The page draws a chapter after each cue only when playback is near it (less than 30 seconds ahead). Else it draws the chapter once, when all its cues are narrated.
- When you choose another video, the build of the video before it stops after its current cue.
- The browser or the system can stop the sound: a page in the background, a call, another app. Then the audio clock stops, and playback waits. A click on play, on the picture, on a chapter or on the seek bar starts the clock again, and playback continues when the clock runs. During an interruption, the page waits for its end. A sound that the browser does not start is an error: the page shows it.
- When the build fails, the page shows the diagnostic with the `file:line:col` of the file, as the CLI does.
- Any other error stops the app: an error of the page, of a build step or of a narrator worker. The page stops playback and the builds, and shows an error screen in place of the whole page: the message, the `file:line:col` where it is known, the stack and a **Reload** button. Refer to [Errors](./development.md#errors).

The page accepts some TypeScript that Node does not run. `aula check` and CI are the authority on what a chapter can contain.

## Edits

When you save a file, the page builds the projects again, without a reload, and keeps the playback position. A cue whose spoken text did not change keeps its narration. A chapter is replaced only when its narration or its picture differs. More cues of a chapter are not a change: the player adds them to the chapter that it has. When the projects do not load, the page shows the error until the next change.

## The narrator

The **Narrator** part of the sidebar lists the narrators that this browser and this build can run. Today they are three: the narrator of the `aula web` server, Kokoro v1.0 with the British voice `bf_emma` in the browser, and [tiny-voca](https://huggingface.co/n4ze3m/tiny-voca) with its American English male voice `M2` in the browser:

| Narrator | Where it runs | Available |
| --- | --- | --- |
| **The narrator of this computer** | The [narration API](#the-narration-api) of `aula web`: the CLI's narrator, Kokoro on MLX on Apple Silicon, else tiny-voca on WebAssembly. | Only in `aula web`. |
| **Kokoro in this browser** | WebGPU, in a worker. The first use downloads the model (approximately 330 MB) into the browser's cache. | When the browser gives a WebGPU adapter (Chrome or Edge). |
| **tiny-voca in this browser** | WebAssembly, in a worker. The first use downloads the model (21 MB) from Hugging Face, and the phonemizer tables (2.5 MB) and ONNX Runtime Web (15 MB, about 4 MB with the gzip of GitHub Pages) from the site. It is faster than Kokoro, but its voice is less natural. | Always. |

- Each build has its own order, and the default is the first narrator of that order that runs:
  - `aula web`: the narrator of this computer, Kokoro in this browser, tiny-voca. So `aula web` uses its server.
  - The Pages build: tiny-voca, Kokoro in this browser. tiny-voca runs in every browser, with a small download.
- The chosen narrator starts to load when the page opens: its worker starts, and its download runs while the page loads and builds the project, not after the click on a video. When you choose another narrator, it starts to load at the choice.
- Click a narrator to choose it. The page keeps the choice in the browser (`localStorage`, key `aula-narrator`). A kept choice that does not run in this browser, or that names a narrator that the app no longer has, is not used: the page uses the default.
- Each narrator shows its state: what it needs before its first speech (the download, or where it runs), the current step while it loads, then "Ready." after its first speech.
- The status line under the player shows the step of the build. While the page narrates, it also shows the step of the narrator, or the cue that it speaks:

  | Narrator step | Status line |
  | --- | --- |
  | The download, with the bytes from the response body and the total | Narrating chapter 1 of 9: downloading the narrator, 12 of 29 MB |
  | Each part of the start | Narrating chapter 1 of 9: starting the narrator, 1 of 2: ONNX Runtime and the model |
  | The speech of a cue | Narrating chapter 1 of 9: cue 3 of 14 |

  tiny-voca starts ONNX Runtime and the model, then the phonemizer. Kokoro in this browser starts the model on the GPU, then eSpeak NG. The narrator of this computer shows "starting the narrator on this computer" until the first answer of the server. A step that does not change for 30 seconds gets "(longer than usual)". A speech that takes 30 seconds shows "the speech takes longer than usual".
- After a new choice, the page narrates the video on show again with the new narrator, from the playback position, after the current cue. The speech of a cue is kept by narrator: the page does not use the speech of another narrator, and it does not narrate a cue again that the chosen narrator spoke before. The other videos are narrated again only when you watch them.

To add a narrator:

1. Make its `Narrator` in Node, with its own `time` and `speak` (as `createTinyVoca` of `@beff/aula-narration/node` does). Refer to [Narration](./narration.md#narrators-and-backends).
2. Add a test of the same word times on each of its backends that CI can run (`packages/dev-scripts/same-times.test.ts`).
3. Add one entry to `NARRATORS` in `packages/aula-app/src/narrator/options.ts`: its key, its label, what it needs before its first speech, its availability check and the function that makes its `Narrator`. Then put its key in the order of each build (`ORDER` in the same file). The setting shows it with no other change.

## Project zips

A project zip is the file that [`aula bundle`](./cli.md#bundle) makes: the project folder, with `node_modules/<name>/` for each package that it imports, such as its kit. The page bundles the `index.ts` of a zip in the same way as that of a folder. A zip does not change, so the page does not build it again.

- **Drop** a zip on the page of either build, or click **Open a .zip file**. When the zip has one video, the page plays it.
- **A link** opens a zip in the Pages build: `https://lucasavila00.github.io/aula/?src=<URL of the zip>`. The page downloads the zip, so its host must allow CORS. GitHub Pages and raw GitHub URLs allow it. The page shows the host of the URL, and opens the zip only after you click **Open the video from \<host\>**.

The page keeps the zip in memory and writes no file. A path in the zip that goes out of its root (`..`) is an error.

The code of a zip runs in the page, as the code of a folder does. It can read what the page keeps in the browser: the narrated cues. Open only a zip that you trust. That is why a link waits for a click.

## The Pages build

The Pages build is published on each push to `main`.

The page lists every real video of this repository: each project of `projects/`. The build makes a project zip of each with `aula bundle` (`packages/aula-web-pages/bundle-videos.ts`), and ships the zips and their list, `videos/index.json`, in `videos/`. A new real video in `projects/` is on the page after the next build, with no other change. The examples of `examples/` are not on the page. A click on a video opens its zip, as any zip. The video stays in its place in the list, highlighted. The page narrates it in the browser, as it narrates any project, and keeps each narrated cue.

**Open a folder** opens a folder of projects or a project folder (an unzipped project zip). Then the page lists the projects of that folder after the real videos. A project that is also a real video shows one time. After a reload, open the folder again.

To open a folder, the browser must have the File System Access API. The WebGPU narrator needs WebGPU. Use Chrome or Edge.

## The narration API

`aula web` answers `POST /speak`: it speaks one text with the CLI's narrator (Kokoro v1.0 with the `bf_emma` voice on MLX on Apple Silicon, else tiny-voca with the voice `M2`), one text at a time, under the heavy lock. It also answers `POST /time`: the clock of one text from that narrator (`time`), with no audio and no lock. Only the page that `aula web` serves uses them. The page times each cue with `POST /time` until the cue is narrated.

The request body:

```ts
/** `POST /speak` and `POST /time`: the text, and its speed (1 is normal; headings use 0.9). */
export interface SpeakRequest {
  text: string;
  speed: number;
}
```

The answer:

```ts
/** One spoken word: its text, its character offset in the text, and its start and end in
 * seconds from the start of the audio. */
interface SpeechWord {
  text: string;
  char: number;
  start: number;
  end: number;
}

/** The answer of `POST /speak`: mono samples at `sample_rate` (base64 of 32-bit little-endian
 * floats) and each word's time. */
export interface SpeakAnswer {
  sample_rate: number;
  samples: string;
  words: SpeechWord[];
}

/** The answer of `POST /time`: the clock of the text with no audio (the narrator's `time`):
 * its length in samples at `sample_rate`, and each word's time. */
export interface TimeAnswer {
  sample_rate: number;
  samples: number;
  words: SpeechWord[];
}
```

The word times are the same as in [narration](./narration.md#word-timings). The WebGPU narrator uses the same rules.
