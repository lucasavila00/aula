// The early download script (`voiceScript`, the bundle of voice-request.ts): it downloads the
// weight file at the URL of the page's data element, resolved against the page's base, and builds
// no other URL. Run in a plain sandbox (node:vm, as in dev-scripts/redraw-heap.test.ts) with a fake
// window, its document and its fetch: no mocks, the fakes are the plain capabilities the script
// reads.
import { runInNewContext } from "node:vm";

import { expect, test } from "vitest";

import { PAGE_DATA_ID, VIDEO_PAGE_MARK } from "aula-site";

import { voiceScript } from "../../src/narrator/early.ts";

const SCRIPT = voiceScript("This page is not cross-origin isolated, so the voices cannot run.");

/** The fake page of a run: an isolated window (so the download can start at once) and the
 * request. */
interface FakeWindow {
  crossOriginIsolated: boolean;
  navigator: Record<string, never>;
  document: object;
  fetch: (url: string) => Promise<{ ok: boolean }>;
  caches: { open: (name: string) => Promise<{ match: (url: string) => Promise<unknown> }> } | null | undefined;
  aulaVoice?: (() => Promise<unknown>) | null | undefined;
}

/** Runs `script` on a page whose data element declares `data`, whose root element has the
 * attributes `marks`, and whose Cache Storage is `caches` (`null`: none): the window and the
 * URLs that the page fetched. */
function run(script: string, data: Record<string, unknown>, marks: readonly string[], caches: FakeWindow["caches"]) {
  const fetched: string[] = [];
  const window: FakeWindow = {
    crossOriginIsolated: true,
    navigator: {},
    document: {
      baseURI: "https://site.example/any/page/",
      documentElement: { hasAttribute: (name: string): boolean => marks.includes(name) },
      getElementById: (id: string): { textContent: string } | null | undefined =>
        id === PAGE_DATA_ID ? { textContent: JSON.stringify(data) } : null,
    },
    fetch: (url: string): Promise<{ ok: boolean }> => {
      fetched.push(url);
      return Promise.resolve({ ok: true });
    },
    caches,
  };
  runInNewContext(script, { window, URL }, { filename: "voice-script.js" });
  const aulaVoice = window.aulaVoice;
  if (aulaVoice == null) throw new Error("the script set no window.aulaVoice");
  return { aulaVoice, fetched };
}

/** Waits until the promises of the page that can settle have settled. */
const settled = (): Promise<void> =>
  new Promise((resolve) => {
    setImmediate(resolve);
  });

/** Runs `script` on a page that plays a video, whose data element declares `data`: the URL it
 * fetches. */
async function fetchedUrl(script: string, data: Record<string, unknown>): Promise<string> {
  const { aulaVoice, fetched } = run(script, data, [VIDEO_PAGE_MARK], null);
  // The isolated page of a video downloads at once, before the app asks: once the open isolation
  // gate lets the lazy go on.
  await settled();
  expect(fetched).toHaveLength(1);
  await aulaVoice();
  expect(fetched).toHaveLength(1);
  return fetched[0]!;
}

/** The weight file of the page's data at `url`. */
const weightsAt = (url: string) => ({
  url,
  host: "https://en.example/voice/",
  name: "aula-voice.avw",
  bytes: 3,
  sha256: "ensha",
});

const BASE = {
  bundle: "bundle-ab.json",
  weights: weightsAt("https://en.example/voice/ensha/aula-voice.avw"),
  language: "en",
  voices: ["aula/aula"],
};

test("a page downloads the weight file at the URL of its data", async () => {
  const url = await fetchedUrl(SCRIPT, {
    ...BASE,
    weights: weightsAt("https://pt.example/voice/ptsha/aula-voice.avw"),
    language: "pt-br",
  });
  expect(url).toBe("https://pt.example/voice/ptsha/aula-voice.avw");
});

test("a relative weights URL resolves against the page's base", async () => {
  const url = await fetchedUrl(SCRIPT, { ...BASE, weights: weightsAt("aula-assets/ensha/aula-voice.avw") });
  expect(url).toBe("https://site.example/any/page/aula-assets/ensha/aula-voice.avw");
});

test("a page with no weights URL rejects the request and fetches nothing", async () => {
  const { aulaVoice, fetched } = run(SCRIPT, { bundle: "bundle-ab.json", language: "en" }, [], null);
  await expect(aulaVoice()).rejects.toThrow("the page's data has no aula-voice weights URL");
  expect(fetched).toEqual([]);
});

test("a Cache Storage that fails to open rejects the request and fetches nothing", async () => {
  const caches = { open: () => Promise.reject(new Error("cache broken")) };
  const { aulaVoice, fetched } = run(SCRIPT, { ...BASE, language: "en" }, [], caches);
  await expect(aulaVoice()).rejects.toThrow("cache broken");
  expect(fetched).toEqual([]);
});

test("a Cache Storage that fails to read rejects the request and fetches nothing", async () => {
  const caches = {
    open: () => Promise.resolve({ match: () => Promise.reject(new Error("read broken")) }),
  };
  const { aulaVoice, fetched } = run(SCRIPT, { ...BASE, language: "en" }, [], caches);
  await expect(aulaVoice()).rejects.toThrow("read broken");
  expect(fetched).toEqual([]);
});

test("a Cache Storage with no copy fetches once", async () => {
  const caches = { open: () => Promise.resolve({ match: () => Promise.resolve(undefined) }) };
  const { aulaVoice, fetched } = run(SCRIPT, { ...BASE, language: "en" }, [], caches);
  await aulaVoice();
  expect(fetched).toEqual(["https://en.example/voice/ensha/aula-voice.avw"]);
});

test("a Cache Storage with a copy gives it and fetches nothing", async () => {
  const kept = { kept: true };
  const caches = { open: () => Promise.resolve({ match: () => Promise.resolve(kept) }) };
  const { aulaVoice, fetched } = run(SCRIPT, { ...BASE, language: "en" }, [], caches);
  expect(await aulaVoice()).toBe(kept);
  expect(fetched).toEqual([]);
});

test("a page that plays no video downloads only when the app asks, one time", async () => {
  const { aulaVoice, fetched } = run(SCRIPT, { ...BASE, language: "en" }, [], null);
  await settled();
  expect(fetched).toEqual([]);
  const first = aulaVoice();
  expect(aulaVoice()).toBe(first);
  await first;
  expect(fetched).toEqual(["https://en.example/voice/ensha/aula-voice.avw"]);
});
