// The rules of the files of the repository: their names, where each module goes, and what each module
// imports. One call with the facts of the repository.

import { matchesGlob, type NoOptions, type RepositoryFacts, type Rule } from "@beff/aula";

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
  /** The style of the names that match each glob pattern of a path from the folder of `aula.json`. A
   * pattern that ends with `/` is for folders, and each other pattern is for files. The last pattern
   * that matches applies. A name that matches no pattern has no check. */
  readonly names: Readonly<Record<string, NameStyle>>;
};

/** `file-names`: the name of a file (before its first dot) or of a folder does not have its style. */
export const fileNames: Rule<FileNamesOptions> = {
  summary: "The name of a file or a folder does not have the style of its pattern.",
  options: {
    names: {
      "**/": "kebab-case",
      "**": "kebab-case",
      "**/*.{ttf,otf}": "any",
      "**/{README,CHANGELOG,LICENSE,NOTICE,AGENTS,CLAUDE,SKILL,GUIDE,OFL}*": "any",
    },
  },
  create({ names }) {
    const patterns = Object.entries(names).toReversed();
    return {
      repository({ files }, report) {
        const unknown = patterns.filter(([, style]) => style !== "any" && !Object.hasOwn(STYLES, style));
        for (const [pattern, style] of unknown) {
          report({
            message: `the pattern ${pattern} has the style ${JSON.stringify(style)}, which is not a style`,
            hint: `give the pattern one of these: ${[...Object.keys(STYLES), "any"].join(", ")}`,
          });
        }
        if (unknown.length > 0) return;
        for (const { path, kind, place } of files) {
          const found = patterns.find(
            ([pattern]) =>
              pattern.endsWith("/") === (kind === "folder") && matchesGlob(pattern.replace(/\/$/, ""), path),
          );
          if (found == null || found[1] === "any") continue;
          const [pattern, style] = found;
          const name = path.slice(path.lastIndexOf("/") + 1);
          const dot = kind === "folder" ? -1 : name.indexOf(".");
          const stem = (dot < 0 ? name : name.slice(0, dot)).normalize("NFC");
          if (STYLES[style].has.test(stem)) continue;
          const better = STYLES[style].of(wordsOf(stem));
          report({
            message: `the ${kind} name ${name} is not ${style} (the pattern ${pattern})`,
            hint: better === "" ? `give it a ${style} name` : `rename it to ${better}${dot < 0 ? "" : name.slice(dot)}`,
            at: place,
          });
        }
      },
    };
  },
};

type Video = RepositoryFacts["videos"][number];

/** The folder of `path`, or null when it is directly in the folder of `aula.json`. */
const folderOf = (path: string): string | null | undefined =>
  path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : null;

const isShared = (path: string): boolean => path.startsWith("shared/");

/** The video that has the module `path`: its own module or chapter, or the one with the nearest folder
 * around it. */
function videoOf(videos: readonly Video[], path: string): Video | null | undefined {
  const own = videos.find(({ module, chapters }) => [module, ...chapters].some((one) => one.path === path));
  if (own != null) return own;
  const depth = (video: Video): number => folderOf(video.module.path)?.length ?? 0;
  return videos
    .filter(({ module }) => {
      const folder = folderOf(module.path);
      return folder != null && path.startsWith(`${folder}/`);
    })
    .toSorted((a, b) => depth(b) - depth(a))[0];
}

/** `repository-layout`: a module is not at its place. A repository of one video has no layout. */
export const repositoryLayout: Rule<NoOptions> = {
  summary: "A module of a series or a library is not in the folder of its video or in `shared/`.",
  options: {},
  create: () => ({
    repository({ singleVideo, entry, theme, modules, videos }, report) {
      if (singleVideo) return;
      for (const { id, module, chapters } of videos) {
        if (!`/${module.path}`.endsWith(`/${id}/index.ts`)) {
          report({
            message: `video ${id}: the video module ${module.path} is not ${id}/index.ts`,
            hint: `move the video module to ${id}/index.ts`,
            at: module.place,
          });
        }
        const folder = folderOf(module.path);
        const into = folder == null ? "the video folder" : `${folder}/`;
        for (const chapter of chapters) {
          if (folderOf(chapter.path) === folder) continue;
          report({
            message: `video ${id}: the chapter module ${chapter.path} is not directly in ${into}`,
            hint: `move the chapter module into ${into}`,
            at: chapter.place,
          });
        }
      }
      for (const { path, place } of modules) {
        if (path === entry || path === theme || isShared(path) || videoOf(videos, path) != null) continue;
        report({
          message: `the module ${path} is not in a video folder or shared/`,
          hint: "move it into shared/ or the folder of a video, or make it the entry or the theme",
          at: place,
        });
      }
    },
  }),
};

/** `repository-import`: a module imports a module that it must not use. A repository of one video has
 * no layout. */
export const repositoryImport: Rule<NoOptions> = {
  summary: "A module of a video imports another video, or `shared/` or the theme imports a module that is not shared.",
  options: {},
  create: () => ({
    repository({ singleVideo, entry, theme, videos, imports }, report) {
      if (singleVideo) return;
      for (const { from, to, place } of imports) {
        if (from === entry || isShared(to)) continue;
        const video = from === theme ? undefined : videoOf(videos, from);
        if (video != null) {
          const folder = folderOf(video.module.path);
          if (folder == null ? !to.includes("/") : to.startsWith(`${folder}/`)) continue;
          const own = folder == null ? "its video folder" : `${folder}/`;
          report({
            message: `video ${video.id}: the module ${from} imports ${to}, outside ${own} and shared/`,
            hint: `import only files of ${own}, shared/ and packages`,
            at: place,
          });
        } else if (from === theme || isShared(from)) {
          const [kind, where] = from === theme ? ["theme", "the theme"] : ["shared", "shared/"];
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
