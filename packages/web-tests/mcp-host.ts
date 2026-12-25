// The view of the tool show of aula-cloud in a chat (tests/cloud.spec.ts): what Claude reads from the MCP server, in the
// host of chat-host.ts.
import { expect, type Page } from "@playwright/test";

import { showInChat } from "./chat-host.ts";
import { MEDIA, mcp } from "./cloud-setup.ts";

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

/** Calls the tool show with `links`, as Claude does, and shows its view in the host on `page`.
 * Gives the view and the log of the host. */
export async function showInHost(page: Page, bearer: string, links: string[]) {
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

  return showInChat(page, {
    html: String(Reflect.get(Object(resource), "text")),
    input,
    result,
    media: MEDIA,
    call: (params) => rpc(bearer, "tools/call", params),
  });
}
