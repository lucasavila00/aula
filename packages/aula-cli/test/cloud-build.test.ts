// `aula cloud-build`: the whole cloud build of a repository and its result.json. It runs the
// check, the narration of cloud/voice, the site with its meta and cloud files, and the diff from
// the base. A failed check writes its errors to result.json and is not a failed command.

import type { ClockCapability, Http, HttpCapability, LogCapability } from "aula-engine/capability";
import { spawnSync } from "node:child_process";
import * as fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { Capabilities } from "@beff/diy";
import { expect, test } from "vitest";

import { Parsers as CloudParsers } from "aula-cloud-core";
import type { AssetsCapability, RunStorageCapability, TexCapability } from "aula-engine";
import type { SpawnCapability } from "aula-project/node";
import type { NarratorCapability } from "aula-voice";
import type { FsCapability } from "aula-voice/node";
import { videoRun } from "@beff/aula";
import { nodeEngine } from "@beff/aula/node";
import type { EnvCapability, HostedFilesCapability } from "../src/capabilities.ts";
import { cloudBuild } from "../src/cloud-build.ts";
import { collectingLog, fakeNarrator, oneNarrator, testFs } from "./fixtures/capabilities.ts";
import { stillClock } from "./fixtures/clock.ts";

/** The root bag of a test. */
const tested = await nodeEngine();
const ROOT = fileURLToPath(new URL("../../..", import.meta.url));

/** A temporary repository of the fixture `two-columns`, with its theme, its package links and
 * `aula.json`. With `broken`, the chapter has an empty `say` (a check error). */
async function twoColumns(temp: string, broken: boolean): Promise<string> {
  const repository = path.join(temp, "repository");
  await fs.cp(path.join(ROOT, "fixtures/two-columns"), repository, { recursive: true });
  await fs.mkdir(path.join(repository, "node_modules/@beff"), { recursive: true });
  await fs.symlink(path.join(ROOT, "packages/aula"), path.join(repository, "node_modules/@beff/aula"));
  await fs.symlink(path.join(ROOT, "examples/example-kit"), path.join(repository, "node_modules/example-kit"));
  await fs.writeFile(
    path.join(repository, "aula.json"),
    JSON.stringify({ entry: "./index.ts", theme: "./theme.ts", language: "en" }),
  );
  await fs.writeFile(path.join(repository, "theme.ts"), "export default {};\n");
  if (broken) {
    const chapter = path.join(repository, "a-bank-in-two-columns.ts");
    const text = await fs.readFile(chapter, "utf8");
    const changed = text.replace("say`it owes deposits.`", "say``");
    if (changed === text) throw new Error("the chapter of two-columns has no say to empty");
    await fs.writeFile(chapter, changed);
  }
  return repository;
}

/** A WAV file of 16-bit mono PCM at 24 kHz: a tone of 60 ms for each character of `text`, so the
 * warp has a shape to follow. */
function speechWav(text: string): Uint8Array<ArrayBuffer> {
  const rate = 24_000;
  const samples = Math.max(1, Math.round((rate * 60 * text.length) / 1000));
  const out = new Uint8Array(44 + samples * 2);
  const view = new DataView(out.buffer);
  const ascii = (at: number, word: string): void => {
    for (let i = 0; i < word.length; i++) out[at + i] = word.charCodeAt(i);
  };
  ascii(0, "RIFF");
  view.setUint32(4, 36 + samples * 2, true);
  ascii(8, "WAVEfmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, rate, true);
  view.setUint32(28, rate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  ascii(36, "data");
  view.setUint32(40, samples * 2, true);
  for (let i = 0; i < samples; i++) {
    view.setInt16(44 + i * 2, Math.round(8000 * Math.sin((2 * Math.PI * 220 * i) / rate)), true);
  }
  return out;
}

/** A fake narration service of contract 1: it records each request, answers all cues missing when
 * `missing`, and stores each finished cue. */
function narration(allMissing: boolean) {
  const calls: { method: string; path: string; body: string }[] = [];
  const stored = new Map<string, Uint8Array>();
  const http = async (
    url: string,
    init?:
      | {
          readonly headers?: Record<string, string> | null | undefined;
          readonly method?: "GET" | "POST" | "PUT" | null | undefined;
          readonly body?: Uint8Array<ArrayBuffer> | string | null | undefined;
        }
      | null
      | undefined,
  ): Promise<Response> => {
    const pathname = new URL(url).pathname;
    const method = init?.method ?? "GET";
    const body = typeof init?.body === "string" ? init.body : "";
    calls.push({ method, path: pathname, body });
    if (method === "GET" && pathname === "/voice") return new Response("cloud/voice:test:voice");
    if (method === "POST" && pathname === "/cues") {
      const value: unknown = JSON.parse(body);
      const parsed = CloudParsers.NarrationCuesRequest.safeParse(value);
      if (!parsed.success) return new Response("bad request", { status: 400 });
      const missingList = allMissing ? parsed.data.cues.filter((hash) => !stored.has(hash)) : [];
      return Response.json({ missing: missingList });
    }
    if (method === "POST" && pathname === "/speech") {
      return new Response(speechWav(body), { headers: { "Content-Type": "audio/wav" } });
    }
    if (method === "PUT" && pathname.startsWith("/cue/")) {
      const hash = pathname.slice("/cue/".length);
      const bytes =
        typeof init?.body === "string" ? new TextEncoder().encode(init.body) : new Uint8Array(init?.body ?? []);
      stored.set(hash, bytes);
      return new Response(null, { status: 204 });
    }
    return new Response("not found", { status: 404 });
  };
  return { calls, stored, http };
}

type BuildCaps =
  | AssetsCapability
  | ClockCapability
  | EnvCapability
  | FsCapability
  | HostedFilesCapability
  | HttpCapability
  | LogCapability
  | NarratorCapability
  | RunStorageCapability
  | SpawnCapability
  | TexCapability;

type BuildCapabilities = Capabilities<BuildCaps>;

/** The capabilities of a `cloud-build` test: files, a fake clock, fake hosted files, a fake
 * narration service and a fake narrator. */
function capabilities(work: string, service: { http: Http }, lines: string[], errLines: string[]): BuildCapabilities {
  let tick = 0;
  const clock = {
    ...stillClock,
    now: () => {
      tick += 10;
      return tick;
    },
  };
  return Capabilities.create<BuildCaps>({
    ...tested,
    clock,
    env: { variables: {}, temp: work, cores: 4, freeMemory: () => Number.POSITIVE_INFINITY },
    fs: testFs,
    hostedFiles: (files) => Promise.resolve(files.map((file) => new TextEncoder().encode(file.path))),
    log: collectingLog(lines, errLines),
    narrator: oneNarrator(fakeNarrator(2400)),
    http: (url, init) => service.http(url, init),
    spawn: () => {
      throw new Error("cloud-build tests do not spawn");
    },
  });
}

const options = (out: string, base?: string | null | undefined) => ({
  contracts: false,
  contract: 1,
  narration: "http://narration",
  base,
  out,
});

test("--contracts prints the contract numbers of this aula, with no repository", () => {
  const cli = fileURLToPath(new URL("../src/cli.ts", import.meta.url));
  const ran = spawnSync("node", [cli, "cloud-build", "--contracts"], { cwd: ROOT, encoding: "utf8" });
  expect(ran.status).toBe(0);
  expect(ran.stdout).toBe("1\n");
  expect(ran.stderr).toBe("");
});

test(
  "cloud-build with no check error: result.json, the site with the cloud voice and its cues, and the protocol",
  { timeout: 120_000 },
  async () => {
    await using run = await videoRun(await nodeEngine());
    await using temp = await fs.mkdtempDisposable(path.join(os.tmpdir(), "aula-cloud-build-"));
    const repository = await twoColumns(temp.path, false);
    const out = path.join(temp.path, "out");
    const service = narration(true);
    const lines: string[] = [];
    const err: string[] = [];
    const caps = capabilities(temp.path, service, lines, err);
    expect(await cloudBuild(caps, ROOT, repository, options(out))).toBe(true);

    const result: unknown = JSON.parse(await fs.readFile(path.join(out, "result.json"), "utf8"));
    expect(result).toMatchObject({
      contract: 1,
      errors: [],
      videos: [
        {
          id: "two-columns",
          title: "Two Columns",
          head: expect.stringMatching(/^[0-9a-f]{64}$/),
          chapters: [
            {
              id: "a-bank-in-two-columns",
              heading: "A bank in two columns",
              fingerprint: expect.stringMatching(/^[0-9a-f]{64}$/),
              items: expect.any(Array),
            },
          ],
        },
      ],
      changes: { aula: null, videos: [{ id: "two-columns", state: "new" }] },
      times: {
        check: expect.any(Number),
        narration: expect.any(Number),
        site: expect.any(Number),
        diff: expect.any(Number),
      },
    });
    const first = service.calls[0];
    expect(first).toMatchObject({ method: "GET", path: "/voice" });
    const asks = service.calls.filter((call) => call.method === "POST" && call.path === "/cues");
    expect(asks).toHaveLength(1);
    const request = CloudParsers.NarrationCuesRequest.safeParse(JSON.parse(asks[0]?.body ?? "null"));
    if (!request.success) throw new Error("the cues request is not a NarrationCuesRequest");
    expect(request.data.cues.length).toBeGreaterThan(0);
    expect(request.data.cues.every((hash) => /^[0-9a-f]{64}$/.test(hash))).toBe(true);

    const site = path.join(out, "site");
    const cloud: unknown = JSON.parse(await fs.readFile(path.join(site, "aula-cloud-voice.json"), "utf8"));
    expect(cloud).toEqual({ voice: "cloud/voice:test:voice", build: request.data.build, cues: request.data.cues });
    for (const page of ["index.html", "two-columns/index.html", "two-columns/article/index.html"]) {
      expect(await fs.readFile(path.join(site, page), "utf8")).toContain(
        '<meta name="aula-voice" content="cloud/voice">',
      );
    }
    // Every cue that the service did not have was made and stored, and is next to the site.
    const puts = service.calls.filter((call) => call.method === "PUT" && call.path.startsWith("/cue/"));
    expect(puts).toHaveLength(request.data.cues.length);
    expect(service.stored.size).toBe(request.data.cues.length);
    for (const hash of request.data.cues) {
      const bytes = await fs.readFile(path.join(site, "aula-cue", hash));
      expect(new Uint8Array(bytes)).toEqual(service.stored.get(hash));
    }
    expect(lines.some((line) => line.includes("aula narrate:"))).toBe(true);
  },
);

test(
  "cloud-build with a check error: errors in result.json, exit is true, and no site is written",
  { timeout: 120_000 },
  async () => {
    await using run = await videoRun(await nodeEngine());
    await using temp = await fs.mkdtempDisposable(path.join(os.tmpdir(), "aula-cloud-build-error-"));
    const repository = await twoColumns(temp.path, true);
    const out = path.join(temp.path, "out");
    const service = narration(false);
    const lines: string[] = [];
    const err: string[] = [];
    const caps = capabilities(temp.path, service, lines, err);
    expect(await cloudBuild(caps, ROOT, repository, options(out))).toBe(true);
    const result: unknown = JSON.parse(await fs.readFile(path.join(out, "result.json"), "utf8"));
    expect(result).toMatchObject({
      contract: 1,
      errors: [
        {
          video: "two-columns",
          chapter: 1,
          message: expect.stringContaining("say"),
          fix: expect.any(String),
        },
      ],
      videos: [],
      changes: null,
      times: {
        check: expect.any(Number),
        narration: 0,
        site: 0,
        diff: 0,
      },
    });
    expect(service.calls).toEqual([]);
    await expect(fs.access(path.join(out, "site"))).rejects.toThrow("ENOENT");
  },
);

test(
  "cloud-build with a base output folder: changes compare the base snapshot with the head",
  { timeout: 120_000 },
  async () => {
    await using run = await videoRun(await nodeEngine());
    await using temp = await fs.mkdtempDisposable(path.join(os.tmpdir(), "aula-cloud-build-base-"));
    const repository = await twoColumns(temp.path, false);
    const baseOut = path.join(temp.path, "base");
    const service = narration(false);
    const lines: string[] = [];
    expect(await cloudBuild(capabilities(temp.path, service, lines, []), ROOT, repository, options(baseOut))).toBe(
      true,
    );
    const chapter = path.join(repository, "a-bank-in-two-columns.ts");
    const text = await fs.readFile(chapter, "utf8");
    const changed = text.replace("say`it owes deposits.`", "say`it owes deposits now.`");
    expect(changed).not.toBe(text);
    await fs.writeFile(chapter, changed);
    const headOut = path.join(temp.path, "head");
    expect(
      await cloudBuild(
        capabilities(temp.path, service, lines, []),
        ROOT,
        repository,
        options(headOut, path.join(baseOut, "site")),
      ),
    ).toBe(true);
    const result: unknown = JSON.parse(await fs.readFile(path.join(headOut, "result.json"), "utf8"));
    expect(result).toMatchObject({
      changes: {
        aula: null,
        videos: [
          {
            id: "two-columns",
            state: "changed",
            whole: true,
            head: "changed",
            chapters: [{ id: "a-bank-in-two-columns", state: "changed" }],
          },
        ],
      },
    });
  },
);
