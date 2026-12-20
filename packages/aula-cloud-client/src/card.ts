// The view of the tool show in the chat of Claude (MCP Apps): a card of each video. It speaks
// JSON-RPC with the host over postMessage. The link Open in the app asks the host to open the link
// (`ui/open-link`). The card does not publish.
//
// A click on Play calls the tool watch through the host, gets the lite page of the player (the
// player lite) from the media origin with `fetch`, makes each URL of it absolute (no `<base>`:
// Claude's CSP has `base-uri 'self'`), adds the `aula-lite` element (the lite start data of
// contract 1: the site, the video and its page) as the first element of its head, and plays it in a
// nested frame of a `blob:` document with `sandbox="allow-scripts"`. The code of the video runs
// there, in an opaque origin:
// the card handles only the messages of the host (`window.parent`), so that frame cannot call a
// tool. The card itself loads no script of the media origin and puts none of its HTML in its own
// document.

import type { Card, LiteStart } from "aula-cloud-core";

import { CARD_REFUSED, CARD_RESULT, cardView, element, type CardActions } from "./card-view.ts";

/** What a tool call answers: its text, and whether it refused. */
interface ToolResult<T = { readonly cards?: readonly Card[] | null | undefined }> {
  readonly content?: readonly { readonly type: string; readonly text?: string | null | undefined }[] | null | undefined;
  readonly structuredContent?: T | null | undefined;
  readonly isError?: boolean | null | undefined;
}

/** What watch gives: the state of the build, and when it is ready, the URL of the lite page of its
 * player and the lite start data of the video. */
interface Watched {
  readonly state?: "ready" | "loading" | "error" | null | undefined;
  readonly player?: string | null | undefined;
  readonly start?: LiteStart | null | undefined;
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
  const result: ToolResult<Watched> = Object(answer.result);
  if (result.isError === true) return { refused: text(result) };
  const state = result.structuredContent?.state;
  if (state === "loading" || state === "error") return { state };
  const start = result.structuredContent?.start;
  const player = result.structuredContent?.player;
  if (start == null || player == null) return { refused: "watch gave no URL of the video" };
  const page = await fetch(player);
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

const actions: CardActions = {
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

// Only the host: never the nested frame of a player, which runs the code of a video.
window.addEventListener("message", (event) => {
  if (event.source !== host) return;
  const message: unknown = event.data;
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
