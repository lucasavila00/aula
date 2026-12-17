import { PAGE_DATA_ID } from "aula-site";
import { expect, test } from "vitest";

import { pageData } from "../src/page-data.ts";

/** A page at `baseURI` whose data element has the text `text` (null: the page has no such element). */
const page = (baseURI: string, text: string | null | undefined) => {
  const document = {
    baseURI,
    getElementById: (id: string) => (id === PAGE_DATA_ID && text != null ? { textContent: text } : null),
  };
  return document;
};

const WEIGHTS = "aula-assets/0123/aula-voice.avw";

test("a relative weights URL resolves against the site root of the page, and an absolute one stays", () => {
  expect(
    pageData(
      page("https://example.org/site/", JSON.stringify({ bundle: "bundle-ab.json", weights: WEIGHTS, language: "en" })),
    ),
  ).toEqual({
    bundle: "bundle-ab.json",
    weights: "https://example.org/site/aula-assets/0123/aula-voice.avw",
    language: "en",
  });
  const absolute = "https://voice.example.com/0123/aula-voice.avw";
  expect(
    pageData(
      page(
        "https://example.org/site/",
        JSON.stringify({ bundle: "bundle-ab.json", weights: absolute, language: "es" }),
      ),
    ).weights,
  ).toBe(absolute);
});

test("the weights URL is absolute: a later move of the page to the URL of a video does not change it", () => {
  const document = page(
    "https://example.org/site/",
    JSON.stringify({ bundle: "bundle-ab.json", weights: WEIGHTS, language: "en" }),
  );
  const data = pageData(document);
  // A click on a video puts its URL in the history: the base of a page with no `<base>` is that URL.
  document.baseURI = "https://example.org/site/voice-phonon/";
  expect(data.weights).toBe("https://example.org/site/aula-assets/0123/aula-voice.avw");
  // A page that opens at the URL of a video has a `<base href>` at the site root: the same data.
  expect(pageData(page("https://example.org/site/", JSON.stringify(data)))).toEqual(data);
});

test("a page with no data element is an error", () => {
  expect(() => pageData(page("https://example.org/", null))).toThrow(`the page has no element #${PAGE_DATA_ID}`);
});

test("the data is parsed with `Parsers.PageData`: a missing or wrong-typed field is one error of its failures", () => {
  const at = "https://example.org/";
  expect(() => pageData(page(at, JSON.stringify({ weights: WEIGHTS, language: "en" })))).toThrow(
    `the page's data (#${PAGE_DATA_ID}): (bundle) expected string, received: undefined`,
  );
  expect(() => pageData(page(at, JSON.stringify({ bundle: "b.json", weights: 3, language: "en" })))).toThrow(
    `the page's data (#${PAGE_DATA_ID}): (weights) expected string, received: 3`,
  );
  // The language of the root is required declared data: null does not parse.
  expect(() => pageData(page(at, JSON.stringify({ bundle: "b.json", weights: WEIGHTS, language: null })))).toThrow(
    `the page's data (#${PAGE_DATA_ID}): (language) expected one of "en", "es", "pt-BR"..., received: null`,
  );
  expect(() => pageData(page(at, "[]"))).toThrow(
    `the page's data (#${PAGE_DATA_ID}): expected object, received: Array`,
  );
});

test("absent or null `voices` stay absent; present voices pass through", () => {
  const at = "https://example.org/site/";
  const base = { bundle: "b.json", weights: WEIGHTS, language: "pt-BR" };
  expect("voices" in pageData(page(at, JSON.stringify(base)))).toBe(false);
  expect("voices" in pageData(page(at, JSON.stringify({ ...base, voices: null })))).toBe(false);
  expect(pageData(page(at, JSON.stringify({ ...base, voices: ["aula/aula"] }))).voices).toEqual(["aula/aula"]);
});
