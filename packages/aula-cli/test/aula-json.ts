// The text of an `aula.json` for the projects that tests and tools write.
import path from "node:path";

/** A link id: each video has one in a build of aula-cloud, and with `cloud` in `aula.json`. */
export const LINK_ID = "3q2-7wAAECk0NTY3ODkxMg";

/** A video of an `aula.json`. With no `title`, it is `The video <id>`, and with no `music`, `false`. */
interface ListedVideo {
  readonly title?: string | null | undefined;
  readonly linkId?: string | null | undefined;
  readonly music?: { readonly seed: string } | null | undefined;
  readonly theme?: string | null | undefined;
  readonly thumbnail: string;
  readonly chapters: readonly string[];
}

/** A video whose `thumbnail.ts` and `chapters` are in `folder`: "." is the folder of `aula.json`. */
export const videoIn = (folder: string, ...chapters: readonly string[]): ListedVideo => ({
  thumbnail: path.posix.join(folder, "thumbnail.ts"),
  chapters: chapters.map((chapter) => path.posix.join(folder, chapter)),
});

/** The videos `ids`, each with its `chapter.ts` in the folder with its id. */
export const inFolders = (ids: readonly string[]): Record<string, ListedVideo> =>
  Object.fromEntries(ids.map((id) => [id, videoIn(id, "chapter.ts")]));

/** The one video of an `aula.json`: its `chapter.ts` is next to it. */
export const ONE = { one: { linkId: LINK_ID, ...videoIn(".", "chapter.ts") } };

/** The videos `videos`, by their ids, as a playlist lists them. */
export const listed = (videos: Readonly<Record<string, ListedVideo>>): object[] =>
  Object.entries(videos).map(([id, { title, music, ...video }]) => ({
    id,
    title: title ?? `The video ${id}`,
    music: music ?? false,
    ...video,
  }));

/** The text of an `aula.json` with one playlist: it has `videos`, by their ids, and `fields` are the other fields. */
export const aulaJson = (
  videos: Readonly<Record<string, ListedVideo>>,
  fields: Readonly<Record<string, unknown>>,
): string => {
  const playlists = [{ id: "all", title: "All", videos: listed(videos) }];
  return JSON.stringify({ language: "en", theme: "theme.ts", title: "Project", playlists, ...fields });
};
