# aula-cloud-worker

The Cloudflare Worker of aula-cloud, as TypeScript with the Workers types. It is private: its build writes the Worker into the `dist/` of `@beff/aula-cloud`, which an install imports. The command `aula-cloud wrangler` is in `@beff/aula-cloud` (`src/`). What the Worker does is in the [AGENTS.md](../aula-cloud/AGENTS.md) of `@beff/aula-cloud`. The web app and the card view are in [`aula-cloud-client`](../aula-cloud-client/README.md).

## Work on it

| File | Does |
| --- | --- |
| `src/index.ts` | The entry: the routes of the app and of the media origin. |
| `src/auth.ts` | The check of the access tokens of the issuer: of the web app, and of each sign-in and refresh of an MCP client. |
| `src/session.ts` | The sign-in of the web app (`/login`, `/callback`), its session cookie, and whether a request has a session (a signed-in writer). Its steps at the issuer serve `oauth.ts` too. |
| `src/oauth.ts` | The OAuth server of the MCP clients (`@cloudflare/workers-oauth-provider`, ADR 28): the consent page, the sign-in at the issuer, and the refresh at the issuer of each refresh. It checks the token of each call of `/mcp`. |
| `src/media-auth.ts` | The sign-in of the media origin: the single-use signed grant in a frame URL, its KV id, the redirect that drops it, the cookie for one site, and the token of a card URL. |
| `src/token.ts` | The signed tokens of the app (media grants and media cookies), kept apart by their `kind`. |
| `src/web.ts` | The web app: its pages and actions (including the video link page, the history of a branch, a commit page with the jobs of each commit and Retry, the job page with Retry, and Archive), and the handler of the git views at `/api/artifacts/`. Its page props come from `aula-cloud-core`. |
| `src/inertia.ts` | The Inertia protocol: a page as HTML or JSON with the version of the web app (`APP_VERSION`, the SHA-256 of its files from `scripts/build.ts`), 409 for a visit of another version, and the redirects. |
| `src/mcp.ts` | The MCP server and its tools `list` (the latest version, the open drafts, the diff line of a draft, the older-aula line, and the job ids), `remote`, `publish`, `retry` and `show`. |
| `src/behind.ts` | Whether a site was made with an older aula than this app, and the warning and the list line of that build. |
| `src/show.ts` | The tool `show`: the cards of the links that it reads, with the title, project, draft or published, and link, from `aula-cloud-core`. The card view itself is in `aula-cloud-client`. |
| `src/upload.ts` | The store of a site of `aula build` from a build: one multipart upload of its tar into R2 and the checks of the site. The id of a site comes from the id of its job (`siteId`). |
| `src/r2.ts` | The put options of every R2 write (`once`, `If-None-Match: *`): R2 is immutable (ADR 33). |
| `src/tar.ts` | Reads a tar stream one file at a time, with the offset of each file's data in the archive. |
| `src/site.ts` | The index of a site in R2 (`sites/<id>.json`): `readSite`, `fileBody` (a ranged get of `sites/<id>.tar`), `byteRange` and `fileJson`. |
| `src/player-files.ts`, `src/mime.ts` | The player files of the sites, one copy of each in R2 (`blobs/<sha256>`, `players/<player id>.json`), and the content type of each stored file. |
| `src/hosted.ts` | The mirror of aula's hosted files: a file that R2 does not have comes from aula's host, with its SHA-256 checked, and a build mirrors only the files of the voices of `bundle.voices` when `aula.json` names them. |
| `src/repos.ts` | The repositories in Artifacts: their names, `remote` (a plain git URL and a write token that records its person's email in the KV `OAUTH_KV` for one hour, and a clone command that sets `user.name` and `user.email`), and the git of `publish`, `Close` and the guard (`pushRefs`, `historyOf`, `descends`, `tokenEmail`). |
| `src/cache.ts` | The refs of each repository and the versions of each `main`, in the KV namespace `CACHE`, from git on a miss; the archive refs, and the state of a draft. |
| `src/squash.ts` | The squash commit of a publish: its bytes, its one-object pack, its base version and the commits that it squashes. |
| `src/changes.ts` | What a commit changes, for the pages: the diff of the two snapshots joined with their items (no diff is stored). |
| `src/changes-for.ts` | The two snapshots of a commit and its base, diffed on demand; the base is the version before a version of main, or the newest version in the history of a draft commit. |
| `src/diff-engine.ts` | The diff of two snapshots with the engine of aula (the Rust `diff-snapshots`), from the core wasm that the Worker bundles. |
| `src/metadata.ts` | The metadata file of `aula build` (contract 1, `aula-cloud-core` Beff types): the contract number, the one-line refusals of a too-old aula or an unknown contract, the errors of the check and the phase times. |
| `src/build.ts` | The jobs in Containers (the Workflow `Build`, which writes the new head to the ref cache, makes one build job for a push and refuses one over `buildsPerPersonPerHour` with the email of the pusher; the Durable Object `Job` of each job id; the kind table `build`; `retryJob`, which starts a new job of the same kind and input for a manual retry; the Durable Object `Publisher` of the publish lock), the steps `npm ci` and `aula build --json-metadata aula-build.json --narration http://narration`, the snapshot of each passed job, the merge of `publish`, and the requests of the Container (`Source`, `Registry`, `Hosted`). |
| `src/limits.ts` | The clock of the messages and the messages of a build, a write token or an MCP tool call over a limit. The names of the limits, the var of each and the check of a limit are in `aula-cloud-core`. |
| `src/gate.ts`, `src/slots.ts` | The Durable Object `BuildGate` and the FIFO slots of `buildsAtOnce`: a job waits for a free slot, keyed by its job id, before it starts a Container. |
| `src/hold.ts` | The hold of a Job's slot in its storage, with an alarm each minute: the alarm of a new instance ends the job of a run that stopped (`stopped`) and frees its slot. |
| `src/rate.ts` | The MCP limits of `tokensPerPersonPerHour` and `toolCallsPerPersonPerHour`: the `starts` table of D1, made on first use, counts the calls of each person in the last hour. A call over a limit gets HTTP 429 with the message and the time to try again. |
| `src/narration.ts` | The voice `cloud/voice` (ADR 32): the table of the model and the speaker of each language, one adapter for the input shape of each model, the call of Cloudflare AI, and the speech as the WAV file of the model (the engine in the Container resamples it). |
| `src/narration-worker.ts` | The entrypoints of the narration: `Narration` (the service of contract 1 for the Container) and `DevAI`, the `AI` binding of `aula-cloud wrangler --dev`. |
| `src/narration-service.ts` | The request handler of the narration service: parses each request with the Beff types of contract 1, answers the missing cues, the speech of Cloudflare AI and the store of each finished cue at `cues/<sha256>`. |
| `src/records.ts` | The `jobs` and `archived_repositories` tables of D1, made on first use: the job ids `<project>@<commit>/<kind>/<n>`, the lists, the pages and the top bar of a video page; `newJob`, `newJobOnce` and `newRetryJob` (when the newest job of the input is not waiting or running), `newestJob`, `currentJob` (the newest job that passed), `jobsOf`, the claim of a push or retry under `buildsPerPersonPerHour` (`pushed_by`, `started_at`) and its refusal. |
| `src/preferences.ts` | The `preferences` table of D1, made on first use with no migration: the developer mode of each person and `POST /preferences`. |
| `src/container.ts` | Stops a build Container: SIGTERM, waits up to 5 s for its exit, and destroys it only if it still runs. |
| `src/guard.ts`, `src/pack.ts`, `src/pkt.ts` | `/git/<repository>.git`: git's smart HTTP to Artifacts with the `Authorization` header of git, a refusal of an archived repository, a refusal of each push that names `main`, deletes a ref, names a ref that is not a draft, does not keep the head of a draft or has a commit whose committer email is not the email of the token's person (it reads the commits of the pack), and a git `ERR` reply that tells how to refresh an expired token when Artifacts answers 401. |
| `src/parsers.ts`, `beff.json` | The Beff validators of the JSON that a build gives (`aula.json`, the site list, each `aula-bundle.json`) and of the MCP tool calls (`beff -p beff.json` writes them into `generated/`). |

- `pnpm build` builds `aula-cloud-client` first, then writes the `dist/` of `@beff/aula-cloud`. It bundles `src/index.ts` with esbuild into `dist/worker.js`, embeds the client's `dist/card.html` as the constant `CARD_HTML`, the version of `@beff/aula-cloud` as `AULA_CLOUD_VERSION`, and the version of `@beff/aula` as `AULA_VERSION`. It copies the client's `dist/app/` (its script, its assets and the one stylesheet of the repository as `app.css`) into `dist/public/app/` and its licenses into `dist/licenses/`, then adds the license file of each package that the Worker inlines and the notices of the engine wasm. It copies the core wasm files of the engine into `dist/generated/` for the diff of two snapshots (`aula-engine/worker`). The build of `@beff/aula-cloud` runs it, then adds the command.
- The dependencies are pinned. `@modelcontextprotocol/server` is the version that `agents` needs.
- The test is `packages/web-tests/tests/cloud.spec.ts`: it runs the Worker with `wrangler dev`, in a copy of the `example/` of `@beff/aula-cloud` that installs the packed package, with a local fake aula host for the hosted files. The unit tests of `src/` are in `test/`.
