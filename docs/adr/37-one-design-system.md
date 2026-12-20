# ADR 37: One design system: Kumo for the cloud app, one palette for all

## Decision

aula has one shared component library, `aula-ui`, and one stylesheet, its `app.css`. Every app imports the components from `aula-ui` and copies the one stylesheet. Cloudflare's Kumo is the design system of the aula-cloud web app. The player does not run Kumo's JavaScript.

| Where | Kumo | Why |
| --- | --- | --- |
| The aula-cloud web app (`packages/aula-cloud-client`) | Yes | It is a set of pages with forms, tables and menus. Kumo gives these with their keyboard and focus behavior. |
| The top bar of `aula-ui` (the `.` entry) | Yes | Only the cloud app imports it. Kumo's `DropdownMenu` gives its profile menu the arrow keys, the close on an outside click and the return of the focus. |
| The playlist of `aula-ui` (the `./playlist` entry) | No Kumo JavaScript | The player imports it. |
| The player (full and lite) | No Kumo JavaScript | See [Why](#why). |
| The MCP card | No Kumo JavaScript | It uses the style variables of its host. |

"No Kumo JavaScript" means no import of `@cloudflare/kumo`. Kumo's CSS is in the one stylesheet, so every app ships it.

### One palette

Kumo takes aula's colours. In the one `@theme` of `app.css`, Kumo's core tokens are bound to aula's page tokens (`PAGE_TOKENS` of `packages/aula-engine/src/page-tokens.ts`): `--color-kumo-brand` to the accent (`--aula-accent`), and the base, text and line tokens to the page background, the page text and the page line. The `app-*` tokens of the cloud app go: a class uses the `kumo-*` token. The rule of `app.css` holds for all apps: when two apps differ, the values of the player win.

Kumo puts white text on its brand colour (the primary button has `!text-white`). So each token that Kumo puts under white text gets a WCAG contrast check of 4.5:1 or more, and its ratio is written beside it in `app.css`, as the tokens of the player have.

| Mode | Accent | White text on it | Result |
| --- | --- | --- | --- |
| Light | `#0b57d0` | 6.39:1 | Pass |
| Dark | `#8ab4f8` | 2.11:1 | Fail |

The cloud app has no dark mode today, so only the light values are in use.

### What a dark mode of the cloud app must do

A dark mode of the cloud app must not bind `--color-kumo-brand` to the dark accent `#8ab4f8`. Kumo's white text on it is 2.11:1.

- In dark mode, bind `--color-kumo-brand` (the fill under white text) to a blue that gives 4.5:1 or more with white. The light accent `#0b57d0` gives 6.39:1.
- Keep `#8ab4f8` for the accent as text, link and line on the dark page: it gives 8.76:1 on `#121417`.
- Write the ratio beside each dark token, and add a Storybook story of the cloud pages in dark mode.

Do not change Kumo's components to put dark text on the brand colour: they are Kumo's code, not aula's.

## Why

**One library and one stylesheet.** The player and the cloud app show the same things (the playlist, the top bar, the colours of the page). Two libraries or two stylesheets would let them drift, and a component moved from one to the other would change its look ([ADR 21](21-every-boundary-is-chosen.md): each thing has one copy).

**Kumo in the cloud app.** The cloud app is a dashboard. Kumo gives its menus, tables, inputs and banners with their accessibility done. A hand-made menu or table is more code to keep, and it has defects that Kumo does not have.

**No Kumo JavaScript in the player.** The boundary is chosen, for these reasons:

1. **State and focus have one owner in the player.** The settings menu and the dialogs read one store and send `UiEvent`s. The shell moves the focus after React commits (`packages/aula-player/src/pages/settings.tsx`). A Kumo menu or dialog (Base UI) keeps its own open state and moves the focus itself. Two owners would break this rule.
2. **The player has its own checked palette.** It is dark over the picture in both modes, with a WCAG ratio for each token. The theme of the video sets `--aula-accent` at run time. Kumo's tokens are static `light-dark()` pairs.
3. **The player ships in every `aula site` and in a sandboxed `blob:` frame.** Its React part is small: one menu, two native dialogs and one tab list. Kumo adds `@base-ui/react` and `motion` for little gain.
4. **Kumo needs React context for portals and strings** (`KumoPortalProvider`, `KumoLocaleProvider`). The player's menu must stay inside `.player` for full screen, and the player has three languages. This is possible, but it is more code than the menu itself.

**One palette.** Kumo's default colours are close to aula's, but not equal: Kumo's brand blue is not aula's accent. Two palettes would give the player and the cloud app two blues for one meaning. When Kumo reads aula's tokens, a change of a page token changes both apps.

## Consequences

- A new component of the cloud app uses Kumo when Kumo has it. A component that the player also shows goes in `aula-ui`, with no Kumo import.
- A test of `packages/dev-scripts/test/boundary.test.ts` must fail on an import of `@cloudflare/kumo` in `packages/aula-player/src` or in `packages/aula-ui/src/playlist.tsx`.
- The vendored Kumo blocks of `packages/aula-cloud-client/src/kumo/` are `kumo add` copies with aula's patches on top ([ADR 35](35-one-react-approach.md)).
- The MCP card keeps the style variables of its host.
- A new colour of the cloud app is a page token or a `kumo-*` token bound to one, not a new token.
- Kumo's CSS is in the stylesheet of the player, though the player uses little of it.
