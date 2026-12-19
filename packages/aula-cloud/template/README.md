# aula-cloud

A Cloudflare Worker that gives a link for each video that Claude makes with aula, and keeps the source of each root in git. `npx @beff/aula-cloud init` wrote this folder.

You add `<APP_URL>/mcp` as a connector of Claude. Claude signs you in at your OIDC issuer (Keycloak). Each tool of the MCP server needs a token of the issuer.

| Tool | Does |
| --- | --- |
| `upload` | An upload URL for one site of `aula site`. It works one time, for one hour. |
| `list` | The roots that the app keeps in git, and the last commit of each branch: the links of its videos, its errors, or `building`. |
| `remote` | The git URL of a root, with a write token of one hour. The first call makes the repository. |
| `publish` | Moves `main` of a root to a pushed commit whose build passed, and gives the published links. |

## Links

1. Claude builds the video: `npx aula check`, then `npx aula site out/`.
2. The tool `upload` gives an upload URL.
3. Claude sends the folder: `tar -C out -c --exclude=./assets . | curl --fail-with-body --data-binary @- <upload URL>`. The answer is the link, `<APP_URL>/v/<id>/`. Each upload gives a new link, and a link never changes what it plays.

The app runs no code of an upload. It refuses an upload with no `aula-bundle.json` or with one that is not valid, an upload of an aula version that has no player here (`no player for aula 0.30.0`), and an upload larger than `MAX_UPLOAD_BYTES` (500 MB).

The link sends the viewer to the media origin (`MEDIA_URL`), which serves the files of the upload from R2 and the player of its aula version. The page that runs the code of a video is on the media origin, so that code cannot act as the app. Watching a link needs no token.

## The source in git

Each root (the folder with `aula.json`) is one git repository of Cloudflare Artifacts, at `<APP_URL>/git/<root>.git`.

- **Branches** hold the work. Everyone pushes branches. Two people who work on one video use the same branch.
- **`main`** is the saved version. Only `publish` moves it.

```
Claude: [aula-cloud.remote {root: "finance"}] → http://x:<token>@videos.acme.com/git/finance.git
Claude: git clone …; git switch maria/inflation; (edits); npx aula check
Claude: git commit -am "rate 5%"; git push
Claude: [aula-cloud.list] → maria/inflation @c3d4…: https://videos.acme.com/r/finance/@c3d4…/compound-interest/
Claude: [aula-cloud.publish {root: "finance", commit: "c3d4…"}] → https://videos.acme.com/r/finance/compound-interest/
```

The Worker reads the first lines of each push. A push that names `main` is refused as a whole, its other branches too:

```
 ! [remote rejected] HEAD -> main (main is protected: push a branch, then publish)
```

### Builds

The app builds each commit that a push brings to a branch, in a Cloudflare Container: `npm ci`, `aula check`, `aula site`. `list` gives the preview link of each video of a commit (`<APP_URL>/r/<root>/@<commit>/<video>/`), or the errors of its build. The Container has no Internet and holds no token: it reaches only npm's registry and aula's hosted files, which the app keeps in R2. It builds only roots in the language of the app (`LANGUAGE`).

`publish` refuses a commit whose build failed. If `main` moved since the branch started, `publish` merges the commit into `main` and builds the merge. A conflict or a failing build refuses, with the files or the errors: pull `main`, merge it into the branch, fix them, push and publish again. On a new repository, the first `publish` makes `main`. The published link of a video, `<APP_URL>/r/<root>/<video>/`, plays the build of `main`.

## The web app

`<APP_URL>/` is the web app. A person signs in at the issuer and sees what the agents did. The web app writes no video.

| Page | It shows | Actions |
| --- | --- | --- |
| The repositories | Each repository: one for each root | Create, delete |
| `main` of a repository | Its videos in the player, its files and its commit history | — |
| The branches of a repository | Each open branch: its last commit, its author, its time and its check (the build of the commit) | Delete a branch |
| A branch | Its check, its code diff against `main`, and each of its videos beside the same video of `main` | **Publish**, when the check passed |

**Publish** does what the tool `publish` does. Each video plays at its link, in the player of its aula version.

## Settings

| Setting | Where | What |
| --- | --- | --- |
| `APP_URL` | `wrangler.jsonc` | The URL of the app. Each token must have it as its audience (`aud`). |
| `MEDIA_URL` | `wrangler.jsonc` | The second origin. Route it to this Worker too: a custom domain, for example `media.acme.com`. |
| `OIDC_ISSUER` | `wrangler.jsonc` | The issuer of the tokens, for example `https://keycloak.acme.com/realms/videos`. The app reads its keys and endpoints from its OIDC discovery. |
| `OIDC_CLIENT_ID` | `wrangler.jsonc` | The client of the web app at the issuer. |
| `MAX_UPLOAD_BYTES` | `wrangler.jsonc` | The largest upload. |
| `LANGUAGE` | `wrangler.jsonc` | The language of the roots that the app builds (`aula-cloud init --language`): `en`, `pt-BR` or `es`. |
| `UPLOAD_SECRET` | a secret | Signs the upload URLs: `npx wrangler secret put UPLOAD_SECRET`, with a long random value. |

The app serves `/.well-known/oauth-protected-resource`, which names the issuer, so Claude finds where to sign in. There is no role: a valid token of the issuer for the app can use every tool and every page.

The web app signs a person in with the authorization code flow and PKCE, as the client `OIDC_CLIENT_ID`, at `<APP_URL>/callback`. Its session cookie holds the access token, and the session ends when the token expires: the next page signs in again.

### Keycloak

In the realm of `OIDC_ISSUER`, make two clients, each with a mapper of the type *Audience* that adds `APP_URL` (its *Included Custom Audience*) to the access token:

- a client for Claude;
- the client of the web app (`OIDC_CLIENT_ID`): public, with the standard flow, PKCE `S256`, and the redirect URI `<APP_URL>/callback`.

## Test it locally

`npm run dev` runs the same files that `npm run deploy` ships, with the settings of `.dev.vars` (Git ignores it): the app at `http://localhost:8787`, the media origin at `http://127.0.0.1:8787` (the same port, another host name), R2 and the git repositories in `.wrangler/`, and the issuer `http://127.0.0.1:8080/realms/aula` with the client `aula-cloud`. Change `OIDC_ISSUER` and `OIDC_CLIENT_ID` there to use another issuer; its clients must put `http://localhost:8787` in the audience. The git repositories need Git 2.32 or later, and the builds need Docker.

```bash
npm install
npm run dev
```

Then, with a token of the issuer in `$TOKEN`:

```bash
curl -H "Authorization: Bearer $TOKEN" -H "Accept: application/json, text/event-stream" \
  -H "Content-Type: application/json" http://localhost:8787/mcp \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"upload","arguments":{}}}'
tar -C out -c --exclude=./assets . | curl --fail-with-body --data-binary @- <upload URL>
```

Open the link that the upload gives. The tool `remote` (`"arguments":{"root":"finance"}`) gives a git URL to clone and push.

## Deploy

```bash
npx wrangler r2 bucket create aula-cloud-bundles
npx wrangler secret put UPLOAD_SECRET
npm run deploy
```

`npm run dev` and `npm run deploy` first copy the hosted files of `LANGUAGE` (the voice weights, and the tagger of `pt-BR` and `es`) from `aula.lucasavila.com` into R2, for each player (`copy-hosted.js`, with `--local` or `--remote`). They check the SHA-256 of each file and skip a file that R2 has. A player that does not list its hosted files (aula 0.35.0) is refused: remove its line from `package.json`.

A Worker takes a request body of at most 100 MB on the Free and Pro plans of Cloudflare: that limits an upload and a push.

## The Worker

`src/worker.js` is the Worker, built by aula-cloud, and `public/app/` its web app. `licenses/` has the license of each package in them. Each version of `@beff/aula-cloud` has its own build: to update it, write a new project with `npx @beff/aula-cloud@<version> init` and copy its `src/worker.js` and `public/app/`.

## The players

`package.json` lists the players: one dependency `"aula-player-<version>": "npm:@beff/aula-player@<version>"` for each. `npm run dev` and `npm run deploy` copy each installed player into `public/players/<version>/` (`copy-players.js`). A new release of aula needs its player line here; an upload of a version with no player is refused.

## Test an unreleased player

Change one line of `package.json` to a built player (`packages/aula-player/dist` of a checkout of aula) or its packed `.tgz`, then install again:

```json
"aula-player-<version>": "file:<path to the .tgz or the dist folder>"
```

The player goes in `public/players/<version>/`, at the version of its `aula-player.json`. A site of `aula site` from the same checkout has that version.
