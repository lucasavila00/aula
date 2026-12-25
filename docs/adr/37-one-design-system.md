# ADR 37: One design system: Kumo for the cloud app and the pages of the player, one palette for all

## Decision

aula has one shared component library, `aula-ui`, and one stylesheet, its `app.css`. Every app imports the components from `aula-ui` and copies the one stylesheet. Cloudflare's Kumo is the design system of the aula-cloud web app and of all the parts of the player that are around the video. The box of the video has its own controls.

| Where | Kumo | Why |
| --- | --- | --- |
| The aula-cloud web app (`packages/aula-cloud-client`) | Yes | It is a set of pages with forms, tables and menus. Kumo gives these with their keyboard and focus behavior. |
| The parts that both apps show (`packages/aula-ui`: the head of a page, the playlist, the error screen) | Yes, where Kumo has the part | One component for the two apps. |
| The pages of the player: the panel beside the video, the article, the slides, all videos, a playlist, the dialogs | Yes | A person goes from aula-cloud to the player and back. The two must look and behave as one product. |
| The box of the video (`src/markup.ts` and the settings menu) | No | Its controls are over a picture, dark in both modes, and have their own checked palette. |
| The loading card of a dynamic page, the skeleton of a prebuilt page, and the box of a page that did not load (`src/splash/`) | The look only | They show before the stylesheet and the scripts, so they are plain HTML and CSS with the page tokens. The skeleton has the layout classes of the page (`src/layout.ts`). |
| The MCP card | No | It uses the style variables of its host. |

### One owner of state and focus

The UI state of the player (`src/ui/state.ts`) says which dialog and which tab is open. Kumo's components are controlled: they get `open` or `value` as a prop, and send an event of the player when the viewer closes a dialog or picks a tab.

| Part | Owner of the state | Owner of the focus |
| --- | --- | --- |
| The settings menu | The UI state | The shell (`focusPlayer`), after React commits |
| The dialogs | The UI state (`dialog`, `info`) | Kumo: the focus stays in the open dialog, and goes back to the settings button |
| The tabs Chapters and Transcript | The UI state (`tab`) | Kumo: the arrow keys |
| The views, chapters, playlists and videos | The URL | Links of the router: the middle button, Back and a shared address work |

A dialog goes into `.dialogs`, an element in `.player`: in full screen, the browser shows only what is in the element that fills the screen. Each dialog gets this element as its `container` prop, so the player needs no provider of Kumo.

### One palette

Kumo takes aula's colours. In the one `@theme` of `app.css`, Kumo's core tokens are bound to aula's page tokens (`PAGE_TOKENS` of `packages/aula-engine/src/page-tokens.ts`): `--color-kumo-brand` to the accent (`--aula-accent`), and the base, elevated, text and line tokens to the page background, the frame of a dialog, the page text and the page line. A class uses the `kumo-*` token.

The accent is the colour of text, lines and marks. The primary button has white text, so its fill is another token, `--aula-accent-fill`: the light accent in both modes.

| Fill | White text on it | Used as a fill |
| --- | --- | --- |
| The light accent, `#0b57d0` | 6.39:1 | Yes, in both modes |
| The dark accent, `#8ab4f8` | 2.11:1 | No |

A video cannot set the accent or the mode of the page, or the colour of the bars around the picture. Its theme changes only its own picture and its captions.

In dark mode the page (`--aula-page-canvas`) is darker than the panels on it.

## Why

**One library and one stylesheet.** The player and the cloud app show the same things. Two libraries or two stylesheets would let them drift, and a component moved from one to the other would change its look ([ADR 21](21-every-boundary-is-chosen.md): each thing has one copy).

**Kumo around the video.** A hand-made tab list, dialog or button is more code to keep, it has defects that Kumo does not have, and it looks like another product beside the cloud app.

**No Kumo in the box of the video.** Its controls are over a picture. Kumo's colours are for a page.

**The dialogs load on demand.** A page that only plays a video, such as the video card in a chat, does not need them. Their file loads when the viewer opens the settings menu. On the page of a prebuilt video, the settings menu and React itself load after the first picture, or at once when the viewer opens the menu: the controls are plain HTML, and work before. On a page whose browser speaks, the first picture waits for the engine, so React loads at once.

## Consequences

- A new component of the cloud app or of the pages of the player uses Kumo when Kumo has it. A component that both apps show goes in `aula-ui`.
- `packages/dev-scripts/test/boundary.test.ts` fails on an import of `@cloudflare/kumo` in the player outside `src/pages/`, and in the settings menu.
- The vendored Kumo blocks of `packages/aula-cloud-client/src/kumo/` are `kumo add` copies with aula's patches on top ([ADR 35](35-one-react-approach.md)).
- The MCP card keeps the style variables of its host.
- A new colour is a page token or a `kumo-*` token bound to one.
