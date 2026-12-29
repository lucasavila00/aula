# ADR 37: One component library, one stylesheet and one palette

The player and the aula-cloud web app look and behave as one product.

- **`aula-ui` is the one component library**, and its `app.css` is the one stylesheet. A component that both apps show is there.
- **Kumo of Cloudflare is the design system** of the aula-cloud web app and of the pages of the player around the video. A component uses Kumo when Kumo has it.

| Place | Kumo |
| --- | --- |
| The web app of aula-cloud, and the pages of the player around the video | Yes |
| The box of the video | No. Its controls are over a picture, dark in both modes. |
| The card of the MCP tools | No. It uses the style of the chat that shows it. |
| What shows before the stylesheet loads | Only the look, in plain HTML and CSS |

## Colours

- Kumo takes the colours of aula: its tokens have the values of the page tokens. A new colour is a page token, or a `kumo-*` token with the value of one.
- **White text is only on `--aula-accent-fill`**, which is the light accent in both modes.
- A video cannot change the colours or the mode of the page. Its theme changes only its picture and its captions.

## Links

**What opens a page is an `<a href>`.** A browser can then open it in a new tab and copy its address. A click listener that opens a page is not a link.

- A row of a table or of a list that opens a page is a `LinkRow` of the web app. Its `RowLink` is the one link that covers the row. Each other link, button and menu of the row is in a `RowPart`, above that link.
- In the web app, the lint refuses `onClick` on what is no button, link or menu item.
