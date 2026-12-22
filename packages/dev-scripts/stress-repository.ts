// A repository of one video with chapters of the stress cases (stress-cases.ts): the bench
// (stress.ts) writes one for each point, and stress.test.ts writes one with every case.
import * as fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

import type { Place } from "./stress-verdict.ts";

const CASES = fileURLToPath(new URL("stress-cases.ts", import.meta.url));
/** The files that the `embed`s of the cases play. */
const CLIPS = fileURLToPath(new URL("../../fixtures/embed-clip/", import.meta.url));

/** A chapter: the case `name` at `place`. */
export interface StressChapter {
  readonly name: string;
  readonly place: Place;
}

/** Writes the repository of the video `stress` with `chapters` into the folder `folder`. */
export async function writeStress(folder: string, chapters: readonly StressChapter[]): Promise<void> {
  const write = (file: string, text: string): Promise<void> => fs.writeFile(path.join(folder, file), text);
  await fs.copyFile(CASES, path.join(folder, "stress-cases.ts"));
  for (const file of ["clips/demo.mp4", "samples/tone.wav", "samples/tone.png"])
    await fs.copyFile(path.join(CLIPS, file), path.join(folder, path.basename(file)));
  await write("aula.json", JSON.stringify({ entry: "./index.ts", theme: "./theme.ts", language: "en" }));
  // The cases are drawn for the engine, not watched: several end with no picture.
  await write("theme.ts", "export default { page: { slides: false } };\n");
  await write(
    "thumbnail.ts",
    'import { AulaThumbnail, m } from "@beff/aula";\nexport default AulaThumbnail(() => m.Circle());\n',
  );
  await write(
    "index.ts",
    `import { AulaVideo, say } from "@beff/aula";
export default AulaVideo({
  thumbnail: () => import("./thumbnail.ts"),
  id: "stress",
  music: false,
  title: say\`Stress\`,
  chapters: [${chapters.map((_, i) => `() => import("./chapter-${String(i)}.ts")`).join(", ")}],
});
`,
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
  camera: "off",
  ...partsOf("${name}", ${JSON.stringify(place)}, { clip, tone, picture }),
});
`,
    );
}
