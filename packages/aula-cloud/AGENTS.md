# Work on aula-cloud

This file is for the contributor to aula-cloud. The [README](README.md) is for the people who install and use it. [OPERATING.md](OPERATING.md) is for the agent that installs and runs it. The agent that makes videos has no doc: it reads the descriptions of the MCP tools (`src/mcp.ts` of the Worker). The [repository instructions](../../AGENTS.md) apply here too. The decisions are [ADR 23](../../docs/adr/23-cloud-builds-ahead.md), [ADR 24](../../docs/adr/24-one-unit-a-repository.md) [ADR 25](../../docs/adr/25-cloud-visibility.md), [ADR 26](../../docs/adr/26-only-people-delete.md), [ADR 27](../../docs/adr/27-cloud-reset-before-v1.md) and [ADR 28](../../docs/adr/28-cloud-own-oauth-for-mcp.md).

Until aula v1, an install is disposable (ADR 27): one schema file, no migration of data of an older release, no upgrade code. Change any stored format in place; an install of an older release is deleted and deployed again.

## The packages

| Package | Is |
| --- | --- |
| `@beff/aula-cloud` (this folder) | The published package: the command `aula-cloud`, and the Wrangler project that it writes. |
| [`aula-cloud-core`](../aula-cloud-core/README.md) | The data of the pages and cards, and the link formats. It is private: the client and the Worker use it. |
| [`aula-cloud-client`](../aula-cloud-client/README.md) | The web app and the MCP card. It is private: the Worker embeds its build. Its README has its files. |
| [`aula-cloud-worker`](../aula-cloud-worker/README.md) | The Worker only. It is private: this package ships its build. Its README has its files. |

| File | Does |
| --- | --- |
| `src/cli.ts` | The command: `init`, `deploy`, `deploy --dry-run` and `dev`. |
| `src/init.ts` | Writes the three files of `init`. |
| `src/settings.ts` | Checks the settings. |
| `src/plan.ts` | The text of `--dry-run`. |
| `src/r2.ts` | Which hosted files R2 has: the R2 API lists them, or Wrangler reads the local R2. |
| `template/` | `wrangler.jsonc` and the Container of the builds. |
| `migrations/` | The D1 migrations: `0001_schema.sql` makes the `builds` and `deployments` tables. The Worker makes the `preferences` table on its first use, with no migration. |
| `scripts/build.ts` | The published manifest: it adds the player of its own version. |

- `pnpm build` builds the client and the Worker, and copies `dist/worker.js`, `dist/app/` and `dist/licenses/` into `dist/`.
- `package.json` depends on Wrangler only. The published manifest depends also on the player of its own version (`"aula-player-<version>": "npm:@beff/aula-player@<version>"`), whose hosted files `deploy` and `dev` read. The Worker gets the player of any aula version from npm the first time a site needs it, stores it in R2 at `players/<version>/`, and serves it from R2.
- A release adds only D1 migrations and Durable Objects.

## What `deploy` and `dev` write

Each run writes `.aula-cloud/` again, but its state (`.wrangler/`):

| In `.aula-cloud/` | From |
| --- | --- |
| `wrangler.jsonc` | `template/wrangler.jsonc`, with a first line that names the version. A run of an earlier version than that line stops. |
| `src/worker.js`, `licenses/`, `public/app/` | `dist/` |
| `container/` | `template/container/` |
| `migrations/` | `migrations/` |

- The hosted files that `deploy` copies are those that the `aula-player.json` of the player of its own version lists (`hosted`). When the Worker first needs a player of another aula version, it gets its package from npm, stores it at `players/<version>/` in R2, and copies its hosted files of `AULA_LANGUAGE`. The D1 step is `wrangler d1 migrations apply --remote`.
- [OPERATING.md](OPERATING.md) has the steps of `deploy` and the local URLs of `dev`.

## What the Worker does

| Path | Origin | Does |
| --- | --- | --- |
| `/`, `/repositories/…`, `/builds/…`, `/deployments/…` | app | The web app. A visitor with no session is a reader on a public install (`VISIBILITY=public`) and gets only the reader pages: the front page, the published repository pages and the deployments pages. A writer (a session) sees every page and action, including the builds. On a private install a visitor with no session goes to `/login`. |
| `/login`, `/callback`, `/logout`, `/signed-out` | app | The sign-in of the web app at the issuer: the authorization code flow with PKCE, with the client secret. `/logout` ends the session, and the session at the issuer. An issuer with no `end_session_endpoint` keeps its session: the browser goes to `/signed-out`. `/callback` ends the sign-in of an MCP client too, when the cookie of the web app does not have its state. |
| `/authorize`, `/token`, `/register`, `/.well-known/oauth-authorization-server`, `/.well-known/oauth-protected-resource/mcp` | app | The OAuth server of the MCP clients (`oauth.ts`, `@cloudflare/workers-oauth-provider`, ADR 28): discovery, dynamic client registration and the tokens of the app, in the KV namespace `OAUTH_KV`. GET `/authorize` shows the consent page (`Authorize`); Allow sends the browser to the issuer, which comes back to `/callback`. Each refresh first refreshes the token of the issuer that the grant keeps; a refusal there refuses the refresh and deletes the grant. |
| `/api/artifacts/…` | app | The reads of the git views (`createArtifactsHandler` of `@cloudflare/artifacts/server`), for a writer. A reader gets 404. |
| `/app/…` | app | The scripts and the style of the web app, from `public/app/`. |
| `/mcp` | app | The MCP server (Cloudflare's stateless `createMcpHandler` of `agents`). Each call needs an access token of the app (401 without). |
| `/git/<repository>.git` | app | git's smart HTTP to the repository in Artifacts, with the write token of `remote` in the `Authorization` header. The URL holds no token: `remote` gives a plain URL and a `git clone -c http.<APP_URL>/git/.extraHeader="Authorization: Bearer <token>" <URL>` command, so the path `/git/` is the only one that gets the header. |
| `/upload/<token>` | app | Takes a tar of the folder of `aula site` and stores it in R2. It runs no code of the upload. |
| `/v/<id>/`, `/r/<repository>/@<commit>/<video>/`, `/r/<repository>/<video>/` | app | The links. Each sends the viewer to the media origin. On a public install they need no session. On a private install they need a session (else `/login?next=…`), then send a short-lived signed grant for the site to the media origin. |
| `/s/<id>/` | media | The files of a site from R2, and the player files of its aula version (`assets/`, `isolation.js`) from `players/<aula>/` in R2. Each HTML page gets the `<meta name="aula-host">` element of its top bar. On a public install they are open; on a private install they need the grant or the site's cookie, else 403. The page that runs the code of a video is here. |
| `/s/<id>/aula-host.json` | media | The description of the top bar of the site, after the media sign-in check, with `Cache-Control: no-store`: the repository, the branch and the build (or the repository and the deployment, for a reader), the user of the session, the user's email and whether developer mode is on. |
| `/api/preferences` | app | `POST` saves the signed-in person's developer mode (`{ "developerMode": true \| false }`) in the D1 table `preferences`, keyed by the user that the session gives (the email, else the subject). A connection with no session gets 401. The Worker makes the table on its first use, with no migration (ADR 27). |
| `/<sha256>/<name>` | app | A hosted file of R2, for anyone, with CORS. 404 when R2 does not have it. The CLI and the players of a repository whose `cloud` is the app read it. |

### The upload

The upload is the whole folder of `aula site`. The Worker cannot run the engine, so it cannot fill the page of a player or make a site list. `aula site` made both: the page of each video (`<video>/index.html`) and the site list (`site-<build>.json`). The media origin serves them as they are, with the player files of the same aula version from R2. The first upload of an aula version gets its player from npm (`players.ts`) before it answers. The link opens the page of the video when the upload has one bundle, else the root of the site.

The upload URL is `<payload>.<HMAC>`, signed with `UPLOAD_SECRET`. R2 keeps `sites/<id>/` (the files), `sites/<id>.json` (the aula version and the path that the link opens) and `used/<id>`.

### The source in git

Each repository is one git repository of Cloudflare Artifacts.

| Part | How |
| --- | --- |
| The guard | A push starts with one pkt-line for each branch that it changes (`<old> <new> refs/heads/<branch>`). The Worker reads only these lines. If one names `main`, it refuses the whole push with a report of receive-pack, so that git shows the reason. Else it streams the push to Artifacts as it is, with the token of the user in the `Authorization` header (`Bearer` from `remote`, or `Basic` from an old URL with a token). The probe request of a large push (its body is only `0000`) goes through. When Artifacts answers 401, the guard answers as a git service with an `ERR` pkt-line that git prints as `fatal: remote error: …`: the token expired, and the command `remote` + `git config` sets a new one. |
| The builds | Artifacts sends an event for each push to the Workflow `Build`. The Durable Object `Builder` of the commit starts a new Container that gets the commit with git and runs `npm ci`, `aula check` and `aula site`. The Worker stores the site with the checks of an upload, writes the build to R2 (`builds/<repository>/<commit>.json`): the site and its videos, or the errors, and the time of each step, and records the build in D1 (`records.ts`). While it runs, `running/<repository>/<commit>.json` has its step and the time of the push, for `list`. |
| The Container | It runs code of a chat. It has no Internet (`enableInternet: false`) and holds no token. The Worker answers its requests: a read of the commit at `http://source/<repository>.git` (with a read token that only the Worker holds), GET and HEAD requests to `registry.npmjs.org`, and GET requests of aula's hosted files (`/<sha256>/<name>` on `aula.lucasavila.com`, or on the app when it has HTTPS), from R2 only. Each other host fails. At run time nothing calls `aula.lucasavila.com`. |
| `publish` | One publish at a time for each repository (the Durable Object `publish:<repository>`). If `main` is in the history of the commit, one push of receive-pack moves `main` to it. isomorphic-git fetches only the commit and its history: a Worker has 128 MB. Else the Container merges the commit into `main` with git, before any code of the repository runs, and builds the merge. The Worker checks that the merge commit has the SHA-1 of its bytes, and `main` and the commit as its parents. Then it pushes its objects to `main` with no force. |

### The cards in the chat

The tool `show` has a view (`ui://aula-cloud/videos.html`), an [MCP App](https://github.com/modelcontextprotocol/ext-apps).

- **Open the video** asks the host to open the link (`ui/open-link`).
- **Publish** calls the tool `publish` through the host, with the token of the connector. The card tells the model the result (`ui/update-model-context`).
- The view makes no request: it declares no CSP, so the host blocks each one. It holds no token, and it runs and loads no file of a bundle.
- The player does not run in the chat. In a view, Claude loads another site only in a frame (`frameDomains`), and it permits that for a custom connector only in some organizations. aula-cloud is always a custom connector.

### The web app

The web app is a thin client of the Worker, with [Inertia](https://inertiajs.com). Each page is a route of the Worker that reads its data and answers with an Inertia page: the name of a React component and its props. Each action (create, delete, **Publish**) is a route that does the work and redirects. The Worker speaks the Inertia protocol itself. In the browser, `@inertiajs/react` only renders the component: the client has no routes and no data of its own.

| Part | How |
| --- | --- |
| The git views | `useCompareBranches` of `@cloudflare/artifacts/react` gives the diff of a branch against `main`, and the diff browser of the Kumo `Artifacts` block shows it. On the Code page (`/repositories/<repository>/tree/...` and `/blob/...`), the block with `useArtifactsLoaders` shows the files, a file and the README at a ref and path; a change of place is an Inertia visit to the new URL. They read `/api/artifacts/`, which lets only a writer read and nothing write. |
| The session | The session cookie holds the access token. Each request checks it with the code of the MCP server. `levelOf` (session.ts) is the one rule that gives a request its level: writer, reader or none. `sessionUser` (session.ts) is the email of the token, else its subject: the key of the person's preferences. |
| The profile menu | The top bar (aula-ui) shows the signed-in user as a profile button on every page. Its menu shows the name and the email, the **Developer mode** switch and **Sign out**. Turning the switch sends `POST /api/preferences` and loads the page again. Developer mode hides the **Code** tab and the **Code diff against main** section; it does not protect the code (ADR 25). A direct URL of the Code tab still works. |
| The media sign-in | On a private install, the app sends the browser to the media origin with a signed grant for one site. The media origin checks it and sets its own cookie for `/s/<site>/` (media-auth.ts). |
| A video on a page | It plays in a frame, at its link. The page is cross-origin isolated, and the media origin lets the pages of the app frame the page of a video, so the player in the frame is isolated too. |
| The Storybook | `packages/aula-storybook` renders each page and state of the web app and the MCP card with fixture props and a fake Artifacts fetch. A UI change is checked there before it is merged, with no release or deploy. |
| The data of a video | Its title, its description and its chapter count are those of its `aula-bundle.json`. Its series are those of the site list. The check of the site requires them. |
| The pictures | The pictures of the repositories and of the videos are placeholders. |

## The tests

| Test | Checks |
| --- | --- |
| `test/init.test.ts` | The files of `init`. |
| `test/r2.test.ts` | The local check with Wrangler's local R2, and the list of the R2 API with a fake API. |
| `packages/web-tests/tests/cloud.spec.ts` | The app, in an install of the packed package with `aula-cloud dev`, a local fake npm registry for players and a real Keycloak in Docker: the first upload gets the player from npm, a second upload of the same version does not, the tokens, the uploads and each refusal, the pushes and their builds in Containers, the guard of `main`, the requests that the Container can make, the card of `show`, `publish` (a fast-forward, a merge, a conflict), the OAuth server of the MCP clients (registration, consent, sign-in, a refresh, and a refresh that the issuer refuses after a sign-out there), and the web app from the sign-in to the sign-out. |
| `packages/web-tests/tests/cloud-upgrade.spec.ts` | An upgrade: an install of the version N, then the same checkout packed as N+1 with one more D1 migration, Durable Object and player. `deploy --dry-run` prints the plan and changes no state. `dev` of N+1 plays the link of N, an upload of N+1 gets the player of N+1 from npm, and D1 keeps the data of N. A setting with no value stops `dev` and `deploy --dry-run`. |

CI runs the two web tests (the `cloud` and `cloud-upgrade` groups of `packages/web-tests/groups.ts`) in two Chromium jobs, when a change affects aula-cloud. Each job packs the packages and starts Keycloak one time for its one test.

CI does not test a real Cloudflare account. To test a release on one, with Cloudflare Access as the issuer, follow [docs/testing-cf.md](docs/testing-cf.md).

To run them locally, you need Docker, Git 2.32 or later, the built player and the site of the fixtures:

```bash
pnpm --filter @beff/aula-player build
pnpm --filter web-tests sites
pnpm --filter web-tests exec playwright test tests/cloud.spec.ts tests/cloud-upgrade.spec.ts --project cloud-chromium --project cloud-upgrade-chromium
```

## The dev loop

`aula-cloud dev` needs an issuer at `http://127.0.0.1:8080/realms/aula`. The Keycloak of the tests has it: its realm `aula` has the client `aula-cloud` (confidential, with the secret that `dev` sets, and the audience of `dev`, `http://localhost:8787`), and a user `alice` (password `alice`).

```bash
docker run --rm -p 127.0.0.1:8080:8080 \
  -v "$PWD/packages/web-tests/keycloak:/opt/keycloak/data/import:ro" \
  quay.io/keycloak/keycloak:26.8.2@sha256:8671e6d0c04be1cbad611282a4f01180c548af08a2b028686b00245e90c24406 \
  start-dev --import-realm
```

To call `/mcp`, connect a client as a person does (`claude mcp add --transport http aula-cloud http://localhost:8787/mcp`), or as `signIn` of `packages/web-tests/cloud-setup.ts` does.
