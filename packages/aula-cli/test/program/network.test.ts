// The network of the aula program: the downloads of the voices and `aula narrate`, with a server of this
// machine in place of aula's CDN, of an aula-cloud install and of a speech server.
import { createHash } from "node:crypto";
import * as fs from "node:fs/promises";
import type http from "node:http";
import path from "node:path";
import { buffer } from "node:stream/consumers";

import type { BuildBuilt } from "aula-engine/contract";
import { ASSET_CACHE } from "aula-engine/test";
import { expect, test } from "vitest";

import { speechWav } from "../fixtures/speech-wav.ts";
import { aula, NO_PROGRAMS, projectIn, temporary } from "./run.ts";
import { startServer, type TestServer } from "./server.ts";

/** What the server does with a request of a file: it gives the file, other bytes, or an error. */
type Mode = "good" | "wrong" | "down";

interface Cdn extends TestServer {
  mode: Mode;
  /** The requests that it got, sorted: the order of parallel downloads is not fixed. */
  taken(): string[];
}

/** An address that is not on this machine: only the server, as a proxy, answers for it. */
const PROXIED = "http://cloud.test";

/** The places in the asset cache of the files of aula's CDN, by their paths. */
async function hostedFiles(): Promise<Map<string, string>> {
  const cache = ASSET_CACHE;
  const table = await fs.readFile(new URL("../../../../crates/aula-cdn/hosted.tsv", import.meta.url), "utf8");
  return new Map(
    table.split("\n").flatMap((line) => {
      const [key, sha256] = line.split("\t");
      return key == null || sha256 == null ? [] : [[`/${key}`, path.join(cache, sha256, path.basename(key))]];
    }),
  );
}

/** Starts a server of aula's CDN and of a speech server on a free port of this machine. */
async function startCdn(): Promise<Cdn> {
  const files = await hostedFiles();
  let requests: string[] = [];
  const answer = async (request: http.IncomingMessage, response: http.ServerResponse): Promise<void> => {
    // A request to a proxy has the whole URL.
    const url = (request.url ?? "").replace(PROXIED, "");
    const body = String(await buffer(request));
    const { "user-agent": agent, "content-type": type } = request.headers;
    requests.push([request.method, request.url, url.startsWith("/aula-cdn/") ? agent : type, body].join(" "));
    if (state.mode === "down") return void response.writeHead(503).end("closed for today\n");
    if (url === "/speech") return void response.end(speechWav(JSON.parse(body).text));
    const file = files.get(url);
    if (file == null) return void response.writeHead(404).end();
    const bytes = await fs.readFile(file);
    if (state.mode === "wrong") bytes[0] = 255 - (bytes[0] ?? 0);
    response.end(bytes);
  };
  const server = await startServer(answer);
  const state: Cdn = {
    ...server,
    mode: "good",
    taken: () => {
      const taken = requests.toSorted();
      requests = [];
      return taken;
    },
  };
  return state;
}

/** A voice of the speech server. */
const SERVER_VOICE = "acme/maeve";

const CHECKED = "two-columns: 0 errors, 0 warnings, 0 open moves, 0 notes\n";

let first: Promise<BuildBuilt> | undefined | null;

/** The metadata of the site of `cwd`, with only the first sentence. It is made one time for this file. The build with `--copy-cdn` puts
 * the files of the voices into the asset cache of this machine, from which the server gives them. */
async function builtSentence(cwd: string): Promise<BuildBuilt> {
  await using temp = await temporary();
  const env = { AULA_CACHE: ASSET_CACHE, ...NO_PROGRAMS };
  for (const option of ["--copy-cdn", "--for-server"]) {
    const made = await aula(["build", temp.at("site"), option], { cwd, out: temp.at("out"), input: "", env });
    expect([made.code, made.stderr]).toEqual([0, ""]);
  }
  const built: BuildBuilt = JSON.parse(await fs.readFile(temp.at("site/aula-build.json"), "utf8"));
  const [cue] = built.cues;
  if (cue == null) throw new Error("the site has no cues");
  return { ...built, cues: [{ ...cue, sentences: cue.sentences.slice(0, 1) }] };
}

/** A project whose voices come from `server`, the asset cache of this
 * machine (`kept`) and one that is empty at the start of each command (`cold`). */
async function online() {
  const temp = await temporary();
  const { at } = temp;
  const out = at("out");
  const cwd = await projectIn(at("good"), "good");
  const kept = ASSET_CACHE;
  const run = (args: readonly string[], cache: string, env: Readonly<Record<string, string>>) =>
    aula(args, { cwd, out, input: "", env: { AULA_CACHE: cache, ...NO_PROGRAMS, ...env } });
  const built = await (first ??= builtSentence(cwd));
  const server = await startCdn();
  const setCloud = (cloud: string) =>
    fs.writeFile(
      path.join(cwd, "aula.json"),
      JSON.stringify({ entry: "./index.ts", theme: "./theme.ts", language: "en", cloud }),
    );
  await setCloud(server.url);
  // With `cloud`, each video needs its link id.
  const module = path.join(cwd, "index.ts");
  const text = await fs.readFile(module, "utf8");
  const id = 'id: "two-columns",';
  await fs.writeFile(module, text.replace(id, `${id} linkId: "3q2-7wAAECk0NTY3ODkxMg",`));
  await fs.writeFile(path.join(cwd, "theme.ts"), 'export default { narration: { narrator: "aula/george" } };\n');
  /** The arguments of `aula narrate` for the first sentence of the site in each of `voices`. */
  const narrate = async (...voices: string[]): Promise<string[]> => {
    const list = at("missing.json");
    const [cue] = built.cues;
    const { plain, words } = cue?.sentences[0] ?? { plain: "", words: [] };
    // A host makes the hash in this way (docs/contracts/build-play.md).
    const missing = voices.map((voice) => {
      const key = { language: built.language, sentence: { plain, words }, version: "1", voice };
      return { hash: createHash("sha256").update(JSON.stringify(key)).digest("hex"), key };
    });
    await fs.writeFile(list, JSON.stringify(missing));
    return ["narrate", list, path.join(out, "speech"), "--narrator-url", server.url];
  };
  return {
    run,
    built,
    server,
    setCloud,
    narrate,
    kept,
    cold: path.join(out, "cache"),
    site: path.join(out, "site"),
    [Symbol.asyncDispose]: async () => {
      await server[Symbol.asyncDispose]();
      await temp[Symbol.asyncDispose]();
    },
  };
}

test("the files of the voices come from the server of aula.json", { tags: ["program"], timeout: 30_000 }, async () => {
  await using made = await online();
  const { run, server, cold } = made;
  const checked = await run(["check"], cold, {});
  expect({ ...checked, files: null }).toEqual({ code: 0, stdout: CHECKED, stderr: "", files: null });
  const requests = server.taken();
  expect(requests.length).toBeGreaterThan(0);
  for (const request of requests) expect(request).toMatch(/^GET \/aula-cdn\/\S+ aula $/);

  // The environment variable of a proxy.
  await made.setCloud(PROXIED);
  const proxied = await run(["check"], cold, { HTTP_PROXY: server.url });
  expect([proxied.code, proxied.stdout, proxied.stderr]).toEqual([0, CHECKED, ""]);
  expect(server.taken()).toEqual(requests.map((request) => request.replace("GET /", `GET ${PROXIED}/`)));
});

test("build --copy-cdn puts the files of the voices in the site", { tags: ["program"], timeout: 10_000 }, async () => {
  await using made = await online();
  const copied = await made.run(["build", made.site, "--copy-cdn"], made.cold, {});
  expect([copied.code, copied.stderr]).toEqual([0, ""]);
  const hosted = [...copied.files.keys()].filter((file) => file.startsWith("site/aula-cdn/"));
  expect(hosted.length).toBeGreaterThan(0);
  expect(made.server.taken()).toEqual(
    expect.arrayContaining(hosted.map((file) => `GET /${file.slice("site/".length)} aula `)),
  );
});

test("narrate writes the cues of a list", { tags: ["program"], timeout: 10_000 }, async () => {
  await using made = await online();
  // `narrate` has no project: its downloads would come from aula's host. The cache has the files.
  const args = await made.narrate("aula/george", SERVER_VOICE);
  const narrated = await made.run(args, made.kept, {});
  expect([narrated.code, narrated.files.size]).toEqual([0, 2]);
  // aula speaks the live voice of the language, and the speech server speaks the other one.
  expect(made.server.taken()).toEqual([
    expect.stringMatching(/^POST \/speech application\/json \{"voice":"acme\/maeve","text":"[^"]+"\}$/),
  ]);
});

test("check says why a download failed", { tags: ["program"], timeout: 10_000 }, async () => {
  await using made = await online();
  const { server } = made;
  const failed = async (): Promise<string> => {
    const { code, stdout } = await made.run(["check"], made.cold, {});
    expect(code).toBe(1);
    return stdout;
  };
  server.mode = "wrong";
  expect(await failed()).toMatch(/error\[voice-download\]: .*the download has the wrong SHA-256/);
  // One try for each file, whatever the number of its readers.
  const requests = server.taken();
  expect(requests).toEqual([...new Set(requests)]);
  server.mode = "down";
  expect(await failed()).toMatch(/error\[voice-download\]: .*HTTP 503/);
  await server[Symbol.asyncDispose]();
  expect(await failed()).toMatch(/Connection refused/);
});

test("narrate gives the error of the speech server", { tags: ["program"], timeout: 10_000 }, async () => {
  await using made = await online();
  const args = await made.narrate(SERVER_VOICE);
  made.server.mode = "down";
  const closed = await made.run(args, made.kept, {});
  expect(closed).toMatchObject({ code: 1, files: new Map() });
  expect(closed.stderr).toMatch(/HTTP 503: closed for today/);
});
