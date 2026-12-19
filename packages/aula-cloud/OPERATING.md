# Operate aula-cloud as an agent

This file is for the agent that installs, configures, deploys, upgrades and runs an install of aula-cloud for a company. The [README](README.md) says what aula-cloud is and what people get.

## What an install is

An install is a small Wrangler project in a git repository of the company. It imports the Worker of `@beff/aula-cloud`. The package has no command: `npx wrangler deploy` is the only deploy step. `example/` of the package (`node_modules/@beff/aula-cloud/example/`) has each file, and [aula-cloud-consumer-example](https://github.com/lucasavila00/aula-cloud-consumer-example) is a copy of it.

| File | Has |
| --- | --- |
| `package.json` | `@beff/aula-cloud` and `wrangler`, each at an exact version. |
| `src/index.js` | Two lines that export the Worker of the package. Do not change it. |
| `wrangler.jsonc` | The Worker, its bindings and its settings. The company changes only `routes` and `vars`. |
| `.github/workflows/deploy.yml` | `npm ci`, then `npx wrangler deploy`, for each push to `main`. |
| `.env.example` | The secret of the first deploy. |
| `.gitignore` | Keeps `.env`, `.dev.vars`, `node_modules/` and `.wrangler/` out of git. |

| On Cloudflare | Who makes it |
| --- | --- |
| The Worker `aula-cloud`, its Durable Object, its Workflow and the image of its Container | `wrangler deploy`. |
| The R2 bucket and the D1 database | The first `wrangler deploy` makes them: their bindings have no name and no ID. The Worker fills them. It makes the tables of D1 on first use. |
| The two custom domains | `wrangler deploy`, from `routes`. |
| The git repositories of the videos | The Worker, in Cloudflare Artifacts, the namespace `default`. |
| The players and the hosted files of the language, in R2 | The Worker, from npm and from aula's host, the first time it needs them. |
| The clients | You, or the admin of the issuer, at the OIDC issuer. |

The largest upload (500 MB) is a constant, not a setting.

## The first install

Do the steps in this order. Node 26 or later and Docker (for the image of the Container) are necessary.

| Step | Do | Check |
| --- | --- | --- |
| 1 | Copy the files of `example/` into a new git repository. Run `npm install --save-exact @beff/aula-cloud@latest` in it. | `package.json` has the latest version. |
| 2 | Set `routes` and `vars` in `wrangler.jsonc`. Refer to [The settings](#the-settings). | The two hosts of `routes` are the hosts of `APP_URL` and `MEDIA_URL`. |
| 3 | Make the clients. Refer to [The OIDC issuer](#the-oidc-issuer). | An access token of each client has `APP_URL` or `OIDC_CLIENT_ID` in `aud`, or `OIDC_CLIENT_ID` in `client_id`. |
| 4 | Copy `.env.example` to `.env`, and write a long random value for `UPLOAD_SECRET` (`openssl rand -hex 32`). | Git does not show `.env`. |
| 5 | `npx wrangler deploy --dry-run` | It lists the bindings and no error. |
| 6 | `npx wrangler deploy --secrets-file .env`, with `CLOUDFLARE_ACCOUNT_ID` and `CLOUDFLARE_API_TOKEN` in the environment. Refer to [The Cloudflare account](#the-cloudflare-account). | [Check a deploy](#check-a-deploy). |
| 7 | Push the repository to GitHub, and add `CLOUDFLARE_ACCOUNT_ID` and `CLOUDFLARE_API_TOKEN` as its secrets. | The workflow `deploy` passes. |
| 8 | Give the person the URL of the app, and the URL of the connector: `<APP_URL>/mcp`. | The person signs in. |

The Worker keeps its secrets. Each later deploy is `npx wrangler deploy`, with no `.env`.

## The settings

The settings are the `vars` of `wrangler.jsonc`, and one secret that the Worker keeps.

| Setting | What | From |
| --- | --- | --- |
| `APP_URL` | The URL of the app, for example `https://videos.acme.com`. The MCP server is at `<APP_URL>/mcp`. | Ask the person. |
| `MEDIA_URL` | A second origin that serves the videos, for example `https://media.acme.com`. The code of a video runs there, so that it cannot act as the app. | Ask the person. |
| `OIDC_ISSUER` | The issuer of the tokens, for example `https://keycloak.acme.com/realms/videos`. The app reads its keys from its OIDC discovery. | Ask the person. |
| `OIDC_CLIENT_ID` | The client of the web app at the issuer. | The example has `aula-cloud`. |
| `AULA_LANGUAGE` | The language of the videos that the app builds: `en`, `pt-BR` or `es`. | Ask the person. |
| `VISIBILITY` | `public` shows the published videos and every video link to anyone, without a sign-in; `private` needs a sign-in for every page, video link and file of the media origin. | The example has `private`. Ask the person. |
| `UPLOAD_SECRET` | A secret: a long random value that signs the upload URLs. | You make it (step 4). |

- `routes` has the host of `APP_URL` and the host of `MEDIA_URL`, each with `"custom_domain": true`. The two go to the same Worker.
- Do not guess a value that the person must give.
- `APP_URL` and `MEDIA_URL` must be two origins.
- `secrets.required` of `wrangler.jsonc` names `UPLOAD_SECRET`: a deploy stops when the Worker does not have it. To change it, run `npx wrangler secret put UPLOAD_SECRET`.

## The OIDC issuer

The app accepts a token when the issuer signed it and its audience (`aud`) is `APP_URL` or `OIDC_CLIENT_ID`, or its `client_id` claim is `OIDC_CLIENT_ID`. Cloudflare Access sets `aud` to the redirect URI of the sign-in and `client_id` to its client ID. The scope is `openid`. There are no separate roles: each valid token is a writer and can use each tool and each page. Who can sign in is a decision of the issuer.

### Keycloak

In the realm of `OIDC_ISSUER`, make two clients:

| Client | Settings |
| --- | --- |
| The client of Claude | A mapper of the type _Audience_, with `APP_URL` as its _Included Custom Audience_, added to the access token. |
| The client of the web app (`OIDC_CLIENT_ID`) | The same mapper. A public client, with the standard flow and PKCE (`S256`). The redirect URI is `<APP_URL>/callback`. The post logout redirect URI is `<APP_URL>/`. |

### Cloudflare Access

Make one Access for SaaS application with OIDC: `POST /accounts/<account>/access/apps`. Claude's connector uses its client too, because the issuer of Access contains the client ID.

```json
{
  "name": "aula-cloud",
  "type": "saas",
  "policies": [{ "id": "<a policy that lets the company's people in>", "precedence": 1 }],
  "saas_app": {
    "auth_type": "oidc",
    "redirect_uris": [
      "<APP_URL>/callback",
      "https://claude.ai/api/mcp/auth_callback",
      "https://claude.com/api/mcp/auth_callback"
    ],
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
| `OIDC_CLIENT_ID` | `saas_app.client_id` of the answer. Nothing uses the client secret. |

- The session of the web app lasts as long as its token: `access_token_lifetime`. The default is `5m`. On a private install, a video link checks the session at the app and gives the media origin a signed grant for one site; the media origin keeps its own cookie for that site for one hour.
- Access has no `end_session_endpoint`. **Sign out** ends the session of the app and shows `/signed-out`. The session at Access stays.
- In Claude, give `OIDC_CLIENT_ID` as the OAuth Client ID, under **Advanced settings** of the connector. Access has no dynamic client registration.

## The Cloudflare account

The API token is an account token with these permissions:

| Scope | Permissions |
| --- | --- |
| The account | Workers Scripts Write, Workers Containers Write, D1 Write, Workers R2 Storage Write, Artifacts Write, Account Settings Read |
| The zone of the two hosts | Workers Routes Write, Zone Read |

On the Free and Pro plans of Cloudflare, a Worker takes a request body of at most 100 MB. That limits an upload and a git push.

## The hosted files of the language

An install has one language. The first time the Worker needs the player of an aula version, it gets the player from npm, stores it in R2 at `players/<version>/`, and copies each hosted file of `AULA_LANGUAGE` that it lists to `hosted/<sha256>/<name>`: aula-voice, the tagger, the Phonon voices and the music stems (about 170 MB for English). It checks the SHA-256 of each file, and skips a file that R2 has.

| When | The Worker gets |
| --- | --- |
| A build, after `npm ci` (the step `player`) | The player of the aula version of the repository. |
| An upload | The player of the aula version of the site. |
| A request of a hosted file that R2 does not have | The player of the aula version of the Worker. |

| Reader of the hosted files | How |
| --- | --- |
| A build | From R2 only. Its Container cannot reach aula's host. |
| The CLI and the pages of a repository whose `aula.json` has `"cloud": "<APP_URL>"` | From the app, at `<APP_URL>/<sha256>/<name>`. Each person can read them: no token. |

- A repository of another language fails each build.
- If you change `AULA_LANGUAGE`, the players in R2 do not copy the files of the new language. Delete the install and deploy it again (until aula v1, an install is disposable).

## The `cloud` field of the repositories

Each repository of videos has the URL of the app in its `aula.json`:

```json
{ "entry": "./index.ts", "theme": "./theme.ts", "language": "en", "cloud": "https://videos.acme.com" }
```

You do not set it: the MCP tool `remote` tells the agent that makes the video to set it. With it, aula downloads the hosted files from the app, not from `aula.lucasavila.com`, with the same SHA-256 check. Thus behind a firewall, only the domain of the app must be open.

## Run it on this machine

Run `npx wrangler dev --port 8787 --ip 127.0.0.1` in the folder of the install, with a `.dev.vars` file that has the local values. They win over the `vars` of `wrangler.jsonc`:

```
APP_URL=http://localhost:8787
MEDIA_URL=http://127.0.0.1:8787
OIDC_ISSUER=http://127.0.0.1:8080/realms/aula
UPLOAD_SECRET=<a long random value>
```

| `wrangler dev` uses | Value |
| --- | --- |
| The app | `http://localhost:8787` |
| The media origin | `http://127.0.0.1:8787` (the same port, another host name) |
| The issuer | `http://127.0.0.1:8080/realms/aula`, with the client `aula-cloud`. You must run it. |
| Docker | For the builds. |
| Git 2.32 or later | For the git repositories. |

## Check a deploy

```bash
curl -s https://videos.acme.com/.well-known/oauth-protected-resource
# {"resource":"https://videos.acme.com","authorization_servers":["https://keycloak.acme.com/realms/videos"],"scopes_supported":["openid"],"bearer_methods_supported":["header"]}

curl -s -i https://videos.acme.com/mcp
# 401, with the header WWW-Authenticate: Bearer resource_metadata="https://videos.acme.com/.well-known/oauth-protected-resource"

curl -s -i https://videos.acme.com/
# a redirect to /login

curl -s -o /dev/null -w '%{http_code}\n' https://videos.acme.com/<sha256>/<name>
# 200, for a hosted file of AULA_LANGUAGE that aula-player.json of the version of the package lists
```

| Result | Cause |
| --- | --- |
| No answer at `APP_URL` | The host is not in `routes`, or the zone of the host is not in the account. |
| `<NAME> is not set: add it to the vars of wrangler.jsonc, then run npx wrangler deploy` | Add the setting to `vars`, and deploy. |
| `UPLOAD_SECRET is not set: run npx wrangler secret put UPLOAD_SECRET` | Run the command. |
| `APP_URL and MEDIA_URL must be two origins` | The two settings have the same origin. Change one and deploy. |
| `the issuer <url> gave <status> for its OIDC discovery` | `OIDC_ISSUER` is wrong, or the Worker cannot reach the issuer. |
| `/mcp` answers 401 to a request with a token | The token is not of `OIDC_ISSUER`, or its `aud` is neither `APP_URL` nor `OIDC_CLIENT_ID` and its `client_id` is not `OIDC_CLIENT_ID`: the client has no audience mapper. |
| `the sign-in at <issuer> failed: …`, or an error page of the issuer, in the browser | The issuer refused the sign-in. Compare the client of the web app with [The OIDC issuer](#the-oidc-issuer). |
| **Sign out** stops at a page of the issuer | The client of the web app has no post logout redirect URI `<APP_URL>/`. |
| A link does not play | The host of `MEDIA_URL` is not in `routes`. |

The last check is a real video: ask the person to add the connector in Claude and to make one video.

## Upgrade

The dependency bot of the company (Dependabot or Renovate) opens a pull request for each release of `@beff/aula-cloud`. Its merge deploys. To upgrade from your machine:

```bash
npm install --save-exact @beff/aula-cloud@latest
npx wrangler deploy --dry-run
npx wrangler deploy
```

- If a release changes the `wrangler.jsonc` of `example/`, its changelog says which lines to copy into the `wrangler.jsonc` of the install.
- An old video continues to play on the player of its aula version. The Worker keeps the players of the aula versions that sites used in R2.
- Until aula v1, a release keeps no data of an older release. When the changelog says so, delete the install and deploy it again.
- With the workflow `deploy`, do not deploy from your machine too.

## Read the logs

| You want | Read |
| --- | --- |
| The errors of one build | The page of the branch in the web app. It shows the end of the output of the command that failed. |
| The logs of the Worker | `npx wrangler tail aula-cloud`, with the two Cloudflare settings in the environment. |
| The logs of `wrangler dev` | Its output. |

For each pushed commit, the app runs a build in a new Container: `npm ci`, `player`, `aula check`, `aula site`. The Worker logs the time of each step:

```
aula-cloud build finance@1a2b3c4: start 2.1 s
aula-cloud build finance@1a2b3c4: fetch 0.8 s
aula-cloud build finance@1a2b3c4: npm ci 41.3 s
aula-cloud build finance@1a2b3c4: player 0.1 s
aula-cloud build finance@1a2b3c4: aula check 95.0 s
aula-cloud build finance@1a2b3c4: aula site 20.4 s
aula-cloud build finance@1a2b3c4: store 3.2 s
```

The build of a publish that merges has `with main` after the commit, and a step `merge`.

| A build fails with | Cause | Fix |
| --- | --- | --- |
| `the repository is in <language>: this app builds repositories in <language> (AULA_LANGUAGE=<language> of wrangler.jsonc), and R2 has only their hosted files` | A repository of another language. | None in the install: an install has one language. |
| `the repository needs hosted files that this app does not have: …` | R2 does not have a hosted file that the build asked for. | Check that npm has the aula version of the repository, then run the build again. |
| `player failed: no player for aula <version>` | npm has no player for the aula version of the repository. | Use an aula version that has a release on npm. |
| `npm ci failed`, `aula check failed` or `aula site failed` | The repository. | None in the install: the agent that makes the video fixes it. |

A build has 30 minutes, and the app does not start it again. The Worker logs a JSON line at the end of each step of a build (`"message": "aula-cloud build step"`, with the repository, the commit, the step and its milliseconds), and one at the end of the build (`"aula-cloud build ended"`). `wrangler tail` and the Workers logs show them. The Container has no Internet and no token: it reads only the commit, npm's registry and the hosted files in R2.

## What R2 holds

| Key | Is | If you delete it |
| --- | --- | --- |
| `sites/<id>/…`, `sites/<id>.json` | The files of one upload or of one build. | Each link of that site stops, a published link too. |
| `builds/<repository>/<commit>.json` | The result of the build of a commit. | The commit shows as building, gets no new build, and cannot be published. |
| `running/<repository>/<commit>.json` | The step of a build that runs. The build deletes it when it ends. | `list` shows only `building` for that commit. |
| `hosted/<sha256>/<name>` | The hosted files of the language. | Each build fails, and the repositories with `cloud` cannot download them. Delete the install and deploy it again. |
| `players/<version>/…` | The files of the player of an aula version. | Each video of that version stops, until the next upload or build fetches the player from npm again. |
| `used/<id>` | An upload URL that was used. | That URL works a second time, during its hour. |

## Never do this

| Never | Why |
| --- | --- |
| Commit `.env` or `.dev.vars`, or remove them from `.gitignore` | They have `UPLOAD_SECRET`. |
| Write a value of a secret in the chat, in a log, in an issue, in a pull request or in `wrangler.jsonc` | Give the name of the setting, not its value. |
| Change `src/index.js`, or a line of `wrangler.jsonc` other than `routes` and `vars` that the changelog does not name | The Worker needs the bindings and classes of its release. |
| Delete or change an object of R2, a row of D1 or a repository of Artifacts by hand | Links stop and builds fail. A person deletes a repository or a branch in the web app. |
| Delete the R2 bucket or the D1 database | They have the videos of the company. |
| Change the Worker in the Cloudflare dashboard | The next deploy undoes it. |
| Change `APP_URL`, `MEDIA_URL` or `AULA_LANGUAGE` of a live install without the person | Each link that people have starts with `APP_URL`, the tokens name it, and the repositories of the old language stop to build. |

A new `UPLOAD_SECRET` is safe: only the upload URLs of the last hour stop.
