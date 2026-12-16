// The early download script (`voiceScript`, the bundle of voice-request.ts): the page's declared
// language picks the weight file by lookup in the embedded rows, with the default file as the
// fallback for every other tag — no branch on a tag in the generated code. Run in a plain sandbox
// (node:vm, as in dev-scripts/redraw-heap.test.ts) with a fake window, its document and its fetch:
// no mocks, the fakes are the plain capabilities the script reads.
import { runInNewContext } from "node:vm";

import { expect, test } from "vitest";

import { VIDEO_PAGE_MARK } from "aula-site";
import { HOSTS_ID } from "aula-voice";

import { voiceScript } from "../../src/narrator/early.ts";

const BY_LANGUAGE = {
  "pt-BR": { path: "ptsha/aula-voice.avw", hostKey: "voicePt" },
  es: { path: "essha/aula-voice.avw", hostKey: "voiceEs" },
};
const SCRIPT = voiceScript("ensha/aula-voice.avw", BY_LANGUAGE);

/** The fake page of a run: an isolated window (so the download can start at once) and the
 * request. */
interface FakeWindow {
  crossOriginIsolated: boolean;
  navigator: Record<string, never>;
  document: object;
  fetch: (url: string) => Promise<{ ok: boolean }>;
  aulaVoice?: (() => Promise<unknown>) | null | undefined;
}

/** Runs `script` on a page whose hosts element declares `hosts`, and whose root element has the
 * attributes `marks`: the window and the URLs that the page fetched. */
function run(script: string, hosts: Record<string, unknown>, marks: readonly string[]) {
  const fetched: string[] = [];
  const window: FakeWindow = {
    crossOriginIsolated: true,
    navigator: {},
    document: {
      baseURI: "https://site.example/any/page/",
      documentElement: { hasAttribute: (name: string): boolean => marks.includes(name) },
      getElementById: (id: string): { textContent: string } | null | undefined =>
        id === HOSTS_ID ? { textContent: JSON.stringify(hosts) } : null,
    },
    fetch: (url: string): Promise<{ ok: boolean }> => {
      fetched.push(url);
      return Promise.resolve({ ok: true });
    },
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

/** Runs `script` on a page that plays a video, whose hosts element declares `hosts`: the URL it
 * fetches. */
async function fetchedUrl(script: string, hosts: Record<string, unknown>): Promise<string> {
  const { aulaVoice, fetched } = run(script, hosts, [VIDEO_PAGE_MARK]);
  // The isolated page of a video downloads at once, before the app asks: once the open isolation
  // gate lets the lazy go on.
  await settled();
  expect(fetched).toHaveLength(1);
  await aulaVoice();
  expect(fetched).toHaveLength(1);
  return fetched[0]!;
}

const BASE = { voice: "https://en.example/voice/", music: "m/", phonon: "p/", tagger: "t/" };

test("the generated script embeds the rows as data and branches on no tag", () => {
  expect(SCRIPT).toContain('"pt-BR":{path:"ptsha/aula-voice.avw",hostKey:"voicePt"}');
  expect(SCRIPT).not.toContain("language===");
  expect(SCRIPT).not.toContain("language ===");
  // The default file is in the script as data too.
  expect(SCRIPT).toContain('path:"ensha/aula-voice.avw"');
});

test("a pt-BR page downloads the pt-BR file from the pt-BR host", async () => {
  const url = await fetchedUrl(SCRIPT, { ...BASE, voicePt: "https://pt.example/voice/", language: "pt-BR" });
  expect(url).toBe("https://pt.example/voice/ptsha/aula-voice.avw");
});

test("an es page downloads the es file from the es host", async () => {
  const url = await fetchedUrl(SCRIPT, { ...BASE, voiceEs: "https://es.example/voice/", language: "es" });
  expect(url).toBe("https://es.example/voice/essha/aula-voice.avw");
});

test("a pt-BR page with no pt-BR host downloads the pt-BR file from the default host", async () => {
  const url = await fetchedUrl(SCRIPT, { ...BASE, language: "pt-BR" });
  expect(url).toBe("https://en.example/voice/ptsha/aula-voice.avw");
});

test("an English page downloads the default file from the default host", async () => {
  const url = await fetchedUrl(SCRIPT, { ...BASE, voicePt: "https://pt.example/voice/", language: "en" });
  expect(url).toBe("https://en.example/voice/ensha/aula-voice.avw");
});

test("a language with no row of its own takes the default file and host", async () => {
  for (const language of ["fr", "de"]) {
    const url = await fetchedUrl(SCRIPT, { ...BASE, voicePt: "https://pt.example/voice/", language });
    expect(url).toBe("https://en.example/voice/ensha/aula-voice.avw");
  }
});

test("with no rows at all, every page downloads the default file", async () => {
  const script = voiceScript("ensha/aula-voice.avw", {});
  expect(script).not.toContain("language===");
  const url = await fetchedUrl(script, { ...BASE, voicePt: "https://pt.example/voice/", language: "pt-BR" });
  expect(url).toBe("https://en.example/voice/ensha/aula-voice.avw");
});

test("a page that plays no video downloads only when the app asks, one time", async () => {
  const { aulaVoice, fetched } = run(SCRIPT, { ...BASE, language: "en" }, []);
  await settled();
  expect(fetched).toEqual([]);
  const first = aulaVoice();
  expect(aulaVoice()).toBe(first);
  await first;
  expect(fetched).toEqual(["https://en.example/voice/ensha/aula-voice.avw"]);
});
