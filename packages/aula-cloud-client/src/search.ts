// The search of the lists: the words of a text, whether an item matches them, and which parts of its texts the page
// highlights. `searchProjects` is the search of the home page of an organization. With no text, each item matches. No I/O and
// no React.
import UFuzzy from "@leeoniya/ufuzzy";

import type { Playlist, ProjectRow, PublishedVideo } from "./generated/contract.ts";

/** A home page shows this number of playlists of a project. The page of the project has all of them. */
export const FIRST_PLAYLISTS = 2;

/** A part of a text: the search found it, or not. */
interface TextPart {
  readonly text: string;
  readonly found: boolean;
}

/** A playlist that shows, with all its videos or some of them, in their order. */
export interface ShownPlaylist {
  readonly playlist: Playlist;
  readonly videos: readonly PublishedVideo[];
}

/** A project that shows, with some of its playlists, in their order. */
export interface ShownProject {
  readonly project: ProjectRow;
  readonly playlists: readonly ShownPlaylist[];
  /** The project shows as without a search, and it has more playlists than those that show. */
  readonly more: boolean;
  /** Its address has a word of the search that its name does not have. */
  readonly byAddress: boolean;
  /** The `localId`s of its videos that have a word of the search that the title does not have. */
  readonly byLocalId: ReadonlySet<string>;
}

export interface SearchResult {
  readonly projects: readonly ShownProject[];
  /** The words that the page marks: each word of the search, or the word with one wrong character. */
  readonly words: readonly SearchWord[];
}

/** A word of a search: with no accents and no capital letters, or the pattern of what the search of the home page accepts for it. */
export type SearchWord = string | RegExp;

/** The text with each letter and its accent as one character, so a place in `plain(text)` is the same place here. */
const composed = (text: string): string => text.normalize("NFC");

/** The text with no accents and no capital letters. */
const plain = (text: string): string => UFuzzy.latinize(composed(text)).toLowerCase();

/** The words of the text of a search, with no accents and no capital letters. */
export const wordsOf = (search: string): readonly string[] => [
  ...new Set(plain(search).match(/[\p{L}\p{N}]+/gu) ?? []),
];

/** True when each of `words` is in one of `texts`. */
export const matches = (words: readonly string[], texts: readonly string[]): boolean => {
  const haystack = texts.map(plain);
  return words.every((word) => haystack.some((text) => text.includes(word)));
};

/** The parts of `text`: the first place of each of `words` in it, and the parts between them. */
export function partsOf(text: string, words: readonly SearchWord[]): readonly TextPart[] {
  const whole = composed(text);
  const haystack = plain(text);
  const places = words.flatMap((word) => {
    const found = haystack.match(word);
    return found?.index == null ? [] : [{ from: found.index, to: found.index + found[0].length }];
  });
  const edges = [...new Set([0, ...places.flatMap(({ from, to }) => [from, to]), whole.length])];
  const inOrder = edges.toSorted((a, b) => a - b);
  return inOrder.flatMap((from, n) => {
    const part = whole.slice(from, inOrder[n + 1]);
    return part === "" ? [] : [{ text: part, found: places.some((place) => place.from <= from && from < place.to) }];
  });
}

/** `word` with one wrong character: another one, one more, one less, or two in the wrong order. */
function withOneWrong(word: string): RegExp {
  const characters = Array.from(word);
  const any = String.raw`[\p{L}\p{N}]`;
  const forms = characters.flatMap((character, n) => {
    const before = characters.slice(0, n).join("");
    const after = characters.slice(n + 1).join("");
    const [next = "", ...rest] = characters.slice(n + 1);
    return [
      before + any + after,
      before + any + character + after,
      before + next + character + rest.join(""),
      before + after,
    ];
  });
  return new RegExp(forms.join("|"), "u");
}

/** What the home page shows of `projects` for the text `search`. Each word of it must be in the name or the address of a
 * project, in the title of a playlist of it, or in the title or the `localId` of a video of that playlist. */
export function searchProjects(projects: readonly ProjectRow[], search: string): SearchResult {
  const words = wordsOf(search);
  const texts = new Set(
    projects.flatMap(({ name, address, playlists }) => [
      name,
      address,
      ...playlists.flatMap(({ title, videos }) => [title, ...videos.flatMap((video) => [video.title, video.localId])]),
    ]),
  );
  /** For each word, the texts that have it. When no text has it, those that have it with one wrong character. */
  const found = words.map((word) => {
    const having = (pattern: RegExp) => new Set([...texts].filter((text) => pattern.test(plain(text))));
    const asTyped = new RegExp(word, "u");
    const exact = having(asTyped);
    if (exact.size > 0) return { pattern: asTyped, texts: exact };
    const pattern = withOneWrong(word);
    return { pattern, texts: having(pattern) };
  });
  /** The numbers of the words that are in one of `some`. */
  const wordsIn = (...some: readonly string[]): readonly number[] =>
    [...found.keys()].filter((word) => some.some((text) => found[word]?.texts.has(text)));
  /** True when `own` has a word, and `own` and `around` have all the words. */
  const hasAll = (own: readonly number[], ...around: readonly number[]): boolean =>
    own.length > 0 && new Set([...own, ...around]).size === words.length;

  /** True when `own` has a word that `title` does not have. */
  const tellsMore = (own: string, title: string): boolean =>
    found.some((word) => word.texts.has(own) && !word.texts.has(title));

  const shown = projects.flatMap((project): readonly ShownProject[] => {
    const ofProject = wordsIn(project.name, project.address);
    const whole = ofProject.length === words.length;
    const playlists = project.playlists.flatMap((playlist, at): readonly ShownPlaylist[] => {
      const ofPlaylist = wordsIn(playlist.title);
      if ((whole && at < FIRST_PLAYLISTS) || hasAll(ofPlaylist, ...ofProject))
        return [{ playlist, videos: playlist.videos }];
      const videos = playlist.videos.filter((video) =>
        hasAll(wordsIn(video.title, video.localId), ...ofPlaylist, ...ofProject),
      );
      return videos.length === 0 ? [] : [{ playlist, videos }];
    });
    if (!whole && playlists.length === 0) return [];
    const byLocalId = playlists.flatMap(({ videos }) => videos.filter((one) => tellsMore(one.localId, one.title)));
    return [
      {
        project,
        playlists,
        more: whole && playlists.length < project.playlists.length,
        byAddress: tellsMore(project.address, project.name),
        byLocalId: new Set(byLocalId.map((one) => one.localId)),
      },
    ];
  });

  return { projects: shown, words: found.map(({ pattern }) => pattern) };
}
