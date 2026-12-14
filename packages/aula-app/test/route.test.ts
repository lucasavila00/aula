import { expect, test } from "vitest";

import { siteRoot } from "../src/route.ts";

// The site root of a page (ADR 04): the base of each page of a site is its root.

test("the site root is the folder of the base of the page: the root page, and a page with a <base href> at the root", () => {
  expect(siteRoot({ baseURI: "https://host.example/site/" }).href).toBe("https://host.example/site/");
  expect(siteRoot({ baseURI: "https://host.example/site/index.html" }).href).toBe("https://host.example/site/");
  // A page of a video or of its article has `<base href="../">` or `<base href="../../">`: its
  // base URI is the root already.
  expect(siteRoot({ baseURI: new URL("../../", "https://host.example/site/intro/article/").href }).href).toBe(
    "https://host.example/site/",
  );
});
