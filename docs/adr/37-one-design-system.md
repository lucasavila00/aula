# ADR 37: One component library, one stylesheet and one palette

The player and the aula-cloud web app look and behave as one product.

- **`aula-ui` is the one component library**, and its `app.css` is the one stylesheet. A component that both apps show is there.
- **Kumo of Cloudflare is the design system** of the aula-cloud web app and of the pages of the player around the video. A component uses Kumo when Kumo has it.

| Place | Kumo |
| --- | --- |
| The web app of aula-cloud, the pages of the player around the video, and the page of the sounds of `aula speak` and `aula music` | Yes |
| The box of the video | No. Its controls are over a picture, dark in both modes. |
| The card of the MCP tools | No. It uses the style of the chat that shows it. |
| What shows before the stylesheet loads | Only the look, in plain HTML and CSS |

## Colours

- Kumo takes the colours of aula: its tokens have the values of the page tokens. A new colour is a page token, or a `kumo-*` token with the value of one.
- **White text is only on `--aula-accent-fill`**, which is the light accent in both modes.
- A video cannot change the colours or the mode of the page. Its theme changes only its picture and its captions.

## What a person wrote about a video

**An issue and a comment are drawn by one component, `FeedbackItem`**, on each page of the web app. It has one look for the text, the person, the sentence, the answers and the menu. A page gives it the data, and has no row of its own.

`SentencePicker` is the one part that chooses the sentence for a new one.

## Links

**A move to a page is an `<a>` with the address of the page.** A browser can then open it in a new tab and copy its address. A button changes data, or the page that is open.

| In the web app of aula-cloud | Component |
| --- | --- |
| A link to a page | `InertiaLink` |
| A link to a page that looks as a button | `PageButton` |
| A row of a table or of a list that opens a page | `LinkRow`. Its `RowLink` is the one link that covers the row. Each other link, button and menu of the row is in a `RowPart`, above that link. |
| A link to an address that is no page of the app: a file, the sign-in | Kumo's `LinkButton`, or `DropdownMenu.LinkItem` in a menu |

- A plain click on a link to a page is a visit. Each other click is for the browser. `plainClick` of `aula-ui` is the one place with this rule.
- The lint refuses each other way: an `<a>`, a visit from code, `window.open`, and `onClick` on what is no button, link or menu item. `oxlint.config.ts` has the few files that visit a page from code.
