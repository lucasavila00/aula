// The host data and the lite start data of the contract (src/host-data.ts): the player reads the voices of
// each video from `aula-host.json`, data of another type is refused with one
// line, and the lite player reads the `aula-lite` element, with no `<meta>` and no `<base>`.

import { expect, test } from "vitest";

import { liteStart, offeredNarrators, pageHost } from "../src/host-data.ts";

const ROOT = new URL("https://media.example/s/abc/");

/** The files of a video. */
const MIX = { thumbnail: { scene: { name: "a0", bytes: 1 }, pictures: [] }, times: { "phonon/zoey": "a1" } };

const HOST = {
  app: "https://videos.example",
  prebuilt: {
    videos: {
      "two-columns": { narrator: "phonon/zoey", prebuiltVoices: ["phonon/zoey"], mix: MIX },
    },
    mixFolder: "aula-mix/",
  },
  comment: false,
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

test("the host data gives the app and the folder of the final sounds, each URL absolute from aula-host.json", async () => {
  const host = serving(JSON.stringify(HOST));
  expect(await pageHost(host.download, "aula-host.json", ROOT)).toEqual({
    app: "https://videos.example",
    prebuilt: { ...HOST.prebuilt, mixFolder: "https://media.example/s/abc/aula-mix/" },
    comment: false,
  });
  expect(host.asked).toEqual(["https://media.example/s/abc/aula-host.json"]);
});

test("data that is not of the type is refused with one line", async () => {
  const bad = pageHost(serving(JSON.stringify({ app: "https://videos.example" })).download, "aula-host.json", ROOT);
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
    site: "https://media.example/card/t/s/abc/",
    video: "first-week",
    page: "first-week/",
    comment: true,
    fills: false,
  };
  expect(liteStart(litePage(JSON.stringify(start)))).toEqual(start);
  expect(() => liteStart(litePage(null))).toThrow("the lite page has no element #aula-lite");
  expect(() => liteStart(litePage(JSON.stringify({ site: "x" })))).toThrow(
    /^the lite start data \(aula-lite\) is not of the contract: /,
  );
});

test("a video with one prebuilt voice offers only that voice; with two, only these, each one time", () => {
  const george = "aula/george";
  const prebuilt = {
    ...HOST.prebuilt,
    videos: {
      intro: { narrator: george, prebuiltVoices: [george, george], mix: MIX },
      "two-columns": { narrator: "phonon/zoey", prebuiltVoices: ["phonon/zoey", george], mix: MIX },
    },
  };
  expect(offeredNarrators(prebuilt, "intro")).toEqual({ initial: george, prebuilt: [george] });
  expect(offeredNarrators(prebuilt, "two-columns")).toEqual({
    initial: "phonon/zoey",
    prebuilt: ["phonon/zoey", george],
  });
});

test("a video with no initial narrator fails without a substitute", () => {
  expect(() => offeredNarrators(HOST.prebuilt, "missing")).toThrow("no initial prebuilt voice");
});
