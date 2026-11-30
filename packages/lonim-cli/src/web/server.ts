// `lonim web`: the web app (packages/lonim-web-node, which Vite builds into web/app/) for the
// workspace, served on 127.0.0.1. The app builds and plays the videos in the browser; this
// server gives it the workspace's files and the narration.
//
// Routes (every `GET` route answers `HEAD` too):
// - `GET /` and `GET /assets/<file>`: the app.
// - `GET /files/<path>`: a file of the workspace, by its path from the workspace root. Paths
//   with a part that starts with `.` are refused.
// - `GET /folders/<path>`: the names of a workspace folder's subfolders (`Folders`, JSON).
// - `POST /speak`: the narration API. The body is a `SpeakRequest` (JSON: `text`, `speed`); the
//   answer is a `SpeakAnswer` (JSON: `sample_rate`, `samples` as base64 32-bit little-endian
//   floats, `words` with their start and end in seconds). Kokoro v1.0 with the `bf_emma` voice
//   speaks it (narrate.py), one text at a time, each under the host's heavy lock. The route
//   allows any origin (CORS), so the GitHub Pages build of the app can narrate with a local
//   `lonim web`.

import { once } from "node:events";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { join } from "node:path";

import type { Capabilities } from "@beff/diy";

import type { EnvCapability, FsCapability, LocksCapability, LogCapability, SpawnCapability } from "../capabilities.ts";
import { type Speaker, startSpeaker } from "../narrate.ts";
import { Parsers } from "../parsers.ts";
import type { Workspace } from "../project.ts";
import { asset } from "./page.ts";
import type { Folders, SpeakAnswer } from "./types.ts";

type WebCapabilities = Capabilities<EnvCapability | FsCapability | LocksCapability | LogCapability | SpawnCapability>;

/** The largest `POST /speak` body, in bytes. */
const MAX_BODY = 1 << 20;

/** The CORS headers of the narration route. */
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
  "Access-Control-Allow-Private-Network": "true",
};

/** Serves the app on `127.0.0.1:<port>` (0 picks a free port) until `stop` aborts (the CLI
 * aborts it on SIGINT or SIGTERM). */
export async function serve(
  capabilities: WebCapabilities,
  options: { workspace: Workspace; port: number; stop: AbortSignal },
): Promise<void> {
  const narration = narrator(capabilities, join(options.workspace.output, ".speech"));
  const server = createServer((request, response) => {
    answer(capabilities, options.workspace, narration, request, response).catch((error: unknown) => {
      const message = error instanceof Error ? error.message : String(error);
      capabilities.log.err(`lonim web: ${request.url ?? ""}: ${message}`);
      if (!response.headersSent) send(request, response, `${message}\n`, "text/plain", 500, CORS);
      else response.destroy();
    });
  });
  server.listen(options.port, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  const port = typeof address === "object" && address !== null ? address.port : options.port;
  capabilities.log.out(`lonim web: open http://127.0.0.1:${String(port)}/ in a browser (Ctrl-C stops it)`);
  // Stopping closes the server and the requests held open; serve then resolves.
  options.stop.addEventListener("abort", () => {
    server.close();
    server.closeAllConnections();
  });
  await once(server, "close");
  await narration.close();
}

/** The narration: one Kokoro process, started on the first request; one text at a time,
 * each under the heavy lock, so other heavy jobs can run between two texts. */
function narrator(
  capabilities: WebCapabilities,
  folder: string,
): { speak(text: string, speed: number): Promise<SpeakAnswer>; close(): Promise<void> } {
  let speaker: Speaker | null = null;
  let queue: Promise<unknown> = Promise.resolve();
  const speak = async (text: string, speed: number): Promise<SpeakAnswer> => {
    const release = await capabilities.locks.heavy({
      onWait: () => {
        capabilities.log.out("lonim web: waiting for lock 'heavy'");
      },
    });
    try {
      speaker ??= await startSpeaker(capabilities, folder);
      const spoken = await speaker.speak(text, speed);
      const bytes = new Uint8Array(spoken.samples.buffer, spoken.samples.byteOffset, spoken.samples.byteLength);
      return { sample_rate: spoken.sampleRate, samples: Buffer.from(bytes).toString("base64"), words: spoken.words };
    } finally {
      await release();
    }
  };
  return {
    speak: (text, speed) => {
      const next = queue.then(() => speak(text, speed));
      queue = next.catch(() => undefined);
      return next;
    },
    close: async () => {
      await speaker?.close();
    },
  };
}

function send(
  request: IncomingMessage,
  response: ServerResponse,
  body: string | Uint8Array,
  kind: string,
  status: number,
  headers: Record<string, string> = {},
): void {
  const data = typeof body === "string" ? Buffer.from(body) : body;
  response.writeHead(status, {
    "Content-Type": kind,
    "Cache-Control": "no-cache",
    "Content-Length": data.length,
    ...headers,
  });
  if (request.method === "HEAD") response.end();
  else response.end(data);
}

const notFound = (request: IncomingMessage, response: ServerResponse): void => {
  send(request, response, "Not found\n", "text/plain", 404);
};

/** The parts of a workspace path (`a/b/c.ts`), or null when one is empty or starts with `.`
 * (no `..`, no hidden files). */
export function pathParts(path: string): string[] | null {
  const parts = decodeURIComponent(path).split("/");
  return parts.every((part) => part !== "" && !part.startsWith(".") && !part.includes("\\")) ? parts : null;
}

async function readBody(request: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request) {
    const piece = Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk));
    size += piece.length;
    if (size > MAX_BODY) throw new Error("the request is too large");
    chunks.push(piece);
  }
  return Buffer.concat(chunks).toString("utf8");
}

/** `GET /files/<path>` and `GET /folders/<path>`: true when `path` is one of them. */
async function workspaceFile(
  capabilities: Capabilities<FsCapability>,
  root: string,
  path: string,
  request: IncomingMessage,
  response: ServerResponse,
): Promise<boolean> {
  const folder = path.startsWith("/folders/") || path === "/folders";
  if (!folder && !path.startsWith("/files/")) return false;
  const rest = path.replace(/^\/(files|folders)\/?/, "");
  const parts = rest === "" && folder ? [] : pathParts(rest);
  if (parts === null) {
    notFound(request, response);
    return true;
  }
  const target = join(root, ...parts);
  if (folder) {
    const entries = await capabilities.fs.readdir(target, { withFileTypes: true }).catch(() => null);
    if (!entries) notFound(request, response);
    else {
      const names = entries
        .filter((e) => (e.isDirectory() || e.isSymbolicLink()) && !e.name.startsWith("."))
        .map((e) => e.name);
      const listing: Folders = { folders: names.toSorted() };
      send(request, response, JSON.stringify(listing), "application/json", 200);
    }
    return true;
  }
  const data = await capabilities.fs.readFile(target).catch(() => null);
  if (data) send(request, response, data, "text/plain; charset=utf-8", 200);
  else notFound(request, response);
  return true;
}

async function answer(
  capabilities: Capabilities<FsCapability>,
  workspace: Workspace,
  narration: ReturnType<typeof narrator>,
  request: IncomingMessage,
  response: ServerResponse,
): Promise<void> {
  const path = new URL(request.url ?? "/", "http://localhost").pathname;
  if (path === "/speak") {
    if (request.method === "OPTIONS") {
      send(request, response, "", "text/plain", 204, CORS);
      return;
    }
    if (request.method !== "POST") {
      send(request, response, "Use POST\n", "text/plain", 405, CORS);
      return;
    }
    const parsed = Parsers.SpeakRequest.safeParse(JSON.parse(await readBody(request)));
    if (!parsed.success) {
      send(request, response, 'The body must be {"text": <text>, "speed": <number>}\n', "text/plain", 400, CORS);
      return;
    }
    const spoken = await narration.speak(parsed.data.text, parsed.data.speed);
    send(request, response, JSON.stringify(spoken), "application/json", 200, CORS);
    return;
  }
  if (request.method !== "GET" && request.method !== "HEAD") {
    notFound(request, response);
    return;
  }
  const file = await asset(capabilities, path);
  if (file) {
    send(request, response, file.body, file.kind, 200);
    return;
  }
  if (await workspaceFile(capabilities, workspace.root, path, request, response)) return;
  notFound(request, response);
}
