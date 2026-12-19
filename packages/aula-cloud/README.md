# @beff/aula-cloud

A Cloudflare Worker that gives a link for each video that Claude makes with aula, and keeps the source of each repository in git. Claude builds the site with `aula site`, calls the MCP tool `upload`, and sends the folder to the upload URL. The app keeps it in R2 and plays it on the player of its own version of aula, so an old video keeps playing after an upgrade.

## Install

```bash
npx @beff/aula-cloud@latest init videos-app --language en
cd videos-app
npm install
npx aula-cloud dev      # test it locally at http://localhost:8787/
npx aula-cloud deploy   # set the values of .env first
```

The company's folder has two files of its own. All other files come from the installed version of `@beff/aula-cloud`:

```
videos-app/
├── package.json     one dependency: "@beff/aula-cloud": "<version>"
├── .env             the settings and the secrets (Git ignores it)
└── .aula-cloud/     the Wrangler project: aula-cloud writes it again on each run (Git ignores it)
```

## Settings

`init` writes `.env` with example values. A variable of the environment wins over its line of `.env` (use this in CI). A setting with no value stops the command before it writes or deploys anything, with the line to add: `UPLOAD_SECRET is not set: add UPLOAD_SECRET=<a long random value> to .env`.

| Setting                 | What                                                                                                                                                          |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `APP_URL`               | The URL of the app. The MCP server is at `<APP_URL>/mcp`. Each token must have this URL as its audience (`aud`).                                              |
| `MEDIA_URL`             | A second origin that serves the videos, so that their code cannot act as the app. Route it to the Worker too, for example the custom domain `media.acme.com`. |
| `OIDC_ISSUER`           | The issuer of the tokens, for example `https://keycloak.acme.com/realms/videos`. The app reads its keys from its OIDC discovery.                              |
| `OIDC_CLIENT_ID` | The client of the web app at the issuer, for example `aula-cloud`. `init` writes `aula-cloud`. |
| `AULA_LANGUAGE`         | The language of the repositories that the app builds: `en`, `pt-BR` or `es`. `init --language` writes it.                                                            |
| `UPLOAD_SECRET`         | Signs the upload URLs: a long random value. `init` writes one.                                                                                                |
| `CLOUDFLARE_ACCOUNT_ID` | The account to deploy to. `deploy` only.                                                                                                                      |
| `CLOUDFLARE_API_TOKEN`  | An API token of that account, with the permissions of Workers, R2, D1 and Containers. `deploy` only.                                                          |

The largest upload (500 MB), the Worker name (`aula-cloud`), the R2 bucket (`aula-cloud-bundles`) and the D1 database (`aula-cloud`) are constants, not settings.

In the realm of `OIDC_ISSUER`, make two clients: one for Claude, and the client `OIDC_CLIENT_ID` of the web app. Give each a mapper of the type _Audience_ with `APP_URL` as its _Included Custom Audience_, added to the access token. Make the client of the web app public, with the standard flow, PKCE (`S256`), the redirect URI `<APP_URL>/callback` and the post logout redirect URI `<APP_URL>/`. There is no role: a valid token of the issuer for the app can use every tool and every page.

## Commands

| Command                                                      | Does                                                                                                                                                             |
| ------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `npx @beff/aula-cloud@latest init <folder> --language <tag>` | Writes `package.json`, `.env` and `.gitignore`. Nothing else.                                                                                                    |
| `npx aula-cloud deploy`                                      | The steps below, on Cloudflare. The first deploy and each upgrade are the same command.                                                                          |
| `npx aula-cloud deploy --dry-run`                            | Steps 1 and 2, then prints what `deploy` would do and the diff of `wrangler.jsonc` against the `.aula-cloud/` of the last run. It changes nothing on Cloudflare. |
| `npx aula-cloud dev`                                         | The same steps on this machine: `wrangler dev`, with its state in `.aula-cloud/.wrangler/`.                                                                      |

| Step | `deploy` does                                                                                                                                                                                                 |
| ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1    | Checks the settings.                                                                                                                                                                                          |
| 2    | Writes `.aula-cloud/`: `wrangler.jsonc`, the Worker and its web app (`public/app/`), the Container of the builds, the D1 migrations and `public/players/<version>/` for each player. |
| 3    | Copies the hosted files of `AULA_LANGUAGE` of each player (the voice weights, and the tagger of `pt-BR` and `es`) from aula's host into R2. It checks the SHA-256 of each file, and skips a file that R2 has. |
| 4    | Applies the D1 migrations (`wrangler d1 migrations apply --remote`).                                                                                                                                          |
| 5    | `wrangler deploy`: the Worker, the players, the bindings and the Durable Objects, with the settings of `.env` as secrets of the Worker.                                                                       |

Before the first deploy, make the R2 bucket and the D1 database. Steps 3 and 4 need them:

```bash
npx wrangler r2 bucket create aula-cloud-bundles
npx wrangler d1 create aula-cloud --update-config=false
```

`dev` serves the app at `http://localhost:8787` and the media origin at `http://127.0.0.1:8787` (the same port, another host name), with the issuer `http://127.0.0.1:8080/realms/aula`. It reads only `AULA_LANGUAGE` and `UPLOAD_SECRET` of `.env`; the client of the web app is `aula-cloud`. The git repositories need Git 2.32 or later, and the builds need Docker.

A Worker takes a request body of at most 100 MB on the Free and Pro plans of Cloudflare: that limits an upload and a push.

## Upgrade

An upgrade is a change of the one version, then the same command as the first deploy:

```console
$ npm install @beff/aula-cloud@latest
$ npx aula-cloud deploy --dry-run
aula-cloud 0.36.0 → 0.37.0 (.aula-cloud/, nothing deployed)
  players     + 0.37.0
  R2          1 hosted file of pt-BR to copy
  D1          1 migration to apply: 0002_review_comments.sql
--- wrangler.jsonc
+     "Review": { "type": "durable-object", "storage": "sqlite" },
$ npx aula-cloud deploy
copied 1 hosted file · applied 1 migration · deployed aula-cloud 0.37.0 at https://videos.acme.com
```

Each version of `@beff/aula-cloud` depends on every released player, so an install goes from any version to any later version in one `deploy`. A release only adds D1 migrations and Durable Objects. An install does not go back to an earlier version: `deploy` and `dev` stop when `.aula-cloud/` is of a later version.

### Deploy from CI

aula ships no updater. The company's dependency bot (Dependabot or Renovate) opens a pull request for each release of the one dependency. This GitHub Actions workflow deploys each push to `main`. Add each name of `.env` as a secret of the repository.

```yaml
name: deploy
on:
  push:
    branches: [main]
jobs:
  deploy:
    runs-on: ubuntu-24.04
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 26
      - run: npm ci
      - run: npx aula-cloud deploy
        env:
          APP_URL: ${{ secrets.APP_URL }}
          MEDIA_URL: ${{ secrets.MEDIA_URL }}
          OIDC_ISSUER: ${{ secrets.OIDC_ISSUER }}
          OIDC_CLIENT_ID: ${{ secrets.OIDC_CLIENT_ID }}
          AULA_LANGUAGE: ${{ secrets.AULA_LANGUAGE }}
          UPLOAD_SECRET: ${{ secrets.UPLOAD_SECRET }}
          CLOUDFLARE_ACCOUNT_ID: ${{ secrets.CLOUDFLARE_ACCOUNT_ID }}
          CLOUDFLARE_API_TOKEN: ${{ secrets.CLOUDFLARE_API_TOKEN }}
```

## What the Worker does

| Path                                    | Origin | Does                                                                                                                                                                                                                                                                             |
| --------------------------------------- | ------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `/`, `/repositories/…` | app | The web app: `/` shows a banner for each repository with its published videos under it (the title of each video of `main`, a link to its published link). The page of a repository shows its published videos by series. The other pages show the branches of each repository, and **Publish**. Each page needs a session. |
| `/login`, `/callback`, `/logout` | app | The sign-in of the web app at the issuer: the authorization code flow with PKCE. **Sign out** ends the session and the session at the issuer. |
| `/api/artifacts/…` | app | The reads of the git views (`createArtifactsHandler` of `@cloudflare/artifacts/server`), for a session. |
| `/app/…` | app | The scripts and the style of the web app, from `public/app/`. |
| `/mcp`                                  | app    | The MCP server (Cloudflare's stateless `createMcpHandler` of `agents`). Its tools: `upload`, `list`, `remote`, `publish` and `show`. Each call needs a token of the issuer for the app (401 without).                                                                                    |
| `/.well-known/oauth-protected-resource` | app    | Names the issuer, for the connector of Claude.                                                                                                                                                                                                                                   |
| `/git/<repository>.git`                       | app    | The git URL of a repository: git's smart HTTP to its repository in Artifacts, with the token of `remote`. It refuses each push that names `main`.                                                                                                                                      |
| `/upload/<token>`                       | app    | Takes a tar of the folder of `aula site`, stores it in R2 and answers with the link. It runs no code of the upload. It refuses an upload with no valid `aula-bundle.json`, of an aula version with no player (`no player for aula 0.30.0`), or over `MAX_UPLOAD_BYTES` (500 MB). |
| `/v/<id>/`                              | app    | The link of an upload. It sends the viewer to the media origin. It needs no token.                                                                                                                                                                                               |
| `/r/<repository>/@<commit>/<video>/`          | app    | The preview link of a video of a built commit. It sends the viewer to the media origin.                                                                                                                                                                                          |
| `/r/<repository>/<video>/`                    | app    | The published link: the video of the build of `main`.                                                                                                                                                                                                                            |
| `/s/<id>/`                              | media  | The files of the upload, and the files of the player of its aula version (`assets/`, `isolation.js`). The page that runs the code of a video is here, not on the app's origin.                                                                                                   |
| `/players/<version>/`                   | app    | Each player, from `public/players/`.                                                                                                                                                                                                                                             |
| `/<sha256>/<name>`                      | app    | A hosted file of R2 (the voice weights), for anyone, with CORS. 404 when R2 does not have it. See [The hosted files of a root](#the-hosted-files-of-a-root). |

The upload is the whole folder of `aula site`, not only the bundle folder of the video. The Worker cannot run the engine, so it cannot fill a player's page or make a site list. `aula site` already made both with the engine (`player-page`): the page of the video (`<video>/index.html`) and the site list (`site-<build>.json`). The media origin serves them as they are, at the same paths, with the player files of the same build. The link opens the page of the video when the upload has one bundle, else the root of the site.

## The source in git

Each repository (the folder with `aula.json`) is one git repository of Cloudflare Artifacts. Branches hold the work; `main` is the saved version, and only `publish` moves it.

| Tool                    | Does                                                                                                                                                                               |
| ----------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `list()`                | The repositories, and the last commit of each branch: the links of its videos, its errors, or `building`.                                                                                 |
| `remote(repository)`          | The git URL of the repository, `<APP_URL>/git/<repository>.git`, with a write token of one hour. The first call makes the repository.                                                          |
| `publish(repository, commit)` | Moves `main` to a commit whose build passed. If `main` moved since the branch started, it merges the commit into `main` and builds the merge. It answers with the published links. |

- **The guard.** A push starts with one pkt-line for each branch that it changes (`<old> <new> refs/heads/<branch>`). The Worker reads only these lines. If one names `main`, it refuses the whole push with a report of receive-pack, so git shows `! [remote rejected] HEAD -> main (main is protected: push a branch, then publish)`. Else it streams the push to Artifacts as it is, with the user's token. A push over 1 MiB starts with a probe request (its body is only `0000`): it goes through.
- **The builds.** Artifacts sends an event for each push to the Workflow `Build`. The Durable Object `Builder` of the commit starts a new Container (`container/Dockerfile`) that gets the commit with git and runs the CLI of the repository: `npm ci`, `aula check`, `aula site`. The Worker stores the site with the checks of an upload, and writes the build of the commit to R2 (`builds/<repository>/<commit>.json`): the site and its videos, or the errors.
- **The Container runs code of a chat.** It has no Internet (`enableInternet: false`) and holds no token. The Worker answers its requests: a read of the commit at `http://source/<repository>.git` (with a read token that only the Worker holds), GET and HEAD requests to `registry.npmjs.org`, and GET requests of aula's hosted files (`/<sha256>/<name>` on `aula.lucasavila.com`, or on the app when it has HTTPS), from R2 only. Every other host fails.
- **The hosted files.** `deploy` and `dev` first copy, for each player, the hosted files of the app's language that its `aula-player.json` lists (`hosted`) into R2 (`hosted/<sha256>/<name>`). It checks the SHA-256 of each file and skips a file that R2 has. At run time nothing calls `aula.lucasavila.com`. A repository of another language fails its build: the hosted files of its language are not in R2, and the error names both languages.
- **publish.** One publish at a time for each repository (the Durable Object `publish:<repository>`). If `main` is in the history of the commit (isomorphic-git fetches only the commit and its history: a Worker has 128 MB), one push of receive-pack moves `main` to it. Else the Container merges the commit into `main` with git, before any code of the repository runs, and builds the merge. The Worker checks that the merge commit has the SHA-1 of its bytes and `main` and the commit as its parents, then pushes its objects to `main` with no force. A conflict or a failing build refuses, with the files or the errors.

## The hosted files of a repository

Put the app's URL in the `aula.json` of each repository:

```json
{ "entry": "./index.ts", "theme": "./theme.ts", "language": "en", "cloud": "https://videos.example.com" }
```

The `remote` tool tells Claude to set it. Then the CLI downloads the hosted files from the app (`<APP_URL>/<sha256>/<name>`), not from `aula.lucasavila.com`, with the same SHA-256 check and the same cache (`~/.cache/aula/assets/`). The pages of `aula site` load them from the app too. So behind a firewall, only the app's domain must be allowed. `deploy` copies every hosted file of `AULA_LANGUAGE` into R2: aula-voice, the tagger, the Phonon voices and the music stems (about 170 MB for English).

## The cards in the chat

Claude calls the tool `show(links)` when it gives a person videos (1 to 8 links of this app). The chat shows one card for each video, as an [MCP App](https://github.com/modelcontextprotocol/ext-apps): the view `ui://aula-cloud/videos.html`.

| Link | Line of the card | Actions |
| --- | --- | --- |
| `/v/<id>/` (an upload) | `upload` | Open the video |
| `/r/<repository>/@<commit>/<video>/` | repository, branch, commit, `not published` | Open the video, Publish |
| `/r/<repository>/<video>/` (`main`) | repository, `published` | Open the video |

- **Open the video** asks Claude to open the link (`ui/open-link`). The video plays in a new tab.
- **Publish** calls the tool `publish` through Claude, with the token of the connector. The card shows the published link or the refusal, and tells Claude the result (`ui/update-model-context`).
- The view makes no request: it declares no CSP, so Claude blocks every one. It holds no token, and runs and loads no file of a bundle.
- The player does not run in the chat. In a view, Claude loads another site only in a frame (`frameDomains`), and it allows that for a custom connector only in some organizations. aula-cloud is always a custom connector.
- `show` refuses a link that is not a video of this app, with the link in the error. Its text answer is the links, for a host with no MCP Apps.

## The web app

The web app is a thin client of the Worker, with [Inertia](https://inertiajs.com). Each page is a route of the Worker that reads its data and answers with an Inertia page: the name of a React component and its props. Each action (create, delete, **Publish**) is a route that does the work and redirects. The Worker speaks the Inertia protocol itself. In the browser, `@inertiajs/react` only renders the component: the client has no routes and no data of its own.

The git view is Cloudflare's: `useCompareBranches` of `@cloudflare/artifacts/react` gives the diff of a branch against `main`, and the diff browser of the Kumo `Artifacts` block shows it. It reads the handler of the Worker at `/api/artifacts/`, which lets only a session read and nothing write.

The sign-in is generic OIDC, at the issuer of `OIDC_ISSUER` with the client `OIDC_CLIENT_ID`. The session cookie holds the access token, which each request checks with the code of the MCP server.

A video plays in a frame of the page, at its link. The page is cross-origin isolated, and the media origin lets the app's pages frame the page of a video, so the player in the frame is isolated too.

The front page and the page of a repository have no frame: a click on a video opens its published link. The title, the description and the chapter count of a video are those of its `aula-bundle.json`, and its series those of the site list (`site-<build>.json`): the check of the site requires them. The pictures of the repositories and of the videos are placeholders.

## Work on it

- `src/cli.ts` is the command; `src/init.ts` writes the three files of `init`; `src/settings.ts` checks the settings; `src/plan.ts` is the text of `--dry-run`. `template/` has `wrangler.jsonc` and the Container of the builds; `migrations/` has the D1 migrations (none yet: npm packs no empty folder). The Worker is the package [`aula-cloud-worker`](../aula-cloud-worker/README.md): `pnpm build` builds it and copies `dist/worker.js`, `dist/app/` and `dist/licenses/` into `dist/`.
- `package.json` depends on Wrangler and on each released player (`"aula-player-<version>": "npm:@beff/aula-player@<version>"`). `pnpm version-packages` adds the line of the version that it releases (`scripts/players.ts`). The published manifest adds the player of its own version (`scripts/build.ts`).
- `packages/web-tests/tests/cloud.spec.ts` is the test of the app. It packs the packages, runs `init`, points the player at the packed player (npm `overrides`), puts the hosted files of English into the local R2, runs `aula-cloud dev` with a real Keycloak in Docker (the realms of `packages/web-tests/keycloak/`), and goes through each path: the discovery, the tokens (none, wrong audience, wrong issuer, expired), the upload URL (used, changed, expired), each refusal, two links, and a link that plays in Chromium. Then real `git` pushes a repository of two videos to branches through `remote`, and each push is built in a Container: a preview link that plays, the errors of a broken commit and of a repository in Portuguese, the requests that code in the Container can make, each push that names `main`, the card of `show` in a host of MCP Apps (Open plays the commit, Publish makes the first `main`, no request of the view, the refusal of a link of another site), and `publish` (a fast-forward, a merge, a conflict). A second repository of one video is pushed and published. The web app signs in at Keycloak, shows the series of a repository, creates a repository, lists the published videos of each repository and plays one, shows a branch with its check, its code diff and its video beside the video of `main`, publishes it (the front page shows its new title), deletes a branch, deletes a repository and signs out.
- `packages/web-tests/tests/cloud-upgrade.spec.ts` is the test of an upgrade: `init` and `dev` at the packed version N, an upload, then the same checkout packed as N+1 with one more D1 migration, Durable Object and player. `deploy --dry-run` prints the plan and writes nothing to the state, and `dev` of N+1 plays the link of N and keeps the data of N in D1. A setting that `.env` does not have stops `dev` and `deploy --dry-run`.

CI runs them in the first Chromium shard of the web tests, when a change affects aula-cloud: one worker packs the packages and starts Keycloak one time for both, and runs them one after the other. They need Docker (also for the Containers), Git 2.32 or later, the built player (`pnpm --filter @beff/aula-player build`) and the site of the fixtures (`pnpm --filter web-tests sites`):

```bash
pnpm --filter web-tests exec playwright test tests/cloud.spec.ts tests/cloud-upgrade.spec.ts --project cloud-chromium
```

To run the same Keycloak alone, for `aula-cloud dev`: its realm `aula` has the issuer and the audience of `dev` (`http://127.0.0.1:8080/realms/aula`, `http://localhost:8787`), a client `claude`, the client `aula-cloud` of the web app and a user `alice` (password `alice`).

```bash
docker run --rm -p 127.0.0.1:8080:8080 \
  -v "$PWD/packages/web-tests/keycloak:/opt/keycloak/data/import:ro" \
  quay.io/keycloak/keycloak:26.8.2@sha256:8671e6d0c04be1cbad611282a4f01180c548af08a2b028686b00245e90c24406 \
  start-dev --import-realm
curl -d grant_type=password -d client_id=claude -d username=alice -d password=alice \
  http://127.0.0.1:8080/realms/aula/protocol/openid-connect/token
```
