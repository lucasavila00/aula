import { expect, test } from "vitest";

import { createHash } from "node:crypto";

import { Capabilities } from "@beff/diy";
import type { PinnedFile } from "aula-engine";
import type { ClockCapability, HttpCapability } from "aula-engine/capability";

import type { PageAssetsCapability, PageCapability } from "../../src/capabilities.ts";
import { hostedFile, namedByUrl, readWithProgress } from "../../src/narrator/download.ts";

/** A response that sends `chunks`, with `headers`. */
function sent(chunks: number[][], headers: Record<string, string>): Response {
  const stream = new ReadableStream<Uint8Array>({
    start: (controller) => {
      for (const chunk of chunks) controller.enqueue(new Uint8Array(chunk));
      controller.close();
    },
  });
  return new Response(stream, { headers });
}

test("it gives the bytes and reports the bytes that arrived, of the length of the pinned file", async () => {
  const reports: [number, number][] = [];
  let clock = 0;
  const bytes = await readWithProgress(
    sent([[1, 2], [3], [4, 5, 6]], {}),
    6,
    (received, total) => reports.push([received, total]),
    () => (clock += 100),
    100,
  );
  expect([...bytes]).toEqual([1, 2, 3, 4, 5, 6]);
  expect(reports[0]).toEqual([0, 6]);
  expect(reports.at(-1)).toEqual([6, 6]);
  const arrived = reports.map(([received]) => received);
  expect(arrived).toEqual(arrived.toSorted((a, b) => a - b));
});

test("it reports at most once in the interval", async () => {
  const reports: number[] = [];
  const bytes = await readWithProgress(
    sent([[1], [2], [3], [4]], {}),
    4,
    (received) => reports.push(received),
    () => 0,
    100,
  );
  expect(bytes.length).toBe(4);
  expect(reports).toEqual([0, 4]);
});

test("the length is the pinned one, whatever the server says", async () => {
  for (const headers of [{}, { "content-length": "1", "content-encoding": "gzip" }, { "content-length": "9" }]) {
    const totals: number[] = [];
    await readWithProgress(
      sent([[1]], headers),
      1,
      (_, total) => totals.push(total),
      () => 0,
      100,
    );
    expect(totals.every((total) => total === 1)).toBe(true);
  }
});

/** The SHA-256 of `data`, as SubtleCrypto gives it. */
function sha256(data: BufferSource): ArrayBuffer {
  const bytes = ArrayBuffer.isView(data)
    ? new Uint8Array(data.buffer, data.byteOffset, data.byteLength)
    : new Uint8Array(data);
  return new Uint8Array(createHash("sha256").update(bytes).digest()).buffer;
}

/** A pinned file named `name` whose bytes are `bytes`. */
const pinned = (name: string, bytes: number[]): PinnedFile => ({
  host: "https://elsewhere.test/",
  name,
  bytes: bytes.length,
  sha256: createHash("sha256").update(new Uint8Array(bytes)).digest("hex"),
});

/** The URL of the file in the tests, as the site bundle gives it. */
const URL_OF = "https://host.test/abc/voice.bin";

/** A part of the page that the downloads do not use. */
const unused = (): never => {
  throw new Error("the download used a part of the page that it does not use");
};

/** The downloads of the Phonon files from the URLs whose answers are `answers` (404 for
 * another URL), in a page that is not isolated, with SubtleCrypto and no Cache Storage. It records
 * each URL asked and each progress report. */
function host(answers: Map<string, () => Response>) {
  const asked: string[] = [];
  const progress: [string, number][] = [];
  const capabilities = Capabilities.create<ClockCapability | HttpCapability | PageAssetsCapability | PageCapability>({
    assets: {
      packaged: unused,
      wasm: unused,
      hosted: unused,
      cache: {
        caches: undefined,
        subtle: { digest: (_, data) => Promise.resolve(sha256(data)) },
      },
    },
    http: (url) => {
      asked.push(url);
      return Promise.resolve(answers.get(url)?.() ?? new Response(null, { status: 404 }));
    },
    clock: { now: () => 0, wall: unused, timeout: unused, pause: unused, after: unused },
    page: {
      frame: unused,
      holdWake: unused,
      copy: unused,
      reload: unused,
      onError: unused,
      blobUrl: unused,
      dropUrl: unused,
      channel: unused,
      userAgent: "test",
      isolated: false,
    },
  });
  const files = (file: PinnedFile, url: string) =>
    hostedFile(capabilities, file, url, (received) => progress.push([file.name, received]));
  return { files, asked, progress };
}

test("a Phonon file downloads, is checked, and reports its progress", async () => {
  const file = pinned("voice.bin", [1, 2, 3]);
  const { files, asked, progress } = host(
    new Map([["https://host.test/abc/voice.bin", () => new Response(new Uint8Array([1, 2, 3]))]]),
  );
  const got = await files(file, URL_OF);
  if (got._tag === "Left") throw new Error(got.left);
  expect([...new Uint8Array(got.right)]).toEqual([1, 2, 3]);
  expect(asked).toEqual(["https://host.test/abc/voice.bin"]);
  expect(progress.at(-1)).toEqual(["voice.bin", 3]);
});

test("a Phonon file that the host does not have: the error names the file's URL and the HTTP status", async () => {
  const file = pinned("voice.bin", [1]);
  const { files } = host(new Map());
  expect(await files(file, URL_OF)).toEqual({
    _tag: "Left",
    left: "https://host.test/abc/voice.bin: HTTP 404",
  });
});

test("a Phonon file with other bytes: the error names the file and its SHA-256", async () => {
  const file = pinned("voice.bin", [1, 2]);
  const { files } = host(new Map([["https://host.test/abc/voice.bin", () => new Response(new Uint8Array([9, 9]))]]));
  expect(await files(file, URL_OF)).toEqual({
    _tag: "Left",
    left: expect.stringMatching(
      /^voice\.bin: https:\/\/host\.test\/abc\/voice\.bin: the file has the SHA-256 /,
    ),
  });
});

test("a download that fails in the network or in its body rejects with the file's URL and the cause, with no retry (#1530)", async () => {
  await expect(
    namedByUrl("https://host.test/abc/voice.bin", Promise.reject(new TypeError("Failed to fetch"))),
  ).rejects.toThrow("https://host.test/abc/voice.bin: Failed to fetch");
  const cut = new ReadableStream<Uint8Array>({
    start: (controller) => {
      controller.enqueue(new Uint8Array([1]));
      controller.error(new TypeError("network error"));
    },
  });
  const { files, asked } = host(new Map([["https://host.test/abc/voice.bin", () => new Response(cut)]]));
  await expect(files(pinned("voice.bin", [1, 2]), URL_OF)).rejects.toThrow(
    "https://host.test/abc/voice.bin: network error",
  );
  expect(asked).toHaveLength(1);
});
