# aula-ui

## What it is

The design system of aula's web pages: the colours, the stylesheet, the mark, the icons, and the React components that more than one page shows. It also has the parts of a build that each of these pages has in the same way.

The player, the web app of aula-cloud and the homepage use it. `@beff/aula-voice` uses the form of its errors and its list of browsers, and the build of the `aula` program its list of licenses. It is an app in the words of [ADR 21](../../docs/adr/21-every-boundary-is-chosen.md), because its build functions read and write files. So only an app imports it.

Its components know the words of a list of videos: video, playlist, chapter. They get their data, their links and their texts as props.

## What it refuses

- **A component that only one app shows.** The page of a playlist looks right here, next to the playlists. But only the player shows it, so it is in `aula-player`.
- **The name of an app.** A component knows no route, no server and no engine. The app gives it a link and a function for the click.
- **A second palette.** A page uses the colours of Kumo's classes (`text-kumo-default`, `bg-kumo-tint`), which have the values of aula.
- **A copy of a component of Kumo.** A page takes the component from `@cloudflare/kumo` ([ADR 37](../../docs/adr/37-one-design-system.md)).

## What it exports

The components and what goes with them:

| Export | Why a design system has it | The same in |
| --- | --- | --- |
| `./playlist`: `Playlists`, `PlayLink`, `Thumbnail` | The rows of videos of a site and of a project, and their parts for another list | |
| `./page-header`: `PageHeader` | The head of a page: its type, its title, its text and its buttons | `PageHeader` of Primer |
| `./icon`: `Icon` | One look for each icon: an inline `<svg>` in the colour of the text | Phosphor Icons |
| `./icon-html`: `iconHtml`, `ICONS` | The same icons as text, for a page that shows before React loads | |
| `./crash-screen`: `CrashScreen` | The screen of an error that no code handled, with **Reload** and **Copy a bug report** | |
| `./crash`, `./report` | The error as the screen shows it, also when it comes from a worker or from a file that did not load, and the text of the bug report | |
| `./plain-click`: `plainClick` | The click on a link that the app follows. The browser gets each other click | `Link` of a router |
| `./dialog-focus`: `focusAfterDialog` | What gets the focus after a dialog of Kumo | |
| `./clock`: `clockOf` | The text of a time in a video, such as `3:20` | |

The colours and the mark. These entries import no React, so a build script can use them:

| Export | Why a design system has it |
| --- | --- |
| `./page-tokens`: `PAGE_TOKENS`, `PAGE_STYLE`, `PAGE_STYLE_MEDIA` | The colours in light and in dark mode, and the same as CSS: for a page that chooses its mode, and for a page in the mode of the computer |
| `./kumo`: `KUMO_BODY` | The classes of the `<body>` that give Kumo the colours of aula |
| `./mark.svg`, `./mark` | The mark of aula, and its forms: the icon of the page and an inline SVG |
| `./tailwind.css` | The one Tailwind file of the repository. A test reads it. A page gets its styles from `./stylesheet` |

The parts of a build:

| Export | Why it is here |
| --- | --- |
| `./stylesheet`: `stylesheet`, `earlyStyles` | The CSS of a page, for the classes of the files that the page names, and the CSS that a page needs before its stylesheet loads |
| `./web-build`: `reactCompiler`, `nameFiles` | The React Compiler ([ADR 35](../../docs/adr/35-one-react-approach.md)), and the hash of the content in the name of each file ([ADR 44](../../docs/adr/44-each-name-has-a-hash.md)) |
| `./bundled-names`: `namedFiles`, `contentOf` | The rule of these names, for the tests that check a finished site |
| `./browsers`: `BROWSERS`, `BROWSER_TARGETS` | The oldest browsers that a bundle must work in |
| `./npm-licenses`: `inlinedPackages` | The licenses of the npm packages in a bundle |

## What it does not do

| Work | Who does it |
| --- | --- |
| Buttons, dialogs, menus, tables and boxes | `@cloudflare/kumo` |
| The player, the page of a playlist and the loading screens | [`aula-player`](../aula-player/README.md) |
| The pages of aula-cloud | [`aula-cloud-client`](../aula-cloud-client/README.md) |
| Catch an error of the page, and choose the texts of the error screen | The one handler of each app |
| Show each component with example data | `aula-storybook` |

## How to work on it

- **A new icon** is one more entry of `ICONS` in `src/icon-html.ts`. Copy its path from Phosphor. When Phosphor has no good icon, write the SVG by hand.
- **A new token** goes in the one `@theme` of `src/app.css`. That file has no selector rules. A class with no token makes no CSS and no error.
- **A new app with classes** calls `stylesheet` in its build and names its files.
- **Another colour of Kumo:** the `@theme` gives Kumo's tokens the page tokens, with the contrast next to each one. Some code of Kumo reads the CSS variable itself, and `KUMO_BODY` (`src/kumo.ts`) gives it the same value. The fill of the primary button and of the button that deletes are there too.
- **Another mark:** replace `src/mark.svg`, and the shapes of `aula` in `src/icon-html.ts`, which are the same.
- `pnpm --filter aula-ui typecheck` checks the types.
