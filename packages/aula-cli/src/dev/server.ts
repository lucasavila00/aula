// `aula dev`: the site of the projects of the entry module of the repository, served on a listen host (default 127.0.0.1). The server serves the
// files of `siteFiles` (build.ts), each with its media type, the same files that `aula build` writes (ADR 04), from memory. It
// makes them again after each change of the watched files. The browser runs the prebuilt bundle
// on the engine and narrates with aula-voice.
//
// The differences with `aula build` (ADR 04):
// - The site list (`site-<hash>.json`) carries the diagnostics of the code when it has
//   some (`aula build` stops on them).
// - The page loads the hosted files from `aula-cdn/<key>` (`copyCdn` of `siteFiles`), and
//   the server serves them from the CLI's asset cache, so the page works with no network: the
//   weight file of aula-voice, the files of each voice of the table (#934), the files of the
//   tagger of the language and the stems of the beds of the videos, each at its URL in the site.
//   The first request downloads the file from its host and checks its SHA-256, as the first
//   narration does. The CLI's npm package has no copy.
// - `GET /changes`: server-sent events, one `changed` event each time watched files change. The page
//   then reads the root page, which names the new site list. The
//   server watches the workspace folders and the folders of the inputs of the bundle (the modules,
//   the kits, and the imported files of the scenes), and waits until no file changed for 0.1
//   seconds (reload.ts).
// - After each change, it prints on stdout what it saw, one line for each fact (#1230): a video
//   added or removed, a new order or new titles in the list of videos, the changed files of each
//   video (relative to the folder of its video module), and each changed file in no video folder.
// - Each file has the `Cache-Control` of `cache-control` of the engine (ADR 44), and each answer the
//   headers of cross-origin isolation, which a static host cannot send.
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
  type ChangeVideo,
  getEngine,
  getEngineMemoized,
  settled,
  type AssetsCapability,
  type RunStorageCapability,
} from "aula-engine";
import type { LocalVideo } from "aula-project";

import { nodeTree } from "../bundler.ts";
import type { HostedFilesCapability, RepositoryModulesCapability, WatchCapability } from "../capabilities.ts";
import type { FsCapability } from "aula-voice/node";
import { exists, host as repositoryFiles } from "../video.ts";
import { type Resolved, type Site, siteFiles } from "../build.ts";

import { invalidateRepository, resolveRepositoryProjects } from "../workspace-load.ts";
import { watcher } from "./reload.ts";

type DevCapabilities = Capabilities<
  | AssetsCapability
  | ClockCapability
  | FsCapability
  | RepositoryModulesCapability
  | HostedFilesCapability
  | RunStorageCapability
  | LogCapability
  | WatchCapability
>;

/** The headers of an answer: HTTP's, by name. */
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
  fixed: Headers,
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
        ...fixed,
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

/** Watches the repository and its immediate project/section folders so adding, removing or
 * renaming a project folder triggers a rebuild. */
async function watchWorkspaceFolders(
  capabilities: Capabilities<FsCapability>,
  repository: string,
  watching: Changes,
): Promise<void> {
  watching.folder(repository);
  const top = await capabilities.fs.readdir(repository, { withFileTypes: true });
  for (const entry of top) {
    if (entry.name.startsWith(".") || entry.name === "node_modules") continue;
    const sub = join(repository, entry.name);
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

/** The videos of the list of the page, with the folder of the file of each `AulaVideo` call, on
 * disk, as the engine's `change-lines` compares them from one change to the next. */
const listedOf = (repository: string, projects: readonly LocalVideo[]): ChangeVideo[] =>
  projects.map((project) => ({
    id: project.id,
    title: project.title,
    folder: dirname(join(repository, project.file)),
  }));

/** Serves the site of the folder on `<host>:<port>` (host defaults to `127.0.0.1`; port 0 picks a
 * free port) until `stop` aborts (the CLI aborts it on SIGINT or SIGTERM). */
export async function serve(
  capabilities: DevCapabilities,
  options: {
    repository: string;
    port: number;
    host?: string | null | undefined;
    includeDrafts?: boolean | null | undefined;
    stop: AbortSignal;
  },
): Promise<void> {
  const engine = await getEngineMemoized(capabilities);
  const host = options.host ?? engine.site.defaultHost();
  const includeDrafts = options.includeDrafts === true;
  const tree = nodeTree(capabilities, options.repository);
  /** The projects of the folder, or the diagnostics of its code; it watches the folders of the
   * files that they read. */
  const resolve = async (): Promise<Resolved> => {
    await watchWorkspaceFolders(capabilities, options.repository, watching);
    const resolved = await resolveRepositoryProjects(capabilities, options.repository, includeDrafts);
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
  let listed: ChangeVideo[] = [];
  /** The files of the site (`siteFiles`), as `aula build` makes them, with the hosted files in
   * the site. Its media files are inputs of the bundle: `resolve` watches them. After a change of
   * `paths` (null at the start), it prints what changed. */
  const build = async (paths: readonly string[] | null | undefined): Promise<Site> => {
    if (paths != null) await invalidateRepository(capabilities, options.repository);
    const resolved = await resolve();
    const before = listed;
    if (resolved._tag === "Right") listed = listedOf(options.repository, resolved.right.projects);
    for (const line of paths == null ? [] : engine.site.changeLines(options.repository, before, listed, [...paths])) {
      capabilities.log.out(`aula dev: ${line}`);
    }
    return siteFiles(capabilities, options.repository, resolved, {
      base: null,
      copyCdn: true,
      bundleVoices: false,
      host: { tag: "dev" },
    });
  };
  /** The text of `error` in the engine's form of a diagnostic, as the other commands print it. */
  const errorText = (error: unknown): string => {
    const diagnostics = diagnosticsOf(capabilities, error, repositoryFiles(capabilities, options.repository));
    return engine.engine.renderDiagnostics(diagnostics).trimEnd();
  };
  /** Prints why the files could not be made once, and gives the text for each request until the
   * next change (500). */
  const failed = (error: unknown): string => {
    const text = errorText(error);
    capabilities.log.err(`aula dev: ${text}`);
    return text;
  };
  /** The site of `paths`, or the text of why it could not be made. */
  const make = async (paths: readonly string[] | null | undefined): Promise<Either<string, Site>> => {
    const made = await settled(build(paths));
    if (made._tag === "Right") return made;
    return { _tag: "Left", left: failed(made.left) };
  };
  // The headers of cross-origin isolation (#933): the page of `aula dev` is isolated on its first
  // load, so a narrator can use WebAssembly threads. A static host cannot send them: there, the
  // page's service worker adds them (packages/aula-player/src/isolation/).
  // The browser asks again for each answer (`cache-control` of a fixed name), but for a file with a
  // hash of its content in its name (`answer`).
  const fixed: Headers = {
    ...Object.fromEntries(engine.site.isolationHeaders()),
    "Cache-Control": engine.site.cacheControl("", false),
  };
  // The files of the site now: made when the server starts, and again after each change.
  const watching = changes(capabilities, fixed, (paths) => {
    site = make(paths);
  });
  let site = make(null);
  const files = async (): Promise<Either<string, Site["files"]>> => {
    const made = await site;
    return made._tag === "Right" ? { _tag: "Right", right: made.right.files } : made;
  };
  const server = createServer((request, response) => {
    answer(capabilities, fixed, watching, files, request, response).catch((error: unknown) => {
      const text = errorText(error);
      capabilities.log.err(`aula dev: ${request.url ?? ""}: ${text}`);
      if (!response.headersSent) send(fixed, request, response, `${text}\n`, "text/plain", 500);
      else response.destroy();
    });
  });
  server.listen(options.port, host);
  await once(server, "listening");
  const address = server.address();
  const port = typeof address === "object" && address != null ? address.port : options.port;
  const open = `http://${engine.site.openHost(host)}:${String(port)}/`;
  const bindNote = host === "0.0.0.0" || host === "::" || host === "[::]" ? ` (listening on ${host})` : "";
  capabilities.log.out(`aula dev: open ${open} in a browser${bindNote} (Ctrl-C stops it)`);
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
  headers: Headers,
  request: IncomingMessage,
  response: ServerResponse,
  body: string | Uint8Array,
  kind: string,
  status: number,
): void {
  const data = typeof body === "string" ? Buffer.from(body) : body;
  response.writeHead(status, {
    "Content-Type": kind,
    "Content-Length": data.length,
    ...headers,
  });
  if (request.method === "HEAD") response.end();
  else response.end(data);
}

const notFound = (fixed: Headers, request: IncomingMessage, response: ServerResponse): void => {
  send(fixed, request, response, "Not found\n", "text/plain", 404);
};

async function answer(
  capabilities: Capabilities<RunStorageCapability>,
  fixed: Headers,
  watching: Changes,
  files: () => Promise<Either<string, Site["files"]>>,
  request: IncomingMessage,
  response: ServerResponse,
): Promise<void> {
  const path = new URL(request.url ?? "/", "http://localhost").pathname;
  if (request.method !== "GET" && request.method !== "HEAD") {
    notFound(fixed, request, response);
    return;
  }
  if (path === "/changes") {
    watching.stream(response);
    return;
  }
  const made = await files();
  if (made._tag === "Left") {
    send(fixed, request, response, `${made.left}\n`, "text/plain", 500);
    return;
  }
  const site = made.right;
  const candidates = getEngine(capabilities).site.urlFiles(path);
  if (candidates != null) {
    for (const file of candidates) {
      const served = site.get(file);
      if (served != null) {
        const cache = getEngine(capabilities).site.cacheControl(file, false);
        const headers = { ...fixed, "Cache-Control": cache };
        send(headers, request, response, await served.read(), served.contentType, 200);
        return;
      }
    }
  }
  notFound(fixed, request, response);
}
