# ADR 25: Private and public projects, and a separate media origin

Signing in to an install gives a person access to all its projects. A project is private: each link of it requires sign-in. An admin can make it [public](#a-public-project). Code mode changes which controls the app shows. It grants no permissions: the [level of the person](65-two-access-levels.md) does.

## Two origins

The app origin serves the web app, Git, MCP and video links. A video link opens an app page with a frame on the media origin. Repository JavaScript runs in that frame. Separating the origins keeps it outside the app's cookie and DOM while the address bar keeps the shareable app URL.

The [media access checks](../../crates/aula-cloud-server/src/grants.rs) of a private site have two paths.

- The app issues a short-lived grant for one site. The media origin exchanges it once for a cookie scoped to that site and redirects to a URL without the grant. The cookie has no fixed end, so a page that stays open plays.
- A chat card cannot use that cookie. The `watch` tool supplies a signed path for one site. That path can be used repeatedly for one hour.

Each one is a key of a sign-in, and stops with it: [ADR 28](28-cloud-own-oauth-for-mcp.md#a-sign-in-and-its-keys) has the rule.

The [media origin](../../crates/aula-cloud-server/src/media.rs) serves player packages and CDN assets publicly. They contain no project content. Private site files require authorization even when the caller knows the site id.

## A public project

A person with no sign-in, a *reader*, can watch the published videos of a public project. The setting is **Public**, in **⋯ → Settings** of the project. Only an [admin](65-two-access-levels.md) changes it, in the web app: an agent cannot open data to anyone through MCP. The server asks its database with each request, so a change works at the next one.

A reader can open these, and nothing else:

| What | Limit |
| --- | --- |
| The page of the project, of a playlist and of a video | Only the published version, at its link with no commit |
| A thumbnail | Only one that the published version names |
| The site of a version | Each published version, so that a person who watches continues during a publish |

- One function decides it: `Server::opens` of [`readers.rs`](../../crates/aula-cloud-server/src/readers.rs). What it does not name is closed.
- The data of these pages has no comment, no thread, no draft, no commit and no person.
- A reader can call no action. Their request writes nothing and starts no build.
- For all else, a reader gets the answer of a project that does not exist: the sign-in. So does a project that is private or archived.
- The media origin gives an open site with no key. It sets no cookie. A signed-in person still has the key of their sign-in there: only then has the player its comment button.

A copy of a file can stay in a browser or in a CDN after a project is private again.

## Archive

Only an [admin](65-two-access-levels.md) in the web app can archive a project. The confirmation names the project so an agent cannot close it through MCP by mistake. Archiving hides it and blocks pushes and publication. Its Git history and [stored sites](46-cloud-server.md#a-file-never-changes) remain available for [restoration by the operator](../cloud/install.md#restore-an-archived-project).
