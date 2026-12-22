# aula-cloud-worker

The Cloudflare Worker of aula-cloud, as TypeScript with the Workers types. It is private: its build writes the Worker into the `dist/` of `@beff/aula-cloud`, which an install imports. The command `aula-cloud wrangler` is in `@beff/aula-cloud` (`src/`). What the Worker does is in the [AGENTS.md](../aula-cloud/AGENTS.md) of `@beff/aula-cloud`. The web app and the card view are in [`aula-cloud-client`](../aula-cloud-client/README.md).

## Work on it

| File | Does |
| --- | --- |
| `src/index.ts` | The entry: the routes of the app and of the media origin, and `/callback` (of the web app or of an MCP client). |
| `src/capabilities.ts` | The capabilities of each entry: `create`, and `createRequest` for an entry that has a `runStorage`. |
| `src/auth.ts` | The check of the access tokens of the issuer: of the web app, and of each sign-in and refresh of an MCP client. |
| `src/session.ts` | The sign-in of the web app (`/login`, `/callback`), its session cookie, and whether a request has a session (a signed-in writer). Its steps at the issuer serve `oauth.ts` too. |
| `src/oauth.ts` | The OAuth server of the MCP clients (`@cloudflare/workers-oauth-provider`, ADR 28): the consent page, the sign-in at the issuer, and the refresh at the issuer of each refresh. It checks the token of each call of `/mcp`. |
| `src/media-auth.ts` | The sign-in of the media origin: the single-use signed grant in a frame URL, its KV id, the redirect that drops it, the cookie for one site, and the token of a card URL. |
| `src/token.ts` | The signed tokens of the app (media grants and media cookies), kept apart by their `kind`. |
| `src/isolation.ts` | The headers of a cross-origin isolated page. The Worker and `scripts/build.ts` use them. |
| `src/web.ts` | The web app: `server` (`createServer` of `aula-inertia`) with one handler for each page and action of `cloudApp` (`aula-cloud-core`), including the video link page, the history of a branch, the **Builds** and **Deployments** build tables, a draft page, a commit page, the build page, and the actions of Archive, Rename, Publish, Close, Retry, code mode and sign out. Outside the table: the sign-in, the handler of the git views at `/api/artifacts/` and the thumbnails at `/stills/`. |
| `src/bar.ts` | The top bar of each page: `Where` a page is, and `barOf`. It shows the name of the repository on a page of a repository. `videoBar` adds the name of the video on a page of a video. |
| `src/inertia.ts` | The Inertia version of the pages (the version of `@beff/aula-cloud`, `AULA_CLOUD_VERSION`, from its `package.json` by `scripts/build.ts`) and the HTML document of a first load. |
| `src/mcp.ts` | The MCP server and its tools `list` (the latest version, the open drafts as `<name> (<branch>) @<commit>`, the diff line of a draft, the older-aula line, and the build ids), `remote`, `publish` (no title: the version takes the draft name), `retry` and `show`. |
| `src/behind.ts` | Whether a site was made with an older aula than this app, and the warning and the list line of that build. |
| `src/show.ts` | The tool `show`: the cards of the links that it reads, with the title, project, name of the draft or published, and link, and their text for the agent, from `aula-cloud-core`; and the tool `watch`, which gives the card URL and player of a ready build or the state `loading` or `error` of its build. The card view itself is in `aula-cloud-client`. |
| `src/upload.ts` | The store of the site that `aula build` writes in a build: one multipart upload of its tar into R2 and the checks of the site. The id of a site comes from the id of its build (`siteId`). |
| `src/r2.ts` | The put options of every R2 write (`ifAbsent`, `If-None-Match: *`): R2 is immutable (ADR 33). |
| `src/tar.ts` | Reads a tar stream one file at a time, with the offset of each file's data in the archive. |
| `src/site.ts` | The record of a site in R2 (`sites/<id>.json`: what the metadata file said and the index of the files): `readSite`, `fileBody` (a ranged get of `sites/<id>.tar`) and `byteRange`. |
| `src/player-files.ts`, `src/mime.ts` | The players of the sites (`aula-npm/`), one for each aula version (`npm/<version>/<path>`, and the record `npm/<version>.json`), which the Worker gets from npm, and the content type of each stored file. |
| `src/hosted.ts` | The mirror of aula's CDN at `cdn/<key>`: a file that R2 does not have comes from `<origin>/aula-cdn/<key>` of aula's CDN (`hosted-origin` of the cloud component), with its full SHA-256 checked, and a build mirrors each row of `cdn` of its metadata file. |
| `src/repos.ts` | The repositories in Artifacts: their names, `remote` (a plain git URL and a write token that records its person's email in the KV `OAUTH_KV` for one hour, and a clone command that sets `user.name` and `user.email`), and the git of `publish`, `Close` and the guard (`pushRefs`, `historyOf`, `descends`, `tokenEmail`). |
| `src/cache-control.ts` | The `Cache-Control` of each answer (ADR 44): a file from its path, and `no-cache` for each answer with no header. |
| `src/cache.ts` | The refs of each repository and the versions of each `main`, in the KV namespace `CACHE`, from git on a miss; the archive refs, and the state of a draft. |
| `src/squash.ts` | The squash commit of a publish: its bytes, its one-object pack, its base version and the commits that it squashes. |
| `src/changes.ts` | What a commit changes, for the pages: the diff of the two snapshots joined with their items (no diff is stored). |
| `src/changes-for.ts` | The two snapshots of a commit and its base, diffed on demand with the cloud component of aula (`aula-engine/cloud`, the Rust `diff-snapshots`); the base is the version before a version of main, or the newest version in the history of a draft commit. |
| `src/metadata.ts` | The metadata file of `aula build` (contract 1, `aula-cloud-core` Beff types): the one-line refusals of no CLI, a too-old aula, another contract or a file not of its type, the errors of the check and the phase times. |
| `src/build.ts` | The one function of a build, in one Container: the site, the audio, passed. Retry, Publish, the Durable Objects `Builder` and `Publisher`, the Workflow `Build` and the entrypoints of the requests of the Container. |
| `src/results.ts` | The result of a build in R2, one file at `builds/<build id>.json`: its type, the read and the write (the first write wins). |
| `src/limits.ts` | The clock of the messages and the messages of a build, a write token or an MCP tool call over a limit. The names of the limits, the var of each and the check of a limit are in `aula-cloud-core`. |
| `src/gate.ts`, `src/slots.ts` | The Durable Object `BuildGate` and the FIFO slots of `buildsAtOnce`: a build waits `queued` for a free slot, keyed by its build id, before it starts a Container. A build that stopped leaves the queue with no slot. |
| `src/hold.ts` | The hold of a build that is not ended, in the storage of its Builder: its deadline and whether a run took it, with an alarm each minute that ends the build (`stopped`) at the deadline or when its run stopped, and frees its slot. |
| `src/build-owner.ts` | The owner of one build ([ADR 39](../../docs/adr/39-cloud-build-states.md)): `accept` and `run` move a build through `accepted`, `queued` and `running` to its end, with the hold first, then the row, and the R2 result before the row. |
| `src/rate.ts` | The MCP limits of `tokensPerPersonPerHour` and `toolCallsPerPersonPerHour`: the `starts` table of D1 counts the calls of each person in the last hour. A call over a limit gets HTTP 429 with the message and the time to try again. |
| `src/narration.ts` | Lists local and cloud voices, reads narrator choices and calls the speech models. |
| `src/narration-worker.ts` | The entrypoints of the narration: `Narration` (the speech service of contract 1 for the Container) and `DevAI`, the `AI` binding of `aula-cloud wrangler --dev`. |
| `src/narration-service.ts` | The rules of the speech service: it speaks only the sentences of the missing cues of the build, each as many times as they have it. |
| `src/records.ts` | The `builds` and `archived_repositories` tables of D1: the build ids `<project>@<commit>/<n>`, the lists and the pages; `acceptBuild` (the next `n` of a commit whose builds are ended), `insertPublished`, the writes of each state guarded by the state they leave (`queueBuild` under `buildsPerPersonPerHour` with `pushed_by` and `queued_at`, `buildRunning`, `stepStarted`, `buildEnded`), `newestBuild`, `buildsOf`, `buildsOfCommits` (one D1 batch for many commits) and `currentOf` (the newest build that passed). |
| `src/preferences.ts` | The `preferences` table of D1: the code mode of each person. |
| `src/repository-names.ts` | The `repository_names` table of D1: the name of each repository, by its id. **New project** and `remote` name a new repository, **Rename** changes the name, and a repository with no row shows its id. |
| `src/names.ts` | The two rules of each name that people read (repositories and drafts): a name is one line, and a thing with no stored name shows its id. |
| `src/drafts.ts` | The `drafts` table of D1: the name of each draft, keyed by the repository and the branch. A draft is a branch with a name; the first push names it from the subject of its first new commit, a rename changes it, and a draft with no row shows its branch. |
| `src/container.ts` | Stops a build Container: SIGTERM, waits up to 5 s for its exit, and destroys it only if it still runs. |
| `src/guard.ts`, `src/pack.ts`, `src/pkt.ts` | `/git/<repository>.git`: git's smart HTTP to Artifacts with the `Authorization` header of git, a refusal of an archived repository, a refusal of each push that updates more than one ref, names `main`, deletes a ref, names a ref that is not a draft, does not keep the head of a draft or has a commit whose committer email is not the email of the token's person (it reads the commits of the pack), the name of a new draft from the subject of its first new commit, and a git `ERR` reply that tells how to refresh an expired token when Artifacts answers 401. |
| `src/parsers.ts`, `beff.json` | The Beff validators of the MCP tool calls (`beff -p beff.json` writes them into `generated/`). The metadata file is read with the types of `aula-cloud-core`. |

## The requests of a page

A page request keeps each answer until it ends, and it sends each request one time ([ADR 19](../../docs/adr/19-capabilities-are-io.md)).

- Read a value that a page uses more than one time with its lazy, for example `getBuildsMemoized(capabilities, repository, commit)`. The lazy is in the file of the function that reads the value.
- Do not make a lazy for a value that a page reads one time.
- Send the requests that do not need the answer of each other in one `Promise.all`. For the same query for many commits, use a D1 `batch` (`buildsOfCommits`).
- Start a promise only in a `Promise.all`. A second failure then has a handler.
- Do not close the git repository of `getRepositoryMemoized`. The end of the page request closes it.
- In code that writes (an action, Publish, the Workflow, a Durable Object, `/git/`), call the functions that do not use `runStorage`.

## Build and test

- `pnpm build` builds `aula-cloud-client` first, then writes the `dist/` of `@beff/aula-cloud`. It bundles `src/index.ts` with esbuild into `dist/worker.js`, embeds the client's `dist/card.html` as the constant `CARD_HTML`, the names of the script and the style as `APP_SCRIPT` and `APP_STYLE` (from Vite's manifest, which it does not ship), the version of `@beff/aula-cloud` as `AULA_CLOUD_VERSION`, the version of `@beff/aula` as `AULA_VERSION`, and the commit of aula as `AULA_COMMIT_SHA` (from the environment variable of that name, which `publish.yml` sets; a local build has none). It copies the client's `dist/app/` (its script, its assets and the one stylesheet of the repository as `app-<hash>.css`) into `dist/public/app/`, writes the headers of these files into `dist/public/_headers`, and copies its licenses into `dist/licenses/`, then adds the license file of each package that the Worker inlines and the licenses of the Rust crates of the cloud component. It copies the core wasm file of the cloud component into `dist/generated/` (`aula-engine/cloud`). The build of `@beff/aula-cloud` runs it, then adds the command.
- The dependencies are pinned. `@modelcontextprotocol/server` is the version that `agents` needs.
- The test is `packages/web-tests/tests/cloud.spec.ts`: it runs the Worker with `wrangler dev`, in a copy of the `example/` of `@beff/aula-cloud` that installs the packed package, with a local fake aula host for the hosted files. The unit tests of `src/` are in `test/`.
