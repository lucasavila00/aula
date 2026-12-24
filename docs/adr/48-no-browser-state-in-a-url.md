# ADR 48: a URL has no state of the browser

## Decision

The path of a URL says which page to show. A query (`?name=value`) is for a question to the server, for example the text of a search. The state of the page in the browser never goes in the URL: not in the path, not in the query and not in the fragment (the part after `#`).

This is for the web app of aula-cloud and for the player.

| What | Where it is |
| --- | --- |
| A project, a draft, a commit, a file, a video | The path |
| The text of a search, a filter of its results | The query |
| The open tab | The browser |
| The position in a list | The browser |
| The time where a link starts a video | The query: `?t=<seconds>`, the only exception |
| The time of the video that plays | The browser |
| The open slide, the Markdown view and the chapter of an article | The browser |

### The only exception: `?t=`

A link to a video can have the second where the video starts, for example `?t=250.6`. It is a time of [the link clock](57-a-link-has-the-time-of-the-default-voice.md).

- The page reads `t` one time, when it opens.
- Nothing writes `t` while the page is open: not the video that plays, and not a person who moves in it.
- The page of a video has no link with `t` to the same video. Its comments move the player with a message.

So `t` never loads the player again. No other state goes in a URL.

### The parameters of a protocol

The parameters of a protocol, for example OAuth, git and the grant of a video, are not state of the page. They stay in the query.

## Why

- A change of the URL is a visit to a page: the server makes all its data again, and a video can load again from zero. A click on a tab needs none of this.
- The server must read and check each parameter, and the sign-in must keep it.

## Consequences

- A load of the page shows its first tab, the start of its list, the start of its video (or the time in `?t=`), its first slide and the top of its article.
- A link cannot open a tab, a slide or a chapter. When people need a link to something, it is a page, with its own path.
