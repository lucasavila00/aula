# aula-cloud-worker

The Cloudflare Worker of aula-cloud, as TypeScript with the Workers types. It is private: `@beff/aula-cloud` ships its build, and `aula-cloud deploy` and `dev` write it into the Wrangler project of each install. What the Worker does is in the [AGENTS.md](../aula-cloud/AGENTS.md) of `@beff/aula-cloud`.

## Work on it

| File | Does |
| --- | --- |
| `src/index.ts` | The entry: the routes of the app and of the media origin. |
| `src/auth.ts` | The check of the OIDC tokens, of `/mcp` and of the web app. |
| `src/session.ts` | The sign-in of the web app (`/login`, `/callback`), its session cookie, and the level of a request (reader or writer). |
| `src/media-auth.ts` | The sign-in of the media origin on a private install: the signed grant in a link, and its cookie for one site. |
| `src/token.ts` | The signed tokens of the app (upload URLs, media grants and media cookies), kept apart by their `kind`. |
| `src/web.ts` | The web app: its pages and actions, and the handler of the git views at `/api/artifacts/`. |
| `src/inertia.ts` | The Inertia protocol: a page as HTML or JSON, and the redirects. |
| `web/main.tsx`, `web/pages.tsx` | The web app in the browser: Inertia renders the component of each page. |
| `web/kumo/artifacts/` | Cloudflare's Kumo `Artifacts` block, as `npx @cloudflare/kumo add Artifacts` copies it. Do not edit it: copy it again to update it. Lint and format skip it. |
| `src/mcp.ts` | The MCP server and its tools `upload`, `list`, `remote`, `publish` and `show`. |
| `src/show.ts`, `web/card.ts`, `web/card.html` | The tool `show` and its view in the chat (MCP Apps): one HTML file with its script inside. |
| `src/upload.ts`, `src/tar.ts` | The upload URL and the upload of a site. |
| `src/players.ts`, `src/mime.ts` | The player of an aula version from npm into R2, and the content type of each stored file. |
| `src/repos.ts` | The repositories in Artifacts: `list`, `remote` (a plain git URL and a write token), and the git of `publish`. |
| `src/build.ts` | The builds in Containers (the Workflow `Build`, the Durable Object `Builder`), the merge of `publish`, and the requests of the Container (`Source`, `Registry`, `Hosted`). |
| `src/records.ts` | The `builds` and `deployments` rows of D1: the lists, the pages and the top bar of a video page. |
| `src/host-bar.ts` | The description of the top bar of a video page (`/s/<id>/aula-host.json`). |
| `src/container.ts` | Stops a build Container: SIGTERM, waits up to 5 s for its exit, and destroys it only if it still runs. |
| `src/guard.ts`, `src/pkt.ts` | `/git/<repository>.git`: git's smart HTTP to Artifacts with the `Authorization` header of git, a refusal of each push that names `main`, and a git `ERR` reply that tells how to refresh an expired token when Artifacts answers 401. |
| `src/memory-fs.ts` | The file system in memory of isomorphic-git, for `publish`. |

- `pnpm build` bundles `src/index.ts` with esbuild into `dist/worker.js`, and `web/main.tsx` into `dist/app/` (with the standalone style of Kumo). It puts the bundle of `web/card.ts` into `web/card.html`, the view of `show`, and the Worker gets that page as a constant. It puts the license file of each bundled package into `dist/licenses/`. `pnpm --filter @beff/aula-cloud build` runs it first.
- The dependencies are pinned. `@modelcontextprotocol/server` is the version that `agents` needs.
- The tests are `packages/web-tests/tests/cloud.spec.ts` and `cloud-upgrade.spec.ts`: they run the Worker with `aula-cloud dev`, in an install of the packed `@beff/aula-cloud`, with a local fake npm registry for players. The unit tests of `src/` are in `test/`.
