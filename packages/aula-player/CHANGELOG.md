# @beff/aula-player

## 0.42.0

### Minor Changes

- e9856cc: aula-cloud has the voice **Cloud** (`cloud/voice`): Cloudflare AI speaks it, with the model and the speaker of the language of the install from one table in the Worker (`@cf/deepgram/aura-2-en` / `pandora` for `en`, `@cf/deepgram/aura-2-es` / `aquila` for `es`, `google/gemini-3.8-flash-tts` / `Kore` for `pt-BR`). The build of a commit has a new step, `narration`, after `aula check`: it makes each cue that R2 does not have, at `cues/<sha256 of the cue key>`, and `list` shows its progress (`building: narration, 12/40 cues`). The player of a narrated site lists Cloud and reads its cues; a play calls no model. A failed call of Cloudflare AI fails the build at `narration`. An `en` or `es` install uses Workers AI and needs no credits; a `pt-BR` install loads AI Gateway credits. `npx aula-cloud wrangler --dev` binds `AI` to a fake model of the Worker, for `wrangler dev`.

  The CLI has the command `aula narrate <url>`, which only the build of aula-cloud runs. `aula site`, `aula web` and `aula export` do not have `cloud/voice`: `aula export --voice cloud/voice` is the error "only aula-cloud speaks cloud/voice".

- 0ef982f: The player no longer draws a top bar or reads the `<meta name="aula-host">` element. A host that shows a bar draws it in its own page, as `@beff/aula-cloud` does above the frame of the video. Every video gets the host's bar, including videos made with an older aula.

### Patch Changes

- cf33b30: The site list, the view titles and the slides text now live in the player package. No behavior changes.
- Updated dependencies [8e1c6bc]
- Updated dependencies [0ef982f]
  - @beff/aula@0.42.0

## 0.41.0

### Patch Changes

- 4cde1bb: The page loads the thumbnail modules of a wave together before it draws any of them, so the
  thumbnails of the first screen show together.
  - @beff/aula@0.41.0

## 0.40.0

### Patch Changes

- @beff/aula@0.40.0

## 0.39.0

### Patch Changes

- f9e7b35: Every page of aula-cloud and every video page has a profile menu in the top bar. It shows the
  signed-in person's name and email, **Developer mode** and **Sign out**. Developer mode is off by
  default: a repository page has no **Code** tab and a branch page has no **Code diff against main**
  section until the person turns it on. The setting belongs to the person and stays after a sign-out.

  Developer mode hides the code; it does not protect it (ADR 25): the URL of the Code tab still
  works. The Worker keeps the preference in the D1 table `preferences`, made on first use with no
  migration.

- 211e4a7: All of aula's React code follows one rule set and one build with the React Compiler. The aula-cloud web app builds with Vite and the same compiler as the player, and its pages and MCP card are in Storybook for UI work without a release or deploy.
- Updated dependencies [ab40102]
  - @beff/aula@0.39.0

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

- @beff/aula@0.38.0

## 0.37.1

### Patch Changes

- Updated dependencies [dffa0f7]
  - @beff/aula@0.37.1

## 0.37.0

### Patch Changes

- @beff/aula@0.37.0

## 0.36.3

### Patch Changes

- @beff/aula@0.36.3

## 0.36.2

### Patch Changes

- @beff/aula@0.36.2

## 0.36.1

### Patch Changes

- @beff/aula@0.36.1

## 0.36.0

### Minor Changes

- adb3842: aula-cloud builds each commit that is pushed to a branch of a repository, in a Cloudflare Container: `npm ci`, `aula check` and `aula site`. `list` gives the preview link of each video of a commit (`/r/<repository>/@<commit>/<video>/`), or the errors of its build. `publish` refuses a commit whose build failed, merges the commit into `main` when `main` moved, and gives the published links (`/r/<repository>/<video>/`). The Container has no Internet: it reaches only npm's registry and the hosted files of aula, which the app keeps in R2.

  `aula-cloud init` needs `--language <en|pt-BR|es>`, the language of the repositories that the app builds. `npm run dev` and `npm run deploy` first copy the hosted files of that language into R2.

  The `aula-player.json` of the player lists the hosted files of each language (`hosted`): the URL, the name and the SHA-256 of each file that `aula check` and `aula site` of a repository in it load.

- 27782bf: The player owns all its UI text. The `index.html` of the player has only three slots: `{{aula:lang}}`, `{{aula:title}}` and `{{aula:data}}`. It has the splash text of each language, and shows the text of the page's `lang` with CSS, also with JavaScript off. `player-page` and `site-files` of the engine take no splash strings and no view labels. A host writes the title of the video in `<title>` and `og:title`; the player adds the label of the view when it starts.
- 28b6e6d: Breaking: the folder with an `aula.json` is a repository. `VideoInputs.rootTheme` is now `repositoryTheme`, and each `aula` command takes `--repository <folder>` in place of `--root <folder>`. The documentation of the method, the help text of the CLI and the text of aula-cloud use the word "repository".

### Patch Changes

- 587d99a: Live edits in `aula web` no longer stop the app when it asks the narrator for a cue that it spoke before. The narrator now copies the word-time arrays of a kept speech as well as its samples, so transferring a speech to the page does not detach the copy that the worker keeps.
- 89c780e: Short command output: each finding prints on one line with its place and code, each fix once below the first finding that has it, and a note is a finding with the severity `note`. A clean video prints no line in a repository check, and a clean pass is one line. A video prints at most 5 lines of each code, then one line that names `--json` for the rest. Progress prints as one line that replaces itself only when stderr is a terminal. The pool, download, done and summary lines are gone. `preview` prints one line per chapter folder, `export` prints one result line with the duration and music, a video of one chapter prints no `Pace of the video` line, and a run that is not clean ends with one `next:` line.
- f8a27b2: The web apps of aula are styled with Tailwind CSS classes: the aula-cloud web app, the player and the homepage and docs pages. They share one Tailwind setup and the page tokens of aula-engine, and keep only a small base layer of theme values and resets. The pages look the same.
- Updated dependencies [28b6e6d]
  - @beff/aula@0.36.0

## 0.35.0

### Minor Changes

- 60b0244: New package `@beff/aula-player`: the web player of each version of aula, as a page template with no video in it, and `aula-player.json` (`{ "format": 1, "aula": "<version>" }`). New package `@beff/aula-cloud`: `npx @beff/aula-cloud init <folder>` writes a Cloudflare Wrangler project whose `package.json` lists every released player. Test it locally with `npm install` and `npm run dev`, then deploy it with `npm run deploy`. `aula site` and `aula web` write each page with the same function as a host of players.

### Patch Changes

- Updated dependencies [4ff4431]
- Updated dependencies [c31d8e6]
- Updated dependencies [cff16d2]
- Updated dependencies [eae8d30]
- Updated dependencies [259366a]
- Updated dependencies [4728196]
- Updated dependencies [4eed66f]
- Updated dependencies [755543f]
- Updated dependencies [dd60f33]
- Updated dependencies [1c98057]
- Updated dependencies [2466f21]
- Updated dependencies [26f6770]
  - @beff/aula@0.35.0
