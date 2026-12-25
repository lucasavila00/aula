# Web app and site

The web app builds and plays the videos of a repository in the browser. For the viewer, refer to [Watch and change](https://lucasavila00.github.io/aula/docs/watch/).

`aula build <out>` writes the app and the videos as static files ([A site](#a-site)). Any static file server serves them, on a computer or on a host. The page narrates in the browser, or plays the final sound that `aula build --prebuilt` put in the site. The host of a site of `--prebuilt` must answer range requests (`206`).

## The page

- Supported browsers: Chrome and Edge 132, Firefox 134, Safari and iOS Safari 18.2, and later.
- A package that a video imports must be in the `node_modules` of the repository or of the video.
- No sound plays before a click. The browser does not allow it.
- An error stops the app and shows the error screen. An error in the code of a video does not get to the page: `aula build` prints it and writes no site.
- The page does not show timing warnings. Run `aula timeline` to see them.
- After an edit, run `aula build` again. The page shows the change after a reload.

## The order of the videos

The entry module gives the videos and their order. It exports one of three values:

- `AulaLibrary({ id, title, description, series })`: the site is a library. The root shows the page of all videos, with one row for each series. The page calls a series a playlist.
- `AulaSeries({ id, title, description, videos })`: the site is one series. The root shows the page of the series.
- `AulaVideo`: the site is one video. The root shows its player.

```ts
// course/index.ts
import { AulaLibrary } from "@beff/aula";
import basics from "./basics/index.ts"; // AulaSeries({ id: "basics", title: "Basics", videos: [rows, moves] })
import extras from "./extras/index.ts";

export default AulaLibrary({ id: "course", title: "A Course", series: [basics, extras] });
```

- A library holds only series. A series holds only videos.
- The order of `series` and `videos` is the order of the site. Folder and file names do not change it.
- To keep a video out of the site, remove its line from `videos` and its import.
- The `id` of a video or a series is its URL. The ids of a repository are one namespace: two with one id are an error. Titles can repeat.
- The number of a video is its place in its series. Do not write a number in a title.
- The page of a video has a link up to the page of its series.

## The settings

A page is prebuilt or dynamic:

| Page | Where | Narrators that it offers |
| --- | --- | --- |
| Prebuilt | aula-cloud, and a site of `aula build --prebuilt` | Only `theme.narration.prebuiltVoices`. With one, the settings menu has no **Narrator** row. |
| Dynamic | A site of a plain `aula build` | The voices that the browser can speak. The player ignores `prebuiltVoices`. If the site does not have the initial narrator, the player shows an error and opens Narrator for a different pick. |

The player has eight settings: narrator, captions, caption colours, spoken word, speed, pauses, music mix and mode. A setting has the video's value until the viewer picks another. It comes from the theme:

| Setting                       | Theme field                                                     | Default                                                                                                           |
| ----------------------------- | --------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| Narrator                      | `theme.narration.narrator`                                      | the initial voice (the default voice of the language by default: `aula/george`, `aula/dora-pt` or `aula/dora-es`) |
| Captions                      | `theme.captions` (`on`, `size`, `colors`)                       | on, medium, white on dark                                                                                         |
| Pauses                        | `theme.narration.paragraphPauseSeconds`, `sentencePauseSeconds` | [Pauses](./narration.md#pauses)                                                                                   |
| Mode                          | none                                                            | the browser's mode                                                                                                |
| Spoken word, speed, music mix | none                                                            | off, 1×, aula's mix                                                                                               |

- The speed is 1× to 2×. Only the speech goes faster, with no change of pitch.
- The pauses, the speed and the music mix change only the player. `aula export` always uses the theme, 1× and aula's mix.

The page and the bars around the picture have the same colours for each video.

## A site

`aula build <out>` writes a website of the repository as static files ([`build`](./cli.md#build)).

- Deploy the whole output folder. Do not depend on a file name inside it.
- The root of a library is the page of all videos. Each series of a library has a page at `<site>/<series>/`.
- A video is at `<site>/<video>/`, where `<video>` is its id. aula never changes or redirects an id: keep ids stable.
- Each video also has two views:

| View     | URL                |
| -------- | ------------------ |
| Article  | `<video>/article/` |
| Slides   | `<video>/slides/`  |

- The article has a **Markdown** button, which shows its text as Markdown. `llms.txt` at the root lists the articles.
- A URL opens a page, never a slide, a chapter or the Markdown view.
- A path that is not a file gets the host's 404. There is no fallback page.
- `--base <path>` sets the `<base>` of the page. URLs are relative, so no base is needed on most hosts.
- A plain `aula build` writes no picture. The site draws its thumbnails in the browser. An error in a thumbnail stops the build, as in `aula check`.

### The files of a site

| Path                                                                         | What it has                                                                                                                                                                                            |
| ---------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `aula-npm/`                                                                  | The player: its scripts and data in `assets/`, `full-<hash>.html` and `lite-<hash>.html` (two pages for aula-cloud), and the license texts (`third-party-licenses-<hash>.md` and the folder `third-party-licenses/`). The same files for each repository. |
| `aula-cdn/<key>`                                                             | A copy of a CDN file. Only with `--copy-cdn`, and not with `--prebuilt`. The path is the key of aula's CDN: `<prefix><name>-<hash>.<ext>`.                                                                                        |
| `aula-mix/<hash>` | The saved scene and the final sound of one chapter by one voice, a picture of a scene, and the times of one video. Only with `--prebuilt`. |
| The pages, `site-<hash>.json`, `<video>/`, `llms.txt` | Always. |
| `isolation-<hash>.js` | The service worker of [cross-origin isolation](#cross-origin-isolation). Not with `--prebuilt`. |

A `<hash>` is of the content of its file: new content has a new name, and the content of a name never changes. Only the pages and `llms.txt` have a fixed name.

Files that name each other in a circle are an exception: the hash of each is of the content of all of them. New content in one gives each of them a new name.

`isolation-<hash>.js` stays at the site root: a service worker controls only the pages below its own folder.

The bundle of a video has these files:

| Path                                | What it has                                                                                                                                                |
| ----------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `<video>/aula-bundle-<hash>.json`   | The manifest of the video. The site list gives its name.                                                                                                   |
| `<video>/script-<hash>.json`        | The narration script: the text of each paragraph, with the reading of each word. The player speaks and shows it, and does not make it again. Not with `--prebuilt`. |
| `<video>/code/<name>-<hash>.js`     | The code of the video, and a module for each package that the player gives it. Not with `--prebuilt`. |
| `<video>/code/<name>.js-<hash>.map` | The source map of a code file. Not with `--prebuilt`. |
| `<video>/media/<path>-<hash>.<ext>` | The files that the code of the video imports: pictures, clips and fonts. `<path>` is the path in the repository. The manifest gives the file of each path. With `--prebuilt`, only the clips and the pictures of the `embed` items. |

- A bundle folder has the same bytes at every URL. Its code names no path of the site: the player gives it its packages. The site list gives the URL of each bundle folder, so a bundle can be at any path or on another host. A bundle on another host needs the CORS and `Cross-Origin-Resource-Policy: cross-origin` headers.
- The player reads only a manifest of its aula version. Another version is an error: make the site again with the same aula.

### A new version of a site

Each page of a site of `aula build` has the version of the site: a hash of the names of the files of the player and of the videos. A person can have a page open while the host gets a new version:

- When the person opens another page of the site, the player compares the versions. The browser loads the page in full if they are different.
- When a file is missing, the player compares the versions for the open page. The page loads again if they are different, with the same video and view, and the video starts from its start. If they are the same, the error screen gives the file.

The host does not have to keep the files of an old version.

### Cache headers

| Files                                   | `Cache-Control`                                                                      |
| --------------------------------------- | ------------------------------------------------------------------------------------ |
| Each file with a `<hash>` in its name   | `public, max-age=31536000, immutable` (`private` if a person must sign in to get it) |
| The pages (`index.html`) and `llms.txt` | `no-cache`                                                                           |

### A prebuilt site

The browser makes no speech and mixes no music on a page of `aula build --prebuilt`. So the site has no code and no model of a voice, no G2P, no music stem and no `isolation-<hash>.js`, also with `--copy-cdn`. Its pages need no special header, and they load one time. When a sound is missing, the page shows the error screen with the name of the file. No other voice replaces it.

### Cross-origin isolation

A page whose browser speaks needs cross-origin isolation. A static host cannot send the headers, so a service worker (`isolation-<hash>.js`) adds them, and the page reloads once. When the page cannot be isolated, it shows an error screen and plays nothing.

## The model file

The weight file of the narrator's aula voice (aula-voice, about 20 MB, Apache-2.0), the G2P of the language (about 3 MB, CC BY-SA 4.0) and the music stems are not in the site or in an npm package.

- `aula check`, `aula export` and `aula build --copy-cdn` download them into the asset cache ([Files](./cli.md#files)). A failed download stops the command.
- The page of a plain `aula build` downloads them from aula's CDN.
- A page of `aula build --prebuilt` downloads none of them.
- `aula build --copy-cdn` copies them into `aula-cdn/<key>`: the default aula voice of the repository's language, the voices in `bundle.voices` of `aula.json` (including their aula voices), the files of the G2P of the language, and the stems of the videos. A voice that a video uses and that `bundle.voices` does not list stops the command. With `--prebuilt`, it copies none of them.
- The page keeps each file in Cache Storage and checks its SHA-256. A page that is not a secure context (http on a LAN address) has no Cache Storage and does not check the SHA-256.
- The G2P loads when the voice first speaks. A failed download stops the app. There is no fallback voice.
- A page loads MathJax (1.7 MB, in the files of the player) only for a video or a thumbnail with a formula (`m.MathTex`, `m.Tex` and what uses them). The check of `aula build` finds the formulas.
