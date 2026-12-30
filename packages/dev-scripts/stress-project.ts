// A project of one video with chapters of the stress cases (stress-cases.ts): the bench
// (stress.ts) writes one for each point, and stress.test.ts writes one with every case.
import * as fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { aulaJson, videoIn } from "@beff/aula-cli/test/aula-json";
import type { Place } from "./stress-verdict.ts";

const CASES = fileURLToPath(new URL("stress-cases.ts", import.meta.url));
/** The files that the `embed`s of the cases play. */
const CLIPS = [
  import.meta.resolve("fixture-videos/embed-clip/clips/demo.mp4"),
  import.meta.resolve("fixture-videos/embed-clip/samples/tone.wav"),
  import.meta.resolve("fixture-videos/embed-clip/samples/tone.png"),
].map((file) => fileURLToPath(file));

/** A chapter: the case `name` at `place`. */
export interface StressChapter {
  readonly name: string;
  readonly place: Place;
}

/** Writes the project of the video `stress` with `chapters` into the folder `folder`. */
export async function writeStress(folder: string, chapters: readonly StressChapter[]): Promise<void> {
  const write = (file: string, text: string): Promise<void> => fs.writeFile(path.join(folder, file), text);
  await fs.copyFile(CASES, path.join(folder, "stress-cases.ts"));
  for (const file of CLIPS) await fs.copyFile(file, path.join(folder, path.basename(file)));
  await write(
    "aula.json",
    aulaJson({ stress: videoIn(".", ...chapters.map((_, i) => `chapter-${String(i)}.ts`)) }, {}),
  );
  await write("theme.ts", "export default {};\n");
  await write(
    "thumbnail.ts",
    'import { AulaDrawing, m } from "@beff/aula";\nexport default AulaDrawing(() => m.Circle());\n',
  );
  for (const [i, { name, place }] of chapters.entries())
    await write(
      `chapter-${String(i)}.ts`,
      `import { AulaChapter } from "@beff/aula";
import { partsOf } from "./stress-cases.ts";
import clip from "./demo.mp4";
import picture from "./tone.png";
import tone from "./tone.wav";
export default AulaChapter({
  id: "${name}-${String(i)}",
  metaphor: "a stress case",
  ambientMotion: "off",
  ...partsOf("${name}", ${JSON.stringify(place)}, { clip, tone, picture }),
});
`,
    );
}
