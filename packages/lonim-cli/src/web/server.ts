// `lonim web`: watch any lonim video on demand, building it while it plays.
//
// A local HTTP server serves the page (page.ts: the web player that packages/lonim-app builds
// into web/app/) and the videos it lists. The page lists the projects
// (moves still `todo` hold the picture: an animatic). Clicking one starts a stream.ts build
// in this process. As each chapter is narrated, the build writes its narration and its
// Lottie animation, and the player plays the whole video as one timeline, with the
// narration audio as the clock, while the rest are built. A seek into a chapter not built
// yet makes the build do that chapter next.
//
// Routes: `GET /` (the page), `GET /assets/<file>`, `GET /videos`, `POST /watch/<slug>`,
// `POST /watch/<slug>/seek?t=<seconds>`, `GET /progress/<slug>`,
// `GET /files/<slug>/watch/<file>` (`NNNN.wav` and `NNNN.json`, with byte ranges). Every
// `GET` route answers `HEAD` too.

import { EventEmitter, once } from "node:events";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { join } from "node:path";

import type { Capabilities } from "@beff/diy";

import type {
  ClockCapability,
  EngineCapability,
  EnvCapability,
  FsCapability,
  LocksCapability,
  LogCapability,
  RunnerCapability,
  SpawnCapability,
} from "../capabilities.ts";
import { Parsers } from "../parsers.ts";
import { pickProject, type Project, type Workspace } from "../project.ts";
import { asset, plain } from "./page.ts";
import { Build, run } from "./stream.ts";
import type { Progress, Videos } from "./types.ts";

type WebCapabilities = Capabilities<
  | ClockCapability
  | EngineCapability
  | EnvCapability
  | FsCapability
  | LocksCapability
  | LogCapability
  | RunnerCapability
  | SpawnCapability
>;

/** How long a file request waits for a build to start, in seconds. */
const START = 5;

interface State {
  workspace: Workspace;
  /** The projects the page lists, by slug or index; empty for all. */
  only: readonly string[];
  /** The projects as last loaded. */
  projects: Project[];
  /** slug -> the running or finished build this server started. */
  builds: Map<string, Build>;
  /** Emits `slug` when a build of it starts. */
  started: EventEmitter;
}

/** Serves the page on `127.0.0.1:<port>` (0 picks a free port) until `stop` aborts (the
 * CLI aborts it on SIGINT or SIGTERM), listing the projects `only` names (default all). */
export async function serve(
  capabilities: WebCapabilities,
  options: { workspace: Workspace; only: readonly string[]; port: number; stop: AbortSignal },
): Promise<void> {
  const state: State = {
    workspace: options.workspace,
    only: options.only,
    projects: [],
    builds: new Map(),
    started: new EventEmitter().setMaxListeners(0),
  };
  const server = createServer((request, response) => {
    answer(capabilities, state, request, response).catch((error: unknown) => {
      const message = error instanceof Error ? error.message : String(error);
      capabilities.log.err(`lonim web: ${request.url ?? ""}: ${message}`);
      if (!response.headersSent) send(request, response, `${message}\n`, "text/plain", 500);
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

const json = (
  request: IncomingMessage,
  response: ServerResponse,
  value: Progress | Videos | Record<string, never>,
): void => {
  send(request, response, JSON.stringify(value), "application/json", 200);
};

async function answer(
  capabilities: WebCapabilities,
  state: State,
  request: IncomingMessage,
  response: ServerResponse,
): Promise<void> {
  const url = new URL(request.url ?? "/", "http://localhost");
  const path = url.pathname;
  if (request.method === "GET" || request.method === "HEAD") {
    if (path === "/videos") {
      json(request, response, await videos(capabilities, state));
      return;
    }
    const file = await asset(capabilities, path);
    if (file) {
      send(request, response, file.body, file.kind, 200);
      return;
    }
    if (path.startsWith("/progress/")) {
      json(request, response, await progress(capabilities, state, path.slice("/progress/".length)));
      return;
    }
    if (path.startsWith("/files/")) {
      await serveFile(capabilities, state, path.slice("/files/".length), request, response);
      return;
    }
    notFound(request, response);
    return;
  }
  if (request.method === "POST" && path.startsWith("/watch/")) {
    const rest = path.slice("/watch/".length);
    if (rest.endsWith("/seek")) seek(state, rest.slice(0, -"/seek".length), url.searchParams);
    else await watch(capabilities, state, rest);
    json(request, response, {});
    return;
  }
  notFound(request, response);
}

/** Loads the projects fresh (scene edits show), and keeps them for the file requests. */
async function reload(capabilities: Capabilities<RunnerCapability>, state: State): Promise<Project[]> {
  state.projects = await capabilities.runner.projects();
  return state.projects;
}

/** The project `slug` as last loaded. */
async function known(capabilities: Capabilities<RunnerCapability>, state: State, slug: string): Promise<Project> {
  const loaded = state.projects.length ? state.projects : await reload(capabilities, state);
  return pickProject(loaded, slug);
}

/** The videos the page lists. Moves still `todo` hold the picture, so a project that is only
 * written plays as an animatic. */
async function videos(capabilities: Capabilities<RunnerCapability>, state: State): Promise<Videos> {
  const all = await reload(capabilities, state);
  const listed = state.only.length ? state.only.map((name) => pickProject(all, name)) : all;
  return Parsers.Videos.parse({ videos: listed.map((p) => ({ slug: p.slug, title: p.title })) });
}

/** Starts a build, unless one is running. */
async function watch(capabilities: WebCapabilities, state: State, slug: string): Promise<void> {
  const project = pickProject(await reload(capabilities, state), slug);
  if (state.builds.get(slug)?.running === true) return;
  // The old build's files go first: held requests must not get them.
  await capabilities.fs.rm(join(project.output, "watch"), { recursive: true, force: true });
  if (state.builds.get(slug)?.running === true) return;
  const build = new Build();
  state.builds.set(slug, build);
  void run(capabilities, state.workspace, project, build);
  state.started.emit(slug);
}

/** `POST /watch/<slug>/seek?t=<seconds>`: the viewer sought there; the build makes that
 * chapter next. */
function seek(state: State, slug: string, query: URLSearchParams): void {
  const parsed = Parsers.SeekQuery.safeParse(Object.fromEntries(query));
  const seconds = parsed.success && parsed.data.t !== "" ? Number(parsed.data.t) : Number.NaN;
  if (!Number.isFinite(seconds)) throw new Error("seek needs ?t=<seconds>");
  state.builds.get(slug)?.seek(seconds);
}

/** The build's status: chapters narrated and rendering, seconds published, the last log
 * line, the lock it waits for and its error. */
async function progress(capabilities: Capabilities<RunnerCapability>, state: State, slug: string): Promise<Progress> {
  await known(capabilities, state, slug);
  return Parsers.Progress.parse(state.builds.get(slug)?.progress() ?? { building: false, step: "" });
}

const KINDS = new Map([
  [".wav", "audio/wav"],
  [".json", "application/json"],
]);

/** A file of the build's `watch/` folder: each chapter's narration (`NNNN.wav`) and Lottie
 * animation (`NNNN.json`), with byte ranges. While the build runs, a request for a file not
 * written yet waits for it, so the page can give its audio element the next chapter (and
 * call play() inside the click) before that chapter exists. */
async function serveFile(
  capabilities: Capabilities<ClockCapability | FsCapability | RunnerCapability>,
  state: State,
  rest: string,
  request: IncomingMessage,
  response: ServerResponse,
): Promise<void> {
  const at = rest.indexOf("/watch/");
  const slug = rest.slice(0, at);
  const name = rest.slice(at + "/watch/".length);
  const kind = KINDS.get(name.slice(name.lastIndexOf(".")));
  if (at < 0 || !plain(name) || kind === undefined) {
    notFound(request, response);
    return;
  }
  const project = await known(capabilities, state, slug);
  const data = await waitFor(capabilities, state, slug, join(project.output, "watch", name));
  if (!data) {
    notFound(request, response);
    return;
  }
  const wanted = request.headers.range ?? "";
  if (!wanted.startsWith("bytes=")) {
    send(request, response, data, kind, 200, { "Accept-Ranges": "bytes" });
    return;
  }
  const span = range(wanted.slice("bytes=".length), data.length);
  if (!span) {
    send(request, response, new Uint8Array(), kind, 416, { "Content-Range": `bytes */${String(data.length)}` });
    return;
  }
  const [start, end] = span;
  send(request, response, data.subarray(start, end + 1), kind, 206, {
    "Content-Range": `bytes ${String(start)}-${String(end)}/${String(data.length)}`,
    "Accept-Ranges": "bytes",
  });
}

/** The bytes of `path`, once the build of `slug` has written it; null when the build ends
 * without it. Without a running build it waits a few seconds, for a request that arrives
 * just before the click's `POST /watch` starts one. */
async function waitFor(
  capabilities: Capabilities<ClockCapability | FsCapability>,
  state: State,
  slug: string,
  path: string,
): Promise<Uint8Array | null> {
  const deadline = capabilities.clock.now() + START * 1000;
  for (;;) {
    // Listen before looking, so a file written in between is not missed.
    const build = state.builds.get(slug);
    const running = build?.running === true;
    const left = (deadline - capabilities.clock.now()) / 1000;
    const changed = running
      ? once(build, "change")
      : once(state.started, slug, { signal: capabilities.clock.timeout(Math.max(0, left)) }).catch(() => []);
    const data = await capabilities.fs.readFile(path).catch(() => null);
    if (data) return data;
    if (!running && left <= 0) return null;
    await changed;
  }
}

/** The first and last byte of a `Range: bytes=` spec (`A-B`, `A-` or `-N`) in a file of
 * `length` bytes, or null when it is not satisfiable. */
export function range(spec: string, length: number): [number, number] | null {
  const match = /^(\d*)-(\d*)$/.exec(spec);
  if (!match || length === 0) return null;
  const [, first = "", last = ""] = match;
  let start: number;
  let end: number;
  if (first === "") {
    if (last === "") return null;
    start = length - Math.min(Number(last), length);
    end = length - 1;
  } else {
    start = Number(first);
    end = last === "" ? length - 1 : Math.min(Number(last), length - 1);
  }
  return start <= end ? [start, end] : null;
}
