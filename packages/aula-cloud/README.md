# @beff/aula-cloud

With aula-cloud, your whole team makes videos with Claude and keeps them in one place: each video has a link to share, and the team sees each change before it is published. It is free, open source and self-hosted.

| Who | Gets |
| --- | --- |
| A person who asks Claude for a video | A card for the video in the chat, which opens it and publishes it. |
| A viewer | A link that plays the video in the browser. Each person who has the link can watch. |
| A reviewer | A page for each change: the new video beside the published video, the code diff and the result of the checks. |
| The IT admin | One dependency and one `.env`. The first deploy and each upgrade are the same command. |

An old video continues to play after an upgrade: the app keeps the player of each aula version.

## Install it

Ask your agent to install it:

```
Install aula-cloud for us on our Cloudflare account. Follow OPERATING.md.
```

[OPERATING.md](OPERATING.md) is the doc for that agent: the settings, the Cloudflare resources, the OIDC clients, the deploy, the upgrades and the logs. The agent asks you for the two URLs of the app, the OIDC issuer of the company, the language of the videos and a Cloudflare API token.

### Deploy from CI

Keep the folder of the install in a GitHub repository. Then an upgrade is one merge:

- The dependency bot of the company (Dependabot or Renovate) opens a pull request for each release of `@beff/aula-cloud`.
- This workflow deploys each push to `main`. Add each name of `.env` as a secret of the repository.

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

## Use it

### Sign in

Open the URL of the app. The app sends you to the sign-in page of your company, and then back. **Sign out** ends the session in the app and at the company's sign-in.

There are no roles: each person who can sign in sees each page and can publish.

### Add the connector in Claude

In Claude, add a custom connector with the URL of the app and `/mcp` after it, for example `https://videos.acme.com/mcp`. Claude sends you to the sign-in page of your company one time.

Then ask Claude for a video. Claude shows a card for each video:

| Button | Does |
| --- | --- |
| **Open the video** | Plays the video in a new browser tab. |
| **Publish** | Publishes the video. The card shows the published link, or why the app refused. |

### See and publish the videos

| Page | Shows |
| --- | --- |
| The front page | Each repository with its published videos. A repository is one video, one series or a library of series. |
| A repository | Its published videos, by series. |
| The branches of a repository | Each change that is not published, with the result of its check. |
| A branch | The new video beside the published video, the code diff, and **Publish**. |

**Publish** works when the check of the branch passed. If it cannot publish, the page shows why. The published link of a video does not change: after a publish it plays the new video.

A contributor to aula-cloud reads [AGENTS.md](AGENTS.md).
