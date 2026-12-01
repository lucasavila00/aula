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

The sidebar has two parts, in the same layout in both builds:

1. **Videos**, at the top: each video one time. The selected video is highlighted. Its chapters show under the player.
2. **Your own video**, at the bottom: **Open a folder** (the Pages build only) and **Open a .zip file**, with one short line about them.

One click builds and plays the video in the page:

- The page narrates the video one cue (a heading or a paragraph) at a time, with the engine's narration script. It keeps the speech of each narrated cue in the browser, keyed by its text, its speed and the narrator (the model, its revision, the voice and the backend). A cue that did not change is not narrated again.
- After a cue, the page draws the chapter again up to the narrated end. The frames are the same as the frames of the whole chapter. Playback starts after a few seconds of narration, not after a whole chapter.
- It plays the whole video as one timeline. Where the narration stops, playback waits, like a video that buffers. It starts, and continues after a wait, when 3 seconds are ready after the position, when the rest of the video is ready, or when the build stops.
- A seek into a chapter that is not built makes the page build that chapter next, from its first cue. The page can change the chapter between two cues.
- The page draws a chapter after each cue only when playback is near it (less than 30 seconds ahead). Else it draws the chapter once, when all its cues are narrated.
- When you choose another video, the build of the video before it stops after its current cue.
- When the build fails, the page shows the diagnostic with the `file:line:col` of the file, as the CLI does.

The page accepts some TypeScript that Node does not run. `aula check` and CI are the authority on what a chapter can contain.

## Edits

When you save a file, the page builds the projects again, without a reload, and keeps the playback position. A cue whose spoken text did not change keeps its narration. A chapter is replaced only when its narration or its picture differs. More cues of a chapter are not a change: the player adds them to the chapter that it has. When the projects do not load, the page shows the error until the next change.

## The narrator

Each build has one narrator, Kokoro v1.0 with the `bf_emma` voice:

- `aula web` uses its own [narration API](#the-narration-api).
- The Pages build runs Kokoro on WebGPU in the browser. The first use downloads the model (approximately 330 MB) into the browser's cache.

The Pages build has a second narrator, [tiny-voca](https://huggingface.co/n4ze3m/tiny-voca), with the American English voices F2 and M2. Add `?narrator=tiny-voca-f2` or `?narrator=tiny-voca-m2` to the address of the page. It runs on WebAssembly in the browser and needs no WebGPU. The first use downloads 29 MB of model files and 15 MB of ONNX Runtime Web. It is faster than Kokoro, but its voice is less natural. Its audio and its word times differ from the Kokoro clock that `aula check` uses.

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

`aula web` answers `POST /speak`: it speaks one text with Kokoro v1.0 and the `bf_emma` voice, one text at a time, under the heavy lock. Only the page that `aula web` serves uses it.

The request body:

```ts
/** `POST /speak`: the text to speak, and its speed (1 is normal; headings use 0.9). */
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
```

The word times are the same as in [narration](./narration.md#word-timings). The WebGPU narrator uses the same rules.
