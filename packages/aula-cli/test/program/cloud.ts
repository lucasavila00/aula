// `aula build-cloud` in a test, with a server of this machine in place of an aula-cloud install and of its speech server.
import * as fs from "node:fs/promises";
import type http from "node:http";
import { buffer } from "node:stream/consumers";

import { HOSTED_LIST } from "aula-engine/built-files";
import type { BuildJson, PlayFile, SiteVideo, SnapshotVideo } from "aula-contract";
import { hostedFile } from "aula-engine/test";

import { serverVoices, SPEECH_COST, speechWav } from "../support/speech-wav.ts";
import { aula, NO_PROGRAMS } from "../support/run.ts";
import { startServer, type TestServer } from "../support/server.ts";

/** What the server does with a request of a file: it gives the file, other bytes, an error, or 404 as an install of an older
 * version (`old`). */
type Mode = "good" | "wrong" | "down" | "old";

export interface Cloud extends TestServer {
  mode: Mode;
  /** Its next answers to a request for speech, before it speaks: the status, the headers and the text. */
  answers: [number, http.OutgoingHttpHeaders, string][];
  /** Its next answers to a request for its list of voices, before it gives the list. */
  lists: Cloud["answers"];
  /** Its list of voices: JSON. */
  voices: string;
  /** The WAV file of its speech of a text. */
  wav: (text: string) => Uint8Array<ArrayBuffer>;
  /** How many requests for speech it has before it gives the first answer of `answers`. */
  together: number;
  /** It answers a request for speech only after this promise. */
  speaks: Promise<void>;
  /** It gives a file of aula's CDN only after this promise. */
  gives: Promise<void>;
  /** The number of the requests for a file of aula's CDN that `taken` did not give yet. */
  downloads(): number;
  /** It gives the files of aula's CDN whose path has this text only after a request for speech. */
  late: string | null | undefined;
  /** The number of the requests for speech that `taken` did not give yet. */
  spoken(): number;
  /** The requests that it got, sorted: the order of parallel downloads is not fixed. */
  taken(): string[];
}

/** The path of a file of aula's CDN is this one and its key. */
const CDN = "/aula-cdn/";

/** The paths of the files of aula's CDN. */
async function hostedPaths(): Promise<Set<string>> {
  const table = await fs.readFile(HOSTED_LIST, "utf8");
  const paths = table.split("\n").map((line) => `/${line.split("\t")[0] ?? ""}`);
  return new Set(paths.filter((path) => path.startsWith(CDN)));
}

/** The path of a speech server that nobody else knows, and that of one that ended. */
export const SECRET = "/speech/kept-between-two";
export const EXPIRED = "/speech/after-its-hour";

/** Starts a server of aula's CDN and of speech on a free port of this machine. */
export async function startCloud(): Promise<Cloud> {
  const files = await hostedPaths();
  let requests: string[] = [];
  let spoken = 0;
  const all = Promise.withResolvers<void>();
  const asked = Promise.withResolvers<void>();
  const answer = async (request: http.IncomingMessage, response: http.ServerResponse): Promise<void> => {
    // A request to a proxy has the whole URL.
    const url = (request.url ?? "").replace(/^http:\/\/[^/]+/, "");
    const body = String(await buffer(request));
    const { "user-agent": agent, "content-type": type } = request.headers;
    requests.push([request.method, request.url, url.startsWith(CDN) ? agent : type, body].join(" "));
    if (state.mode === "down") return void response.writeHead(503).end("closed for today\n");
    const at = url.replace(SECRET, "");
    if (at === "/voices") {
      const [status, headers, text] = state.lists.shift() ?? [200, {}, state.voices];
      return void response.writeHead(status, headers).end(text);
    }
    if (at === "/speech") {
      asked.resolve();
      await state.speaks;
      spoken += 1;
      if (spoken >= state.together) all.resolve();
      const special = state.answers.shift();
      if (special != null) await all.promise;
      const [status, headers, text] = special ?? [200, SPEECH_COST, state.wav(JSON.parse(body).text)];
      return void response.writeHead(status, headers).end(text);
    }
    if (url.startsWith(EXPIRED)) {
      const text = `This narration URL has ended. Make a new one with make_narration_url. (${url})`;
      return void response.writeHead(410).end(text);
    }
    if (state.mode === "old" || !files.has(url)) return void response.writeHead(404).end();
    await state.gives;
    if (state.late != null && url.includes(state.late)) await asked.promise;
    const bytes = Uint8Array.from(await hostedFile({ key: url.slice(CDN.length) }));
    if (state.mode === "wrong") bytes[0] = 255 - (bytes[0] ?? 0);
    response.end(bytes);
  };
  const server = await startServer(answer);
  const state: Cloud = {
    ...server,
    mode: "good",
    lists: [],
    answers: [],
    voices: serverVoices(),
    wav: speechWav,
    together: 0,
    speaks: Promise.resolve(),
    gives: Promise.resolve(),
    downloads: () => requests.filter((request) => request.includes(` ${CDN}`)).length,
    late: null,
    spoken: () => requests.filter((request) => request.includes("/speech application/json")).length,
    taken: () => {
      const taken = requests.toSorted();
      requests = [];
      return taken;
    },
  };
  return state;
}

/** Runs `aula build-cloud` in `cwd` for the install `cloud`: its exit code, its output, `build.json` when it wrote one, and
 * its other files by their paths. With `cache`, that folder is the asset cache. `program` is that of `aula`. With `silent`,
 * the install has no speech server. */
export async function buildCloud(
  cloud: Cloud,
  {
    cwd,
    out,
    cache,
    program,
    silent,
  }: {
    cwd: string;
    out: string;
    cache?: string | null | undefined;
    program?: string | null | undefined;
    silent?: boolean | null | undefined;
  },
) {
  const speech = silent === true ? [] : ["--speech-server", cloud.url];
  const args = ["build-cloud", out, ...speech, "--language", "en", "--cloud", cloud.url];
  const env = { ...NO_PROGRAMS, ...(cache == null ? {} : { AULA_CACHE: cache }) };
  const ran = await aula(args, { cwd, out, input: "", env, program });
  const text = ran.files.get("build.json");
  ran.files.delete("build.json");
  const json: BuildJson | null | undefined = text == null ? null : JSON.parse(String(text));
  return { ...ran, json };
}

/** The one video of a build that passed, with its two files. */
export function onlyVideo({ json, files, stdout, stderr }: Awaited<ReturnType<typeof buildCloud>>): {
  site: SiteVideo;
  text: SnapshotVideo;
  play: PlayFile;
} {
  if (json?.result !== "built") throw new Error(`the build did not pass: ${stdout}${stderr}`);
  const [site] = json.videos;
  if (site == null) throw new Error("the build has no video");
  const read = (name: string) => JSON.parse(String(files.get(name)));
  return { site, text: read(`texts/${site.text}`), play: read(`plays/${site.play}`) };
}
