// A chat that shows a view of MCP Apps, as Claude does: cloud.spec.ts shows the view of a real server in it
// (mcp-host.ts), and cloud-app.spec.ts shows the card with answers of its own. The page of the host is on one origin
// (chat-host/page.ts, with `AppBridge` of the official package). It has a sandboxed frame on another origin
// (the sandbox proxy), which puts the HTML of the view into a `srcdoc` frame of its own. The proxy page has the CSP
// that Claude gives for the domains that the view declares (`cspOf`) as a header, and its `srcdoc` frame keeps it. The
// proxy passes on only the messages of the view's own frame, as Claude does.
import { fileURLToPath } from "node:url";

import type { FrameLocator, Page, Request } from "@playwright/test";
import { build } from "rolldown";

// Playwright answers each request to these two origins. They are on loopback, as the app of the test is: each browser takes
// them for secure, and Firefox and WebKit then let them load the app over HTTP.
const HOST = "http://localhost:4001";
const SANDBOX = "http://127.0.0.1:4002";

/** The CSP that claude.ai gives a view that declares `resourceDomains: [app]` and
 * `connectDomains: [app]`, as the probe of #2142 read it there, with the origins of
 * the test: `app` for the app, SANDBOX for the origin of the view, and HOST for
 * claude.ai in `frame-ancestors`. It has no `upgrade-insecure-requests` and no `block-all-mixed-content`: the app of the
 * test has no HTTPS. The view and each frame and `blob:` worker of it keep it. */
const cspOf = (app: string): string =>
  [
    "default-src 'self'",
    `script-src 'self' 'unsafe-inline' 'unsafe-eval' blob: data: ${app} https://assets.claude.ai`,
    `style-src 'self' 'unsafe-inline' ${app} https://assets.claude.ai`,
    `img-src 'self' data: blob: ${app} https://assets.claude.ai`,
    `connect-src 'self' ${SANDBOX} blob: data: ${app}`,
    `font-src 'self' data: ${app} https://assets.claude.ai`,
    `media-src 'self' blob: data: ${app} https://assets.claude.ai`,
    `worker-src 'self' blob: ${app} https://assets.claude.ai`,
    "frame-src blob: data:",
    "base-uri 'self'",
    "object-src 'none'",
    `frame-ancestors ${HOST} https://preview.claude.ai app://localhost`,
    "form-action 'self'",
  ].join("; ");

/** The page of the sandbox proxy: it puts the view into its own frame, and passes the other
 * messages on: those of the host to the view, and only those of the view's frame to the host. */
const proxyPage = `<!doctype html>
<html><body style="margin:0"><script>
let inner = null;
window.addEventListener("message", (event) => {
  if (event.source === window.parent) {
    if (event.data.method === "ui/notifications/sandbox-resource-ready") {
      inner = document.createElement("iframe");
      inner.sandbox = "allow-scripts allow-same-origin";
      inner.style.cssText = "border:0;width:100%;height:100vh";
      inner.srcdoc = event.data.params.html;
      document.body.append(inner);
    } else {
      inner?.contentWindow.postMessage(event.data, "*");
    }
  } else if (inner != null && event.source === inner.contentWindow) {
    window.parent.postMessage(event.data, "*");
  }
});
window.parent.postMessage({ jsonrpc: "2.0", method: "ui/notifications/sandbox-proxy-ready", params: {} }, "*");
</script></body></html>`;

/** The content blocks of a request of the view. */
type Content = { type: string; text?: string | null | undefined }[];

/** The text of `content`. */
const textOf = (content: Content | null | undefined): string =>
  (content ?? []).map((block) => block.text ?? "").join("\n");

/** What the view asked of the host. */
interface HostLog {
  /** The URL of each `ui/open-link`. */
  readonly opened: string[];
  /** Each `tools/call`, with its result. */
  readonly calls: { params: ToolCall; result: unknown }[];
  /** The role and the text of each `ui/message`. */
  readonly messages: { role: string; text: string }[];
  /** The text of each `ui/update-model-context`. */
  readonly context: string[];
  /** Each request of the view, its nested frame and their workers: each URL but those of the host
   * and of the sandbox proxy, and `blob:` and `data:` URLs. */
  readonly requests: string[];
  /** Each message of the console of the page about a request or script that the CSP blocked. */
  readonly blocked: string[];
}

/** A call of a tool by the view. */
interface ToolCall {
  readonly name: string;
  readonly arguments?: object | null | undefined;
}

/** What the page of the host gets from the test. */
export interface ChatPage {
  /** The view: the HTML of `resources/read`. */
  readonly html: string;
  /** The arguments of the tool of the view, and its result. */
  readonly input: Record<string, unknown>;
  readonly result: unknown;
  /** The chat answers a message of the view only at `takeMessage`. */
  readonly holdsMessages: boolean;
  /** The URL of the sandbox proxy. */
  readonly sandbox: string;
}

/** What the page of the host calls in the test. */
export interface ChatCalls {
  hostToolCall(call: ToolCall): Promise<unknown>;
  hostOpenLink(url: string): Promise<void>;
  hostMessage(message: { role: string; content?: Content | null | undefined }): Promise<void>;
  hostModelContext(update: { content?: Content | null | undefined }): Promise<void>;
}

/** The view that a test shows. */
export interface ChatView extends Pick<ChatPage, "html" | "input" | "result"> {
  /** The origin of the app, which the view declares. */
  readonly app: string;
  readonly holdsMessages?: boolean | null | undefined;
  /** The answer to a call of a tool by the view. */
  readonly call: (call: ToolCall) => unknown;
}

let script: Promise<string> | null | undefined = null;

/** The script of the page of the host, with the package in it. */
async function hostScript(): Promise<string> {
  const { output } = await build({
    input: fileURLToPath(new URL("chat-host/page.ts", import.meta.url)),
    platform: "browser",
    transform: { target: "es2024" },
    write: false,
    output: { format: "esm", codeSplitting: false },
  });
  return output[0].code;
}

/** Shows a view in the chat on `page`. Gives the view, the log of the host, and what the chat does later. */
export async function showInChat(page: Page, shown: ChatView) {
  const { html, input, result, app, call } = shown;
  const log: HostLog = { opened: [], calls: [], messages: [], context: [], requests: [], blocked: [] };
  const calls: { [K in keyof ChatCalls]: (...args: Parameters<ChatCalls[K]>) => unknown } = {
    hostToolCall: async (params) => {
      const answer = await call(params);
      log.calls.push({ params, result: answer });
      return answer;
    },
    hostOpenLink: (url) => {
      log.opened.push(url);
    },
    hostMessage: (message) => {
      log.messages.push({ role: message.role, text: textOf(message.content) });
    },
    hostModelContext: (update) => {
      log.context.push(textOf(update.content));
    },
  };
  for (const [name, run] of Object.entries(calls)) await page.exposeFunction(name, run);
  page.on("request", (request: Request) => {
    const url = request.url();
    const own = [`${HOST}/`, `${SANDBOX}/`, "blob:", "data:"].some((start) => url.startsWith(start));
    if (!own) log.requests.push(url);
  });
  page.on("console", (message) => {
    if (message.text().includes("violates the following Content Security Policy")) log.blocked.push(message.text());
  });
  // The host and the proxy are documents that Playwright fulfills: Chromium gives them the public
  // address space, so its Local Network Access check blocks their fetches of the app on
  // loopback (claude.ai and a real app are both public). Allow those fetches, from the
  // proxy, the card's nested frame and its workers. The other browsers do not know this permission.
  if (page.context().browser()?.browserType().name() === "chromium")
    await page.context().grantPermissions(["local-network-access"]);
  script ??= hostScript();
  const code = await script;
  const data: ChatPage = {
    html,
    input,
    result,
    holdsMessages: shown.holdsMessages ?? false,
    sandbox: `${SANDBOX}/proxy.html`,
  };
  await page.route(`${HOST}/**`, (route) =>
    new URL(route.request().url()).pathname === "/host.js"
      ? route.fulfill({ contentType: "text/javascript", body: code })
      : route.fulfill({
          contentType: "text/html; charset=utf-8",
          body: `<!doctype html><html><body style="margin:0"><script id="chat" type="application/json">${JSON.stringify(data).replaceAll("<", "\\u003c")}</script><script type="module" src="/host.js"></script></body></html>`,
        }),
  );
  await page.route(`${SANDBOX}/**`, (route) =>
    route.fulfill({
      headers: { "Content-Type": "text/html", "Content-Security-Policy": cspOf(app) },
      body: proxyPage,
    }),
  );
  await page.goto(`${HOST}/`);
  const view: FrameLocator = page.frameLocator("iframe").frameLocator("iframe");
  return {
    view,
    log,
    /** Answers the message that the chat holds (`holdsMessages`). */
    takeMessage: async (): Promise<void> => {
      await page.waitForFunction(() => window.takeMessage != null);
      await page.evaluate(() => {
        window.takeMessage?.();
        window.takeMessage = null;
      });
    },
    setTheme: (theme: "light" | "dark"): Promise<void> =>
      page.evaluate((one) => {
        window.setTheme(one);
      }, theme),
  };
}
