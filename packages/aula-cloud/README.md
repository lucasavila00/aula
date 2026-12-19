# @beff/aula-cloud

A Cloudflare Worker that gives a link for each video that Claude makes with aula, and keeps the source of each root in git. Claude builds the site with `aula site`, calls the MCP tool `upload`, and sends the folder to the upload URL. The app keeps it in R2 and plays it on the player of its own version of aula, so an old video keeps playing after an update.

```bash
npx @beff/aula-cloud@<version> init videos-app --language en
cd videos-app
npm install
npm run dev      # test it locally
npm run deploy   # then deploy it to Cloudflare
```

`init` writes a Wrangler project. It copies the files of `template/` (`wrangler.jsonc` with the language of `--language`, `copy-players.js`, `copy-hosted.js`, `container/Dockerfile`, `.gitignore` and a README) and the built Worker (`src/worker.js`, with `licenses/`, and its web app in `public/app/`), and writes `package.json` and `.dev.vars`. `--language` (`en`, `pt-BR` or `es`) is the language of the roots that the app builds. The README of the project says how to set the issuer (`OIDC_ISSUER`) and the client of the web app (`OIDC_CLIENT_ID`), the app's URL (the audience of the tokens) and the media origin, and how to test with `npm run dev`.

## What the Worker does

| Path | Origin | Does |
| --- | --- | --- |
| `/`, `/repositories/…` | app | The web app: the repositories, `main` and the branches of each, and **Publish**. Each page needs a session. |
| `/login`, `/callback` | app | The sign-in of the web app at the issuer: the authorization code flow with PKCE. |
| `/api/artifacts/…` | app | The reads of the git views (`createArtifactsHandler` of `@cloudflare/artifacts/server`), for a session. |
| `/app/…` | app | The scripts and the style of the web app, from `public/app/`. |
| `/mcp` | app | The MCP server (Cloudflare's stateless `createMcpHandler` of `agents`). Its tools: `upload`, `list`, `remote` and `publish`. Each call needs a token of the issuer for the app (401 without). |
| `/.well-known/oauth-protected-resource` | app | Names the issuer, for the connector of Claude. |
| `/git/<root>.git` | app | The git URL of a root: git's smart HTTP to its repository in Artifacts, with the token of `remote`. It refuses each push that names `main`. |
| `/upload/<token>` | app | Takes a tar of the folder of `aula site`, stores it in R2 and answers with the link. It runs no code of the upload. It refuses an upload with no valid `aula-bundle.json`, of an aula version with no player (`no player for aula 0.30.0`), or over `MAX_UPLOAD_BYTES` (500 MB). |
| `/v/<id>/` | app | The link of an upload. It sends the viewer to the media origin. It needs no token. |
| `/r/<root>/@<commit>/<video>/` | app | The preview link of a video of a built commit. It sends the viewer to the media origin. |
| `/r/<root>/<video>/` | app | The published link: the video of the build of `main`. |
| `/s/<id>/` | media | The files of the upload, and the files of the player of its aula version (`assets/`, `isolation.js`). The page that runs the code of a video is here, not on the app's origin. |
| `/players/<version>/` | app | Each player, from `public/players/`. |

The upload is the whole folder of `aula site`, not only the bundle folder of the video. The Worker cannot run the engine, so it cannot fill a player's page or make a site list. `aula site` already made both with the engine (`player-page`): the page of the video (`<video>/index.html`) and the site list (`site-<build>.json`). The media origin serves them as they are, at the same paths, with the player files of the same build. The link opens the page of the video when the upload has one bundle, else the root of the site.

## The source in git

Each root (the folder with `aula.json`) is one git repository of Cloudflare Artifacts. Branches hold the work; `main` is the saved version, and only `publish` moves it.

| Tool | Does |
| --- | --- |
| `list()` | The roots, and the last commit of each branch: the links of its videos, its errors, or `building`. |
| `remote(root)` | The git URL of the root, `<APP_URL>/git/<root>.git`, with a write token of one hour. The first call makes the repository. |
| `publish(root, commit)` | Moves `main` to a commit whose build passed. If `main` moved since the branch started, it merges the commit into `main` and builds the merge. It answers with the published links. |

- **The guard.** A push starts with one pkt-line for each branch that it changes (`<old> <new> refs/heads/<branch>`). The Worker reads only these lines. If one names `main`, it refuses the whole push with a report of receive-pack, so git shows `! [remote rejected] HEAD -> main (main is protected: push a branch, then publish)`. Else it streams the push to Artifacts as it is, with the user's token. A push over 1 MiB starts with a probe request (its body is only `0000`): it goes through.
- **The builds.** Artifacts sends an event for each push to the Workflow `Build`. The Durable Object `Builder` of the commit starts a new Container (`container/Dockerfile`) that gets the commit with git and runs the CLI of the root: `npm ci`, `aula check`, `aula site`. The Worker stores the site with the checks of an upload, and writes the build of the commit to R2 (`builds/<root>/<commit>.json`): the site and its videos, or the errors.
- **The Container runs code of a chat.** It has no Internet (`enableInternet: false`) and holds no token. The Worker answers its requests: a read of the commit at `http://source/<root>.git` (with a read token that only the Worker holds), GET and HEAD requests to `registry.npmjs.org`, and GET requests of aula's hosted files (`/<sha256>/<name>` on `aula.lucasavila.com`), from R2 only. Every other host fails.
- **The hosted files.** `npm run dev` and `npm run deploy` first run `copy-hosted.js`: for each installed player, it copies the hosted files of the app's language that its `aula-player.json` lists (`hosted`) into R2 (`hosted/<sha256>/<name>`). It checks the SHA-256 of each file and skips a file that R2 has. At run time nothing calls `aula.lucasavila.com`. A root of another language fails its build: the hosted files of its language are not in R2, and the error names both languages.
- **publish.** One publish at a time for each root (the Durable Object `publish:<root>`). If `main` is in the history of the commit (isomorphic-git fetches only the commit and its history: a Worker has 128 MB), one push of receive-pack moves `main` to it. Else the Container merges the commit into `main` with git, before any code of the root runs, and builds the merge. The Worker checks that the merge commit has the SHA-1 of its bytes and `main` and the commit as its parents, then pushes its objects to `main` with no force. A conflict or a failing build refuses, with the files or the errors.

`package.json` of the project lists the players: `"aula-player-<version>": "npm:@beff/aula-player@<version>"` for each. `npm run dev` and `npm run deploy` copy each installed player into `public/players/<version>/`.

## Test an unreleased player

In the written project, change one line of `package.json` to a built player (`packages/aula-player/dist` of a checkout of aula) or its packed `.tgz`, then run `npm install` and `npm run dev`:

```json
"aula-player-<version>": "file:<path to the .tgz or the dist folder>"
```

The version is the one in the player's `aula-player.json`. A site of `aula site` from the same checkout has that version.

## The web app

The web app is a thin client of the Worker, with [Inertia](https://inertiajs.com). Each page is a route of the Worker that reads its data and answers with an Inertia page: the name of a React component and its props. Each action (create, delete, **Publish**) is a route that does the work and redirects. The Worker speaks the Inertia protocol itself. In the browser, `@inertiajs/react` only renders the component: the client has no routes and no data of its own.

The git views are Cloudflare's. The Kumo `Artifacts` block shows the files and the history of `main`, and `useCompareBranches` of `@cloudflare/artifacts/react` gives the diff of a branch against `main`. They read the handler of the Worker at `/api/artifacts/`, which lets only a session read and nothing write.

The sign-in is generic OIDC, at the issuer of `OIDC_ISSUER` with the client `OIDC_CLIENT_ID`. The session cookie holds the access token, which each request checks with the code of the MCP server.

A video plays in a frame of the page, at its link. The page is cross-origin isolated, and the media origin lets the app's pages frame the page of a video, so the player in the frame is isolated too.

## Work on it

- `players.json` lists the released player versions. `pnpm version-packages` of a release adds the new version (`scripts/players.ts`). `init` adds the version of this package too.
- `src/init.ts` writes the project; `template/` has its files; `src/cli.ts` is the command. The Worker is the package [`aula-cloud-worker`](../aula-cloud-worker/README.md): `pnpm build` builds it and copies `dist/worker.js` and `dist/licenses/` into `dist/`.
- `packages/web-tests/tests/cloud.spec.ts` is the test of all of it. It packs the packages, runs `init`, points the player line at the packed player, puts the hosted files of English into the local R2, runs `npm run dev` with a real Keycloak in Docker (the realms of `packages/web-tests/keycloak/`), and goes through each path: the discovery, the tokens (none, wrong audience, wrong issuer, expired), the upload URL (used, changed, expired), each refusal, two links, and a link that plays in Chromium. Then real `git` pushes a root of two videos to branches through `remote`, and each push is built in a Container: a preview link that plays, the errors of a broken commit and of a root in Portuguese, the requests that code in the Container can make, each push that names `main`, and `publish` (the first `main`, a fast-forward, a merge, a conflict). The web app signs in at Keycloak, plays a video of `main`, shows a branch with its check, its code diff and its video beside the video of `main`, publishes it, creates a repository, deletes a branch and deletes a repository. CI runs it in a shard of its own.

The test starts Keycloak itself. It needs Docker (also for the Containers), Git 2.32 or later, the built player (`pnpm --filter @beff/aula-player build`) and the site of the fixtures (`pnpm --filter web-tests sites`):

```bash
pnpm --filter web-tests exec playwright test tests/cloud.spec.ts --project site-chromium
```

To run the same Keycloak alone, for a project of `npm run dev`: its realm `aula` has the issuer and the audience of the `.dev.vars` that `init` writes (`http://127.0.0.1:8080/realms/aula`, `http://localhost:8787`), a client `claude`, the client `aula-cloud` of the web app and a user `alice` (password `alice`).

```bash
docker run --rm -p 127.0.0.1:8080:8080 \
  -v "$PWD/packages/web-tests/keycloak:/opt/keycloak/data/import:ro" \
  quay.io/keycloak/keycloak:26.8.2@sha256:8671e6d0c04be1cbad611282a4f01180c548af08a2b028686b00245e90c24406 \
  start-dev --import-realm
curl -d grant_type=password -d client_id=claude -d username=alice -d password=alice \
  http://127.0.0.1:8080/realms/aula/protocol/openid-connect/token
```
