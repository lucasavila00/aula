// The view of the tool show in the chat of Claude (MCP Apps): a card of each video. It speaks
// JSON-RPC with the host over postMessage, and makes no request of its own (the host's CSP blocks
// every one). The Watch link asks the host to open the link (`ui/open-link`). The card has no
// buttons and does not publish. The player does not run here: it needs a frame of the media origin
// (`frameDomains`), which Claude gives a custom connector only in some organizations.

import type { Card } from "aula-cloud-core";

import { cardView, element, type CardActions } from "./card-view.ts";
import { probePanel, type ProbeFiles } from "./probe.ts";

/** What a tool call answers: its text, and whether it refused. */
interface ToolResult {
  readonly content?: readonly { readonly type: string; readonly text?: string | null | undefined }[] | null | undefined;
  readonly structuredContent?:
    | {
        readonly cards?: readonly Card[] | null | undefined;
        readonly probe?: ProbeFiles | null | undefined;
      }
    | null
    | undefined;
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

const text = (result: ToolResult): string =>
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

const actions: CardActions = {
  open: (link: string): void => {
    void request("ui/open-link", { url: link });
  },
};

function render(result: ToolResult): void {
  const list = document.querySelector("main");
  if (list == null) return;
  list.replaceChildren();
  if (result.isError === true) {
    list.append(element("p", "result refused", text(result)));
    return;
  }
  for (const card of result.structuredContent?.cards ?? []) list.append(cardView(card, actions));
  // Spike #2142: the probe of the nested frame.
  const probe = result.structuredContent?.probe;
  if (probe == null) {
    list.append(element("p", "result refused", "Probe: show gave no player files for this video."));
  } else {
    list.append(probePanel(probe, (name) => request("tools/call", { name, arguments: {} })));
  }
}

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
