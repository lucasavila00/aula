import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

import { expect, test } from "vitest";

// The fixture scenes run under plain Node (fixtures/errors/render.ts), as the CLI runs them.
const script = fileURLToPath(new URL("fixtures/errors/render.ts", import.meta.url));
const parsed: unknown = JSON.parse(execFileSync("node", [script], { encoding: "utf8" }));
const rendered = Array.isArray(parsed) ? parsed.map(String) : [];

test("an engine rule names the scene line", () => {
  expect(rendered[0]).toMatchInlineSnapshot(`
    "error[E-SCENE-NO-PARAGRAPH]: s.say: called before the first s.paragraph
     --> packages/lonim-cli/src/fixtures/errors/01-say-first/scene.ts:4:5
      |
    4 |   s.say("Words before the paragraph.");
      |     ^
      = hint: start the paragraph first: s.paragraph({ sources, mechanism, labels })
    "
  `);
});

test("a wrong argument names the function and the parameter at the scene line", () => {
  expect(rendered[1]).toMatchInlineSnapshot(`
    "error[E-JS-ARGUMENT]: Circle: radius must be a finite number; got the number NaN
     --> packages/lonim-cli/src/fixtures/errors/02-not-finite/scene.ts:6:11
      |
    6 |   s.add(m.Circle({ radius: Number.NaN }));
      |           ^
    "
  `);
});

test("a misspelled method suggests the near one", () => {
  expect(rendered[2]).toMatchInlineSnapshot(`
    "error[E-JS-TYPE]: m.Circle(...).shiftt is not a function
     --> packages/lonim-cli/src/fixtures/errors/03-misspelled/scene.ts:7:14
      |
    7 |   m.Circle().shiftt([1, 0]);
      |              ^
      = hint: did you mean shift?
    "
  `);
});

test("an error in an updater is rethrown with its own stack", () => {
  expect(rendered[3]).toMatchInlineSnapshot(`
    "error[E-JS-ERROR]: the updater broke
     --> packages/lonim-cli/src/fixtures/errors/04-updater-throws/scene.ts:9:13
      |
    9 |       throw new Error("the updater broke");
      |             ^
    "
  `);
});

test("a kit failure suggests the near value", () => {
  expect(rendered[4]).toMatchInlineSnapshot(`
    "error[E-KIT-UNKNOWN-THING]: thing: no "colr"
     --> packages/lonim-cli/src/fixtures/errors/05-kit-fail/scene.ts:6:5
      |
    6 |   m.fail("E-KIT-UNKNOWN-THING", 'thing: no "colr"', { got: "colr", allowed: ["color", "size"] });
      |     ^
      = hint: did you mean "color"?
    "
  `);
});

test("an engine rule with its own place keeps it, with the call as related", () => {
  expect(rendered[5]).toMatchInlineSnapshot(`
    "error[E-SCENE-EMPTY-PARAGRAPH]: the paragraph before has no s.say
     --> packages/lonim-cli/src/fixtures/errors/06-empty-paragraph/scene.ts:4:5
      |
    4 |   s.paragraph({ sources: ["recap"], mechanism: "m", labels: [] });
      |     ^
      = called at: packages/lonim-cli/src/fixtures/errors/06-empty-paragraph/scene.ts:5:5
      = next paragraph: packages/lonim-cli/src/fixtures/errors/06-empty-paragraph/scene.ts:5:5
      = hint: each paragraph is one narration cue: give it at least one s.say
    "
  `);
});

test("a misspelled name on m suggests the near one", () => {
  expect(rendered[6]).toMatchInlineSnapshot(`
    "error[E-JS-TYPE]: m.Circel is not a function
     --> packages/lonim-cli/src/fixtures/errors/07-misspelled-name/scene.ts:7:11
      |
    7 |   s.add(m.Circel()); // oxlint-disable-line import/namespace
      |           ^
      = hint: did you mean m.Circle?
    "
  `);
});
