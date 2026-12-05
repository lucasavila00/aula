// `aula web [folder]`: the web app (packages/aula-web-node, which Vite builds into web/app/) for
// the projects of a folder (each subfolder with `index.ts`, and the folder itself if it has one),
// served on 127.0.0.1. Node bundles the workspace into the single canonical `WorkspaceBundle`
// (`GET /bundle.json`) and watches its input folders; the browser runs the prebuilt bundle on the
// engine and narrates with aula-voice, never loading `esbuild-wasm`.
//
// Routes (every `GET` route answers `HEAD` too):
// - `GET /` and `GET /assets/<file>`: the app.
// - `GET /bundle.json`: the canonical `Either<Diagnostic[], WorkspaceBundle>` JSON, cached until
//   the watcher sees a change.
// - `GET /files/<path>`: a media file of the folder (for `embed` clips and `m.Image` pictures),
//   by its path from the folder. Paths with a part that starts with `.` are refused.
// - `GET /models/aula-voice.avw` (`SERVER_WEIGHTS_PATH`): aula-voice's weight file, from the
//   CLI's model cache. The first request downloads the raw model, checks it and makes the file
//   (`aulaVoiceWeightFile`), as the first narration does. The CLI's npm package has no copy of it.
// - `GET /changes`: server-sent events, one `changed` event each time watched files change. The
//   server watches the workspace folders, the bundled input folders (including kits), and any
//   served media folders, and waits until no file changed for 0.1 seconds (reload.ts).
// - `POST /warnings`: the build worker sends the rendered texts of the timing warnings of the
//   drawn chapters. The server prints each text once; a rebuild that posts the same texts again
//   prints nothing.

import { once } from "node:events";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { basename, dirname, join } from "node:path";

import type { Capabilities } from "@beff/diy";
import { AulaError, type Either } from "@beff/aula/errors";
import type { Diagnostic } from "@beff/aula/text";
import { bundleWorkspace, type WorkspaceBundle } from "@beff/aula-bundle";
import { SERVER_WEIGHTS_PATH } from "@beff/aula-narration";

import { createNodeBundler, nodeTree } from "../bundler.ts";
import type {
  ClockCapability,
  FsCapability,
  LogCapability,
  WatchCapability,
  WeightsCapability,
} from "../capabilities.ts";
import { exists } from "../project.ts";
import { asset } from "./page.ts";
import { watcher } from "./reload.ts";

type WebCapabilities = Capabilities<
  ClockCapability | FsCapability | LogCapability | WatchCapability | WeightsCapability
>;

/** The change events: the open `GET /changes` streams, and the folders watched on disk. */
interface Changes {
  /** Starts watching `folder` directly. */
  folder(folder: string): void;
  /** Starts watching the folder of a file. */
  served(file: string): void;
  /** Answers a `GET /changes` request with an event stream. */
  stream(response: ServerResponse): void;
  close(): void;
}

function changes(capabilities: Capabilities<ClockCapability | WatchCapability>, onChange: () => void): Changes {
  const streams = new Set<ServerResponse>();
  const folders = new Set<string>();
  const files = watcher(capabilities, () => {
    onChange();
    for (const response of streams) response.write("data: changed\n\n");
  });
  const follow = (folder: string): void => {
    if (folders.has(folder)) return;
    folders.add(folder);
    files.follow([...folders]);
  };
  return {
    folder: follow,
    served: (file) => {
      follow(dirname(file));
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

/** Watches the workspace root and its immediate project/section folders so adding, removing or
 * renaming a project folder triggers a rebuild. */
async function watchWorkspaceFolders(
  capabilities: Capabilities<FsCapability>,
  root: string,
  watching: Changes,
): Promise<void> {
  watching.folder(root);
  const top = await capabilities.fs.readdir(root, { withFileTypes: true });
  for (const entry of top) {
    if (entry.name.startsWith(".") || entry.name === "node_modules") continue;
    const sub = join(root, entry.name);
    const stat = await capabilities.fs.stat(sub);
    if (!stat.isDirectory()) continue;
    watching.folder(sub);
    if (capabilities.fs.existsSync(join(sub, "index.ts"))) continue;
    const inner = await capabilities.fs.readdir(sub, { withFileTypes: true });
    for (const child of inner) {
      if (child.name.startsWith(".") || child.name === "node_modules") continue;
      const nested = join(sub, child.name);
      const childStat = await capabilities.fs.stat(nested);
      if (childStat.isDirectory()) watching.folder(nested);
    }
  }
}

/** Serves the app on `127.0.0.1:<port>` (0 picks a free port) until `stop` aborts (the CLI
 * aborts it on SIGINT or SIGTERM). */
export async function serve(
  capabilities: WebCapabilities,
  options: { root: string; port: number; stop: AbortSignal },
): Promise<void> {
  let generation = 0;
  let cached: { generation: number; result: Promise<Either<Diagnostic[], WorkspaceBundle>> } | null = null;
  const watching = changes(capabilities, () => {
    generation += 1;
    cached = null;
  });
  const bundler = createNodeBundler();
  const tree = nodeTree(capabilities, options.root);
  const buildBundle = (): Promise<Either<Diagnostic[], WorkspaceBundle>> => {
    if (cached !== null && cached.generation === generation) return cached.result;
    const at = generation;
    const result = (async (): Promise<Either<Diagnostic[], WorkspaceBundle>> => {
      await watchWorkspaceFolders(capabilities, options.root, watching);
      const bundled = await bundleWorkspace(bundler, tree, basename(options.root));
      if (bundled._tag === "Left") {
        for (const diagnostic of bundled.left) {
          const file = diagnostic.location?.file;
          if (file === undefined) continue;
          const disk = tree.diskPath(file);
          if (disk !== null && exists(capabilities, disk)) watching.served(disk);
        }
        return bundled;
      }
      for (const input of bundled.right.inputs) {
        const disk = tree.diskPath(input);
        if (disk !== null) watching.served(disk);
      }
      return { _tag: "Right", right: bundled.right.bundle };
    })();
    const entry = { generation: at, result };
    cached = entry;
    void result.catch(() => {
      if (cached === entry) cached = null;
    });
    return result;
  };
  const weights = shared(capabilities.weights);
  /** Timing-warning texts already printed for the current warning set. */
  const printed = new Set<string>();
  const reportWarnings = (texts: readonly string[]): void => {
    const current = new Set(texts);
    for (const old of printed) if (!current.has(old)) printed.delete(old);
    for (const text of texts) {
      if (printed.has(text)) continue;
      printed.add(text);
      capabilities.log.out(text);
    }
  };
  const server = createServer((request, response) => {
    answer(capabilities, options.root, watching, weights, buildBundle, reportWarnings, request, response).catch(
      (error: unknown) => {
        const fix = error instanceof AulaError && error.hint !== undefined ? `: ${error.hint}` : "";
        const message = `${error instanceof Error ? error.message : String(error)}${fix}`;
        capabilities.log.err(`aula web: ${request.url ?? ""}: ${message}`);
        if (!response.headersSent) send(request, response, `${message}\n`, "text/plain", 500);
        else response.destroy();
      },
    );
  });
  server.listen(options.port, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  const port = typeof address === "object" && address !== null ? address.port : options.port;
  capabilities.log.out(`aula web: open http://127.0.0.1:${String(port)}/ in a browser (Ctrl-C stops it)`);
  // Stopping closes the server, the watcher, the bundler and the requests held open; serve then resolves.
  options.stop.addEventListener("abort", () => {
    watching.close();
    void bundler.stop();
    server.close();
    server.closeAllConnections();
  });
  await once(server, "close");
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

/** The parts of a path in the folder (`a/b/c.png`), or null when one is empty or starts with `.`
 * (no `..`, no hidden files). */
export function pathParts(path: string): string[] | null {
  const parts = decodeURIComponent(path).split("/");
  return parts.every((part) => part !== "" && !part.startsWith(".") && !part.includes("\\")) ? parts : null;
}

/** `GET /files/<path>`: serves a media file inside `root` and watches its folder. */
async function mediaFile(
  capabilities: Capabilities<FsCapability>,
  root: string,
  path: string,
  request: IncomingMessage,
  response: ServerResponse,
  served: (file: string) => void,
): Promise<boolean> {
  if (!path.startsWith("/files/")) return false;
  const parts = pathParts(path.slice("/files/".length));
  if (parts === null) {
    notFound(request, response);
    return true;
  }
  const target = join(root, ...parts);
  if (!exists(capabilities, target)) {
    notFound(request, response);
    return true;
  }
  const data = await capabilities.fs.readFile(target);
  served(target);
  send(request, response, data, "application/octet-stream", 200);
  return true;
}

/** The body of `request` as UTF-8 text. */
async function readBody(request: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of request) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  return Buffer.concat(chunks).toString("utf8");
}

/** True when `value` is a JSON array of strings. */
function warningTexts(value: unknown): string[] | null {
  return Array.isArray(value) && value.every((item) => typeof item === "string") ? value : null;
}

async function answer(
  capabilities: Capabilities<FsCapability>,
  root: string,
  watching: Changes,
  weights: () => Promise<Uint8Array>,
  buildBundle: () => Promise<Either<Diagnostic[], WorkspaceBundle>>,
  reportWarnings: (texts: readonly string[]) => void,
  request: IncomingMessage,
  response: ServerResponse,
): Promise<void> {
  const path = new URL(request.url ?? "/", "http://localhost").pathname;
  if (path === "/warnings" && request.method === "POST") {
    let parsed: unknown;
    try {
      parsed = JSON.parse(await readBody(request)) as unknown;
    } catch {
      send(request, response, "expected a JSON array of strings\n", "text/plain", 400);
      return;
    }
    const texts = warningTexts(parsed);
    if (texts === null) {
      send(request, response, "expected a JSON array of strings\n", "text/plain", 400);
      return;
    }
    reportWarnings(texts);
    send(request, response, "", "text/plain", 204);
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
  if (path === "/bundle.json") {
    send(request, response, JSON.stringify(await buildBundle()), "application/json", 200);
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
  if (await mediaFile(capabilities, root, path, request, response, served)) return;
  notFound(request, response);
}
