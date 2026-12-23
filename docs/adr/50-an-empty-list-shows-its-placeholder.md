# ADR 50: an empty list shows its placeholder

## Decision

The number of items in a list decides what the page shows. Nothing else does.

```tsx
items.length === 0 ? <Placeholder /> : <List items={items} />
```

| Rule | |
| --- | --- |
| The condition is on the list that the page shows | Not on a count, a flag, a setting, a build, a draft or a field from another place. |
| The condition is one expression with two branches | Not two separate conditions: with two, a case can match neither, and the page is blank. |
| The condition has no helper | `items.length === 0` says what it does. |
| An empty list means "no items" | The server sends a list with no items as `[]`, never as `null`. A different fact has its own field, with its own name. |
| The server sends the list ready to show | The client does not filter or check again what the server guarantees. |

This is for every list of the aula-cloud web app and of the player.

## Why

The Videos tab of a project had a placeholder that depended on `counts == null`, a field of the page header. The server sent `null` for a project with no video and no draft. A project with one draft and no video had no list and no placeholder: the page was blank (#2737).

A condition on the list itself cannot have this bug.

## Consequences

- A page is never blank because it has no items.
- A reader of the component sees the full rule in one line.
- A reviewer refuses a placeholder that depends on something other than its list.
