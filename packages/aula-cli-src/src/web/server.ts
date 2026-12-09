// `aula web <folder>`: the site of the projects of a folder (each subfolder with `index.ts`, and the
// folder itself if it has one), served on a listen host (default 127.0.0.1). The server serves the
// files of `siteFiles` (site.ts), the same files that `aula site` writes (ADR 04), from memory. It
// makes them again after each change of the watched files. The browser runs the prebuilt bundle
// on the engine and narrates with aula-voice.
//
// The differences with `aula site` (ADR 04):
// - `bundle.json` carries the diagnostics of the code when it has some (`aula site` stops on them).
// - The page loads the hosted files from the site's `aula-assets/` (`siteHosts`), and the server
//   serves them from the CLI's asset cache, so the page works with no network: `GET
//   /aula-assets/<sha256>/<file>`, aula-voice's weight file, a stem of the pinned music library or
//   a file of each voice of the table (#934). The first request downloads the file from its host
//   and checks its SHA-256, as the first narration does. The CLI's npm package has no copy.
// - `GET /changes`: server-sent events, one `changed` event each time watched files change. The
//   server watches the workspace folders, the bundled input folders (including kits), and the
//   folders of the media files, and waits until no file changed for 0.1 seconds (reload.ts).
// - Each answer has `Cache-Control: no-cache`, because the files change, and the headers of
//   cross-origin isolation, which a static host cannot send.
//
// Each other path is a file of the site (`<path>/` is `<path>/index.html`), or 404. Every `GET`
// route answers `HEAD` too.

import { once } from "node:events";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { basename, dirname, join } from "node:path";

import type { Capabilities } from "@beff/diy";
import { AulaError } from "@beff/aula-core/errors";
import {
  AULA_VOICE_WEIGHTS,
  assetUrl,
  MUSIC_LIBRARY,
  type PinnedFile,
  SITE_ASSETS,
  type StemFile,
  VOICES,
} from "@beff/aula-narration";
import { Problems } from "@beff/aula-project";

import { nodeTree } from "../bundler.ts";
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
import { contentType, type Resolved, type SiteFiles, siteFiles } from "../site.ts";
import { resolveRootProjects } from "../workspace-load.ts";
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

/** The path of the hosted files on the server: the site's `aula-assets/` at its root. */
const ASSETS = `/${SITE_ASSETS}`;

/** The stem file of the pinned library at `path` from the server's root, if there is one. */
const stemAt = (path: string): StemFile | undefined =>
  MUSIC_LIBRARY.instruments.flatMap((i) => i.takes).find((file) => assetUrl(ASSETS, file) === path);

/** The pinned file of a voice that is not aula-voice at `path` from the server's root, if there
 * is one: each voice of the table, so the page can run each voice (#934). */
const voiceFileAt = (path: string): PinnedFile | undefined =>
  Object.values(VOICES)
    .flatMap((voice) => (voice.family === "aula-voice" ? [] : voice.files))
    .find((file) => `${ASSETS}${file.path}` === path);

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

/** Serves the site of the folder on `<host>:<port>` (host defaults to `127.0.0.1`; port 0 picks a
 * free port) until `stop` aborts (the CLI aborts it on SIGINT or SIGTERM). */
export async function serve(
  capabilities: WebCapabilities,
  options: { root: string; port: number; host?: string; includeDrafts?: boolean; stop: AbortSignal },
): Promise<void> {
  const host = options.host ?? "127.0.0.1";
  const includeDrafts = options.includeDrafts === true;
  const tree = nodeTree(capabilities, options.root);
  /** The projects of the folder, or the diagnostics of its code; it watches the folders of the
   * files that they read. */
  const resolve = async (): Promise<Resolved> => {
    await watchWorkspaceFolders(capabilities, options.root, watching);
    try {
      const resolved = await resolveRootProjects(capabilities, options.root, includeDrafts);
      for (const input of resolved.inputs) {
        const disk = tree.diskPath(input);
        if (disk !== null) watching.served(disk);
      }
      return { _tag: "Right", right: resolved };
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
  };
  /** The files of the site (`siteFiles`), as `aula site <folder>` makes them, with the hosts of
   * the page at the site's `aula-assets/`. It watches the folder of each media file. */
  const make = async (): Promise<SiteFiles> => {
    const files = await siteFiles(capabilities, options.root, await resolve(), {
      title: basename(options.root),
      base: null,
      hosts: "site",
      copyAssets: false,
    });
    for (const file of files.keys()) {
      if (!file.startsWith("media/")) continue;
      const disk = tree.diskPath(file.slice("media/".length));
      if (disk !== null) watching.served(disk);
    }
    return files;
  };
  /** Prints why the files could not be made: each request until the next change gets the error
   * too (500). */
  const failed = (error: unknown): void => {
    capabilities.log.err(`aula web: ${error instanceof Error ? error.message : String(error)}`);
  };
  // The files of the site now: made when the server starts, and again after each change.
  const watching = changes(capabilities, () => {
    site = make();
    site.catch(failed);
  });
  let site = make();
  site.catch(failed);
  const files = (): Promise<SiteFiles> => site;
  const weights = shared(capabilities.weights);
  const server = createServer((request, response) => {
    answer(capabilities, watching, weights, files, request, response).catch((error: unknown) => {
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

/** The file of the site at the URL path `path` (`/a/` is `a/index.html`), or null when the path is
 * not a path of a site. */
export function sitePath(path: string): string | null {
  const parts = path.slice(1).split("/");
  try {
    const file = parts.map((part) => decodeURIComponent(part)).join("/");
    return file === "" || file.endsWith("/") ? `${file}index.html` : file;
  } catch {
    return null;
  }
}

async function answer(
  capabilities: Capabilities<MusicFilesCapability | HostedFilesCapability>,
  watching: Changes,
  weights: () => Promise<Uint8Array>,
  files: () => Promise<SiteFiles>,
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
  if (path === assetUrl(ASSETS, AULA_VOICE_WEIGHTS)) {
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
  const site = await files();
  const file = sitePath(path);
  const read = file === null ? undefined : site.get(file);
  if (file !== null && read !== undefined) {
    send(request, response, await read(), contentType(file) ?? "application/octet-stream", 200);
    return;
  }
  notFound(request, response);
}
