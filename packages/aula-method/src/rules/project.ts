// The rule of the names of the files of the project. One call with the facts of the project.

import { matchesGlob, type Rule } from "@beff/aula";

/** The words of `name`: the parts between its marks and its spaces, and each part that a capital
 * letter starts. */
const wordsOf = (name: string): string[] =>
  name
    .replaceAll(/(\p{Ll}|\p{N})(\p{Lu})/gu, "$1 $2")
    .split(/[^\p{L}\p{N}]+/u)
    .filter((word) => word !== "")
    .map((word) => word.toLowerCase());

const capital = (word: string): string => word.slice(0, 1).toUpperCase() + word.slice(1);

/** Each style: the names that have it, and a name of its words. A letter with no case has each style. */
const STYLES = {
  "kebab-case": {
    has: /^[\p{Ll}\p{Lo}\p{N}]+(-[\p{Ll}\p{Lo}\p{N}]+)*$/u,
    of: (words: readonly string[]) => words.join("-"),
  },
  camelCase: {
    has: /^[\p{Ll}\p{Lo}][\p{L}\p{N}]*$/u,
    of: ([first = "", ...rest]: readonly string[]) => first + rest.map(capital).join(""),
  },
  PascalCase: {
    has: /^[\p{Lu}\p{Lo}][\p{L}\p{N}]*$/u,
    of: (words: readonly string[]) => words.map(capital).join(""),
  },
  snake_case: {
    has: /^[\p{Ll}\p{Lo}\p{N}]+(_[\p{Ll}\p{Lo}\p{N}]+)*$/u,
    of: (words: readonly string[]) => words.join("_"),
  },
} as const;

/** The style of a name. `any` is no check. */
export type NameStyle = keyof typeof STYLES | "any";

/** The options of `file-names`. */
export type FileNamesOptions = {
  /** The style of the file names that match each glob pattern of a path from the folder of `aula.json`.
   * The last pattern that matches applies. A file that matches no pattern has no check. */
  readonly names: Readonly<Record<string, NameStyle>>;
};

/** `file-names`: the name of a file, before its first dot, does not have its style. */
export const fileNames: Rule<FileNamesOptions> = {
  summary: "The name of a file does not have the style of its pattern.",
  options: {
    names: { "**/*.{ts,tsx,mts,cts,js,jsx,mjs,cjs}": "kebab-case" },
  },
  create({ names }) {
    const patterns = Object.entries(names).toReversed();
    return {
      project({ files }, report) {
        const unknown = patterns.filter(([, style]) => style !== "any" && !Object.hasOwn(STYLES, style));
        for (const [pattern, style] of unknown) {
          report({
            message: `the pattern ${pattern} has the style ${JSON.stringify(style)}, which is not a style`,
            hint: `give the pattern one of these: ${[...Object.keys(STYLES), "any"].join(", ")}`,
          });
        }
        if (unknown.length > 0) return;
        for (const { path, place } of files) {
          const found = patterns.find(([pattern]) => matchesGlob(pattern, path));
          if (found == null || found[1] === "any") continue;
          const [pattern, style] = found;
          const name = path.slice(path.lastIndexOf("/") + 1);
          const dot = name.indexOf(".");
          const stem = (dot < 0 ? name : name.slice(0, dot)).normalize("NFC");
          if (STYLES[style].has.test(stem)) continue;
          const better = STYLES[style].of(wordsOf(stem));
          report({
            message: `the file name ${name} is not ${style} (the pattern ${pattern})`,
            hint: better === "" ? `give it a ${style} name` : `rename it to ${better}${dot < 0 ? "" : name.slice(dot)}`,
            at: place,
          });
        }
      },
    };
  },
};
