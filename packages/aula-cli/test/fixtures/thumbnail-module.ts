// The thumbnail module of the videos that a test writes as text: a video imports it with
// `thumbnail: () => import("./thumbnail.ts")` (ADR 16).
import path from "node:path";

/** The text of a thumbnail module: a circle. */
export const THUMBNAIL_MODULE =
  'import { AulaThumbnail, m } from "@beff/aula";\nexport default AulaThumbnail(() => m.Circle());\n';

/** The field of a video that imports its thumbnail module, as the text of a video writes it. */
const THUMBNAIL_FIELD = 'thumbnail: () => import("./thumbnail.ts")';

/** `files` (by their paths), with a thumbnail module next to each file that imports one. */
export function withThumbnails(files: Readonly<Record<string, string>>): Record<string, string> {
  const modules = Object.entries(files)
    .filter(([, text]) => text.includes(THUMBNAIL_FIELD))
    .map(([file]) => [path.posix.join(path.posix.dirname(file), "thumbnail.ts"), THUMBNAIL_MODULE] as const);
  return { ...Object.fromEntries(modules), ...files };
}
