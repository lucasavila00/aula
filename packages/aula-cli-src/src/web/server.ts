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
//   server watches the workspace folders and the folders of the inputs of the bundle (the modules,
//   the kits, and the imported files of the scenes), and waits until no file changed for 0.1
//   seconds (reload.ts).
// - After each change, it prints on stdout what it saw, one line for each fact (#1230): a video
//   added or removed, a new order or new titles in the list of videos, the changed files of each
//   video folder (the folder of an `index.ts` below the root, by its name), and each changed file
//   in no video folder.
// - Each answer has `Cache-Control: no-cache`, because the files change, and the headers of
//   cross-origin isolation, which a static host cannot send.
//
// Each other path is a file of the site (`<path>/` is `<path>/index.html`), or 404. Every `GET`
// route answers `HEAD` too.

import { once } from "node:events";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { dirname, isAbsolute, join, relative } from "node:path";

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
import type { LocalVideo } from "@beff/aula-video";
import { Problems } from "@beff/aula-video";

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
import { exists } from "../video.ts";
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
    .flatMap((voice) => (voice.provider === "aula" ? [] : voice.files))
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

function changes(
  capabilities: Capabilities<ClockCapability | WatchCapability>,
  onChange: (paths: readonly string[]) => void,
): Changes {
  const streams = new Set<ServerResponse>();
  const folders = new Set<string>();
  const files = watcher(capabilities, (paths) => {
    onChange(paths);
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

/** The list of the page, as `aula web` compares it from one change to the next: the id and the
 * title of each video, in order, and the folders on disk of the `index.ts` files below the root
 * that the bundle read (the folders of the videos). */
interface Listed {
  videos: readonly { id: string; title: string }[];
  folders: readonly string[];
}

const listedOf = (root: string, projects: readonly LocalVideo[], inputs: readonly string[]): Listed => ({
  videos: projects.map(({ id, title }) => ({ id, title })),
  folders: inputs.filter((input) => input.endsWith("/index.ts")).map((input) => dirname(join(root, input))),
});

/** `path` relative to `folder` (`.` for the folder itself), or null when it is not in `folder`. */
function within(folder: string, path: string): string | null {
  const inner = relative(folder, path);
  if (inner === "") return ".";
  return inner.startsWith("..") || isAbsolute(inner) ? null : inner;
}

/** What `aula web` saw in one change, one line for each fact: the list `before` and `after` it,
 * and the `paths` that changed. A path belongs to the deepest folder of a video that holds it, in
 * either list; the folder itself (added or removed) has the line of its video. */
function changeLines(root: string, before: Listed, after: Listed, paths: readonly string[]): string[] {
  const lines: string[] = [];
  const added = after.videos.filter((video) => !before.videos.some((old) => old.id === video.id));
  const removed = before.videos.filter((old) => !after.videos.some((video) => video.id === old.id));
  for (const video of added) lines.push(`video added: ${video.id}`);
  for (const video of removed) lines.push(`video removed: ${video.id}`);
  const kept = after.videos.filter((video) => !added.includes(video));
  const keptBefore = before.videos.filter((old) => !removed.includes(old));
  if (kept.some((video, i) => keptBefore[i]?.id !== video.id)) lines.push("the list of videos changed: order");
  if (kept.some((video) => keptBefore.find((old) => old.id === video.id)?.title !== video.title)) {
    lines.push("the list of videos changed: titles");
  }
  const folders = [...new Set([...after.folders, ...before.folders])];
  const files = new Map<string, string[]>();
  const unused: string[] = [];
  for (const path of paths) {
    const owner = folders
      .filter((folder) => within(folder, path) !== null)
      .reduce<string | undefined>(
        (deepest, folder) => (deepest === undefined || folder.length > deepest.length ? folder : deepest),
        undefined,
      );
    if (owner === undefined) unused.push(within(root, path) ?? path);
    else if (owner !== path) files.set(owner, [...(files.get(owner) ?? []), within(owner, path) ?? path]);
  }
  for (const [folder, changed] of files) lines.push(`${within(root, folder) ?? folder} changed: ${changed.join(", ")}`);
  for (const file of unused) lines.push(`changed, no video uses it: ${file}`);
  return lines;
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
  /** The list of videos of the last build that had no diagnostics. */
  let listed: Listed = { videos: [], folders: [] };
  /** The files of the site (`siteFiles`), as `aula site <folder>` makes them, with the hosts of
   * the page at the site's `aula-assets/`. Its media files are inputs of the bundle: `resolve`
   * watches them. After a change of `paths` (null at the start), it prints what changed. */
  const make = async (paths: readonly string[] | null): Promise<SiteFiles> => {
    const resolved = await resolve();
    const before = listed;
    if (resolved._tag === "Right") listed = listedOf(options.root, resolved.right.projects, resolved.right.inputs);
    for (const line of paths === null ? [] : changeLines(options.root, before, listed, paths)) {
      capabilities.log.out(`aula web: ${line}`);
    }
    return siteFiles(capabilities, options.root, resolved, { base: null, hosts: "site", copyAssets: false });
  };
  /** Prints why the files could not be made: each request until the next change gets the error
   * too (500). */
  const failed = (error: unknown): void => {
    capabilities.log.err(`aula web: ${error instanceof Error ? error.message : String(error)}`);
  };
  // The files of the site now: made when the server starts, and again after each change.
  const watching = changes(capabilities, (paths) => {
    site = make(paths);
    site.catch(failed);
  });
  let site = make(null);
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
