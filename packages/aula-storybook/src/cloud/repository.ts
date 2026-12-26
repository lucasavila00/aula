// The code of the stories of aula-cloud: the props of the Code page and of the code diffs, made from the files of a story.
import type {
  ChangedFile,
  CodeChanges,
  CodeEntry,
  CodeFile,
  CodeProps,
} from "../../../aula-cloud-client/src/generated/contract.ts";

/** The text of each file, by path. */
export type Files = Readonly<Record<string, string>>;

const linesOf = (text: string): readonly string[] => text.match(/.*\n|.+$/g) ?? [];
/** How many lines of `text` are not in `other`. */
const newLines = (text: string, other: string): number => {
  const known = new Set(linesOf(other));
  return linesOf(text).filter((line) => !known.has(line)).length;
};

/** The changes from the files `before` to the files `after`. The page computes the hunks when `patch` is empty. */
export const codeChangesOf = (before: Files, after: Files): CodeChanges => ({
  files: [...new Set([...Object.keys(before), ...Object.keys(after)])]
    .toSorted()
    .filter((path) => before[path] !== after[path])
    .map((path): ChangedFile => {
      const [old, text] = [before[path], after[path]];
      return {
        path,
        oldPath: null,
        status: old == null ? "added" : text == null ? "deleted" : "modified",
        oldMode: old == null ? null : "100644",
        newMode: text == null ? null : "100644",
        diff: {
          kind: "text",
          additions: newLines(text ?? "", old ?? ""),
          deletions: newLines(old ?? "", text ?? ""),
          patch: "",
          old: old ?? "",
          new: text ?? "",
        },
      };
    }),
  omitted: 0,
});

const textOf = (text: string | null | undefined): CodeFile | null | undefined =>
  text == null ? null : { kind: "text", text, size: text.length, url: "#" };

/** The Code page of `repo` at the folder `path`, or at its file `file`. */
export function codeAt(
  repo: string,
  files: Files,
  commit: string,
  path: string,
  file?: string | null | undefined,
): Pick<CodeProps, "location" | "branches" | "tree" | "file" | "commits" | "commit"> {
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
    commits: null,
    commit: null,
  };
}
