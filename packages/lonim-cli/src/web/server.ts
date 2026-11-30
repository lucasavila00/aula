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
//
// The server imports the entry module once, and again only when a workspace file changes
// (reload.ts). Then each build makes again the chapters whose scenes changed, and its progress
// carries a "changed" event, so the page reloads those chapters.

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
  WatchCapability,
} from "../capabilities.ts";
import { Parsers } from "../parsers.ts";
import { pickProject, relative, type Project, type Workspace } from "../project.ts";
import { asset, plain } from "./page.ts";
import { commonFolder, watcher, type Changes } from "./reload.ts";
import { Build, errorText, run } from "./stream.ts";
import type { Progress, Videos } from "./types.ts";

type WebCapability =
  | ClockCapability
  | EngineCapability
  | EnvCapability
  | FsCapability
  | LocksCapability
  | LogCapability
  | RunnerCapability
  | SpawnCapability;

type WebCapabilities = Capabilities<WebCapability>;

/** How long a file request waits for a build to start, in seconds. */
const START = 5;

/** One build this server started, the project it builds, and its end. */
interface Run {
  build: Build;
  project: Project;
  finished: Promise<void>;
}

interface State {
  workspace: Workspace;
  /** The projects the page lists, by slug or index; empty for all. */
  only: readonly string[];
  /** The projects of the last import of the entry module that worked. */
  projects: Project[];
  /** The error of the last import, when it failed. */
  failure: string | null;
  /** The number of changes so far. */
  version: number;
  /** slug -> the running or finished build this server started. */
  runs: Map<string, Run>;
  /** Emits `slug` when a build of it starts. */
  started: EventEmitter;
}

/** Serves the page on `127.0.0.1:<port>` (0 picks a free port) until `stop` aborts (the
 * CLI aborts it on SIGINT or SIGTERM), listing the projects `only` names (default all). */
export async function serve(
  capabilities: Capabilities<WebCapability | WatchCapability>,
  options: { workspace: Workspace; only: readonly string[]; port: number; stop: AbortSignal },
): Promise<void> {
  const state: State = {
    workspace: options.workspace,
    only: options.only,
    projects: [],
    failure: null,
    version: 0,
    runs: new Map(),
    started: new EventEmitter().setMaxListeners(0),
  };
  await load(capabilities, state);
  // A reload can import modules in new folders: the watch then covers them too.
  const files = watcher(capabilities, (changes) =>
    reload(capabilities, state, changes)
      .then(() => {
        files.follow(commonFolder(capabilities.runner.modules()));
      })
      .catch((error: unknown) => {
        capabilities.log.err(`lonim web: reload: ${errorText(capabilities, error)}`);
      }),
  );
  files.follow(commonFolder(capabilities.runner.modules()));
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
    files.close();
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
      json(request, response, videos(state));
      return;
    }
    const file = await asset(capabilities, path);
    if (file) {
      send(request, response, file.body, file.kind, 200);
      return;
    }
    if (path.startsWith("/progress/")) {
      json(request, response, progress(state, path.slice("/progress/".length)));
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

/** Imports the entry module; true when it worked. Its error is kept for the pages. */
async function load(capabilities: Capabilities<EngineCapability | RunnerCapability>, state: State): Promise<boolean> {
  try {
    state.projects = await capabilities.runner.projects();
    state.failure = null;
    return true;
  } catch (error) {
    state.failure = errorText(capabilities, error);
    return false;
  }
}

/** Workspace files changed: imports the entry module again when it imports one of them, and
 * makes each build make again the chapters that changed. */
async function reload(capabilities: WebCapabilities, state: State, files: Changes): Promise<void> {
  const changed = capabilities.runner.change(files);
  if (changed.length === 0) return;
  const names = changed.map((file) => relative(state.workspace, file)).join(", ");
  if (!(await load(capabilities, state))) {
    capabilities.log.err(`lonim web: ${names} changed; the entry module does not import:\n${state.failure ?? ""}`);
    return;
  }
  state.version += 1;
  capabilities.log.out(`lonim web: ${names} changed`);
  for (const [slug, current] of state.runs) {
    const project = state.projects.find((p) => p.slug === slug);
    if (project === undefined) {
      current.build.stopping = true;
      state.runs.delete(slug);
      continue;
    }
    const chapters = changedChapters(current.project, project);
    if (chapters.length === 0) {
      current.project = project;
      current.build.changed = { type: "changed", version: state.version, chapters: [] };
      current.build.emit("change");
      continue;
    }
    // The new build starts when the old one stops, with the chapters that did not change.
    const kept = current.build.keep(chapters);
    const build = new Build();
    build.start(current.build.titles, current.build.durations, kept);
    build.changed = {
      type: "changed",
      version: state.version,
      chapters: [...build.done.keys()].filter((i) => !kept.has(i)),
    };
    current.build.stopping = true;
    const finished = current.finished.then(() => run(capabilities, state.workspace, project, build, kept));
    state.runs.set(slug, { build, project, finished });
    state.started.emit(slug);
  }
}

/** The chapters of `next` that differ from `previous`, by index (0 is the title card). An
 * unchanged scene module is not evaluated again, so its scene is the same object. */
export function changedChapters(
  previous: { title: string; chapters: readonly unknown[] },
  next: { title: string; chapters: readonly unknown[] },
): number[] {
  const all = [...Array(next.chapters.length + 1).keys()];
  if (previous.chapters.length !== next.chapters.length) return all;
  return all.filter((i) =>
    i === 0 ? previous.title !== next.title : previous.chapters[i - 1] !== next.chapters[i - 1],
  );
}

/** The project `slug` as last imported. */
function known(state: State, slug: string): Project {
  if (state.projects.length === 0 && state.failure !== null) throw new Error(state.failure);
  return pickProject(state.projects, slug);
}

/** The videos the page lists. Moves still `todo` hold the picture, so a project that is only
 * written plays as an animatic. */
function videos(state: State): Videos {
  if (state.failure !== null) throw new Error(state.failure);
  const all = state.projects;
  const listed = state.only.length ? state.only.map((name) => pickProject(all, name)) : all;
  return Parsers.Videos.parse({ videos: listed.map((p) => ({ slug: p.slug, title: p.title })) });
}

/** Starts a build, unless one is running. */
async function watch(capabilities: WebCapabilities, state: State, slug: string): Promise<void> {
  const project = known(state, slug);
  if (state.runs.get(slug)?.build.running === true) return;
  // The old build's files go first: held requests must not get them.
  await capabilities.fs.rm(join(project.output, "watch"), { recursive: true, force: true });
  if (state.runs.get(slug)?.build.running === true) return;
  const build = new Build();
  state.runs.set(slug, { build, project, finished: run(capabilities, state.workspace, project, build) });
  state.started.emit(slug);
}

/** `POST /watch/<slug>/seek?t=<seconds>`: the viewer sought there; the build makes that
 * chapter next. */
function seek(state: State, slug: string, query: URLSearchParams): void {
  const parsed = Parsers.SeekQuery.safeParse(Object.fromEntries(query));
  const seconds = parsed.success && parsed.data.t !== "" ? Number(parsed.data.t) : Number.NaN;
  if (!Number.isFinite(seconds)) throw new Error("seek needs ?t=<seconds>");
  state.runs.get(slug)?.build.seek(seconds);
}

/** The build's status: chapters narrated and rendering, seconds published, the last log
 * line, the lock it waits for, its error or the import's, and the last change. */
function progress(state: State, slug: string): Progress {
  const current = state.runs.get(slug)?.build;
  if (current === undefined) known(state, slug);
  const now = current?.progress() ?? { building: false, step: "" };
  return Parsers.Progress.parse(state.failure === null ? now : { ...now, error: state.failure });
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
  capabilities: Capabilities<ClockCapability | FsCapability>,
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
  const project = known(state, slug);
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
    const build = state.runs.get(slug)?.build;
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
