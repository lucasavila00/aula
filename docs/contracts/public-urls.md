# Contract: aula-cloud public URLs

People share some links of aula-cloud, and other programs keep some of its paths. These URLs keep working after v1. Each other URL in this document can change in a release.

## The URLs that keep working

`P` stands for `<org>/projects/<address>`, and `<org>` for `<app>/<org address>` ([the terms](#terms)).

| URL | Who keeps it |
| --- | --- |
| `<org>/v/<link id>`, `<org>/embed/<link id>` | People, and the pages of other sites: the link of a [published video](#video-links) and [its player in a page](#the-player-in-a-page-of-another-site) |
| `P/revisions/<revision>/videos/<video>/<branch>` | People: the link of the [video of a draft](#app-pages) |
| `P/history/<version>/videos/<video>` | People: the link of the [video of a version](#app-pages) |
| `P` | People: the link of a [project](#app-pages) |
| `P/drafts/<branch>` | People: the link of a [draft](#app-pages) |
| `<org>/git/<address>.git` | Each clone of a project |
| `<app>/mcp` | Each MCP client |
| `<app>/.well-known/oauth-protected-resource/mcp`, `<app>/.well-known/oauth-authorization-server`, `<app>/authorize`, `<app>/token`, `<app>/register` | Each MCP client, which can keep the addresses that it read |
| `<app>/callback` | The identity provider, where the operator registered it |
| `<app>/aula-cdn/<key>` | Each site that `aula build` made with `cloud`, on any web server ([ADR 38](../adr/38-asset-host.md#with-aula-cloud-the-files-come-from-the-install)) |
| `<org>/speech/<token>/voices`, `<org>/speech/<token>/speech` | The person with a [narration URL](speech-server.md#aula-cloud-is-a-speech-server), for one hour |
| `<app>/health` | The probes of the operator |

## Terms

| Term             | Meaning                                                                                                    | Example                                       |
| ---------------- | ---------------------------------------------------------------------------------------------------------- | --------------------------------------------- |
| `<app>`          | The origin of the web app: `appUrl` of the config.                                            | `https://videos.example.com`                  |
| `<org address>` | An address of an organization ([Addresses](#addresses)). | `acme` |
| `<org>`        | The URL of an organization: `<app>/<org address>`.                                                               | `https://videos.example.com/acme`             |
| `<address>`      | An address of a project ([Addresses](#addresses)).                                                         | `finance`                                     |
| `<commit>`       | A commit id: 40 lowercase hexadecimal characters.                                                          | `3f2a…`                                       |
| `<video>`        | The `localId` of a video in one build (`SiteVideo.id`, [`aula-contract`](../../crates/aula-contract/src/lib.rs)). It is always in a URL with a revision, a version or a site. | `first-week`                                  |
| `<revision>`     | The number of a [revision](stored-data.md#revisions) of a draft: 1 is the first.                          | `2`                                           |
| `<site>`         | The hash of the site file of a build (`docs/contracts/stored-data.md`).                                    | `5d1c…`                                       |
| `<path>`         | A path in a site, from its root.                                                                           | `first-week/`                                 |
| `<link id>`      | The `linkId` of a video, from `aula.json` ([ADR 82](../adr/82-only-the-link-id-is-a-stable-reference.md)).                            | `3q2-7wAAECk0NTY3ODkxMg`                      |
| `<aula version>` | The version of the aula of a video.                                                                        | `0.46.0`                                      |
| `<key>`          | The key of a CDN file (`docs/contracts/cdn.md`).                                                           | `aula-ost/stems/major-125-pad-0-4c1e09ab.wav` |
| `<token>`        | A signed token that the MCP tool `watch` makes for one site. It works while the MCP client is signed in.   |                                               |

## Addresses

A project has one or more addresses. One is the main address: aula-cloud writes its links with it. A person changes it in the tab **Settings** of the project.

| Rule | Value |
| --- | --- |
| Characters | 1 to 63 lowercase letters, digits, `-` and `_`. The first character is a letter or a digit. The name of the project can have capitals. |
| Another text | The web app and the MCP tool `remote` refuse it. When only its capitals are wrong, the error gives the correct address. |
| One project | In an organization, an address opens one project forever, also when the project is archived. No other project of the organization can take it. Two organizations can each have a project with the same address. |
| A page with another address of the project | It redirects to the same page at the main address, with the rest of the path and the query. |
| Git and the MCP tools | They take each address, with no redirect. Their answers have the main address. |

For example, the main address of a project changes from `finance` to `money`. Then `<org>/projects/finance/history` redirects to `<org>/projects/money/history`. The link of a published video has no address of a project, so it does not change.

An organization has addresses too, with the same rules. The owner changes the main one on the page `<org>/settings`. No other organization can take an old address. Each page redirects to the main address, also the page of a [public link](#video-links). The embeds, git and the MCP tools take each address, with no redirect.

## App pages

A person signs in to open these links. [Some of the pages](#with-no-sign-in) also open with no sign-in. In this table, `P` stands for `<org>/projects/<address>`. Only [some of the pages](#the-urls-that-keep-working) keep their path. Replace each parameter with its URL-encoded value. Keep the slashes between parts of a draft name such as `maria/two-columns`.

| Path                                                                      | Page                                                                      |
| ------------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| `<app>/`                                                                  | Home: the organizations of the person. With no sign-in: what aula-cloud is and **Sign in**. |
| `<org>`                                                                 | The projects of the organization. With no sign-in: the [listed projects](../adr/25-cloud-visibility.md#with-no-sign-in), or what aula-cloud is and **Sign in**. |
| `P`                                                                       | A project                                                                 |
| `P/drafts`, `P/drafts/<branch>`                                           | Drafts and one draft                                                      |
| `P/issues` | The issues of the videos: the open ones, or the closed ones. |
| `P/changes/<link id>/<branch>`                                            | Video changes in a draft                                                  |
| `P/commits/<branch>`, `P/commits/<branch>/<commit>`                       | Branch history, and one commit of it with its whole hash. A commit that the history does not have gets `404`. `main` is a branch too |
| `P/revisions/<revision>/videos/<video>/<branch>`                         | A video of a revision of a draft                                          |
| `P/history`, `P/history/<version>`, `P/history/<version>/changes/<link id>` | Published versions, one version and its changes to a video                |
| `P/history/<version>/videos/<video>`                                      | A video of a version                                                      |
| `P/downloads`                                                             | The MP4 files that people asked for. |
| `P/downloads/<download>`                                                  | One MP4 file. An agent gives [a link with no sign-in](#the-link-of-an-mp4-file). |
| `P/settings`                                                              | The name, the address and the visibility of a project, and its archive. Only for a [writer](../adr/65-the-roles-in-an-organization.md): a reader gets `403`. An archived project has no such page |
| `P/tree`, `P/tree/<ref>/<path>`, `P/blob/<ref>/<path>`                    | Source tree, folder and file. Omit the folder path for the root of a ref. |
| `<org>/drafts` | The open drafts of all the projects that are not archived. |
| `<org>/issues` | The open issues of the same projects. |
| `<org>/activity`                                                               | The actions in all projects: those of the person, or those of all.        |
| `<org>/narration` | What is left of the plan of the person, the cost of the last 30 days, and each sentence of a voice. An organization admin sees those of all the people. Another person sees only their own ones. |
| `<org>/people`                                                                 | Each member of the organization, and their role. Only for an organization admin: another member gets `403`. |
| `<org>/people/known-emails?q=<text>` | The emails that the dialog **Add person** suggests, as JSON. Only for an organization admin. |
| `<org>/settings` | For the owner: the name and the address of the organization, and its transfer. For an admin and the owner: [the role of everyone who signs in](../adr/65-the-roles-in-an-organization.md#everyone-who-signs-in-joins), when the install permits it. For each member but the owner: to leave. |
| `<org>/runs`, `P/runs`                                                         | The runs of all projects or of one project: the queue, then those that ended. |
| `P/runs/<run>`                                          | One run of a build or of a download                                       |
| `<app>/-/settings` | The settings of the person who is signed in: the language of the web app and of the controls of the player, the appearance and code mode. Nobody else sees them |
| `<app>/-/install-admin-panel`, `<app>/-/install-admin-panel/organizations`, `<app>/-/install-admin-panel/people`, `<app>/-/install-admin-panel/activity` | The Install Admin Panel: the settings of the install, its organizations, its people, and what the install admins did. Only for an [install admin](../adr/65-the-roles-in-an-organization.md#an-install-admin): another person gets `403`. |

For example, `https://videos.example.com/acme/projects/finance/drafts/maria/two-columns` opens a draft. A signed-in person who is not a member of the organization gets the `404` page.

### The query of a page

The query says which items of the page show ([ADR 48](../adr/48-each-state-has-one-place.md)). A name that is absent has its default value.

| Name | Value |
| --- | --- |
| `q` | The text of the search. Only the items that match it show. |
| `view` | One value of the filter. |
| `cursor` | A page of the list: the `previousCursor` or the `nextCursor` that the server gave ([ADR 52](../adr/52-a-long-list-is-in-pages.md)). Absent: the first page. |
| `tab` | The open tab. |

| Page | Query | The values of the filter and of the tab, the default first |
| --- | --- | --- |
| `<org>` | `q`, `view` | `active`, `archived` |
| `<org>`, with no sign-in | `cursor` | |
| `<org>/drafts`, `P/history` | `q` | |
| `P/drafts` | `q`, `view` | `open`, `published`, `closed` |
| `P/drafts/<branch>` | `tab`, `commentsQ`, `commentsView` | `tab`: `changes`, `videos`, `revisions`, `comments`, `issues`, `commits`, `runs`. `commentsView`: `open`, `closed`. A published draft has one list of comments, and does not use it. |
| `P/history/<version>` | `tab` | `changes`, `videos`, `commits`, `runs` |
| `<org>/issues` | `q`, `cursor` | |
| `P/issues` | `q`, `view`, `cursor` | `open`, `closed` |
| A published video, or a video of a version | `q`, `view`, `cursor`, for its issues | `open`, `closed` |
| A video of a draft | `commentsQ`, `commentsView`, for the comments on this video | `open`, `closed`. A published draft does not use it. |
| `<org>/activity` | `q`, `view`, `cursor` | `mine`, `all` |
| `<org>/narration` | `q`, `person`, `cursor` | `person`: all the people, or the [id](stored-data.md#people) of one |
| `<org>/people`, `<org>/runs`, `P/runs`, `<app>/-/install-admin-panel/organizations`, `<app>/-/install-admin-panel/people` | `q`, `cursor` | |
| `P/runs/<run>` | `group`, `cursor` | `group`: no open group of warnings, or the number of one |
| `P/downloads` | `download`, `q`, `cursor` | `download`: all, or the number of one [download](stored-data.md#downloads) |
| `P/commits/<branch>`, `<app>/-/install-admin-panel/activity` | `cursor` | |

- A filter value that does not exist gets `400`. A `cursor` that is not of the list redirects to the same URL without it.
- The query gives no right. A person who is not an organization admin gets the active projects with `view=archived`, and their own sentences with the `person` of another. A stranger gets the video and not its issues.
- A tab that the page does not have shows the tab **Changes**: `tab=commits` and `tab=runs` with code mode off, and the tabs of a draft on the page of a version.

For example, `<org>/activity?view=all&q=publish` has the actions of all the people that match "publish".

### The parent of a page

Each page has one parent, which its path names. The top bar has a link to each level above the page, and the arrow opens the nearest one. It is always the same page, from wherever the person came.

| Page | Parent |
| --- | --- |
| A project | `<org>` |
| A published video | Its project |
| A draft, a version, a run | Its tab of the project |
| A video of a draft or of a version, and the changes of one video | The draft or the version |
| A commit, and the history of a branch | The draft. For `main`, the tab **History** |

A playlist has no page. It is a group of videos on the page of its project.

### With no sign-in

`<app>/` and `<org>` open for anyone. In a [listed project](../adr/25-cloud-visibility.md#visibility), `P` needs no sign-in too. A person with no sign-in sees only the published videos there.

## Video links

A published video has one link, `<org>/v/<link id>`. It is the same for each visibility of the project, and it opens the current published `main`.

| URL                 | What it opens                                                        |
| ------------------- | -------------------------------------------------------------------- |
| `<org>/v/<link id>`     | The page of a published video                                        |
| `<org>/embed/<link id>` | The player of the same video, for a page of another site             |

`<link id>` is the `linkId` of the video in `aula.json`: 22 characters of base64url, which are 128 random bits. [ADR 66](../adr/66-the-link-of-a-video-is-in-aula-json.md) has the reasons.

| Rule | Value |
| --- | --- |
| Another `localId`, title or folder of the video | The link stays the same. |
| Another `linkId` | The new link opens the video. The old link opens nothing. |
| The published version does not have the video | The link opens nothing. |
| One project | The first project of an organization with a build that passed owns the `linkId`s of its videos, also when nobody publishes it. The build of another project of the organization with one of them fails. A publish of the project deletes each `linkId` that is not in the new version and not in the newest build that passed of an open draft: the next project with a build that passed then owns it. Two organizations can each have a video with the same `linkId`: the two links are different. |

The link of a video of a [revision](stored-data.md#revisions) or of a version is a [page of the app](#app-pages). It always opens the same videos, also after a new revision or a new version.

### Who can open what

A project is private, unlisted or public ([ADR 25](../adr/25-cloud-visibility.md#visibility)). In this table, `P` stands for `<org>/projects/<address>`.

| Link | A member of the organization | No sign-in, private | No sign-in, unlisted | No sign-in, public |
| --- | --- | --- | --- | --- |
| `<org>/v/<link id>` | The page of the app: the player, the issues, and the project in the top bar | The sign-in | The title, the description and the player. Nothing of the project or of another video. | The same, with the project and [the playlist of the video](build-play.md#the-playlist-of-a-video). A search engine can find it. |
| `<org>/embed/<link id>` | The same as with no sign-in | `404` | The player | The player |
| `P` | The page of the app | The sign-in | The sign-in | The published videos |
| Each other page of a project | The page of the app | The sign-in | The sign-in | The sign-in |

- With no sign-in, a link that does not exist gives the same sign-in as a private one. The answer does not say which it is.
- For a member, a link that does not exist gives the `404` page. A link of an archived project gives it too, when the person [cannot read the project](../adr/25-cloud-visibility.md#who-reads-an-archived-project).
- With no sign-in, a link opens nothing when the project is archived, or when the published version does not have the video. The answer is then the same as for a private project.

### The player in a page of another site

`<org>/embed/<link id>` is the [lite player](build-play.md#what-the-player-needs-of-its-page) with the video of the link id, for an `<iframe>` in a page of another site. It fills the frame, and has no write button. Its aula button opens `<org>/v/<link id>`, the page of the full video, in a new tab. The page is of the version that is published when it loads. **Share** gives the code:

```html
<iframe src="https://videos.example.com/acme/embed/3q2-7wAAECk0NTY3ODkxMg" title="Bonds" loading="lazy" style="width:100%;aspect-ratio:16/9;border:0;background:#111" allow="autoplay *; fullscreen *" allowfullscreen></iframe>
```

The dark background shows before the page loads. The page has the picture of the video in its HTML, so the picture shows before the player starts.

| Header of the page | Value | Why |
| --- | --- | --- |
| `Content-Security-Policy` | `sandbox allow-scripts allow-popups allow-popups-to-escape-sandbox; frame-ancestors *` | The origin of the page is opaque, also when a person opens the URL directly: it has no cookie and no storage. Each site can show it. The link to the page of the full video opens in a new window. |
| `Cross-Origin-Resource-Policy` | `cross-origin` | A site with cross-origin isolation can show it. |
| `Cache-Control` | `private, no-store` | A new version has another page. |
| `X-Robots-Tag` | `noindex` | |

The `*` of each `allow` is necessary: with no `*`, a permission is only for the origin of the URL, and the page has another one. A link id that opens nothing gives `404`: a sign-in does not work in a frame of another site.

### The chapter of the player

The page of another site can choose the chapter of the video: when the player loads, and later with no reload. This API is stable: after v1, its names and their meaning do not change.

| Name | Value | The chapter |
| --- | --- | --- |
| `chapter` | The id of a chapter, for example `loans` | The chapter with this id. It stays correct when a new version of the video adds, removes or moves other chapters. |
| `chapterNumber` | A whole number, for example `3` | The chapter with this number. The first chapter is 1, and the intro is 0. |

| When | How | What occurs |
| --- | --- | --- |
| The player loads | The query of the URL: `<org>/embed/<link id>?chapter=loans` or `?chapterNumber=3` | The video starts at the chapter, paused. The first screen is the picture of the video. |
| The player is on the page | A message to the window of the frame, after the `load` event of the `<iframe>` | The video moves to the start of the chapter. It does not start and does not stop. |

The message is a JavaScript object, and its target origin is `*`: the origin of the embed page is opaque.

```js
frame.contentWindow.postMessage({ type: "aula-chapter", chapter: "loans" }, "*");
frame.contentWindow.postMessage({ type: "aula-chapter", chapterNumber: 3 }, "*");
```

- With `chapter` and `chapterNumber` together, the player reads only `chapter`.
- A chapter that the video does not have changes nothing: at load, the video starts at its beginning. A number that is not whole, or that is text in a message, is such a chapter too.
- The id of the intro is `intro`. No other chapter can have this id.
- A message before the `load` event can be lost. The last message wins, also over the query.
- The player accepts the message only from the window that shows the frame. The message has no secret: it only moves the video.
- The API has no paragraph and no time ([ADR 57](../adr/57-a-link-has-a-paragraph-not-a-time.md)): a time is different for each narrator.
- Each video plays with the player of the aula that built it. A video of an aula older than this API ignores the query and the message. To use the API, publish a version that a newer aula built.

### The place in a link: `?at=`

A link from one page of the app to a video, published or of a commit, can have the place where the video starts. It is only for the navigation in the app, not for a person to share ([ADR 57](../adr/57-a-link-has-a-paragraph-not-a-time.md)). A page of another site uses [the chapter of the player](#the-chapter-of-the-player).

| Query | Where the video starts, paused |
| --- | --- |
| `?at=<chapter>.<number>` | At this paragraph |
| `?at=<chapter>` | At the start of this chapter |

`<chapter>` is the id of a chapter, and `<number>` is the number of a paragraph in it. The first paragraph is 1. For example, `<org>/v/3q2-7wAAECk0NTY3ODkxMg?at=loans.2` starts at the second paragraph of the chapter `loans`.

- The page gives the place to the frame of the player and removes `at` from the address bar at once. A reload starts the video at its start.
- A video that does not have the place starts at its start.

## Sites

The web app embeds the page of a video in a frame. A member of the organization can also open these URLs directly: the cookie of the sign-in opens them.

The access of a signed-in person stops when the person signs out in that browser, or loses the access at the identity provider. The access to a site of an archived project also stops when the person [cannot read the project](../adr/25-cloud-visibility.md#who-reads-an-archived-project). A request gets `503` when the provider is down.

| URL                                       | What it gives                                                                                         | Who can open it                     |
| ----------------------------------------- | ----------------------------------------------------------------------------------------------------- | ----------------------------------- |
| `<org>/s/<site>/<video>/`, and `article/` and `slides/` in it | The page of the video, with the full player. The server writes it.             | A member of the organization.              |
| `<org>/s/<site>/<video>/start.json` | [The start of the player](build-play.md#the-start-of-the-player) with this video. | A member of the organization. |
| `<org>/s/<site>/<video>/<name>`      | A [file](build-play.md#the-files-of-a-build) of this video.                                                   | A member of the organization.              |
| `<org>/card/<token>/s/<site>/<video>/<name>` | The same files for the card of `watch`, with no page. No cookie is sent or needed.               | Anyone with the token, while the MCP client is signed in. |
| `<org>/v/<link id>/<site>/<path>`        | The page and the files of the video of the link, for the pages `<org>/v/<link id>` and `<org>/embed/<link id>`. | Anyone with the link.             |

`<name>` can also be the picture of the video. A page with a list of videos shows the picture from `<org>/s/` for a member, and from `<org>/v/` for anyone.

A card token is valid only for the site that it names. Each answer of the card route has `Access-Control-Allow-Origin: *`, because the frame of the card has an opaque origin.

### The headers of a file of a build

A build gives only the files of `aula build-cloud` ([ADR 25](../adr/25-cloud-visibility.md#one-origin)). Each answer at a path of a site has these headers, an error too:

| Header | Value |
| --- | --- |
| `Content-Type` | The fixed type of the extension of the file. A file with no extension has `application/octet-stream`. |
| `X-Content-Type-Options` | `nosniff` |
| `Content-Security-Policy` | `sandbox; default-src 'none'` |

The page of a video is not a file of a build. It has `Content-Security-Policy: frame-ancestors 'self'`.

### The `Cache-Control` of each answer

Each answer of aula-cloud has one of three values. The answer must have the status `200`, `206` or `304`, and a file that never changes, to get one of the first two. Such a file has a hash in its name, or is [a file of aula's CDN](cdn.md). [ADR 44](../adr/44-each-name-has-a-hash.md#who-can-keep-an-answer-of-aula-cloud) has the reason.

| Path | `Cache-Control` |
| --- | --- |
| `<app>/app/…`, `<app>/aula-cdn/…`, `<app>/aula-npm/…`, `<org>/v/<link id>/<site>/…` | `public, max-age=31536000, immutable` |
| `<org>/s/<site>/…`, `<org>/card/<token>/s/<site>/…` | `private, max-age=31536000, immutable` |
| Each other path, each page and each error | `private, no-store` |

### What a link id opens

A link id opens only these paths of a site. The site is the one of a published version that has the video. A file of another video gives `404`, as each other path does. A file has `Access-Control-Allow-Origin: *`, because the player of [`<org>/embed/<link id>`](#the-player-in-a-page-of-another-site) has an opaque origin. The answer to `OPTIONS` allows the header `range`, and is the same for each link id. Each answer has `X-Robots-Tag: noindex`.

| Path | What it gives |
| --- | --- |
| `<video>/`, `<video>/article/`, `<video>/slides/` | The page of the video |
| `<video>/start.json` | [The start of the player](build-play.md#the-start-of-the-player) with this video |
| `<name>` | The times, the saved scenes with their pictures, the clips, the sounds and the thumbnail of this video |

## The link of an MP4 file

An agent gets `<org>/download/<token>` from the MCP tool `download`, and gives it to the person in the chat. The link downloads one MP4 file, with no sign-in.

| Rule | Value |
| --- | --- |
| Who gets a link | An agent of a person who can read the project |
| Who can open it | Anyone with the link |
| How long it works | 15 minutes. The time counts at the start of the request: a download that runs continues. |
| The answer | The bytes, with the name `<video>.mp4`. `Range` works. |
| After its end, or when the file is expired | `410`, and one sentence that says to ask for a new link in the chat |
| A token that aula-cloud did not sign | `404` |

- The token has the number of the download and the end of the link, and is signed. It opens nothing else. The token of a card opens no MP4 file.
- The tool gives a new link at each call with the number of the download. It makes no new file.
- The link does not say who opens it, so the activity has no row for its downloads.

## Files for anyone

| URL                                                 | What it gives                              | Headers                          |
| --------------------------------------------------- | ------------------------------------------ | -------------------------------- |
| `<app>/aula-npm/<aula version>/<path>`              | A file of the player of this aula version. | `Access-Control-Allow-Origin: *` |
| `<app>/aula-cdn/<key>`                              | A CDN file (`docs/contracts/cdn.md`).      | `Access-Control-Allow-Origin: *` |

## Endpoints

| URL                                                                                                | What it is                                                                                   |
| -------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| `<org>/git/<address>.git`                                                                          | The git remote of a project (`docs/contracts/git.md`).                                       |
| `<app>/.well-known/oauth-protected-resource/mcp`                                                   | OAuth protected resource metadata for MCP clients.                                           |
| `<app>/mcp`                                                                                        | The MCP server. Its tools are not a contract: a tool can be removed when a better one comes. |
| `<app>/.well-known/oauth-authorization-server`, `<app>/authorize`, `<app>/token`, `<app>/register` | The OAuth server of the MCP clients.                                                         |
| `<app>/login`, `<app>/callback`                                                                    | The sign-in of the web app.                                                                  |
| `<app>/health`, with any `Host` header                                                                         | For probes, with no sign-in: 200 if the server can read its database, 503 if it cannot.      |
