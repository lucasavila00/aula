import { expect, test } from "vitest";
import { defineChapter, defineProject, m, say, show } from "@beff/aula";

import { missingSources, paragraph } from "./index.ts";

const theme: m.Theme = {
  background: "#000000",
  heading: "#FFFFFF",
  accent: "#FFFF00",
  docked: "#888888",
  headingSize: 52,
  kickerSize: 20,
  dockedSize: 24,
  numberSize: 16,
};

/** The files of a fake workspace whose root is this folder. */
const files = new Set(["notes/square.md"]);

/** The messages of a one-chapter project whose one paragraph has `sources`. */
function check(sources: string[]): string[] {
  const chapter = defineChapter({
    heading: "Two squares",
    metaphor: "a square tiled with unit squares",
    rows: () => [
      paragraph({ sources, mechanism: "the area grows four times.", labels: [] }),
      say("A square with sides of two holds four unit squares."),
      show("a square appears", (s) => {
        s.play(m.FadeIn(m.Square({ sideLength: 2 })), { runTime: 0.5 });
      }),
    ],
  });
  const project = defineProject({ title: "A project", chapters: [chapter] });
  return missingSources([project], { root: import.meta.dirname, theme, exists: (file) => files.has(file) });
}

test("a path that is not a file is an error at the paragraph's line", () => {
  expect(check(["notes/squares.md", "notes/square.md"])).toMatchInlineSnapshot(`
    [
      "sources.test.ts:25: "notes/squares.md": this path is not a file of the workspace: correct the path or add the file",
    ]
  `);
});

test("a path that is a file, recap and a URL pass", () => {
  expect(check(["notes/square.md", "recap", "https://example.com/squares"])).toMatchInlineSnapshot(`[]`);
});
