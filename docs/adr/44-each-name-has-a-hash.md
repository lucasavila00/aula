# ADR 44: Each file has a hash of its content in its name

## Decision

The name of each file that aula serves has a hash of the content of that file, for example `index-3f9a1c2b.js`. New content gets a new name. The content of a name never changes.

- The hash is the first 8 hex digits of the SHA-256 of the file. It is before the extension: `<name>-<hash>.<ext>`.
- A hash in the name of a folder is not sufficient.
- A version or a build ID is not a hash of the content.
- No code guesses a name. A file gets its name after each file that it names, so it has their last names.

Files can name each other in a circle, and a file can name itself. The hash of such a file is of its content and of the content of each file of the circle, with `00000000` as each hash of the circle. New content in one of them gives each of them a new name.

### The two cache rules

| What | `Cache-Control` |
| --- | --- |
| A name with a hash | `max-age=31536000, immutable`. It is `public`, or `private` if a person must sign in to get it. |
| A fixed name: a page, `llms.txt`, or an answer that the server makes for a request | `no-cache`: the browser asks the server each time. `no-store` for data that the browser must not keep. |

One function gives the header from the path: `cache_control` of `crates/aula-cdn`. The server of aula-cloud and the upload to aula's CDN call it. An error always has the header of a fixed name.

GitHub Pages sets its own headers, so the public website does not have these rules. Its files have a hash too.

### The fixed names

A file has a fixed name only if something outside aula must know the name.

| Path | Reason |
| --- | --- |
| The pages: `index.html` of a site, a playlist, a video, an article, slides and the public website | People open and share these addresses. |
| `llms.txt` | Agents look for this name. |
| `aula-host.json`, the pages and actions of the web app, `/api/`, `/mcp`, `/git/`, sign-in and OAuth | The server makes the answer for each request. They are not files. |

`aula-host.json` and the tokens of OAuth are `no-store`.

### The names that are only a hash

`aula-mix/<hash>`, the times, the scenes, their pictures and the sounds of a [prebuilt player](64-a-player-is-dynamic-or-prebuilt.md), has the full SHA-256 of its content as its name.

`aula-speech/<hash>`, the speech of one sentence, also has a full SHA-256 as its name. It is the one name whose hash is not of the content: it is of the text and the voice ([ADR 59](59-speech-is-one-sentence.md)), because the server looks for the speech before it exists. aula-cloud stores each path one time and never changes it ([ADR 46](46-cloud-server.md#a-file-never-changes)), so it is immutable.

## Why

- One rule is correct for all the files. A browser never mixes an old file with a new one.
- A browser downloads a file again only when its content is new. A new build of the player with the same engine keeps the engine.
- The browser always finds a new version, because the page that names the files is asked for each time ([ADR 43](43-a-new-version-loads-in-full.md)).
- A person who has no access any more cannot open a page from the cache.
