// The rules of the files of the project: their names, where each module goes, and what each module
// imports. One call with the facts of the project.

import { matchesGlob, type NoOptions, type ProjectFacts, type Rule } from "@beff/aula";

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

type Video = ProjectFacts["videos"][number];

/** The folder of `path`, or null when it is directly in the folder of `aula.json`. */
const folderOf = (path: string): string | null | undefined =>
  path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : null;

const isShared = (path: string): boolean => path.startsWith("shared/");

/** The modules that `aula.json` gives `video`. */
const listedOf = ({ theme, thumbnail, chapters }: Video) => [thumbnail, ...(theme == null ? [] : [theme]), ...chapters];

/** The folder of `video`: the one with the name of its id. It can be in another folder, such as that of a playlist: a module
 * of the video that is in it gives its place. */
function videoFolder(video: Video): string {
  const { id } = video;
  for (const { path } of listedOf(video)) {
    const at = `/${path}`.lastIndexOf(`/${id}/`);
    if (at >= 0) return path.slice(0, at + id.length);
  }
  return id;
}

/** The video that has the module `path`: the one that lists it, or the one with the nearest folder around it. */
function videoOf(videos: readonly Video[], path: string): Video | null | undefined {
  const own = videos.find((video) => listedOf(video).some((one) => one.path === path));
  if (own != null) return own;
  return videos
    .filter((video) => path.startsWith(`${videoFolder(video)}/`))
    .toSorted((a, b) => videoFolder(b).length - videoFolder(a).length)[0];
}

/** `project-layout`: a module is not at its place. */
export const projectLayout: Rule<NoOptions> = {
  summary: "A module is not in the folder of its video or in `shared/`.",
  options: {},
  create: () => ({
    project({ themes, modules, videos }, report) {
      for (const video of videos) {
        const folder = videoFolder(video);
        for (const { path, place } of listedOf(video)) {
          if (folderOf(path) === folder) continue;
          report({
            message: `video ${video.id}: the module ${path} is not directly in ${folder}/`,
            hint: `move the module into ${folder}/, and correct its path in aula.json`,
            at: place,
          });
        }
      }
      for (const { path, place } of modules) {
        if (themes.includes(path) || isShared(path) || videoOf(videos, path) != null) continue;
        report({
          message: `the module ${path} is not in a video folder or shared/`,
          hint: "move it into shared/ or the folder of a video, or make it a theme of aula.json",
          at: place,
        });
      }
    },
  }),
};

/** `project-import`: a module imports a module that it must not use. */
export const projectImport: Rule<NoOptions> = {
  summary: "A module of a video imports another video, or `shared/` or the theme imports a module that is not shared.",
  options: {},
  create: () => ({
    project({ themes, videos, imports }, report) {
      for (const { from, to, place } of imports) {
        if (isShared(to)) continue;
        const isTheme = themes.includes(from);
        const video = isTheme ? undefined : videoOf(videos, from);
        if (video != null) {
          const own = `${videoFolder(video)}/`;
          if (to.startsWith(own)) continue;
          report({
            message: `video ${video.id}: the module ${from} imports ${to}, outside ${own} and shared/`,
            hint: `import only files of ${own}, shared/ and packages`,
            at: place,
          });
        } else if (isTheme || isShared(from)) {
          const [kind, where] = isTheme ? ["theme", "the theme"] : ["shared", "shared/"];
          report({
            message: `the ${kind} module ${from} imports ${to}, which is not in shared/ or a package`,
            hint: `import only files of shared/ and packages from ${where}`,
            at: place,
          });
        }
      }
    },
  }),
};
