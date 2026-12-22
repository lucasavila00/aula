// A server on a free port of this machine, for the tests of the network of `run(args, host)`.
import { once } from "node:events";
import http from "node:http";
import type { AddressInfo } from "node:net";

export interface TestServer extends AsyncDisposable {
  url: string;
}

/** Starts a server that answers with `answer`. A second dispose does nothing. */
export async function startServer(
  answer: (request: http.IncomingMessage, response: http.ServerResponse) => Promise<void>,
): Promise<TestServer> {
  const server = http.createServer((request, response) => void answer(request, response));
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the address of a server that listens on a port
  const { port } = server.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${String(port)}`,
    [Symbol.asyncDispose]: async () => {
      if (!server.listening) return;
      server.closeAllConnections();
      server.close();
      await once(server, "close");
    },
  };
}
