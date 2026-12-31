# ADR 37: One component library, one stylesheet and one palette

The player and the aula-cloud web app look and behave as one product.

- **`aula-ui` is the one component library**, and its `app.css` is the one stylesheet. A component that both apps show is there. The build of each app compiles `app.css` for the classes of its own files and of `aula-ui`: no app has a CSS file.
- **Kumo of Cloudflare is the design system** of the aula-cloud web app and of the pages of the player around the video. A component uses Kumo when Kumo has it.
- **A behaviour that two places need is a component of the design system, with a story in the Storybook.** A place gives only its data. A component that only the web app shows is in `aula-cloud-client`.
- **A select that saves at once is `SaveSelect`.** It shows the choice and takes no other until the answer comes. After a refusal it shows the saved value and the error. A select of a form or of a filter is Kumo's `Select`.
- **A dialog with a form is `FormDialog`, and a dialog that asks before an action is `AskDialog`.** A form starts in its first field, and each error is at its field. The lint refuses each other `LayerDialog.Alert`.
- **Each page of an organization is in `HomeShell`**: the bar, the title with its tag and buttons, and the tabs. On a phone the buttons are below the title. Each row of tabs under the head of a page is `PageTabs`.
- **A title is a heading with the level of its place in the page.** Kumo's `Text` draws a heading as a `<span>` until it gets `as`, so the lint refuses a `Text` with `variant="heading"` and no `as`.

| Place | Kumo |
| --- | --- |
| The web app of aula-cloud, the pages of the player around the video, and the page of the sounds of `aula speak` and `aula music` | Yes |
| The box of the video | No. Its controls are over a picture, dark in both modes. |
| The card of the MCP tools | No. It uses the style of the chat that shows it. |
| What shows before the stylesheet loads | Only the look, in plain HTML and CSS |

## Colours

- Kumo takes the colours of aula: its tokens have the values of the page tokens. A new colour is a page token, or a `kumo-*` token with the value of one.
- **The fill of a button with white text is `--aula-accent-fill`**, or `--aula-error-fill` when the button deletes or removes something. Each is the light colour in both modes: `--aula-accent` and `--aula-error` are for text, lines and marks, and are too light for white text in dark mode.
- **The contrast of what a person reads is 7:1 or more**: the words of a person, a sentence of a video, a part of it that changed or that a search found. Each other text and each icon with a meaning has 4.5:1 or more. Both hold in light and in dark. Letters on a colour, such as the letter in the picture of a person, are of the second kind: a colour of Kumo that has less gets a darker step in `app.css`.
- A video cannot change the colours or the mode of the page. Its theme changes only its picture and its captions.

## What a person wrote about a video

**An issue and a comment are drawn by one component, `FeedbackItem`**, on each page of the web app. A page gives it the data, and has no row of its own. Each one is a card. From the top:

| Part | Look |
| --- | --- |
| Who | A round picture with a letter for a person. A square with a robot, and the label "Agent", for an agent. The day and the revision are quiet. |
| The words of the person | The largest text. Nothing else is in their line. |
| The place in the video | A box of its own. One link plays the video: a play mark, the time and the title. The sentence is below it. A changed or a removed sentence looks as on the tab **Changes**. "Removed" is only for two versions that aula compared. A published video that does not have the words of an issue can have new ones in their place: the box then has the words with the label "Old sentence". A list below a video has only the time, as a button. |
| The answers | One below the other on a line. What an answer or a publish did is a step with an icon and a word. |

- A label says only what the list does not say already.
- A long sentence is cut, with "…" where words are missing and the button **Show all**. A change and the words beside it always show, and the old and the new text show the same part. When a search finds a word in the part that is cut, all of the sentence shows.

`SentencePicker` is the one part that chooses the sentence for a new one.

## Links

**A move to a page is an `<a>` with the address of the page.** A browser can then open it in a new tab and copy its address. A button changes data, or the page that is open.

| In the web app of aula-cloud | Component |
| --- | --- |
| A link in a text to a page | `PageLink` |
| A link to a page that looks as a button | `PageButton` |
| A row of a table or of a list where each row opens a page | `LinkRow`. Its `RowLink` is the one link that covers the row. Each other link, button and menu of the row is in a `RowPart`, above that link. |
| A page in a list where only some rows open one | `PageLink` around the name, and nothing else of the row: it shows which rows have a page. The row is a `ListRow` or a `Table.Row`. |
| A link to a page with a look of its own: a thumbnail, a tab, the bar | `InertiaLink` |
| A link to an address that is no page of the app: a file, the sign-in | Kumo's `LinkButton`, or `DropdownMenu.LinkItem` in a menu |

- A plain click on a link to a page is a visit. Each other click is for the browser. `InertiaLink` has this rule for all of them.
- The mark of aula in the bar opens `/` on each page: the organizations of the person. So no page has another link to `/`, except the error page.
- A name that the bar cuts shows in full under the mouse.
- The lint refuses each other way: an `<a>`, Kumo's `Link` (only About has one, to another site), a visit from code, `window.open`, and `onClick` on what is no button, link or menu item. `oxlint.config.ts` has the few files that visit a page from code.

## Times

**A time on a page is in the time zone of the person.** The server gives each time in UTC. The mouse over a time shows it in UTC.

| What a place needs | Component | Example |
| --- | --- | --- |
| The day and the hour | `LocalTime` | `Today, 14:05` or `18 Dec, 14:05` |
| The date | `LocalDay` | `18 Dec` |
| The hour, below a heading with the day | `LocalHour` | `14:05` |

- A day of another year has its year: `18 Dec 2025`.
- The lint refuses a `<time>` in each other file of the web app.
