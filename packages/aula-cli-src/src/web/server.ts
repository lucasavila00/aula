// `aula web [folder]`: the web app (packages/aula-web-node, which Vite builds into web/app/) for
// the projects of a folder (each subfolder with `index.ts`, and the folder itself if it has one),
// served on 127.0.0.1. The app builds and plays the videos in the browser; this server gives it
// the folder's files and the narration.
//
// Routes (every `GET` route answers `HEAD` too):
// - `GET /` and `GET /assets/<file>`: the app.
// - `GET /files/<path>`: a file of the folder, by its path from the folder. Paths with a part
//   that starts with `.` are refused.
// - `GET /folders/<path>`: the names of a subfolder's subfolders (a JSON list of names).
// - `GET /name`: the name of the folder (text): a project at its root has this name.
// - `GET /models/aula-voice.avw` (`SERVER_WEIGHTS_PATH`): aula-voice's weight file, from the
//   CLI's model cache. The first request downloads the raw model, checks it and makes the file
//   (`aulaVoiceWeightFile`), as the first narration does. The CLI's npm package has no copy of it.
// - `GET /changes`: server-sent events, one `changed` event each time files that the page
//   read change. The server watches the folders of the files it served, and waits until no file
//   changed for 0.1 seconds (reload.ts).
// - `POST /speak`: the narration API. The body is a `SpeakRequest` (JSON: `text`, `speed`); the
//   answer is a `SpeakAnswer` (JSON: `sample_rate`, `samples` as base64 32-bit little-endian
//   floats, `words` with their start and end in seconds). The CLI's narrator speaks it
//   (aula-voice), one text at a time, each under the host's
//   heavy lock.
// - `POST /time`: the clock of a text with no audio (the narrator's `time`, as in `aula preview`
//   and `aula timeline`). The body is a `SpeakRequest`; the answer is a `TimeAnswer` (JSON:
//   `sample_rate`, `samples` as a count, `words`). It takes no lock: the clock is light.

import { once } from "node:events";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { basename, dirname, join } from "node:path";

import type { Capabilities } from "@beff/diy";
import { AulaError } from "@beff/aula/errors";
import { SERVER_WEIGHTS_PATH, type SpeakAnswer, type TimeAnswer } from "@beff/aula-narration";
import { speakAnswer, timeAnswer } from "@beff/aula-narration/node";

import type {
  ClockCapability,
  FsCapability,
  LocksCapability,
  LogCapability,
  NarratorCapability,
  WatchCapability,
  WeightsCapability,
} from "../capabilities.ts";
import { Parsers } from "../parsers.ts";
import { exists } from "../project.ts";
import { asset } from "./page.ts";
import { watcher } from "./reload.ts";

type WebCapabilities = Capabilities<
  | ClockCapability
  | FsCapability
  | LocksCapability
  | LogCapability
  | NarratorCapability
  | WatchCapability
  | WeightsCapability
>;

/** The change events: the open `GET /changes` streams, and the folders of the files served. */
interface Changes {
  /** Starts watching the folder of a served file. */
  served(file: string): void;
  /** Answers a `GET /changes` request with an event stream. */
  stream(response: ServerResponse): void;
  close(): void;
}

function changes(capabilities: Capabilities<ClockCapability | WatchCapability>): Changes {
  const streams = new Set<ServerResponse>();
  const folders = new Set<string>();
  const files = watcher(capabilities, () => {
    for (const response of streams) response.write("data: changed\n\n");
  });
  return {
    served: (file) => {
      const folder = dirname(file);
      if (folders.has(folder)) return;
      folders.add(folder);
      files.follow([...folders]);
    },
    stream: (response) => {
      response.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-cache" });
      response.write(": watching\n\n");
      streams.add(response);
      response.on("close", () => streams.delete(response));
    },
    close: () => {
      files.close();
      for (const response of streams) response.end();
      streams.clear();
    },
  };
}

/** `load`, with one call at a time: a call while one runs gets that call's answer. So two
 * requests do not download the model two times. */
function shared<T>(load: () => Promise<T>): () => Promise<T> {
  let running: Promise<T> | undefined;
  return () => {
    running ??= load().finally(() => {
      running = undefined;
    });
    return running;
  };
}

/** The largest `POST /speak` body, in bytes. */
const MAX_BODY = 1 << 20;

/** Serves the app on `127.0.0.1:<port>` (0 picks a free port) until `stop` aborts (the CLI
 * aborts it on SIGINT or SIGTERM). */
export async function serve(
  capabilities: WebCapabilities,
  options: { root: string; port: number; stop: AbortSignal },
): Promise<void> {
  const narration = narrator(capabilities);
  const watching = changes(capabilities);
  const weights = shared(capabilities.weights);
  const server = createServer((request, response) => {
    answer(capabilities, options.root, narration, watching, weights, request, response).catch((error: unknown) => {
      const fix = error instanceof AulaError && error.hint !== undefined ? `: ${error.hint}` : "";
      const message = `${error instanceof Error ? error.message : String(error)}${fix}`;
      capabilities.log.err(`aula web: ${request.url ?? ""}: ${message}`);
      if (!response.headersSent) send(request, response, `${message}\n`, "text/plain", 500);
      else response.destroy();
    });
  });
  server.listen(options.port, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  const port = typeof address === "object" && address !== null ? address.port : options.port;
  capabilities.log.out(`aula web: open http://127.0.0.1:${String(port)}/ in a browser (Ctrl-C stops it)`);
  // Stopping closes the server and the requests held open; serve then resolves.
  options.stop.addEventListener("abort", () => {
    watching.close();
    server.close();
    server.closeAllConnections();
  });
  await once(server, "close");
}

/** The narration: the CLI's narrator, loaded on the first request; one text at a time,
 * each under the heavy lock, so other heavy jobs can run between two texts. */
function narrator(capabilities: Capabilities<LocksCapability | NarratorCapability>): {
  speak(text: string, speed: number): Promise<SpeakAnswer>;
  time(text: string, speed: number): Promise<TimeAnswer>;
} {
  // The turn of the text that speaks last: it resolves when that text is done, said or failed.
  let turn: Promise<void> = Promise.resolve();
  const speak = async (text: string, speed: number): Promise<SpeakAnswer> => {
    const release = await capabilities.locks.heavy();
    try {
      return speakAnswer(await capabilities.narrator.speak(text, speed));
    } finally {
      await release();
    }
  };
  return {
    time: async (text, speed) => timeAnswer(await capabilities.narrator.time(text, speed)),
    speak: async (text, speed) => {
      const before = turn;
      const { promise, resolve: done } = Promise.withResolvers<void>();
      turn = promise;
      await before;
      // A failed text fails its own request; the next text still runs.
      try {
        return await speak(text, speed);
      } finally {
        done();
      }
    },
  };
}

function send(
  request: IncomingMessage,
  response: ServerResponse,
  body: string | Uint8Array,
  kind: string,
  status: number,
): void {
  const data = typeof body === "string" ? Buffer.from(body) : body;
  response.writeHead(status, {
    "Content-Type": kind,
    "Cache-Control": "no-cache",
    "Content-Length": data.length,
  });
  if (request.method === "HEAD") response.end();
  else response.end(data);
}

const notFound = (request: IncomingMessage, response: ServerResponse): void => {
  send(request, response, "Not found\n", "text/plain", 404);
};

/** The parts of a path in the folder (`a/b/c.ts`), or null when one is empty or starts with `.`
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
async function folderFile(
  capabilities: Capabilities<FsCapability>,
  root: string,
  path: string,
  request: IncomingMessage,
  response: ServerResponse,
  served: (file: string) => void,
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
  if (!exists(capabilities, target)) {
    notFound(request, response);
    return true;
  }
  if (folder) {
    const entries = await capabilities.fs.readdir(target, { withFileTypes: true });
    const names = entries
      .filter((e) => (e.isDirectory() || e.isSymbolicLink()) && !e.name.startsWith("."))
      .map((e) => e.name);
    send(request, response, JSON.stringify(names.toSorted()), "application/json", 200);
    return true;
  }
  const data = await capabilities.fs.readFile(target);
  served(target);
  send(request, response, data, "text/plain; charset=utf-8", 200);
  return true;
}

async function answer(
  capabilities: Capabilities<FsCapability>,
  root: string,
  narration: ReturnType<typeof narrator>,
  watching: Changes,
  weights: () => Promise<Uint8Array>,
  request: IncomingMessage,
  response: ServerResponse,
): Promise<void> {
  const path = new URL(request.url ?? "/", "http://localhost").pathname;
  if (path === "/speak" || path === "/time") {
    if (request.method !== "POST") {
      send(request, response, "Use POST\n", "text/plain", 405);
      return;
    }
    const parsed = Parsers.SpeakRequest.safeParse(JSON.parse(await readBody(request)));
    if (!parsed.success) {
      send(request, response, 'The body must be {"text": <text>, "speed": <number>}\n', "text/plain", 400);
      return;
    }
    const { text, speed } = parsed.data;
    const answered = path === "/speak" ? await narration.speak(text, speed) : await narration.time(text, speed);
    send(request, response, JSON.stringify(answered), "application/json", 200);
    return;
  }
  if (request.method !== "GET" && request.method !== "HEAD") {
    notFound(request, response);
    return;
  }
  if (path === "/changes") {
    watching.stream(response);
    return;
  }
  if (path === SERVER_WEIGHTS_PATH) {
    send(request, response, await weights(), "application/octet-stream", 200);
    return;
  }
  if (path === "/name") {
    send(request, response, basename(root), "text/plain; charset=utf-8", 200);
    return;
  }
  const file = await asset(capabilities, path);
  if (file) {
    send(request, response, file.body, file.kind, 200);
    return;
  }
  const served = (target: string): void => {
    watching.served(target);
  };
  if (await folderFile(capabilities, root, path, request, response, served)) return;
  notFound(request, response);
}
