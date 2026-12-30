# aula-ui

The shared React UI of aula's web apps and the one Tailwind entry of the repository (#2156). It is
a private core package for the player and the web app of aula-cloud. It has the playlists of videos of a
project (#2155), the one `Icon` of aula (#2285), the error screen with its bug report (#2266), the page
colours, and aula's mark.

| File                                                    | Does                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| ------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `src/icon.tsx`, `src/icon-html.ts`                      | The entries `./icon` (`Icon`, for React) and `./icon-html` (`iconHtml` for HTML markup, `ICONS` and `IconName`; it imports no React). One list, `ICONS`: a name has the shapes of a Phosphor icon, or hand-written ones when Phosphor has no good icon. `aula` is aula's mark. Every icon is an inline `<svg>` at 16 px, weight `regular`, in `currentColor`. `iconHtml` gives the same SVG as a string for HTML markup. A name that is not in the list is a type error.                                                                                                                                                                                                                                                                                                                    |
| `src/playlist.tsx`                                      | The package entry `./playlist`: `Playlists` (one row for each playlist, with its title, a link to its page when it has one, its count of videos, and its video cards with a 16:9 thumbnail, the number and title of each video and its count of chapters), `PlaylistRow`, `PlaylistVideo`, `PlaylistStrings`, `PlaylistsProps` (including `headingLevel` 2 or 3, and `size` "small" for the smaller cards of aula-cloud), `Thumbnail`, `PlayLink` and `onPlainClick`. It takes its data and links as props: a still URL for each video. A plain click on a card or a playlist link calls the host's callback when it gives one; with no callback the anchor opens its `href`.                                                |
| `src/playlist-page.tsx`, `src/up-link.tsx` | The entries `./playlist-page` and `./up-link`, which only the player uses: the page of a playlist (its head with **Play**, and the numbered list of its videos), and the link up to a playlist. They take their links and their texts as props. |
| `src/page-header.tsx`, `src/surface.ts` | The entries `./page-header` and `./surface`: the head of a page (its type, its title, its text and its buttons), and the classes of the white box of a page, in the two apps. |
| `src/crash.ts`, `src/crash-screen.tsx`, `src/report.ts` | The entries `./crash`, `./crash-screen` and `./report`: the error screen of the player and of the aula-cloud web app (#2266). `crashOf` gives the `Crash` of an error that no code handled (its message with one `caused by:` line for each cause, its place and its stack). `CrashScreen` shows it with **Reload**, **Copy a bug report** and the report in a closed block. `bugReport` writes the report in Markdown from the facts that the host gives. Each host passes its text, its facts and its actions.                                                                                                                                                                                                               |
| `src/app.css`                                           | The one Tailwind entry of the repository: `@import "tailwindcss"`, the Kumo binding, one `@source` line for each package with classes, the one `@theme` with the tokens of every app, and the `@custom-variant` rules. It has no selector rules.                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `scripts/css.ts`                                        | The one Tailwind build. It compiles `src/app.css` into `generated/app.css` (ignored by Git). It also makes `generated/skeleton.css`: only the classes that the skeletons of the player use, which its build puts into the page. `pnpm install` runs it in `prepare`; `pnpm --filter aula-ui build:css` runs it alone. Each app copies `generated/app.css`; no app runs Tailwind itself.                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |

## The page colours and the mark

These entries import no React, so a build script can use them alone.

| Entry | File | Has |
| --- | --- | --- |
| `./page-tokens` | `src/page-tokens.ts` | The colours of the pages in light and in dark (`PAGE_TOKENS`), and the same colours as CSS: `PAGE_STYLE` for a page with a mode switch, `PAGE_STYLE_MEDIA` for a page in the mode of the system. |
| `./mark.svg` | `src/mark.svg` | aula's mark. |
| `./mark` | `src/mark.ts` | The forms of the mark: the favicon and the inline SVG. |

`src/mark.svg` is the source of the favicon and of the homepage's mark. To replace the logo, replace `mark.svg` and the shapes of `aula` in `src/icon-html.ts`, which are the same.

## Work on it

- The package imports React, `@beff/client` and `@cloudflare/kumo` (its
  binding in the entry). It imports no shell (`aula-player`, `aula-cloud-client`), no other core
  package and no app stylesheet.
- Add an icon as one more entry of `ICONS` in `src/icon-html.ts`: copy its path from Phosphor when
  it has a good icon. Else write the SVG by hand in the same file.
- Add the `@source` line of a new package with classes to `src/app.css`, and a new token to the one
  `@theme` there.
- The apps use Kumo's colour classes (`text-kumo-default`, `bg-kumo-tint`,
  `border-kumo-line`). Do not add a second palette: a class with no token makes no CSS and no
  error, and the boundary test of `dev-scripts` fails on an `app-` colour class.
- Kumo takes aula's colours ([ADR 37](../../docs/adr/37-one-design-system.md)): the `@theme` binds
  Kumo's brand, base, tint, line and text tokens to the page tokens, with the WCAG ratio beside
  each. The binding is `inline`, so it changes each `kumo-*` class. Kumo code that reads the
  custom property itself gets the same values from `KUMO_BODY` (`src/kumo.ts`), the classes of
  the `<body>`. The primary button has its own fill there, `--aula-accent-fill`, for its white text.
- `pnpm --filter aula-ui typecheck` checks it, and `pnpm --filter aula-ui build:css` makes the stylesheet.
- A component is generic: it takes its data as props and names no host. A component of one app is in the package of that app.
- A component uses Kumo when Kumo has it. The player and the cloud app both use Kumo ([ADR 37](../../docs/adr/37-one-design-system.md)).
