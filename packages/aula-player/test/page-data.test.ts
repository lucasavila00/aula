import { PAGE_DATA_ID } from "aula-engine";
import { expect, test } from "vitest";

import { pageData, putPageData } from "../src/page-data.ts";

/** A page at `baseURI` whose data element has the text `text` (null: the page has no such element). */
const page = (baseURI: string, text: string | null | undefined) => {
  const document = {
    baseURI,
    getElementById: (id: string) => (id === PAGE_DATA_ID && text != null ? { textContent: text } : null),
  };
  return document;
};

/** The weight file of the page's data at `url`. */
const weightsAt = (url: string) => ({
  url,
  host: "https://voice.example.com/",
  name: "aula-voice.avw",
  bytes: 3,
  sha256: "0123",
});

const WEIGHTS = weightsAt("aula-assets/0123/aula-voice.avw");

/** The data of a page in `language`, with the weight file `weights`. */
const data = (weights: unknown, language: unknown) =>
  JSON.stringify({
    list: "site-ab.json",
    language,
    live: { weights, voices: ["aula/george"] },
    host: { kind: "static", version: "ab" },
  });

test("a relative weights URL resolves against the site root of the page, and an absolute one stays", () => {
  expect(pageData(page("https://example.org/site/", data(WEIGHTS, "en")))).toEqual({
    list: "site-ab.json",
    language: "en",
    live: { weights: weightsAt("https://example.org/site/aula-assets/0123/aula-voice.avw"), voices: ["aula/george"] },
    host: { kind: "static", version: "ab" },
  });
  const absolute = "https://voice.example.com/0123/aula-voice.avw";
  expect(pageData(page("https://example.org/site/", data(weightsAt(absolute), "es"))).live?.weights.url).toBe(absolute);
});

test("the weights URL is absolute: a later move of the page to the URL of a video does not change it", () => {
  const document = page("https://example.org/site/", data(WEIGHTS, "en"));
  const read = pageData(document);
  // A click on a video puts its URL in the history: the base of a page with no `<base>` is that URL.
  document.baseURI = "https://example.org/site/voice-phonon/";
  expect(read.live?.weights.url).toBe("https://example.org/site/aula-assets/0123/aula-voice.avw");
  // A page that opens at the URL of a video has a `<base href>` at the site root: the same data.
  expect(pageData(page("https://example.org/site/", JSON.stringify(read)))).toEqual(read);
});

test("a page with no data element is an error", () => {
  expect(() => pageData(page("https://example.org/", null))).toThrow(`the page has no element #${PAGE_DATA_ID}`);
});

test("the data is parsed with `Parsers.PageData`: a missing or wrong-typed field is one error of its failures", () => {
  const at = "https://example.org/";
  expect(() => pageData(page(at, JSON.stringify({ language: "en", host: { kind: "static", version: "ab" } })))).toThrow(
    `the page's data (#${PAGE_DATA_ID}): (list) expected string, received: undefined`,
  );
  expect(() => pageData(page(at, data(3, "en")))).toThrow(
    `the page's data (#${PAGE_DATA_ID}): (live.weights) expected object, received: 3`,
  );
  // The language of the repository is required declared data: null does not parse.
  expect(() => pageData(page(at, data(WEIGHTS, null)))).toThrow(
    `the page's data (#${PAGE_DATA_ID}): (language) expected one of`,
  );
  expect(() => pageData(page(at, "[]"))).toThrow(
    `the page's data (#${PAGE_DATA_ID}): expected object, received: Array`,
  );
});

test("the page data names the program that serves the site", () => {
  const at = "https://example.org/site/";
  const built = { list: "site-ab.json", language: "en" };
  const hosts = [
    { kind: "static", version: "ab" },
    { kind: "cloud", data: "aula-host.json", video: "intro" },
  ];
  for (const host of hosts) expect(pageData(page(at, JSON.stringify({ ...built, host }))).host).toEqual(host);
  expect(() => pageData(page(at, JSON.stringify({ ...built, host: { kind: "static" } })))).toThrow("(host.version)");
});

/** The page of a host: its data element is empty, and its root element has the language `en`. */
const emptyPage = () => {
  const element = { textContent: "" };
  return {
    baseURI: "https://videos.example/aula-npm/1.9.0/",
    documentElement: { lang: "en" },
    getElementById: (id: string) => (id === PAGE_DATA_ID ? element : null),
  };
};

test("the data of the page of a host goes in the page, with its language", () => {
  const document = emptyPage();
  const host = { kind: "cloud", data: "aula-host.json", video: "intro" };
  const text = JSON.stringify({ list: "intro/site-ab.json", language: "es", host });
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the parts of a document that the function uses
  const read = putPageData(document as unknown as Document, text);
  expect(read).toEqual({ list: "intro/site-ab.json", language: "es", host });
  expect(document.documentElement.lang).toBe("es");
  expect(document.getElementById(PAGE_DATA_ID)?.textContent).toBe(text);
});

test("the page of a host refuses the data of a page whose browser speaks, and that of a static host", () => {
  const host = { kind: "cloud", data: "aula-host.json", video: "intro" };
  const live = { weights: WEIGHTS, voices: ["aula/george"] };
  for (const other of [data(WEIGHTS, "en"), JSON.stringify({ list: "site-ab.json", language: "en", live, host })])
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the parts of a document that the function uses
    expect(() => putPageData(emptyPage() as unknown as Document, other)).toThrow(
      "the data of the page is not of a page of a host",
    );
});
