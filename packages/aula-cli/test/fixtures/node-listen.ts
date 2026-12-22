// The HTTP server of `aula dev` in a test (`ListenCapability`), with `node:http`: only the socket and the
// protocol. The answers are those of src/dev/server.ts.

import { once } from "node:events";
import { createServer, type ServerResponse } from "node:http";

import type { ServerAnswer, Listen } from "../../src/capabilities.ts";

function send(response: ServerResponse, { status, headers, body }: ServerAnswer): void {
  response.writeHead(status, headers);
  if (typeof body !== "function") {
    response.end(body);
    return;
  }
  const gone = Promise.withResolvers<void>();
  response.on("close", gone.resolve);
  body({
    write: (text) => void response.write(text),
    end: () => void response.end(),
    gone: gone.promise,
  });
}

/** Serves HTTP with `node:http`. */
export const nodeListen: Listen = async (host, port, answer) => {
  const server = createServer((request, response) => {
    void answer({ method: request.method ?? "GET", target: request.url ?? "/" }).then((got) => send(response, got));
  });
  server.listen(port, host);
  await once(server, "listening");
  const address = server.address();
  return {
    port: typeof address === "object" && address != null ? address.port : port,
    close: async () => {
      const closed = once(server, "close");
      server.close();
      server.closeAllConnections();
      await closed;
    },
  };
};
