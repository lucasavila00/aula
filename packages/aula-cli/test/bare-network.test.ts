// The network of `run(args, host)`: the downloads and `narrate`. Each command runs in a bare V8 context
// and in Node with the same server of this machine, and the test compares stdout, stderr, the exit
// code, the files (the asset cache too) and the requests.
import { once } from "node:events";
import * as fs from "node:fs/promises";
import http from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { buffer } from "node:stream/consumers";

import { type BuildBuilt, cueHash } from "aula-cloud-core";
import { assetCache } from "aula-voice/node";
import { expect, test } from "vitest";

import { writeBare } from "../scripts/build-bare.ts";
import { compareRan, NO_PROGRAMS, NODE_CLI, nodeHost, type Ran, ran, repositoryIn } from "./fixtures/bare/ways.ts";
import { speechWav } from "./fixtures/speech-wav.ts";

/** What the server does with a request of a file: it gives the file, other bytes, or an error. */
type Mode = "good" | "wrong" | "down";

interface TestServer extends AsyncDisposable {
  url: string;
  mode: Mode;
  /** The requests that it got, sorted: the order of parallel downloads is not fixed. */
  taken(): string[];
}

/** The places in the asset cache of the files of aula's CDN, by their paths. */
async function hostedFiles(): Promise<Map<string, string>> {
  const cache = assetCache(process.env, os.homedir());
  const table = await fs.readFile(new URL("../../../crates/aula-cdn/hosted.tsv", import.meta.url), "utf8");
  return new Map(
    table.split("\n").flatMap((line) => {
      const [key, sha256] = line.split("\t");
      return key == null || sha256 == null ? [] : [[`/${key}`, path.join(cache, sha256, path.basename(key))]];
    }),
  );
}

/** Starts a server of aula's CDN and of a narration service on a free port of this machine. */
async function startServer(): Promise<TestServer> {
  const files = await hostedFiles();
  let requests: string[] = [];
  const answer = async (request: http.IncomingMessage, response: http.ServerResponse): Promise<void> => {
    const url = request.url ?? "";
    const body = String(await buffer(request));
    const { "user-agent": agent, "content-type": type } = request.headers;
    requests.push([request.method, url, url.startsWith("/aula-cdn/") ? agent : type, body].join(" "));
    if (state.mode === "down") return void response.writeHead(503).end("closed for today\n");
    if (url.startsWith("/speech")) return void response.end(speechWav(body));
    const file = files.get(url);
    if (file == null) return void response.writeHead(404).end();
    const bytes = await fs.readFile(file);
    if (state.mode === "wrong") bytes[0] = 255 - (bytes[0] ?? 0);
    response.end(bytes);
  };
  const server = http.createServer((request, response) => void answer(request, response));
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the address of a server that listens on a port
  const { port } = server.address() as AddressInfo;
  const state: TestServer = {
    url: `http://127.0.0.1:${String(port)}`,
    mode: "good",
    taken: () => {
      const taken = requests.toSorted();
      requests = [];
      return taken;
    },
    [Symbol.asyncDispose]: async () => {
      if (!server.listening) return;
      server.closeAllConnections();
      server.close();
      await once(server, "close");
    },
  };
  return state;
}

test(
  "run(args, host) downloads and narrates as the Node CLI, and its errors are the same",
  { timeout: 300_000 },
  async () => {
    await using work = await fs.mkdtempDisposable(path.join(await fs.realpath(os.tmpdir()), "aula-bare-"));
    const at = (name: string): string => path.join(work.path, name);
    const out = at("out");
    const good = await repositoryIn(at("good"), "good");
    await writeBare(at("package"));
    // The files of the CDN come from the asset cache of this machine: this build puts them there.
    const metadataFile = at("aula-build.json");
    const build = ["build", at("site"), "--copy-cdn", "--json-metadata", metadataFile];
    const made = await ran(NODE_CLI, build, { cwd: good, out, input: "", env: {} });
    expect(made).toMatchObject({ code: 0, stderr: "" });

    await using server = await startServer();
    await fs.writeFile(
      path.join(good, "aula.json"),
      JSON.stringify({ entry: "./index.ts", theme: "./theme.ts", language: "en", cloud: server.url }),
    );
    await fs.writeFile(
      path.join(good, "theme.ts"),
      'export default { narration: { narrator: "cloud-aura2/pandora" } };\n',
    );
    /** Runs `aula <args>` both ways, with the asset cache `cache`: the same result, and the same requests. */
    const both = async (args: readonly string[], cache: string): Promise<Ran & { requests: string[] }> => {
      const given = { cwd: good, out, input: "" };
      const env = { AULA_CACHE: cache };
      const expected = await ran(NODE_CLI, args, { ...given, env });
      const requests = server.taken();
      const bare = await ran(nodeHost(at("package")), args, { ...given, env: { ...env, ...NO_PROGRAMS } });
      compareRan(`aula ${args.join(" ")}`, bare, expected);
      expect(server.taken()).toEqual(requests);
      return { ...expected, requests };
    };
    // A cache in the folder of the results is empty at the start of each command.
    const cold = path.join(out, "cache");

    const checked = await both(["check"], cold);
    expect(checked).toMatchObject({ code: 0, stderr: "" });
    expect(checked.requests.length).toBeGreaterThan(0);
    expect(checked.requests[0]).toMatch(/^GET \/aula-cdn\/\S+ aula $/);
    const copied = await both(["build", path.join(out, "site"), "--copy-cdn"], cold);
    expect(copied.code).toBe(0);
    expect([...copied.files.keys()].filter((file) => file.startsWith("site/aula-cdn/")).length).toBeGreaterThan(0);

    const { cues }: BuildBuilt = JSON.parse(await fs.readFile(metadataFile, "utf8"));
    const key = cues[0]?.key;
    if (key == null) throw new Error("the site has no cues");
    const list = at("missing.json");
    const entries = await Promise.all(
      ["cloud-aura2/pandora", "aula/george"].map(async (voice) => ({ hash: await cueHash(voice, key), voice, key })),
    );
    await fs.writeFile(list, JSON.stringify(entries));
    const speech = path.join(out, "speech");
    const narrate = ["narrate", list, speech, "--narrator-url", server.url];
    // `narrate` has no repository: its downloads would come from aula's host. The cache has the files.
    const kept = assetCache(process.env, os.homedir());
    const narrated = await both(narrate, kept);
    expect(narrated.code).toBe(0);
    expect(narrated.files.size).toBe(2);
    expect(narrated.requests).toEqual([expect.stringMatching(/^POST \/speech\?voice=\S+ text\/plain/)]);

    // One speech: the failure of one speech stops the others, at a point that is not fixed.
    await fs.writeFile(list, JSON.stringify(entries.slice(0, 1)));
    server.mode = "wrong";
    expect((await both(["check"], cold)).stderr).toContain("the download has the wrong SHA-256");
    server.mode = "down";
    expect((await both(["check"], cold)).stderr).toContain("HTTP 503");
    expect((await both(narrate, kept)).stderr).toContain("HTTP 503: closed for today");
    await server[Symbol.asyncDispose]();
    expect((await both(["check"], cold)).stderr).toContain("ECONNREFUSED");
    expect((await both(narrate, kept)).code).toBe(1);
  },
);
