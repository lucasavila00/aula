# @beff/aula-cloud

aula-cloud is a web app for the videos that Claude makes with aula. A company installs it one time, on its own Cloudflare account. Then each video has a link, and the source of each video is in git.

| Who | Gets |
| --- | --- |
| A person who asks Claude for a video | A link to the video in the chat, with a card that opens it and publishes it. |
| A viewer | A link that plays the video in the browser. There is no file to download. |
| A reviewer | A page for each change: the old video beside the new video, the code diff and the result of the checks. |
| The IT admin | One dependency and one `.env`. The first deploy and each upgrade are the same command. |

An old video continues to play after an upgrade: the app keeps the player of each aula version.

An agent that makes videos through aula-cloud reads [USING.md](USING.md). A contributor to aula-cloud reads [AGENTS.md](AGENTS.md).

## Use it

### Sign in

Open the URL of the app (`APP_URL`). The app sends you to the sign-in page of your company (the OIDC issuer). After the sign-in you are back in the app. **Sign out** ends the session in the app and at the issuer.

There are no roles. Each person who can sign in sees every page and can publish.

### See the videos

| Page | Shows |
| --- | --- |
| The front page | Each repository, with its published videos. **Create** makes a new repository. |
| A repository | Its published videos, by series. |
| The branches of a repository | Each change that is not published: its last commit, its author, its time and its check. |
| A branch | Its check, each video beside the published video, and the code diff against `main`. |

A repository is one folder of videos: one video, one series or a library of series. Claude makes each change on a branch. `main` is the published version.

### Publish

On the page of a branch, **Publish** makes the branch the published version. The published link of each video then plays the new video.

- **Publish** works only when the check of the branch passed.
- If the published version changed after the branch started, the app merges the two and checks the result. If it cannot, the page shows why: the files in conflict, or the errors.

You can also delete a branch (**Delete** on its row) or a repository (**Delete** in its menu).

### Links

A link plays a video in the browser. A link needs no sign-in: each person who has the link can watch the video. The published link of a video does not change when a new version is published.

### Add the connector in Claude

In Claude, add a custom connector with the URL `<APP_URL>/mcp`. Claude sends you to the sign-in page of your company one time.

Then ask Claude for a video. Claude gives a card for each video in the chat:

| Button | Does |
| --- | --- |
| **Open the video** | Plays the video in a new browser tab. |
| **Publish** | Publishes the video. The card shows the published link, or why the app refused. |

## Install

You need a Cloudflare account, an OIDC issuer (for example Keycloak) and Node 26 or later.

```bash
npx @beff/aula-cloud@latest init videos-app --language en
cd videos-app
npm install
```

`init` writes `package.json`, `.env` and `.gitignore`, and nothing else. All other files come from the installed version of `@beff/aula-cloud`:

```
videos-app/
├── package.json     one dependency: "@beff/aula-cloud": "<version>"
├── .env             the settings and the secrets (Git ignores it)
└── .aula-cloud/     the Wrangler project: aula-cloud writes it again on each run (Git ignores it)
```

### Settings

`init` writes `.env` with example values. Set each value before the first deploy.

| Setting | What |
| --- | --- |
| `APP_URL` | The URL of the app, for example `https://videos.acme.com`. |
| `MEDIA_URL` | A second origin that serves the videos, for example `https://media.acme.com`. Route it to the same Worker. The code of a video runs there, so it cannot act as the app. |
| `OIDC_ISSUER` | The issuer of the tokens, for example `https://keycloak.acme.com/realms/videos`. The app reads its keys from its OIDC discovery. |
| `OIDC_CLIENT_ID` | The client of the web app at the issuer. `init` writes `aula-cloud`. |
| `AULA_LANGUAGE` | The language of the videos that the app builds: `en`, `pt-BR` or `es`. `init --language` writes it. |
| `UPLOAD_SECRET` | A long random value that signs the upload URLs. `init` writes one. |
| `CLOUDFLARE_ACCOUNT_ID` | The account to deploy to. |
| `CLOUDFLARE_API_TOKEN` | An API token of that account, with the permissions of Workers, R2, D1 and Containers. |

- A variable of the environment wins over its line of `.env`. Use this in CI.
- A setting with no value stops the command before it writes or deploys anything. The error gives the line to add: `UPLOAD_SECRET is not set: add UPLOAD_SECRET=<a long random value> to .env`.
- `APP_URL` and `MEDIA_URL` must be two origins.

### The OIDC issuer

In the realm of `OIDC_ISSUER`, make two clients:

| Client | Settings |
| --- | --- |
| The client of Claude | A mapper of the type _Audience_, with `APP_URL` as its _Included Custom Audience_, added to the access token. |
| The client of the web app (`OIDC_CLIENT_ID`) | The same mapper. A public client with the standard flow and PKCE (`S256`). The redirect URI is `<APP_URL>/callback`. The post logout redirect URI is `<APP_URL>/`. |

The app accepts a token only when the issuer signed it and its audience (`aud`) is `APP_URL`.

### Deploy

Before the first deploy, make the R2 bucket and the D1 database:

```bash
npx wrangler r2 bucket create aula-cloud-bundles
npx wrangler d1 create aula-cloud --update-config=false
```

Then:

```bash
npx aula-cloud deploy --dry-run   # see what it would do
npx aula-cloud deploy
```

| Command | Does |
| --- | --- |
| `npx aula-cloud deploy` | The steps below, on Cloudflare. |
| `npx aula-cloud deploy --dry-run` | Steps 1 and 2. Then it prints what `deploy` would do, and the diff of `wrangler.jsonc` against the last run. It changes nothing on Cloudflare. |
| `npx aula-cloud dev` | Runs the app on this machine. Refer to [Try it on your machine](#try-it-on-your-machine). |

| Step | `deploy` does |
| --- | --- |
| 1 | Checks the settings. |
| 2 | Writes the Wrangler project into `.aula-cloud/`. |
| 3 | Copies the voice files of `AULA_LANGUAGE` from aula's host into R2. It checks the SHA-256 of each file, and skips a file that R2 has. |
| 4 | Applies the D1 migrations. |
| 5 | Deploys the Worker, with the settings of `.env` as its secrets. |

The Worker name (`aula-cloud`), the R2 bucket (`aula-cloud-bundles`), the D1 database (`aula-cloud`) and the largest upload (500 MB) are constants, not settings.

### Try it on your machine

```bash
npx aula-cloud dev
```

`dev` serves the app at `http://localhost:8787`. It reads only `AULA_LANGUAGE` and `UPLOAD_SECRET` of `.env`.

| `dev` needs | Why |
| --- | --- |
| An OIDC issuer at `http://127.0.0.1:8080/realms/aula`, with the client `aula-cloud` | The sign-in. |
| Docker | The builds. |
| Git 2.32 or later | The git repositories. |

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

- An install goes from any version to any later version in one `deploy`.
- An install does not go back to an earlier version: `deploy` and `dev` stop.

### Deploy from CI

aula-cloud has no updater. The dependency bot of the company (Dependabot or Renovate) opens a pull request for each release. This GitHub Actions workflow deploys each push to `main`. Add each name of `.env` as a secret of the repository.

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

## Limits and safety

| Subject | What holds |
| --- | --- |
| The size of an upload or a push | 500 MB for an upload. On the Free and Pro plans of Cloudflare, a Worker takes a request of at most 100 MB: that limits an upload and a push. |
| The language | The app builds videos of `AULA_LANGUAGE` only. A video of another language fails its check, with both languages in the error. |
| The code of a video in the browser | It runs on `MEDIA_URL`, not on `APP_URL`. |
| The code of a video in a build | It runs in a container with no Internet and no token. It can only read npm's registry and the voice files in R2. |
| `main` | Only **Publish** changes it. The app refuses each git push to `main`. |
