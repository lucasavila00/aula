// The search of the home page of an organization: which projects, playlists and videos it shows for a text, and
// which parts of their texts the page highlights. With no text, it gives the page with no search. No I/O and no React.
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

/** The places of `word` in each of `texts`, by the text: the word as it is. When no text has it, the word with one
 * wrong letter. */
function placesOf(word: string, texts: readonly string[]): ReadonlyMap<string, readonly [number, number]> {
  const places = new Map<string, readonly [number, number]>();
  const haystack = texts.map(plain);
  for (const [n, text] of texts.entries()) {
    const at = haystack[n]?.indexOf(word) ?? -1;
    if (at !== -1) places.set(text, [at, at + word.length]);
  }
  if (places.size > 0) return places;
  const { idx, ranges } = fuzzy.info(fuzzy.filter(haystack, word) ?? [], haystack, word);
  for (const [n, index] of idx.entries()) {
    const text = texts[index];
    const [from, to] = ranges[n] ?? [];
    if (text != null && from != null && to != null) places.set(text, [from, to]);
  }
  return places;
}

/** The words of the text of a search. */
const wordsOf = (search: string): readonly string[] => [...new Set(plain(search).match(/[\p{L}\p{N}]+/gu) ?? [])];

/** The items of a list that match the search: each word of it is in one of the texts of the item. */
export function searchList<Item>(
  items: readonly Item[],
  textsOf: (item: Item) => readonly string[],
  search: string,
): readonly Item[] {
  const all = [...new Set(items.flatMap(textsOf))];
  const places = wordsOf(search).map((word) => placesOf(word, all));
  return items.filter((item) => places.every((ofWord) => textsOf(item).some((text) => ofWord.has(text))));
}

/** The parts of `text`: those in one of `places`, and those between them. */
function partsOf(text: string, places: readonly (readonly [number, number])[]): readonly TextPart[] {
  const parts: TextPart[] = [];
  const whole = composed(text);
  const edges = [...new Set([0, ...places.flat(), whole.length])].toSorted((a, b) => a - b);
  for (const [n, from] of edges.entries()) {
    const part = whole.slice(from, edges[n + 1]);
    if (part !== "") parts.push({ text: part, found: places.some(([start, end]) => start <= from && from < end) });
  }
  return parts;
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
  const places = words.map((word) => placesOf(word, [...texts]));
  /** The numbers of the words that are in one of `some`. */
  const wordsIn = (...some: readonly string[]): readonly number[] =>
    [...places.keys()].filter((word) => some.some((text) => places[word]?.has(text)));
  /** True when `own` has a word, and `own` and `around` have all the words. */
  const matches = (own: readonly number[], ...around: readonly number[]): boolean =>
    own.length > 0 && new Set([...own, ...around]).size === words.length;

  /** True when `own` has a word that `title` does not have. */
  const tellsMore = (own: string, title: string): boolean =>
    places.some((ofWord) => ofWord.has(own) && !ofWord.has(title));

  const shown = projects.flatMap((project): readonly ShownProject[] => {
    const ofProject = wordsIn(project.name, project.address);
    const whole = ofProject.length === words.length;
    const playlists = project.playlists.flatMap((playlist, at): readonly ShownPlaylist[] => {
      const ofPlaylist = wordsIn(playlist.title);
      if ((whole && at < FIRST_PLAYLISTS) || matches(ofPlaylist, ...ofProject))
        return [{ playlist, videos: playlist.videos }];
      const videos = playlist.videos.filter((video) =>
        matches(wordsIn(video.title, video.video), ...ofPlaylist, ...ofProject),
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

  const found = new Map<string, readonly TextPart[]>();
  for (const text of texts) {
    const ofText = places.flatMap((ofWord) => {
      const place = ofWord.get(text);
      return place == null ? [] : [place];
    });
    if (ofText.length > 0) found.set(text, partsOf(text, ofText));
  }
  return { projects: shown, found };
}
