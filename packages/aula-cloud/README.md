# @beff/aula-cloud

With aula-cloud, your whole team makes videos with Claude and keeps them in one place: each video has a link to share, and the team sees each change before it is published. It is free, open source and self-hosted.

| Who | Gets |
| --- | --- |
| A person who asks Claude for a video | A card for the video in the chat, which opens it and publishes it. |
| A viewer | A link that plays the video in the browser. On a private install, the person signs in first. |
| A reviewer | A page for each change: the new video beside the published video, the code diff and the result of the checks. A person approves the change or asks for changes there. |
| The IT admin | A small project with one settings file. Each deploy, the first one too, is `npx aula-cloud wrangler`, then `npx wrangler deploy`. |

An old video continues to play after an upgrade: the Worker keeps the player of each aula version in R2, from npm the first time a site needs it.

## Install it

Ask your agent to install it:

```
Install aula-cloud for us on our Cloudflare account. Follow OPERATING.md.
```

[OPERATING.md](OPERATING.md) is the doc for that agent: the settings, the Cloudflare account, the OIDC clients, the deploy, the upgrades and the logs. The agent asks you for the two URLs of the app, the OIDC issuer of the company, the language of the videos and a Cloudflare API token.

An install has five files. [`example/`](example/) has them, and [aula-cloud-consumer-example](https://github.com/lucasavila00/aula-cloud-consumer-example) is a copy of it:

| File | Has |
| --- | --- |
| `package.json` | `@beff/aula-cloud` and `wrangler`. |
| `aula-cloud.jsonc` | The settings of the company, below. |
| `.env.example` | The secret of the first deploy. |
| `.gitignore` | Keeps the secrets and the generated files out of git. |
| `.github/workflows/deploy.yml` | `npm ci`, `npx aula-cloud wrangler`, then `npx wrangler deploy`. |

```jsonc
{
  "$schema": "./node_modules/@beff/aula-cloud/install-schema.json",
  "app": "https://videos.acme.com",
  "media": "https://media.acme.com",
  "issuer": "https://keycloak.acme.com/realms/videos",
  "clientId": "aula-cloud",
  "language": "en",
  "visibility": "private"
}
```

The Wrangler config comes with each release of the package. `npx aula-cloud wrangler` adds the settings to it and writes `.aula-cloud/wrangler.jsonc`, which `npx wrangler deploy` reads. An upgrade is a new version of the package.

The first deploy makes the R2 bucket, the D1 database, the KV namespace and the two custom domains. Nobody makes them by hand.

### Deploy from CI

Keep the install in a GitHub repository, with `CLOUDFLARE_ACCOUNT_ID` and `CLOUDFLARE_API_TOKEN` as its secrets. The workflow of the example deploys each push to `main`. Then an upgrade is one merge: the dependency bot of the company (Dependabot or Renovate) opens a pull request for each release of `@beff/aula-cloud`.

## Use it

### Sign in

Open the URL of the app. On a private install (the default), the app sends you to the sign-in page of your company, and then back. **Sign out** ends the session in the app and at the company's sign-in.

There are no separate roles: each person who signs in is a writer and can see each page and publish. On a public install (`"visibility": "public"`), a visitor with no account is a reader: they see only the published pages and videos, and no button changes anything.

### Add the connector in Claude

In Claude, add a custom connector with the URL of the app and `/mcp` after it, for example `https://videos.acme.com/mcp`. In Claude Code:

```bash
claude mcp add --transport http aula-cloud https://videos.acme.com/mcp
```

The first time, the app asks you to allow Claude, then sends you to the sign-in page of your company. The connection then lasts 30 days. If your company removes your access, it stops within one hour.

Then ask Claude for a video. Claude shows a card for each video:

| Button | Does |
| --- | --- |
| **Open the video** | Plays the video in a new browser tab. |
| **Publish** | Publishes the video after a person approved the latest version on the branch page. The card shows the published link, or why the app refused. |

### See and publish the videos

The web app shows each repository's videos, code and branches, and the lists of all builds and deployments.

With `"visibility": "public"` in `aula-cloud.jsonc`, the front page, the repository pages, the deployments pages and every video link show the published videos to anyone; only people who sign in see the builds, the branches and the buttons to publish. With `"visibility": "private"` (the example), every page, video link and file of the media origin needs a sign-in.

| Page | Shows |
| --- | --- |
| The front page | Each repository with its published videos, with tabs for the repositories, the builds and the deployments. A repository is one video, one series or a library of series. |
| A repository | Its published videos, by series, with tabs for its runs, its branches and, with developer mode on, its code. |
| The builds | Every build of every repository, newest first: its repository, branch, commit, state, time and whether it was published. A build shows its errors, its videos and its deployment. |
| The deployments | Every publish, newest first: the repository, the commit that became `main`, who published it, how and when, with its published links and its build. |
| The branches of a repository | Each change that is not published, with the result of its check. |
| A branch | The new video beside the published video, **Approve**, **Ask for changes**, the review state, **Publish**, its **History** and, with developer mode on, the code diff. |
| The history of a branch | Each commit, newest first: its message, author, time, short hash and the state of its build. A row opens the commit's page. |
| A commit | Its message, the links of its videos when the build passed and, with developer mode on, its code diff against its parent. |

Every page has the same top bar: the name of the app, the breadcrumbs of the page and the signed-in user's profile menu. The menu shows the name and the email, **Developer mode** and **Sign out**. A video link is a page of the app with the same top bar, and the video in a frame of the media origin. The address bar keeps the link of the app, and the breadcrumbs go back to the repository, the branch, the build and the deployment.

**Developer mode** is off by default. With it off, a repository page has no **Code** tab, a branch page has no **Code diff against main** section and a commit page has no code diff: a person sees only the videos and their descriptions. With it on, the code and the diffs are there. The setting belongs to the person and stays on each device and after a sign-out. Developer mode hides the code; it does not protect it: a reader who opens the URL of the Code tab directly still sees it (ADR 25).

**Publish** works when a person approved the latest version on the branch page and its check passed. A new push has no approval, and the page shows that a newer version is not approved until a person approves it. Only people approve: the MCP tools write no verdict. If Publish cannot publish, the page shows why. The published link of a video does not change: after a publish it plays the new video.

The menu of a repository has **Archive**. It asks for the name of the repository, then hides the repository and closes it: its pages and video links give 404, and `remote`, push, publish and a new repository of that name are refused. Its git repository and its sites stay, and the operator can restore it or delete it for good, as [OPERATING.md](OPERATING.md#archive-a-repository) says.

A contributor to aula-cloud reads [AGENTS.md](AGENTS.md).
