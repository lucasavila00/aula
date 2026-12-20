// `aula build`, the build API of contract 1: `POST /start` first, then the check, the narration and
// the site in one process, and the metadata file (a union on `result`). With a check error the
// metadata file has the errors, no site is written and the command finishes well. A refusal of
// `POST /start` stops the command with its line, and each of the two flags is required.

import type { ClockCapability, Http, HttpCapability, LogCapability } from "aula-engine/capability";
import { createHash } from "node:crypto";
import * as fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { Capabilities } from "@beff/diy";
import { expect, test } from "vitest";

import { type BuildBuilt, Parsers as CloudParsers, readMetadata } from "aula-cloud-core";
import type { AssetsCapability, RunStorageCapability, TexCapability } from "aula-engine";
import type { SpawnCapability } from "aula-project/node";
import type { NarratorCapability } from "aula-voice";
import type { FsCapability } from "aula-voice/node";
import { videoRun } from "@beff/aula";
import { nodeEngine } from "@beff/aula/node";
import type { EnvCapability, HostedFilesCapability } from "../src/capabilities.ts";
import { parseArgs } from "../src/args.ts";
import { build } from "../src/build.ts";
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

/** A fake narration service of contract 1: it records each request, answers the voice to `POST
 * /start` (or `refusal` with 409), answers all cues missing when `allMissing`, and stores each
 * finished cue. */
function narration(allMissing: boolean, refusal?: string | null | undefined) {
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
    if (method === "POST" && pathname === "/start") {
      if (!CloudParsers.NarrationStart.safeParse(JSON.parse(body)).success) return new Response("bad", { status: 400 });
      if (refusal != null) return new Response(`${refusal}\n`, { status: 409 });
      return Response.json({ narrator: "cloud-aura2/pandora", cueVoice: "cloud-aura2/pandora:test:voice" });
    }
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

/** The capabilities of an `aula build` test: files, a fake clock, fake hosted files, a fake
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
      throw new Error("build tests do not spawn");
    },
  });
}

test(
  "aula build with no check error: POST /start first, the metadata file of a built site, and no cloud voice file in dist/",
  { timeout: 120_000 },
  async () => {
    await using run = await videoRun(await nodeEngine());
    await using temp = await fs.mkdtempDisposable(path.join(os.tmpdir(), "aula-build-"));
    const repository = await twoColumns(temp.path, false);
    const metadataFile = path.join(temp.path, "aula-build.json");
    const service = narration(true);
    const lines: string[] = [];
    const err: string[] = [];
    const caps = capabilities(temp.path, service, lines, err);
    expect(
      await build(caps, temp.path, repository, { jsonMetadata: metadataFile, narration: "http://narration" }),
    ).toBe(true);

    // The first request starts the narration with the contract, the version and the language.
    const [first] = service.calls;
    expect(first).toMatchObject({ method: "POST", path: "/start" });
    expect(JSON.parse(first?.body ?? "null")).toEqual({ contract: 1, aula: expect.any(String), language: "en" });
    const asks = service.calls.filter((call) => call.method === "POST" && call.path === "/cues");
    expect(asks).toHaveLength(1);
    const request = CloudParsers.NarrationCuesRequest.safeParse(JSON.parse(asks[0]?.body ?? "null"));
    if (!request.success) throw new Error("the cues request is not a NarrationCuesRequest");
    expect(Object.keys(request.data)).toEqual(["cues"]);
    expect(request.data.cues.length).toBeGreaterThan(0);
    expect(request.data.cues.every((hash) => /^[0-9a-f]{64}$/.test(hash))).toBe(true);

    // The Worker reads the file as it does: contract 1, `result: "built"`.
    const read = readMetadata(JSON.parse(await fs.readFile(metadataFile, "utf8")), "");
    if (!("value" in read) || read.value.result !== "built")
      throw new Error(`not a built metadata file: ${JSON.stringify(read)}`);
    const metadata: BuildBuilt = read.value;
    expect(metadata).toMatchObject({
      contract: 1,
      aula: JSON.parse(first?.body ?? "null").aula,
      site: { root: "video", series: [{ title: expect.any(String), videos: ["two-columns"] }] },
      videos: [
        { id: "two-columns", title: "Two Columns", description: expect.anything(), chapters: 1, page: "two-columns/" },
      ],
      narration: {
        narrator: "cloud-aura2/pandora",
        cueVoice: "cloud-aura2/pandora:test:voice",
        cueBuild: expect.stringMatching(/\S/),
        cueHashes: request.data.cues,
      },
      snapshot: { videos: [{ id: "two-columns", title: "Two Columns" }] },
      times: { check: expect.any(Number), narration: expect.any(Number), site: expect.any(Number) },
    });
    const site = path.join(temp.path, "dist");
    // Each file of the player, with the SHA-256 and the size of its bytes in dist/.
    expect(metadata.player.lite).toBe("lite.html");
    const paths = metadata.player.files.map((file) => file.path);
    expect(paths).toContain("lite.html");
    expect(paths).toContain("isolation.js");
    expect(paths.some((one) => one.startsWith("assets/"))).toBe(true);
    expect(paths).not.toContain("index.html");
    for (const file of metadata.player.files) {
      const bytes = await fs.readFile(path.join(site, file.path));
      expect(file.bytes).toBe(bytes.length);
      expect(file.sha256).toBe(createHash("sha256").update(bytes).digest("hex"));
    }
    // Each hosted file by its key on aula's host: the stems of the music and the voice files.
    expect(metadata.hosted.length).toBeGreaterThan(0);
    for (const file of metadata.hosted) expect(file.key).toMatch(new RegExp(`^[\\w./-]+/${file.sha256}/[^/]+$`));
    for (const page of ["index.html", "two-columns/index.html", "two-columns/article/index.html"]) {
      // The page data names the voice of the build and the host data: the player starts with it.
      const html = await fs.readFile(path.join(site, page), "utf8");
      expect(html).toContain('"narrator":"cloud-aura2/pandora","host":"aula-host.json"}');
    }
    // Each finished cue goes to the service only: dist/ has no cloud voice file.
    await expect(fs.access(path.join(site, "aula-cloud-voice.json"))).rejects.toThrow("ENOENT");
    await expect(fs.access(path.join(site, "aula-cue"))).rejects.toThrow("ENOENT");
    const puts = service.calls.filter((call) => call.method === "PUT" && call.path.startsWith("/cue/"));
    expect(puts).toHaveLength(request.data.cues.length);
    expect(service.stored.size).toBe(request.data.cues.length);
    expect(lines.some((line) => line.includes("aula build:") && line.includes("new cues"))).toBe(true);
  },
);

test(
  "aula build with a check error: a failed metadata file, exit is true, and no site is written",
  { timeout: 120_000 },
  async () => {
    await using run = await videoRun(await nodeEngine());
    await using temp = await fs.mkdtempDisposable(path.join(os.tmpdir(), "aula-build-error-"));
    const repository = await twoColumns(temp.path, true);
    const metadataFile = path.join(temp.path, "aula-build.json");
    const service = narration(false);
    const caps = capabilities(temp.path, service, [], []);
    expect(
      await build(caps, temp.path, repository, { jsonMetadata: metadataFile, narration: "http://narration" }),
    ).toBe(true);
    const metadata: unknown = JSON.parse(await fs.readFile(metadataFile, "utf8"));
    expect(readMetadata(metadata, "")).toEqual({ value: metadata });
    expect(metadata).toEqual({
      contract: 1,
      aula: expect.any(String),
      result: "failed",
      errors: [{ video: "two-columns", chapter: 1, message: expect.stringContaining("say"), fix: expect.any(String) }],
      times: { check: expect.any(Number) },
    });
    // The narration started before the check, and no cue was asked for.
    expect(service.calls.map((call) => call.path)).toEqual(["/start"]);
    await expect(fs.access(path.join(temp.path, "dist"))).rejects.toThrow("ENOENT");
  },
);

test("a refusal of POST /start stops aula build with its line, before the check", { timeout: 120_000 }, async () => {
  await using run = await videoRun(await nodeEngine());
  await using temp = await fs.mkdtempDisposable(path.join(os.tmpdir(), "aula-build-refused-"));
  const repository = await twoColumns(temp.path, false);
  const metadataFile = path.join(temp.path, "aula-build.json");
  const line = "the repository is in en: this install builds repositories in pt-BR";
  const service = narration(false, line);
  const caps = capabilities(temp.path, service, [], []);
  await expect(
    build(caps, temp.path, repository, { jsonMetadata: metadataFile, narration: "http://narration" }),
  ).rejects.toThrow(line);
  expect(service.calls.map((call) => call.path)).toEqual(["/start"]);
  await expect(fs.access(metadataFile)).rejects.toThrow("ENOENT");
  await expect(fs.access(path.join(temp.path, "dist"))).rejects.toThrow("ENOENT");
});

test("aula build needs --json-metadata and --narration", () => {
  expect(() => parseArgs("build", ["--narration", "http://narration"])).toThrow(
    "aula build needs --json-metadata <file>",
  );
  expect(() => parseArgs("build", ["--json-metadata", "aula-build.json"])).toThrow(
    "aula build needs --narration <url>",
  );
  expect(parseArgs("build", ["--json-metadata", "a.json", "--narration", "http://n"]).values.size).toBe(2);
});
