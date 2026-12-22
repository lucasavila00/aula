// The network of `run(args, host)`: the downloads and `narrate`. This runs each command on a host and in
// Node with the same server of this machine, and compares stdout, stderr, the exit code, the files (the
// asset cache too) and the requests. commands.ts says who gives the host.
import assert from "node:assert/strict";
import * as fs from "node:fs/promises";
import type http from "node:http";
import os from "node:os";
import path from "node:path";
import { buffer } from "node:stream/consumers";

import { type BuildBuilt, cueHash } from "aula-cloud-core";
import { assetCache } from "aula-voice/node";

import { speechWav } from "../speech-wav.ts";
import { startServer, type TestServer } from "./server.ts";
import { type Command, NODE_CLI } from "../../program.ts";
import { compareRan, NO_PROGRAMS, type Ran, ran, repositoryIn } from "./ways.ts";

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
  const cache = assetCache(process.env, os.homedir());
  const table = await fs.readFile(new URL("../../../../../crates/aula-cdn/hosted.tsv", import.meta.url), "utf8");
  return new Map(
    table.split("\n").flatMap((line) => {
      const [key, sha256] = line.split("\t");
      return key == null || sha256 == null ? [] : [[`/${key}`, path.join(cache, sha256, path.basename(key))]];
    }),
  );
}

/** Starts a server of aula's CDN and of a narration service on a free port of this machine. */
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
    if (url.startsWith("/speech")) return void response.end(speechWav(body));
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

/** Compares the downloads and `narrate` on `host` with those of the Node CLI. It throws at the first
 * difference. */
export async function compareNetwork(host: Command): Promise<void> {
  await using work = await fs.mkdtempDisposable(path.join(await fs.realpath(os.tmpdir()), "aula-bare-"));
  const at = (name: string): string => path.join(work.path, name);
  const out = at("out");
  const good = await repositoryIn(at("good"), "good");
  // The files of the CDN come from the asset cache of this machine: this build puts them there.
  const metadataFile = at("aula-build.json");
  const build = ["build", at("site"), "--copy-cdn", "--json-metadata", metadataFile];
  const made = await ran(NODE_CLI, build, { cwd: good, out, input: "", env: {} });
  assert.deepEqual([made.code, made.stderr], [0, ""]);

  await using server = await startCdn();
  const setCloud = (cloud: string) =>
    fs.writeFile(
      path.join(good, "aula.json"),
      JSON.stringify({ entry: "./index.ts", theme: "./theme.ts", language: "en", cloud }),
    );
  await setCloud(server.url);
  await fs.writeFile(
    path.join(good, "theme.ts"),
    'export default { narration: { narrator: "cloud-aura2/pandora" } };\n',
  );
  /** Runs `aula <args>` both ways, with the asset cache `cache` and the variables `more`: the same result,
   * and the same requests. */
  const both = async (
    args: readonly string[],
    cache: string,
    more: Readonly<Record<string, string>> = {},
  ): Promise<Ran & { requests: string[] }> => {
    const name = `aula ${args.join(" ")}`;
    const given = { cwd: good, out, input: "" };
    const expected = await ran(NODE_CLI, args, { ...given, env: { AULA_CACHE: cache, ...more } });
    const requests = server.taken();
    compareRan(
      name,
      await ran(host, args, { ...given, env: { AULA_CACHE: cache, ...more, ...NO_PROGRAMS } }),
      expected,
    );
    assert.deepEqual(server.taken(), requests, `the requests of ${name}`);
    return { ...expected, requests };
  };
  // A cache in the folder of the results is empty at the start of each command.
  const cold = path.join(out, "cache");

  const checked = await both(["check"], cold);
  assert.deepEqual([checked.code, checked.stderr], [0, ""]);
  assert.match(checked.requests[0] ?? "", /^GET \/aula-cdn\/\S+ aula $/);
  const copied = await both(["build", path.join(out, "site"), "--copy-cdn"], cold);
  assert.equal(copied.code, 0);
  await setCloud(PROXIED);
  const proxied = await both(["check"], cold, { NODE_USE_ENV_PROXY: "1", HTTP_PROXY: server.url });
  assert.deepEqual([proxied.code, proxied.stderr], [0, ""]);
  assert.match(proxied.requests[0] ?? "", /^GET http:\/\/cloud\.test\/aula-cdn\/\S+ aula $/);
  await setCloud(server.url);
  assert.ok([...copied.files.keys()].some((file) => file.startsWith("site/aula-cdn/")));

  const { cues }: BuildBuilt = JSON.parse(await fs.readFile(metadataFile, "utf8"));
  const key = cues[0]?.key;
  if (key == null) throw new Error("the site has no cues");
  const list = at("missing.json");
  const entries = await Promise.all(
    ["cloud-aura2/pandora", "aula/george"].map(async (voice) => ({ hash: await cueHash(voice, key), voice, key })),
  );
  await fs.writeFile(list, JSON.stringify(entries));
  const narrate = ["narrate", list, path.join(out, "speech"), "--narrator-url", server.url];
  // `narrate` has no repository: its downloads would come from aula's host. The cache has the files.
  const kept = assetCache(process.env, os.homedir());
  const narrated = await both(narrate, kept);
  assert.equal(narrated.code, 0);
  assert.equal(narrated.files.size, 2);
  assert.equal(narrated.requests.length, 1);
  assert.match(narrated.requests[0] ?? "", /^POST \/speech\?voice=\S+ text\/plain/);

  // One speech: the failure of one speech stops the others, at a point that is not fixed.
  await fs.writeFile(list, JSON.stringify(entries.slice(0, 1)));
  server.mode = "wrong";
  assert.match((await both(["check"], cold)).stderr, /the download has the wrong SHA-256/);
  server.mode = "down";
  assert.match((await both(["check"], cold)).stderr, /HTTP 503/);
  assert.match((await both(narrate, kept)).stderr, /HTTP 503: closed for today/);
  await server[Symbol.asyncDispose]();
  assert.match((await both(["check"], cold)).stderr, /ECONNREFUSED/);
  assert.equal((await both(narrate, kept)).code, 1);
}

if (import.meta.main) {
  const [host] = process.argv.slice(2);
  if (host == null) throw new Error("usage: node network.ts <program>");
  await compareNetwork([host]);
  console.log("the downloads and narrate are those of the Node CLI");
}
