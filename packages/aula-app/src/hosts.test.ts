import { HOSTS_ID, SITE_ASSETS } from "@beff/aula-narration";
import { expect, test } from "vitest";

import { pageHosts } from "./hosts.ts";

/** A page at `baseURI` whose hosts element has the text `text` (null: the page has no such element). */
const page = (baseURI: string, text: string | null) => {
  const document = {
    baseURI,
    getElementById: (id: string) => (id === HOSTS_ID && text !== null ? { textContent: text } : null),
  };
  return document;
};

test("a relative host resolves against the site root of the page, and an absolute host stays", () => {
  const hosts = pageHosts(
    page(
      "https://example.org/site/",
      JSON.stringify({ voice: SITE_ASSETS, music: "https://music.example.com/stems/", phonon: SITE_ASSETS }),
    ),
  );
  expect(hosts).toEqual({
    voice: "https://example.org/site/aula-assets/",
    music: "https://music.example.com/stems/",
    phonon: "https://example.org/site/aula-assets/",
  });
});

test("the hosts are absolute URLs: a later move of the page to the URL of a video does not change them", () => {
  const document = page(
    "https://example.org/site/",
    JSON.stringify({ voice: SITE_ASSETS, music: SITE_ASSETS, phonon: SITE_ASSETS }),
  );
  const hosts = pageHosts(document);
  // A click on a video puts its URL in the history: the base of a page with no `<base>` is that URL.
  document.baseURI = "https://example.org/site/voice-phonon/";
  expect(hosts.phonon).toBe("https://example.org/site/aula-assets/");
  // A page that opens at the URL of a video has a `<base href>` at the site root: the same hosts.
  expect(pageHosts(page("https://example.org/site/", JSON.stringify(hosts)))).toEqual(hosts);
});

test("a page with no hosts element, or with no host of a family, is an error", () => {
  expect(() => pageHosts(page("https://example.org/", null))).toThrow(`the page has no element #${HOSTS_ID}`);
  expect(() => pageHosts(page("https://example.org/", JSON.stringify({ voice: "a/", music: "b/" })))).toThrow(
    "the page has no host of phonon",
  );
});
