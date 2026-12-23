import { expect, test } from "vitest";

import { viewTitle } from "../src/views.ts";

test("the labels of a view as the caller resolved them (#1459)", () => {
  expect(viewTitle("Course", { title: "Start Here" }, "article", "Artigo")).toBe("Start Here · Artigo");
  expect(viewTitle("Course", { title: "Start Here" }, "video", "Vídeo")).toBe("Start Here");
  expect(viewTitle("Course", null, "video", "Vídeo")).toBe("Course");
});
