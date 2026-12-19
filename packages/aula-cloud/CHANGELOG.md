# @beff/aula-cloud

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
