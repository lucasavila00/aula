import { createHash, webcrypto } from "node:crypto";

import { MUSIC_LIBRARY, type StemFile } from "aula-music";
import { expect, test } from "vitest";

import { hostedStems } from "../../src/build/stems.ts";

const HOST = "https://stems.example/";

/** The loop length of the track of the stems. */
const LOOP = MUSIC_LIBRARY.tracks["major-125"].loopSamples;

/** A stem of the library (a name of the track `major-125`): a WAV file, mono, 16-bit, with each
 * sample `value`. */
function stem(name: string, value: number): { file: StemFile; bytes: Uint8Array<ArrayBuffer> } {
  const samples = LOOP;
  const bytes = new Uint8Array(44 + samples * 2);
  const view = new DataView(bytes.buffer);
  const text = (at: number, s: string) => {
    for (let i = 0; i < 4; i++) bytes[at + i] = s.charCodeAt(i);
  };
  text(0, "RIFF");
  view.setUint32(4, 36 + samples * 2, true);
  text(8, "WAVE");
  text(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, MUSIC_LIBRARY.sampleRate, true);
  view.setUint32(28, MUSIC_LIBRARY.sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  text(36, "data");
  view.setUint32(40, samples * 2, true);
  for (let i = 0; i < samples; i++) view.setInt16(44 + i * 2, value, true);
  const sha256 = createHash("sha256").update(bytes).digest("hex");
  return { file: { path: `${name}.wav`, bytes: bytes.length, sha256 }, bytes };
}

const STEMS = [
  stem("major-125-pulse-0", 1),
  stem("major-125-piano-0", 2),
  stem("major-125-pad-0", 3),
  stem("major-125-bass-0", 4),
];

/** A host that answers each request only when the test calls `answer`, with `status`. */
function heldHost(status: (url: string) => number) {
  const asked: string[] = [];
  const held: (() => void)[] = [];
  const fetcher = (url: string): Promise<Response> => {
    asked.push(url);
    const found = STEMS.find((s) => url.endsWith(`${s.file.sha256}/${s.file.path}`));
    const { promise, resolve } = Promise.withResolvers<Response>();
    held.push(() => {
      resolve(new Response(found?.bytes, { status: found ? status(url) : 404 }));
    });
    return promise;
  };
  return { asked, fetcher, answer: () => held.splice(0).forEach((go) => go()) };
}

/** No Cache Storage: the stems come from the host. SubtleCrypto checks each stem. */
const store = { caches: undefined, subtle: webcrypto.subtle };

test("the build asks for all the stems of a bed at the same time, and gives them in the order of the bed", async () => {
  const host = heldHost((_url: string) => 200);
  const counts: number[] = [];
  const loading = hostedStems(store, HOST, host.fetcher).stems(
    STEMS.map((s) => s.file),
    (done) => counts.push(done),
  );
  // Each request is out before the host answers one: the wait is the slowest stem, not the sum.
  expect(host.asked).toEqual(STEMS.map((s) => `${HOST}${s.file.sha256}/${s.file.path}`));
  host.answer();
  const got = await loading;
  if (got._tag === "Left") throw new Error(got.left);
  expect(got.right.map((samples) => [samples.length, samples[0]])).toEqual(STEMS.map((_, i) => [LOOP, i + 1]));
  expect(counts).toEqual([1, 2, 3, 4]);
});

test("a stem that the host does not give is an error with its URL", async () => {
  const missing = STEMS[2]?.file;
  if (!missing) throw new Error("no third stem");
  const host = heldHost((url) => (url.endsWith(missing.path) ? 404 : 200));
  const loading = hostedStems(store, HOST, host.fetcher).stems(
    STEMS.map((s) => s.file),
    () => undefined,
  );
  host.answer();
  expect(await loading).toEqual({ _tag: "Left", left: `${HOST}${missing.sha256}/${missing.path}: HTTP 404` });
});

test("a stem that the page loaded for one bed is not downloaded again for another, and a failed one is", async () => {
  let status = 404;
  const host = heldHost((_url: string) => status);
  const music = hostedStems(store, HOST, host.fetcher);
  const first = STEMS.slice(0, 2).map((s) => s.file);
  const failing = music.stems(first, () => undefined);
  host.answer();
  expect((await failing)._tag).toBe("Left");
  status = 200;
  // Two beds at the same time, which share the second stem: each stem is asked for one time.
  const one = music.stems(first, () => undefined);
  const other = music.stems(
    STEMS.slice(1).map((s) => s.file),
    () => undefined,
  );
  expect(host.asked.slice(2)).toEqual(STEMS.map((s) => `${HOST}${s.file.sha256}/${s.file.path}`));
  host.answer();
  const [a, b] = await Promise.all([one, other]);
  if (a._tag === "Left" || b._tag === "Left") throw new Error("a stem did not load");
  expect(a.right[1]).toBe(b.right[0]);
  // A later bed takes the kept stems: no request, and each one counts as loaded.
  const counts: number[] = [];
  const later = await music.stems(
    STEMS.map((s) => s.file),
    (done) => counts.push(done),
  );
  expect(later._tag).toBe("Right");
  expect(host.asked).toHaveLength(2 + STEMS.length);
  expect(counts).toEqual([1, 2, 3, 4]);
});

test("a stem whose load throws is loaded again by the next ask", async () => {
  const first = STEMS[0];
  if (!first) throw new Error("no stem");
  let throws = true;
  const asked: string[] = [];
  const fetcher = (url: string): Promise<Response> => {
    asked.push(url);
    if (throws) return Promise.reject(new Error("the network is down"));
    return Promise.resolve(new Response(first.bytes));
  };
  const music = hostedStems(store, HOST, fetcher);
  await expect(music.stems([first.file], () => undefined)).rejects.toThrow("the network is down");
  throws = false;
  const again = await music.stems([first.file], () => undefined);
  expect(again._tag).toBe("Right");
  expect(asked).toHaveLength(2);
});
