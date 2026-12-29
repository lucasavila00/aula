# ADR 48: Each state has one place

This is for the web app of aula-cloud and for the player.

**What selects the content of a page is in the URL. A setting is in the browser or on the server. All other state is only in the open page, and a reload starts it again.**

| State | Place |
| --- | --- |
| Which page to show: a project, a draft, a video, a run, a file | The path |
| The search, the filter and the page of a list | The query |
| The tab of a draft and of a version, and the open group of warnings of a run | The query |
| Appearance, and the settings of the player | `localStorage` |
| Code mode | The server, for the person |
| The scroll place | The history of the browser |
| The time of the video, its view, the open slide, the chapter of an article | The open page |
| An open dialog, menu or folded part, and the fields of a form | The open page |

[The query of each page](../contracts/public-urls.md#the-query-of-a-page) has the names and the values.

## Each list has the same rules

- A list has the same names on each page that shows it. The comments of a draft have names of their own, because the page of a video can have the comments and the issues.
- The URL does not have a default value, an empty search or the first page.
- A change of the search or of the filter of a list removes its `cursor`. Each change keeps all the other names.
- A key press in a search replaces the entry of the history. A click adds an entry, so Back goes to the list as it was.
- A filter value that does not exist gets `400`. A `cursor` that is not of the list redirects to the same URL without it.

When the server finds the items, a change is a visit that asks only for the list. When the browser has all of them, a change makes no request. Each of the two has one hook in [`use-list-search.ts`](../../packages/aula-cloud-client/src/use-list-search.ts).

## The one exception

A link inside aula-cloud can have the paragraph where a video starts: `?at=<chapter>.<number>` ([ADR 57](57-a-link-has-a-paragraph-not-a-time.md)). The page reads it one time, when it opens, and removes it from the address bar at once. Nothing writes it again.
