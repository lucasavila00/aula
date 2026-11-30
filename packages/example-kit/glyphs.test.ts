import { expect, test } from "vitest";

import { kit } from "./index.ts";
import { DIM, INK } from "./palette.ts";

test("glyphs build", () => {
  const f = kit.figure({ color: kit.LIAB, label: "depositor" });
  expect(f.submobjects.length).toBe(2);
  expect(f.submobjects[0]?.width).toBeCloseTo(0.48, 6);
  expect(kit.actor("court", kit.VIOLET, null, 19.0).submobjects.length).toBe(2);
  expect(kit.ruler(0.0, 1.0, 2.0, INK, 0.14).height).toBeCloseTo(1.0, 9);
  expect(kit.document(kit.VIOLET, 0.5, 0.62).submobjects[1]?.submobjects.length).toBe(4);
  expect(kit.padlock(DIM, 1.0).height).toBeGreaterThan(0.2);
});

test("an option is a finite number", () => {
  expect(() => kit.figure({ scale: Number.NaN })).toThrow(
    'Figure: "scale" must be a finite number; got the number NaN',
  );
  expect(() => kit.figure({ size: Number.POSITIVE_INFINITY })).toThrow("must be a finite number");
});

test("the defaults describe the options", () => {
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- a chapter in plain JavaScript can pass any key
  const misspelled = { scal: 2.0 } as Partial<kit.FigureOptions>;
  expect(() => kit.figure(misspelled)).toThrow(
    expect.objectContaining({ code: "E-KIT-OPTION", hint: 'did you mean "scale"?' }),
  );
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- a chapter in plain JavaScript can pass any type
  const text = { scale: "2" } as unknown as Partial<kit.FigureOptions>;
  expect(() => kit.figure(text)).toThrow('Figure: "scale" must be a number; got the string "2"');
  // A default of null accepts any value.
  expect(kit.figure({ label: "depositor" }).submobjects.length).toBe(2);
});
