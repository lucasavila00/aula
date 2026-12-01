# Web app

This page is the technical reference. For how the person watches the video, refer to [Watch the video](../humans/watch.md).

The web app builds and plays the video of a project in the browser: any project of a workspace, or the one project of a project folder. It has two builds of the same app:

- **`aula web`** serves it for the workspace on your computer, with the workspace's files and a narration server.
- **The GitHub Pages build** (https://lucasavila00.github.io/aula/) runs fully in the browser. It lists some example videos of this repository. You can open a workspace folder on your computer, and the page builds and plays its projects without a server.

Both builds open a [project zip](#project-zips), the file that `aula bundle` makes.

```bash
pnpm aula web
pnpm aula web --port 8080
```

- `--port N` sets the port. The default is a free port.

The command prints the address (`http://127.0.0.1:<port>/`). It listens only on `127.0.0.1`. Ctrl-C stops it.

## The page

The page lists the projects that it finds by folder. In a project folder (it has `index.ts`, as a project zip has), it finds that one project. In a workspace, it finds each `projects/<name>/index.ts`. An open move (a `show` with no move function) holds the picture.

One click builds and plays the video in the page:

- The page narrates the video one chapter at a time, with the same script as `aula render`. It keeps each narrated chapter in the browser, so an unchanged chapter is not narrated again.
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

## Project zips

A project zip is the file that [`aula bundle`](./cli.md#bundle) makes: the project folder, with `node_modules/<name>/` for each package that it imports, such as its kit. The page bundles the `index.ts` of a zip in the same way as that of a folder. A zip does not change, so the page does not build it again.

- **Drop** a zip on the page of either build, or click **Open a .zip file**. When the zip has one video, the page plays it.
- **A link** opens a zip in the Pages build: `https://lucasavila00.github.io/aula/?src=<URL of the zip>`. The page downloads the zip, so its host must allow CORS. GitHub Pages and raw GitHub URLs allow it. The page shows the host of the URL, and opens the zip only after you click **Open the video from \<host\>**.

The page keeps the zip in memory and writes no file. A path in the zip that goes out of its root (`..`) is an error.

The code of a zip runs in the page, as the code of a folder does. It can read what the page keeps in the browser: the settings, the narrated chapters and the folder that you opened last. Open only a zip that you trust. That is why a link waits for a click.

## The Pages build

The Pages build is published on each push to `main`.

The page lists some example projects of this repository. The build makes a project zip of each with `aula bundle` (`packages/aula-web-pages/bundle-examples.ts`), and ships the zips in `examples/`. A click on an example opens its zip, as any zip. The page narrates it in the browser, as it narrates any project, and keeps each narrated chapter. The list `EXAMPLES` in `packages/aula-web-pages/src/examples.ts` names the examples, by the slug and the title of each project. To change the examples, change the list.

The large **Open your own folder** button opens a workspace folder or a project folder (an unzipped project zip). Then the page lists the projects of that folder. The page remembers the folder.

To open a folder, the browser must have the File System Access API. The WebGPU narrator needs WebGPU. Use Chrome or Edge. With a local `aula web`, choose Server in the settings and give its address: the narration API allows any origin.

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
