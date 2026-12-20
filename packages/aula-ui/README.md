# aula-ui

The shared React UI of aula's web apps and the one Tailwind entry of the repository (#2156). It is
a private core package for the player, the web app's pages and the Worker's props. It has the top
bar of every page of aula-cloud and the playlist of videos of a project (#2155).

| File | Does |
| --- | --- |
| `src/top-bar.tsx` | The package entry: `TopBar` (the name of the host with its link to the home page, the breadcrumbs of the page, and the signed-in user's profile menu or the link to sign in), `TopBarData` and `Parsers`. A plain click on the home link or a breadcrumb calls the host's `onNavigate` when it gives one. The profile menu is Kumo's `DropdownMenu`: the name and the email, the Developer mode checkbox and Sign out when the host gives it. Kumo gives it the arrow keys, Escape, the close on an outside click and the return of the focus. The bar's other styles are Tailwind classes. |
| `src/playlist.tsx` | The package entry `./playlist`: `Playlist` (one row for each series, with its title, its count of videos, "See the series", and its video cards with a 16:9 thumbnail, the number and title of each video and its count of chapters), `PlaylistSeries`, `PlaylistVideo`, `PlaylistStrings`, `PlaylistProps`, `Thumbnail`, `PlayLink`, `Anchor` (the top bar uses it too), `PlayIcon`, `Chevron` and `PLAY_BUTTON`. It takes its data and links as props: a still URL for each video, or `renderThumbnail` for a host that paints its own pictures (the player does). A plain click on a card or a series link calls the host's callback when it gives one; with no callback the anchor opens its `href`. |
| `src/app.css` | The one Tailwind entry of the repository: `@import "tailwindcss"`, the Kumo binding, one `@source` line for each package with classes, the one `@theme` with the tokens of every app, and the `@custom-variant` rules. It has no selector rules. |
| `scripts/css.ts` | The one Tailwind build. It compiles `src/app.css` into `generated/app.css` (ignored by Git). `pnpm install` runs it in `prepare`; `pnpm --filter aula-ui build:css` runs it alone. Each app copies `generated/app.css`; no app runs Tailwind itself. |
| `src/parsers.ts` | `TopBarData` and its Beff parser, generated into `generated/` by `pnpm build:parsers`. `./data` exports it without React, for the server code of the Worker. |

## Work on it

- The package imports React, `@beff/client` and `@cloudflare/kumo` (its binding in the entry). It
  imports no shell (`aula-player`, `aula-cloud-worker`), no other core package and no app stylesheet.
- Add the `@source` line of a new package with classes to `src/app.css`, and a new token to the one
  `@theme` there.
- The cloud app and the top bar use Kumo's colour classes (`text-kumo-default`, `bg-kumo-tint`,
  `border-kumo-line`). Do not add a second palette: a class with no token makes no CSS and no
  error, and the boundary test of `dev-scripts` fails on an `app-` colour class.
- Kumo takes aula's colours ([ADR 37](../../docs/adr/37-one-design-system.md)): the `@theme` binds
  Kumo's brand, base, tint, line and text tokens to the page tokens, with the WCAG ratio beside
  each. The binding is `inline`, so it changes each `kumo-*` class. Kumo code that reads the
  custom property itself (for example the fill of the primary button) keeps Kumo's value.
- `pnpm --filter aula-ui typecheck` checks it; `pnpm build:parsers` makes its parser;
  `pnpm --filter aula-ui build:css` makes the stylesheet.
- A component is generic: it takes its data as props and names no host.
- Only the cloud parts (the top bar) use Kumo. `src/playlist.tsx` imports no `@cloudflare/kumo`: the player imports it ([ADR 37](../../docs/adr/37-one-design-system.md)).
