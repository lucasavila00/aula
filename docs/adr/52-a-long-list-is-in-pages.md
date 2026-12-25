# ADR 52: a long list is in pages

## Decision

A long list of aula-cloud has one type, `Page<T>` of `aula-cloud-contract`. One Rust function makes it: `page` of `crates/aula-cloud-server/src/paging.rs`. The MCP server and the web app give the same `Page`.

| Question | Answer |
| --- | --- |
| How does a client ask for a page? | With `cursor`. No cursor is the first page. |
| Where does the cursor come from? | From `nextCursor` or `previousCursor` of a page. A client sends it back as it got it: it does not make one and does not read one. |
| When does the list end? | `nextCursor` is `null`. |
| Who decides the size of a page? | The server: 50 items for an agent. For a person, 10 rows, or 50 closed comments. |
| What does an MCP client get? | `structuredContent`, with an `outputSchema` from the Rust type. The text block is the same JSON. |
| What does the web app get? | A `Page` as a prop. Next and previous post an action, whose answer has only that prop. |

The browser cuts no list, and no tool has a text format for its pages.

## Why

- `cursor` and `nextCursor` are the names of the MCP specification for its own lists.
- A list that grows at the top moves its items: page 2 then repeats an item of page 1. A cursor can also name the item that was the newest, so a new item moves nothing. A page number cannot.
- An agent reads a field. It does not find its place in a text.

## Consequences

- The position in a list is not in a URL ([ADR 48](48-no-browser-state-in-a-url.md)): a reload shows the first page.
- A cursor that is not of the list is an error that says what to do.
- A new long list needs its rows and an action with a `cursor`. `Page` does not change.
