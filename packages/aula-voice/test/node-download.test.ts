// The download of a pinned file (node.ts): from the tarball of its npm package on the npm
// registry, never from the asset host of the pages; one try, with no retry and no fallback. A
// failure in transport or of the body, an HTTP error, a short body and a wrong SHA-256 are an
// error that names the tarball and its URL, and nothing is kept. Two processes that ask for the
// same file at once each get a whole file. The fake fetch answers in order: no network.
import { createHash } from "node:crypto";
import { existsSync, readFileSync, statSync } from "node:fs";
import * as fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { Capabilities } from "@beff/diy";
import { expect, test } from "vitest";

import {
  type AssetsCapability,
  memoryStorage,
  runEngine,
  type PinnedFile,
  type RunStorageCapability,
} from "aula-engine";
import type { Http, HttpCapability, LogCapability } from "aula-engine/capability";
import { videoRun } from "@beff/aula";
import { nodeEngine } from "@beff/aula/node";

import { type FsCapability, cachedAsset, checkVoiceFiles, hostedBytes, placed } from "../src/node.ts";
import { npmTarball } from "./fixtures/npm-tarball.ts";

/** The root bag of a test. */
const tested = await nodeEngine();

const BYTES = new TextEncoder().encode("the bytes of a stem");
const FILE: PinnedFile = {
  host: "https://aula.lucasavila.com/aula-ost/stems/",
  name: "pulse-0.wav",
  bytes: BYTES.length,
  sha256: createHash("sha256").update(BYTES).digest("hex"),
};
/** The tarball of the package of the stems, which has `FILE`. */
const TARBALL = npmTarball([{ path: `${FILE.sha256}/pulse-0.wav`, bytes: BYTES }]);

/** The registry's URL of the tarball of the package of `FILE`, and the line of its download. */
async function tarballOf(): Promise<{ url: string; line: string }> {
  await using run = await videoRun(tested);
  const [placedFile] = await placed([FILE]);
  const npm = placedFile?.npm;
  if (npm == null) throw new Error("the stems have no npm package");
  return { url: npm.tarball, line: `Downloading ${npm.name}@${npm.version}` };
}
const { url: TARBALL_URL, line: DOWNLOADING } = await tarballOf();
const TARBALL_NAME = TARBALL_URL.split("/").at(-1) ?? "";

/** An answer with the bytes of `TARBALL`. */
const tarball = (headers: Record<string, string>): Promise<Response> =>
  Promise.resolve(new Response(new Uint8Array(TARBALL), { headers }));

/** A `fetch` rejection as undici gives it: `fetch failed`, with the code in its cause. */
const fetchFailed = (code: string): TypeError =>
  new TypeError("fetch failed", { cause: Object.assign(new Error("socket hang up"), { code }) });

/** The bag of a download from the fake `fetch`, recording each logged line in `starts`, with its
 * own run storage. */
const bagOf = (fetch: Http, starts: string[]) =>
  Capabilities.create<AssetsCapability | FsCapability | HttpCapability | LogCapability | RunStorageCapability>({
    ...tested,
    runStorage: memoryStorage(),
    fs: { ...fs, existsSync, statSync, readFileSync },
    http: fetch,
    log: {
      out: () => undefined,
      write: () => undefined,
      err: (line) => {
        starts.push(line);
      },
    },
  });

/** A fake `fetch` that counts its calls and gives `answer` each time. */
function counted(answer: () => Promise<Response>): { fetch: Http; calls: () => number } {
  let calls = 0;
  return {
    fetch: () => {
      calls++;
      return answer();
    },
    calls: () => calls,
  };
}

/** The entries of the folder of `FILE` in `cache`: a whole file and no temporary file. */
const folderOf = (cache: string): Promise<string[]> => fs.readdir(path.join(cache, FILE.sha256));

test("a download that succeeds keeps the file and reports one start", async () => {
  await using run = await videoRun(tested);
  await using cacheFolder = await fs.mkdtempDisposable(path.join(os.tmpdir(), "aula-download-"));
  const starts: string[] = [];
  const got = counted(() => tarball({}));
  expect(await hostedBytes(bagOf(got.fetch, starts), cacheFolder.path, FILE)).toEqual({ _tag: "Right", right: BYTES });
  expect(got.calls()).toBe(1);
  expect(starts).toEqual([DOWNLOADING]);
  expect(await folderOf(cacheFolder.path)).toEqual(["pulse-0.wav"]);
  // A second ask reads the kept file: no download.
  expect(await hostedBytes(bagOf(got.fetch, starts), cacheFolder.path, FILE)).toEqual({ _tag: "Right", right: BYTES });
  expect(got.calls()).toBe(1);
});

test("a file at its place in the cache is read as it is: no hash and no download", async () => {
  await using run = await videoRun(tested);
  await using cacheFolder = await fs.mkdtempDisposable(path.join(os.tmpdir(), "aula-download-"));
  const kept = path.join(cacheFolder.path, FILE.sha256, FILE.name);
  await fs.mkdir(path.dirname(kept), { recursive: true });
  // Other bytes than the pinned file: only a check of its SHA-256 would see them.
  await fs.writeFile(kept, "other bytes");
  const got = counted(() => tarball({}));
  expect(await hostedBytes(bagOf(got.fetch, []), cacheFolder.path, FILE)).toEqual({
    _tag: "Right",
    right: new TextEncoder().encode("other bytes"),
  });
  expect(got.calls()).toBe(0);
});

test("each hosted file of the catalog comes from its npm package on the registry: no other host is asked", async () => {
  await using run = await videoRun(tested);
  await using cacheFolder = await fs.mkdtempDisposable(path.join(os.tmpdir(), "aula-download-"));
  const catalog = runEngine().site.catalog();
  const pins = [
    ...catalog.languages.map((language) => language.aulaVoice),
    ...catalog.voices.flatMap((voice) => voice.files),
    ...catalog.taggers.flatMap((tagger) => tagger.files),
    ...catalog.tracks.flatMap((track) => track.instruments.flatMap((instrument) => instrument.takes)),
  ];
  // A stand-in file on each host of the catalog, at the SHA-256 of its bytes.
  const files = [...new Set(pins.map((pin) => pin.host))].map((host, index) => {
    const bytes = new TextEncoder().encode(`file ${String(index)}`);
    const sha256 = createHash("sha256").update(bytes).digest("hex");
    return { pinned: { host, name: `file-${String(index)}.bin`, bytes: bytes.length, sha256 }, bytes };
  });
  const packed = npmTarball(files.map(({ pinned, bytes }) => ({ path: `${pinned.sha256}/${pinned.name}`, bytes })));
  const asked: string[] = [];
  // The network of a sandbox that reaches only the npm registry.
  const registryOnly: Http = (url) => {
    asked.push(url);
    if (new URL(url).host !== "registry.npmjs.org") return Promise.reject(fetchFailed("ENOTFOUND"));
    return Promise.resolve(new Response(new Uint8Array(packed)));
  };
  const bag = bagOf(registryOnly, []);
  // One tarball has every stand-in file: each file has a cache of its own, so each downloads.
  for (const [index, { pinned, bytes }] of files.entries()) {
    const cache = path.join(cacheFolder.path, String(index));
    expect(await hostedBytes(bag, cache, pinned)).toEqual({ _tag: "Right", right: bytes });
  }
  expect(asked.map((url) => new URL(url).pathname.split("/-/")[0])).toEqual([
    "/@beff/aula-voice-en",
    "/@beff/aula-voice-pt-br",
    "/@beff/aula-voice-es-419",
    "/@beff/aula-phonon",
    "/@beff/aula-tagger-pt-br",
    "/@beff/aula-tagger-es",
    "/@beff/aula-ost",
  ]);
  expect(asked.every((url) => url.startsWith("https://registry.npmjs.org/"))).toBe(true);
});

/** A read of the files that fails: a file that should not be read. */
const unread = (): never => {
  throw new Error("a file at its place was read");
};

test("checkVoiceFiles: the files at their places are not read and not downloaded", async () => {
  await using run = await videoRun(tested);
  await using cacheFolder = await fs.mkdtempDisposable(path.join(os.tmpdir(), "aula-download-"));
  await using runStorage = memoryStorage();
  const got = counted(() => Promise.reject(fetchFailed("ECONNRESET")));
  const bag = { ...bagOf(got.fetch, []), runStorage };
  const { site } = runEngine();
  for (const file of await placed(site.voiceFiles("aula/aula", "en").files)) {
    const at = cachedAsset(cacheFolder.path, file);
    await fs.mkdir(path.dirname(at), { recursive: true });
    await fs.writeFile(at, "");
  }
  const noReads = { ...bag, fs: { ...bag.fs, readFile: unread, readFileSync: unread } };
  expect(await checkVoiceFiles(noReads, cacheFolder.path, "aula/aula", "en")).toEqual({
    _tag: "Right",
    right: undefined,
  });
  expect(got.calls()).toBe(0);
});

for (const { name, answer, reason } of [
  {
    name: "a fetch that rejects",
    answer: () => Promise.reject(fetchFailed("ECONNRESET")),
    reason: "ECONNRESET",
  },
  {
    name: "an HTTP 500",
    answer: () => Promise.resolve(new Response("down", { status: 500 })),
    reason: "HTTP 500",
  },
  {
    name: "an HTTP 404",
    answer: () => Promise.resolve(new Response("not here", { status: 404 })),
    reason: "HTTP 404",
  },
  {
    name: "a body that fails to arrive",
    answer: () => {
      const response = new Response(new Uint8Array(TARBALL));
      Object.defineProperty(response, "arrayBuffer", { value: () => Promise.reject(fetchFailed("UND_ERR_SOCKET")) });
      return Promise.resolve(response);
    },
    reason: "UND_ERR_SOCKET",
  },
  {
    name: "a short plain body",
    answer: () => tarball({ "Content-Length": "7" }),
    reason: "the download is not complete",
  },
  {
    name: "a body that is not a gzip file",
    answer: () => Promise.resolve(new Response(BYTES)),
    reason: "the tarball does not unzip",
  },
  {
    name: "a file of the tarball with another SHA-256",
    answer: () =>
      Promise.resolve(
        new Response(
          new Uint8Array(npmTarball([{ path: `${FILE.sha256}/pulse-0.wav`, bytes: BYTES.map((b) => b ^ 1) }])),
        ),
      ),
    reason: `${FILE.sha256}/pulse-0.wav has the wrong SHA-256`,
  },
  {
    name: "a tarball without the file",
    answer: () => Promise.resolve(new Response(new Uint8Array(npmTarball([])))),
    reason: `the package has no ${FILE.sha256}/pulse-0.wav`,
  },
]) {
  test(`${name} fails at once with the tarball, its URL and the reason, and keeps nothing`, async () => {
    await using run = await videoRun(tested);
    await using cacheFolder = await fs.mkdtempDisposable(path.join(os.tmpdir(), "aula-download-"));
    const got = counted(answer);
    // The reason of a body that does not unzip ends with the error of the unzip.
    expect(await hostedBytes(bagOf(got.fetch, []), cacheFolder.path, FILE)).toEqual({
      _tag: "Left",
      left: expect.stringContaining(`cannot download ${TARBALL_NAME} from ${TARBALL_URL}: ${reason}`),
    });
    expect(got.calls()).toBe(1);
    expect(existsSync(path.dirname(path.join(cacheFolder.path, FILE.sha256, FILE.name)))).toBe(false);
  });
}

/** A fetch whose Content-Length is not a number. */
const noLength: Http = () => tarball({ "Content-Length": "not a number" });

test("a body with an invalid Content-Length is accepted by its SHA-256 (the length is optional in HTTP)", async () => {
  await using run = await videoRun(tested);
  await using cacheFolder = await fs.mkdtempDisposable(path.join(os.tmpdir(), "aula-download-"));
  expect(await hostedBytes(bagOf(noLength, []), cacheFolder.path, FILE)).toEqual({ _tag: "Right", right: BYTES });
});

test("two workers that ask for the same file at once both download it, and one whole file is kept", async () => {
  await using run = await videoRun(tested);
  await using cacheFolder = await fs.mkdtempDisposable(path.join(os.tmpdir(), "aula-download-"));
  // Each worker has its own bag (as each process of the pool and each test worker has): no
  // shared map. The fetch answers only when both asked, so both writes overlap.
  const asked: (() => void)[] = [];
  const fetch: Http = () =>
    new Promise((resolve) => {
      asked.push(() => resolve(new Response(new Uint8Array(TARBALL))));
      if (asked.length === 2) for (const answer of asked) answer();
    });
  const [first, second] = await Promise.all([
    hostedBytes(bagOf(fetch, []), cacheFolder.path, FILE),
    hostedBytes(bagOf(fetch, []), cacheFolder.path, FILE),
  ]);
  expect(asked).toHaveLength(2);
  expect(first).toEqual({ _tag: "Right", right: BYTES });
  expect(second).toEqual({ _tag: "Right", right: BYTES });
  expect(await folderOf(cacheFolder.path)).toEqual(["pulse-0.wav"]);
  expect(new Uint8Array(await fs.readFile(path.join(cacheFolder.path, FILE.sha256, FILE.name)))).toEqual(BYTES);
});

test("checkVoiceFiles keeps a failed check: a later voice does not download the file again", async () => {
  await using run = await videoRun(tested);
  await using cacheFolder = await fs.mkdtempDisposable(path.join(os.tmpdir(), "aula-download-"));
  await using runStorage = memoryStorage();
  const got = counted(() => Promise.reject(fetchFailed("ECONNRESET")));
  const bag = { ...bagOf(got.fetch, []), runStorage };
  const first = await checkVoiceFiles(bag, cacheFolder.path, "aula/aula", "en");
  const second = await checkVoiceFiles(bag, cacheFolder.path, "aula/aula", "en");
  expect(first).toEqual({
    _tag: "Left",
    left: {
      url: expect.stringMatching(/^https:\/\/registry\.npmjs\.org\/@beff\/aula-voice-en\//),
      status: null,
      reason: "ECONNRESET",
    },
  });
  expect(second).toEqual(first);
  expect(got.calls()).toBe(1);
});
