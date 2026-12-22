// The network of a host (`Host.fetch`) as the `fetch` of the commands (`HttpCapability`).

import { parseJson } from "aula-engine";
import type { Http } from "aula-engine/capability";

import type { Host, HostResponse } from "./host.ts";

/** The part of a `Response` that aula reads: a bare V8 context has no `Response`. */
function responseOf({ status, headers, body }: HostResponse): Response {
  const text = async (): Promise<string> => new TextDecoder().decode(body);
  const json = async (): Promise<unknown> => {
    const read = parseJson(await text());
    if (read._tag === "Left") throw read.left;
    return read.right;
  };
  const response = {
    ok: status >= 200 && status <= 299,
    status,
    headers: { get: (name: string) => headers[name.toLowerCase()] },
    arrayBuffer: async () => body.slice().buffer,
    text,
    json,
  };
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the part of a `Response` that aula reads
  return response as unknown as Response;
}

/** The `fetch` of the commands on `host`. */
export function hostHttp(host: Pick<Host, "fetch">): Http {
  return async (url, init) => {
    const body = init?.body;
    return responseOf(
      await host.fetch(url, {
        method: init?.method ?? "GET",
        headers: init?.headers ?? {},
        body: typeof body === "string" ? new TextEncoder().encode(body) : body,
      }),
    );
  };
}
