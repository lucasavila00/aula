# Web app

This page is the technical reference. For how the person watches the video, refer to [Watch the video](../humans/watch.md).

The web app builds and plays the video of a project in the browser: the projects of a folder (the folder itself if it has `index.ts`, else each subfolder with `index.ts` and each [section](#the-order-of-the-videos)). It has two builds of the same app:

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

The page lists the projects of the folder: the folder itself when it has `index.ts` (a project folder, or a project zip), and then no other project. Else it lists each subfolder that has `index.ts`, and the projects of each section, in the [order of the folder names](#the-order-of-the-videos). A package that a project imports, such as its kit, is in the `node_modules` folder of the folder or of the project. Packages above the folder are out of reach: the page reads only the files of the folder. An open move (a `show` with no move function) holds the picture.

The sidebar has two parts, in the same layout in both builds:

1. **Videos**, at the top: an ordered list, each video one time. Each video shows its number and its title ("1. From Request to Video"). A list of one video shows no number. A section shows as a heading above its videos, and its videos are a little indented. The selected video is highlighted. Its chapters show under the player.
2. **Your own video**, at the bottom: **Open a folder** (the Pages build only) and **Open a .zip file**, with one short line about them.

One click builds and plays the video in the page:

- The page narrates the video one cue (a heading or a paragraph) at a time, with the engine's narration script. It keeps no speech: after an edit or a reload, it narrates the cues again.
- The build (the bundle, the engine and the narration) runs in a worker, not on the page's thread. So the picture and the sound do not stop at a new cue or at a change of chapter. No sound starts or stops at full level, so the sound has no clicks. Refer to [The web app](./development.md#the-web-app).
- When all the cues of a chapter are narrated, the page draws the chapter and adds it to the video. It adds each chapter one time, when it is complete.
- When a move is longer than its `say`, the page puts the narration wait into the audio as silence, as `aula export` does. Under the player, the page shows the timing warnings of the drawn chapters: each move that the narration waits for 1 second or more, and each play that runs 3 times the run time of its animations or more. Refer to [Chapters](./chapters.md#how-long-a-move-takes).
- It plays the whole video as one timeline. Playback starts, and starts again after a seek, when 1 second is ready after the position, when the rest of the video is ready, or when the build stops. After that, it does not wait: the narrator is much faster than playback (a 21-second paragraph takes about 1.5 seconds after the narrator loads).
- If the narration is late (this is not expected), playback stops at the end of the chapters that are ready, with no special display, and starts again when the next chapter is ready.
- A seek into a chapter that is not built makes the page build that chapter next, from its first cue. The page can change the chapter between two cues.
- When you choose another video, the build of the video before it stops after its current cue.
- When a video ends and the list has a next video, the player shows a button: "Next: 2. From Chapter Module to Video". A click chooses that video. The next video does not start alone: a build costs narration time.
- The browser or the system can stop the sound: a page in the background, a call, another app. Then the audio clock stops, and the position stays. A click on play, on the picture, on a chapter or on the seek bar starts the clock again, and playback continues when the clock runs. During an interruption, the page waits for its end. A sound that the browser does not start is an error: the page shows it.
- When the build fails, the page shows the diagnostic with the `file:line:col` of the file, as the CLI does.
- Any other error stops the app: an error of the page, of a build step or of a narrator worker. The page stops playback and the builds, and shows an error screen in place of the whole page: the message, the `file:line:col` where it is known, the stack and a **Reload** button. Refer to [Errors](./development.md#errors).

## The order of the videos

The folder names give the order of the videos. The page makes the numbers.

```
course/
  01-start-here/index.ts              1. Start Here
  02-basics/                          BASICS
    01-rows/index.ts                  2. Rows
    02-moves/index.ts                 3. Moves
  03-engine/                          ENGINE
    01-scene-tree/index.ts            4. A Tree of Shared Nodes
  extras/index.ts                     5. Extras
```

- **Prefix.** A folder name can start with an order prefix: digits and a hyphen (`01-`, `20-`). It is optional.
- **Order.** In each folder, the videos and the sections are sorted by the number of the prefix, then by the name without the prefix. A folder with no prefix comes after all the folders with a prefix, in name order. Gaps are fine (`10-`, `20-`, `30-`): to put a video between two others, use a free number, or rename the folders with `git mv`.
- **Name.** The name of a project is the name of its folder without the prefix: `01-from-request-to-video/` is `from-request-to-video`. So a change of order does not change the name: not in `aula check`, not in the zip name, not in the URL of the zip. Two projects of one folder with the same name are an error that names the two folders.
- **Sections.** A section is a subfolder with no `index.ts` that has one subfolder or more with `index.ts`. Its heading is its folder name without the prefix, with a space for each hyphen and a capital first letter (`02-basics` gives "Basics"). The search goes one level deep only, and it skips `node_modules` and the folders whose name starts with `.`.
- **Numbers.** The number of a video is its place in the whole list. It continues across the sections, and it is not the prefix. Do not write a number in the title: the page adds it.

`@beff/aula-bundle` (`projectModules`) finds the projects in this order. `aula web`, an opened folder or zip, and the Pages build use it. A folder rename shows without a restart, as other edits do.

The page accepts some TypeScript that Node does not run. `aula check` and CI are the authority on what a chapter can contain.

## Edits

When you save a file, the page builds the projects again, without a reload, and keeps the playback position. A cue whose spoken text did not change keeps its narration. A chapter is replaced only when its narration or its picture differs: the new chapter plays from the same position, and the old sound fades out while the new sound fades in. When the projects do not load, the page shows the error until the next change.

## The narrator

The page has one narrator: [aula-voice](https://github.com/lucasavila00/aula-voice), Kokoro's British English female voice `bf_emma`, distilled into a small model (refer to [Narration](./narration.md)). Each build runs it in its own place:

| Build | Where it runs |
| --- | --- |
| `aula web` | The [narration API](#the-narration-api) of the server: the CLI's narrator. The browser downloads no model. The build has no copy of the weight file: if the page needs it, the server serves the file of the CLI's model cache (`GET /models/aula-voice.avw`). |
| The Pages build | WebAssembly, in a worker of the page. The first use downloads the weight file (34 MB) from the site. aula's engine runs it, and misaki in the engine gives the phonemes. |

- The narrator starts to load when the page opens: in the Pages build, its worker starts, and its download runs while the page loads and builds the project, not after the click on a video.
- The status line under the player shows the step of the build. While the page narrates, it also shows the step of the narrator, or the cue that it speaks:

  | Narrator step | Status line |
  | --- | --- |
  | The download, with the bytes from the response body and the total | Narrating chapter 1 of 9: downloading the narrator, 12 of 34 MB |
  | Each part of the start | Narrating chapter 1 of 9: starting the narrator, 1 of 1: the engine and the model |
  | The speech of a cue | Narrating chapter 1 of 9: cue 3 of 14 |

  aula-voice starts the engine and the model. In `aula web`, the status line shows "starting the narrator on this computer" until the first answer of the server. A step that does not change for 30 seconds gets "(longer than usual)". A speech that takes 30 seconds shows "the speech takes longer than usual".
- The speech of a cue is kept by narrator (`Narrator.id`): the page does not narrate a cue again that the narrator spoke before.

The page makes its narrator in `packages/aula-app/src/narrator/made.ts`. The `Narrator` interface, the narrator worker and the speech kept by narrator stay, so more voices can come back later.

## Project zips

A project zip is the file that [`aula bundle`](./cli.md#bundle) makes: the project folder, with `node_modules/<name>/` for each package that it imports, such as its kit. The page bundles the `index.ts` of a zip in the same way as that of a folder. A zip does not change, so the page does not build it again.

- **Drop** a zip on the page of either build, or click **Open a .zip file**. When the zip has one video, the page plays it.
- **A link** opens a zip in the Pages build: `https://lucasavila00.github.io/aula/?src=<URL of the zip>`. The page downloads the zip, so its host must allow CORS. GitHub Pages and raw GitHub URLs allow it. The page shows the host of the URL, and opens the zip only after you click **Open the video from \<host\>**.

The page keeps the zip in memory and writes no file. A path in the zip that goes out of its root (`..`) is an error.

The code of a zip runs in the page, as the code of a folder does. It can read what the page keeps in the browser: the narrated cues. Open only a zip that you trust. That is why a link waits for a click.

## The Pages build

The Pages build is published on each push to `main`.

The page lists every real video of this repository: each project of `projects/`, in the [order of the folder names](#the-order-of-the-videos). The build finds them with the same code as the app, makes a project zip of each with `aula bundle` (`packages/aula-web-pages/bundle-videos.ts`), and ships the zips and their list, `videos/index.json`, in `videos/`. The list has the videos in order, each with its section. The zip of a video is `videos/<name>.zip`, with the name without the prefix. A new real video in `projects/` is on the page after the next build, with no other change. The examples of `examples/` are not on the page. A click on a video opens its zip, as any zip. The video stays in its place in the list, highlighted. The page narrates it in the browser, as it narrates any project, and keeps each narrated cue.

**Open a folder** opens a folder of projects or a project folder (an unzipped project zip). Then the page lists the projects of that folder after the real videos, and the numbers continue. A project that is also a real video shows one time. After a reload, open the folder again.

To open a folder, the browser must have the File System Access API. Use Chrome or Edge.

## The narration API

`aula web` answers `POST /speak`: it speaks one text with the CLI's narrator (aula-voice with the voice `bf_emma`), one text at a time, under the heavy lock. It also answers `POST /time`: the clock of one text from that narrator (`time`), with no audio and no lock. Only the page that `aula web` serves uses them. The page times each cue with `POST /time` until the cue is narrated.

`GET /models/aula-voice.avw` gives aula-voice's weight file from the CLI's model cache (`~/.cache/aula/models/aula-voice/`). The first request downloads and makes it, as the first narration does. The npm package of the CLI has no copy of it.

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

The word times are the same as in [narration](./narration.md#word-timings). The narrator worker of the Pages build uses the same rules.
