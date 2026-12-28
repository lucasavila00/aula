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

/** The parts of each text that has a word of the search, by the text. */
export type FoundParts = ReadonlyMap<string, readonly TextPart[]>;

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
  /** The ids of its videos that have a word of the search that the title does not have. */
  readonly byId: ReadonlySet<string>;
}

export interface SearchResult {
  readonly projects: readonly ShownProject[];
  readonly found: FoundParts;
}

/** The first letter of a word can be the wrong one too, so the slice is the whole word. */
const WHOLE_WORD: [number, number] = [0, Infinity];

/** Accepts one wrong letter in a word of 5 letters or more, and none in a number. */
const fuzzy = new UFuzzy({
  unicode: true,
  interSplit: String.raw`[^\p{L}\p{N}]+`,
  intraChars: String.raw`[\p{L}\p{N}]`,
  // oxlint-disable-next-line typescript/no-unsafe-enum-assignment -- a `const enum` of a declaration file has no value to import
  intraMode: 1,
  intraRules: (word) => {
    const errors = /^\p{L}{5,}$/u.test(word) ? 1 : 0;
    return { intraSlice: WHOLE_WORD, intraIns: errors, intraSub: errors, intraTrn: errors, intraDel: errors };
  },
});

/** The text with each letter and its accent as one character, so a place in `plain(text)` is the same place here. */
const composed = (text: string): string => text.normalize("NFC");

/** The text with no accents and no capital letters. */
const plain = (text: string): string => UFuzzy.latinize(composed(text)).toLowerCase();

/** The words of the text of a search, with no accents and no capital letters. */
const wordsOf = (search: string): readonly string[] => [...new Set(plain(search).match(/[\p{L}\p{N}]+/gu) ?? [])];

/** True when each of `words` is in one of `texts`. */
const matches = (words: readonly string[], texts: readonly string[]): boolean => {
  const haystack = texts.map(plain);
  return words.every((word) => haystack.some((text) => text.includes(word)));
};

/** The parts of `text`: the first place of each of `words` in it, and the parts between them. */
function partsOf(text: string, words: readonly string[]): readonly TextPart[] {
  const whole = composed(text);
  const haystack = plain(text);
  const places = words.flatMap((word) => {
    const at = haystack.indexOf(word);
    return at === -1 ? [] : [{ from: at, to: at + word.length }];
  });
  const edges = [...new Set([0, ...places.flatMap(({ from, to }) => [from, to]), whole.length])];
  const inOrder = edges.toSorted((a, b) => a - b);
  return inOrder.flatMap((from, n) => {
    const part = whole.slice(from, inOrder[n + 1]);
    return part === "" ? [] : [{ text: part, found: places.some((place) => place.from <= from && from < place.to) }];
  });
}

/** The forms of `word` in `texts`: the word. When no text has it, the parts of the texts that are the word with one wrong
 * letter. */
function formsOf(word: string, texts: readonly string[]): readonly string[] {
  if (matches([word], texts)) return [word];
  const haystack = texts.map(plain);
  const { idx, ranges } = fuzzy.info(fuzzy.filter(haystack, word) ?? [], haystack, word);
  return idx.flatMap((index, n) => {
    const [from, to] = ranges[n] ?? [];
    const form = haystack[index]?.slice(from, to) ?? "";
    return form === "" ? [] : [form];
  });
}

/** What the home page shows of `projects` for the text `search`. Each word of it must be in the name or the address of a
 * project, in the title of a playlist of it, or in the title or the id of a video of that playlist. */
export function searchProjects(projects: readonly ProjectRow[], search: string): SearchResult {
  const words = wordsOf(search);
  const texts = new Set(
    projects.flatMap(({ name, address, playlists }) => [
      name,
      address,
      ...playlists.flatMap(({ title, videos }) => [title, ...videos.flatMap((video) => [video.title, video.video])]),
    ]),
  );
  const forms = words.map((word) => formsOf(word, [...texts]));
  /** For each word, the texts that have it. */
  const having = forms.map(
    (ofWord) => new Set([...texts].filter((text) => ofWord.some((form) => matches([form], [text])))),
  );
  /** The numbers of the words that are in one of `some`. */
  const wordsIn = (...some: readonly string[]): readonly number[] =>
    [...having.keys()].filter((word) => some.some((text) => having[word]?.has(text)));
  /** True when `own` has a word, and `own` and `around` have all the words. */
  const hasAll = (own: readonly number[], ...around: readonly number[]): boolean =>
    own.length > 0 && new Set([...own, ...around]).size === words.length;

  /** True when `own` has a word that `title` does not have. */
  const tellsMore = (own: string, title: string): boolean =>
    having.some((ofWord) => ofWord.has(own) && !ofWord.has(title));

  const shown = projects.flatMap((project): readonly ShownProject[] => {
    const ofProject = wordsIn(project.name, project.address);
    const whole = ofProject.length === words.length;
    const playlists = project.playlists.flatMap((playlist, at): readonly ShownPlaylist[] => {
      const ofPlaylist = wordsIn(playlist.title);
      if ((whole && at < FIRST_PLAYLISTS) || hasAll(ofPlaylist, ...ofProject))
        return [{ playlist, videos: playlist.videos }];
      const videos = playlist.videos.filter((video) =>
        hasAll(wordsIn(video.title, video.video), ...ofPlaylist, ...ofProject),
      );
      return videos.length === 0 ? [] : [{ playlist, videos }];
    });
    if (!whole && playlists.length === 0) return [];
    const byId = playlists.flatMap(({ videos }) => videos.filter((one) => tellsMore(one.video, one.title)));
    return [
      {
        project,
        playlists,
        more: whole && playlists.length < project.playlists.length,
        byAddress: tellsMore(project.address, project.name),
        byId: new Set(byId.map((one) => one.video)),
      },
    ];
  });

  const found = new Map(
    [...texts].flatMap((text) =>
      having.some((ofWord) => ofWord.has(text)) ? [[text, partsOf(text, forms.flat())] as const] : [],
    ),
  );
  return { projects: shown, found };
}
