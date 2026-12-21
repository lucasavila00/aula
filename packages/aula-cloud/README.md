# @beff/aula-cloud

With aula-cloud, your whole team makes videos with Claude and keeps them in one place: each video has a link to share, and the team sees each change before it is published. It is free, open source and self-hosted.

| Who                                  | Gets                                                                                                                                                                                         |
| ------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A person who asks Claude for a video | A card for the video in the chat, which opens it.                                                                                                                                            |
| A viewer                             | A link that plays the video in the browser. The person signs in first.                                                                                                                       |
| A reviewer                           | A page for each change: its build, the links of its new videos and of the published videos, what changed in the script, and the code diff. A person publishes the change or closes it there. |
| The IT admin                         | A small project with one settings file. Each deploy is three commands ([OPERATING.md](OPERATING.md#the-commands-of-a-deploy)).                                                            |

Each pipeline builds the site and then makes audio for the voices each video requests. Use the MCP tool `voices` to list the voices of the install. To change the narrators of a video, edit `theme.narration` and push.

An old video continues to play after an upgrade: each build stores the player files that its own aula wrote, and R2 keeps one copy of each file.

## Install it

Ask your agent to install it:

```
Install aula-cloud for us on our Cloudflare account. Follow OPERATING.md.
```

[OPERATING.md](OPERATING.md) is the doc for that agent: the settings, the Cloudflare account, the OIDC clients, the deploy, the upgrades and the logs. The agent asks you for the two URLs of the app, the OIDC issuer of the company, the language of the videos and a Cloudflare API token.

An install has five files. [`example/`](example/) has them, and [aula-cloud-consumer-example](https://github.com/lucasavila00/aula-cloud-consumer-example) is a copy of it:

| File                           | Has                                                              |
| ------------------------------ | ---------------------------------------------------------------- |
| `package.json`                 | `@beff/aula-cloud` and `wrangler`.                               |
| `aula-cloud.jsonc`             | The settings of the company, below.                              |
| `.env.example`                 | The secret of the first deploy.                                  |
| `.gitignore`                   | Keeps the secrets and the generated files out of git.            |
| `.github/workflows/deploy.yml` | `npm ci`, then the three commands of a deploy.                   |

```jsonc
{
  "$schema": "./node_modules/@beff/aula-cloud/install-schema.json",
  "app": "https://videos.acme.com",
  "media": "https://media.acme.com",
  "issuer": "https://keycloak.acme.com/realms/videos",
  "clientId": "aula-cloud",
  "language": "en",
  "narration": {
    "providers": [
      { "id": "cloudflare", "voices": ["cloud-aura2/pandora", "cloud-gemini/kore"] }
    ]
  },
  "limits": {
    "buildsPerPersonPerHour": 20,
    "buildsAtOnce": 4,
    "tokensPerPersonPerHour": 30,
    "toolCallsPerPersonPerHour": 600,
  },
}
```

Each install needs at least one cloud voice for its language. Omit `narration` to offer all supported cloud voices for that language. Refer to [Voices and providers](OPERATING.md#voices-and-providers).

Each value of `limits` is a whole number of 1 or more, and each is necessary. A build or retry over `buildsPerPersonPerHour` is refused with the time to push a new commit. When `buildsAtOnce` builds run, a new build waits for a free one. A write token of `remote` or an MCP tool call over its limit gets HTTP 429 with the time to try again. Refer to [Limits](OPERATING.md#limits).

The Wrangler config comes with each release of the package. `npx aula-cloud wrangler` adds the settings to it and writes `.aula-cloud/wrangler.jsonc`, which `npx wrangler deploy` reads. An upgrade is a new version of the package.

The first deploy makes the R2 bucket, the D1 database and its tables, the KV namespaces and the two custom domains. Nobody makes them by hand.

### Deploy from CI

Keep the install in a GitHub repository, with `CLOUDFLARE_ACCOUNT_ID` and `CLOUDFLARE_API_TOKEN` as its secrets. The workflow of the example deploys each push to `main`. Then an upgrade is one merge: the dependency bot of the company (Dependabot or Renovate) opens a pull request for each release of `@beff/aula-cloud`.

## Use it

### Sign in

Open the URL of the app. The app sends you to the sign-in page of your company, and then back. **Sign out** ends the session in the app and at the company's sign-in.

There are no separate roles: each person who signs in is a writer and can see each page and publish. Every page, video link and file of a site on the media origin needs a sign-in. A page with no session goes to the sign-in page, and a media file with no session gets 403. The player files are public: they are the files of the published CLI.

### Add the connector in Claude

In Claude, add a custom connector with the URL of the app and `/mcp` after it, for example `https://videos.acme.com/mcp`. In Claude Code:

```bash
claude mcp add --transport http aula-cloud https://videos.acme.com/mcp
```

The first time, the app asks you to allow Claude, then sends you to the sign-in page of your company. The connection then lasts 30 days. If your company removes your access, it stops within one hour.

Then ask Claude for a video. Claude shows a card for each video with its title, its project and the name of its draft (or `published`), the video and its link:

| Part                      | Does                                                                                                                                                                              |
| ------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Play**                  | Shows **Loading…** while the build of the link runs, **Error** when it failed, and plays the video when it is ready. Then click the play button of the player to start the sound. |
| **Open in the app** | Plays the video in a new browser tab.                                                                                                                                             |

The card plays prepared audio. The agent publishes with the MCP tool `publish`.

### See and publish the videos

The web app shows each project's videos and drafts. Git words stay in the MCP tools. The web app says **Project** and **Draft**.

| Page                     | Shows                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| ------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The front page           | Each project as one card: its name, then its published videos by series, with the thumbnail of each video. A dashed **New project** card at the end of the list creates a project from its **Name** and its **ID**. The tab is **Projects**. With Code mode on, the front page also has **Builds** and **Deployments**. A project is one video, one series or a library of series.                                                                                                                                                                                                                                              |
| A project                | Its published videos, by series. The tabs are **Videos**, **Drafts** and **History**. With Code mode on, the tabs also have **Code**, **Builds** and **Deployments**.                                                                                                                                                                                                                                                                                 |
| The builds               | Every build pipeline of every project, newest first, in a plain table: state, project, draft, commit and time. Each row opens its pipeline page. This page shows only with Code mode on. A commit has a list of builds; its links are of the newest that passed. **Retry** on the pipeline page or the commit page starts a new pipeline of the same kind and input. It is disabled while the newest pipeline of that input is not ended.                                  |
| The deployments          | Every publish pipeline (the build pipeline of main), newest first, in the same table. Each row opens its pipeline page. This page shows only with Code mode on.                                                                                                                                                                                                                                                                                                     |
| The drafts of a project  | One table of every draft, newest first. The columns are **Draft** and **Updated**. With Code mode on, the table also has the column **Id** (the branch). A state dot sits before the name. A row opens the draft page.                                                                                                                                                                                                                                                                                 |
| A draft                  | Its name with **Close** and **Publish** (the version title is the draft name), then its author and time. Two tabs: **Changes**, the default (what it changes in each video), and **Videos** (`?view=videos`: each video of the newest passed build with its thumbnail, its length and its chapters). When the newest build failed or runs, a banner links to its build page and Publish is disabled. **Rename draft** in the menu of the top bar changes its name. **Close** ends the draft. With Code mode on, the page also shows the ids, the head commit, the errors of a failed build, the code diff against main and the commits that Publish squashes. |
| The history of a project | The **History** tab: each version, newest first, with its title, who published it and what it changed. A version opens its page.                                                                                                                                                                                                                                                                                                                         |
| A version                | In this order: its number, title, who published it and when; the links of its videos; its draft and the commits that it squashed; what it changed in each video. With Code mode on, the page also shows its aula version, its commits and the code diff against the version before it.                                                                                                                                                               |
| The history of a draft   | Each change, newest first: its message, author and time. A row opens the page of that change.                                                                                                                                                                                                                                                                                                                                                             |
| A change                 | Its message and the **Open video** button. With Code mode on, the page also shows the pipelines of the commit newest first with **Retry**, and the code diff against its parent.                                                                                                                                                                                                                                                                           |
| A pipeline                    | The name of its draft or the number of its version, its state, the failed step, the errors, the video links and **Retry**. With Code mode on, the page also shows the ids, the times and the steps. A new pipeline writes only the objects that R2 is missing; the links of the commit change only when it passes.                                                                                                                                                                                                                                                                                 |

Every page has the same top bar, in one line on each width: aula's mark as the home button (the list of the projects), a name with its icon, one options button and the avatar. On the page of a video, the name is the name of the video. On every other page of a project, it is the name of the project. The options button opens the link of the project, the actions of the page and the other projects. On the page of a video, it also has the video. For a video of a draft, it has the link of the draft too. Below 640 px it opens a bottom sheet. The avatar opens the profile menu: the name and the email, **Code mode**, **About** and **Sign out**. **About** shows the version and the commit of aula-cloud, and **Copy** copies them for a bug report. The tabs of a project show only on its pages (Videos, Drafts, History, Code, Builds and Deployments). A video link is a page of the app with the same top bar, and the video in a frame of the media origin. On that page the bar fills the window, like the player. The address bar keeps the link of the app.

**Code mode** is off by default. With it off, a person sees the projects, the videos and the drafts. The **Code** tab, the **Builds** and **Deployments** tabs, the build state of a draft, the code diffs and the ids (the branch, the commit and the pipeline) stay hidden. With it on, those parts show. The setting belongs to the person and stays on each device and after a sign-out. Code mode hides the code; it does not protect it: a person who opens the URL of the Code tab directly still sees it (ADR 25).

**Publish** works when the check of the draft passed. It makes a new version: one commit on `main` with the title, the draft and who published it. If `main` moved, merge it into the draft, push and review the new diff before you publish. If Publish cannot publish, the page shows why. The published link of a video does not change: after a publish it plays the new video. **Close** ends a draft with no publish. A new push to a published or closed draft opens it again.

Nothing is deleted: each version, each draft and each old commit stays, so an old link to a commit still plays. A draft is a branch with a name: the branch is its id, and the name comes from the subject of its first commit (**Rename draft** on the draft page changes it). A branch stays taken. Name a branch with your name, what it changes and the date, for example `lucas-video-01-edit-1219`.

A project has a name and an ID. The person chooses both in **New project**, where the ID follows the name until the person edits it. The pages show the name, and with Code mode on, the project page and its card also show the ID. The git URL, the links and `aula.json` have the ID, and it never changes. The MCP tool `remote` also makes a project: its argument `name` gives the name, and with no name, the name is the ID.

The menu of a project, on its card of the front page and next to the name on its page, has **Rename** and **Archive**. **Rename** changes only the name: each link stays the same. **Archive** asks for the name of the project, then hides the project and closes it: its pages and video links give 404, and `remote`, push, publish and a new project of that ID are refused. Its git repository and its sites stay, and the operator can restore it or delete it for good, as [OPERATING.md](OPERATING.md#archive-a-repository) says.

A contributor to aula-cloud reads [AGENTS.md](AGENTS.md).
