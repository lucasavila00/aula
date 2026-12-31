// The URLs that `href` writes.
import { expect, test } from "vitest";

import { app } from "./app.ts";

test("href writes the parameters and the query of a link", () => {
  expect(
    app.href({
      to: "/kitchens/{kitchen}/prints/{edition}/{kind}/{n}",
      params: { kitchen: "one two", edition: "@abc", kind: "a/b", n: 3 },
    }),
  ).toBe("/kitchens/one%20two/prints/@abc/a%2Fb/3");
  expect(
    app.href({
      to: "/kitchens/{kitchen}/reviews/{...recipe}",
      params: { kitchen: "bread", recipe: "main" },
      search: { offset: 30 },
    }),
  ).toBe("/kitchens/bread/reviews/main?offset=30");
  expect(app.href({ to: "/kitchens/{kitchen}/recipes/{...recipe}", params: { kitchen: "r", recipe: "@a/b" } })).toBe(
    "/kitchens/r/recipes/@a/b",
  );
  expect(
    app.href({
      to: "/kitchens/{kitchen}/recipes/{...recipe}/{step}",
      params: { kitchen: "r", recipe: "a/b", step: "3" },
    }),
  ).toBe("/kitchens/r/recipes/a/b/3");
  expect(app.href({ to: "/" })).toBe("/");
});
