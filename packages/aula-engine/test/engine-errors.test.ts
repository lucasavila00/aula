import { expect, test } from "vitest";

import { getEngineMemoized } from "../src/load.ts";
import { memoryStorage } from "../src/run-storage.ts";
import { runUserCode } from "../src/user-code.ts";
import { countingAssets } from "./fixtures/assets.ts";

// Outside a run too, an engine call throws the diagnostic of its WIT `result` as an AulaError
// with its text, not jco's `[object Object]`.
test("an engine call throws the diagnostic of its result as an AulaError", { timeout: 30_000 }, async () => {
  await using runStorage = memoryStorage();
  const client = await getEngineMemoized({ assets: countingAssets(), runStorage });
  const ran = runUserCode(() =>
    client.engine.labelPoint(
      [
        [
          [0, 0],
          [1, 0],
          [0, 1],
        ],
      ],
      Number.NaN,
    ),
  );
  expect(ran._tag === "Left" && client.isEngineError(ran.left)).toBe(true);
  expect(ran).toMatchInlineSnapshot(`
    {
      "_tag": "Left",
      "left": [AulaError: LabeledPolygram: precision must be a finite number; got the number NaN],
    }
  `);
});
