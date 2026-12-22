# ADR 48: a URL has no state of the browser

## Decision

The path of a URL says which page to show. A query (`?name=value`) is for a question to the server, for example the text of a search. The state of the page in the browser never goes in the URL.

This is for the web app of aula-cloud and for the player.

| What | Where it is |
| --- | --- |
| A project, a draft, a commit, a file, a video | The path |
| The text of a search, a filter of its results | The query |
| The open tab | The browser |
| The position in a list | The browser |
| The time of a video | The browser |

The parameters of a protocol, for example OAuth, git and the grant of a video, are not state of the page. They stay in the query.

## Why

- A change of the URL is a visit to a page: the server makes all its data again, and a video can load again from zero. A click on a tab needs none of this.
- The server must read and check each parameter, and the sign-in must keep it.

## Consequences

- A load of the page shows its first tab, the start of its list and the start of its video.
- A link cannot open a tab or a time of a video. When people need a link to something, it is a page, with its own path.
