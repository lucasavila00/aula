// The start of a page (src/page-start.ts): the same form from the element `aula-start` of a host and from the data of a page
// of a static site.

import { expect, test } from "vitest";

import type { Start } from "aula-contract";

import { hostedPage, hostedRoot, hostStart, staticPage, videoOf } from "../src/page-start.ts";

const VIDEO = {
  localId: "first-week",
  title: "The first week",
  language: "pt-BR" as const,
  narrator: "aula/dora-pt",
  voices: [
    { id: "aula/dora-pt", name: "Dora", locale: "pt-BR", gender: "female" as const, description: "", version: "1" },
  ],
  thumbnail: { scene: { name: "a0", bytes: 1 }, pictures: [] },
  times: { "aula/dora-pt": "a1" },
};

const FILES = "https://videos.example/s/abc/first-week/";

const START: Start = {
  app: "https://videos.example",
  language: "es",
  files: FILES,
  player: VIDEO,
};

/** A page whose element `aula-start` has the text `text` (none: null). */
const pageWith = (text: string | null | undefined) => ({
  getElementById: (id: string) => (id === "aula-start" && text != null ? { textContent: text } : null),
});

test("the page of a host has its start in the element aula-start, and a page of a static site has none", () => {
  const lite = { ...START, takes: "issue", fills: true };
  expect(hostStart(pageWith(JSON.stringify(lite)))).toEqual(lite);
  expect(hostStart(pageWith(null))).toBeNull();
});

test("a start that is not of the type is refused with one line", () => {
  for (const text of ["not json", JSON.stringify({ app: "https://videos.example" })])
    expect(() => hostStart(pageWith(text))).toThrow(
      /^the start of the player \(aula-start\) is not of the contract: [^\n]+$/,
    );
});

test("both hosts give a start of one form: the page of a host has one video, a static page has those of the site", () => {
  const hosted = hostedPage(START);
  expect(hosted).toEqual({
    language: "es",
    root: null,
    videos: new Map([["first-week", { files: FILES, player: VIDEO }]]),
    live: null,
  });
  const data = { list: "site-ab.json", language: "pt-BR" as const, version: "ab", files: "aula-mix/" };
  const page = { baseURI: "https://videos.example/site/index.html" };
  expect(staticPage({ ...data, videos: { "first-week": VIDEO } }, page)).toEqual({
    ...hosted,
    language: "pt-BR",
    videos: new Map([["first-week", { files: "https://videos.example/site/aula-mix/", player: VIDEO }]]),
    root: "https://videos.example/site/",
    live: undefined,
  });
  expect(videoOf(hosted, "first-week")).toEqual({ files: FILES, player: VIDEO });
  expect(() => videoOf(hosted, "missing")).toThrow("the page has no video missing");
});

test("the root of the page of a host is before the folder of its video, for each view", () => {
  for (const view of ["", "article/", "slides/"]) {
    expect(hostedRoot(`/s/abc/first-week/${view}`, "first-week")).toBe("/s/abc/");
    expect(hostedRoot(`/v/key/abc/article/${view}`, "article")).toBe("/v/key/abc/");
    expect(hostedRoot(`/s/abc/a%20b/${view}index.html`, "a b")).toBe("/s/abc/");
  }
  expect(() => hostedRoot("/s/abc/", "first-week")).toThrow("is not of the video first-week");
});
