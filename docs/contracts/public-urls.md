# Contract: aula-cloud public URLs

People share the links of aula-cloud, and pages embed them. Each URL in this document keeps working after v1.

## Terms

| Term | Meaning | Example |
| --- | --- | --- |
| `<app>` | The origin of the web app: the variable `APP_URL` of the install. | `https://videos.example.com` |
| `<media>` | The origin of the sites: the variable `MEDIA_URL` of the install. The code of a video runs only on this origin. | `https://media.example.com` |
| `<repository>` | The name of a repository (`docs/contracts/git.md`). | `finance` |
| `<commit>` | A commit id: 40 lowercase hexadecimal characters. | `3f2a…` |
| `<video>` | The id of a video (`BuildVideo.id`, `docs/contracts/build-play.md`). | `first-week` |
| `<seconds>` | A whole number of seconds from the start of a video. | `95` |
| `<site id>` | The id of the site of a build (`docs/contracts/stored-data.md`). | `k3j…` |
| `<path>` | A path in a site, from its root. | `first-week/` |
| `<hash>` | The hash of a narration cue: 64 lowercase hexadecimal characters. | `0a7f…` |
| `<npm id>` | The id of a player (`docs/contracts/build-play.md`). | `5e9a…` |
| `<key>` | The key of a CDN file (`docs/contracts/cdn.md`). | `aula-ost/stems/4c1e…/pad-0.wav` |
| `<token>` | A signed token that the MCP tool `watch` makes. It is valid for 1 hour. | |

## Video links

These are the links that people share. Each one opens a page of the web app that plays the video.

| URL | What it opens | Who can open it |
| --- | --- | --- |
| `<app>/r/<repository>/<video>/` | The video in the newest published version of the repository. | A person who is signed in. |
| `<app>/r/<repository>/@<commit>/<video>/` | The video in the build of `<commit>`. | A person who is signed in. |
| `<app>/r/<repository>/@<commit>/` | The site of the build of `<commit>`: its list of videos. | A person who is signed in. |
| Any URL above, with `?t=<seconds>` | The same page. The video starts at `<seconds>`. | A person who is signed in. |

## Sites

The web app frames these URLs. A person can also open them.

| URL | What it gives | Who can open it |
| --- | --- | --- |
| `<media>/s/<site id>/<path>` | A file of the user content of the site. A path that is empty or ends with `/` gives its `index.html`. | A person who is signed in. |
| `<media>/s/<site id>/aula-host.json` | The host data of the site (`HostData`, `docs/contracts/build-play.md`). | A person who is signed in. |
| `<media>/s/<site id>/aula-cue/<hash>` | One finished narration cue. | A person who is signed in. |
| `<media>/s/<site id>/aula-npm/<path>` | A file of the player of the site. | Anyone. |
| `<media>/card/<token>/s/<site id>/<path>` | The same files as `/s/<site id>/`, for the card of the MCP tool `watch`. No cookie is sent or needed. | Anyone with the token, for 1 hour. |

## Files for anyone

| URL | What it gives | Headers |
| --- | --- | --- |
| `<media>/aula-npm/<npm id>/<path>` | A file of a player. | `Access-Control-Allow-Origin: *` |
| `<app>/aula-cdn/<key>` and `<media>/aula-cdn/<key>` | A CDN file (`docs/contracts/cdn.md`). | `Access-Control-Allow-Origin: *` |

## Endpoints

| URL | What it is |
| --- | --- |
| `<app>/git/<repository>.git` | The git remote of a repository (`docs/contracts/git.md`). |
| `<app>/mcp` | The MCP server. Its tools are not a contract: a tool can be removed when a better one comes. |
| `<app>/.well-known/oauth-authorization-server`, `<app>/authorize`, `<app>/token`, `<app>/register` | The OAuth server of the MCP clients. |
| `<app>/login`, `<app>/callback`, `<app>/signed-out` | The sign-in of the web app. |
