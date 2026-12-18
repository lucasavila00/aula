// `aula web`: the site of the projects of the entry module of the root, served on a listen host (default 127.0.0.1). The server serves the
// files of `siteFiles` (site.ts), each with its media type, the same files that `aula site` writes (ADR 04), from memory. It
// makes them again after each change of the watched files. The browser runs the prebuilt bundle
// on the engine and narrates with aula-voice.
//
// The differences with `aula site` (ADR 04):
// - The site bundle (`bundle-<build id>.json`) carries the diagnostics of the code when it has
//   some (`aula site` stops on them).
// - The page loads the hosted files from the site's copies (`hosts: "site"` of `siteFiles`), and
//   the server serves them from the CLI's asset cache, so the page works with no network: the
//   weight file of aula-voice, the files of each voice of the table (#934), the files of the
//   tagger of the language and the stems of the beds of the videos, each at its URL in the site.
//   The first request downloads the file from its host and checks its SHA-256, as the first
//   narration does. The CLI's npm package has no copy.
// - `GET /changes`: server-sent events, one `changed` event each time watched files change. The
//   server watches the workspace folders and the folders of the inputs of the bundle (the modules,
//   the kits, and the imported files of the scenes), and waits until no file changed for 0.1
//   seconds (reload.ts).
// - After each change, it prints on stdout what it saw, one line for each fact (#1230): a video
//   added or removed, a new order or new titles in the list of videos, the changed files of each
//   video (relative to the folder of its video module), and each changed file in no video folder.
// - Each answer has `Cache-Control: no-cache`, because the files change, and the headers of
//   cross-origin isolation, which a static host cannot send.
//
// Each other path is a file of the site (`<path>/` is `<path>/index.html`), or 404. Every `GET`
// route answers `HEAD` too.

import type { ClockCapability, LogCapability } from "aula-engine/capability";
import { once } from "node:events";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { dirname, join } from "node:path";

import type { Capabilities } from "@beff/diy";
import {
  diagnosticsOf,
  type Either,
  getEngineMemoized,
  settled,
  type AssetsCapability,
  type RunStorageCapability,
} from "aula-engine";
import type { LocalVideo } from "aula-project";

import { nodeTree } from "../bundler.ts";
import type { WatchCapability, HostedFilesCapability } from "../capabilities.ts";
import type { FsCapability } from "aula-voice/node";
import { printDiagnostics } from "../problems.ts";
import { exists, host as rootFiles } from "../video.ts";
import { type Resolved, type Site, siteFiles, within } from "../site.ts";

import { invalidateRoot, resolveRootProjects } from "../workspace-load.ts";
import { watcher } from "./reload.ts";

type WebCapabilities = Capabilities<
  | AssetsCapability
  | ClockCapability
  | FsCapability
  | HostedFilesCapability
  | RunStorageCapability
  | LogCapability
  | WatchCapability
>;

/** The headers of each answer: HTTP's, by name. */
type Headers = Readonly<Record<string, string>>;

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
  isolation: Headers,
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
        ...isolation,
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
    const inner = await capabilities.fs.readdir(sub, { withFileTypes: true });
    for (const child of inner) {
      if (child.name.startsWith(".") || child.name === "node_modules") continue;
      const nested = join(sub, child.name);
      const childStat = await capabilities.fs.stat(nested);
      if (childStat.isDirectory()) watching.folder(nested);
    }
  }
}

/** A video of the list of the page, as `aula web` compares it from one change to the next. */
interface Listed {
  id: string;
  title: string;
  /** The folder of the file of its `AulaVideo` call, on disk. */
  folder: string;
}

const listedOf = (root: string, projects: readonly LocalVideo[]): Listed[] =>
  projects.map((project) => ({ id: project.id, title: project.title, folder: dirname(join(root, project.file)) }));

/** What `aula web` saw in one change, one line for each fact: the list of videos `before` and
 * `after` it, and the `paths` that changed. A path belongs to the video with the deepest folder
 * that holds it; a video that was added or removed has no line for its files. */
function changeLines(
  root: string,
  before: readonly Listed[],
  after: readonly Listed[],
  paths: readonly string[],
): string[] {
  const lines: string[] = [];
  const added = after.filter((video) => !before.some((old) => old.id === video.id));
  const removed = before.filter((old) => !after.some((video) => video.id === old.id));
  for (const video of added) lines.push(`video added: ${video.id}`);
  for (const video of removed) lines.push(`video removed: ${video.id}`);
  const kept = after.filter((video) => !added.includes(video));
  const keptBefore = before.filter((old) => !removed.includes(old));
  if (kept.some((video, i) => keptBefore[i]?.id !== video.id)) lines.push("the list of videos changed: order");
  if (kept.some((video) => keptBefore.find((old) => old.id === video.id)?.title !== video.title)) {
    lines.push("the list of videos changed: titles");
  }
  const files = new Map<Listed, string[]>();
  const unused: string[] = [];
  for (const path of paths) {
    let owner: { video: Listed; file: string } | undefined | null;
    for (const video of [...after, ...removed]) {
      const file = within(video.folder, path);
      if (file != null && (owner == null || video.folder.length > owner.video.folder.length)) {
        owner = { video, file };
      }
    }
    if (owner == null) unused.push(within(root, path) ?? path);
    else if (!added.includes(owner.video) && !removed.includes(owner.video)) {
      files.set(owner.video, [...(files.get(owner.video) ?? []), owner.file]);
    }
  }
  for (const video of after) {
    const changed = files.get(video);
    if (changed != null) lines.push(`${video.id} changed: ${changed.join(", ")}`);
  }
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
  options: {
    root: string;
    port: number;
    host?: string | null | undefined;
    includeDrafts?: boolean | null | undefined;
    stop: AbortSignal;
  },
): Promise<void> {
  const host = options.host ?? "127.0.0.1";
  const includeDrafts = options.includeDrafts === true;
  const tree = nodeTree(capabilities, options.root);
  /** The projects of the folder, or the diagnostics of its code; it watches the folders of the
   * files that they read. */
  const resolve = async (): Promise<Resolved> => {
    await watchWorkspaceFolders(capabilities, options.root, watching);
    const resolved = await resolveRootProjects(capabilities, options.root, includeDrafts);
    if (resolved._tag === "Left") {
      // Chapter/project diagnostics are a Left for the page (alert), not an HTTP 500.
      for (const diagnostic of resolved.left) {
        const file = diagnostic.location?.file;
        if (file == null) continue;
        const disk = tree.diskPath(file);
        if (exists(capabilities, disk)) watching.served(disk);
      }
      return resolved;
    }
    for (const input of resolved.right.inputs) {
      watching.served(tree.diskPath(input));
    }
    return { _tag: "Right", right: resolved.right };
  };
  /** The list of videos of the last build that had no diagnostics. */
  let listed: Listed[] = [];
  /** The files of the site (`siteFiles`), as `aula site` makes them, with the hosted files in
   * the site. Its media files are inputs of the bundle: `resolve` watches them. After a change of
   * `paths` (null at the start), it prints what changed. */
  const build = async (paths: readonly string[] | null | undefined): Promise<Site> => {
    if (paths != null) await invalidateRoot(capabilities, options.root);
    const resolved = await resolve();
    const before = listed;
    if (resolved._tag === "Right") listed = listedOf(options.root, resolved.right.projects);
    for (const line of paths == null ? [] : changeLines(options.root, before, listed, paths)) {
      capabilities.log.out(`aula web: ${line}`);
    }
    return siteFiles(capabilities, options.root, resolved, { base: null, hosts: "site", copyAssets: false });
  };
  /** The text of `error` in the engine's form of a diagnostic, with its source line, as the
   * other commands print it. */
  const errorText = async (error: unknown): Promise<string> => {
    const lines: string[] = [];
    const diagnostics = diagnosticsOf(capabilities, error, rootFiles(capabilities, options.root));
    await printDiagnostics(capabilities, options.root, diagnostics, (text) => void lines.push(text));
    return lines.join("\n");
  };
  /** Prints why the files could not be made once, and gives the text for each request until the
   * next change (500). */
  const failed = async (error: unknown): Promise<string> => {
    const text = await errorText(error);
    capabilities.log.err(`aula web: ${text}`);
    return text;
  };
  /** The site of `paths`, or the text of why it could not be made. */
  const make = async (paths: readonly string[] | null | undefined): Promise<Either<string, Site>> => {
    const made = await settled(build(paths));
    if (made._tag === "Right") return made;
    return { _tag: "Left", left: await failed(made.left) };
  };
  // The headers of cross-origin isolation (#933): the page of `aula web` is isolated on its first
  // load, so a narrator can use WebAssembly threads. A static host cannot send them: there, the
  // page's service worker adds them (packages/aula-player/src/isolation/).
  const engine = await getEngineMemoized(capabilities);
  const isolation: Headers = Object.fromEntries(engine.site.isolationHeaders());
  // The files of the site now: made when the server starts, and again after each change.
  const watching = changes(capabilities, isolation, (paths) => {
    site = make(paths);
  });
  let site = make(null);
  const files = async (): Promise<Either<string, Site["files"]>> => {
    const made = await site;
    return made._tag === "Right" ? { _tag: "Right", right: made.right.files } : made;
  };
  const server = createServer((request, response) => {
    answer(isolation, watching, files, request, response).catch(async (error: unknown) => {
      const text = await errorText(error);
      capabilities.log.err(`aula web: ${request.url ?? ""}: ${text}`);
      if (!response.headersSent) send(isolation, request, response, `${text}\n`, "text/plain", 500);
      else response.destroy();
    });
  });
  server.listen(options.port, host);
  await once(server, "listening");
  const address = server.address();
  const port = typeof address === "object" && address != null ? address.port : options.port;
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
  // The initial build may still be in flight: finish it while the run is open, so it cannot
  // outlive the command and fail against a closed run.
  await site;
}

function send(
  isolation: Headers,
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
    ...isolation,
  });
  if (request.method === "HEAD") response.end();
  else response.end(data);
}

const notFound = (isolation: Headers, request: IncomingMessage, response: ServerResponse): void => {
  send(isolation, request, response, "Not found\n", "text/plain", 404);
};

/** The file of the site at the URL path `path` (`/a/` is `a/index.html`), or null when the path is
 * not a path of a site. */
export function sitePath(path: string): string | null | undefined {
  const parts = path.slice(1).split("/");
  try {
    const file = parts.map((part) => decodeURIComponent(part)).join("/");
    return file === "" || file.endsWith("/") ? `${file}index.html` : file;
  } catch {
    return null;
  }
}

async function answer(
  isolation: Headers,
  watching: Changes,
  files: () => Promise<Either<string, Site["files"]>>,
  request: IncomingMessage,
  response: ServerResponse,
): Promise<void> {
  const path = new URL(request.url ?? "/", "http://localhost").pathname;
  if (request.method !== "GET" && request.method !== "HEAD") {
    notFound(isolation, request, response);
    return;
  }
  if (path === "/changes") {
    watching.stream(response);
    return;
  }
  const made = await files();
  if (made._tag === "Left") {
    send(isolation, request, response, `${made.left}\n`, "text/plain", 500);
    return;
  }
  const site = made.right;
  const file = sitePath(path);
  if (file != null) {
    const direct = site.get(file);
    // A bare folder path (`/start-here`) is its `index.html`, as a static host serves it.
    const nestedFile = `${file}/index.html`;
    const nested = direct == null ? site.get(nestedFile) : undefined;
    const served = direct ?? nested;
    if (served != null) {
      send(isolation, request, response, await served.read(), served.contentType, 200);
      return;
    }
  }
  notFound(isolation, request, response);
}
