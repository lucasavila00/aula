# ADR 25: Private and public projects

Signing in to an install gives a person access to all its projects. A new project is private: each link of it requires sign-in. An admin can make it [public](#a-public-project). Code mode changes which controls the app shows. It grants no permissions: the [level of the person](65-two-access-levels.md) does.

## One origin

An install has one host name, `<app>`. It serves the web app, Git, MCP, the video links and the files of the videos. A video link opens a page of the web app, with the player in a frame.

The code of a video never runs in the browser: [a player of a host is prebuilt](64-a-player-is-dynamic-or-prebuilt.md). Two rules keep it so for each file of a build:

| Rule | How |
| --- | --- |
| A build gives only the known kinds of file | PNG, JPEG and SVG pictures, MP4, WebM, WAV and MP3 clips, JSON, and the files of `aula mix`. The server checks the name of each file when it [stores the site](../../crates/aula-cloud-git-build/src/sites.rs). A build with another file fails, and its error names the file. |
| No file of a build can run | Each answer at a path of a build has the fixed `Content-Type` of its kind, `X-Content-Type-Options: nosniff` and `Content-Security-Policy: sandbox; default-src 'none'`. So an SVG that a person opens alone runs nothing. |

The server writes the page of a video, with [the player of npm](../contracts/build-play.md#the-player-on-npm). A build gives no HTML.

The [access checks](../../crates/aula-cloud-bff/src/grants.rs) for a signed-in person have two paths:

- The frame of the web app sends the cookie of the sign-in, `aula-session`.
- A chat card cannot use a cookie. The `watch` tool supplies a signed path for one site. That path has no fixed end, so a card that stays open plays.

Each one is a key of a sign-in, and stops with it: [ADR 28](28-cloud-own-oauth-for-mcp.md#a-sign-in-and-its-keys) has the rule. With each request, the server also asks if the project of the site is archived. If it is, the key opens the site only while the person can [read the project](#who-reads-an-archived-project).

The [player packages](../../crates/aula-cloud-bff/src/players.rs) and the CDN assets are public. They contain no project content. The files of a site require authorization even when the caller knows the site id.

## With no sign-in

A person with no sign-in opens the home page `<app>/` and what a [public project](#a-public-project) opens. The home page is one of two:

| The install has | The home page |
| --- | --- |
| A [listed project](#what-a-listed-project-opens) with a published video | These projects, with their playlists and videos. A search engine can find the page. |
| No such project | A sentence about aula-cloud, and **Sign in**. It is the same page for an empty install, for private projects and for unlisted ones, and it has `X-Robots-Tag: noindex`. |

The list is [in pages](52-a-long-list-is-in-pages.md). The action that shows another page is the only one that needs no sign-in. It only reads, and with no project to show it gives the sign-in.

## A public project

**Visibility** of a project has three values. An [admin](65-two-access-levels.md) changes it in the tab **Settings** of the project.

| Value | Who can watch |
| --- | --- |
| **Private** | Only people who sign in |
| **Public, unlisted** | Anyone with the link of a published video, with no sign-in. Nothing lists the videos. |
| **Public, listed** | Anyone, with no sign-in. The home page, the page of the project and of each playlist list the published videos, and a search engine can find them. |

No MCP tool changes it: an agent cannot open data to anyone. The server asks its database with each request, so a change works at the next one.

### The link id

The link of a published video is `<app>/v/<link id>`, for each visibility and for each person. So a person shares the link before or after a change of the visibility, and it always works for those who can watch. [Who can open what](../contracts/public-urls.md#who-can-open-what) has the table.

The link id is the `linkId` of the video in its code: 128 random bits. [ADR 66](66-the-link-of-a-video-is-in-its-code.md) has its rules. The link stays the same after a new version, a new address, and private and public again.

In an unlisted project, a person with one link does not learn that another video exists. So the link has no address of the project, and the page has no link to the project or to a playlist. The links with an address need a sign-in.

A signed-in person gets the page of the app at the same link, with the comments and the project. A person with no sign-in at a link that opens nothing gets the sign-in, and then the page or the `404` page. The sign-in is the same for a private video and for a link that does not exist, so it does not say that a video exists.

### What a link id opens

This is what a link id opens with no sign-in:

| What | Limit |
| --- | --- |
| The page `<app>/v/<link id>` | The title, the description and the player of the video in the published version |
| The page `<app>/embed/<link id>` | The player of the same video, for a page of another site |
| The files `<app>/v/<link id>/<site id>/…` | The folder of the video, its page, its sounds and its host data |

- [`strangers.rs`](../../crates/aula-cloud-bff/src/strangers.rs) decides it: `Server::opens` for the two pages and `Server::opens_file` for a file. [The table of the routes](../../crates/aula-cloud-contract/src/routes.rs) says who can ask for each path: a new path is closed when its row says `Person`.
- A file opens only when the row of this video in `site_videos` has its path. The server opens no file of the video to decide.
- `aula build` writes a site list for each video, because the site list of the project names all videos.
- Each site can show the embed page, so [its header has a sandbox](../contracts/public-urls.md#the-player-in-a-page-of-another-site) with an opaque origin. A page of another site then gets no access to the cookies and the storage of the app.
- A page of any site can read the files of a link id, with `Access-Control-Allow-Origin: *`. A person with the link can read them too, so this opens no more.
- The id of the site is in the URL of a file, so a person who watches during a publish continues in the same version. The id opens nothing with no link id.
- An unknown link id, a private project, an archived project and a video that is not in the published version get the same answer: the sign-in at `<app>/v/<link id>`, and `404` for the embed page and for a file.
- The page with no sign-in has no comment, thread, draft, commit or person. A request with a link id writes nothing and starts no build.
- Each page and file that a link id opens has `X-Robots-Tag: noindex`. Only the page `<app>/v/<link id>` of a listed project does not.

### What a listed project opens

| What | Limit |
| --- | --- |
| The page `<app>/projects/<address>` | The name of the project, and its playlists with the picture, the title, the description and the length of each published video |
| The page `<app>/projects/<address>/playlists/<playlist>` | The same for one playlist |
| The page `<app>/v/<link id>` | Also the playlist of the video, and the next video |
| The pictures `<app>/stills/<address>/…` | Those of the published version |

- `Server::listed` decides it. A person with no sign-in gets pages with their own data types, which have no draft, comment, commit, build, activity or person. A signed-in person gets the pages of the app.
- An old address of a listed project goes to its main address.
- For a project that is private, unlisted or archived, or does not exist, these pages give the same sign-in.
- The title and the description of a page are in its HTML, for a search engine.

### Limits

- A person can send the link to other people. To close it, make the project private.
- From listed to unlisted or private, the pages close at the next request. A search engine can show an old result for some time.
- A copy of a file can stay in a browser or in a CDN after a project is private again.

## Archive

Only an [admin](65-two-access-levels.md) can archive a project, in its tab **Settings** of the web app. The confirmation names the project so an agent cannot close it through MCP by mistake. Archiving hides it and closes it: nobody changes it, and an admin does not either. Its Git history and [stored sites](46-cloud-server.md#a-file-never-changes) remain available for [restoration by the operator](../cloud/install.md#restore-an-archived-project).

### Who reads an archived project

| Who | In the web app | In a chat, through MCP |
| --- | --- | --- |
| An admin, with **Show archived projects** on in the profile menu | Its pages and its videos | It is in `list`, after the other projects, and `show`, `comments`, `threads`, `errors` and `warnings` read it |
| An admin, with it off | Nothing | The same: the setting is only for the web app |
| A person with the level `write` | Nothing | Nothing |
| A person with no sign-in | Nothing, as for a project that does not exist | – |

The setting is off at first, and the app keeps it for each person. In a chat, a person asks for a project by its name, so no list becomes longer for them.

- Each page has the mark **Archived**, and no control that changes the project. There is no tab **Settings**.
- Each write is refused: a push, a publish, a retry, a comment, a thread and a change of a name or a setting. A clone is refused too, because it is the start of a push.
- An action of the web app and an MCP tool give a person who reads the project the reason: it is archived. Each other person gets the answer of an address with no project. Git does the same: with no valid token, each address gets [one answer](../contracts/git.md#a-push), also one with no project. Only the MCP tool `remote`, which makes a project, says that the address is taken.
- The level is read with each request. A person who is not an admin any more reads nothing at the next one, also in a page and in a card that are open.

A read for a person takes a `Reader`, and only the person makes it. A write takes an `Unarchived` project, so a write to an archived project does not compile. [`projects.rs`](../../crates/aula-cloud-bff/src/projects.rs) has the two.
