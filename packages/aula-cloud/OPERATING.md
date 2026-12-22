# Operate aula-cloud as an agent

This file is for the agent that installs, configures, deploys, upgrades and runs an install of aula-cloud for a company. The [README](README.md) says what aula-cloud is and what people get.

## What an install is

An install is a small project in a git repository of the company. It has only the settings of the company. The Wrangler config (the Worker, its bindings, its Container, its Workflow) comes from the release of `@beff/aula-cloud`. `example/` of the package (`node_modules/@beff/aula-cloud/example/`) has each file, and [aula-cloud-consumer-example](https://github.com/lucasavila00/aula-cloud-consumer-example) is a copy of it.

| File                           | Has                                                                                                            |
| ------------------------------ | -------------------------------------------------------------------------------------------------------------- |
| `package.json`                 | `@beff/aula-cloud` and `wrangler`, each at an exact version.                                                   |
| `aula-cloud.jsonc`             | The settings of the company. Refer to [The settings](#the-settings).                                           |
| `.github/workflows/deploy.yml` | `npm ci`, then the three commands of [a later deploy](#the-commands-of-a-deploy), for each push to `main`.      |
| `.env.example`                 | The secret of the first deploy.                                                                                |
| `.gitignore`                   | Keeps `.env`, `.dev.vars`, `node_modules/` and `.wrangler/` out of git. npm does not ship this file: write it. |

### The commands of a deploy

The first deploy is three commands. The migrations are last, because `wrangler deploy` makes the database:

```bash
npx aula-cloud wrangler
npx wrangler deploy --secrets-file .env
npx wrangler d1 migrations apply DB --remote --config .aula-cloud/wrangler.jsonc
```

Each later deploy is three commands. The migrations are before the deploy, because the new Worker uses the new tables:

```bash
npx aula-cloud wrangler
npx wrangler d1 migrations apply DB --remote --config .aula-cloud/wrangler.jsonc
npx wrangler deploy
```

If a migration fails, do not deploy. Wrangler cancels all the changes of that file, and the old Worker continues to run. The workflow `deploy` stops at a migration that fails.

| Command                   | Does                                                                                                                                                                                                                                                                                                                |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `npx aula-cloud wrangler` | Reads `aula-cloud.jsonc`, adds its routes and vars to the Wrangler config of the release, and writes `.aula-cloud/wrangler.jsonc`. Git ignores that folder. It also writes `.wrangler/deploy/config.json`, which points Wrangler at the generated file. An error names the field of `aula-cloud.jsonc` and the fix. |
| `npx wrangler deploy`     | Deploys the generated config. `wrangler dev` and `wrangler secret put` read it too.                                                                                                                                                                                                                                 |
| `npx wrangler d1 migrations apply` | Makes and changes the tables of the D1 database: it applies each migration file of the release that the database does not have. The `wrangler d1` commands do not find the generated config by themselves: always give `--config .aula-cloud/wrangler.jsonc`. |

Do not edit `.aula-cloud/wrangler.jsonc`: the next `npx aula-cloud wrangler` writes it again.

| On Cloudflare                                                                            | Who makes it                                                                                                                                                                                                                                                                                                                                                                                                               |
| ---------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The Worker `aula-cloud`, its Durable Object, its Workflow and the image of its Container | `wrangler deploy`.                                                                                                                                                                                                                                                                                                                                                                                                         |
| The R2 bucket, the D1 database and the KV namespaces `OAUTH_KV` and `CACHE`              | The first `wrangler deploy` makes them: their bindings have no name and no ID. The Worker fills them: `OAUTH_KV` keeps the MCP clients, their grants and their tokens, and the single-use ids of media grants; `CACHE` keeps a copy of the refs and the versions of each repository, which the Worker can make again from git. |
| The tables of D1 | `wrangler d1 migrations apply`. |
| The two custom domains                                                                   | `wrangler deploy`, from the hosts of `app` and `media`.                                                                                                                                                                                                                                                                                                                                                                    |
| The git repositories of the videos                                                       | The Worker, in Cloudflare Artifacts, the namespace `default`.                                                                                                                                                                                                                                                                                                                                                              |
| The player and the CDN files, in R2 | The Worker: the player from each build whose player R2 does not have, and each CDN file from aula's CDN, the first time it needs it. |
| The client of the app                                                                    | You, or the admin of the issuer, at the OIDC issuer.                                                                                                                                                                                                                                                                                                                                                                       |

The largest site that a build stores (500 MB) is a constant, not a setting.

## The first install

Do the steps in this order. Node 26 or later and Docker (for the image of the Container) are necessary.

| Step | Do                                                                                                                                                                                 | Check                                                                            |
| ---- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| 1    | Copy the files of `example/` into a new git repository, and write its `.gitignore`. Run `npm install --save-exact @beff/aula-cloud@latest` in it.                                  | `package.json` has the latest version.                                           |
| 2    | Set the fields of `aula-cloud.jsonc`. Refer to [The settings](#the-settings).                                                                                                      | `npx aula-cloud wrangler` writes `.aula-cloud/wrangler.jsonc`.                   |
| 3    | Make the client of the app. Refer to [The OIDC issuer](#the-oidc-issuer).                                                                                                          | Its access token has `app` or `clientId` in `aud`, or `clientId` in `client_id`. |
| 4    | Copy `.env.example` to `.env`, and write the secret of the client for `OIDC_CLIENT_SECRET`.                                                                                        | Git does not show `.env`.                                                        |
| 5    | `npx wrangler deploy --dry-run`                                                                                                                                                    | It lists the bindings, the vars and no error.                                    |
| 6    | `npx wrangler deploy --secrets-file .env`, with `CLOUDFLARE_ACCOUNT_ID` and `CLOUDFLARE_API_TOKEN` in the environment. Refer to [The Cloudflare account](#the-cloudflare-account). | It lists the two hosts.                                               |
| 7    | `npx wrangler d1 migrations apply DB --remote --config .aula-cloud/wrangler.jsonc`, with the same environment. | It lists each migration file with ✅. Then [check the deploy](#check-a-deploy). |
| 8    | Push the repository to GitHub, and add `CLOUDFLARE_ACCOUNT_ID` and `CLOUDFLARE_API_TOKEN` as its secrets.                                                                          | The workflow `deploy` passes.                                                    |
| 9    | Give the person the URL of the app, and the URL of the connector: `<APP_URL>/mcp`. Refer to [The MCP clients](#the-mcp-clients).                                                   | The person signs in.                                                             |

The Worker keeps its secrets: a later deploy does not use `.env`. Refer to [The commands of a deploy](#the-commands-of-a-deploy).

## The settings

The settings are the fields of `aula-cloud.jsonc`, and one secret that the Worker keeps. Each field and each value of `limits` is necessary, except `traces`, `placement` and `narration`. `npx aula-cloud wrangler` gives each field to the Worker as a var and turns the limits into the bindings.

| Field      | Var                                                                                                            | What                                                                                                                                                                                                            | From                          |
| ---------- | -------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------- |
| `app`      | `APP_URL`                                                                                                      | The URL of the app, for example `https://videos.acme.com`. The MCP server is at `<app>/mcp`.                                                                                                                    | Ask the person.               |
| `media`    | `MEDIA_URL`                                                                                                    | A second origin that serves the videos in a frame of the app, for example `https://media.acme.com`. The code of a video runs there, so that it cannot act as the app. A person sees only the domain of the app. | Ask the person.               |
| `issuer`   | `OIDC_ISSUER`                                                                                                  | The issuer of the tokens, for example `https://keycloak.acme.com/realms/videos`. The app reads its keys from its OIDC discovery.                                                                                | Ask the person.               |
| `clientId` | `OIDC_CLIENT_ID`                                                                                               | The client of the app at the issuer.                                                                                                                                                                            | The example has `aula-cloud`. |
| `language` | `AULA_LANGUAGE`                                                                                                | The language of the videos that the app builds: `en`, `pt-BR` or `es`. It sets the cloud voices that the install can offer ([Voices and providers](#voices-and-providers)).                                                                                                                                          | Ask the person.               |
| `narration.providers` | `CLOUD_VOICES` | The providers of the install and the cloud voices that it offers. Refer to [Voices and providers](#voices-and-providers). |
| `limits`   | `BUILDS_PER_PERSON_PER_HOUR`, `BUILDS_AT_ONCE`, `TOKENS_PER_PERSON_PER_HOUR`, `TOOL_CALLS_PER_PERSON_PER_HOUR` | The limits of each person and of the install, each a whole number of 1 or more. Refer to [Limits](#limits).                                                                                                     | Ask the person.               |
| `traces`   |                                                                                                                | `true` turns on Workers traces. Refer to [A slow page](#a-slow-page). The default is `false`.                                                                                                                   | Leave it out.                 |
| `placement` | | The cloud region that is nearest to the D1 database, for example `gcp:us-south1`. The Worker runs near it. Refer to [Run the Worker near its database](#run-the-worker-near-its-database). With no `placement`, the Worker runs near each person. | The database, after the first deploy. |
|            | `OIDC_CLIENT_SECRET`                                                                                           | A secret: the secret of the client `clientId`.                                                                                                                                                                  | The issuer (step 4).          |

- The hosts of `app` and `media` become the two custom domains of the Worker.
- Do not guess a value that the person must give.
- `app` and `media` must be two origins.
- The install is always private. `visibility` is not a field: `npx aula-cloud wrangler` refuses it as an unknown field. Every page, video link and file of a site on the media origin needs a sign-in. Three kinds of path are public: the script and the style of the web app at `/app/`, the player at `aula-npm/` (the files of the published CLI) and aula's CDN files at `/aula-cdn/<key>`.
- The config of the release requires the secret `OIDC_CLIENT_SECRET`: a deploy stops when the Worker does not have it. To change it, run `npx wrangler secret put OIDC_CLIENT_SECRET`.

## Limits

Each install sets its limits in the required field `limits` of `aula-cloud.jsonc`. There is no default: `npx aula-cloud wrangler` refuses a config without `limits`, or with a field of `limits` missing, zero or not a whole number, and names the field. Each value is a whole number of 1 or more.

| Field                       | What it limits                                                               |
| --------------------------- | ---------------------------------------------------------------------------- |
| `buildsPerPersonPerHour`    | The builds that one person's pushes and retries start in one hour            |
| `buildsAtOnce`              | The builds that run at once in the install; a new build waits for a free one |
| `tokensPerPersonPerHour`    | The write tokens that `remote` gives one person in one hour                  |
| `toolCallsPerPersonPerHour` | The MCP tool calls of one person in one hour                                 |

- A push or a manual retry over `buildsPerPersonPerHour` starts no Container. The retry counts for the signed-in person who starts it. Its build pipeline has the state `refused` in `list` and on its pipeline page; the draft and commit pages show **Error**. With code mode on, the draft and commit pages also show this message:

  ```
  Build limit reached: 20 builds in one hour (buildsPerPersonPerHour) for ana@acme.com.
  The commit c3d4abc was not built. After 14:20, push a new commit to build it:
  git commit --allow-empty -m "Build again" && git push
  ```

  A refused build is not built later by itself: push a new commit after the time, or retry the pipeline. The install counts the builds of each person that started in D1 (`pushed_by`, `queued_at`): a pipeline that stopped before it started does not count.

- A build pipeline waits `queued` when `buildsAtOnce` pipelines run in the install. The Worker gives the free slot to the oldest queued pipeline (the Durable Object `BuildGate`, keyed by the pipeline id).
- Each pipeline that is not ended has a deadline ([ADR 39](../../docs/adr/39-cloud-pipeline-states.md)). At the deadline, the pipeline gets the state `stopped` with its cause in its error, its Container stops and its slot is free. Retry the pipeline: the app does not start it again by itself.

  | State                                                                     | Deadline   | The error at the deadline                                                                      |
  | ------------------------------------------------------------------------- | ---------- | ---------------------------------------------------------------------------------------------- |
  | `accepted`: the push came, and its push event did not start the build yet | 2 minutes  | `the build did not start: no push event came in 2 minutes. Retry the pipeline.`                     |
  | `queued`: the build waits for a free slot of `buildsAtOnce`               | 60 minutes | `the build did not start: it waited 60 minutes for a free slot (buildsAtOnce). Retry the pipeline.` |
  | `running`: the Container builds                                           | 60 minutes | `the build stopped: it ran for more than 60 minutes. Retry the pipeline.`                           |

  A pipeline whose run stops before it ends (a deploy, a crash, `wrangler dev` stopped) does not wait for its deadline: within about one minute it gets the error `the build stopped before it ended: … Retry the pipeline.`

- A call of `remote` over `tokensPerPersonPerHour`, or an MCP tool call over `toolCallsPerPersonPerHour`, gets HTTP 429 with the message and the time to try again: one hour after the oldest call of the hour. The install counts the calls of each person in D1 (the table `starts`).

## The OIDC issuer

The issuer is only the sign-in. The app has one client at the issuer, `OIDC_CLIENT_ID` with its secret `OIDC_CLIENT_SECRET`, and one redirect URI, `<APP_URL>/callback`. The web app and the MCP clients sign in with it.

The app accepts a sign-in when the issuer signed the access token and its audience (`aud`) is `APP_URL` or `OIDC_CLIENT_ID`, or its `client_id` claim is `OIDC_CLIENT_ID`. Cloudflare Access sets `aud` to the redirect URI of the sign-in and `client_id` to its client ID. The scopes are `openid` and `offline_access`: Cloudflare Access gives a refresh token only for `offline_access`. There are no separate roles: each person who signs in is a writer and can use each tool and each page. Who can sign in is a decision of the issuer.

### Keycloak

In the realm of `OIDC_ISSUER`, make one client, `OIDC_CLIENT_ID`:

| Setting                  | Value                                                                                                         |
| ------------------------ | ------------------------------------------------------------------------------------------------------------- |
| Client authentication    | On. Its secret is `OIDC_CLIENT_SECRET`.                                                                       |
| Flow                     | The standard flow, with PKCE (`S256`).                                                                        |
| Redirect URI             | `<APP_URL>/callback`                                                                                          |
| Post logout redirect URI | `<APP_URL>/`                                                                                                  |
| Mapper                   | A mapper of the type _Audience_, with `APP_URL` as its _Included Custom Audience_, added to the access token. |

### Cloudflare Access

Make one Access for SaaS application with OIDC: `POST /accounts/<account>/access/apps`.

```json
{
  "name": "aula-cloud",
  "type": "saas",
  "policies": [{ "id": "<a policy that lets the company's people in>", "precedence": 1 }],
  "saas_app": {
    "auth_type": "oidc",
    "redirect_uris": ["<APP_URL>/callback"],
    "grant_types": ["authorization_code_with_pkce", "refresh_tokens"],
    "allow_pkce_without_client_secret": true,
    "scopes": ["openid", "email", "profile"],
    "access_token_lifetime": "1h",
    "refresh_token_options": { "lifetime": "30d" }
  }
}
```

| Setting              | Value                                                                        |
| -------------------- | ---------------------------------------------------------------------------- |
| `OIDC_ISSUER`        | `https://<team>.cloudflareaccess.com/cdn-cgi/access/sso/oidc/<client_id>`    |
| `OIDC_CLIENT_ID`     | `saas_app.client_id` of the answer.                                          |
| `OIDC_CLIENT_SECRET` | `saas_app.client_secret` of the answer. Access shows it only in this answer. |

- The refresh tokens must be on: the app keeps the refresh token of Access for each MCP client, and refreshes it at each refresh of the client (refer to [The MCP clients](#the-mcp-clients)).
- The session of the web app lasts as long as its token: `access_token_lifetime`. A video link is a page of the app: the app checks the session and gives the frame a signed grant for one site that works once. The media origin trades the grant for its own cookie for that site for one hour and drops the grant from the frame's URL.
- Access has no `end_session_endpoint`. **Sign out** ends the session of the app and shows `/signed-out`. The session at Access stays.

## The web app

The web app says project and draft. The page of a project is `/projects/<repository>`. The page of a draft is `/projects/<repository>/drafts/<branch>`. The Drafts page is one table of every draft. A draft is a branch with a name: the Drafts page and the draft page show the name, and the branch as the id. **Rename draft** in the menu of the top bar of a draft page changes the name, and no URL. A draft page and a version page have two tabs: **Changes**, the default, and **Videos** (`?view=videos`). On a draft page, a banner links to the build page while the newest build runs or when it failed. A change page has the **Open video** button. A page with a running build reloads its data until the build ends. The history of a draft is `/projects/<repository>/commits/<branch>`. One change is `/projects/<repository>/commit/<sha>`. The history is the first-parent log, newest first, 30 commits a page (`?offset=`). Each row shows the message, author and time. With code mode on, a row also shows the short hash and the state of the build. A commit page shows its message, the **Open video** button and, with code mode on, the pipelines of the commit newest first with **Retry** and its code diff against its parent. `/builds` lists the build pipelines and `/deployments` lists the publish pipelines (the build pipelines of main), newest first, in the same table (state, project, draft, commit and time); each row opens its pipeline page. Both tabs show only with code mode on. A pipeline page is `/repositories/<project>/pipelines/<commit>/<kind>/<n>`: its state, errors and **Retry**, which runs again from the first step that did not pass. With code mode on, it also shows each step with its state, its time, its error and **Run from <step>**. `POST /repositories/<project>/pipelines/<commit>/<kind>/<n>/retry` starts a new pipeline of the same kind and input. A commit has a list of builds; its links are of the newest that passed. The retry is disabled while the newest pipeline of that input is not ended (`accepted`, `queued` or `running`). There are no automatic retries: a failed, stopped, refused or passed pipeline can be retried by hand, and a new pipeline writes only the R2 objects that are missing.

A project has an id and a name. The id is `<repository>` in the URLs, and it never changes. The name is what the pages show: the D1 table `repository_names` keeps it, and a project with no row shows its id. **New project** asks for both. **Rename** in the menu of a project changes the name, and no URL.

The history of a project is `main` in git ([ADR 31](../../docs/adr/31-cloud-git-is-the-only-ledger.md)). A draft is a branch with a name: the branch is its id, and the first push names the draft from the subject of its first new commit. **Rename draft** in the menu of the top bar of a draft page changes the name, and no URL. Each **Publish** adds one commit to `main`: a version whose title is the name of the draft, with its draft branch id, its source commit, who published it and the commits that it squashed. The **History** tab (`/projects/<repository>/history`) lists the versions; each has a page (`/projects/<repository>/history/<n>`) with what it changed.

Git only grows. No ref is deleted or moved back: a force push, a deletion and a push of other history to a taken draft branch are refused. Push one draft at a time. **Publish** and **Close** write an archive ref (`refs/archive/<draft>/published-<n>` or `closed-<unix seconds>`) and keep the draft's own ref. A new push to a published or closed draft opens it again.

A draft branch stays taken forever. Tell each person to name a branch with their name, what it changes and the date: `lucas-video-01-edit-1219`. Two people who pick the same branch collide: the second push is refused, and that person pushes to a new branch. The draft name comes from the subject of its first commit; rename it on the draft page.

A video link stays on the app: the address bar keeps `/r/<repository>/<video>/`, `/r/<repository>/@<commit>/<video>/` or `/r/<repository>/@<commit>/`, the app's top bar fills the window above the video, and the media domain is only the frame. The top bar shows the name of the video, and its options menu has the link of the project and, for a video of a draft, the link of the draft. The top bar works for every video, including videos made with an older aula.

## Archive a repository

A person archives a project in the web app: the menu of a project has **Archive**, which asks for the name of the project before it acts. The Worker writes its row in the D1 table `archived_repositories`; it does not delete the repository. An archived repository is hidden from the pages and from the MCP tools `list` and `show`, its pages and video links give 404, `remote`, push and publish are refused with `the repository <repository id> is archived`, and a new repository of that id is refused. Its git repository in Cloudflare Artifacts and its sites in R2 stay.

To restore an archived repository, delete its row in D1. It keeps its name:

```bash
npx wrangler d1 execute DB --remote --config .aula-cloud/wrangler.jsonc --command "DELETE FROM archived_repositories WHERE repository = '<repository id>'"
```

To delete an archived repository for good, delete its git repository in Artifacts, its objects in R2 and its two rows in D1. `npx wrangler r2 bucket list` names the bucket of the Worker; the keys are `pipelines/<project>@<commit>/<kind>/<n>…`, the `sites/<id>.tar` and `sites/<id>.json` of its pipelines, its thumbnails `stills/<project>/<video>-<hash>.png`, and its packages `packages/<project>/<hash>.tar`:

```bash
npx wrangler artifacts repos delete <repository id> --namespace default -y
npx wrangler r2 object delete <bucket>/pipelines/<project>@<commit>/build/1.json
npx wrangler r2 object delete <bucket>/sites/<id>.tar
npx wrangler r2 object delete <bucket>/sites/<id>.json
npx wrangler r2 object delete <bucket>/stills/<project>/<video>-<hash>.png
npx wrangler r2 object delete <bucket>/packages/<project>/<hash>.tar
npx wrangler d1 execute DB --remote --config .aula-cloud/wrangler.jsonc --command "DELETE FROM archived_repositories WHERE repository = '<repository id>'"
npx wrangler d1 execute DB --remote --config .aula-cloud/wrangler.jsonc --command "DELETE FROM repository_names WHERE repository = '<repository id>'"
```

## The MCP clients

The app is the OAuth server of the MCP clients ([ADR 28](../../docs/adr/28-cloud-own-oauth-for-mcp.md)). A client registers itself (`/register`), so a person gives only the URL of the connector:

```bash
claude mcp add --transport http aula-cloud <APP_URL>/mcp
```

In claude.ai, add a custom connector with the URL `<APP_URL>/mcp`, and nothing in **Advanced settings**.

| Step    | What happens                                                                                                                                                                                                                                                   |
| ------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Sign-in | The app asks the person to allow the client, then sends the browser to the issuer.                                                                                                                                                                             |
| Tokens  | The app gives the client an access token of 1 hour and a refresh token. The grant lasts 30 days from the sign-in.                                                                                                                                              |
| Refresh | The app first refreshes the token of the issuer. If the issuer refuses (the person is no longer in the policy, the session at the issuer was revoked, or its refresh token expired), the app refuses too and deletes the grant. The client must sign in again. |

To cut a person off, remove them from the policy of the issuer, or revoke their session there. Their client can still call the app until its access token expires: one hour at most.

The MCP tools are `list`, `remote`, `publish`, `retry(pipeline)` and `show`. `list` shows each draft as `<name> (<branch>) @<commit>`. `publish` takes the branch id, the draft commit and the base shown by `list` (`none` for the first publish), and uses the draft name as the version title. `retry(pipeline)` starts a new pipeline with the same kind and input as the pipeline id `<project>@<commit>/<kind>/<n>`; it refuses while the newest pipeline of that input is not ended. Use it to retry a pipeline that stopped or failed because of the install, not one whose video has errors.

## The Cloudflare account

The API token is an account token with these permissions:

| Scope                     | Permissions                                                                                                                                                            |
| ------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The account               | Workers Scripts Write, Workers Containers Write, D1 Write, Workers R2 Storage Write, Workers KV Storage Write, Artifacts Write, Workers AI Read, Account Settings Read |
| The zone of the two hosts | Workers Routes Write, Zone Read                                                                                                                                        |

On the Free and Pro plans of Cloudflare, a Worker takes a request body of at most 100 MB. That limits a git push.

## Voices and providers

A provider is a service that speaks cloud voices for the install. The install chooses its providers and their voices in `narration` of `aula-cloud.jsonc`.

### Example

An install of Spanish videos that offers two voices:

```jsonc
{
  // The other fields of the install are not shown.
  "language": "es",
  "narration": {
    // The providers of the install. Each provider is in the list one time.
    "providers": [
      // The voices of this provider that the install offers. Each voice speaks the language of the install.
      { "id": "cloudflare", "voices": ["cloud-aura2/aquila", "cloud-gemini/kore"] }
    ]
  }
}
```

### The providers

| Provider ID | Service | Who pays |
| --- | --- | --- |
| `cloudflare` | Cloudflare AI, through the binding `AI` of the Worker | The Cloudflare account of the install |

### The voices

[The cloud narrators](../../docs/contracts/cloud-narrators.md) lists each cloud voice: its ID, its name, its description, its languages and its model. The players and the MCP tool `voices` show the name and the description of that list. The install cannot change them.

| Language of the install | Cloud voices |
| --- | --- |
| `en` | `cloud-aura2/pandora`, `cloud-gemini/kore` |
| `es` | `cloud-aura2/aquila`, `cloud-gemini/kore` |
| `pt-BR` | `cloud-gemini/kore` |

### The rules

| Rule | What happens |
| --- | --- |
| The install has no `narration`. | The install offers each cloud voice of its language. |
| A provider has no voice, or the list of providers is empty. | `npx aula-cloud wrangler` refuses the settings. |
| A voice does not speak the language of the install. | `npx aula-cloud wrangler` refuses the settings and names the voice. |
| A voice is not a voice of its provider, or it is in the list two times. | `npx aula-cloud wrangler` refuses the settings and names the voice. |
| You remove a voice from the list. | A new build of a video that names the voice fails at the step `narration`, and the error lists the voices of the install. The builds that passed keep their narration, and they play as before. |
| You add a voice to the list. | The new builds can use the voice. |

### The cost

Only the step `narration` calls the provider. It makes each cue one time for the whole install: the install keeps the cue in R2 at `aula-cue/<hash>`, and each repository, commit and retry that needs the same text in the same voice uses it again. So a retry and a new commit that does not change the text call the provider only for the new cues.

### The videos

aula-cloud builds only a repository that sets `cloud` in `aula.json`: the step `site` refuses another before `aula build` runs. Each video must start with a cloud voice of the install, and it pre-narrates only cloud voices. A local voice narrates live in the full player. For example, set `theme.narration` to `{ narrator: "cloud-aura2/pandora", preNarrators: ["cloud-aura2/pandora"] }` for English.

The video sets the default narrator and the list of voices to prepare. The list must include the default. To change either, edit `theme.narration` and push. The viewer picks any pre-narrator in the voice menu of the player.

## The CDN files

The Worker is a mirror of aula's CDN for the CDN files: aula-voice, the taggers, the Phonon voices and the music stems. The first time the Worker needs a file, it gets the file at `aula-cdn/<key>` from aula's CDN and stores it in R2 at `cdn/<key>`. R2 checks the full SHA-256 and keeps nothing when the bytes are wrong. A repository can use a newer aula than the app, with a file that the app does not know: until the build of the repository gives the SHA-256 of the file, the Worker answers with the file of aula's CDN and does not store it.

| Reader of the CDN files                                                         | How                                                                                                                                                                              |
| ---------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A build                                                                            | Through the Worker. Its Container cannot reach aula's host.                                                                                                                      |
| A build, before it passes                                                          | The Worker gets each CDN file that the site names, or only the files of the voices of `bundle.voices` when `aula.json` lists them. A file that it cannot get fails the build. |
| The CLI and the pages of a repository whose `aula.json` has `"cloud": "<APP_URL>"` | From the app, at `<APP_URL>/aula-cdn/<key>`. Each person can read them: no token. |

So a viewer never waits for aula's CDN, and a video plays when aula's CDN is down.

An install has one language. A repository of another language fails each build before `aula build`.

## The `cloud` field of the repositories

Each repository of videos has the URL of the app in its `aula.json`:

```json
{ "entry": "./index.ts", "theme": "./theme.ts", "language": "en", "cloud": "https://videos.acme.com" }
```

You do not set it: the MCP tool `remote` tells the agent that makes the video to set it. With it, aula downloads the CDN files from the app, not from aula's CDN, with the same SHA-256 check. Thus behind a firewall, only the domain of the app must be open.

## Run it on this machine

Run these commands in the folder of the install:

```bash
npx aula-cloud wrangler --dev
npx wrangler d1 migrations apply DB --local --persist-to .wrangler/state --config .aula-cloud/wrangler.jsonc
npx wrangler dev --port 8787 --ip 127.0.0.1 --no-infer-origin-from-routes
```

- `--persist-to .wrangler/state` is the folder of the database of `wrangler dev`. Without it, the tables go into a different local database.
- Without `--no-infer-origin-from-routes`, the Worker sees the host of the first route, not the two local origins.

A `.dev.vars` file has the local values. They win over the vars of `aula-cloud.jsonc`:

```
APP_URL=http://localhost:8787
MEDIA_URL=http://127.0.0.1:8787
OIDC_ISSUER=http://127.0.0.1:8080/realms/aula
OIDC_CLIENT_SECRET=<the secret of the client>
```

| `wrangler dev` uses | Value                                                                                                                                            |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| The app             | `http://localhost:8787`                                                                                                                          |
| The media origin    | `http://127.0.0.1:8787` (the same port, another host name)                                                                                       |
| The issuer          | `http://127.0.0.1:8080/realms/aula`, with the client `aula-cloud` and the secret of the tests. You must run it.                                  |
| Docker              | For the builds.                                                                                                                                  |
| Cloudflare AI       | None: with `--dev`, the binding `AI` is the entrypoint `DevAI` of the Worker. It answers a tone of 60 ms for each character, and logs each call. |
| Git 2.32 or later   | For the git repositories.                                                                                                                        |

## Check a deploy

```bash
curl -s https://videos.acme.com/.well-known/oauth-protected-resource/mcp
# "resource":"https://videos.acme.com/mcp", "authorization_servers":["https://videos.acme.com"]

curl -s https://videos.acme.com/.well-known/oauth-authorization-server
# "authorization_endpoint":"https://videos.acme.com/authorize", "registration_endpoint":"https://videos.acme.com/register"

curl -s -i https://videos.acme.com/mcp
# 401, with the header WWW-Authenticate: Bearer … resource_metadata="https://videos.acme.com/.well-known/oauth-protected-resource/mcp"

curl -s -i https://videos.acme.com/
# a redirect to /login

curl -s -o /dev/null -w '%{http_code}\n' https://videos.acme.com/aula-cdn/<key of a CDN file>
# 200: the file, from aula's CDN the first time. The metadata file of a build (`aula-build.json`)
# has the key of each CDN file of the site in `cdn`.
```

| Result                                                                                                         | Cause                                                                                                              |
| -------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| No answer at `APP_URL`                                                                                         | The zone of the host of `app` is not in the account.                                                               |
| `<NAME> is not set: set <field> in aula-cloud.jsonc, then run npx aula-cloud wrangler and npx wrangler deploy` | Set the field, and deploy.                                                                                         |
| `OIDC_CLIENT_SECRET is not set: run npx wrangler secret put OIDC_CLIENT_SECRET`                                | Run the command.                                                                                                   |
| `APP_URL and MEDIA_URL must be two origins`                                                                    | The two settings have the same origin. Change one and deploy.                                                      |
| `the issuer <url> gave <status> for its OIDC discovery`                                                        | `OIDC_ISSUER` is wrong, or the Worker cannot reach the issuer.                                                     |
| `the token of <issuer> is not for <APP_URL>: give the client <OIDC_CLIENT_ID> this audience`                   | The access token of the issuer has the wrong `aud` and `client_id`: the client has no audience mapper.             |
| `the issuer gave no token for the code (<status>)`                                                             | `OIDC_CLIENT_SECRET` is wrong, or the issuer does not have the redirect URI `<APP_URL>/callback`.                  |
| `<issuer> gave no refresh token: turn on the refresh tokens of the client <OIDC_CLIENT_ID>`                    | An MCP client signed in, and the client of the app has no refresh tokens.                                          |
| `the sign-in at <issuer> failed: …`, or an error page of the issuer, in the browser                            | The issuer refused the sign-in. Compare the client of the app with [The OIDC issuer](#the-oidc-issuer).            |
| A client must sign in again before 30 days                                                                     | The issuer refused a refresh: the person left the policy, or the session or the refresh token at the issuer ended. |
| **Sign out** stops at a page of the issuer                                                                     | The client of the web app has no post logout redirect URI `<APP_URL>/`.                                            |
| A link does not play                                                                                           | The zone of the host of `media` is not in the account.                                                             |

The last check is a real video: ask the person to add the connector in Claude and to make one video.

## Upgrade

The dependency bot of the company (Dependabot or Renovate) opens a pull request for each release of `@beff/aula-cloud`. Its merge deploys. To upgrade from your machine:

```bash
npm install --save-exact @beff/aula-cloud@latest
npx aula-cloud wrangler
npx wrangler deploy --dry-run
npx wrangler d1 migrations apply DB --remote --config .aula-cloud/wrangler.jsonc
npx wrangler deploy
```

- The Wrangler config comes with the release. If a release changes the fields of `aula-cloud.jsonc`, `npx aula-cloud wrangler` names each field to change.
- An old video continues to play: each site keeps the player that its build stored.
- Until aula v1, a release can need a reset of the install. When the changelog says so, delete the install and deploy it again. [aula-cloud infrastructure](../../docs/cloud/infra.md) lists each resource to delete.
- With the workflow `deploy`, do not deploy from your machine too.

## A slow page

A trace gives the time of each binding call and subrequest of one request: D1, R2, KV, Artifacts and `fetch`. The traces are off by default.

1. Set `"traces": true` in `aula-cloud.jsonc`, then run `npx aula-cloud wrangler` and `npx wrangler deploy`.
2. In the Cloudflare dashboard, open **Workers & Pages** > `aula-cloud` > **Observability** > **Traces**.
3. Open a request to the slow page.
4. The call with the most time is the cause.

## Run the Worker near its database

A page reads the D1 database many times. When the database is far from the people, set `placement`: the Worker then runs near the database, and each read is short.

1. Find the data center of the database, after the first deploy:

   ```bash
   npx wrangler d1 execute DB --remote --config .aula-cloud/wrangler.jsonc --json --command "SELECT 1"
   ```

   `served_by_colo` in the answer is the airport code of the data center, for example `DFW` (Dallas).

2. Find the region of AWS, Google Cloud or Azure that is nearest to that city. [Cloudflare's docs](https://developers.cloudflare.com/workers/configuration/placement/) link to the list of each provider. For Dallas, it is `us-south1` of Google Cloud.
3. Set it in `aula-cloud.jsonc` as `<provider>:<region>`. The provider is `aws`, `gcp` or `azure`.

   ```jsonc
   "placement": "gcp:us-south1",
   ```

4. Run `npx aula-cloud wrangler` and `npx wrangler deploy`.
5. Open a page of the app. Its response header `cf-placement` names the data center that ran the Worker, for example `remote-DFW`.

## Read the logs

| You want                   | Read                                                                                                                                                                                                                                                                                |
| -------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The errors of one build    | The pipeline page of the build in the web app (from **Builds** with code mode on, or the **Builds** section of a draft or commit page with code mode on). The pipeline page shows the end of the output of the command that failed, and the draft and commit pages show it with code mode on. |
| The logs of the Worker     | `npx wrangler tail aula-cloud`, with the two Cloudflare settings in the environment.                                                                                                                                                                                                |
| The logs of `wrangler dev` | Its output.                                                                                                                                                                                                                                                                         |

For each pushed commit, the site Container runs `npm ci` and `aula build`. After `npm ci`, the build packs the packages (the step `pack packages`) and stores them in R2 while `aula build` runs. The next build of the repository with the same packages unpacks them and does not run `npm ci`: its step is `unpack packages`. [The packages](../../docs/contracts/stored-data.md#the-packages) lists when a repository has no stored packages. The narration step reads the script and checks the cue cache. If cues are missing, a separate Container runs `aula narrate` without the repository.

```
aula-cloud build finance@1a2b3c4: Container start 2.1 s
aula-cloud build finance@1a2b3c4: git checkout 0.8 s
aula-cloud build finance@1a2b3c4: npm ci 4.0 s
aula-cloud build finance@1a2b3c4: pack packages 0.5 s
aula-cloud build finance@1a2b3c4: aula build 146.8 s
aula-cloud build finance@1a2b3c4: hosted files 0.3 s
aula-cloud build finance@1a2b3c4: store 0.8 s
```

The pipeline shows the time and result of each step. Retry from narration to reuse a passed site.

| A build fails with                                                                                                      | Cause                                                                                                | Fix                                                                                            |
| ----------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| `the repository is in <language>: this app builds repositories in <language> (language <language> of aula-cloud.jsonc)` | A repository of another language.                                                                    | None in the install: an install has one language.                                              |
| `hosted files failed: <url> gave <status>` or `… does not have its SHA-256`                                             | aula's CDN does not have a CDN file of the site, or gave other bytes.                            | Check that the Worker can reach aula's CDN, then run the build again.                         |
| `npm ci failed` or `aula build failed`                                                                                  | The repository or the build.                                                                         | None in the install: the agent that makes the video fixes it.                                  |
| `aula narrate failed: … Cloudflare AI …`                                                                                  | A call of Cloudflare AI failed.                                                                      | Check AI credits, or check the language of the install, then run the build again.   |
| `aula <version> does not write contract 1: use @beff/aula-cli <first> or later`                                        | The repository pins an aula older than `<first>`, the first release that writes contract 1.        | Update `@beff/aula-cli` (and `@beff/aula`) in the repository to `<first>` or later, then push. |
| `aula <version> writes contract <n>: this install reads up to <m>: update aula-cloud`                                   | The repository pins an aula with a newer contract.                                                   | Update `@beff/aula-cloud` to a release that reads that contract, then deploy.                  |

A build has the deadlines of [Limits](#limits), and the app does not start it again by itself. A person or an agent retries a pipeline by hand with **Retry** on its page or the commit page, or with the MCP tool `retry(pipeline)`. The Worker logs a JSON line at the end of each step of a build (`"message": "aula-cloud build step"`, with the repository, the commit, the step and its milliseconds), and one at the end of the build (`"aula-cloud build ended"`). `wrangler tail` and the Workers logs show them. The Container has no Internet and no token: it reads only the commit, npm's registry and the hosted files through the Worker, and asks the Worker for the speech of the cloud voice.

## What R2 holds

| Key                                 | Is                                                                                                                                                                                       | If you delete it                                                                                       |
| ----------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| `sites/<id>.tar`, `sites/<id>.json` | The files of one build's site as one tar (but `aula-npm/` and `aula-cdn/`), and the index of its files (their offsets, sizes and content types, the aula version, the player id and the open path). | Each link of that site stops, a published link too.                                                    |
| `pipelines/<pipeline id>/steps/<step>.json` | The outcome of one step, its duration and the source of a copied step. | A retry cannot reuse a missing site result. |
| `pipelines/<pipeline id>/site.snapshot.json` | The site snapshot saved before narration. | A retry must build the site again. |
| `pipelines/<pipeline id>.json`                | The result of the pipeline: its site and videos, or its errors and its end state, and the time of each step.                                                                                  | The pipeline cannot be published or show its full errors; its row still has its state and first error line. |
| `pipelines/<pipeline id>.snapshot.json`       | The snapshot of a passed build (`snapshot` of the metadata file of `aula build`). No diff is stored: the app diffs two snapshots on demand.                                              | The changes of that commit stop; the commit still plays and publishes.                                 |
| `stills/<project>/<video>-<hash>.png` | The thumbnail of a video. The hash is the first 8 hex digits of the SHA-256 of the PNG. Each build of the project with the same picture uses it. | The pages show no picture for the video. |
| `cdn/<key>` | A file of aula's CDN, at its key, with its SHA-256. | The Worker gets it from aula's CDN again the next time it needs it. |
| `npm/blobs/<sha256>` | One file of a player (`aula-npm/`), by the SHA-256 of its bytes. Each site with the same file uses it. | Each video whose player has the file stops. |
| `npm/<player id>.json` | The paths of the files of one player in `aula-npm/`, each with its SHA-256. Each site with the same player bytes uses it. | Each video of that player stops. |
| `aula-cue/<sha256>` | The sound and word times for one cue and voice. |

## Never do this

| Never                                                                                                                                            | Why                                                                                                                                                  |
| ------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| Commit `.env` or `.dev.vars`, or remove them from `.gitignore`                                                                                   | They have `OIDC_CLIENT_SECRET`.                                                                                                                      |
| Write a value of a secret in the chat, in a log, in an issue, in a pull request or in `aula-cloud.jsonc`                                         | Give the name of the setting, not its value.                                                                                                         |
| Edit `.aula-cloud/wrangler.jsonc`, or add a `wrangler.jsonc` to the install                                                                      | The Worker needs the bindings and classes of its release. `npx aula-cloud wrangler` writes the config again.                                         |
| Delete or change an object of R2, a row of D1 or a repository of Artifacts by hand, except as [Archive a repository](#archive-a-repository) says | Links stop and builds fail, and the history of git is no longer the record. A person archives a repository or closes a draft in the web app.         |
| Delete the R2 bucket or the D1 database                                                                                                          | They have the videos of the company.                                                                                                                 |
| Delete the Worker and keep its D1 database                                                                                                       | The deadlines of the pipelines are in the storage of the Worker's Durable Objects: a pipeline that was not ended stays so. Delete D1 with the Worker (ADR 27). |
| Change the Worker in the Cloudflare dashboard                                                                                                    | The next deploy undoes it.                                                                                                                           |
| Change `app`, `media` or `language` of a live install without the person                                                                         | Each link that people have starts with `app`, the tokens name it, and the repositories of the old language stop to build.                            |
