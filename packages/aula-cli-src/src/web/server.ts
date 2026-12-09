// `aula web <folder>`: the web app (packages/aula-web-node, which Vite builds into web/app/) for
// the projects of a folder (each subfolder with `index.ts`, and the folder itself if it has one),
// served on a listen host (default 127.0.0.1). Node bundles the workspace into the single canonical `WorkspaceBundle`
// (`GET /bundle.json`) and watches its input folders; the browser runs the prebuilt bundle on the
// engine and narrates with aula-voice.
//
// Routes (every `GET` route answers `HEAD` too):
// - `GET /assets/<file>`: the app's files.
// - Each other `GET` (`/`, `/<video>/`): the page, as a site has one for each video (#904). The
//   page's router (aula-app's route.ts) opens the video of the path. A path under `/assets/`,
//   `/media/` or `/aula-assets/`, or with a file extension, that is no file is a 404.
// - `GET /bundle.json`: the canonical `Either<Diagnostic[], WorkspaceBundle>` JSON, cached until
//   the watcher sees a change.
// - `GET /media/<path>`: a media file (for `embed` clips, `m.Image` pictures and fonts), by its
//   path from the folder: a file of a package is `node_modules/<name>/<path>`, wherever pnpm or
//   npm put it. Paths with a part that starts with `.` are refused.
// - `GET /aula-assets/<sha256>/<file>` (`LOCAL_ASSETS`): aula-voice's weight file or a stem of the
//   pinned music library, from the CLI's asset cache, so the page works with no network. The
//   first request downloads the file from its host and checks its SHA-256, as the first narration
//   does. The CLI's npm package has no copy of them.
// - `GET /aula-assets/<sha256>/<file>`: a file of a voice that is not aula-voice (#934), the same way.
// - `GET /changes`: server-sent events, one `changed` event each time watched files change. The
//   server watches the workspace folders, the bundled input folders (including kits), and any
//   served media folders, and waits until no file changed for 0.1 seconds (reload.ts).

import { once } from "node:events";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { dirname, join } from "node:path";

import type { Capabilities } from "@beff/diy";
import { AulaError, type Either } from "@beff/aula-core/errors";
import type { Diagnostic } from "@beff/aula-core/text";
import type { WorkspaceBundle } from "@beff/aula-bundle";
import {
  AULA_VOICE_WEIGHTS,
  assetUrl,
  LOCAL_ASSETS,
  MUSIC_LIBRARY,
  type PinnedFile,
  type StemFile,
  VOICES,
} from "@beff/aula-narration";
import { Problems } from "@beff/aula-project";

import { type NodeTree, nodeTree } from "../bundler.ts";
import type {
  ClockCapability,
  FsCapability,
  LogCapability,
  MusicFilesCapability,
  WatchCapability,
  HostedFilesCapability,
  WeightsCapability,
} from "../capabilities.ts";
import { exists } from "../project.ts";
import { resolveRootProjects } from "../workspace-load.ts";
import { asset } from "./page.ts";
import { watcher } from "./reload.ts";

type WebCapabilities = Capabilities<
  | ClockCapability
  | FsCapability
  | LogCapability
  | MusicFilesCapability
  | HostedFilesCapability
  | WatchCapability
  | WeightsCapability
>;

/** The stem file of the pinned library at `path` from the server's root, if there is one. */
const stemAt = (path: string): StemFile | undefined =>
  MUSIC_LIBRARY.instruments.flatMap((i) => i.takes).find((file) => assetUrl(LOCAL_ASSETS, file) === path);

/** The pinned file of a voice that is not aula-voice at `path` from the server's root, if there
 * is one: each voice of the table, so the page can run each voice (#934). */
const voiceFileAt = (path: string): PinnedFile | undefined =>
  Object.values(VOICES)
    .flatMap((voice) => (voice.family === "aula-voice" ? [] : voice.files))
    .find((file) => `${LOCAL_ASSETS}${file.path}` === path);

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
      response.writeHead(200, {
        "Content-Type": "text/event-stream",
        "Cache-Control": "no-cache",
        ...ISOLATION_HEADERS,
      });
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

/** URL to open in a browser for a listen host: `0.0.0.0` / `::` map to loopback so the printed
 * address is clickable. */
export function openHost(host: string): string {
  if (host === "0.0.0.0") return "127.0.0.1";
  if (host === "::" || host === "[::]") return "[::1]";
  return host.includes(":") && !host.startsWith("[") ? `[${host}]` : host;
}

/** Serves the app on `<host>:<port>` (host defaults to `127.0.0.1`; port 0 picks a free port)
 * until `stop` aborts (the CLI aborts it on SIGINT or SIGTERM). */
export async function serve(
  capabilities: WebCapabilities,
  options: { root: string; port: number; host?: string; includeDrafts?: boolean; stop: AbortSignal },
): Promise<void> {
  const host = options.host ?? "127.0.0.1";
  const includeDrafts = options.includeDrafts === true;
  let generation = 0;
  let cached: { generation: number; result: Promise<Either<Diagnostic[], WorkspaceBundle>> } | null = null;
  const watching = changes(capabilities, () => {
    generation += 1;
    cached = null;
  });
  const tree = nodeTree(capabilities, options.root);
  const buildBundle = (): Promise<Either<Diagnostic[], WorkspaceBundle>> => {
    if (cached !== null && cached.generation === generation) return cached.result;
    const at = generation;
    const result = (async (): Promise<Either<Diagnostic[], WorkspaceBundle>> => {
      await watchWorkspaceFolders(capabilities, options.root, watching);
      try {
        const resolved = await resolveRootProjects(capabilities, options.root, includeDrafts);
        for (const input of resolved.inputs) {
          const disk = tree.diskPath(input);
          if (disk !== null) watching.served(disk);
        }
        return { _tag: "Right", right: resolved.bundle };
      } catch (error) {
        // Chapter/project diagnostics are a Left for the page (alert), not an HTTP 500.
        if (!(error instanceof Problems)) throw error;
        for (const diagnostic of error.diagnostics) {
          const file = diagnostic.location?.file;
          if (file === undefined) continue;
          const disk = tree.diskPath(file);
          if (disk !== null && exists(capabilities, disk)) watching.served(disk);
        }
        return { _tag: "Left", left: error.diagnostics };
      }
    })();
    const entry = { generation: at, result };
    cached = entry;
    void result.catch(() => {
      if (cached === entry) cached = null;
    });
    return result;
  };
  const weights = shared(capabilities.weights);
  const server = createServer((request, response) => {
    answer(capabilities, tree, watching, weights, buildBundle, request, response).catch((error: unknown) => {
      const fix = error instanceof AulaError && error.hint !== undefined ? `: ${error.hint}` : "";
      const message = `${error instanceof Error ? error.message : String(error)}${fix}`;
      capabilities.log.err(`aula web: ${request.url ?? ""}: ${message}`);
      if (!response.headersSent) send(request, response, `${message}\n`, "text/plain", 500);
      else response.destroy();
    });
  });
  server.listen(options.port, host);
  await once(server, "listening");
  const address = server.address();
  const port = typeof address === "object" && address !== null ? address.port : options.port;
  const open = `http://${openHost(host)}:${String(port)}/`;
  const bindNote = host === "0.0.0.0" || host === "::" || host === "[::]" ? ` (listening on ${host})` : "";
  capabilities.log.out(`aula web: open ${open} in a browser${bindNote} (Ctrl-C stops it)`);
  // Stopping closes the server, the watcher and the requests held open; serve then resolves.
  options.stop.addEventListener("abort", () => {
    watching.close();
    server.close();
    server.closeAllConnections();
  });
  await once(server, "close");
}

/** The headers of a cross-origin isolated page (#933): the page of `aula web` is isolated on its
 * first load, so a narrator can use WebAssembly threads. The page's files are all of this server,
 * so `require-corp` blocks none of them. A static host cannot send them: there, the page's service
 * worker adds them (packages/aula-app/src/isolation/). */
const ISOLATION_HEADERS = {
  "Cross-Origin-Opener-Policy": "same-origin",
  "Cross-Origin-Embedder-Policy": "require-corp",
  "Cross-Origin-Resource-Policy": "same-origin",
};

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
    ...ISOLATION_HEADERS,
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

/** `GET /media/<path>`: serves a media file of the tree (a path from its root, as the bundle names
 * the files: `node_modules/<name>/…` for a file of a package) and watches its folder. */
async function mediaFile(
  capabilities: Capabilities<FsCapability>,
  tree: NodeTree,
  path: string,
  request: IncomingMessage,
  response: ServerResponse,
  served: (file: string) => void,
): Promise<boolean> {
  if (!path.startsWith("/media/")) return false;
  const parts = pathParts(path.slice("/media/".length));
  if (parts === null) {
    notFound(request, response);
    return true;
  }
  const target = tree.diskPath(parts.join("/"));
  if (target === null || !exists(capabilities, target)) {
    notFound(request, response);
    return true;
  }
  const data = await capabilities.fs.readFile(target);
  served(target);
  send(request, response, data, "application/octet-stream", 200);
  return true;
}

async function answer(
  capabilities: Capabilities<FsCapability | MusicFilesCapability | HostedFilesCapability>,
  tree: NodeTree,
  watching: Changes,
  weights: () => Promise<Uint8Array>,
  buildBundle: () => Promise<Either<Diagnostic[], WorkspaceBundle>>,
  request: IncomingMessage,
  response: ServerResponse,
): Promise<void> {
  const path = new URL(request.url ?? "/", "http://localhost").pathname;
  if (request.method !== "GET" && request.method !== "HEAD") {
    notFound(request, response);
    return;
  }
  if (path === "/changes") {
    watching.stream(response);
    return;
  }
  if (path === assetUrl(LOCAL_ASSETS, AULA_VOICE_WEIGHTS)) {
    send(request, response, await weights(), "application/octet-stream", 200);
    return;
  }
  const voiceFile = voiceFileAt(path);
  if (voiceFile) {
    const [bytes] = await capabilities.hostedFiles([voiceFile]);
    send(request, response, bytes ?? new Uint8Array(), "application/octet-stream", 200);
    return;
  }
  const stem = stemAt(path);
  if (stem) {
    const [bytes] = await capabilities.musicFiles([stem]);
    send(request, response, bytes ?? new Uint8Array(), "audio/wav", 200);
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
  if (await mediaFile(capabilities, tree, path, request, response, served)) return;
  // A path of a video (`/<video>/`) gets the page. A missing file (under a folder of files, or
  // with an extension) is a 404, so a missing chunk does not load the page as a script.
  if (/^\/(assets|media|aula-assets)\//.test(path) || /\.[^/]*$/.test(path)) {
    notFound(request, response);
    return;
  }
  const page = await asset(capabilities, "/");
  if (page) send(request, response, page.body, page.kind, 200);
}
