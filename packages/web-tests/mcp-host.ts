// A host of MCP Apps, as Claude is one, for the view of the tool show of aula-cloud
// (tests/cloud.spec.ts). The page of the host is on one origin; it has a sandboxed frame on
// another origin (the sandbox proxy), which puts the HTML of `resources/read` into a `srcdoc`
// frame of its own. The proxy page has the CSP that Claude gives for the domains that the view
// declares (`cspOf`) as a header, and its `srcdoc` frame keeps it. The host
// and the view speak JSON-RPC over postMessage, through the proxy, which passes on only the
// messages of the view's own frame, as Claude does: the host answers `ui/initialize` with its style
// variables, sends the input and the result of the tool, keeps each `ui/open-link`, and answers
// and logs each `tools/call` (the card calls watch on Play), `ui/message` and `ui/update-model-context`.
import { expect, type FrameLocator, type Page, type Request } from "@playwright/test";

import { MEDIA, mcp } from "./cloud-setup.ts";

const HOST = "https://claude.test";
const SANDBOX = "https://sandbox.test";

/** The CSP that claude.ai gives a view that declares `resourceDomains: [media]` and
 * `connectDomains: [media]`, word for word as the probe of #2142 read it there, with the origins of
 * the test: `media` for the media origin, SANDBOX for the origin of the view, and HOST for
 * claude.ai in `frame-ancestors`. The view and each `blob:` frame and worker of it keep it. */
const cspOf = (media: string): string =>
  [
    "default-src 'self'",
    `script-src 'self' 'unsafe-inline' 'unsafe-eval' blob: data: ${media} https://assets.claude.ai`,
    `style-src 'self' 'unsafe-inline' ${media} https://assets.claude.ai`,
    `img-src 'self' data: blob: ${media} https://assets.claude.ai`,
    `connect-src 'self' ${SANDBOX} blob: data: ${media}`,
    `font-src 'self' data: ${media} https://assets.claude.ai`,
    `media-src 'self' blob: data: ${media} https://assets.claude.ai`,
    `worker-src 'self' blob: ${media} https://assets.claude.ai`,
    "frame-src blob: data:",
    "base-uri 'self'",
    "object-src 'none'",
    `frame-ancestors ${HOST} https://preview.claude.ai app://localhost`,
    "form-action 'self'",
    "upgrade-insecure-requests",
    "block-all-mixed-content",
  ].join("; ");

/** The result of a JSON-RPC call of the MCP server: a JSON answer, or a stream of server-sent
 * events with one message. */
export async function rpc(bearer: string, method: string, params: object): Promise<Record<string, unknown>> {
  const answer = await mcp(bearer, method, params);
  expect(answer.status).toBe(200);
  const body = await answer.text();
  const json =
    body
      .split("\n")
      .find((line) => line.startsWith("data: "))
      ?.slice("data: ".length) ?? body;
  return Object(Reflect.get(Object(JSON.parse(json)), "result"));
}

/** JSON in a script of a page. */
const inScript = (value: unknown): string => JSON.stringify(value).replaceAll("<", "\\u003c");

/** The page of the host: the proxy frame, and the messages of the view. */
const hostPage = (view: { html: string; input: object; result: object }) => `<!doctype html>
<html><body style="margin:0"><script>
const VIEW = ${inScript(view)};
const frame = document.createElement("iframe");
frame.sandbox = "allow-scripts allow-same-origin";
frame.style.cssText = "border:0;width:480px;height:10px";
const send = (message) => frame.contentWindow.postMessage({ jsonrpc: "2.0", ...message }, ${inScript(SANDBOX)});
const answer = async (id, run) => send({ id, result: await run() });
window.addEventListener("message", (event) => {
  if (event.source !== frame.contentWindow) return;
  const { id, method, params } = event.data;
  if (method === "ui/notifications/sandbox-proxy-ready") {
    send({ method: "ui/notifications/sandbox-resource-ready", params: { html: VIEW.html } });
  } else if (method === "ui/initialize") {
    void answer(id, async () => ({
      protocolVersion: params.protocolVersion,
      hostInfo: { name: "test-host", version: "1.0.0" },
      hostCapabilities: { openLinks: {}, serverTools: {}, updateModelContext: {} },
      hostContext: {
        theme: "dark",
        displayMode: "inline",
        styles: { variables: { "--color-background-primary": "rgb(31, 30, 29)", "--color-text-primary": "rgb(250, 249, 245)" } },
      },
    }));
  } else if (method === "ui/notifications/initialized") {
    send({ method: "ui/notifications/tool-input", params: { arguments: VIEW.input } });
    send({ method: "ui/notifications/tool-result", params: VIEW.result });
  } else if (method === "tools/call") {
    void answer(id, () => window.hostToolCall(params));
  } else if (method === "ui/open-link") {
    void answer(id, async () => (await window.hostOpenLink(params.url), {}));
  } else if (method === "ui/message") {
    void answer(id, async () => (await window.hostMessage(params), {}));
  } else if (method === "ui/update-model-context") {
    void answer(id, async () => (await window.hostModelContext(params), {}));
  } else if (method === "ui/notifications/size-changed") {
    frame.style.height = params.height + "px";
  }
});
frame.src = ${inScript(`${SANDBOX}/proxy.html`)};
document.body.append(frame);
</script></body></html>`;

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
type Content = { text?: string | null | undefined }[];

/** The text of `content`. */
const textOf = (content: Content | null | undefined): string =>
  (content ?? []).map((block) => block.text ?? "").join("\n");

/** What the view asked of the host. */
export interface HostLog {
  /** The URL of each `ui/open-link`. */
  readonly opened: string[];
  /** Each `tools/call`, with its result. */
  readonly calls: { params: unknown; result: Record<string, unknown> }[];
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

/** Calls the tool show with `links`, as Claude does, and shows its view in the host on `page`.
 * Gives the view and the log of the host. */
export async function showInHost(
  page: Page,
  bearer: string,
  links: string[],
): Promise<{ view: FrameLocator; log: HostLog }> {
  const tools = await rpc(bearer, "tools/list", {});
  const listed: unknown = Reflect.get(tools, "tools");
  const show: unknown = (Array.isArray(listed) ? listed : []).find(
    (one) => Reflect.get(Object(one), "name") === "show",
  );
  const uri: unknown = Reflect.get(
    Object(Reflect.get(Object(Reflect.get(Object(show), "_meta")), "ui")),
    "resourceUri",
  );
  expect(uri).toBe("ui://aula-cloud/videos.html");
  const read = await rpc(bearer, "resources/read", { uri });
  const contents: unknown = Reflect.get(read, "contents");
  const resource: unknown = Array.isArray(contents) ? contents[0] : null;
  expect(Reflect.get(Object(resource), "mimeType")).toBe("text/html;profile=mcp-app");
  // The view may load and fetch the files of the media origin, and nothing more.
  const declared = { resourceDomains: [MEDIA], connectDomains: [MEDIA] };
  expect(Reflect.get(Object(Reflect.get(Object(Reflect.get(Object(resource), "_meta")), "ui")), "csp")).toEqual(
    declared,
  );
  const input = { links };
  const result = await rpc(bearer, "tools/call", { name: "show", arguments: input });
  expect(result["isError"], JSON.stringify(result)).not.toBe(true);

  const log: HostLog = { opened: [], calls: [], messages: [], context: [], requests: [], blocked: [] };
  await page.exposeFunction("hostToolCall", async (params: { name: string; arguments: object }) => {
    const answer = await rpc(bearer, "tools/call", params);
    log.calls.push({ params, result: answer });
    return answer;
  });
  await page.exposeFunction("hostOpenLink", (url: string) => {
    log.opened.push(url);
  });
  await page.exposeFunction("hostMessage", (params: { role: string; content?: Content | null | undefined }) => {
    log.messages.push({ role: params.role, text: textOf(params.content) });
  });
  await page.exposeFunction("hostModelContext", (params: { content?: Content | null | undefined }) => {
    log.context.push(textOf(params.content));
  });
  page.on("request", (request: Request) => {
    const url = request.url();
    const own = [`${HOST}/`, `${SANDBOX}/`, "blob:", "data:"].some((start) => url.startsWith(start));
    if (!own) log.requests.push(url);
  });
  page.on("console", (message) => {
    if (message.text().includes("violates the following Content Security Policy")) log.blocked.push(message.text());
  });
  // The host and the proxy are documents that Playwright fulfills: Chromium gives them the public
  // address space, so its Local Network Access check blocks their fetches of the media origin on
  // loopback (claude.ai and a real media origin are both public). Allow those fetches, from the
  // proxy, the card's `blob:` frame and its workers.
  await page.context().grantPermissions(["local-network-access"]);
  await page.route(`${HOST}/**`, (route) =>
    route.fulfill({
      contentType: "text/html",
      body: hostPage({ html: String(Reflect.get(Object(resource), "text")), input, result }),
    }),
  );
  await page.route(`${SANDBOX}/**`, (route) =>
    route.fulfill({
      headers: { "Content-Type": "text/html", "Content-Security-Policy": cspOf(MEDIA) },
      body: proxyPage,
    }),
  );
  await page.goto(`${HOST}/`);
  return { view: page.frameLocator("iframe").frameLocator("iframe"), log };
}
