// The view of the tool show in the chat of Claude (MCP Apps): a card of each video. It speaks
// with the host through `App` of the official package: the handshake, the messages and the size of the view are
// there. The button of a card asks the host to open its link. The card does not publish.
//
// Each card calls the tool watch through the host when it opens, gets the lite page of the player (the
// player lite) from the app with `fetch`, makes each URL of it absolute (no `<base>`:
// Claude's CSP has `base-uri 'self'`), adds the `aula-start` element (the start of the player
// in the contract) and the script that says that the page runs as the first elements of its head, and plays it in a
// nested `srcdoc` frame with `sandbox="allow-scripts"`. Not a `blob:` document: it gets Claude's CSP, and Safari then
// refuses it, because the origin of the card is not in `frame-ancestors`. The player runs
// there, in an opaque origin. `App` reads only the messages of the host (`window.parent`), so the frame cannot call a
// tool or answer for the host. It can send
// only a `PlayerMessage`. When a file did not load, the card makes the player again, one time for each
// card that opens. When the frame does not say that the player started, the card shows an error. When the person pressed the write button, the card opens its text box, and sends the text to
// the chat as a message of the person. When the video paused, the card tells the agent the place.
// The card itself loads no script of the app and puts none of its HTML in its own
// document.

import {
  App,
  applyDocumentTheme,
  applyHostStyleVariables,
  type AppEventMap,
  type McpUiHostContext,
} from "@modelcontextprotocol/ext-apps";
import { type PlayerMessage, readPlayerMessage, START_ID, STARTED_SCRIPT } from "aula-contract";
import { settled } from "aula-contract/either";

import { timer } from "./timer.ts";
import { watchedParser, type Card, type Shown } from "./generated/contract.ts";
import {
  CARD_REFUSED,
  CARD_RESULT,
  cardView,
  element,
  type CardActions,
  type CardPlay,
  openedBy,
} from "./card-view.ts";

/** What a tool answers. */
type ToolResult = AppEventMap["toolresult"];

const app = new App({ name: "aula-cloud", version: "1.0.0" });

/** A chat can ask the person before it answers, so a request has no end: this is the longest time of a timer. */
const NO_END = { timeout: 2 ** 31 - 1 };

const text = (result: ToolResult): string =>
  result.content.flatMap((block) => (block.type === "text" ? [block.text] : [])).join("\n");

/** The theme and the style variables of the host on the page. The card (`main`) has a colour scheme of its own, for a host
 * that gives no theme: a colour that the host does not give must follow the theme too. */
function applyContext({ theme, styles }: McpUiHostContext): void {
  if (theme != null) {
    applyDocumentTheme(theme);
    document.querySelector("main")?.style.setProperty("color-scheme", theme);
  }
  if (styles?.variables != null) applyHostStyleVariables(styles.variables);
}

/** The line of a card that got no video: the chat or the person refused the call of the tool, or the app did. */
const noVideo = (card: Card, why: string): CardPlay => ({
  refused: `The card did not get the video. Open ${openedBy(card)}.\n${why}`,
});

/** The HTML of the player of the video of `card`, the state of a build that is not
 * ready, or why it does not play. */
async function playerFrame(card: Card): Promise<CardPlay> {
  const answer = await settled(app.callServerTool({ name: "watch", arguments: { link: card.link } }, NO_END));
  if (answer._tag === "Left") {
    return noVideo(card, answer.left instanceof Error ? answer.left.message : String(answer.left));
  }
  const result = answer.right;
  if (result.isError === true) return noVideo(card, text(result));
  const watched = watchedParser.safeParse(result.structuredContent);
  if (!watched.success) return { refused: `This card cannot read the answer of aula-cloud. Open ${openedBy(card)}.` };
  if (watched.data.state !== "ready") return { state: watched.data.state };
  const { player, start, still, paragraphs } = watched.data;
  const got = await settled(fetch(player));
  if (got._tag === "Left") return { refused: `${player}: ${String(got.left)}` };
  const page = got.right;
  if (!page.ok) return { refused: `${player}: HTTP ${String(page.status)}` };
  // An inert copy of the page: no script of it runs here, and it loads nothing. Claude's CSP has
  // `base-uri 'self'`, so the frame has no `<base>`: each URL of the page is made absolute.
  const parsed = new DOMParser().parseFromString(await page.text(), "text/html");
  for (const node of parsed.querySelectorAll("[src], [href]")) {
    for (const name of ["src", "href"]) {
      const value = node.getAttribute(name);
      if (value != null) node.setAttribute(name, new URL(value, player).href);
    }
  }
  // The picture of the video shows before each script of the player.
  const picture = parsed.createElement("img");
  picture.src = still;
  picture.alt = card.title;
  parsed.querySelector(".splash-still")?.append(picture);
  const data = parsed.createElement("script");
  data.id = START_ID;
  data.type = "application/json";
  // JSON in a script element: `<` as an escape, so that no `</script>` ends it.
  data.textContent = JSON.stringify(start).replaceAll("<", "\\u003c");
  const started = parsed.createElement("script");
  started.textContent = STARTED_SCRIPT;
  parsed.head.prepend(data, started);
  return { html: `<!doctype html>\n${parsed.documentElement.outerHTML}`, paragraphs };
}

/** The frames of the players, and what hears the messages of each. */
const players = new Map<HTMLIFrameElement, (message: PlayerMessage) => void>();

/** The content of a request to the chat: one text. */
const contentOf = (words: string) => [{ type: "text" as const, text: words }];

const actions: CardActions = {
  listen: (frame, heard) => {
    // The frames that the card does not show any more.
    for (const old of players.keys()) if (!old.isConnected) players.delete(old);
    players.set(frame, heard);
  },
  say: async (words) => {
    const answer = await settled(app.sendMessage({ role: "user", content: contentOf(words) }, NO_END));
    return answer._tag === "Right" && answer.right.isError !== true;
  },
  tell: (place) => {
    // The agent takes the newest line: a chat can have the cards of more than one call of `show`.
    const time = new Date().toTimeString().slice(0, 8);
    void app.updateModelContext({ content: contentOf(`${time} ${place}`) }, NO_END);
  },
  open: (link: string): void => {
    void app.openLink({ url: link }, NO_END);
  },
  play: playerFrame,
  after: timer(window),
};

function render(result: ToolResult): void {
  const list = document.querySelector("main");
  if (list == null) return;
  list.replaceChildren();
  if (result.isError === true) {
    list.append(element("p", `${CARD_RESULT} ${CARD_REFUSED} mt-2`, text(result)));
    return;
  }
  const { cards }: Shown = Object(result.structuredContent);
  for (const card of cards) list.append(cardView(card, actions));
}

/** A message of a window that is not the host: only one of the frame of a player does something. That frame runs the
 * code of a video. */
function fromPlayer(source: MessageEventSource | null | undefined, data: unknown): void {
  const player = [...players].find(([frame]) => source != null && frame.contentWindow === source);
  const message = readPlayerMessage(data);
  if (player != null && message != null) player[1](message);
}

window.addEventListener("message", (event) => {
  fromPlayer(event.source, event.data);
});

app.ontoolresult = render;
app.onhostcontextchanged = applyContext;
await app.connect();
applyContext(app.getHostContext() ?? {});
