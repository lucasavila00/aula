import { PAGE_DATA_ID } from "aula-engine";
import { expect, test } from "vitest";

import { hostRecommended, hostVoices, pageData } from "../src/page-data.ts";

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
  JSON.stringify({ list: "site-ab.json", weights, language, voices: ["aula/aula"] });

test("a relative weights URL resolves against the site root of the page, and an absolute one stays", () => {
  expect(pageData(page("https://example.org/site/", data(WEIGHTS, "en")))).toEqual({
    list: "site-ab.json",
    weights: weightsAt("https://example.org/site/aula-assets/0123/aula-voice.avw"),
    language: "en",
    voices: ["aula/aula"],
  });
  const absolute = "https://voice.example.com/0123/aula-voice.avw";
  expect(pageData(page("https://example.org/site/", data(weightsAt(absolute), "es"))).weights.url).toBe(absolute);
});

test("the weights URL is absolute: a later move of the page to the URL of a video does not change it", () => {
  const document = page("https://example.org/site/", data(WEIGHTS, "en"));
  const read = pageData(document);
  // A click on a video puts its URL in the history: the base of a page with no `<base>` is that URL.
  document.baseURI = "https://example.org/site/voice-phonon/";
  expect(read.weights.url).toBe("https://example.org/site/aula-assets/0123/aula-voice.avw");
  // A page that opens at the URL of a video has a `<base href>` at the site root: the same data.
  expect(pageData(page("https://example.org/site/", JSON.stringify(read)))).toEqual(read);
});

test("a page with no data element is an error", () => {
  expect(() => pageData(page("https://example.org/", null))).toThrow(`the page has no element #${PAGE_DATA_ID}`);
});

test("the data is parsed with `Parsers.PageData`: a missing or wrong-typed field is one error of its failures", () => {
  const at = "https://example.org/";
  expect(() => pageData(page(at, JSON.stringify({ weights: WEIGHTS, language: "en", voices: [] })))).toThrow(
    `the page's data (#${PAGE_DATA_ID}): (list) expected string, received: undefined`,
  );
  expect(() => pageData(page(at, data(3, "en")))).toThrow(
    `the page's data (#${PAGE_DATA_ID}): (weights) expected object, received: 3`,
  );
  // The language of the repository is required declared data: null does not parse.
  expect(() => pageData(page(at, data(WEIGHTS, null)))).toThrow(
    `the page's data (#${PAGE_DATA_ID}): (language) expected one of`,
  );
  expect(() => pageData(page(at, "[]"))).toThrow(
    `the page's data (#${PAGE_DATA_ID}): expected object, received: Array`,
  );
});

test("hostVoices reads the aula-voice meta elements, trimming and ignoring empty ones", () => {
  const metas = [
    { getAttribute: (name: string) => (name === "content" ? " cloud/voice " : null) },
    { getAttribute: () => null },
    { getAttribute: (name: string) => (name === "content" ? "  " : null) },
    { getAttribute: (name: string) => (name === "content" ? "phonon/zoey" : null) },
  ];
  const document = {
    querySelectorAll: (selector: string) => (selector === 'meta[name="aula-voice"]' ? metas : []),
  };
  expect(hostVoices(document)).toEqual(["cloud/voice", "phonon/zoey"]);
});

/** A page whose `aula-recommended-voice` meta element has the content `content`. */
const recommending = (content: string | null | undefined) => ({
  querySelectorAll: (selector: string) =>
    selector === 'meta[name="aula-recommended-voice"]' ? [{ getAttribute: () => content }] : [],
});

test("hostRecommended reads the aula-recommended-voice meta element; with none, or an empty one, it is null", () => {
  expect(hostRecommended(recommending(" cloud/voice "))).toBe("cloud/voice");
  expect(hostRecommended(recommending(" "))).toBeNull();
  expect(hostRecommended({ querySelectorAll: () => [] })).toBeNull();
});
