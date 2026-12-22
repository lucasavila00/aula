// A repository that a test of the program writes as text.
import * as fs from "node:fs/promises";
import path from "node:path";

import { aula, NO_PROGRAMS, type Ran, temporary, writeFiles } from "./run.ts";

const THUMBNAIL_FIELD = 'thumbnail: () => import("./thumbnail.ts")';

/** `files` (by their paths), with a thumbnail module next to each module of a video. */
export function withThumbnails(files: Readonly<Record<string, string>>): Record<string, string> {
  const modules = Object.entries(files)
    .filter(([, text]) => text.includes(THUMBNAIL_FIELD))
    .map(([file]) => [
      path.posix.join(path.posix.dirname(file), "thumbnail.ts"),
      'import { AulaThumbnail, m } from "@beff/aula";\nexport default AulaThumbnail(() => m.Circle());\n',
    ]);
  return { ...Object.fromEntries(modules), ...files };
}

/** The text of `aula.json`, with `fields`. */
export const aulaJson = (fields: Readonly<Record<string, unknown>>): string =>
  JSON.stringify({ entry: "./index.ts", theme: "./theme.ts", language: "en", ...fields });

export const NO_THEME = "export default {};\n";

/** The module of a video, with `head` before it, the fields `fields` and the chapters `chapters`. */
export const videoModule = (
  id: string,
  { head, fields, chapters }: { head: string; fields: string; chapters: string },
): string => `${head}
import { AulaVideo, say } from "@beff/aula";
export default AulaVideo({
  ${THUMBNAIL_FIELD},
  id: "${id}",
  music: false,
  title: say\`The video ${id}\`,
  ${fields}
  chapters: [${chapters}],
});
`;

/** A repository of `files` in a temporary folder, `write`, which writes more files in it, and `run`, which runs a
 * command in it. */
export async function writtenRepository(files: Readonly<Record<string, string>>) {
  const temp = await temporary();
  const cwd = temp.at("repository");
  await fs.mkdir(cwd);
  const write = (more: Readonly<Record<string, string>>): Promise<void> => writeFiles(cwd, withThumbnails(more));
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
