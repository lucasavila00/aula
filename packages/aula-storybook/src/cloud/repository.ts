// The code of the stories of aula-cloud: the props of the Code page and of the code diffs, made from the files of a story.
import type { ChangedFile, CodeChanges, CodeEntry, CodeFile, CodeProps, FileLines } from "aula-cloud-client/contract";
import { formatPatch, OMIT_HEADERS, structuredPatch } from "diff";

/** The text of each file, by path. */
export type Files = Readonly<Record<string, string>>;

/** The diff of two texts, with three lines around each change, as the server makes it. */
const diffOf = (old: string, text: string) => structuredPatch("", "", old, text, undefined, undefined, { context: 3 });

/** The text of each changed file. The id of its object is its place here: the same text has the same id. */
const texts: string[] = [];
const idOf = (text: string | null | undefined): string | null | undefined => {
  if (text == null) return null;
  if (!texts.includes(text)) texts.push(text);
  return String(texts.indexOf(text));
};

/** The answer of the link of the changed lines, for its query. */
export const fileLinesOf = (query: URLSearchParams): FileLines => {
  const textOfSide = (side: string): string => {
    const id = query.get(side);
    return id == null ? "" : (texts[Number(id)] ?? "");
  };
  const [old, text] = [textOfSide("old"), textOfSide("new")];
  return { patch: formatPatch(diffOf(old, text), OMIT_HEADERS), old, new: text };
};

/** The changes from the files `before` to the files `after`. */
export const codeChangesOf = (before: Files, after: Files): CodeChanges => ({
  files: [...new Set([...Object.keys(before), ...Object.keys(after)])]
    .toSorted()
    .filter((path) => before[path] !== after[path])
    .map((path): ChangedFile => {
      const [old, text] = [before[path], after[path]];
      const changed = diffOf(old ?? "", text ?? "").hunks.flatMap(({ lines }) => lines);
      return {
        path,
        oldPath: null,
        status: old == null ? "added" : text == null ? "deleted" : "modified",
        oldMode: old == null ? null : "100644",
        newMode: text == null ? null : "100644",
        diff: {
          kind: "text",
          additions: changed.filter((line) => line.startsWith("+")).length,
          deletions: changed.filter((line) => line.startsWith("-")).length,
          old: idOf(old),
          new: idOf(text),
        },
      };
    }),
  lines: "/lines",
});

const textOf = (text: string | null | undefined): CodeFile | null | undefined =>
  text == null
    ? null
    : { kind: "text", text, size: text.length, fileSize: { amount: 1, decimals: 0, unit: "KB" }, url: "#" };

/** The Code page of `repo` at the folder `path`, or at its file `file`. */
export function codeAt(
  repo: string,
  files: Files,
  commit: string,
  path: string,
  file?: string | null | undefined,
): Pick<CodeProps, "location" | "branches" | "tree" | "file"> {
  const start = path === "" ? "" : `${path}/`;
  const paths = Object.keys(files).toSorted();
  const below = paths.filter((one) => one.startsWith(start)).map((one) => one.slice(start.length));
  const folders = new Set(below.filter((name) => name.includes("/")).map((name) => name.slice(0, name.indexOf("/"))));
  const entries: CodeEntry[] = [
    ...[...folders].map((name) => ({ name, kind: "tree" as const })),
    ...below.filter((name) => !name.includes("/")).map((name) => ({ name, kind: "blob" as const })),
  ];
  return {
    location: { repo, ref: "main", path, file },
    branches: [{ name: "main", commit }],
    tree: { paths, folder: file == null ? entries : null },
    file: textOf(files[file ?? `${start}README.md`]),
  };
}
