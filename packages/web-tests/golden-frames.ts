// The list of the golden frames (#925), for the test of the export
// (packages/dev-scripts/test/golden-frames.test.ts) and the test of the player (tests/golden.spec.ts).
import { readFileSync } from "node:fs";

/** The folder of the list and of the export's frames. */
export const GOLDEN = new URL("../dev-scripts/test/fixtures/golden-frames/", import.meta.url);

/** One golden frame. */
export interface Golden {
  /** The name of its file: `<name>.png`. */
  name: string;
  /** The folder of the example in fixtures/. */
  example: string;
  /** The chapter: 0 is the title card. */
  chapter: number;
  /** The frame of the chapter's scene. */
  frame: number;
  /** What the frame shows. */
  shows: string;
}

const isGolden = (value: unknown): value is Golden =>
  typeof value === "object" &&
  value != null &&
  "name" in value &&
  typeof value.name === "string" &&
  "example" in value &&
  typeof value.example === "string" &&
  "chapter" in value &&
  typeof value.chapter === "number" &&
  "frame" in value &&
  typeof value.frame === "number";

const listed: unknown = JSON.parse(readFileSync(new URL("frames.json", GOLDEN), "utf8"));
if (!Array.isArray(listed) || !listed.every(isGolden)) throw new Error("frames.json is not a list of golden frames");
/** The golden frames. */
export const FRAMES: Golden[] = listed;
