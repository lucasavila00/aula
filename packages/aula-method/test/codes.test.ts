// Stable codes of the method's paragraph findings (#640 item 4).
import { expect, test } from "vitest";
import { checkChapter, AulaChapter, AulaVideo, m, say, show } from "@beff/aula-core";
import { v8Frames } from "@beff/aula-core/run";

import { paragraph, rules } from "../src/index.ts";
import { resolvedVideo } from "@beff/aula-core/test-inputs";

const theme: m.ThemePart = {
  ruleSet: rules,
  picture: {
    background: "#000000",
    heading: "#FFFFFF",
    accent: "#FFFF00",
    docked: "#888888",
    headingSize: 52,
    kickerSize: 28,
    dockedSize: 28,
    numberSize: 28,
  },
};

test("a paragraph with no mechanism has code method-no-mechanism", () => {
  const project = resolvedVideo(
    AulaVideo({
      id: "a-project",
      music: false,
      title: say`A project`,
      theme,
      chapters: [
        AulaChapter({
          id: "two-squares",
          heading: say`Two squares`,
          metaphor: "a square",
          camera: "off",
          timeline: () => [
            paragraph``({ sources: [] }),
            say`A square appears.`,
            show`a square fades in``25%`((s) => {
              s.play(m.FadeIn(m.Square({ sideLength: 1 })));
            }),
          ],
        }),
      ],
    }),
  );
  const host = { frames: v8Frames, name: (file: string) => file, exists: () => true };
  const codes = checkChapter(project, 1, { host }).diagnostics.map((d) => d.code);
  expect(codes).toContain("method-no-mechanism");
});

test("a missing source path has code method-missing-source", () => {
  const project = resolvedVideo(
    AulaVideo({
      id: "a-project",
      music: false,
      title: say`A project`,
      theme,
      chapters: [
        AulaChapter({
          id: "two-squares",
          heading: say`Two squares`,
          metaphor: "a square",
          camera: "off",
          timeline: () => [
            paragraph`the area grows.`({ sources: ["notes/missing.md"] }),
            say`A square appears.`,
            show`a square fades in``25%`((s) => {
              s.play(m.FadeIn(m.Square({ sideLength: 1 })));
            }),
          ],
        }),
      ],
    }),
  );
  const host = { frames: v8Frames, name: (file: string) => file, exists: () => false };
  const codes = checkChapter(project, 1, { host }).diagnostics.map((d) => d.code);
  expect(codes).toContain("method-missing-source");
});
