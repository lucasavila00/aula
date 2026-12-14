import { describe, expect, test } from "vitest";

import { MARGIN, NOW, workersNeeded } from "../src/schedule.ts";

describe("the workers that the dues need (#1172)", () => {
  test("no due needs no worker", () => {
    expect(workersNeeded([], 8)).toBe(0);
  });

  test("a due that is needed now, or late, needs all the workers", () => {
    expect(workersNeeded([NOW], 8)).toBe(8);
    expect(workersNeeded([{ work: 10, left: 0 }], 4)).toBe(4);
    expect(workersNeeded([{ work: 10, left: -5 }], 4)).toBe(4);
    // Also with no work: the caller has nothing more to start.
    expect(workersNeeded([{ work: 0, left: 0 }], 3)).toBe(3);
  });

  test("the work against the time left, with the margin", () => {
    expect(MARGIN).toBe(2);
    expect(workersNeeded([{ work: 10, left: 40 }], 8)).toBe(1);
    expect(workersNeeded([{ work: 10, left: 20 }], 8)).toBe(1);
    // Work that fits exactly in the time on one worker needs 2.
    expect(workersNeeded([{ work: 10, left: 10 }], 8)).toBe(2);
    expect(workersNeeded([{ work: 10, left: 6 }], 8)).toBe(4);
    // A due with no work in time needs no worker.
    expect(workersNeeded([{ work: 0, left: 30 }], 8)).toBe(0);
  });

  test("the work adds up in the order of the dues: a large later due sets the count", () => {
    // Alone, each needs 1. Together, the second is in time only after the first: 30 s of work in
    // 40 s needs 2.
    expect(workersNeeded([{ work: 10, left: 20 }], 8)).toBe(1);
    expect(workersNeeded([{ work: 20, left: 40 }], 8)).toBe(1);
    expect(
      workersNeeded(
        [
          { work: 10, left: 20 },
          { work: 20, left: 40 },
        ],
        8,
      ),
    ).toBe(2);
  });

  test("never more than the workers", () => {
    expect(workersNeeded([{ work: 1000, left: 1 }], 3)).toBe(3);
    expect(workersNeeded([NOW, NOW], 1)).toBe(1);
  });
});
