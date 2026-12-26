// The host data and the lite start data of the contract (src/host-data.ts): the player reads the voices of
// each video from `aula-host.json`, data of another type is refused with one
// line, and the lite player reads the `aula-lite` element, with no `<meta>` and no `<base>`.

import { expect, test } from "vitest";

import { fullStart, liteStart, offeredNarrators, pageHost } from "../src/host-data.ts";

const ROOT = new URL("https://videos.example/s/abc/");

/** The files of a video. */
const FILES = { thumbnail: { scene: { name: "a0", bytes: 1 }, pictures: [] }, times: { "phonon/zoey": "a1" } };

const HOST = {
  app: "https://videos.example",
  saved: {
    videos: {
      "two-columns": { narrator: "phonon/zoey", voices: ["phonon/zoey"], ...FILES },
    },
    mixFolder: "aula-mix/",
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

test("the host data gives the app and the folder of the saved files, each URL absolute from aula-host.json", async () => {
  const host = serving(JSON.stringify(HOST));
  expect(await pageHost(host.download, "aula-host.json", ROOT)).toEqual({
    app: "https://videos.example",
    saved: { ...HOST.saved, mixFolder: "https://videos.example/s/abc/aula-mix/" },
  });
  expect(host.asked).toEqual(["https://videos.example/s/abc/aula-host.json"]);
});

test("data that is not of the type is refused with one line", async () => {
  const bad = pageHost(serving(JSON.stringify({ app: "https://videos.example" })).download, "aula-host.json", ROOT);
  await expect(bad).rejects.toThrow(/^the host data \(aula-host\.json\) is not of the contract: [^\n]+$/);
  await expect(pageHost(serving("not json").download, "aula-host.json", ROOT)).rejects.toThrow(
    /^the host data \(aula-host\.json\) is not of the contract: /,
  );
});

/** A page with the element `element` of the text `text` (none: null). */
const pageWith = (element: string, text: string | null | undefined) => ({
  getElementById: (id: string) => (id === element && text != null ? { textContent: text } : null),
});

test("the lite player reads its site, its video and its page from the aula-lite element", () => {
  const start = {
    site: "https://videos.example/card/t/s/abc/",
    video: "first-week",
    page: "first-week/page-01234567.json",
    comment: true,
    fills: false,
  };
  expect(liteStart(pageWith("aula-lite", JSON.stringify(start)))).toEqual(start);
  expect(() => liteStart(pageWith("aula-lite", null))).toThrow("the lite page has no element #aula-lite");
  expect(() => liteStart(pageWith("aula-lite", JSON.stringify({ site: "x" })))).toThrow(
    /^the lite start data \(aula-lite\) is not of the contract: /,
  );
});

test("the full player reads its site and the data of its page from the aula-full element: a static page has none", () => {
  const start = { site: "https://videos.example/s/abc/", page: "first-week/page-01234567.json" };
  expect(fullStart(pageWith("aula-full", JSON.stringify(start)))).toEqual(start);
  expect(fullStart(pageWith("aula-full", null))).toBeNull();
  expect(() => fullStart(pageWith("aula-full", "{}"))).toThrow(
    /^the start data of the full player \(aula-full\) is not of the contract: /,
  );
});

test("a video with one voice offers only that voice; with two, only these, each one time", () => {
  const george = "aula/george";
  const saved = {
    ...HOST.saved,
    videos: {
      intro: { narrator: george, voices: [george, george], ...FILES },
      "two-columns": { narrator: "phonon/zoey", voices: ["phonon/zoey", george], ...FILES },
    },
  };
  expect(offeredNarrators(saved, "intro")).toEqual({ initial: george, voices: [george] });
  expect(offeredNarrators(saved, "two-columns")).toEqual({
    initial: "phonon/zoey",
    voices: ["phonon/zoey", george],
  });
});

test("a video with no initial narrator fails without a substitute", () => {
  expect(() => offeredNarrators(HOST.saved, "missing")).toThrow("no initial voice");
});
