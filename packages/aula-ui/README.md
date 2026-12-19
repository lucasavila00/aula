# aula-ui

The shared React UI of the aula web apps: the components that the aula-cloud web app and the
player both draw, with their stylesheets. It is a private package, so that the two shells have one
implementation of each shared component. The first component is the top bar of every page.

| File | Does |
| --- | --- |
| `src/top-bar.tsx` | The package entry: `TopBar` (the name of the host with its link to the home page, the breadcrumbs of the page, and the signed-in user's profile menu or the link to sign in), `TopBarData` and `Parsers`. The profile menu shows the name and the email, the Developer mode switch and Sign out when the host gives it. |
| `src/top-bar.css` | Its stylesheet, with fixed values: 48 px high, 14 px/20 px text, and the profile menu. It uses no component of a host and no theme token of an app, so the bar looks the same in both. |
| `src/parsers.ts` | `TopBarData` and its Beff parser, generated into `generated/` by `pnpm build:parsers`. The player reads the data from the media origin and parses it with this parser. `./data` exports it without React, for the server code of the Worker. |

## Work on it

- The package imports only React and `@beff/client`. It imports no shell (`aula-player`,
  `aula-cloud-worker`), no core package and no app stylesheet.
- `pnpm --filter aula-ui typecheck` checks it; `pnpm build:parsers` makes its parser.
- A component is generic: it takes its data as props and names no host.
