// A project that a test of the program writes as text.
import * as fs from "node:fs/promises";
import path from "node:path";

import { aulaJson, LINK_ID } from "../aula-json.ts";
import { aula, NO_PROGRAMS, type Ran, temporary, writeFiles } from "./run.ts";

const THUMBNAIL_FIELD = 'thumbnail: () => import("./thumbnail.ts")';

/** A thumbnail module, with `head` before it. */
export const thumbnailWith = (head: string): string =>
  `${head}\nimport { AulaThumbnail, m } from "@beff/aula";\nexport default AulaThumbnail(() => m.Circle());\n`;

/** `files` (by their paths), with a thumbnail module next to each module of a video. */
function withThumbnails(files: Readonly<Record<string, string>>): Record<string, string> {
  const modules = Object.entries(files)
    .filter(([, text]) => text.includes(THUMBNAIL_FIELD))
    .map(([file]) => [path.posix.join(path.posix.dirname(file), "thumbnail.ts"), thumbnailWith("")]);
  return { ...Object.fromEntries(modules), ...files };
}

/** The videos `ids` of an `aula.json`, each with its module in the folder with its id. */
export const inFolders = (ids: readonly string[]): Record<string, string> =>
  Object.fromEntries(ids.map((id) => [id, `./${id}/index.ts`]));

/** The one video of an `aula.json`, whose module is next to it. */
export const ONE = { one: { module: "./index.ts", linkId: LINK_ID } };

export const NO_THEME = "export default {};\n";

/** The module of a video whose title has `id`, with `head` before it, the fields `fields` and the chapters `chapters`. */
export const videoModule = (
  id: string,
  { head, fields, chapters }: { head: string; fields: string; chapters: string },
): string => `${head}
import { AulaVideo, say } from "@beff/aula";
export default AulaVideo({
  ${THUMBNAIL_FIELD},
  music: false,
  title: say\`The video ${id}\`,
  ${fields}
  chapters: [${chapters}],
});
`;

/** What the module of a video has. */
type Video = Parameters<typeof videoModule>[1];

/** The files of a project of the one video `one`: its `aula.json`, with the other fields `fields`, and its module next to it. */
export const oneVideo = (video: Video, fields: Readonly<Record<string, unknown>>): Record<string, string> => ({
  "aula.json": aulaJson(ONE, fields),
  "index.ts": videoModule("one", video),
});

/** The files of a project of the videos `videos`, by their ids: its `aula.json`, and the module of each one in its folder. */
export const videosIn = (videos: Readonly<Record<string, Video>>): Record<string, string> => ({
  "aula.json": aulaJson(inFolders(Object.keys(videos)), {}),
  ...Object.fromEntries(Object.entries(videos).map(([id, video]) => [`${id}/index.ts`, videoModule(id, video)])),
});

/** A project of `files` in a temporary folder, `write`, which writes more files in it, and `run`, which runs a
 * command in it. */
export async function writtenProject(files: Readonly<Record<string, string>>) {
  const temp = await temporary();
  const cwd = temp.at("project");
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

/** The fields of a video whose one chapter is `chapter.ts`. */
export const ONE_CHAPTER = { head: "", fields: "", chapters: '() => import("./chapter.ts")' };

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
