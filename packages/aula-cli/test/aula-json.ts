// The text of an `aula.json` for the projects that tests and tools write.

/** A link id: with `cloud` in `aula.json`, each video has one. */
export const LINK_ID = "3q2-7wAAECk0NTY3ODkxMg";

/** The text of an `aula.json` with one playlist: `videos` has the module of each video by its id, and `fields` the other
 * fields. */
export const aulaJson = (
  videos: Readonly<Record<string, string | { module: string; linkId: string }>>,
  fields: Readonly<Record<string, unknown>>,
): string => {
  const listed = Object.entries(videos).map(([id, video]) => ({
    id,
    ...(typeof video === "string" ? { module: video } : video),
  }));
  const playlists = [{ id: "all", title: "All", videos: listed }];
  return JSON.stringify({ language: "en", theme: "./theme.ts", title: "Project", playlists, ...fields });
};
