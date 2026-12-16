import { HOSTS_ID, SITE_ASSETS } from "aula-voice";
import { expect, test } from "vitest";

import { pageHosts } from "../src/hosts.ts";

/** A page at `baseURI` whose hosts element has the text `text` (null: the page has no such element). */
const page = (baseURI: string, text: string | null | undefined) => {
  const document = {
    baseURI,
    getElementById: (id: string) => (id === HOSTS_ID && text != null ? { textContent: text } : null),
  };
  return document;
};

test("a relative host resolves against the site root of the page, and an absolute host stays", () => {
  const hosts = pageHosts(
    page(
      "https://example.org/site/",
      JSON.stringify({
        voice: SITE_ASSETS,
        music: "https://music.example.com/stems/",
        phonon: SITE_ASSETS,
        tagger: { "pt-BR": SITE_ASSETS, es: SITE_ASSETS },
        language: "en",
      }),
    ),
  );
  expect(hosts).toEqual({
    voice: "https://example.org/site/aula-assets/",
    music: "https://music.example.com/stems/",
    phonon: "https://example.org/site/aula-assets/",
    tagger: { "pt-BR": "https://example.org/site/aula-assets/", es: "https://example.org/site/aula-assets/" },
    language: "en",
  });
});

test("the hosts are absolute URLs: a later move of the page to the URL of a video does not change them", () => {
  const document = page(
    "https://example.org/site/",
    JSON.stringify({
      voice: SITE_ASSETS,
      music: SITE_ASSETS,
      phonon: SITE_ASSETS,
      tagger: { "pt-BR": SITE_ASSETS, es: SITE_ASSETS },
      language: "en",
    }),
  );
  const hosts = pageHosts(document);
  // A click on a video puts its URL in the history: the base of a page with no `<base>` is that URL.
  document.baseURI = "https://example.org/site/voice-phonon/";
  expect(hosts.phonon).toBe("https://example.org/site/aula-assets/");
  // A page that opens at the URL of a video has a `<base href>` at the site root: the same hosts.
  expect(pageHosts(page("https://example.org/site/", JSON.stringify(hosts)))).toEqual(hosts);
});

test("a page with no hosts element is an error", () => {
  expect(() => pageHosts(page("https://example.org/", null))).toThrow(`the page has no element #${HOSTS_ID}`);
});

test("the hosts are parsed with `Parsers.Hosts`: a missing, wrong-typed or wrong-typed optional family is one error of its failures", () => {
  const at = "https://example.org/";
  // A required family missing (the message was "the page has no host of phonon").
  expect(() =>
    pageHosts(
      page(at, JSON.stringify({ voice: "a/", music: "b/", tagger: { "pt-BR": "t/", es: "t/" }, language: "en" })),
    ),
  ).toThrow(`the page's hosts (#${HOSTS_ID}): (phonon) expected string, received: undefined`);
  // A required family of the wrong type.
  expect(() =>
    pageHosts(
      page(
        at,
        JSON.stringify({ voice: 3, music: "b/", phonon: "c/", tagger: { "pt-BR": "t/", es: "t/" }, language: "en" }),
      ),
    ),
  ).toThrow(`the page's hosts (#${HOSTS_ID}): (voice) expected string, received: 3`);
  // The optional families, wrong-typed: an error, not a silent omission (= English / no pt-BR host).
  expect(() =>
    pageHosts(
      page(
        at,
        JSON.stringify({
          voice: "a/",
          voicePt: 5,
          music: "b/",
          phonon: "c/",
          tagger: { "pt-BR": "t/", es: "t/" },
          language: "en",
        }),
      ),
    ),
  ).toThrow(
    `the page's hosts (#${HOSTS_ID}): (voicePt) Failed to decode one of (expected nullish value | expected string), received: 5`,
  );
  expect(() =>
    pageHosts(
      page(
        at,
        JSON.stringify({ voice: "a/", music: "b/", phonon: "c/", tagger: { "pt-BR": "t/", es: "t/" }, language: 7 }),
      ),
    ),
  ).toThrow(`the page's hosts (#${HOSTS_ID}): (language) expected one of "en", "es", "pt-BR"..., received: 7`);
  // The language of the root is required declared data: a page without it — or with it null, which
  // for an optional family would mean absent — does not parse.
  expect(() =>
    pageHosts(
      page(at, JSON.stringify({ voice: "a/", music: "b/", phonon: "c/", tagger: { "pt-BR": "t/", es: "t/" } })),
    ),
  ).toThrow(`the page's hosts (#${HOSTS_ID}): (language) expected one of "en", "es", "pt-BR"..., received: undefined`);
  expect(() =>
    pageHosts(
      page(
        at,
        JSON.stringify({ voice: "a/", music: "b/", phonon: "c/", tagger: { "pt-BR": "t/", es: "t/" }, language: null }),
      ),
    ),
  ).toThrow(`the page's hosts (#${HOSTS_ID}): (language) expected one of "en", "es", "pt-BR"..., received: null`);
  // The hosts are not an object at all.
  expect(() => pageHosts(page(at, "[]"))).toThrow(`the page's hosts (#${HOSTS_ID}): expected object, received: Array`);
});

test("an absent `voicePt` stays absent; the declared `language` passes through", () => {
  const hosts = pageHosts(
    page(
      "https://example.org/site/",
      JSON.stringify({ voice: "a/", music: "b/", phonon: "c/", tagger: { "pt-BR": "t/", es: "t/" }, language: "en" }),
    ),
  );
  expect(hosts).toEqual({
    voice: "https://example.org/site/a/",
    music: "https://example.org/site/b/",
    phonon: "https://example.org/site/c/",
    tagger: { "pt-BR": "https://example.org/site/t/", es: "https://example.org/site/t/" },
    language: "en",
  });
  expect("voicePt" in hosts).toBe(false);
  // For an optional family, null is absent (#1492): it parses, and stays absent.
  const nullVoicePt = pageHosts(
    page(
      "https://example.org/site/",
      JSON.stringify({
        voice: "a/",
        voicePt: null,
        music: "b/",
        phonon: "c/",
        tagger: { "pt-BR": "t/", es: "t/" },
        language: "en",
      }),
    ),
  );
  expect("voicePt" in nullVoicePt).toBe(false);
  expect(nullVoicePt.language).toBe("en");
});

// #1466: `null` and absent are the same absent value in the hosts JSON: an optional family
// given as `null` parses and stays absent, exactly like an omitted one. The required
// `language` is the exception (#1459 follow-up): null there is a parse error, pinned above.
test("an optional family given as null stays absent, like an omitted one", () => {
  const at = "https://example.org/site/";
  const withNulls = JSON.stringify({
    voice: "a/",
    voicePt: null,
    music: "b/",
    phonon: "c/",
    tagger: { "pt-BR": "t/", es: "t/" },
    language: "en",
  });
  const hosts = pageHosts(page(at, withNulls));
  expect(hosts).toEqual(
    pageHosts(
      page(
        at,
        JSON.stringify({ voice: "a/", music: "b/", phonon: "c/", tagger: { "pt-BR": "t/", es: "t/" }, language: "en" }),
      ),
    ),
  );
  expect("voicePt" in hosts).toBe(false);
  expect(hosts.language).toBe("en");
});

test("present optional families resolve as hosts, and the language passes through", () => {
  const hosts = pageHosts(
    page(
      "https://example.org/site/",
      JSON.stringify({
        voice: "a/",
        voicePt: "p/",
        voiceEs: "e/",
        music: "b/",
        phonon: "c/",
        tagger: { "pt-BR": "t/", es: "t/" },
        language: "pt-BR",
      }),
    ),
  );
  expect(hosts).toEqual({
    voice: "https://example.org/site/a/",
    voicePt: "https://example.org/site/p/",
    voiceEs: "https://example.org/site/e/",
    music: "https://example.org/site/b/",
    phonon: "https://example.org/site/c/",
    tagger: { "pt-BR": "https://example.org/site/t/", es: "https://example.org/site/t/" },
    language: "pt-BR",
  });
});
