# Operate aula-cloud as an agent

This file is for the agent that installs, configures, deploys, upgrades and runs an install of aula-cloud for a company. The [README](README.md) says what aula-cloud is and what people get.

## What an install is

| Part | Where | Who writes it |
| --- | --- | --- |
| `package.json` | The folder of the install | `init`. It has one dependency: `"@beff/aula-cloud": "<version>"`. |
| `.env` | The folder of the install | `init`, then you. Git ignores it. |
| `.aula-cloud/` | The folder of the install | Each run of `deploy`, `deploy --dry-run` and `dev`: the Wrangler project. Git ignores it. |
| The Worker `aula-cloud` | Cloudflare | `deploy`. |
| The R2 bucket `aula-cloud-bundles` | Cloudflare | You make it one time. `deploy` and the Worker fill it. |
| The KV namespace of the binding `OAUTH_KV` | Cloudflare | The first `deploy` makes it. The Worker keeps the MCP clients, their grants and their tokens in it. |
| The D1 database `aula-cloud` | Cloudflare | You make it one time. `deploy` applies its migrations. |
| The git repositories of the videos | Cloudflare Artifacts, the namespace `default` | The Worker. |
| The client of the app | The OIDC issuer | You, or the admin of the issuer. |

The names on Cloudflare and the largest upload (500 MB) are constants, not settings.

## The first install

Do the steps in this order.

| Step | Do | Check |
| --- | --- | --- |
| 1 | `npx @beff/aula-cloud@latest init <folder> --language <en\|pt-BR\|es>`, then `npm install` in the folder. | The folder has `package.json`, `.env`, `.gitignore` and `node_modules/`. |
| 2 | Set each value of `.env`. Refer to [The settings](#the-settings). | Each line has a value. |
| 3 | Make the client of the app. Refer to [The OIDC issuer](#the-oidc-issuer). | Its access token has `APP_URL` or `OIDC_CLIENT_ID` in `aud`, or `OIDC_CLIENT_ID` in `client_id`. |
| 4 | Make the R2 bucket and the D1 database. Refer to [The Cloudflare account](#the-cloudflare-account). | `npx wrangler r2 bucket list` and `npx wrangler d1 list` show them. |
| 5 | `npx aula-cloud deploy --dry-run` | It prints the plan and no error. |
| 6 | `npx aula-cloud deploy` | Its last line is `copied … · applied … · deployed aula-cloud <version> at <APP_URL>`. On the first deploy, the count of copied hosted files is not 0. |
| 7 | Give the Worker the hosts of `APP_URL` and of `MEDIA_URL` as custom domains. Refer to [The Cloudflare account](#the-cloudflare-account). | [Check a deploy](#check-a-deploy). |
| 8 | Give the person the URL of the app, and the URL of the connector: `<APP_URL>/mcp`. Refer to [The MCP clients](#the-mcp-clients). | The person signs in. |

Node 26 or later is necessary.

## The settings

`init` writes `.env` with example values.

| Setting | What | From |
| --- | --- | --- |
| `APP_URL` | The URL of the app, for example `https://videos.acme.com`. The MCP server is at `<APP_URL>/mcp`. | Ask the person. |
| `MEDIA_URL` | A second origin that serves the videos, for example `https://media.acme.com`. The code of a video runs there, so that it cannot act as the app. | Ask the person. |
| `OIDC_ISSUER` | The issuer of the tokens, for example `https://keycloak.acme.com/realms/videos`. The app reads its keys from its OIDC discovery. | Ask the person. |
| `OIDC_CLIENT_ID` | The client of the app at the issuer. | `init` writes `aula-cloud`. |
| `OIDC_CLIENT_SECRET` | The secret of that client. | The issuer. |
| `AULA_LANGUAGE` | The language of the videos that the app builds: `en`, `pt-BR` or `es`. | `init --language` writes it. Ask the person. |
| `VISIBILITY` | `public` shows the published videos and every video link to anyone, without a sign-in; `private` needs a sign-in for every page, video link and file of the media origin. The default is `private`. | `init` writes `private`. Ask the person. |
| `UPLOAD_SECRET` | A long random value that signs the upload URLs. | `init` writes one. |
| `CLOUDFLARE_ACCOUNT_ID` | The account to deploy to. | Ask the person. |
| `CLOUDFLARE_API_TOKEN` | An API token of that account, with the permissions of [The Cloudflare account](#the-cloudflare-account). | Ask the person. |

- Do not guess a value that the person must give.
- A variable of the environment wins over its line of `.env`. CI uses this: in the workflow, give `UPLOAD_SECRET`, `OIDC_CLIENT_SECRET` and `CLOUDFLARE_API_TOKEN` as secrets, and the other settings as plain values. GitHub hides each value of a secret in the logs, so a short value such as `en` as a secret makes the logs hard to read.
- A setting with no value stops the command before it writes or deploys anything, except `VISIBILITY`, which defaults to `private`.
- `APP_URL` and `MEDIA_URL` must be two origins.

## The OIDC issuer

The issuer is only the sign-in. The app has one client at the issuer, `OIDC_CLIENT_ID` with its secret `OIDC_CLIENT_SECRET`, and one redirect URI, `<APP_URL>/callback`. The web app and the MCP clients sign in with it.

The app accepts a sign-in when the issuer signed the access token and its audience (`aud`) is `APP_URL` or `OIDC_CLIENT_ID`, or its `client_id` claim is `OIDC_CLIENT_ID`. Cloudflare Access sets `aud` to the redirect URI of the sign-in and `client_id` to its client ID. The scope is `openid`. There are no separate roles: each person who signs in is a writer and can use each tool and each page. Who can sign in is a decision of the issuer.

### Keycloak

In the realm of `OIDC_ISSUER`, make one client, `OIDC_CLIENT_ID`:

| Setting | Value |
| --- | --- |
| Client authentication | On. Its secret is `OIDC_CLIENT_SECRET`. |
| Flow | The standard flow, with PKCE (`S256`). |
| Redirect URI | `<APP_URL>/callback` |
| Post logout redirect URI | `<APP_URL>/` |
| Mapper | A mapper of the type _Audience_, with `APP_URL` as its _Included Custom Audience_, added to the access token. |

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

| Setting | Value |
| --- | --- |
| `OIDC_ISSUER` | `https://<team>.cloudflareaccess.com/cdn-cgi/access/sso/oidc/<client_id>` |
| `OIDC_CLIENT_ID` | `saas_app.client_id` of the answer. |
| `OIDC_CLIENT_SECRET` | `saas_app.client_secret` of the answer. Access shows it only in this answer. |

- The refresh tokens must be on: the app keeps the refresh token of Access for each MCP client, and refreshes it at each refresh of the client (refer to [The MCP clients](#the-mcp-clients)).
- The session of the web app lasts as long as its token: `access_token_lifetime`. On a private install, a video link checks the session at the app and gives the media origin a signed grant for one site; the media origin keeps its own cookie for that site for one hour.
- Access has no `end_session_endpoint`. **Sign out** ends the session of the app and shows `/signed-out`. The session at Access stays.

## The MCP clients

The app is the OAuth server of the MCP clients ([ADR 28](../../docs/adr/28-cloud-own-oauth-for-mcp.md)). A client registers itself (`/register`), so a person gives only the URL of the connector:

```bash
claude mcp add --transport http aula-cloud <APP_URL>/mcp
```

In claude.ai, add a custom connector with the URL `<APP_URL>/mcp`, and nothing in **Advanced settings**.

| Step | What happens |
| --- | --- |
| Sign-in | The app asks the person to allow the client, then sends the browser to the issuer. |
| Tokens | The app gives the client an access token of 1 hour and a refresh token. The grant lasts 30 days from the sign-in. |
| Refresh | The app first refreshes the token of the issuer. If the issuer refuses (the person is no longer in the policy, the session at the issuer was revoked, or its refresh token expired), the app refuses too and deletes the grant. The client must sign in again. |

To cut a person off, remove them from the policy of the issuer, or revoke their session there. Their client can still call the app until its access token expires: one hour at most.

## The Cloudflare account

The API token is an account token with these permissions:

| Scope | Permissions |
| --- | --- |
| The account | Workers Scripts Write, Workers Containers Write, D1 Write, Workers R2 Storage Write, Workers KV Storage Write, Artifacts Write, Account Settings Read |
| The zone of the two hosts | Workers Routes Write, Zone Read |

Before the first deploy, make the R2 bucket and the D1 database. Run the commands in the folder of the install, with `CLOUDFLARE_ACCOUNT_ID` and `CLOUDFLARE_API_TOKEN` in the environment:

```bash
npx wrangler r2 bucket create aula-cloud-bundles
npx wrangler d1 create aula-cloud --update-config=false
```

After the first deploy, give the Worker `aula-cloud` two custom domains: the host of `APP_URL` and the host of `MEDIA_URL`. The two go to the same Worker. Use the dashboard, or one request of the Cloudflare API for each host:

```bash
curl -X PUT "https://api.cloudflare.com/client/v4/accounts/$CLOUDFLARE_ACCOUNT_ID/workers/domains" \
  -H "Authorization: Bearer $CLOUDFLARE_API_TOKEN" -H "Content-Type: application/json" \
  -d '{"hostname": "videos.acme.com", "service": "aula-cloud", "zone_id": "<zone ID>", "environment": "production"}'
```

On the Free and Pro plans of Cloudflare, a Worker takes a request body of at most 100 MB. That limits an upload and a git push.

## The commands

Run each command in the folder of the install.

| Command | Reads | Changes |
| --- | --- | --- |
| `npx @beff/aula-cloud@latest init <folder> --language <tag>` | Nothing | Writes `package.json`, `.env` and `.gitignore` into the folder. |
| `npx aula-cloud deploy --dry-run` | Each setting, the two Cloudflare settings too | Only `.aula-cloud/`. It prints what `deploy` would do. |
| `npx aula-cloud deploy` | Each setting | `.aula-cloud/`, R2, D1, the Worker and its secrets. |
| `npx aula-cloud dev` | `AULA_LANGUAGE`, `UPLOAD_SECRET` (`VISIBILITY` defaults to `private`) | `.aula-cloud/`, with the local state in `.aula-cloud/.wrangler/`. |

`npx aula-cloud help` (or `--help`) prints the commands and the settings. Each other argument prints the same text as an error and exits with 1.

### What `deploy` does

| Step | Does |
| --- | --- |
| 1 | Checks the settings. |
| 2 | Writes `.aula-cloud/`: `wrangler.jsonc`, the Worker and its web app, the Container of the builds and the D1 migrations. |
| 3 | Copies the hosted files of `AULA_LANGUAGE` of the player of this version from aula's host into R2. |
| 4 | Applies the D1 migrations: on a new install, `0001_schema.sql` makes the tables of the builds and the deployments. The last line says how many migrations it applied. |
| 5 | Runs `wrangler deploy`, with the settings as the secrets of the Worker. The first time, Wrangler makes the KV namespace of `OAUTH_KV`. |

The first deploy and each upgrade are the same command. Each step is safe to run again.

### The hosted files of the language

An install has one language. Step 3 copies each hosted file of that language of the player of this version to `hosted/<sha256>/<name>` in R2: aula-voice, the tagger, the Phonon voices and the music stems (about 170 MB for English). It checks the SHA-256 of each file, and skips a file that R2 has.

The Worker gets the player of each aula version from npm the first time a site needs it. It stores the player in R2 at `players/<version>/` and copies that version's hosted files of `AULA_LANGUAGE` into `hosted/<sha256>/<name>`, skipping the files that R2 has. `deploy` copies no player into the Worker.

| Reader of the hosted files | How |
| --- | --- |
| A build | From R2 only. Its Container cannot reach aula's host. |
| The CLI and the pages of a repository whose `aula.json` has `"cloud": "<APP_URL>"` | From the app, at `<APP_URL>/<sha256>/<name>`. Each person can read them: no token. |

- A repository of another language fails each build.
- If you change `AULA_LANGUAGE`, the next `deploy` copies the files of the new language. The repositories of the old language then fail their builds.

### The `cloud` field of the repositories

Each repository of videos has the URL of the app in its `aula.json`:

```json
{ "entry": "./index.ts", "theme": "./theme.ts", "language": "en", "cloud": "https://videos.acme.com" }
```

You do not set it: the MCP tool `remote` tells the agent that makes the video to set it. With it, aula downloads the hosted files from the app, not from `aula.lucasavila.com`, with the same SHA-256 check. Thus behind a firewall, only the domain of the app must be open.

### Read a dry run

```console
$ npx aula-cloud deploy --dry-run
aula-cloud 0.36.0 → 0.37.0 (.aula-cloud/, nothing deployed)
  R2          1 hosted file of pt-BR to copy
  D1          1 migration to apply: 0002_review_comments.sql
--- wrangler.jsonc
+     "Review": { "type": "durable-object", "storage": "sqlite" },
```

The plan compares this version with the `.aula-cloud/` of the last run on this machine, not with Cloudflare.

| Case | The plan shows |
| --- | --- |
| A machine with no `.aula-cloud/` (a new checkout, CI) | Each hosted file and migration as new. `deploy` still skips what Cloudflare has. |
| An upgrade to a new version | The hosted files of the player of the new version to copy. `deploy` skips the files that R2 has. |
| A second dry run of the same version | No change: the first dry run wrote `.aula-cloud/`. |

Show the plan to the person before an upgrade of a live install.

### Run it on this machine

`npx aula-cloud dev` runs the same steps locally, with `wrangler dev`.

| `dev` uses | Value |
| --- | --- |
| The app | `http://localhost:8787` |
| The media origin | `http://127.0.0.1:8787` (the same port, another host name) |
| The issuer | `http://127.0.0.1:8080/realms/aula`, with the client `aula-cloud` and the secret of the tests. You must run it. |
| Docker | For the builds. |
| Git 2.32 or later | For the git repositories. |

### Errors of the commands

| Error | Fix |
| --- | --- |
| `<NAME> is not set: add <NAME>=<…> to .env` | Add the line, or set the variable. |
| `.aula-cloud/ was written by aula-cloud <later>, and this is <earlier>: an install does not go back to an earlier version` | Install the later version again. Do not delete `.aula-cloud/` to go back. |
| `AULA_LANGUAGE is <tag>: aula <version> narrates in <tags>` | Use one of the tags. |
| `VISIBILITY is <value>: use public or private` | Use `public` or `private`, or remove the line to use `private`. |
| `<url> gave <status>` or `<url> does not have its SHA-256` | A hosted file did not come from aula's host. Run the command again. |
| `wrangler d1 migrations list failed`, then the output of Wrangler | Read the output. Most times the D1 database is not there, or the token cannot use D1. |
| `wrangler <arguments> failed` | Read the output of Wrangler above the line. Fix the cause and run the command again. |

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

curl -s -o /dev/null -w '%{http_code}\n' https://videos.acme.com/<sha256>/<name>
# 200, for a line `copied hosted/<sha256>/<name>` of deploy
```

| Result | Cause |
| --- | --- |
| No answer at `APP_URL` | The host is not a custom domain of the Worker. |
| `<NAME> is not set: add it to .env, then run npx aula-cloud deploy` | The Worker does not have that secret. Run `deploy` again. |
| `APP_URL and MEDIA_URL must be two origins` | The two settings have the same origin. Change one and deploy. |
| `the issuer <url> gave <status> for its OIDC discovery` | `OIDC_ISSUER` is wrong, or the Worker cannot reach the issuer. |
| `the token of <issuer> is not for <APP_URL>: give the client <OIDC_CLIENT_ID> this audience` | The access token of the issuer has the wrong `aud` and `client_id`: the client has no audience mapper. |
| `the issuer gave no token for the code (<status>)` | `OIDC_CLIENT_SECRET` is wrong, or the issuer does not have the redirect URI `<APP_URL>/callback`. |
| `<issuer> gave no refresh token: turn on the refresh tokens of the client <OIDC_CLIENT_ID>` | An MCP client signed in, and the client of the app has no refresh tokens. |
| `the sign-in at <issuer> failed: …`, or an error page of the issuer, in the browser | The issuer refused the sign-in. Compare the client of the app with [The OIDC issuer](#the-oidc-issuer). |
| A client must sign in again before 30 days | The issuer refused a refresh: the person left the policy, or the session or the refresh token at the issuer ended. |
| **Sign out** stops at a page of the issuer | The client of the web app has no post logout redirect URI `<APP_URL>/`. |
| A link does not play | The host of `MEDIA_URL` is not a custom domain of the same Worker. |

The last check is a real video: ask the person to add the connector in Claude and to make one video.

## Upgrade

```bash
npm install @beff/aula-cloud@latest
npx aula-cloud deploy --dry-run
npx aula-cloud deploy
```

- An install goes from each version to each later version in one `deploy`.
- An old video continues to play on the player of its aula version. The Worker keeps the players of the aula versions that sites used in R2.
- An upgrade copies the hosted files of the new version and adds its D1 migrations. It copies no player.
- There is no downgrade: `deploy` and `dev` stop when `.aula-cloud/` is of a later version.
- With [Deploy from CI](README.md#deploy-from-ci), an upgrade is the merge of the pull request of the dependency bot. Then do not deploy from your machine too.

## Read the logs

| You want | Read |
| --- | --- |
| The errors of one build | The page of the branch in the web app. It shows the end of the output of the command that failed. |
| The logs of the Worker | `npx wrangler tail aula-cloud`, with the two Cloudflare settings in the environment. |
| The logs of `dev` | The output of `npx aula-cloud dev`. |

For each pushed commit, the app runs a build in a new Container: `npm ci`, `aula check`, `aula site`. The Worker logs the time of each step:

```
aula-cloud build finance@1a2b3c4: start 2.1 s
aula-cloud build finance@1a2b3c4: fetch 0.8 s
aula-cloud build finance@1a2b3c4: npm ci 41.3 s
aula-cloud build finance@1a2b3c4: aula check 95.0 s
aula-cloud build finance@1a2b3c4: aula site 20.4 s
aula-cloud build finance@1a2b3c4: player 0.1 s
aula-cloud build finance@1a2b3c4: store 0.8 s
```

The build of a publish that merges has `with main` after the commit, and a step `merge`.

| A build fails with | Cause | Fix |
| --- | --- | --- |
| `the repository is in <language>: this app builds repositories in <language> (AULA_LANGUAGE=<language> of .env), and R2 has only their hosted files` | A repository of another language. | None in the install: an install has one language. |
| `the repository needs hosted files that this app does not have: …` | R2 does not have a hosted file that the build asked for. | Check that npm has the aula version of the repository, then run the build again. |
| `the site of aula site is refused: no player for aula <version>` | npm has no player for the aula version of the repository. | Use an aula version that has a release on npm. |
| `npm ci failed`, `aula check failed` or `aula site failed` | The repository. | None in the install: the agent that makes the video fixes it. |

A build has 30 minutes, and the app does not start it again. The Worker logs a JSON line at the end of each step of a build (`"message": "aula-cloud build step"`, with the repository, the commit, the step and its milliseconds), and one at the end of the build (`"aula-cloud build ended"`). `wrangler tail` and the Workers logs show them. The Container has no Internet and no token: it reads only the commit, npm's registry and the hosted files in R2.

## What R2 holds

| Key | Is | If you delete it |
| --- | --- | --- |
| `sites/<id>.tar`, `sites/<id>.json` | The files of one upload or of one build as one tar, and the index of its files (their offsets, sizes and content types, the aula version and the open path). | Each link of that site stops, a published link too. |
| `builds/<repository>/<commit>.json` | The result of the build of a commit. | The commit shows as building, gets no new build, and cannot be published. |
| `running/<repository>/<commit>.json` | The step of a build that runs. The build deletes it when it ends. | `list` shows only `building` for that commit. |
| `hosted/<sha256>/<name>` | The hosted files of the language. | Each build fails, and the repositories with `cloud` cannot download them, until the next `deploy` or a player fetch copies them again. |
| `players/<version>/…` | The files of the player of an aula version. | Each video of that version stops, until the next upload or build fetches the player from npm again. |
| `used/<id>` | An upload URL that was used. | That URL works a second time, during its hour. |

## Never do this

| Never | Why |
| --- | --- |
| Commit `.env`, or remove it from `.gitignore` | It has the Cloudflare token, `OIDC_CLIENT_SECRET` and `UPLOAD_SECRET`. |
| Write a value of a secret in the chat, in a log, in an issue or in a pull request | Give the name of the setting, not its value. |
| Edit a file of `.aula-cloud/`, or put a secret into `wrangler.jsonc` | Each run writes `.aula-cloud/` again. A secret goes only from `.env` (or the environment) to the Worker. |
| Copy `.aula-cloud/` to another place | `dev` writes the settings into `.aula-cloud/.dev.vars`, and `deploy` into `.aula-cloud/secrets.json` (it removes this file when it ends). |
| Delete or change an object of R2, a row of D1 or a repository of Artifacts by hand | Links stop and builds fail. A person deletes a repository or a branch in the web app. |
| Delete the R2 bucket or the D1 database | They have the videos of the company. |
| Run `wrangler deploy` yourself, or change the Worker in the Cloudflare dashboard | `aula-cloud deploy` is the one way to change the Worker. |
| Install an earlier version | An install does not go back. |
| Change `APP_URL`, `MEDIA_URL` or `AULA_LANGUAGE` of a live install without the person | Each link that people have starts with `APP_URL`, the tokens name it, and the repositories of the old language stop to build. |

A new `UPLOAD_SECRET` is safe: only the upload URLs of the last hour stop.
