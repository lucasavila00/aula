# ADR 50: An empty list shows its placeholder

The number of items in a list decides what the page shows. Nothing else does.

```tsx
items.length === 0 ? <Placeholder /> : <List items={items} />
```

This is for each list of the aula-cloud web app and of the player.

- **The condition is on the list that the page shows**, not on a count, a flag, a setting or a field from another place.
- **It is one expression with two branches.** With two separate conditions, a case can match neither, and the page is blank.
