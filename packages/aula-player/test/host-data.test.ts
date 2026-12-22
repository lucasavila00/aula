// The host data and the lite start data of contract 1 (src/host-data.ts): the player reads the cues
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
    narrators: [{ id: "cloud-aura2/pandora", name: "Pandora", description: "Host" }],
    videos: { "two-columns": { narrator: "cloud-aura2/pandora", preNarrators: ["cloud-aura2/pandora"] } },
    cueFolder: "aula-cue/",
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
    narration: { ...HOST.narration, cueFolder: "https://media.example/s/abc/aula-cue/" },
  });
  expect(host.asked).toEqual(["https://media.example/s/abc/aula-host.json"]);
});

test("a page with no host data reads none", async () => {
  const host = serving("");
  expect(await pageHost(host.download, null, ROOT)).toBeNull();
  expect(host.asked).toEqual([]);
});

test("a host of another contract, or data that is not of the type, is refused with one line", async () => {
  await expect(
    pageHost(serving(JSON.stringify({ ...HOST, contract: 2 })).download, "aula-host.json", ROOT),
  ).rejects.toThrow(
    "aula-cloud follows contract 2: the player of this video follows contract 1: build the video again",
  );
  const bad = pageHost(serving(JSON.stringify({ contract: 1, cdn: "/aula-cdn/" })).download, "aula-host.json", ROOT);
  await expect(bad).rejects.toThrow(/^the host data \(aula-host\.json\) is not of contract 1: [^\n]+$/);
  await expect(pageHost(serving("not json").download, "aula-host.json", ROOT)).rejects.toThrow(
    /^the host data \(aula-host\.json\) is not of contract 1: /,
  );
});

/** A lite page with the `aula-lite` element `text` (none: null). */
const litePage = (text: string | null | undefined) => ({
  getElementById: (id: string) => (id === "aula-lite" && text != null ? { textContent: text } : null),
});

test("the lite player reads its site, its video and its page from the aula-lite element", () => {
  const start = { contract: 1, site: "https://media.example/card/t/s/abc/", video: "first-week", page: "first-week/" };
  expect(liteStart(litePage(JSON.stringify(start)))).toEqual(start);
  expect(() => liteStart(litePage(null))).toThrow("the lite page has no element #aula-lite");
  expect(() => liteStart(litePage(JSON.stringify({ ...start, contract: 2 })))).toThrow(
    "aula-cloud follows contract 2: the player of this video follows contract 1: build the video again",
  );
  expect(() => liteStart(litePage(JSON.stringify({ contract: 1, site: "x" })))).toThrow(
    /^the lite start data \(aula-lite\) is not of contract 1: /,
  );
});

test("the lite player offers only this video's prepared voices and the full player adds live voices once", () => {
  const george = { id: "aula/george", name: "George from the host", description: "Prepared" };
  const host = {
    ...HOST,
    narration: {
      ...HOST.narration,
      narrators: [...HOST.narration.narrators, george],
      videos: {
        ...HOST.narration.videos,
        intro: { narrator: george.id, preNarrators: [george.id, george.id] },
      },
    },
  };
  expect(offeredNarrators(host, "intro", [])).toEqual({ initial: george.id, pre: [george], voices: [george.id] });
  expect(offeredNarrators(host, "intro", [george.id, "phonon/maeve"])).toEqual({
    initial: george.id,
    pre: [george],
    voices: [george.id, "phonon/maeve"],
  });
  expect(offeredNarrators(host, "two-columns", []).voices).toEqual(["cloud-aura2/pandora"]);
});

test("a missing initial or unknown prepared narrator fails without a substitute", () => {
  const narration = { ...HOST.narration, narrators: [] };
  expect(() => offeredNarrators(HOST, "missing", ["aula/george"])).toThrow("no initial pre-narrator");
  expect(() => offeredNarrators({ ...HOST, narration }, "two-columns", ["aula/george"])).toThrow(
    "no narrator cloud-aura2/pandora",
  );
});
