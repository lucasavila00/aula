// The view of the tool show in the chat of Claude (MCP Apps): a card of each video. It speaks
// JSON-RPC with the host over postMessage. The link Open in the app asks the host to open the link
// (`ui/open-link`). The card does not publish.
//
// A click on Play calls the tool watch through the host, gets the lite page of the player (the
// player lite) from the media origin with `fetch`, makes each URL of it absolute (no `<base>`:
// Claude's CSP has `base-uri 'self'`), adds the `aula-lite` element (the lite start data of
// contract 1: the site, the video and its page) as the first element of its head, and plays it in a
// nested frame of a `blob:` document with `sandbox="allow-scripts"`. The code of the video runs
// there, in an opaque origin. A message of that frame never goes to the code that reads the messages
// of the host (`window.parent`), so the frame cannot call a tool or answer for the host. It can say
// only that a file did not load (`PlayerMessage` of contract 1): the card then makes the player
// again, one time for each click on Play. The card itself loads no script of the media origin and puts none of its HTML in its own
// document.

import { type Card, Parsers, readPlayerMessage } from "aula-cloud-core";
import { settled } from "aula-engine/errors";

import { CARD_REFUSED, CARD_RESULT, cardView, element, type CardActions } from "./card-view.ts";

/** What a tool call answers: its text, and whether it refused. */
interface ToolResult<T = { readonly cards?: readonly Card[] | null | undefined }> {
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

/** The `blob:` document of the player of the video of `link`, the state of a build that is not
 * ready, or why it does not play. */
async function playerFrame(
  link: string,
): Promise<{ readonly frame: string } | { readonly state: "loading" | "error" } | { readonly refused: string }> {
  const answer = await request("tools/call", { name: "watch", arguments: { link } });
  if (answer.error != null) return { refused: answer.error.message ?? "the host refused the call of watch" };
  const result: ToolResult<unknown> = Object(answer.result);
  if (result.isError === true) return { refused: text(result) };
  // The card of an open chat can be older than aula-cloud.
  const watched = Parsers.Watched.safeParse(result.structuredContent);
  if (!watched.success)
    return { refused: "This card cannot read the answer of aula-cloud. Open the video in the app." };
  if (watched.data.state !== "ready") return { state: watched.data.state };
  const { player, start } = watched.data;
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
  return { frame: URL.createObjectURL(new Blob([html], { type: "text/html" })) };
}

/** The frames of the players that can say that a file did not load, each one time. */
const players = new Map<HTMLIFrameElement, () => void>();

const actions: CardActions = {
  missing: (frame, then) => {
    // The frames that the card does not show any more.
    for (const old of players.keys()) if (!old.isConnected) players.delete(old);
    players.set(frame, then);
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
    list.append(element("p", `${CARD_RESULT} ${CARD_REFUSED}`, text(result)));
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

/** A message of a window that is not the host: the only one that does something is of the frame of
 * a player, whose file did not load. That frame runs the code of a video. */
function fromPlayer(source: MessageEventSource | null | undefined, data: unknown): void {
  const player = [...players].find(([frame]) => source != null && frame.contentWindow === source);
  if (player == null || readPlayerMessage(data)?.type !== "aula-file-missing") return;
  const [frame, then] = player;
  players.delete(frame);
  then();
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
