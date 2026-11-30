# Web app

This page is the technical reference. For how the person watches the video, refer to [Watch the video](../humans/watch.md).

The web app builds and plays the video of any project of a workspace in the browser. It has two builds of the same app:

- **`aula web`** serves it for the workspace on your computer, with the workspace's files and a narration server.
- **The GitHub Pages build** (https://lucasavila00.github.io/aula/) runs fully in the browser. It shows some example videos of this repository first. You can open a workspace folder on your computer, and the page builds and plays its projects without a server.

```bash
pnpm aula web
pnpm aula web --port 8080
```

- `--port N` sets the port. The default is a free port.

The command prints the address (`http://127.0.0.1:<port>/`). It listens only on `127.0.0.1`. Ctrl-C stops it.

## The page

The page lists the projects of the workspace's entry module. An open move (a `show` with no move function) holds the picture.

One click builds and plays the video in the page:

- The page narrates the video one chapter at a time, with the same script as `aula narrate`. It keeps each narrated chapter in the browser, so an unchanged chapter is not narrated again.
- It plays the whole video as one timeline. A seek into a chapter that is not built makes the page build that chapter next.
- When the build fails, the page shows the diagnostic with the `file:line:col` of the workspace file, as the CLI does.

The page accepts some TypeScript that Node does not run. `aula check` and CI are the authority on what a chapter can contain.

## Edits

When you save a file, the page builds the workspace again, without a reload, and keeps the playback position. A chapter whose spoken text did not change keeps its narration. When the workspace does not load, the page shows the error until the next change.

## Settings

The Settings button chooses the narrator:

- **WebGPU**: Kokoro v1.0 with the `bf_emma` voice, in the browser. The first use downloads the model (approximately 330 MB) into the browser's cache.
- **Server**: a narration server at a URL, such as `aula web` (see [the narration API](#the-narration-api)).

Each build has a default: `aula web` uses its own narration API, and the Pages build uses WebGPU. Save keeps your choice in the browser. Reset goes back to the default.

## The Pages build

The Pages build is published on each push to `main`.

Before you open a folder, the page lists some example projects of this repository and plays them at once. Their files and their narration (the audio and the word times) are in the build, so no narrator runs and no model is downloaded. The list `EXAMPLES` in `packages/aula-web-pages/src/examples.ts` names the examples, by their folder in `projects/`. To change the examples, change the list.

The large **Open your own folder** button opens a workspace folder. Then the page lists the projects of that folder in place of the examples. The page remembers the folder.

To open a folder, the browser must have the File System Access API. The WebGPU narrator needs WebGPU. Use Chrome or Edge. With a local `aula web`, choose Server in the settings and give its address: the narration API allows any origin.

### The narration of the examples

`pnpm --filter aula-web-pages build` runs `narrate.ts` first, then Vite. `narrate.ts` loads the examples as the page does, narrates each chapter with Kokoro v1.0 (MLX on Apple Silicon, else the CPU, under the heavy lock), and writes it into `public/narration/`. Git ignores this folder. Vite copies it into the build.

- Each chapter has two files: the samples as 16-bit PCM (`<name>.pcm`) and the cues (`<name>.json`). The name is the SHA-256 of the chapter's text, as in the page's own store.
- A chapter whose files exist is not narrated again. The files of other chapters are removed.
- The page takes a chapter from these files before it narrates it. This applies also to a folder that you open, when a chapter has the same text.

The Pages workflow and the web job of CI narrate on the CPU. The folder is in the GitHub Actions cache, so CI narrates again only the chapters whose text changed.

## The narration API

`aula web` answers `POST /speak`: it speaks one text with Kokoro v1.0 and the `bf_emma` voice, one text at a time, under the heavy lock. It allows any origin (CORS), so the Pages build can use a local `aula web`.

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
