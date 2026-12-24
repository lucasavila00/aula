// The host data and the lite start data of the contract (src/host-data.ts): the player reads the cues
// and the CDN files from `aula-host.json`, another contract or another type is refused with one
// line, and the lite player reads the `aula-lite` element, with no `<meta>` and no `<base>`.

import { expect, test } from "vitest";

import { liteStart, offeredNarrators, pageHost } from "../src/host-data.ts";

const ROOT = new URL("https://media.example/s/abc/");

const HOST = {
  contract: 1,
  app: "https://videos.example",
  cdn: "/aula-cdn/",
  narration: {
    videos: { "two-columns": { narrator: "phonon/zoey", preNarrators: ["phonon/zoey"] } },
    speechFolder: "aula-speech/",
  },
};

/** A host that serves `body` at each URL, and the URLs asked. */
function serving(body: string) {
  const asked: string[] = [];
  return {
    asked,
    download: async (url: URL): Promise<string> => {
      asked.push(url.href);
      return body;
    },
  };
}

test("the host data gives the CDN files and the cues, each URL absolute from aula-host.json", async () => {
  const host = serving(JSON.stringify(HOST));
  expect(await pageHost(host.download, "aula-host.json", ROOT)).toEqual({
    app: "https://videos.example",
    cdn: "https://media.example/aula-cdn/",
    narration: { ...HOST.narration, speechFolder: "https://media.example/s/abc/aula-speech/" },
  });
  expect(host.asked).toEqual(["https://media.example/s/abc/aula-host.json"]);
});

test("a host of another contract, or data that is not of the type, is refused with one line", async () => {
  await expect(
    pageHost(serving(JSON.stringify({ ...HOST, contract: 2 })).download, "aula-host.json", ROOT),
  ).rejects.toThrow(
    "aula-cloud follows contract 2: the player of this video follows contract 1: build the video again",
  );
  const bad = pageHost(serving(JSON.stringify({ contract: 1, cdn: "/aula-cdn/" })).download, "aula-host.json", ROOT);
  await expect(bad).rejects.toThrow(/^the host data \(aula-host\.json\) is not of the contract: [^\n]+$/);
  await expect(pageHost(serving("not json").download, "aula-host.json", ROOT)).rejects.toThrow(
    /^the host data \(aula-host\.json\) is not of the contract: /,
  );
});

/** A lite page with the `aula-lite` element `text` (none: null). */
const litePage = (text: string | null | undefined) => ({
  getElementById: (id: string) => (id === "aula-lite" && text != null ? { textContent: text } : null),
});

test("the lite player reads its site, its video and its page from the aula-lite element", () => {
  const start = {
    contract: 1,
    site: "https://media.example/card/t/s/abc/",
    video: "first-week",
    page: "first-week/",
    comment: true,
  };
  expect(liteStart(litePage(JSON.stringify(start)))).toEqual(start);
  expect(() => liteStart(litePage(null))).toThrow("the lite page has no element #aula-lite");
  expect(() => liteStart(litePage(JSON.stringify({ ...start, contract: 2 })))).toThrow(
    "aula-cloud follows contract 2: the player of this video follows contract 1: build the video again",
  );
  expect(() => liteStart(litePage(JSON.stringify({ contract: 1, site: "x" })))).toThrow(
    /^the lite start data \(aula-lite\) is not of the contract: /,
  );
});

test("a video with one pre-narrator offers only that voice; with two, the live voices of the page come after them, each one time", () => {
  const george = "aula/george";
  const host = {
    ...HOST,
    narration: {
      ...HOST.narration,
      videos: {
        intro: { narrator: george, preNarrators: [george, george] },
        "two-columns": { narrator: "phonon/zoey", preNarrators: ["phonon/zoey", george] },
      },
    },
  };
  const live = [george, "phonon/maeve"];
  expect(offeredNarrators(host, "intro", live)).toEqual({ initial: george, prepared: [george], voices: [george] });
  const prepared = ["phonon/zoey", george];
  expect(offeredNarrators(host, "two-columns", live)).toEqual({
    initial: "phonon/zoey",
    prepared,
    voices: [...prepared, "phonon/maeve"],
  });
  // The player lite has no live voice.
  expect(offeredNarrators(host, "two-columns", []).voices).toEqual(prepared);
});

test("a video with no initial narrator fails without a substitute", () => {
  expect(() => offeredNarrators(HOST, "missing", ["aula/george"])).toThrow("no initial pre-narrator");
});
