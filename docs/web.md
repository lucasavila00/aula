# Web app

The web app plays the videos of a workspace in the browser, with their narration. Use it to review the work of your agent.

## Watch the video

```bash
pnpm aula web
```

The command prints the address of a local page (`http://127.0.0.1:<port>/`). Open it. The page lists the videos of the workspace. One click builds and plays a video.

1. **Listen to the script.** When the agent has written the script and the storyboard, play the video. You hear the narration. A picture that is not animated yet holds still.
2. **Ask for changes.** Tell the agent what to change in plain words: a sentence, a fact, the order of two ideas. The agent finds the line and changes it.
3. **See the changes.** When a file changes, the page builds the video again, without a reload, and keeps the playback position. A chapter whose words did not change keeps its narration.
4. **Watch the animated video.** When the agent has animated the pictures, play the video again. When you like it, the video is done. `aula render` exports an MP4 file only when you need one.

When a build fails, the page shows the problem with the file and the line, as the CLI does. Give it to the agent.

## The two builds

The web app has two builds of the same app:

- **`aula web`** serves it for the workspace on your computer, with the workspace's files and a narration server.
- **The GitHub Pages build** runs fully in the browser. You open a workspace folder on your computer, and the page builds and plays its videos without a server.

```bash
pnpm aula web --port 8080
```

- `--port N` sets the port. The default is a free port.

`aula web` listens only on `127.0.0.1`. Ctrl-C stops it.

## How the page builds

- The page narrates the video one chapter at a time, with the same script as `aula narrate`. It keeps each narrated chapter in the browser, so an unchanged chapter is not narrated again.
- It plays the whole video as one timeline. A seek into a chapter that is not built makes the page build that chapter next.
- An open move (a `show` with no move function) holds the picture.
- When the workspace does not load, the page shows the error until the next change.

The page accepts some TypeScript that Node does not run. `aula check` and CI are the authority on what a chapter can contain.

## Settings

The Settings button chooses the narrator:

- **WebGPU**: Kokoro v1.0 with the `bf_emma` voice, in the browser. The first use downloads the model (approximately 330 MB) into the browser's cache.
- **Server**: a narration server at a URL, such as `aula web` (see [the narration API](#the-narration-api)).

Each build has a default: `aula web` uses its own narration API, and the Pages build uses WebGPU. Save keeps your choice in the browser. Reset goes back to the default.

## The Pages build

The Pages build is published on each push to `main`. It needs a browser with the File System Access API to open a folder, and WebGPU for the WebGPU narrator: Chrome or Edge. With a local `aula web`, choose Server in the settings and give its address: the narration API allows any origin.

## The narration API

`aula web` answers `POST /speak`: it speaks one text with Kokoro v1.0 and the `bf_emma` voice, one text at a time, under the heavy lock. It allows any origin (CORS), so the Pages build can use a local `aula web`.

The request body:

<!-- snippet: packages/aula-cli/src/web/types.ts#SpeakRequest -->
```ts
/** `POST /speak`: the text to speak, and its speed (1 is normal; headings use 0.9). */
export interface SpeakRequest {
  text: string;
  speed: number;
}
```

The answer:

<!-- snippet: packages/aula-cli/src/web/types.ts#SpeechWord,SpeakAnswer -->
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
