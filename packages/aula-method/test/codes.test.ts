// Stable codes of the method's paragraph findings (#640 item 4).
import { readFileSync } from "node:fs";

import { expect, test } from "vitest";
import { checkChapter, AulaChapter, AulaThumbnail, AulaVideo, m, say, show, videoRun } from "@beff/aula";
import { getG2pMemoized, stackFrames } from "aula-engine";

import { paragraph, rules } from "../src/index.ts";
import { lazy, resolvedVideo } from "./test-inputs.ts";
import { nodeEngine } from "@beff/aula/node";

/** The engine of the tests. */
const engine = await getG2pMemoized(await nodeEngine());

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

test("a paragraph with no mechanism has code method-no-mechanism", async () => {
  await using run = await videoRun(await nodeEngine());
  const project = await resolvedVideo(
    AulaVideo({
      thumbnail: () => Promise.resolve({ default: AulaThumbnail(() => m.Circle()) }),
      id: "a-project",
      music: false,
      title: say`A project`,
      theme,
      chapters: [
        lazy(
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
        ),
      ],
    }),
  );
  const host = { frames: (made: Error) => stackFrames(engine, made), name: (file: string) => file, exists: () => true };
  const codes = checkChapter(project, 1, { host }).diagnostics.map((d) => d.code);
  expect(codes).toContain("method-no-mechanism");
});

test("a missing source path has code method-missing-source", async () => {
  await using run = await videoRun(await nodeEngine());
  const project = await resolvedVideo(
    AulaVideo({
      thumbnail: () => Promise.resolve({ default: AulaThumbnail(() => m.Circle()) }),
      id: "a-project",
      music: false,
      title: say`A project`,
      theme,
      chapters: [
        lazy(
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
        ),
      ],
    }),
  );
  const host = {
    frames: (made: Error) => stackFrames(engine, made),
    name: (file: string) => file,
    exists: () => false,
  };
  const codes = checkChapter(project, 1, { host }).diagnostics.map((d) => d.code);
  expect(codes).toContain("method-missing-source");
});

test("RULES.md tags each rule of the method with its code", async () => {
  await using run = await videoRun(await nodeEngine());
  const text = readFileSync(new URL("../RULES.md", import.meta.url), "utf8");
  expect(rules.map((rule) => rule.id).filter((id) => !text.includes(`\`${id}\``))).toEqual([]);
});
