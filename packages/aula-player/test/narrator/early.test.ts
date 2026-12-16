// The early download script (`voiceScript`): the page's declared language picks the weight file
// by lookup in the embedded rows, with the default file as the fallback for every other tag —
// no branch on a tag in the generated code. Run in a plain sandbox (node:vm, as in
// dev-scripts/redraw-heap.test.ts) with a fake window, document and fetch: no mocks, the fakes
// are the plain capabilities the script reads.
import { runInNewContext } from "node:vm";

import { expect, test } from "vitest";

import { HOSTS_ID } from "aula-voice";

import { voiceScript } from "../../src/narrator/early.ts";

const BY_LANGUAGE = {
  "pt-BR": { path: "ptsha/aula-voice.avw", hostKey: "voicePt" },
  es: { path: "essha/aula-voice.avw", hostKey: "voiceEs" },
};
const SCRIPT = voiceScript("ensha/aula-voice.avw", BY_LANGUAGE);

/** The fake page of a run: an isolated window (so the download starts at once) and the request. */
interface FakeWindow {
  crossOriginIsolated: boolean;
  navigator: Record<string, never>;
  aulaVoice?: Promise<unknown> | null | undefined;
}

/** Runs `script` against a page whose hosts element declares `hosts`: the URL it fetches. */
async function fetchedUrl(script: string, hosts: Record<string, unknown>): Promise<string> {
  const fetched: string[] = [];
  const window: FakeWindow = { crossOriginIsolated: true, navigator: {} };
  const sandbox = {
    window,
    document: {
      baseURI: "https://site.example/any/page/",
      getElementById: (id: string): { textContent: string } | null | undefined =>
        id === HOSTS_ID ? { textContent: JSON.stringify(hosts) } : null,
    },
    fetch: (url: string): Promise<{ ok: boolean }> => {
      fetched.push(url);
      return Promise.resolve({ ok: true });
    },
    URL,
  };
  runInNewContext(script, sandbox, { filename: "voice-script.js" });
  // The isolated page downloads at once: the request is the page's `window.aulaVoice`.
  await window.aulaVoice;
  expect(fetched).toHaveLength(1);
  return fetched[0]!;
}

const BASE = { voice: "https://en.example/voice/", music: "m/", phonon: "p/", tagger: { "pt-BR": "t/", es: "t/" } };

test("the generated script embeds the rows as data and branches on no tag", () => {
  expect(SCRIPT).toContain('"pt-BR":{"path":"ptsha/aula-voice.avw","hostKey":"voicePt"}');
  expect(SCRIPT).not.toContain("language===");
  expect(SCRIPT).not.toContain("language ===");
  // The fallback row is in the script as data too.
  expect(SCRIPT).toContain('{hostKey:"voice",path:"ensha/aula-voice.avw"}');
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
