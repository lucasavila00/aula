import { expect, test } from "vitest";

import { createHash } from "node:crypto";

import type { PinnedFile } from "@beff/aula-narration";

import { namedByUrl, phononFiles, readWithProgress } from "../../src/narrator/download.ts";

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

/** A pinned file whose bytes are `bytes`. */
const pinned = (path: string, bytes: number[]): PinnedFile => ({
  path,
  url: `https://elsewhere.test/${path}`,
  bytes: bytes.length,
  sha256: createHash("sha256").update(new Uint8Array(bytes)).digest("hex"),
});

/** The downloads of the Phonon files from a host whose answers are `answers`, by URL (404 for
 * another URL), in a page with SubtleCrypto and no Cache Storage. It records each URL asked and
 * each progress report. */
function host(answers: Map<string, () => Response>) {
  const asked: string[] = [];
  const progress: [string, number][] = [];
  const files = phononFiles({
    host: "https://host.test/",
    store: {
      caches: undefined,
      subtle: { digest: (_, data) => Promise.resolve(sha256(data)) },
    },
    fetch: (url) => {
      asked.push(url);
      return Promise.resolve(answers.get(url)?.() ?? new Response(null, { status: 404 }));
    },
    now: () => 0,
    progress: (file, received) => progress.push([file.path, received]),
    share: (bytes) => bytes.buffer,
  });
  return { files, asked, progress };
}

test("a Phonon file downloads one time, is checked, and reports its progress", async () => {
  const file = pinned("abc/voice.bin", [1, 2, 3]);
  const { files, asked, progress } = host(
    new Map([["https://host.test/abc/voice.bin", () => new Response(new Uint8Array([1, 2, 3]))]]),
  );
  const [one, two] = await Promise.all([files(file), files(file)]);
  expect([...new Uint8Array(one ?? new ArrayBuffer(0))]).toEqual([1, 2, 3]);
  expect(two).toBe(one);
  expect(await files(file)).toBe(one);
  expect(asked).toEqual(["https://host.test/abc/voice.bin"]);
  expect(progress.at(-1)).toEqual(["abc/voice.bin", 3]);
});

test("a Phonon file that the host does not have: the error names the file's URL and the HTTP status, and a later ask tries again", async () => {
  const file = pinned("abc/voice.bin", [1]);
  const { files, asked } = host(new Map());
  await expect(files(file)).rejects.toThrow(/^https:\/\/host\.test\/abc\/voice\.bin: HTTP 404$/);
  await expect(files(file)).rejects.toThrow("https://host.test/abc/voice.bin: HTTP 404");
  expect(asked).toHaveLength(2);
});

test("a Phonon file with other bytes: the error names the file and its SHA-256", async () => {
  const file = pinned("abc/voice.bin", [1, 2]);
  const { files } = host(new Map([["https://host.test/abc/voice.bin", () => new Response(new Uint8Array([9, 9]))]]));
  await expect(files(file)).rejects.toThrow(
    /^abc\/voice\.bin: https:\/\/host\.test\/abc\/voice\.bin: the file has the SHA-256 /,
  );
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
  await expect(files(pinned("abc/voice.bin", [1, 2]))).rejects.toThrow(
    "https://host.test/abc/voice.bin: network error",
  );
  expect(asked).toHaveLength(1);
});
