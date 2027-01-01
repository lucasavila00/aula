# ADR 48: Each state has one place

This is for the web app of aula-cloud and for the player.

**What selects the content of a page is in the URL. A long text that a person writes and does not send is in `localStorage`. A setting is in the browser or on the server. All other state is only in the open page, and a reload starts it again.**

| State | Place |
| --- | --- |
| Which page to show: a project, a draft, a video, a run, a file | The path |
| The search, the filter and the page of a list | The query |
| The tab of a draft and of a version, and the open group of warnings of a run | The query |
| The text of an issue, of a comment, of an answer, and the reason to close one or to open it again | `localStorage` |
| Appearance, and the settings of the player | `localStorage` |
| Code mode and Language | The server, for the person |
| The scroll place | The history of the browser |
| The time of the video, its view, the open slide, the chapter of an article | The open page |
| An open dialog, menu or folded part, and the fields of a short form | The open page |

[The query of each page](../contracts/public-urls.md#the-query-of-a-page) has the names and the values.

## Each list has the same rules

- A list has the same names on each page that shows it. The comments of a draft have names of their own, the same on the page of the draft and on the page of its video.
- The URL does not have a default value, an empty search or the first page.
- A change of the search or of the filter of a list removes its `cursor`. Each change keeps all the other names.
- A key press in a search replaces the entry of the history. A click adds an entry, so Back goes to the list as it was.
- A filter value that does not exist gets `400`. A `cursor` that is not of the list redirects to the same URL without it.

When the server finds the items, a change is a visit that asks only for the list. When the browser has all of them, a change makes no request. Each of the two has one hook in [`use-list-search.ts`](../../packages/aula-cloud-client/src/use-list-search.ts).

## A text that is not sent

A full load of the page, for example after an update of the server ([ADR 43](43-a-new-version-loads-in-full.md)), does not delete the text. Each text box of each person has a key of its own in `localStorage` ([`texts.ts`](../../packages/aula-cloud-client/src/texts.ts)).

- The dialog starts with the text of its key. It never opens by itself.
- The key has the `linkId` of the video, for an issue and for a comment on a video ([ADR 82](82-only-the-link-id-is-a-stable-reference.md)).
- The key stays the same while the dialog is open.
- The send removes the entry before the answer, so a page that loads after the send does not show the text again.
- When the server refuses the text, when the sign-in ended, or when no answer comes, the entry is there again.
- The browser cannot always know that the server took the text. When the page after the send does not load, or another visit cancels the send, a text that the server took can be in the box again.
- **Sign out** removes the texts of the person. The start of the app removes the texts that are older than 30 days.

## The one exception

A link inside aula-cloud can have the paragraph where a video starts: `?at=<chapter>.<number>` ([ADR 57](57-a-link-has-a-paragraph-not-a-time.md)). The page reads it one time, when it opens, and removes it from the address bar at once. Nothing writes it again.
