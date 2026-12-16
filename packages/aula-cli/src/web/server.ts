// `aula web`: the site of the projects of the entry module of the root, served on a listen host (default 127.0.0.1). The server serves the
// files of `siteFiles` (site.ts), the same files that `aula site` writes (ADR 04), from memory. It
// makes them again after each change of the watched files. The browser runs the prebuilt bundle
// on the engine and narrates with aula-voice.
//
// The differences with `aula site` (ADR 04):
// - The site bundle (`bundle-<build id>.json`) carries the diagnostics of the code when it has
//   some (`aula site` stops on them).
// - The page loads the hosted files from the site's `aula-assets/` (`siteHosts`), and the server
//   serves them from the CLI's asset cache, so the page works with no network: `GET
//   /aula-assets/<sha256>/<file>`, aula-voice's weight file, a stem of the pinned music library or
//   a file of each voice of the table (#934) or a file of a tagger. The first request downloads the file from its host
//   and checks its SHA-256, as the first narration does. The CLI's npm package has no copy.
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

import { once } from "node:events";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { dirname, join } from "node:path";

import type { Capabilities } from "@beff/diy";
import { isNarrationLanguage, type NarrationLanguage } from "@beff/aula";
import { AulaError, Problems } from "aula-engine";
import {
  aulaVoiceOf,
  AULA_VOICE_WEIGHTS,
  assetUrl,
  LANGUAGE_PIPES,
  type PinnedFile,
  SITE_ASSETS,
  hasTagger,
  TAGGER_FILES,
  VOICES,
  voiceFiles,
} from "aula-voice";
import { MUSIC_LIBRARY, type StemFile } from "aula-music";
import type { LocalVideo } from "aula-project";
import { contentType } from "aula-site";

import { nodeTree } from "../bundler.ts";
import type {
  ClockCapability,
  LogCapability,
  MusicFilesCapability,
  WatchCapability,
  HostedFilesCapability,
  WeightsCapability,
} from "../capabilities.ts";
import type { FsCapability } from "aula-voice/node";
import { exists } from "../video.ts";
import { type Resolved, type SiteFiles, siteAssetPath, siteFiles, within } from "../site.ts";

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

/** The pinned weight files of the languages whose aula-voice pin differs from the default
 * language's (`LANGUAGE_PIPES` of `aula-voice`): the server serves each at its assets
 * path, with no branch on a language. A new pinned language joins by its pipe row. */
const OTHER_WEIGHT_FILES: readonly PinnedFile[] = Object.keys(LANGUAGE_PIPES)
  .filter(isNarrationLanguage)
  .flatMap((language) =>
    aulaVoiceOf(language).file.sha256 === AULA_VOICE_WEIGHTS.sha256 ? [] : [voiceFiles("aula/aula", language)[0]!],
  );

/** The stem file of the pinned library at `path` from the server's root, if there is one. */
const stemAt = (path: string): StemFile | undefined | null =>
  Object.values(MUSIC_LIBRARY.tracks)
    .flatMap((track) => track.instruments.flatMap((i) => i.takes))
    .find((file) => assetUrl(ASSETS, file) === path);

/** The pinned file of a voice that is not aula-voice at `path` from the server's root, if there
 * is one: each voice of the table, so the page can run each voice (#934). */
const voiceFileAt = (path: string): PinnedFile | undefined | null =>
  Object.values(VOICES)
    .flatMap((voice) => (voice.provider === "aula" ? [] : voice.files))
    .find((file) => `/${siteAssetPath(file)}` === path);

/** The pinned file of the tagger of `language` (the root's `aula.json`) at `path` from the
 * server's root, if there is one. The server serves no file of the tagger of another language. */
const taggerFileAt = (path: string, language: NarrationLanguage | undefined | null): PinnedFile | undefined | null =>
  language == null || !hasTagger(language)
    ? null
    : Object.values(TAGGER_FILES[language]).find((file) => `/${siteAssetPath(file)}` === path);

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
  let running: Promise<T> | undefined | null;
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
    try {
      const resolved = await resolveRootProjects(capabilities, options.root, includeDrafts);
      for (const input of resolved.inputs) {
        watching.served(tree.diskPath(input));
      }
      return { _tag: "Right", right: resolved };
    } catch (error) {
      // Chapter/project diagnostics are a Left for the page (alert), not an HTTP 500.
      if (!(error instanceof Problems)) throw error;
      for (const diagnostic of error.diagnostics) {
        const file = diagnostic.location?.file;
        if (file == null) continue;
        const disk = tree.diskPath(file);
        if (exists(capabilities, disk)) watching.served(disk);
      }
      return { _tag: "Left", left: error.diagnostics };
    }
  };
  /** The list of videos of the last build that had no diagnostics. */
  let listed: Listed[] = [];
  /** The language of the root (its `aula.json`) at the last build that had no diagnostics: the
   * server serves the files of the tagger of this language only. */
  let language: NarrationLanguage | undefined | null;
  /** The files of the site (`siteFiles`), as `aula site` makes them, with the hosts of
   * the page at the site's `aula-assets/`. Its media files are inputs of the bundle: `resolve`
   * watches them. After a change of `paths` (null at the start), it prints what changed. */
  const make = async (paths: readonly string[] | null | undefined): Promise<SiteFiles> => {
    const resolved = await resolve();
    const before = listed;
    if (resolved._tag === "Right") {
      listed = listedOf(options.root, resolved.right.projects);
      language = resolved.right.language;
    }
    for (const line of paths == null ? [] : changeLines(options.root, before, listed, paths)) {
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
    answer(capabilities, watching, weights, files, () => language, request, response).catch((error: unknown) => {
      const fix = error instanceof AulaError && error.hint != null ? `: ${error.hint}` : "";
      const message = `${error instanceof Error ? error.message : String(error)}${fix}`;
      capabilities.log.err(`aula web: ${request.url ?? ""}: ${message}`);
      if (!response.headersSent) send(request, response, `${message}\n`, "text/plain", 500);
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
}

/** The headers of a cross-origin isolated page (#933): the page of `aula web` is isolated on its
 * first load, so a narrator can use WebAssembly threads. The page's files are all of this server,
 * so `require-corp` blocks none of them. A static host cannot send them: there, the page's service
 * worker adds them (packages/aula-player/src/isolation/). */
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
  capabilities: Capabilities<MusicFilesCapability | HostedFilesCapability>,
  watching: Changes,
  weights: () => Promise<Uint8Array>,
  files: () => Promise<SiteFiles>,
  rootLanguage: () => NarrationLanguage | undefined | null,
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
  for (const file of OTHER_WEIGHT_FILES) {
    if (path !== `/${siteAssetPath(file)}`) continue;
    const [bytes] = await capabilities.hostedFiles([file]);
    send(request, response, bytes ?? new Uint8Array(), "application/octet-stream", 200);
    return;
  }
  const voiceFile = voiceFileAt(path);
  if (voiceFile) {
    const [bytes] = await capabilities.hostedFiles([voiceFile]);
    send(request, response, bytes ?? new Uint8Array(), "application/octet-stream", 200);
    return;
  }
  const taggerFile = taggerFileAt(path, rootLanguage());
  if (taggerFile) {
    const [bytes] = await capabilities.hostedFiles([taggerFile]);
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
  if (file != null) {
    const direct = site.get(file);
    // A bare folder path (`/start-here`) is its `index.html`, as a static host serves it.
    const nestedFile = `${file}/index.html`;
    const nested = direct == null ? site.get(nestedFile) : undefined;
    const read = direct ?? nested;
    if (read != null) {
      const served = direct != null ? file : nestedFile;
      send(request, response, await read(), contentType(served) ?? "application/octet-stream", 200);
      return;
    }
  }
  notFound(request, response);
}
