# Contract: aula-cloud public URLs

| Origin | Variable |
| --- | --- |
| App | `APP_URL` |
| Media | `MEDIA_URL` |

## Video links (app)

| URL | Plays | Access |
| --- | --- | --- |
| `/r/<repository>/<video>/` | The video, newest published version (`main`) | Sign-in |
| `/r/<repository>/@<commit>/<video>/` | The video, build of `<commit>` | Sign-in |
| `/r/<repository>/@<commit>/` | The site root of the build of `<commit>` | Sign-in |
| any of the above + `?t=<seconds>` | Starts at `<seconds>` | Sign-in |

```ts
type Repository = string; // docs/contracts/git.md
type Commit = string; // 40 hex
type Video = string; // BuildVideo.id
```

## Sites (media)

`<SiteId>`: `docs/contracts/stored-data.md`.

| URL | Answer | Access |
| --- | --- | --- |
| `/s/<SiteId>/<path>` | User content of the site | Sign-in (ADR 25) |
| `/s/<SiteId>/aula-host.json` | `HostData` (`docs/contracts/build-play.md`) | Sign-in |
| `/s/<SiteId>/aula-cue/<hash>` | One finished cue | Sign-in |
| `/s/<SiteId>/aula-npm/<path>` | Player file | Public |
| `/card/<token>/s/<SiteId>/<path>` | The same, for the card of the MCP tool `watch` | Token, 1 hour; CORS `*`, no cookie |
| `/aula-npm/<npm id>/<path>` | Player file | Public; CORS `*` |
| `/aula-cdn/<key>` | CDN file (`docs/contracts/cdn.md`) | Public; CORS `*`; both origins |

## Endpoints (app)

| URL | What |
| --- | --- |
| `/git/<repository>.git` | git remote (`docs/contracts/git.md`) |
| `/mcp` | MCP server (not a contract: tools may be removed) |
| `/.well-known/oauth-authorization-server`, `/authorize`, `/token`, `/register` | OAuth server of the MCP clients |
| `/login`, `/callback`, `/signed-out` | Sign-in |
