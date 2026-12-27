# ADR 52: A long list is in pages

A long list of aula-cloud has one type, `Page<T>` of `aula-cloud-contract`, and one function makes it: `page` of [`paging.rs`](../../crates/aula-cloud-bff/src/paging.rs). The MCP tools and the web app get the same `Page`.

- **A client asks for a page with a `cursor`**, as in the lists of the MCP specification. No cursor is the first page.
- **A client only sends a cursor back.** It does not make one and does not read one. A page number is not enough: a list that grows at the top moves its items, and page 2 then shows an item of page 1 again.
- **The server decides the size of a page.** The browser cuts no list.
- The place in a list is not in the URL ([ADR 48](48-no-browser-state-in-a-url.md)).
