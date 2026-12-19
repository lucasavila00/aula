# @beff/aula-cloud

With aula-cloud, your whole team makes videos with Claude and keeps them in one place: each video has a link to share, and the team sees each change before it is published. It is free, open source and self-hosted.

| Who | Gets |
| --- | --- |
| A person who asks Claude for a video | A card for the video in the chat, which opens it and publishes it. |
| A viewer | A link that plays the video in the browser. On a private install, the person signs in first. |
| A reviewer | A page for each change: the new video beside the published video, the code diff and the result of the checks. |
| The IT admin | One dependency and one `.env`. The first deploy and each upgrade are the same command. |

An old video continues to play after an upgrade: the Worker keeps the player of each aula version in R2, from npm the first time a site needs it.

## Install it

Ask your agent to install it:

```
Install aula-cloud for us on our Cloudflare account. Follow OPERATING.md.
```

[OPERATING.md](OPERATING.md) is the doc for that agent: the settings, the Cloudflare resources, the OIDC clients, the deploy, the upgrades and the logs. The agent asks you for the two URLs of the app, the OIDC issuer of the company, the language of the videos and a Cloudflare API token.

### Deploy from CI

Keep the folder of the install in a GitHub repository. Then an upgrade is one merge:

- The dependency bot of the company (Dependabot or Renovate) opens a pull request for each release of `@beff/aula-cloud`.
- This workflow deploys each push to `main`. Add `UPLOAD_SECRET`, `OIDC_CLIENT_SECRET` and `CLOUDFLARE_API_TOKEN` as secrets of the repository.

```yaml
name: deploy
on:
  push:
    branches: [main]
  workflow_dispatch:
concurrency:
  group: deploy
  cancel-in-progress: false
jobs:
  deploy:
    runs-on: ubuntu-24.04
    steps:
      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1
      - uses: actions/setup-node@8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce # v7.2.0
        with:
          node-version: 26
      - run: npm ci
      - run: npx aula-cloud deploy
        env:
          APP_URL: https://videos.acme.com
          MEDIA_URL: https://media.acme.com
          OIDC_ISSUER: https://keycloak.acme.com/realms/videos
          OIDC_CLIENT_ID: aula-cloud
          AULA_LANGUAGE: en
          CLOUDFLARE_ACCOUNT_ID: 0123456789abcdef0123456789abcdef
          UPLOAD_SECRET: ${{ secrets.UPLOAD_SECRET }}
          OIDC_CLIENT_SECRET: ${{ secrets.OIDC_CLIENT_SECRET }}
          CLOUDFLARE_API_TOKEN: ${{ secrets.CLOUDFLARE_API_TOKEN }}
```

## Use it

### Sign in

Open the URL of the app. On a private install (the default), the app sends you to the sign-in page of your company, and then back. **Sign out** ends the session in the app and at the company's sign-in.

There are no separate roles: each person who signs in is a writer and can see each page and publish. On a public install (`VISIBILITY=public`), a visitor with no account is a reader: they see only the published pages and videos, and no button changes anything.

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
| **Publish** | Publishes the video. The card shows the published link, or why the app refused. |

### See and publish the videos

The web app shows each repository's videos, code and branches, and the lists of all builds and deployments.

With `VISIBILITY=public` in `.env`, the front page, the repository pages, the deployments pages and every video link show the published videos to anyone; only people who sign in see the builds, the branches and the buttons to publish. With the default `VISIBILITY=private`, every page, video link and file of the media origin needs a sign-in.

| Page | Shows |
| --- | --- |
| The front page | Each repository with its published videos, with tabs for the repositories, the builds and the deployments. A repository is one video, one series or a library of series. |
| A repository | Its published videos, by series, with tabs for its runs, its branches and, with developer mode on, its code. |
| The builds | Every build of every repository, newest first: its repository, branch, commit, state, time and whether it was published. A build shows its errors, its videos and its deployment. |
| The deployments | Every publish, newest first: the repository, the commit that became `main`, who published it, how and when, with its published links and its build. |
| The branches of a repository | Each change that is not published, with the result of its check. |
| A branch | The new video beside the published video, **Publish** and, with developer mode on, the code diff. |

Every page has the same top bar: the name of the app, the breadcrumbs of the page and the signed-in user's profile menu. The menu shows the name and the email, **Developer mode** and **Sign out**. A video page has the same top bar: the player downloads its description from the media origin, and the breadcrumbs go back to the repository, the branch, the build and the deployment.

**Developer mode** is off by default. With it off, a repository page has no **Code** tab and a branch page has no **Code diff against main** section: a person sees only the videos. With it on, the code and the diff are there. The setting belongs to the person and stays on each device and after a sign-out. Developer mode hides the code; it does not protect it: a reader who opens the URL of the Code tab directly still sees it (ADR 25).

**Publish** works when the check of the branch passed. If it cannot publish, the page shows why. The published link of a video does not change: after a publish it plays the new video.

A contributor to aula-cloud reads [AGENTS.md](AGENTS.md).
