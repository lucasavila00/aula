# ADR 25: Private and public projects, and a separate media origin

Signing in to an install gives a person access to all its projects. A new project is private: each link of it requires sign-in. An admin can make it [public](#a-public-project). Code mode changes which controls the app shows. It grants no permissions: the [level of the person](65-two-access-levels.md) does.

## Two origins

The app origin serves the web app, Git, MCP and video links. A video link opens an app page with a frame on the media origin. Repository JavaScript runs in that frame. Separating the origins keeps it outside the app's cookie and DOM while the address bar keeps the shareable app URL.

The [media access checks](../../crates/aula-cloud-server/src/grants.rs) for a signed-in person have two paths.

- The app issues a short-lived grant for one site. The media origin exchanges it once for a cookie scoped to that site and redirects to a URL without the grant. The cookie has no fixed end, so a page that stays open plays.
- A chat card cannot use that cookie. The `watch` tool supplies a signed path for one site. That path can be used repeatedly for one hour.

Each one is a key of a sign-in, and stops with it: [ADR 28](28-cloud-own-oauth-for-mcp.md#a-sign-in-and-its-keys) has the rule.

The [media origin](../../crates/aula-cloud-server/src/media.rs) serves player packages and CDN assets publicly. They contain no project content. The files of a site require authorization even when the caller knows the site id.

## With no sign-in

A person with no sign-in opens two pages: the home page `<app>/`, and the page of a [public video](#a-public-project). [`strangers.rs`](../../crates/aula-cloud-server/src/strangers.rs) has the list. The home page has a sentence about aula-cloud and **Sign in**. The server does not read the projects for it, so it is the same page for an empty install, for private projects and for public ones.

## A public project

**Visibility** of a project has two values. An [admin](65-two-access-levels.md) changes it in **⋯ → Settings**.

| Value | Who can watch |
| --- | --- |
| **Private** | Only people who sign in |
| **Public, unlisted** | Anyone with the link of a published video, with no sign-in. Nothing lists the videos. |

No MCP tool changes it: an agent cannot open data to anyone. The server asks its database with each request, so a change works at the next one.

### The key

The link of a public video is `<app>/v/<key>`. The key has 128 random bits, and each video of a project has its own. The key stays the same after a new version, a new address, and private and public again. A video with a new id has a new key.

A person with one key does not learn that another video exists. So the link has no address of the project, and the page has no link to the project or to a playlist. The links with an address always need a sign-in.

### What a key opens

| What | Limit |
| --- | --- |
| The page `<app>/v/<key>` | The title, the description and the player of the video in the published version |
| The files `<media>/v/<key>/<site id>/…` | The folder of the video, its sounds, its host data and the files of the player |

- `strangers.rs` decides it: `Server::opens` for the page and `Server::opens_file` for a file. What they do not name is closed.
- `aula build` writes a site list for each video, because the site list of the repository names all videos.
- The id of the site is in the URL of a file, so a person who watches during a publish continues in the same version. The id opens nothing with no key.
- An unknown key, a private project, an archived project and a video that is not in the published version get the same `404`.
- The page has no comment, thread, draft, commit or person. A request with a key writes nothing and starts no build.
- Each answer has `X-Robots-Tag: noindex`.

### Limits

- A person can send the link to other people. To close it, make the project private.
- A copy of a file can stay in a browser or in a CDN after a project is private again.

## Archive

Only an [admin](65-two-access-levels.md) in the web app can archive a project. The confirmation names the project so an agent cannot close it through MCP by mistake. Archiving hides it and blocks pushes and publication. Its Git history and [stored sites](46-cloud-server.md#a-file-never-changes) remain available for [restoration by the operator](../cloud/install.md#restore-an-archived-project).
