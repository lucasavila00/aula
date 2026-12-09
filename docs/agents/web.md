# Web app

This page is the technical reference. For how the person watches the video, refer to [Watch the video](../humans/watch.md).

The web app builds and plays the videos of a folder in the browser: the video or the [series](#the-order-of-the-videos) of its `index.ts`. It has two builds of the same app:

- **`aula web <folder>`** serves it for a folder on your computer. The folder is the root. Pass `.` for the current folder. That folder must have an `index.ts`: a video or a series. The server bundles the projects in Node and serves media files, file-change events, and the narrator model file. The page narrates in the browser.
- **A site** (`aula site`, [a site](#a-site)) runs fully in the browser, on any static host. It serves the files that `aula site` wrote, without loading `esbuild-wasm` on cold load. MathJax is loaded with a memoized dynamic `import()` (`loadTex`) before chapter script/walk runs, so a cold visit does not download it. The public website (https://lucasavila00.github.io/aula/) is the site of the real videos of this repository.


```bash
pnpm aula web .
pnpm aula web examples --port 8080
pnpm aula web examples --host 0.0.0.0 --port 4173
```

- `--port N` sets the port. The default is a free port.
- `--host H` sets the listen host. The default is `127.0.0.1`. Use `0.0.0.0` to listen on all interfaces (for cloud VMs and port forwarding).

The command prints an address to open in a browser. When the host is `0.0.0.0` or `::`, it prints a loopback URL (`http://127.0.0.1:<port>/` or `http://[::1]:<port>/`) and notes the bind address. Ctrl-C stops it.

## Supported browsers

The web app supports one list of browsers: Chrome and Edge 132, Firefox 134, Safari 18.2 and iOS Safari 18.2, and later versions ([#1051](https://github.com/lucasavila00/aula/issues/1051)). It is the browserslist query `last 2 years, not dead` of 2026-12, with fixed versions, in `packages/aula-bundle/src/browsers.ts`.

- **Syntax.** The app's build (`vite.ts`) lowers the syntax of each bundle to the list: the page, the worker of the pool (the build, the frames and the narrators), the audio worklet and the service worker. The bundler of the projects (`aula-bundle`) lowers the projects' code to the same list.
- **Polyfills.** The first import of the page, of the worker of the pool and of the audio worklet is `virtual:polyfills`: each core-js module of the language that a browser of the list needs (`core-js-compat`). So `using` stays in the code, and `Symbol.dispose` exists in Safari before 27.3 ([#1047](https://github.com/lucasavila00/aula/issues/1047)). The web APIs get no polyfill.
- **The check.** `pnpm check:bundles` (CI's lint job) runs es-check on the build: a file that uses a feature above the list, which core-js cannot polyfill, stops it. Playwright's WebKit is built from WebKit `main` and is newer than the Safari of users, so the web tests cannot find such a gap. `tests/no-dispose.spec.ts` builds a video with no `Symbol.dispose`, as in Safari 27.2.

## The page

The page lists the projects of the folder: the folder itself when it has `index.ts` (a project folder), and then no other project. Else it lists each subfolder that has `index.ts`, and the projects of each section, in the [order of the folder names](#the-order-of-the-videos). A package that a project imports, such as its kit, is in the `node_modules` folder of the folder or of the project. Packages above the folder are out of reach: the page reads only the files of the folder. An open move (a `show` with no move function) holds the picture.

The page is the same in `aula web` and on a site ([#1039](https://github.com/lucasavila00/aula/issues/1039)). It has one set of parts, from the top: the header (the title of the site), the player, the title block (the title of the chosen video as the `h1`, "3. From Request to Video", then its sections and "Video 3 of 5"), the errors, the **Chapters** panel, the **Videos** panel and the build tag. Only the layout changes with the width of the viewport. The narrowest supported width is 360 px.

| Layout | When | What |
|---|---|---|
| Narrow | width < 600 px | One column, edge to edge. In portrait the player sticks to the top, and the lists scroll under it. |
| Medium | 600 px to 1099 px | One column, centered, as wide as the player. |
| Wide | 1100 px or more | The player column, and a side column of 360 px with the panels. Only the side column has its own scroll. |
| Short | landscape, 500 px high or less (a turned phone) | The player fills the viewport, and the header hides. |

The player box has the aspect ratio of the scene (16:9 before the first scene). It is never higher than the viewport less the header and 96 px, so the title shows under it. In a box of another shape (full screen, the short layout) the picture fits inside it, with bars of the stage color. A button, a row of the menu or of a list is 44 px high or more in the narrow and medium layouts, and 40 px in the wide layout. The page adds the safe areas of a phone (`viewport-fit=cover`).

**The controls** are over the bottom of the picture, on a dark gradient: the seek bar, then play, mute, volume and the time, and at the right captions, settings and full screen. In the narrow layout the seek bar is along the bottom edge, and mute and volume hide (a phone has volume keys). The player's `data-input` is `touch` or `mouse`, from the last pointer. With touch, three center buttons show in the middle of the picture (back 10 s, play or pause, forward 10 s), and the play button of the bar hides. The controls always show while the video does not play, while the menu is open, during a drag of the seek bar and while the keyboard focus is in them. During play they hide 3 s after the last move of the mouse or the last touch (`data-controls="hidden"`, a fade of opacity, so no layout), and at once when the mouse leaves the player. With a mouse, a click on the picture plays or pauses. With touch, a tap on the picture shows or hides the controls, and never plays or pauses.

**The keys**, when the focus is not in a control, the menu or a dialog: Space or K plays or pauses, Left and Right jump 10 s, F is full screen, M is mute and C is captions.

**The seek bar** takes the pointers in a row 32 px high (16 px in the wide layout). Its label shows above it, at the pointer: the time, the chapter and the state of the place ("2:14 · The bundle · Ready"). With a mouse it shows on hover. With touch it follows the finger, and the seek happens when the finger goes up.

**The lists** have one row look: a lead (the number of a video, or a "playing" mark on the chosen one; the start of a chapter), the title on one line, a second line (the id of a video), and the length of a chapter at the right (a small ring while it loads, `aria-busy="true"`). The chosen video and the chapter at the position have `aria-current="true"`. The head of a panel has its name and a count ("Chapters · 2 / 7"). In the narrow and medium layouts the head is a button that folds the list: Chapters starts open, and Videos starts folded. A list of one video has no Videos panel and no numbers. A section shows as a heading above its videos, and its videos are a little indented.

**The settings menu** opens above the bar, inside the player. In the narrow and short layouts it is a bottom sheet, and the voice dialog covers the viewport. **Full screen** uses the Fullscreen API. A browser with no API (an iPhone) has no full screen button: there the short layout fills the screen. At the start of full screen, when the viewport is higher than it is wide, the page asks for a landscape lock (`src/fill-screen.ts`). When the browser refuses it or has no lock, full screen stays, and a toast says "Turn the device to fill the screen."

When the list first shows, the page chooses the first video, paused at 0:00. It is the same as a click on the video and then a click on pause. The page builds it, so the first-use work (the engine and the narrator) is done before the first click. The title card shows when its chapter is ready. No sound plays before a click: a browser does not allow it. Each click on the page starts the sound, so a video that starts later, out of a click, plays with its sound.

A click on a video acts at once: the mark moves, the sound of the video before it stops, and the stage and the chapters are empty until the new video has chapters. A click on the chosen video plays it. The page loads the projects one time for each change of the files (the page opens) and one time for each edit. A click does not load them again.

While you want playback and the chosen video has played no sound yet, the playback state is `starting` (`data-playback="starting"` on `main`). The play button shows the pause icon, as during playback. The state becomes `playing` at the first sound of the video. A wait after a seek and a late narration have no state of their own.

When you want playback and the player waits (for the build, a voice, the music, a drawing or a speech), the page shows a loading indicator: a ring and the step that it waits for in the middle of the picture, and a small ring on the line of the chapter (`aria-busy="true"`). The text is in a status line (`role="status"`), so a screen reader says it. The indicator names the first step that blocks the sound, and the playback state gives that step: the text is "Building the video…", "Loading the voice <name>… <n>%" or "Starting the voice <name>…" (with "Cancel"), "Loading music… <done>/<total>", "Making the speech of chapter <n>… <done>/<total> cues" (the drawing needs the clock of each cue, which is its speech), "Drawing chapter <n>…" ("Drawing the title card…" for chapter 0) or "Making the narration… <done>/<total> sentences". The indicator shows only when the wait is longer than 150 ms, so a chapter that is almost ready does not make it flash. It goes at once when the sound starts. No video plays before every stem of its music is loaded. When the build fails during a wait, the indicator shows the error, with no ring. With reduced motion (`prefers-reduced-motion`), the rings do not turn.

The player has one state (`src/playback.ts`): `idle`, `paused`, `loading` (the files that the video needs before its first sound load), `waiting` (for the build), `held` (the browser holds the audio clock), `failed`, `playing` and `ended`. Each event (a click, a new state of the build, a change of the audio clock, an animation frame) goes through one pure function, `next(state, event)`, and only it changes the state. The effects (play or pause the sound, tell the build the place, start the audio clock) follow a change of state, in `src/player.ts`. One audio worklet (`src/worklet.ts`) makes all the sound: the page sends it the audio of each chapter, the end of the ready part, and the commands play and pause. The page shows only what the state gives: the play button, the time, the caption and the loading indicator (a wait in `waiting` or `loading` longer than 150 ms). `src/playback.test.ts` tests each state with each event.

One click builds and plays the video in the page:

- The page makes the speech of each cue (a heading or a paragraph), with the engine's narration script. The clock of a cue (its length and its word times) is its speech, for every voice. So the page draws a chapter when each of its cues has its speech. The engine mixes the audio of the chapter (the speech of each spoken cue at the place that the drawing gives, and the music) with the mixer of `aula export`, and the page plays that one buffer: the samples that `aula export` writes. Each new cue gives a new mix of its chapter, which takes the place of the old one with a short cross-fade, at the same place. Refer to [Narration](./narration.md#reproducibility).
- The page makes the video on demand ([#1033](https://github.com/lucasavila00/aula/issues/1033)), in a window of seconds after the position. The player tells the build the place after each seek, at a new chapter, and one time for each second of play. The build, the player and the seek bar use one ready rule (`readyParts` of `@beff/aula-project`), so the bar never shows a part as ready where the build or the player waits. While less than 20 s after the position are ready (the fast fill), the build has one speech in work for each worker of the voice. From 20 s to 60 s ready (the steady keep), it has one. At 60 s, it stops. A paused player keeps its position, so the build stops at 60 s ahead. A chapter is made whole: when its first cue is less than 60 s after the position, all its cues are made. The order is the cue at the position to the end of its chapter, then the earlier cues of that chapter, then the next chapters.
- The build keeps the chapters from 30 s before the position to 60 s after it. For each other chapter, it drops the drawing (the player frees its sampler in the render worker), the audio and the speech, and keeps the clocks of its cues and its length. A seek back to it draws it at once on these clocks, and the narrator makes its speech again.
- The build (the bundle, the engine and the narration) runs in a worker, not on the page's thread. So the picture and the sound do not stop at a new cue or at a change of chapter. No sound starts or stops at full level, so the sound has no clicks. Refer to [The web app](./development.md#the-web-app).
- A [clip](./chapters.md#clips-between-says) plays over the picture while the position is in its time: the page reads the file as bytes (`FilesLike.bytes`) and plays it in a `video` or an `audio` element that follows the audio clock of the page. A pause holds the video at its frame, a seek shows its frame, and the volume control sets its volume. In the build, the engine reads the header of each file before the chapters run (the build worker asks the page for the bytes of each path that an `embed` asks for). A site and a folder have the clip files as they are. Each file has its path from the root (refer to [Files](./api.md#files)): a file of a package is `node_modules/<name>/<path>`. `aula web` serves the files of the root and of each package at `/files/<path>`, and a site has them in `media/<path>`.
- A [picture](./api.md#images) of `m.Image` is a layer of the chapter's scene, with its file inside: the render worker makes its texture with the code of the export (`crates/aula-texture`, through the sampler module) and paints it in the box of its layer. A move makes it, and `script` runs no move, so the build reads the files in a pass over the chapter that runs the moves with no clock (`LocalProject.walk`) just before it draws the chapter (the title card too), and asks the page for the files that the pass wanted.
- When a move is longer than its `say`, the page puts the narration wait into the audio as silence, as `aula export` does. Timing warnings (narration waits, slow moves, long paragraphs, fast chapters and held pictures) are not shown here: run `aula check` or `aula preview` to see them. Refer to [Chapters](./chapters.md#how-long-a-move-takes).
- Captions show at the bottom of the picture while the clock is inside a cue, above the bar while the controls show (on a phone with the center buttons, at the top of the picture): the same written words and times as the captions of the exported MP4 (waits included). They are on by default. A captions control in the bar turns them off and on (`aria-pressed`, like mute). Full screen keeps the caption line inside the player.
- It plays the whole video as one timeline. A chapter that is not made has the length of the engine's estimate from its text; a drawn chapter has its length on the narrator's clock, and keeps it after its drawing is dropped. The picture of a chapter shows as soon as the chapter is drawn, also when the video is paused.
- Playback starts, and starts again after a seek, when 2 seconds after the position are ready (or the rest of the video, when less than 2 seconds are left). The ready part goes to the first cue with no sound, or to the first chapter with no drawing. The silence between two cues of a drawn chapter is ready. The build keeps 20 s to 60 s ready ahead.
- While it plays, playback holds at the position when fewer than 2 seconds after it are ready ([#1022](https://github.com/lucasavila00/aula/issues/1022)): a narrator that is slower than real time (a Phonon voice on a slow CPU), or a chapter that is not drawn yet. The hold is the state `waiting`, with the loading indicator and its reason. The sound falls to 0 in 10 ms where it plays, so it never plays up to a gap and never clicks. It plays again when 2 seconds are ready. The 2 seconds also cover a page thread that stops: the worklet plays the ready sound on its own thread.
- The seek bar shows the ready parts of the video (#1025): a lighter fill on each part that plays at once after a seek. The player makes one list of ready parts (`readyParts` in `src/timeline.ts`) for each new state of the build. The start rule, the wait, the limit of the worklet and the bar read this list, so the bar never shows a part as ready where a seek waits. A chapter that the build drops goes off the bar. While the build runs, moving stripes show the part that it makes now: from the end of the ready part at the position to the next ready part, in one chapter. With reduced motion, the stripes stand still. The label of the bar gives the time, the chapter and the state of the place under the pointer: "Ready", the text of the loading indicator for the part that is being made, or "Not made yet". The text of the slider says how far the ready sound goes from the position ("1:20 of 6:05, ready to 2:10", or "not ready").
- If the page's thread stops for longer than the ready part, the worklet stops the sound at the start of the first cue with no sound, with the same fall, and the player waits there.
- A seek only sets the position of the build. The narrator ends the requests that it has, and the build keeps their results when their chapters are in the kept part. Each request keeps its worker until it ends. The next request is the cue at the new position: the build applies the limit of the workers, so no cue waits in the queue of the pool, and nothing needs a cancel.
- When you choose another video, the build of the video before it stops after its request in progress, and the page drops its drawings and its sounds.
- When a video ends and the list has a next video, the player shows a button: "Next: 2. From Chapter Module to Video". A click chooses that video. The next video does not start alone: a build costs narration time.
- The screen stays awake while you want playback ([#931](https://github.com/lucasavila00/aula/issues/931)). The page plays its sound with Web Audio and draws on a canvas, so the system does not know that a video plays. So the page holds a screen wake lock (the Screen Wake Lock API, `src/wake.ts`) from a play to a pause, to the end of the video, to another video or to an error. The browser releases the lock when the page is hidden: when the page is visible again and the video still plays, the page takes a new lock. A browser with no API, or one that refuses the lock (no permission, low battery, an insecure origin), plays as before, with no error. In an `iframe` of another origin, the lock needs `allow="screen-wake-lock"` on the `iframe`.
- The browser or the system can stop the sound: a page in the background, a call, another app. Then the audio clock stops, and the position stays. While playback is wanted, the player asks the browser to start the clock again on that stop, and plays when the clock runs (so a return to the tab can continue with no click when the browser allows it). A click on play, on the picture, on a chapter or on the seek bar also starts the clock again. During an interruption, that start calls `resume()` so Safari can keep the call for the gesture, and the page keeps that same call until it settles (a new call after an await is outside the gesture). A later click starts a new unlock when an earlier out-of-gesture start is still waiting. A sound that the browser does not start is an error: the page shows it.
- When the build fails, the page shows the diagnostic with the `file:line:col` of the file, as the CLI does.
- When the chosen video id is not in the list (a draft that the list skipped, a changed id, a removal, or an empty list), the page shows "This video is not in the list" and keeps running. It does not crash. Choose another video in the list, or pass `--include-drafts` when the video is a draft. An empty list shows "No videos yet."
- Any other error stops the app: an error of the page, of a build step, of a cue or of a worker of the pool. The page stops playback and the builds, and shows an error screen in place of the whole page: the message, the `file:line:col` where it is known, the stack and a **Reload** button. Refer to [Errors](./development.md#errors).

## The order of the videos

The `index.ts` of the folder gives the videos and their order. A series lists everything it plays: it imports each video and each nested series, and puts them in `videos`. The page makes the numbers.

```ts
// course/index.ts
import { defineSeries } from "@beff/aula";
import startHere from "./start-here/index.ts";
import basics from "./basics/index.ts"; // defineSeries({ id: "basics", title: "Basics", videos: [rows, moves] })
import extras from "./extras/index.ts";

export default defineSeries({ id: "course", title: "A Course", videos: [startHere, basics, extras] });
```

```
A Course
1. Start Here
BASICS
  2. Rows
  3. Moves
4. Extras
```

- **Order.** The order of `videos` is the order of the list. No folder name and no file name changes it.
- **Name.** The name of a video is its `id` (`defineProject({ id })`): lowercase letters and digits, in words joined by one `-`. It is the URL of the video and its name in `aula check` and `--video`. Two videos of one series with one id are an error that names both ids and both titles. One video two times in a series is an error too. The title is a display string: titles can repeat.
- **Sections.** A nested series is a section: its `title` is the heading, and its videos come under it. A series in a series is indented a little more.
- **Numbers.** The number of a video is its place in the whole list. It continues across the sections. Do not write a number in the title: the page adds it.
- **Ids in the list.** The list shows the id of each video under its title, in small text. The id is the description of the button (`aria-describedby`); the name of the button is its number and its title.

The root is the folder argument. Point `aula web` and `aula site` at the folder of a video or of a series. A change to a series file shows without a restart, as other edits do.

## Draft projects

A draft is a video that is not complete: `defineProject({ draft: true, … })`. `aula check`, `aula web` and `aula site` skip each draft of the root `index.ts` unless you pass `--include-drafts`. For each draft that they skip, they print one line: `skipping <id> because it is a draft (pass --include-drafts to check it)`. If the page still has a draft's id selected (a stale tab or an old choice), it shows "This video is not in the list" and keeps running. Examples named `*-draft` (animatics in the docs) are finished fixtures. They are not drafts. They have no `draft: true`.

The page accepts some TypeScript that Node does not run. `aula check` and CI are the authority on what a chapter can contain.

## Edits

When you save a file, the page builds the projects again, without a reload, and keeps the playback position. It draws each chapter again, from the chapter that plays, and narrates only the cues that changed (refer to [The narrator](#the-narrator)). So an edit of a picture asks the narrator for nothing: the new picture shows after its drawing, and the sound does not stop. An edit of one paragraph gets one clock and one speech. A drawing that is equal to the old one does not change the video. When an edit moves or replaces a sound that plays, the sound plays from the same position: the old sound fades out while the new sound fades in. When the projects do not load, the page shows the error until the next change.

## The narrator

The page has one narrator: [aula-voice](https://github.com/lucasavila00/aula-voice), Kokoro's British English female voice `bf_emma`, distilled into a small model (refer to [Narration](./narration.md)). Both builds run it in a worker of the page. Only the place of its weight file is different:

| Build                | Where it runs                                                                                                                                                           |
| -------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `aula web`           | WebAssembly, in a worker of the page. The page downloads the weight file from the server (from the first byte of its HTML). Refer to [The model file](#the-model-file). |
| A site (`aula site`) | WebAssembly, in a worker of the page. The page downloads the weight file (34 MB) from its host (from the first byte of its HTML). Refer to [The model file](#the-model-file). |

In `aula web` and on a site, aula's engine runs the weight file, and misaki in the engine gives the phonemes.

- The download of the 34 MB weight file starts at the first byte of the HTML, in parallel with the entry script and the engine ([#590](https://github.com/lucasavila00/aula/issues/590)): the build writes an inline classic script into the `<head>` (`voiceScript` of `src/narrator/early.ts`, in the same Vite plugin as the splash) that takes the page's kept copy of the file, or calls `fetch` for it, and keeps the request in `window.aulaVoice`. The app reads that same request (`weights` of `src/services.ts`, with the progress that the splash shows), checks the SHA-256, and gives the bytes to each worker of the pool that runs a cue (a `SharedArrayBuffer` when the page is cross-origin isolated, else a copy), so the file is downloaded once. The workers of the cues start with the first cue, after the build finishes its first project and engine load (`loadBuiltProjects`), so they do not compete with the engine on cold load. The page compiles the engine one time and gives the compiled modules to each worker, so no worker downloads it again. The page narrates the first video when it opens: refer to [The page](#the-page).
- While the list of videos is loading, the sidebar shows `Loading videos…`.
- The loading splash (`packages/aula-app/src/splash/`) covers the page from the first byte until the first picture of the first video shows. The build writes it into `index.html` (a Vite plugin in `vite.ts`: an inline style, an inline classic script and `div#splash`), so it paints before the 3 MB script bundle and needs no file, in `aula web` and on Pages alike. It is a fixed layer over the page, with rows of a fixed height, so nothing moves when it fades out. It has four rows (App, Engine, Videos, Voice) and a line with what the page waits for, and the bar fills with the weights of the loads. The page tells it what loads: the build worker posts a `stage` message (`engine`, then `project`, from the `engineLoaded` callback of `loadBuiltProjects`), the page reads the weight file's download itself (the bytes, in the Voice row, from the start), the narrator worker posts `NarratorProgress` to the page (`start`, `ready`), and the page knows when the list of videos arrives. The model of the splash (`model.ts`) is pure and has tests; `splash.ts` only sets text and attributes. A script that does not load shows `The app did not load` on the splash (the inline script in the head), and the error screen replaces the splash with the page. The workers also write the load times to the browser console: `aula: narrator model loaded in 1.2 s`. A real failure still shows the error.

- The build keeps the clock and the speech of each cue of the chosen video while the page is open, by the words of the cue. After an edit, it narrates only the cues that changed. It starts at the cue that the player is at, then goes to the end, then makes the cues before it. So the part that you watch is ready first. A seek is not necessary: the page gives the position of the player to the build with each edit. When you choose another video, the build drops the clocks and the speech of the old one.
- The build compares each speech with the clock of its cue. A difference is an error that stops the app, with the text of the cue.

Each cue is a task on the page's worker pool (`packages/aula-app/src/services.ts`, [Development](./development.md#the-worker-pool)): the cue task of the CLI, on a Web Worker. A worker gets the weight file that the page downloaded when it runs its first cue. The build asks the page for the speech (`speak`) of each cue on a port (`portNarrator` of `src/narrator/port.ts`), and the page runs each one on the pool (`serveNarrator` of `src/narrator/serve.ts`).

## The voice setting

The player has a voice setting ([#934](https://github.com/lucasavila00/aula/issues/934)): "Use recommended" (the default: the project's `recommendedNarrator`, else aula-voice) or one voice that the page can run. The cog button of the controls opens the settings menu ([#987](https://github.com/lucasavila00/aula/issues/987)); its Narrator row shows the setting ("Auto · <name>" for "Use recommended", else the name of the voice) and opens a dialog of the voices: "Use recommended (<name>)", then the voices in groups by accent (British English with aula-voice first, then American English), each with its name, its gender and its description. Each row of the menu is one line, and the menu is as wide as its longest row, up to a maximum: a value that is too long ends with "…", and the full text ("Narrator: Auto · aula-voice") is the name and the tooltip of the row. In the dialog, the name of each voice is one line, and its description wraps under it. The menu and the dialog work with the keyboard (Escape closes them and gives the focus back to the cog). The choice is kept in memory only: a reload goes back to "Use recommended". A change does not reload the page: the build makes the video again with the new voice, from the place that plays. The build tag in the footer names the voice that plays.

- **Where Phonon runs.** Only on a cross-origin isolated page. Another page runs only aula-voice, asks for no Phonon file and shows no setting.
- **The load.** The page downloads the files of a Phonon voice when the first cue of that voice needs them, from the host of the Phonon files (or from `aula web`'s server), keeps them in Cache Storage and shares them with the workers. While playback waits for the voice, the loading indicator shows "Loading the voice <name>… <n>%" during the download, then "Starting the voice <name>…" while a worker loads the model and makes its first answer, with a "Cancel" button. "Cancel" sets the choice to aula-voice. The indicator and the toast show the name of the voice (`NARRATORS`), not its id.
- **A pick.** A pick in the menu is one wait at the place that plays: the sound of the old voice stops at once, and the player waits there until the new voice speaks there (the download, the start, the drawing, the speech). Then playback goes on, if you wanted it: when the new voice has the chapter of the place and 2 seconds of the speech of the next chapter. The speech of a chapter can take longer than the rest of the chapter before it (a title card has a few seconds), so a start with less would wait again at the next chapter. "Cancel" during the download, or a failed download (a toast says what failed), keeps the old voice, and playback goes on from the same place.
- **Threads.** The first cue of a Phonon voice runs on a worker of its own with Phonon's thread build (task module `cue-threads`), so the first sentence plays sooner. The other cues run on the pool with the one-thread build, as in the CLI. Both builds give the same samples (`tests/pool.spec.ts` of web-tests). The thread build is a pnpm patch of `phonon-tts` until upstream exports it ([#968](https://github.com/lucasavila00/aula/issues/968)).

## Cross-origin isolation

A narrator can use WebAssembly threads only in a cross-origin isolated page (`crossOriginIsolated` is true, so the page has `SharedArrayBuffer`). A page is isolated when its responses have two headers: `Cross-Origin-Opener-Policy: same-origin` and `Cross-Origin-Embedder-Policy: require-corp`. Each aula page tries to be isolated, on each host ([#933](https://github.com/lucasavila00/aula/issues/933)). The code is in `packages/aula-app/src/isolation/`.

- **The rule.** Where aula serves the page, the server sends the headers. `aula web` sends them on each response (`send` of `packages/aula-cli-src/src/web/server.ts`), with `Cross-Origin-Resource-Policy: same-origin`, so its page is isolated on its first load. A static host, such as GitHub Pages, cannot send headers. There, a service worker adds them: `isolation.js` at the root of the app's output (`isolation-worker.ts`, written by `vite.ts`). A later server or player uses the same module: the server sends the three headers, and the page runs `register.ts`.
- **One policy.** `require-corp`, in all browsers (Safari has no `credentialless`). It blocks each file of another origin that has no CORP or CORS header. An aula page loads the app, the media of `embed` and `m.Image`, the fonts and MathJax from its own origin. It loads the weight file and the music stems from their hosts with `fetch` (CORS), and the hosts send `Access-Control-Allow-Origin: *`. A path of a chapter cannot be a URL (`asset-path`), and `packages/web-tests/tests/isolation.spec.ts` checks that each request of the page goes to the origin of the page or to a host.
- **The worker.** It leaves each request to another origin to the browser, which does the CORS check. It adds the three headers to each response of the site, and gives the same status and the same body stream (never a buffer), so a range request keeps its 206. It keeps no cache and has no app code: an old worker after a deploy only adds the same headers.
- **The reload.** The inline script of the page's head (`voiceScript` of `src/narrator/early.ts`) first calls `registerIsolation` (`register.ts`). On the first visit to a static host, it registers the worker at the site root (from `document.baseURI`, so the page of a video is in its scope). When the worker controls the page, the page loads again one time. The flag `aula-isolation-reload` in `sessionStorage` makes sure that the page loads again at most one time in a tab, isolated or not. On the load that will load again, the page does not start the download of the weight file, so the first visit downloads it one time.
- **The fallback.** The page cannot always be isolated: a private window of Firefox, a hard reload (it skips the service worker), a failed registration, a browser with no service workers, or a page in a frame of another site (that site must be isolated and give `allow="cross-origin-isolated"`: aula does not try). Then the page loads one time and runs as it is. It never fails for this reason, and never loads again two times.
- **The signal.** The app reads `crossOriginIsolated` one time at the start, from the entry file, as `isolated` of its services (`src/services.ts`). It is the one value that says if a narrator can use threads. aula-tts has one thread and does not use it.

## A site

`aula site <folder> <out>` makes a website of a video or a series, as plain files, for any static host ([`site`](./cli.md#site)). The public website is one: the Pages workflow runs `aula site projects/` on each push to `main`, so the page lists the videos of `projects/index.ts`, in the [order of its `videos`](#the-order-of-the-videos). A new real video is on the page after it is added to `projects/index.ts`. The examples of `examples/` are not on the page.

Only the output folder as a whole is the output. Its files and names can change (for example #956 moved the narrator weight file and the stems to their hosts). Deploy or host that folder; do not depend on a particular file name inside it. The page title is the title of the root `index.ts`. With `--base`, the command sets the `<base>` of the page. No raw `.ts` source tree is copied.

The browser bundles no code. `aula site` bundles the workspace once in Node with the same helper as `aula web` and builds the same video list for the same folder (`site.test.ts` checks it for `examples/series/`). The page opens the site at start, renders the sidebar, and chooses the first video, paused at 0:00.

Each video has its own URL: `<site>/<video>/`, where `<video>` is the id of the video. aula never makes, changes or redirects an id: the author keeps the URL of a video stable. `aula site` writes `<out>/<video>/index.html` for each video. It is the same app, with a `<base href>` at the site root (`../`, or the `--base` path), so it works under any base path on any static host, with no server rewrite. Its `<title>` and `og:title` are the title of the video, and its `og:description` is the first paragraph of the video, so a link in a chat shows the name of the video.

- The page of a video opens that video, ready to play. The browser starts the sound only after a click, so the video waits for a click on play.
- A click on a video (in the list, or on **Next**) changes the URL of the page to the URL of that video. The back and forward buttons of the browser move between the list and the videos. The list (the site root) chooses the first video, paused.
- A path that is not a file of the site gets the host's "not found" page (404), in `aula web` too: the site has a page for each video, and no fallback to a page.

After a deploy, a page from the browser's cache reloads itself one time, and gets the new build. A tab that was open during the deploy can stop with an error when it loads a file later: reload it.

## The model file

The weight file and the music stems are not in the site and not in the npm package (#956). Each family of files has one host, which serves a file at `<host><sha256>/<file>`:

- aula-voice's weight file: `https://lucasavila00.github.io/aula-voice/models/aula-voice/` (`AULA_VOICE_HOST`).
- The stems: `https://lucasavila00.github.io/aula-ost/stems/` (`MUSIC_HOST`).

The page (`packages/aula-web-pages`) loads the files from the hosts. On `aula web`, it loads them from the server, at `/aula-assets/<sha256>/<file>` (`SITE_ASSETS`, as a site of `aula site --copy-assets`): the server serves them from the CLI's asset cache, so `aula web` works with no network. The first request for a file downloads it from its host and checks its SHA-256, as the CLI does.

The page keeps each file in Cache Storage by its URL (`packages/aula-app/src/asset-cache.ts`, [#961](https://github.com/lucasavila00/aula/issues/961)). A host such as GitHub Pages sends `max-age=600` and a new ETag after each deploy, so the HTTP cache alone downloads the files again. The page checks the SHA-256 of a download before it keeps it (`packages/aula-app/src/asset-check.ts`). A wrong file is an error. The URL holds the SHA-256, so a kept copy is never old, and a new model gets a new URL (#623). A page that is not a secure context (for example `aula web` on a LAN address over http) has no Cache Storage and no SubtleCrypto: it uses the network only, and does not check.

The build loads the stems of the bed of the chosen video before its first play (only the stems that its seed picks), and the player waits for them. Refer to [Narration](./narration.md#the-music-bed).

A site that must work with no outside host is #958.
