// A project that a test of the program writes as text.
import { existsSync } from "node:fs";
import * as fs from "node:fs/promises";
import path from "node:path";

import { aula, NO_PROGRAMS, type Ran, temporary, writeFiles } from "./run.ts";

/** A thumbnail module, with `head` before it. */
export const thumbnailWith = (head: string): string =>
  `${head}\nimport { AulaThumbnail, m } from "@beff/aula";\nexport default AulaThumbnail(() => m.Circle());\n`;

/** Writes a thumbnail module for each video of the files `aula.json` of `files` that has none. */
async function writeThumbnails(cwd: string, files: Readonly<Record<string, string>>): Promise<void> {
  for (const [file, text] of Object.entries(files)) {
    if (path.basename(file) !== "aula.json") continue;
    const { playlists }: { playlists: { videos: { thumbnail: string }[] }[] } = JSON.parse(text);
    for (const { thumbnail } of playlists.flatMap(({ videos }) => videos)) {
      const at = path.join(cwd, path.dirname(file), thumbnail);
      if (!existsSync(at)) await writeFiles(path.dirname(at), { [path.basename(at)]: thumbnailWith("") });
    }
  }
}

export const NO_THEME = "export default {};\n";

/** A project of `files` in a temporary folder, `write`, which writes more files in it, and `run`, which runs a
 * command in it. */
export async function writtenProject(files: Readonly<Record<string, string>>) {
  const temp = await temporary();
  const cwd = temp.at("project");
  await fs.mkdir(cwd);
  const write = async (more: Readonly<Record<string, string>>): Promise<void> => {
    await writeFiles(cwd, more);
    await writeThumbnails(cwd, more);
  };
  await write(files);
  const out = temp.at("out");
  return {
    cwd,
    out,
    at: temp.at,
    write,
    run: (args: readonly string[]): Promise<Ran> => aula(args, { cwd, out, input: "", env: NO_PROGRAMS }),
    [Symbol.asyncDispose]: temp[Symbol.asyncDispose],
  };
}

/** A chapter with one say, one move and one warning. */
export const CHAPTER = `import { AulaChapter, m, paragraph, say, show } from "@beff/aula";
export default AulaChapter({
  id: "one",
  heading: say\`One\`,
  metaphor: "a square",
  ambientMotion: "off",
  timeline: () => [
    paragraph({}, {}),
    say\`Vello draws a square.\`,
    show\`a square fades in\`\`25%\`((s) => {
      s.warn("test-warning", "a warning of a move");
      s.play(m.FadeIn(m.Square()));
    }),
  ],
});
`;
