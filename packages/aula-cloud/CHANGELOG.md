# @beff/aula-cloud

## 0.48.0

### Minor Changes

- 1c7e6f0: A build is one thing: one row, one result file and one page, `/projects/<project>/builds/<commit>/<n>`. **Retry** makes the build again from the start, and makes only the audio that the install does not have. The build ids are `<project>@<commit>/<n>`, and the MCP tool `retry` takes `build`. The app and the MCP tools say build, and no longer pipeline.

  Reset the install of aula-cloud and push the projects again. The deploy makes the Container application `aula-cloud-builder`. Delete the application `aula-cloud-pipeline`, which has no use now: `npx wrangler containers list` gives its id, and `npx wrangler containers delete <id>` deletes it.

- 6d43f88: aula-cloud gets the player of a video from npm, one time for each version of aula. The player files are at `/aula-npm/<aula version>/`. A build with an aula that aula-cloud already has does no work for the player, and a repository cannot change its player. The package `@beff/aula-cli` lists the files of its player in the field `aulaPlayer` of its `package.json`, and `aula build --json-metadata` does not write `npm`.

  Reset the install of aula-cloud and build the videos again with this version of aula.

### Patch Changes

- a08de85: The error screen of the web app has the same look as the dialogs. The main buttons have one flat colour. The videos play in the new design of the player.

## 0.47.0

### Minor Changes

- 4684c1d: The profile menu of the web app has **About**. It shows the version of aula-cloud and the commit of aula that it was built from, with a link to the commit on GitHub. **Copy** copies both for a bug report.
- 04f26f0: Migration files make the tables of the D1 database. The Worker does not make them. Each deploy has a new command: `npx wrangler d1 migrations apply DB --remote --config .aula-cloud/wrangler.jsonc`. On the first deploy, run it after `npx wrangler deploy`. On each later deploy, run it before `npx wrangler deploy`. Add the command to your `deploy.yml`, as in `example/`. An install of an older release needs a reset: delete it and deploy it again.
- 60a1fc2: The pages of aula-cloud load faster. A page sends its requests to the database, the file storage and git at the same time, and it sends each request one time. The Drafts tab reads the builds of all the drafts with one request.
- b8dc302: `aula-cloud.jsonc` has the optional field `placement`: the cloud region that is nearest to the D1 database of the install, for example `"gcp:us-south1"`. The Worker then runs near its database, and the pages of an install whose database is far from its people load faster. `OPERATING.md` shows how to find the region.
- 4903b7f: A pipeline runs `aula build` to make the site of a commit. The list of builds, `list` and the errors name that step `aula build`.

  It builds only a repository whose `@beff/aula-cli` is this release or later, because an older one has no `aula build`. An older version fails with one line that names the version to use.

- 996fd8a: The draft page and the version page have the same two tabs: **Changes**, the default, and **Videos**. The Videos tab has its own URL (`?view=videos`). It shows each video with its thumbnail, its length and its numbered chapters with their start times. A click on the thumbnail plays the video, and a click on a chapter plays it from that chapter. **Publish** and **Close** are in the header of the draft page. When the newest build failed or runs, a banner links to its build page, and Publish is disabled. Outside code mode, the pages show no commits. The version page links to its draft by the name of the draft.
- e707b79: The English aula voice is now `aula/george`, a British male voice (aula-voice v0.0.1-george, taught by Ming-3.0-tts, MIT). It is the default voice of `en`. `aula/emma` is removed: change `aula/emma` to `aula/george` in your themes. The weight files of the three aula voices are new (20.3 MB each): aula downloads them again one time.
- cf95815: The home page shows its three levels clearly: the title **Projects**, one white panel for each project, and one row for each playlist with its videos. The page of a project shows its playlists in the same rows.

  **New project** opens a dialog that asks for the name only. The address of the project follows the name, and **Edit** changes it. The page of a new project has two steps: the address that connects Claude to the app, and a sentence that asks for a video, each with **Copy**.

  The web app says "playlist" in place of "series". Each page has a light grey background, with its lists and tables on white. A row with one tab does not show.

- 28b8298: The music is easier to hear, and it is at the same distance under each voice. aula measures the loudness of the narration, and puts the music 26 LU under it while the narrator speaks, and about 16 LU under it in a long pause. In the player's Music panel, "Level (dB)" is now "Under the voice (LU)". The player ignores a music mix that it kept before this version: set it again.
- 9185645: The narrators of a video are in its source (`theme.narration`) and the voices of the install. To change them, edit `theme.narration` and push. The watch page has no narrator panel, the MCP tool `narrators` is removed, and a pipeline no longer changes the narrators of a built commit. The viewer picks any pre-narrator in the voice menu of the player.
- e64d5c0: With **Code mode** off, the web app shows no branch, no commit hash and no pipeline id. The Drafts table, the page of a draft, its history and the page of a change show the name of the draft only. The page of a build shows the name of its draft or the number of its version, its state, the failed step, the error text and **Retry**. A refused **Publish**, **Close** or **Retry** and an error page say why with no id.

  The card of `show` shows the name of the draft, with no branch and no base commit, and its link is **Open in the app**. The text that the MCP tools give to the agent keeps the ids.

- ad8236e: A build has one Container, with 4 CPUs. It makes the site and then the audio of the new sentences, with the aula that the repository installed. The speech service of the Container speaks only the new sentences of that build.
- 47322a0: The web app has one control for each action. **Rename** and **Archive** of a project are only in the **⋯** menu of the project. **Publish** and **Close** are only on the draft page, and **Retry** is only on the build page. The options menu of the top bar keeps **Rename draft**.

  On a phone, a long name in the options menu is cut, and does not go past the edge of the screen.

- 6516106: A project has a name and an ID. The pages, the top bar and the cards of `show` show the name. The git URL, the links and `aula.json` have the ID, which never changes. The menu of a project has **Rename**, which changes only the name. The MCP tool `remote` has the optional argument `name` for a new repository, and `list` shows each repository as `<name> (<id>)`. A project with no name shows its ID.

  A draft is renamed in the same way: **Rename draft** in the menu of the top bar opens the same dialog. The name in the top bar is plain text.

  On a desktop, the dialogs of **Rename** and **Archive** are a centred box, not a sheet as wide as the window.

- eaf5a69: The top bar has one rule. On the page of a video, it shows the name of the video. On every other page of a project (a draft, a version, a commit, a build), it shows the name of the project. The heading of the page says which draft, version, commit or build it is. The options menu of a video of a draft has a link to the draft.

### Patch Changes

- bb55fa5: The pages of a commit and a version fit a phone: a long commit hash or pipeline ID breaks to the next line. The links of these pages, and of the page of a build, have the look of the other links of the app.
- e74057e: The tables of the builds and of the deployments fit a phone: the project and the commit are under the draft, and the time stays on one line. The **Builds** and **Deployments** pages of a project have no **Project** column.
- 0d904dd: The card of a video in the chat shows each draft name one time. When two drafts with the same name were at the commit of the video, the card showed the name two times.
- c6338d6: The **Play** button of the video card in the chat shows the play icon of aula. The icon has the same look on each system.
- 2cb7a1b: The name of each file of aula's CDN has a hash of its content: `<name>-<hash>.<ext>`, for example `aula-voice-<hash>.avw`. The files below `aula-cdn/` of a site have the same names. aula checks the full SHA-256 of each download.
- 81bcd9a: In the list of changes, the badges **Picture changed** and **Narration changed** are light grey, as the badges **Closed** of a draft and **not built** of a commit. The buttons that open a video, a chapter or the unchanged paragraphs are 28 px high or more.
- fe40545: The web app has aula's mark as its favicon and as the home button of the top bar.
- 366519b: The **Code** tab of a project, with its commits and the history of a file, works in a browser with an ad blocker. The web app reads commits at a URL that the public block lists do not stop.
- 048902a: The file names of the script and the style of the web app have a hash of their content: new content has a new name.
- 5652b87: The name of the picture of a video has a hash of its content, so a browser keeps the picture.
- 8078c5b: The browser keeps the script and the style of the web app for one year, and Cloudflare serves them with no run of the Worker. Each full load after the first is faster.
- 3daaacf: The web app loads its page in full when a file of its code or of the player is missing and the server has a new version. The video starts at the same time. With the same version, the page shows the error. The card in a chat asks for the player again one time when a file of it is missing, and then shows the error and the link "Open in the app".
- d66e162: On a phone, the code diff starts in the **Unified** layout, so the new code has the full width. The menu of the diff still changes the layout.
- 595c392: The name of each script of the player has a hash of its content (`aula-npm/assets/index-<hash>.js`), and the folder of the build is gone. A host can keep each file with a hash in its name for one year, and asks again only for the pages and `llms.txt`. `aula dev` and aula-cloud send these headers.
- b685563: The focus ring of a tab, of a version and of a commit is complete for a person who uses the keyboard. Before, the box around it cut two of its sides.
- 8f956e5: On a phone, the text of the options sheet of the top bar has the same size on each page. On the page of a video, it was smaller.
- dc2af9b: A row of videos has an arrow at its left edge too, when it has videos past that edge. The new arrow moves the row back.
- f780293: On a phone, the **⋯** menu of a project stays on the line of its name, on the home page and on the page of the project. A long ID breaks to the next line, and does not make the page wider than the screen.
- 92812fd: The **History** tab of a project is third in both modes: code mode adds **Code**, **Builds** and **Deployments** after it. On a phone, the row of tabs opens at the current tab.
- 1096594: Publish in the web app now stays on the draft page, which shows Published and the version that it made. It does not open the new version page.

## 0.46.0

### Minor Changes

- 1f1e3b1: aula-cloud builds only a repository whose `aula.json` sets `cloud`: the step `site` refuses another with `aula.json has no cloud: set "cloud": "<APP_URL>"`. A cloud build pre-narrates only cloud voices. A local voice (`aula/…`, `phonon/…`) narrates live in the full player, so its cues are work and storage for nothing. When `aula.json` sets `cloud`, `aula check` and `aula site` refuse a local voice in `preNarrators` with `cloud-local-pre-narrator`. The narration step of aula-cloud and the MCP tool `narrators` refuse it too, before any narration. The web app offers only cloud voices as narrators. The examples and the error hints name only cloud voices.

### Patch Changes

- 1ded74d: The web app shows a build as one item: its state, its errors and one Retry, which runs again from the first step that did not pass. The pipeline steps, their times and their "Run from" buttons show only in code mode.
- 0c23826: The draft page of the web app shows the draft as it is now by default: each video of its newest passed build, with its title, its chapters and its links. The diff against the base is the second view, Changes.
- a254bf3: The web app: the Error button of a failed draft or commit opens the page of its newest build, with the failed step and its error text. The project page has no History button in its title row: the History tab opens the same page.

## 0.45.0

### Minor Changes

- 1adccdc: The aula-cloud web app has one typed declaration of its pages and actions (`aula-inertia`). The Worker checks each action body and each page query, and the web app checks the props of each page: props of the wrong type show the error screen with the name of the page and of the prop. The actions moved to `/actions/…` paths with a JSON body (for example `/actions/draft/publish` with `repository`, `branch` and `commit`); `POST /projects`, `DELETE /projects/<repository>`, the actions on a draft page, `/repositories/…/retry`, `/preferences` and `/logout` are gone. The diff of a video of a draft is at `/projects/<repository>/changes/<video>/<draft>`, and the diff of a video of a version at `/projects/<repository>/history/<n>/changes/<video>`.
- 020624f: aula-cloud stores and serves each file of a site by the first folder of its path. The player in `aula-npm/` is public at `/aula-npm/<id>/` and at `aula-npm/` of each site. aula's CDN files are public at `/aula-cdn/<key>` on the app and the media origin. Every other path is behind sign-in. In R2, the player is at `npm/blobs/<sha256>` and `npm/<id>.json`, and a CDN file at `cdn/<key>`.

  The metadata file of `aula site --json-metadata` (contract 1) names the player as `npm` (`id` and `lite`) and the CDN files as `cdn`. The host data `aula-host.json` names the base URL of the CDN files as `cdn`. A build sends `aula-npm/` only when the install does not have the player `npm.id`, and the Worker refuses a player whose files do not have that id. With `cloud` in `aula.json`, the CLI and the pages load the CDN files from `<cloud>/aula-cdn/<key>`.

- 961e8fa: Each build has a pipeline with site and narration steps. Retry resumes at the first step that did not pass. Use the pipeline page or give the retry tool a pipeline id and an optional starting step. Reset the install before deploying this release.
- f50fd1b: Publish keeps the draft commit and the base of the reviewed changes in each version. Give the MCP tool `publish` the `commit` and `base` from `list` (`none` for the first base). If `main` moved, merge it into the draft, push and review the new changes before you publish.
- c564695: A draft of aula-cloud is a branch with a name. The branch is its id in git, and the name is what people read. The first push of a branch names the draft from the subject of its first new commit. A person renames the draft on its page in the web app, with a click on the name in the top bar. The name lives in the D1 table `drafts`, which is made on first use; a draft with no row shows its branch.

  The MCP tool `publish` takes no title: the title of the new version is the name of the draft at publish time. The web app has one **Publish** button, with no title field. The MCP tool `list` shows each draft as `<name> (<branch>) @<commit>`.

- 64cd073: Select cloud voices for builds in `aula-cloud.jsonc`. When `aula.json` sets `cloud`, choose an enabled cloud voice as the initial narrator and include it in the prepared voices. Both players use the saved audio.
- 6503725: A CDN file now has one URL shape: `<origin>/aula-cdn/<key>`. The origin is aula's host, or the `cloud` of `aula.json`. This is a breaking change: old URLs of aula's host at `/<key>` are not used. The old files stay in R2 and in the manifest, and nothing reads them.
- 40b0cf3: aula-cloud stores its pipelines with generic types: each step is one entry of `StepTypes` and one name in a plan of `PLANS`. The step rows, the step files (`pipelines/<pipeline id>/steps/<step>.json`), the pipeline file and the states follow from them. An install resets its pipeline data.
- 518e8b4: Build sites without audio. Use aula narrate to make missing cues and choose the initial narrator and pre-narrators for each hosted video. The full player also offers live voices.
- c546cdf: `aula build` is removed. `aula site <out>` is the only command that makes a site.

  `aula site` takes optional cloud arguments. Each is independent of the others. `--narration <url>` narrates with the voice of that aula-cloud install. `--json-metadata <file>` writes the metadata file of contract 1, with the snapshot. A check error is then not a failed command. `--thumbnails <folder>` writes a PNG of each video into `<folder>/<id>.png`, and the metadata file names each path.

  A plain `aula site` works as before. It draws no picture.

  The cloud build runs `npm ci` and one `aula site` command:

  ```sh
  aula site dist --narration http://narration --json-metadata aula-build.json --thumbnails /tmp/aula-thumbnails
  ```

  The Worker reads each thumbnail from the metadata file. It stores each PNG at the same R2 key as before.

- 115d26b: Contract 1 makes `thumbnail`, `times.narration` and `narration` required. A field with no value is `null`. It is never absent.

  `aula site --json-metadata` writes each of the three fields. Without `--thumbnails`, `thumbnail` is `null`. Without `--narration`, `times.narration` and `narration` are `null`.

- 1fb50bc: `aula site --narration` now only turns narration on. It takes no URL.

  `--narrator-url <url>` is the base URL of the narration service of the host. It needs `--narration`. `--narrator-url` without `--narration` is a wrong argument.

  The host command is:

  ```sh
  aula site dist --narration --narrator-url <url> --json-metadata aula-build.json --thumbnails <folder>
  ```

### Patch Changes

- b3caca7: Check for unused and unreachable code in the TypeScript packages. Video and kit code keep the same checks.
- 6516c73: The profile menu of aula-cloud now says Code mode. The page data, the `POST /preferences` body and the D1 column use the names `codeMode` and `code_mode`. The project is v0. There is no migration. After a deploy, a person turns Code mode on again.
- e41fc4c: The D1 tables of aula-cloud use one name for each thing. The `jobs` table names the repository `repository`. The archive time is `archived_at`. The project is v0. There is no migration. Reset the install of aula-cloud after the deploy (ADR 27).
- f08f5dd: The Drafts page of aula-cloud is one table. The columns are Draft, Id and Updated. A state dot sits before the name. A row opens the draft page. The draft page has an Open player button. That button opens the site of the draft. A site with more than one video shows its list of videos at `/r/<repository>/@<commit>/`.
- 7f65083: An error answer of the aula-cloud web app to a visit inside the app is now an Error page with the top bar and the message, and the same HTTP status. A request outside the app keeps the plain text answer.
- 5c8bcc4: Keep the start time of a video and the selected app tab through sign-in. A link to a single-video commit also starts at the requested time.
- 2366a54: Recover the site snapshot after a pipeline restart so a passed build remains available for publishing.
- 49bbd00: The player, the playlist and the pages of aula-cloud draw each icon from one `Icon` of aula-ui. A name that is not in the list is a type error. Each icon is an inline SVG.
- 306b6c8: Show each prepared voice once. When a site lacks the initial voice, show an error and let the viewer choose an available narrator.
- b50ee9c: The Changes section of a draft and of a version reads as text: the narration with its changed words, and a Picture changed mark. The snapshot has a picture hash, and `aula diff` gives paragraphs.
- 699bb6f: Every tab of the aula-cloud web app has an icon. The shared Tabs component requires an icon on each tab. The Code tab uses a code icon.
- c0e43a2: The version page now reads the versions of main from git when its cache does not have the version yet, for example right after the first publish.
- 6c5ced5: The top bar of a video link of aula-cloud now fills the window. The home icon lines up with the left edge of the player. The avatar lines up with the right edge of the playlist. The other pages of the app keep the centred bar.
- 62e7ba5: The top bar of a published video names the project and the video. A video pinned to a commit names the project and the video. With Code mode on, that pinned video also names the draft or the version. The build pages, the version pages and the History tab keep their path.
- 5368a08: The Worker of aula-cloud has one capabilities bag: the clock, the network, and the bindings of workerd. Each function that needs I/O takes that bag and reads from it.

## 0.44.0

### Minor Changes

- 5dd933c: Each build job that is not ended has one owner, its Durable Object `Job`, and one deadline. A push whose event never comes ends `stopped` after 2 minutes, a build that waits for a free slot ends `stopped` after 60 minutes, and a build that runs for more than 60 minutes ends `stopped`: Retry builds it again. The states are `accepted`, `queued`, `running`, `passed`, `failed`, `refused` and `stopped`; `waiting` is gone. An ended job never changes. `list` says "not started", "in the queue", "the build stopped: retry the job …" and "not built". The D1 table `jobs` has `created_at` and `queued_at` in place of `started_at`: delete the install and deploy it again (ADR 27).
- 296de1a: aula-cloud and the aula of a video talk through contract 1, which has a build API and a player API. Refer to `reference/build.md` of `@beff/aula-method`.

  - `aula build` needs both `--json-metadata <file>` and `--narration <url>`. Its first request to the narration service is `POST /start` with the contract, the version of aula and the language. A refusal stops the command with one line.
  - The metadata file is a union on `result` (`"built"` or `"failed"`). A built site gives each fact as a named field: the videos and their pages, the series, the player files with their SHA-256, the hosted files, and the cloud voice.
  - `dist/` has no `aula-cloud-voice.json` and no `aula-cue/` folder. The host gives the player its host data at `aula-host.json`, and the card gives the lite player the `aula-lite` element.
  - The command `aula narrate` is removed. Use `aula build`.

  This is a breaking change: aula-cloud refuses a build of an older aula with one line, and an install must deploy again with its data deleted (ADR 27).

- a5addd5: The voices of aula-cloud have real ids: `cloud-aura2/pandora` (en), `cloud-aura2/aquila` (es) and `cloud-gemini/kore` (pt-BR), in place of `cloud/voice`. The page data of a site has a new field, `narrator`: `aula build --narration` writes the voice of the build there, and `aula site` writes `null`. The player starts with that voice, "Use recommended" gives it, and the dialog of the voices lists it first. A voice that the viewer picked stays. On aula-cloud, a video speaks the cues of its build at once: the player downloads no voice model. The narration service of aula-cloud has a new request, `GET /narrator`, that gives the voice id.
- 7ac9095: Each aula voice now has a speaker name, and each language has a default voice. The aula voice ids are now `aula/emma` (en), `aula/dora-pt` (pt-BR) and `aula/dora-es` (es); the old shared aula voice id is gone. A video without a recommended narrator, and a viewer without a kept narrator setting, get the default voice of the language. A video that recommends the retired shared aula voice id is `voice-unknown`; a player ignores a kept setting for it and uses the recommended voice. A voice id never changes its weights: a new model is a new voice, and a retired id is ignored in the player.

### Patch Changes

- 0dc4952: The aula-cloud Worker does not load the whole engine of aula. It loads a small cloud component that has only what the Worker needs: the diff of two snapshots and the origin of aula's host. The Worker upload is about 2.7 MB in place of about 21 MB (0.6 MB in place of 5.9 MB with gzip). The JSON of `aula diff` has the same fields; its keys are now in alphabetical order.
- ae559dd: The aula-cloud web app shows an error that no code handled with the error screen of the player: the message and its causes, the place, the stack, **Reload** and **Copy a bug report**. Before, the page went blank and the error was only in the browser console. The bug report gives the aula-cloud version, the URL of the page and the browser. The player and the web app use the same screen. On a narrow screen, a long URL in the place, the stack or the bug report now goes to the next line.
- 60da58b: The version of the pages of the aula-cloud web app is now the version of `@beff/aula-cloud` (for example `0.43.2`), not a hash of the files of the web app. A deploy of a new release makes an open tab load the page again on its next move.
- bd0dd19: Each move between pages of the aula-cloud web app is now an Inertia visit: the playlist cards, the video links and the Developer mode switch do not load the whole page again. The switch now sends `POST /preferences` (`/api/preferences` is gone). After a deploy of a new release, an open tab loads the new web app by itself on its next move: each page carries the version of `@beff/aula-cloud`, and a visit from another version gets `409`.
- 319e8e3: The git guard of aula-cloud refuses a push that updates more than one branch. Push one draft at a time: `git push origin <draft>`. A push of many branches at once, for example `git push --all` or `git push --mirror`, no longer starts a build for each branch.
- 90429c6: A draft has one **Open video** button everywhere it appears: greyed **Loading…** while its build runs, greyed **Error** when the build failed, and **Open video** when it passed. A page with a running build reloads its data until the build ends. The **Builds** and **Deployments** pages are plain job tables for Developer mode. The card of the MCP tool `show` shows **Loading…** or **Error** while the video of its link is not ready.
- 0aaadf0: The Projects home page of the aula-cloud web app shows each project as one card, with its series and the shared playlist. A dashed New project card creates a project. A build stores a thumbnail of each video, and the playlist shows that picture.

## 0.43.2

### Patch Changes

- 4ce37ee: Every file of aula's host is a row of one manifest, and the origin of the host is in one place, in the engine. The CLI and aula-cloud get the same files from the same URLs as before.
- cd39a01: A video with music plays in the card of Claude. The media origin of aula-cloud now serves the hosted files (the music stems, the taggers), and the player in the card gets them from the media origin. Claude lets the card connect only to that origin.
- f9d271e: In the profile menu, Developer mode is a switch, not a checkbox. A click on the row or on the switch, Space or Enter turns it on or off.
- 9a4af42: The page of a draft and the page of a version read in the order of a review. A draft shows its title, state, author and time; its newest build with a link to the build page and Retry; the links of its videos or the errors of its build; what it changes; Publish; and the commits that Publish squashes. A version shows who published it and when, the links of its videos, its draft and the commits that it squashed, and what it changed. With Developer mode on, both pages also show the code diff, and the draft page every build of its head commit. The draft page links to its videos and no longer frames them.
- e8fc152: A build whose run stops before it ends (a deploy, a crash, `wrangler dev` stopped) no longer keeps its slot of `buildsAtOnce` forever. Within about one minute, the job gets the state `stopped` with a message to retry it, its Container stops, and the next build gets the slot. Before, the job stayed `running` and every later build waited.
- 815564c: The Videos page of a project has no banner. It shows the tabs, one heading line (the project name, the count of its series and videos, History and the project menu), then the grid of its videos.
- fd07f39: A git request with two `Authorization` headers (a clone that keeps a token, and a `git -c` with another) gets a clear git error: keep one token per clone, and set a new token with `git config`. Before, git showed only `The requested URL returned error: 400`. `list` shows a new draft as soon as the app accepts its push (`building: waiting, <seconds> s`), and no longer waits for the push event. `remote` and the instructions of the MCP server say: one token per clone.
- 544a996: The top bar of the aula-cloud web app is one line on each width: a home icon, the icon of the type of the page, the name of the page, one options button and the avatar. The options button opens the path of the page, the actions of the page (Publish, Close draft, Retry build, Archive project) and the other projects. Below 640 px it opens a bottom sheet. The row of tabs shows only on the pages of a project.

## 0.43.1

### Patch Changes

- 3ac68f1: The player lite reads the page of the video as the content of a `<template>`, so the `<base href>` of that page no longer breaks the `base-uri 'self'` CSP of the card in Claude.

## 0.43.0

### Minor Changes

- 3d8e97c: Add `aula build`: it checks, narrates the cloud voice with `--narration` and makes the site in one process, and with `--json-metadata` writes the metadata file of contract 1. A check error writes the errors in the metadata file, writes no site and exits with 0. The narration protocol types and Beff parsers are shared in `aula-cloud-core`, the Worker parses each narration request with them, and the player reads `aula-cloud-voice.json` with its voice, build and cue hashes. The site carries the cloud voice meta, `aula-cloud-voice.json` and the finished cues at `aula-cue/<hash>`.
- b63e984: The web player has a second page, `lite.html` (the player lite): the player of one video of aula-cloud in a sandboxed `blob:` frame that a page of any origin makes. The page is not cross-origin isolated and registers no service worker. It plays only the cues that the build made (`cloud/voice`), keeps its settings in memory and has no list, article or history. Its host makes each `src` and `href` of the page absolute at the folder of the player, with no `<base>`, and adds `<meta name="aula-site">` with the URL of the video that the tool `watch` gives.

  `aula site` copies `lite.html` into each site. aula-cloud keeps it with the other player files, at `/public/player/<player id>/lite.html`.

- 8104919: The build of a commit runs only `npm ci` and `aula build --json-metadata aula-build.json --narration http://narration` in its Container, and the Worker reads only the metadata file of contract 1 with its Beff parser: the links, the errors of the check and the times of the phases come from it. Each passed build stores its snapshot at `builds/<repository>/<commit>.snapshot.json`. No diff is stored: the changes of a draft, its page, a commit, a version and the line of `list` are made on demand by diffing the snapshots of the commit and its base with the Rust diff code of aula bundled in the Worker.

  A project pinned to an aula older than the first release that writes contract 1 (0.43.0) fails with one line: `aula <version> has no aula build: use aula 0.43.0 or later`. A metadata file with a contract number this install does not know fails with `aula <version> writes contract N: this install reads up to M: update aula-cloud`.

- a8a11de: The card of the MCP tool `show` plays the video in the chat. A click on **Play** gets the URLs of the tool `watch`, and the card plays the player in a nested sandboxed frame (`sandbox="allow-scripts"`, a `blob:` document). The person starts the sound with the play button of the player. The code of the video cannot call a tool: the card handles only the messages of the host. The link is now `Open in the app: <link>`. `watch` refuses a build that made no cue of `cloud/voice`, and the card shows the refusal in place of the player.
- b929a65: The media origin serves a site at a signed path, `/card/<token>/s/<id>/…`, and the player files of an aula version at `/public/player/<aula>/…`, both with `Access-Control-Allow-Origin: *` and no cookie. The new MCP tool `watch(link)`, that only the card of `show` can call, gives the card URL of a video (a token of one hour for its site) and the URL of its player. The view of `show` declares the media origin in its CSP. `/s/<id>/` does not change.
- 2a5d41f: `tokensPerPersonPerHour` and `toolCallsPerPersonPerHour` now count one hour, not one minute. The Worker counts the write tokens of `remote` and the MCP tool calls of each person in the D1 table `starts`, and the time to try again is one hour after the oldest call of the hour. The Wrangler config has no `ratelimits` now: run `npx aula-cloud wrangler`, then `npx wrangler deploy`.

  The git routes of aula-cloud read only the `Bearer` header that `remote` gives. Do not put a token in a git URL (`Basic`): use the command of `remote`.

- 18f348c: aula-cloud now retries a job by hand. On the job page and the commit page of the web app, **Retry** starts a new job with the same kind and input as a failed, stopped, refused or passed job. The MCP tool `retry(job)` does the same for an agent, with the job id `<project>@<commit>/<kind>/<n>`. There are no automatic retries. A retry is refused while the newest job of its input is waiting or running, writes only the R2 objects that R2 does not have, and counts as a start of its kind for the hourly limits of the signed-in person. The links of the commit change only when the new job passes.
- 0650fbd: aula-cloud now runs each build as a job and keeps a list of builds for each commit. A job has an id `<project>@<commit>/build/<n>`, where `n` counts from 1 for each commit. The newest build that passed is the current job of the commit: its site is the link of the commit, and `list` shows its links and step times, then one line for each other job (`build 1 failed: <first error line>`). The commit page lists the jobs of the commit, newest first; the page of a job is `/repositories/<project>/jobs/<commit>/<kind>/<n>` and shows its state, steps, times and errors. A new job of the same commit writes its own job objects at `jobs/<job id>.json`, `.snapshot.json` and `.diff.json` and its own site id, while R2 keeps one copy of the player files, hosted files and cues. There is no `running/` object: the step of a running job is its row in D1.

  The `Builder` Durable Object is now `Job`, one instance per job id; `Publisher` holds the publish lock. A push event that Artifacts sends twice makes one job. A publish whose squash commit has the tree of the draft copies the draft's current build job to the squash commit without a Container; a merge builds the squash commit as a new job.

  The D1 table `jobs` replaces `builds`, and the R2 keys of a build are under `jobs/`. Until aula v1 an install is disposable: delete the install and deploy it again for this release.

- 3924e4d: aula-cloud keeps no list of players by aula version. Each build stores the player files that its own `aula site` wrote, and R2 keeps one copy of each file (`blobs/<sha256>`, `players/<player id>.json`). So 100 builds with the same aula share one engine, and an aula version that npm does not have builds too. The card loads the player at `/public/player/<player id>/`.

  The Worker is a mirror of aula's host for the hosted files: it gets a file the first time that it needs it, and checks its SHA-256. A build gets each hosted file that its site names before it passes, so a video plays when aula's host is down. A repository of another language fails before `aula check`.

  With `"cloud"` in `aula.json`, aula loads a hosted file from the same path on the app as on aula's host.

  `@beff/aula-player` is not published to npm any more: the CLI holds the web player.

  An install must be deleted and deployed again: the R2 layout changed.

- af36e67: The R2 of aula-cloud is immutable (ADR 33). Each write to R2 has the condition `If-None-Match: *`: a key that R2 has is not written again, and nothing deletes an R2 object. The site of a job has an id from the job id (the SHA-256 of it in base32), not a random id: a store of a site that R2 has writes no new site, and a tar with no index (a store that stopped) fails the job.
- 00ecad5: aula-cloud now limits what a person and an agent can start. Each install sets its limits in the required field `limits` of `aula-cloud.jsonc`: `buildsPerPersonPerHour`, `buildsAtOnce`, `tokensPerPersonPerHour` and `toolCallsPerPersonPerHour`, each a whole number of 1 or more. `npx aula-cloud wrangler` refuses a config without `limits`, or with a missing or wrong field, and names the field. To upgrade an install, add `limits` to `aula-cloud.jsonc`, run `npx aula-cloud wrangler`, then `npx wrangler deploy`.

  A build over `buildsPerPersonPerHour` is refused: its commit has the state `refused` in `list`, on its draft and commit pages and on its build page, with the message that gives the time to push a new commit. The build starts no Container and is not built later by itself. A build waits for a free slot when `buildsAtOnce` builds run. A write token of `remote` over `tokensPerPersonPerHour` or an MCP tool call over `toolCallsPerPersonPerHour` gets HTTP 429 with the time to try again.

  The authoring API does not return an object of an ended run in place of a node of a later run that reuses its id.

- adcd43d: The web player has two pages from one code: the player full (`index.html`, the page of a site) and the player lite (`lite.html`, the page of the card of the tool `show`). The player lite has no Narrator row, no dialog of the voices and no "Use recommended" banner, and a cue of a voice other than `cloud/voice` is an error that names the voice. The code that reads the weight file of `aula/aula` is only in the player full.

### Patch Changes

- 8145167: The source of the command `aula-cloud` is now in `@beff/aula-cloud`. The command and `install-schema.json` do not change for an install.
- 5ad4340: The React Compiler now compiles the shared React components of `aula-ui` (the playlist and the top bar of aula-cloud) in the player, the aula-cloud web app and the Storybook, as ADR 35 says.
- 6163d50: A card link that is not valid or has expired shows its message in the card: the refusal of the card route has the CORS headers of the card's files, so the opaque-origin frame of the player lite can read it.
- a76763e: The web app takes aula's colours: Kumo's brand, base, tint, line and text colours are the page colours of the player, with the accent `#0b57d0` as the brand colour.
- 46b9083: The Code diff of a draft against main compares the two commit trees directly, so a draft whose history shares no commit with main (after a squash publish) shows its changed files.
- 348167d: The card of the MCP tool `show` plays its video in Claude. Claude's CSP has `base-uri 'self'`, which blocked the `<base href>` that the card added to `lite.html`, so the player did not load. The card now makes each `src` and `href` of `lite.html` absolute at the folder of the player and adds only `<meta name="aula-site">`.
- 9378e69: aula-cloud refuses an aula that is older than the first release that writes contract 1 (0.43.0), and the one-line refusal names that release: `aula <version> has no aula build: use aula 0.43.0 or later`. CI builds a video with the first and the last release of each contract from npm.
- 3ff852d: The danger button of the web app (Archive project) takes aula's error red: its white text is 4.5:1 or more at rest and on hover, under WCAG AA before.
- 8e511d6: The cloud app's primary buttons, table rows, sidebar and charts take aula's colours: Kumo code that reads its tokens with `var()` no longer gets Kumo's own colours. The hover of a primary button is darker, so its white text keeps 4.5:1 or more.
- a00bef8: The narration service of aula-cloud gives the speech of Cloudflare AI as the model gives it. The engine of aula in the build reads it and changes it to the rate of the voices, as before. The sound of a cue does not change.
- a76763e: The web app and its top bar use one palette, Kumo's. The muted text keeps its 6:1 contrast on the tinted rows.
- a76763e: The profile menu of the top bar is Kumo's dropdown menu. The arrow keys move between its items, Escape and a click outside close it, and the focus goes back to its button. Developer mode is a checkbox item of the menu.
- a3e3b8d: Publishing a draft whose merge into main needs a new squash commit works again. The Container packs the squash commit with one git revision per line, so `git pack-objects` reads the list.
- 76328cb: The player validates `aula-cloud-voice.json` with a Beff parser and gives one clear error when the file is not valid. The Worker writes the file from the same shared type.
- 13422a8: The Worker of aula-cloud reads the clock and the network only through one capability bag. Each entry that workerd calls makes the bag one time and passes it down. The behaviour of the Worker does not change.
- d65eb4a: The Worker checks the JSON of a build (the snapshot, the diff, `aula.json`, the site list and each `aula-bundle.json`) with one parser for each. A refused site or player is a value, not an error. A build releases its slot of the gate, and a refused site aborts its upload, also when an error stops the build.
- 0dd68b7: The player, the aula-cloud web app, its MCP card, the homepage and the Storybook now use one Tailwind stylesheet, built once and copied as the same file. All styles are Tailwind classes; the hand-written CSS files are gone. The pages look the same.
- 6ced2cf: The site list of `aula site` no longer includes the files of a Phonon voice in a language that it does not speak. aula-cloud mirrors the hosted files of `aula/aula`, the voices in `bundle.voices` of `aula.json` when it lists them, and the stems, so a build does not get every voice file of the catalogue.
- 62deb6a: The player lite (the card of aula-cloud) starts its workers in Chromium: each worker is a classic `blob:` script that imports the worker of the player with `import()`, because Chromium does not start a module worker from a `blob:` URL of an opaque origin. Its splash script no longer throws on the `blob:` URL of its document.
- e84dcca: The player and the aula-cloud web app now draw the playlist of the videos of a project with one shared component of `aula-ui`. The look, the stills and the strings of the player win. The home page and the project page of the web app use the same series rows and video cards.
- cde7178: The page resolves a relative hosted-file URL of the voice weights against the site root when the page opens, so a move to a video's URL on a site with no `<base>` keeps the file at the site root.

## 0.42.0

### Minor Changes

- 08e2525: The menu of a repository now has **Archive** instead of **Delete**. Archive asks for the name of the repository, then hides and closes it: its pages and video links give 404, `remote`, push, publish and a new repository of that name are refused with `the repository <name> is archived`, and the MCP tools `list` and `show` omit it. Its git repository in Cloudflare Artifacts and its sites in R2 stay. The operator restores an archived repository by deleting its row in D1, as `OPERATING.md` says, and deletes one for good with `npx wrangler` on Artifacts and R2.
- fc09f4a: Every passed build keeps its `aula check --snapshot` file and its `aula diff` against its base; the MCP tool `list` adds the line of a draft's changes.
- 45ab69f: aula-cloud now refuses a push that has a commit whose committer email is not the email of the signed-in person whose write token made the push. The refusal names the commit and gives the command to fix it: `git config user.email <the person's email>, then amend the commit and push again.` The author is not checked: it can be another person or the agent. The clone command of the MCP tool `remote` now sets `user.name` and `user.email` to that person.
- b745bc7: The history of a project is `main` in git (ADR 31). Each **Publish** adds one squash commit to `main`, with the previous `main` as its only parent. Its message is a version: a title, then the trailers `Draft`, `Source`, `Published-by`, `Aula` and one `Squashed` line for each commit of the draft. A later publish of the same draft adds only what is new since its last publish.

  - A project has a **History** tab: each version, who published it, and what it changed from the version before it (the videos, the chapters and the script lines; the code diff in developer mode). A draft page shows the same changes against the newest version that it has.
  - **Publish** is the accept: the separate **Approve** and **Ask for changes** are gone. The MCP tool `publish` takes the draft, its commit and an optional title.
  - Git is append-only. A force push, a push that deletes a ref, and a push of other history to a taken draft name are refused. **Close** replaces the delete of a draft. Publish and Close keep a copy of the draft in `refs/archive/<draft>/`. The **Drafts** tab filters the drafts: Open, Published, Closed, All.
  - Name a draft with your name, what it changes and the date: `lucas-video-01-edit-1219`.

  An install gets a second KV namespace, `CACHE`: the cache of git. The first deploy makes it. The D1 tables `deployments`, `verdicts` and `heads` are no longer used; delete and deploy an install again (ADR 27).

- e9856cc: aula-cloud has the voice **Cloud** (`cloud/voice`): Cloudflare AI speaks it, with the model and the speaker of the language of the install from one table in the Worker (`@cf/deepgram/aura-2-en` / `pandora` for `en`, `@cf/deepgram/aura-2-es` / `aquila` for `es`, `google/gemini-3.8-flash-tts` / `Kore` for `pt-BR`). The build of a commit has a new step, `narration`, after `aula check`: it makes each cue that R2 does not have, at `cues/<sha256 of the cue key>`, and `list` shows its progress (`building: narration, 12/40 cues`). The player of a narrated site lists Cloud and reads its cues; a play calls no model. A failed call of Cloudflare AI fails the build at `narration`. An `en` or `es` install uses Workers AI and needs no credits; a `pt-BR` install loads AI Gateway credits. `npx aula-cloud wrangler --dev` binds `AI` to a fake model of the Worker, for `wrangler dev`.

  The CLI has the command `aula narrate <url>`, which only the build of aula-cloud runs. `aula site`, `aula web` and `aula export` do not have `cloud/voice`: `aula export --voice cloud/voice` is the error "only aula-cloud speaks cloud/voice".

- 9b28742: aula-cloud now warns when a video was made with an older aula than the app. The draft page, the commit page and the card of `show` show: "Made with aula 0.38.0. This app is on 0.41.0, so this video misses newer player features. Update @beff/aula-cli to 0.41.0." Publish stays enabled. The MCP tool `list` says `aula 0.38.0 (the app is on 0.41.0)`. A published video plays on the player of its version and has no warning.
- b8b537c: The web app of aula-cloud says project and draft. The front page has the Projects tab. A project has the Videos tab and the Drafts tab. The Deployments pages are gone. Who published a version shows in the history of the published versions of the project. The Builds tabs show only when Developer mode is on. The page URLs are `/projects/<name>` and `/projects/<name>/drafts/<draft>`. The MCP tools still use git words. The video links and the git URLs do not change.
- 0ef982f: A video link is now a page of the app. The address bar keeps `/r/<repository>/<video>/` or `/r/<repository>/@<commit>/<video>/`, the app's top bar shows above the video, and the video plays in a frame of the media origin. The media origin's signed grant works once: its id is kept in KV for 60 seconds, the media origin deletes it when it trades the grant for its cookie (`SameSite=None; Secure; Partitioned`) and redirects to the same URL without `?grant=`. Opening a frame URL with a used grant again gets 403.
- 06c4a18: `cloud/voice` picks the model and the speaker of the language of the install from one table in the Worker: `@cf/deepgram/aura-2-en` with `pandora` for `en`, `@cf/deepgram/aura-2-es` with `aquila` for `es`, and `google/gemini-3.8-flash-tts` with `Kore` for `pt-BR`. An `en` or `es` install uses Workers AI and needs no AI credits; a `pt-BR` install uses AI Gateway credits. A new model or speaker changes the cue key, so the next build makes new cues.
- c12209c: An aula-cloud install is always private. The `visibility` field is gone from `aula-cloud.jsonc` and its schema, and every page, video link and file of the media origin needs a sign-in. A `visibility` field in `aula-cloud.jsonc` is refused as an unknown field: remove it, run `npx aula-cloud wrangler`, and deploy again.

### Patch Changes

- ee7cbd9: A build ends when a Container command or its git fetch stalls instead of staying "building" forever. The build retries a stalled git checkout or npm ci once, records a failed build when a Container error is thrown, and bounds the git and npm requests that the Worker makes for a Container.
- ab516ef: Publish and the guard read the history of a repository through the Artifacts binding, so a repository whose default branch has no commit no longer fails with "Could not find HEAD." The redirect that trades a video frame's grant for its cookie allows the frame across origins, so a page isolated with COEP loads the video frame.
- 707d565: The card of the MCP tool `show` now shows only the video: its title, its project and draft (or `published`), and its link as `Watch: <link>`, which opens the video in a new tab. The card has no buttons and does not publish; the MCP tool `publish` stays for the agent.

## 0.41.0

### Minor Changes

- e33494b: The repository pages of aula-cloud now have the history of each branch, like the commits page of GitHub. A **History** link on a repository opens the history of `main`, and a branch page opens the history of that branch. Each row shows the commit message, author, time, short hash and build state (passed, failed or building), 30 commits a page. A commit page shows its message, the links of its videos when the build passed and, with developer mode on, the code diff against its parent. A reader of a public install sees only the history of `main` and its commits; a writer sees every branch.
- 7252eaf: The release writes the Wrangler config of an install. An install now keeps only `aula-cloud.jsonc` (the app and media URLs, the issuer, the client ID, the language, the visibility and, optionally, traces), `package.json`, `.env.example` and the deploy workflow: no `wrangler.jsonc` and no `src/`. `npx aula-cloud wrangler` writes `.aula-cloud/wrangler.jsonc` from the config of the release and `aula-cloud.jsonc`, and points Wrangler at it, so `npx wrangler deploy`, `wrangler dev` and `wrangler secret put` read it. An upgrade is a version bump. With `"traces": true` in `aula-cloud.jsonc`, the config turns on Workers traces: each request shows the time of each binding call and subrequest (#2087). The default is off. To move an install: write `aula-cloud.jsonc` from the `routes` and `vars` of its `wrangler.jsonc`, delete `wrangler.jsonc` and `src/`, and add `npx aula-cloud wrangler` before `npx wrangler deploy` in the deploy workflow.

## 0.40.0

### Minor Changes

- 4c62035: aula-cloud keeps only videos that have their source in git. The MCP tool `upload` and the upload endpoint are removed, and with them the `UPLOAD_SECRET` secret. A person who wants to share a video without a repository makes an MP4 file with `aula render`.

  Until aula v1, an install is disposable (ADR 27): there is no compatibility with an older install, and the old upload links `/v/<id>/` stop working.

  In `wrangler.jsonc` of the install, copy `secrets.required` from `example/wrangler.jsonc`: it now lists only `OIDC_CLIENT_SECRET`. Remove `UPLOAD_SECRET` from `.env` and `.dev.vars`.

### Patch Changes

- 4af5ab2: The sign-in at the issuer asks for the scope `offline_access`: without it, Cloudflare Access gives no refresh token, and an MCP client cannot sign in.
- 1c3dfac: When the issuer gives no refresh token for an MCP sign-in, the error names the fields of its answer.

## 0.39.0

### Minor Changes

- f935aa0: `@beff/aula-cloud` is now a library, with no command. The commands `aula-cloud init`, `deploy` and `dev`, and the `.aula-cloud/` folder, are removed. An install is a small Wrangler project that imports the Worker of the package: copy the files of `example/` of the package, set `routes` and `vars` in its `wrangler.jsonc`, and run `npx wrangler deploy --secrets-file .env` one time. Each later deploy is `npx wrangler deploy`. The first deploy makes the R2 bucket, the D1 database, the KV namespace and the two custom domains. The Worker makes the tables of D1 on first use, and gets the players and the hosted files the first time it needs them. A build has a new step `player`, after `npm ci`. An install of an older release cannot upgrade: delete it and deploy it again. OPERATING.md has the steps.

### Patch Changes

- 7db30e8: aula-cloud is the OAuth server of its MCP clients (ADR 28), and the OIDC issuer is only the sign-in. A person connects with the URL only (`claude mcp add --transport http aula-cloud <APP_URL>/mcp`, or a custom connector in claude.ai), with no client ID or callback port. A client gets an access token of 1 hour and a refresh token for 30 days. Each refresh first refreshes at the issuer: when the issuer refuses, the client must sign in again.

  To upgrade an install: give the client of the app at the issuer a secret, and set it as `OIDC_CLIENT_SECRET` in `.env`. Its only redirect URI is `<APP_URL>/callback`; remove the redirect URIs of claude.ai, claude.com and localhost. The API token needs Workers KV Storage Write: `deploy` makes the KV namespace of the tokens. Then connect each MCP client again.

- f9e7b35: Every page of aula-cloud and every video page has a profile menu in the top bar. It shows the
  signed-in person's name and email, **Developer mode** and **Sign out**. Developer mode is off by
  default: a repository page has no **Code** tab and a branch page has no **Code diff against main**
  section until the person turns it on. The setting belongs to the person and stays after a sign-out.

  Developer mode hides the code; it does not protect it (ADR 25): the URL of the Code tab still
  works. The Worker keeps the preference in the D1 table `preferences`, made on first use with no
  migration.

- c8c9b49: aula-cloud stores each site as one tar object in R2 (`sites/<id>.tar`) with its file index in `sites/<id>.json`, instead of one object for each file. An upload or build stores the site with one multipart upload, and a file of a site is a ranged read of its tar. The first fetch of a player from npm is its own step, `player`, of a build. The R2 layout changes: until v1 an install is disposable, so deploy a fresh install instead of upgrading an old one.
- 211e4a7: All of aula's React code follows one rule set and one build with the React Compiler. The aula-cloud web app builds with Vite and the same compiler as the player, and its pages and MCP card are in Storybook for UI work without a release or deploy.

## 0.38.0

### Minor Changes

- 42b7496: aula-cloud has pages for the **Builds** and the **Deployments** of every repository, with tabs on
  the front page and on each repository page. A build shows its state, the step that failed, its
  errors, its videos and its deployment; a deployment shows the commit that became `main`, who
  published it, how and when, its published links and its build. The Builds pages need a writer;
  the Deployments pages are open to a reader. The records of the builds and the deployments are in
  two new D1 tables: this release needs a new install (ADR 27).

  Every page of aula-cloud and every video page has one top bar: the name of the app, the
  breadcrumbs and the signed-in user. The web app and the player draw the same `TopBar` from the new
  private package `aula-ui`. A host marks its pages with `<meta name="aula-host">` and answers the
  description of the bar; the player downloads it once and adds the title of the video as the last
  breadcrumb. A page without the element has no bar, and a framed player has none either. The
  breadcrumbs of a video page go back to the repository, the branch, the build and its deployment,
  and a reader sees only the pages that a reader can open.

### Patch Changes

- 99fc007: The Worker of an install has Workers Logs on, so its logs (the build steps, the timings of storing a site) are kept and searchable in the dashboard.

## 0.37.1

### Patch Changes

- 21be29a: aula-cloud builds its web app and the card of `show` in a separate client package, with the page types and link formats shared with the Worker. Installing and using it are unchanged.
- f1f8614: The MCP tool `remote` gives a plain git URL and a `git clone -c http.<APP_URL>/git/.extraHeader="Authorization: Bearer <token>" <URL>` command. The write token is in the `Authorization` header for the app's `/git/` paths only and not in the URL, so tools that read the URL of the remote (for example `npm init`) do not copy the token into a file. When Artifacts refuses the token (401), git prints a message that names the repository and the `git config` command that sets the new token from `remote`.
- fb5a541: The Worker logs the time of each part of storing a site: for each file, the wait for its bytes from the tar and its R2 put; then the totals, the checks, the player and the site record.

## 0.37.0

### Minor Changes

- f0c2726: aula-cloud gets the player of each aula version from npm the first time a site needs it, stores it in R2 and serves it from there. A release no longer adds the player to the dependencies of `@beff/aula-cloud`, and a deploy copies no player into the Worker's static assets, so the package, the install and each deploy stay the same size with each release.

### Patch Changes

- 663ea54: `list` shows the step of a build that runs and the seconds since the push (`building: npm ci, 20 s`), and the time of each step when the build ends (`npm ci 31 s · aula check 6 s · … (total 52 s)`). The instructions of the MCP server say that a build takes about a minute. The Worker logs a JSON line for each step of a build.
- 4450e14: Each repository page of the web app has GitHub-style tabs: **Videos**, **Code** and **Branches**. The **Code** tab shows the file tree of `main`, the content of each file and the README, and a link to a folder or a file (`/repositories/<repository>/tree/<ref>/<path>` or `/blob/<ref>/<path>`) can be shared. A reader of a public install sees only the **Videos** tab.
- ad9eca1: A build Container now stops with SIGTERM before it is destroyed, so a successful build ends with exit code 0 in the Cloudflare dashboard. A Container that does not exit within 5 s is destroyed, and a failed build keeps its error code.
- 052a56e: An install can show its published videos to everyone with `VISIBILITY=public` in its `.env`: visitors with no session are readers and see the front page, the published repository pages and every video link, while signed-in members are writers and also see the branches and the buttons to publish. `VISIBILITY` defaults to `private`, where every page, video link and file of the media origin needs a sign-in: a link sends a signed-out visitor to `/login`, and the media origin serves a site only with a short-lived grant or its own cookie.
- 23b98f2: The MCP server and the `list` tool no longer say that a repository of one video has no video part in its links. Every link of a repository has the folder of its video, also for a repository of one video.

## 0.36.3

### Patch Changes

- 3996ce2: Accept the access tokens of Cloudflare Access for SaaS: their `aud` is the redirect URI of the sign-in, and their `client_id` claim is `OIDC_CLIENT_ID`.

## 0.36.2

### Patch Changes

- 2fdb2ed: `aula-cloud deploy` copies the hosted files of the language into R2 again. It took a missing file for one that R2 has, and copied none.

## 0.36.1

### Patch Changes

- 96d56a6: aula-cloud: the README is short, for the people who use the app. The new `OPERATING.md` is for an agent that installs, deploys and upgrades an install.
- bf7a931: aula-cloud works with an OIDC issuer that sets no custom audience, such as Cloudflare Access for SaaS: a token whose audience is `OIDC_CLIENT_ID` is valid, as one whose audience is `APP_URL`. The metadata of the MCP server names the scope `openid`, which such an issuer requires. With an issuer that has no `end_session_endpoint`, **Sign out** shows `/signed-out` and does not sign the browser in again. `docs/testing-cf.md` deploys and tests aula-cloud on Cloudflare with Access.
- c924584: The README says what aula-cloud gives a team first.
- 6fe9104: aula-cloud: the MCP server has `instructions` with the whole workflow, what a repository must have for its build, the rules of the tokens and the forms of a link, and each tool description covers its own limits. `aula-cloud help` and `--help` print the commands, the settings of `.env` and where `OPERATING.md` is.

## 0.36.0

### Minor Changes

- adb3842: aula-cloud builds each commit that is pushed to a branch of a repository, in a Cloudflare Container: `npm ci`, `aula check` and `aula site`. `list` gives the preview link of each video of a commit (`/r/<repository>/@<commit>/<video>/`), or the errors of its build. `publish` refuses a commit whose build failed, merges the commit into `main` when `main` moved, and gives the published links (`/r/<repository>/<video>/`). The Container has no Internet: it reaches only npm's registry and the hosted files of aula, which the app keeps in R2.

  `aula-cloud init` needs `--language <en|pt-BR|es>`, the language of the repositories that the app builds. `npm run dev` and `npm run deploy` first copy the hosted files of that language into R2.

  The `aula-player.json` of the player lists the hosted files of each language (`hosted`): the URL, the name and the SHA-256 of each file that `aula check` and `aula site` of a repository in it load.

- e1c5280: A company now keeps only one line of `@beff/aula-cloud` in its `package.json` and a `.env`. `aula-cloud init <folder> --language <tag>` writes only `package.json`, `.env` and `.gitignore`. `npx aula-cloud deploy` checks the settings, writes the Wrangler project into `.aula-cloud/`, copies the hosted files into R2, applies the D1 migrations and deploys. The first deploy and each upgrade are the same command. `deploy --dry-run` prints what `deploy` would do and the diff of `wrangler.jsonc`, and changes nothing on Cloudflare. `npx aula-cloud dev` runs the app on this machine. A setting with no value stops each command with the line to add to `.env`. `@beff/aula-cloud` depends on Wrangler and on every released player, so the project has no player lines, `npm run dev` or `npm run deploy` now.
- cd77cb9: aula-cloud keeps the source of each repository in git: one Cloudflare Artifacts repository for each, at `<APP_URL>/git/<repository>.git`. The new MCP tools `list`, `remote` and `publish` give the repositories and their branches, a git URL with a write token of one hour, and a fast-forward of `main`. A push that names `main` is refused. The Worker is now built TypeScript: `init` copies the built Worker and the project files, and the project depends only on Wrangler and the players.
- ec6cb04: The Worker of `aula-cloud init` takes videos from Claude and gives a link for each. Its MCP server (`/mcp`) has one tool, `upload`, which gives an upload URL that works one time, for one hour. Claude sends the folder of `aula site` to it as a tar; the app stores it in R2 and answers with the link `/v/<id>/`, which plays the video on the player of its aula version, from a second origin (`MEDIA_URL`). The app checks OIDC tokens of the issuer `OIDC_ISSUER` (Keycloak first) with the app's URL as the audience, and serves `/.well-known/oauth-protected-resource`. It refuses an upload with no valid `aula-bundle.json`, of an aula version with no player, or over 500 MB.
- d4c5d82: The front page of the web app (`/`) shows a banner for each repository, with its published videos under it: the title of each video of `main`, linked to its published link, or "No videos yet". The page of a repository shows its published videos by series, with the description and the chapter count of each. A menu on each banner has **Branches** and **Delete**; **Sign out** ends the session at the issuer too, so its client needs the post logout redirect URI `<APP_URL>/`. An upload or a build whose `aula-bundle.json` has no title, description or chapter count, or whose site list has no series, is refused.
- 7527f7e: `aula.json` takes an optional `cloud` field, the URL of an aula-cloud install: `"cloud": "https://videos.example.com"`. With it, the CLI downloads the hosted files (the voice weights, the taggers) from `<cloud>/<sha256>/<name>`, not from `aula.lucasavila.com`, with the same SHA-256 check and cache, and the pages of `aula site` load them from there. The aula-cloud Worker serves the hosted files of R2 at `/<sha256>/<name>` on the app's origin (404 when R2 does not have one), and its build Container gets them from the app too. `hosted` of `aula-player.json` lists every hosted file of each language (aula-voice, the tagger, the voices and the music stems), so `aula-cloud deploy` copies all of them into R2, in one bulk put. The `remote` tool tells Claude to set `cloud` in `aula.json`. So behind a firewall, only the domain of the install must be allowed.
- 178cecf: The MCP tool `show(links)` gives a card of each video in the chat of Claude (an MCP App): its name, its repository, branch and commit, and whether it is published. **Open the video** opens the link in a new tab; **Publish** publishes the commit through the tool `publish`. The view makes no request and holds no token.
- 16f7b96: aula-cloud has a web app: a person signs in at the issuer (the new setting `OIDC_CLIENT_ID` of `.env` is the client of the web app), sees the repositories, `main` and the branches of each, the code diff and the videos of a branch beside those of `main`, and publishes it. It creates and deletes repositories and deletes branches.
- 28b6e6d: Breaking: the folder with an `aula.json` is a repository. `VideoInputs.rootTheme` is now `repositoryTheme`, and each `aula` command takes `--repository <folder>` in place of `--root <folder>`. The documentation of the method, the help text of the CLI and the text of aula-cloud use the word "repository".

### Patch Changes

- 14f659c: The log of the app (`aula-cloud dev`, `wrangler tail`) gives the time of each step of each build: `aula-cloud build <repository>@<commit>: <step> <seconds> s`.
- 14f659c: A build no longer stays "building" for ever when the tar of its site ends in a separate piece: the Worker reads the output of tar to its end, so the Container ends the process and the build is written.
- f8a27b2: The web apps of aula are styled with Tailwind CSS classes: the aula-cloud web app, the player and the homepage and docs pages. They share one Tailwind setup and the page tokens of aula-engine, and keep only a small base layer of theme values and resets. The pages look the same.

## 0.35.0

### Minor Changes

- 60b0244: New package `@beff/aula-player`: the web player of each version of aula, as a page template with no video in it, and `aula-player.json` (`{ "format": 1, "aula": "<version>" }`). New package `@beff/aula-cloud`: `npx @beff/aula-cloud init <folder>` writes a Cloudflare Wrangler project whose `package.json` lists every released player. Test it locally with `npm install` and `npm run dev`, then deploy it with `npm run deploy`. `aula site` and `aula web` write each page with the same function as a host of players.
