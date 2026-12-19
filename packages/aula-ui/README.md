# aula-ui

The shared React UI of the aula web apps and the one Tailwind entry of the repository (#2156). It
is a private package for the web app's pages and the Worker's props. The component is the top bar
of every page of aula-cloud, including a video page.

| File | Does |
| --- | --- |
| `src/top-bar.tsx` | The package entry: `TopBar` (the name of the host with its link to the home page, the breadcrumbs of the page, and the signed-in user's profile menu or the link to sign in), `TopBarData` and `Parsers`. The profile menu shows the name and the email, the Developer mode switch and Sign out when the host gives it. Its styles are Tailwind classes. |
| `src/app.css` | The one Tailwind entry of the repository: `@import "tailwindcss"`, the Kumo binding, one `@source` line for each package with classes, the one `@theme` with the tokens of every app, and the `@custom-variant` rules. It has no selector rules. |
| `scripts/css.ts` | The one Tailwind build. It compiles `src/app.css` into `generated/app.css` (ignored by Git). `pnpm install` runs it in `prepare`; `pnpm --filter aula-ui build:css` runs it alone. Each app copies `generated/app.css`; no app runs Tailwind itself. |
| `src/parsers.ts` | `TopBarData` and its Beff parser, generated into `generated/` by `pnpm build:parsers`. `./data` exports it without React, for the server code of the Worker. |

## Work on it

- The package imports React, `@beff/client` and `@cloudflare/kumo` (its binding in the entry). It
  imports no shell (`aula-player`, `aula-cloud-worker`), no core package and no app stylesheet.
- Add the `@source` line of a new package with classes to `src/app.css`, and a new token to the one
  `@theme` there.
- `pnpm --filter aula-ui typecheck` checks it; `pnpm build:parsers` makes its parser;
  `pnpm --filter aula-ui build:css` makes the stylesheet.
- A component is generic: it takes its data as props and names no host.
