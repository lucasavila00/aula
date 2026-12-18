# @beff/aula-cloud

A Cloudflare Worker that gives a link for each video that Claude makes with aula. Claude builds the site with `aula site`, calls the MCP tool `upload`, and sends the folder to the upload URL. The app keeps it in R2 and plays it on the player of its own version of aula, so an old video keeps playing after an update.

```bash
npx @beff/aula-cloud@<version> init videos-app
cd videos-app
npm install
npm run dev      # test it locally
npm run deploy   # then deploy it to Cloudflare
```

`init` writes a Wrangler project: `package.json`, `wrangler.jsonc`, the Worker (`src/index.js`, `src/tar.js`), `copy-players.js`, `.dev.vars`, `.gitignore` and a README. The README of the project says how to set the issuer (`OIDC_ISSUER`), the app's URL (the audience of the tokens) and the media origin, and how to test with `npm run dev`.

## What the Worker does

| Path | Origin | Does |
| --- | --- | --- |
| `/mcp` | app | The MCP server (Cloudflare's stateless `createMcpHandler` of `agents`). One tool, `upload`: an upload URL that works one time, for one hour. It needs a token of the issuer for the app (401 without). |
| `/.well-known/oauth-protected-resource` | app | Names the issuer, for the connector of Claude. |
| `/upload/<token>` | app | Takes a tar of the folder of `aula site`, stores it in R2 and answers with the link. It runs no code of the upload. It refuses an upload with no valid `aula-bundle.json`, of an aula version with no player (`no player for aula 0.30.0`), or over `MAX_UPLOAD_BYTES` (500 MB). |
| `/v/<id>/` | app | The link. It sends the viewer to the media origin. It needs no token. |
| `/s/<id>/` | media | The files of the upload, and the files of the player of its aula version (`assets/`, `isolation.js`). The page that runs the code of a video is here, not on the app's origin. |
| `/players/<version>/` | app | Each player, from `public/players/`. |

The upload is the whole folder of `aula site`, not only the bundle folder of the video. The Worker cannot run the engine, so it cannot fill a player's page or make a site list. `aula site` already made both with the engine (`player-page`): the page of the video (`<video>/index.html`) and the site list (`site-<build>.json`). The media origin serves them as they are, at the same paths, with the player files of the same build. The link opens the page of the video when the upload has one bundle, else the root of the site.

`package.json` of the project lists the players: `"aula-player-<version>": "npm:@beff/aula-player@<version>"` for each. `npm run dev` and `npm run deploy` copy each installed player into `public/players/<version>/`.

## Test an unreleased player

In the written project, change one line of `package.json` to a built player (`packages/aula-player/dist` of a checkout of aula) or its packed `.tgz`, then run `npm install` and `npm run dev`:

```json
"aula-player-<version>": "file:<path to the .tgz or the dist folder>"
```

The version is the one in the player's `aula-player.json`. A site of `aula site` from the same checkout has that version.

## Work on it

- `players.json` lists the released player versions. `pnpm version-packages` of a release adds the new version (`scripts/players.ts`). `init` adds the version of this package too.
- `src/init.ts` writes the project; `src/worker.ts` is the text of the Worker; `src/cli.ts` is the command.
- `packages/web-tests/tests/cloud.spec.ts` is the test of all of it. It packs both packages, runs `init`, points the player line at the packed player, runs `npm run dev` with a real Keycloak in Docker (the realms of `packages/web-tests/keycloak/`), and goes through each path: the discovery, the tokens (none, wrong audience, wrong issuer, expired), the upload URL (used, changed, expired), each refusal, two links, and a link that plays in Chromium.

The test starts Keycloak itself. It needs Docker, the built player (`pnpm --filter @beff/aula-player build`) and the site of the fixtures (`pnpm --filter web-tests sites`):

```bash
pnpm --filter web-tests exec playwright test tests/cloud.spec.ts --project site-chromium
```

To run the same Keycloak alone, for a project of `npm run dev`: its realm `aula` has the issuer and the audience of the `.dev.vars` that `init` writes (`http://127.0.0.1:8080/realms/aula`, `http://localhost:8787`), a client `claude` and a user `alice` (password `alice`).

```bash
docker run --rm -p 127.0.0.1:8080:8080 \
  -v "$PWD/packages/web-tests/keycloak:/opt/keycloak/data/import:ro" \
  quay.io/keycloak/keycloak:26.8.2@sha256:8671e6d0c04be1cbad611282a4f01180c548af08a2b028686b00245e90c24406 \
  start-dev --import-realm
curl -d grant_type=password -d client_id=claude -d username=alice -d password=alice \
  http://127.0.0.1:8080/realms/aula/protocol/openid-connect/token
```
