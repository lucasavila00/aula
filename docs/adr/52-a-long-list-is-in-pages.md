# ADR 52: A long list is in pages

A long list of aula-cloud has one of two types of `aula-cloud-contract`. [`paging.rs`](../../crates/aula-cloud-bff/src/paging.rs) makes the pages. The MCP tools and the web app get the same types.

| Type | The list | A page starts |
| --- | --- | --- |
| `PageAfter<T>` | The builds and the activity: new items come at its start all the time | After the last item of the page before it. The list has no total. |
| `PageOf<T>` | Each other list | At a number. The list has a total. |

- **A client asks for a page with a `cursor`**, as in the lists of the MCP specification. No cursor is the first page.
- **A client only sends a cursor back.** It does not make one and does not read one.
- **A list that grows at its start is a `PageAfter`.** With a number, each new item moves the others, and page 2 then shows an item of page 1 again.
- **The server decides the size of a page.** The browser cuts no list.
- **The cursor of the page on the screen is `cursor` in the query** of the page of the web app ([ADR 48](48-each-state-has-one-place.md)).
