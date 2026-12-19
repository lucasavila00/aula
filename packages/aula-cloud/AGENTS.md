# Work on aula-cloud

This file is for the contributor to aula-cloud. The [README](README.md) is for the people who install and use it. [OPERATING.md](OPERATING.md) is for the agent that installs and runs it. The agent that makes videos has no doc: it reads the descriptions of the MCP tools (`src/mcp.ts` of the Worker). The [repository instructions](../../AGENTS.md) apply here too. The decisions are [ADR 23](../../docs/adr/23-cloud-builds-ahead.md), [ADR 24](../../docs/adr/24-one-unit-a-repository.md), [ADR 25](../../docs/adr/25-cloud-visibility.md), [ADR 26](../../docs/adr/26-only-people-delete.md), [ADR 27](../../docs/adr/27-cloud-reset-before-v1.md), [ADR 28](../../docs/adr/28-cloud-own-oauth-for-mcp.md) and [ADR 29](../../docs/adr/29-cloud-install-is-a-wrangler-project.md).

Until aula v1, an install is disposable (ADR 27): no migration of data of an older release, no upgrade code. Change any stored format in place; an install of an older release is deleted and deployed again.

## The packages

| Package | Is |
| --- | --- |
| `@beff/aula-cloud` (this folder) | The published package: the Worker of aula-cloud, the Wrangler config of the release and the command `aula-cloud wrangler`. It has no build of its own. |
| [`aula-cloud-core`](../aula-cloud-core/README.md) | The data of the pages and cards, and the link formats. It is private: the client and the Worker use it. |
| [`aula-cloud-client`](../aula-cloud-client/README.md) | The web app and the MCP card. It is private: the Worker embeds its build. Its README has its files. |
| [`aula-cloud-worker`](../aula-cloud-worker/README.md) | The Worker and the command `aula-cloud wrangler` (`cli/`). It is private: its build writes `dist/` of this package. Its README has its files. |

| File | Is |
| --- | --- |
| `dist/worker.js` | The Worker: one ES module with `node:*` and `cloudflare:*` external, the `exports` of the package. Wrangler bundles it again in an install. |
| `dist/public/app/` | The web app: the static assets of an install. |
| `dist/licenses/` | The licenses of the packages that the Worker and the web app inline. |
| `dist/cli.js` | The command `aula-cloud wrangler` (`cli/` of aula-cloud-worker), for Node. |
| `wrangler.base.jsonc` | The Wrangler config of the release, with its paths from `.aula-cloud/` of an install. The command adds `routes` and `vars` from `aula-cloud.jsonc`. |
| `install-schema.json` | The JSON schema of `aula-cloud.jsonc`, from its Beff parser (`cli/parsers.ts` of aula-cloud-worker). The build writes it. |
| `container/Dockerfile` | The image of the Container of the builds. |
| `example/` | The whole install: `package.json`, `aula-cloud.jsonc`, `.env.example`, `.gitignore` and `.github/workflows/deploy.yml`. It is the one source: the tests run it, and [aula-cloud-consumer-example](https://github.com/lucasavila00/aula-cloud-consumer-example) is a copy of it. |

- `pnpm --filter aula-cloud-worker build` builds the client and the Worker into `dist/`.
- `package.json` has no dependency: the Worker and the command inline theirs. Wrangler is a peer dependency: an install lists it, so that `npx wrangler` runs.
- The Worker gets the player of any aula version from npm the first time a site, a build or a hosted file needs it, stores it in R2 at `players/<version>/` with the hosted files of `AULA_LANGUAGE`, and serves it from R2. No step before the deploy fills R2.
- The Worker makes the tables of D1 on first use (`records.ts` and `preferences.ts`), with no migration (ADR 27). `records.ts` keeps the builds, deployments, branch heads (`heads`), verdicts (`verdicts`) and archived repositories (`archived_repositories`).
- A release that changes the fields of `aula-cloud.jsonc` says in its changeset what an install changes.

## What the Worker does

| Path | Origin | Does |
| --- | --- | --- |
| `/`, `/projects/…`, `/builds/…` | app | The web app. A visitor with no session is a reader on a public install (`VISIBILITY=public`) and gets only the reader pages: the front page and the published project pages. A writer (a session) sees every page and action. The Builds pages show in the tabs only with Developer mode on. On a private install a visitor with no session goes to `/login`. The old paths `/repositories/…` and `/deployments/…` are gone. There is no redirect (ADR 27). |
| `/login`, `/callback`, `/logout`, `/signed-out` | app | The sign-in of the web app at the issuer: the authorization code flow with PKCE, with the client secret. `/logout` ends the session, and the session at the issuer. An issuer with no `end_session_endpoint` keeps its session: the browser goes to `/signed-out`. `/callback` ends the sign-in of an MCP client too, when the cookie of the web app does not have its state. |
| `/authorize`, `/token`, `/register`, `/.well-known/oauth-authorization-server`, `/.well-known/oauth-protected-resource/mcp` | app | The OAuth server of the MCP clients (`oauth.ts`, `@cloudflare/workers-oauth-provider`, ADR 28): discovery, dynamic client registration and the tokens of the app, in the KV namespace `OAUTH_KV`. GET `/authorize` shows the consent page (`Authorize`); Allow sends the browser to the issuer, which comes back to `/callback`. Each refresh first refreshes the token of the issuer that the grant keeps; a refusal there refuses the refresh and deletes the grant. |
| `/api/artifacts/…` | app | The reads of the git views (`createArtifactsHandler` of `@cloudflare/artifacts/server`), for a writer. A reader gets 404. |
| `/app/…` | app | The scripts and the style of the web app, from `public/app/`. |
| `/mcp` | app | The MCP server (Cloudflare's stateless `createMcpHandler` of `agents`). Each call needs an access token of the app (401 without). |
| `/git/<repository>.git` | app | git's smart HTTP to the repository in Artifacts, with the write token of `remote` in the `Authorization` header. The URL holds no token: `remote` gives a plain URL and a `git clone -c http.<APP_URL>/git/.extraHeader="Authorization: Bearer <token>" <URL>` command, so the path `/git/` is the only one that gets the header. |
| `/r/<repository>/@<commit>/<video>/`, `/r/<repository>/<video>/` | app | The video page (`Video`): the app's top bar, then the video in a frame of the media origin. The frame's URL has a single-use signed grant for the site when the visitor is signed in or the install is private. The address bar keeps this URL. On a public install a reader needs no session; on a private install the link needs a session (else `/login?next=…`). |
| `/s/<id>/` | media | The files of a site from its tar in R2 (`sites/<id>.tar`, with the index at `sites/<id>.json`), and the player files of its aula version (`assets/`, `isolation.js`) from `players/<aula>/` in R2. On a public install they are open; on a private install they need the site's cookie, else 403. A valid grant trades once for that cookie and answers 302 to the same URL without `?grant=`. A used or unknown grant is 403. The page that runs the code of a video is here, and the media domain is only the frame. |
| `/api/preferences` | app | `POST` saves the signed-in person's developer mode (`{ "developerMode": true \| false }`) in the D1 table `preferences`, keyed by the user that the session gives (the email, else the subject). A connection with no session gets 401. The Worker makes the table on its first use, with no migration (ADR 27). |
| `/projects/<repository>/verdict` | app | `POST` writes a verdict (`approved` or `changes`) on the head commit of a branch (`{ "branch": "<name>", "commit": "<sha>", "verdict": "approved" \| "changes" }`) for the signed-in writer. The last verdict of a commit is its state. The draft page sends it; no MCP tool writes a verdict. |
| `/<sha256>/<name>` | app | A hosted file of R2, for anyone, with CORS. 404 when R2 does not have it. The CLI and the players of a repository whose `cloud` is the app read it. |

### The site

A site is the whole folder of `aula site` of a build. The Worker cannot run the engine, so it cannot fill the page of a player or make a site list. `aula site` made both: the page of each video (`<video>/index.html`) and the site list (`site-<build>.json`). The media origin serves them as they are, with the player files of the same aula version from R2. The first build of an aula version gets its player from npm (`players.ts`) before it stores the site. A link of a build opens the page of the video; the link of a repository opens the page of its published videos.

Each build stores its site from the tar of the Container with `storeSite` (`upload.ts`). R2 keeps `sites/<id>.tar` (the files of the site, as one tar) and `sites/<id>.json` (the index: the aula version, the path that the link opens, and each file's offset, size and content type in the tar). The index is written last. A path that the index does not have is 404; a Range request is a range of the file's bytes in the tar.

### The source in git

Each repository is one git repository of Cloudflare Artifacts.

| Part | How |
| --- | --- |
| The guard | A push starts with one pkt-line for each branch that it changes (`<old> <new> refs/heads/<branch>`). The Worker reads only these lines. If one names `main`, it refuses the whole push with a report of receive-pack, so that git shows the reason. An archived repository is refused as a git `ERR` pkt-line: `the repository <name> is archived`. Else it streams the push to Artifacts as it is, with the token of the user in the `Authorization` header (`Bearer` from `remote`, or `Basic` from an old URL with a token). The probe request of a large push (its body is only `0000`) goes through. When Artifacts answers 401, the guard answers as a git service with an `ERR` pkt-line that git prints as `fatal: remote error: …`: the token expired, and the command `remote` + `git config` sets a new one. |
| The builds | Artifacts sends an event for each push to the Workflow `Build`. It skips an archived repository. It writes the head of the branch to D1 (`heads`) first; a push that deletes a branch deletes its row. The Durable Object `Builder` of the commit starts a new Container that gets the commit with git and runs `npm ci`. The step `player` gets the player of the CLI's aula version into R2. Then the Container runs `aula check --snapshot` and `aula site`. The Worker stores the site with `storeSite` (the output of a Container is user input), writes the build to R2 (`builds/<repository>/<commit>.json`): the site and its videos, or the errors, and the time of each step, and records the build in D1 (`records.ts`). Every passed build stores its snapshot at `builds/<repository>/<commit>.snapshot.json`; a passed branch build stores `builds/<repository>/<commit>.diff.json` with the output of `aula diff` and the commit of its merge base with `main` (`base`, or null when there is no `main`). The Container computes the merge base, the Worker builds a missing base build and gives the Container its snapshot, and the Worker validates the snapshot and diff with Beff before it stores them. While it runs, `running/<repository>/<commit>.json` has its step and the time of the push, for `list`. |
| The Container | It runs code of a chat. It has no Internet (`enableInternet: false`) and holds no token. The Worker answers its requests: a read of the commit at `http://source/<repository>.git` (with a read token that only the Worker holds), GET and HEAD requests to `registry.npmjs.org`, and GET requests of aula's hosted files (`/<sha256>/<name>` on `aula.lucasavila.com`, or on the app when it has HTTPS), from R2 only. Each other host fails. At run time nothing calls `aula.lucasavila.com`. |
| `publish` | One publish at a time for each repository (the Durable Object `publish:<repository>`). It refuses unless a person approved the head commit on the branch page and its build passed; the answer carries the commit. If `main` is in the history of the commit, one push of receive-pack moves `main` to it. isomorphic-git fetches only the commit and its history: a Worker has 128 MB. Else the Container merges the commit into `main` with git, before any code of the repository runs, and builds the merge (which stores its snapshot too). The Worker checks that the merge commit has the SHA-1 of its bytes, and `main` and the commit as its parents. Then it pushes its objects to `main` with no force, writes the head of `main` to D1 and deletes the branch verdicts. |

### The cards in the chat

The tool `show` has a view (`ui://aula-cloud/videos.html`), an [MCP App](https://github.com/modelcontextprotocol/ext-apps).

- **Open the video** asks the host to open the link (`ui/open-link`).
- **Publish** calls the tool `publish` through the host, with the token of the connector. The card tells the model the result (`ui/update-model-context`). It refuses, as the branch page does, until a person approved the head commit on the branch page.
- The view makes no request: it declares no CSP, so the host blocks each one. It holds no token, and it runs and loads no file of a bundle.
- The player does not run in the chat. In a view, Claude loads another site only in a frame (`frameDomains`), and it permits that for a custom connector only in some organizations. aula-cloud is always a custom connector.

### The web app

The web app is a thin client of the Worker, with [Inertia](https://inertiajs.com). Each page is a route of the Worker that reads its data and answers with an Inertia page: the name of a React component and its props. Each action (create, archive, **Publish**) is a route that does the work and redirects. The Worker speaks the Inertia protocol itself. In the browser, `@inertiajs/react` only renders the component: the client has no routes and no data of its own.

| Part | How |
| --- | --- |
| The git views | `useCompareBranches` of `@cloudflare/artifacts/react` gives the diff of a branch against `main`, and the diff browser of the Kumo `Artifacts` block shows it. On the Code page (`/projects/<repository>/tree/...` and `/blob/...`), the block with `useArtifactsLoaders` shows the files, a file and the README at a ref and path; a change of place is an Inertia visit to the new URL. They read `/api/artifacts/`, which lets only a writer read and nothing write. |
| The history | The page `/projects/<repository>/commits/<branch>` shows the log of a branch, newest first, 30 commits a page (`?offset=`): message, author and time. The history of `main` also shows who published each version. With developer mode on, a row also shows the short hash and the state of the build. A **History** link on the project page opens the history of `main`; a draft page opens the history of that draft. A row opens `/projects/<repository>/commit/<sha>`: the message, the links of its videos if its build passed, and, with developer mode on, the build state and the code diff against its parent through `useCommitDiff` of `@cloudflare/artifacts/react` and the Kumo diff browser. A reader sees only the history of `main` and commits in it; a writer sees every draft. The Worker reads the log with the Artifacts binding (`repo.log`) and gives the rows as Inertia props. |
| The session | The session cookie holds the access token. Each request checks it with the code of the MCP server. `levelOf` (session.ts) is the one rule that gives a request its level: writer, reader or none. `sessionUser` (session.ts) is the email of the token, else its subject: the key of the person's preferences and the author of a verdict. |
| The branch heads | The pages, `list` and the card read the branch heads in D1 (`heads`), not git. Git is read only where git is the work: the build, `descends` and `publish`. The Worker writes `heads` on each push (the Workflow `Build`) and on each app change: creating a repository (no rows), publish (`main` moves) and delete of a branch. An archive keeps the heads and the verdicts. |
| The archive | A project menu has **Archive**, which opens the vendored Kumo Artifacts delete dialog with the text of aula-cloud and asks for the name of the project. `DELETE /projects/<repository>` writes a row in `archived_repositories`; it does not delete the repository. An archived repository is hidden from the pages and from the MCP tools `list` and `show`, its pages and `/r/` links give 404, `remote`, push and publish are refused with `the repository <name> is archived`, and a new repository of that name is refused with the same message. Its git repository and its sites stay. The operator restores it by deleting its row in D1, as [OPERATING.md](OPERATING.md#archive-a-repository) says. |
| The review | A branch page has **Approve** and **Ask for changes**, beside its state and **Publish**. A verdict is on the head commit of the branch, by a signed-in writer; the last verdict of a commit is its state. A new push has no verdict, so the page says that a newer version is not approved. With developer mode off, the state and a refused Publish speak of versions; with it on they name the short commit. |
| The profile menu | The top bar (aula-ui) shows the signed-in user as a profile button on every page. Its menu shows the name and the email, the **Developer mode** switch and **Sign out**. Turning the switch sends `POST /api/preferences` and loads the page again. Developer mode hides the **Code** tab, the **Builds** tab, the build state of a draft, the **Code diff against main** section and the code diff of a commit; it does not protect the code (ADR 25). A direct URL of the Code tab still works. |
| The media sign-in | The app gives the frame of a video a signed grant for one site, in the frame's URL. The grant carries a random id kept in KV for 60 s; the media origin checks and deletes the id, sets its own cookie for `/s/<site>/` (`SameSite=None; Secure; Partitioned`) and redirects to the same URL without the grant (media-auth.ts). A second request with the same grant gets 403. |
| A video on a page | It plays in a frame of the media origin, at its link: the video link page (`Video`) has the app's top bar and a full-height frame, and the draft page has two frames. The pages are cross-origin isolated, and the media origin lets the app frame a video, so the player in the frame is isolated too. |
| The Storybook | `packages/aula-storybook` renders each page and state of the web app and the MCP card with fixture props and a fake Artifacts fetch. A UI change is checked there before it is merged, with no release or deploy. |
| The data of a video | Its title, its description and its chapter count are those of its `aula-bundle.json`. Its series are those of the site list. The check of the site requires them. |
| The pictures | The pictures of the repositories and of the videos are placeholders. |

## The tests

| Test | Checks |
| --- | --- |
| `packages/web-tests/tests/cloud.spec.ts` | The app, in a copy of `example/` that installs the packed package, with `aula-cloud wrangler` and `wrangler dev`, a local fake npm registry for players and a real Keycloak in Docker: the first build gets the player from npm, the tokens, the pushes and their builds in Containers, the stored snapshots and branch diffs, the guard of `main`, the requests that the Container can make, the card of `show`, `publish` (approval, a fast-forward, a merge, a conflict), the OAuth server of the MCP clients (registration, consent, sign-in, a refresh, and a refresh that the issuer refuses after a sign-out there), and the web app from the sign-in to the sign-out, including the branch heads in D1, the verdicts and their state, the history of a branch, its build states, the page of a commit and the archive of a repository. |
| `packages/aula-cloud-worker/test/cli/config.test.ts` | The routes and vars that `aula-cloud wrangler` adds, and the error of a missing or wrong field of `aula-cloud.jsonc`. |
| `packages/dev-scripts/pack-check.sh` | `aula-cloud wrangler` and `wrangler deploy --dry-run` of a copy of `example/` that installs the tarball: Wrangler bundles the Worker with its classes, reads the web app and builds the image of the Container. |

CI runs the web test (the `cloud` group of `packages/web-tests/groups.ts`) in one Chromium job, when a change affects aula-cloud. The job packs the packages and starts Keycloak one time.

CI does not test a real Cloudflare account. To test a release on one, with Cloudflare Access as the issuer, follow [docs/testing-cf.md](docs/testing-cf.md).

To run them locally, you need Docker, Git 2.32 or later, the built player and the site of the fixtures:

```bash
pnpm --filter @beff/aula-player build
pnpm --filter web-tests sites
pnpm --filter web-tests exec playwright test tests/cloud.spec.ts --project cloud-chromium
```

## The dev loop

Build the package (`pnpm --filter aula-cloud-worker build`), then run `npx wrangler dev --port 8787 --ip 127.0.0.1 --no-infer-origin-from-routes` in `example/` after `npm install` and `npx aula-cloud wrangler` there, with the `.dev.vars` of [OPERATING.md](OPERATING.md#run-it-on-this-machine). For the package of this checkout, run `npm install --no-save ..` in `example/`. It needs an issuer at `http://127.0.0.1:8080/realms/aula`. The Keycloak of the tests has it: its realm `aula` has the client `aula-cloud` (confidential, with the secret `the client secret of the tests`, and the audience of the local app, `http://localhost:8787`), and a user `alice` (password `alice`).

```bash
docker run --rm -p 127.0.0.1:8080:8080 \
  -v "$PWD/packages/web-tests/keycloak:/opt/keycloak/data/import:ro" \
  quay.io/keycloak/keycloak:26.8.2@sha256:8671e6d0c04be1cbad611282a4f01180c548af08a2b028686b00245e90c24406 \
  start-dev --import-realm
```

To call `/mcp`, connect a client as a person does (`claude mcp add --transport http aula-cloud http://localhost:8787/mcp`), or as `signIn` of `packages/web-tests/cloud-setup.ts` does.
