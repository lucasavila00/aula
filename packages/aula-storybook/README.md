# aula-storybook

The Storybook of aula's web app: frozen states of the UI of `aula-player`. It lets a person look at each state of a part without a real load, timer or network.

## Work on it

```bash
pnpm storybook         # serves it at http://localhost:6006
pnpm build-storybook   # CI runs this
```

- To add a story, add `src/<part>/<name>.stories.tsx`.
- Render the part with the app's own code, imported by relative path. Never copy app code into a story.
- If the app paints a state with its timing, split the painting into a function, and call it from the app and from the story.
