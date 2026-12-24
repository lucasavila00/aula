// The view of the tool show in the chat of Claude (MCP Apps): a card of each video. It speaks
// JSON-RPC with the host over postMessage. The button of a card asks the host to open its
// link (`ui/open-link`). The card does not publish.
//
// A click on Play calls the tool watch through the host, gets the lite page of the player (the
// player lite) from the media origin with `fetch`, makes each URL of it absolute (no `<base>`:
// Claude's CSP has `base-uri 'self'`), adds the `aula-lite` element (the lite start data of
// the contract: the site, the video and its page) as the first element of its head, and plays it in a
// nested frame of a `blob:` document with `sandbox="allow-scripts"`. The code of the video runs
// there, in an opaque origin. A message of that frame never goes to the code that reads the messages
// of the host (`window.parent`), so the frame cannot call a tool or answer for the host. It can send
// only a `PlayerMessage` of its own contract. When a file did not load, the card makes the player again, one time for each
// click on Play. When the person pressed the comment button, the card opens its text box, and sends the text to
// the chat as a message of the person (`ui/message`). When the video paused, the card tells the agent the place
// (`ui/update-model-context`). The card itself loads no script of the media origin and puts none of its HTML in its own
// document.

import { type PlayerMessage, readPlayerMessage } from "aula-engine/contract";
import { settled } from "aula-engine/errors";

import { watchedParser, type Card, type Shown } from "./generated/contract.ts";
import {
  buttonOf,
  CARD_REFUSED,
  CARD_RESULT,
  cardView,
  element,
  type CardActions,
  type CardPlay,
} from "./card-view.ts";

/** What a tool call answers: its text, and whether it refused. */
interface ToolResult<T = Shown> {
  readonly content?: readonly { readonly type: string; readonly text?: string | null | undefined }[] | null | undefined;
  readonly structuredContent?: T | null | undefined;
  readonly isError?: boolean | null | undefined;
}

/** A JSON-RPC answer of the host. */
interface Answer {
  readonly result: unknown;
  readonly error?: { readonly message?: string | null | undefined } | null | undefined;
}

const host = window.parent;
const waiting = new Map<number, (message: Answer) => void>();
let next = 1;

function request(method: string, params: object): Promise<Answer> {
  const id = next++;
  const { promise, resolve } = Promise.withResolvers<Answer>();
  waiting.set(id, resolve);
  host.postMessage({ jsonrpc: "2.0", id, method, params }, "*");
  return promise;
}

const notify = (method: string, params: object): void => {
  host.postMessage({ jsonrpc: "2.0", method, params }, "*");
};

const text = (result: ToolResult<unknown>): string =>
  (result.content ?? [])
    .flatMap((block) => (block.type === "text" && block.text != null ? [block.text] : []))
    .join("\n");

/** The host's style variables (light or dark) on the page. */
function applyContext(context: unknown): void {
  const theme: unknown = Reflect.get(Object(context), "theme");
  if (theme === "light" || theme === "dark") document.documentElement.style.colorScheme = theme;
  const variables: unknown = Reflect.get(Object(Reflect.get(Object(context), "styles")), "variables");
  for (const [name, value] of Object.entries(Object(variables))) {
    if (typeof value === "string") document.documentElement.style.setProperty(name, value);
  }
}

/** The `blob:` document of the player of the video of `card`, the state of a build that is not
 * ready, or why it does not play. */
async function playerFrame(card: Card): Promise<CardPlay> {
  const answer = await request("tools/call", { name: "watch", arguments: { link: card.link } });
  if (answer.error != null) return { refused: answer.error.message ?? "the host refused the call of watch" };
  const result: ToolResult<unknown> = Object(answer.result);
  if (result.isError === true) return { refused: text(result) };
  const watched = watchedParser.safeParse(result.structuredContent);
  if (!watched.success) return { refused: `This card cannot read the answer of aula-cloud. Press ${buttonOf(card)}.` };
  if (watched.data.state !== "ready") return { state: watched.data.state };
  const { player, start, sentences } = watched.data;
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
  const lite = parsed.createElement("script");
  lite.id = "aula-lite";
  lite.type = "application/json";
  // JSON in a script element: `<` as an escape, so that no `</script>` ends it.
  lite.textContent = JSON.stringify(start).replaceAll("<", "\\u003c");
  parsed.head.prepend(lite);
  const html = `<!doctype html>\n${parsed.documentElement.outerHTML}`;
  return { frame: URL.createObjectURL(new Blob([html], { type: "text/html" })), sentences };
}

/** The frames of the players, and what hears the messages of each. */
const players = new Map<HTMLIFrameElement, (message: PlayerMessage) => void>();

/** The content of a request to the chat: one text. */
const contentOf = (words: string) => [{ type: "text", text: words }];

const actions: CardActions = {
  listen: (frame, heard) => {
    // The frames that the card does not show any more.
    for (const old of players.keys()) if (!old.isConnected) players.delete(old);
    players.set(frame, heard);
  },
  say: async (words) => {
    const answer = await request("ui/message", { role: "user", content: contentOf(words) });
    return answer.error == null && Reflect.get(Object(answer.result), "isError") !== true;
  },
  tell: (place) => {
    // The agent takes the newest line: a chat can have the cards of more than one call of `show`.
    const time = new Date().toTimeString().slice(0, 8);
    void request("ui/update-model-context", { content: contentOf(`${time} ${place}`) });
  },
  open: (link: string): void => {
    void request("ui/open-link", { url: link });
  },
  play: playerFrame,
};

function render(result: ToolResult): void {
  const list = document.querySelector("main");
  if (list == null) return;
  list.replaceChildren();
  if (result.isError === true) {
    list.append(element("p", `${CARD_RESULT} ${CARD_REFUSED} mt-2`, text(result)));
    return;
  }
  for (const card of result.structuredContent?.cards ?? []) list.append(cardView(card, actions));
}

/** A message of the host. */
function fromHost(message: unknown): void {
  const id: unknown = Reflect.get(Object(message), "id");
  const method: unknown = Reflect.get(Object(message), "method");
  const params: unknown = Reflect.get(Object(message), "params");
  if (typeof id === "number" && method == null) {
    waiting.get(id)?.(Object(message));
    waiting.delete(id);
  } else if (method === "ui/notifications/tool-result") {
    render(Object(params));
  } else if (method === "ui/notifications/host-context-changed") {
    applyContext(params);
  }
}

/** A message of a window that is not the host: only one of the frame of a player does something. That frame runs the
 * code of a video. */
function fromPlayer(source: MessageEventSource | null | undefined, data: unknown): void {
  const player = [...players].find(([frame]) => source != null && frame.contentWindow === source);
  const message = readPlayerMessage(data);
  if (player != null && message != null) player[1](message);
}

window.addEventListener("message", (event) => {
  if (event.source === host) fromHost(event.data);
  else fromPlayer(event.source, event.data);
});

// The height of the view fits its content.
new ResizeObserver(() => {
  const { width, height } = document.documentElement.getBoundingClientRect();
  notify("ui/notifications/size-changed", { width: Math.ceil(width), height: Math.ceil(height) });
}).observe(document.documentElement);

void request("ui/initialize", {
  appInfo: { name: "aula-cloud", version: "1.0.0" },
  appCapabilities: {},
  protocolVersion: "2026-01-26",
}).then((answer) => {
  applyContext(Reflect.get(Object(answer.result), "hostContext"));
  notify("ui/notifications/initialized", {});
});
