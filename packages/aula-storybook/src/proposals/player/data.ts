// The data of the mock of the player (#2496): the videos of the happy path, with the chapters and the
// thumbnails that the stories of aula-cloud show, and the text of the player's own catalog.
import { fill, type Plural, plural, uiStrings } from "../../../../aula-player/src/ui-catalog/index.ts";
import { project, version } from "../../happy-path/data.ts";
import { PARAGRAPHS } from "./text.ts";

/** The text of the player, in English. */
export const STRINGS = uiStrings("en");

/** The words that the catalog of the player does not have yet. aula-cloud says "playlist", and the
 * player says "series": the mock says "playlist" in all places. */
export const WORDS = {
  nextPlaylist: "Next playlist",
  playlists: { one: "{count} playlist", other: "{count} playlists" },
  markdown: "Markdown",
  didNotLoad: "The app did not load.",
  rowDidNotLoad: "Did not load",
};

interface MockChapter {
  readonly title: string;
  /** The second where the chapter starts. */
  readonly start: number;
}

/** A view of a video. */
export type View = "video" | "article" | "slides" | "markdown";

export interface MockVideo {
  readonly id: string;
  readonly title: string;
  readonly description: string;
  readonly still: string;
  /** The views that the video has, in order. */
  readonly views: readonly View[];
  /** The title card, then each chapter. */
  readonly chapters: readonly MockChapter[];
}

export interface MockPlaylist {
  readonly id: string;
  readonly title: string;
  readonly videos: readonly MockVideo[];
}

/** The video that the pictures of the mock show, and the starts of its chapters in the player. */
const MAIN = "bank-funding-and-solvency";
const MAIN_STARTS = [0, 3, 90, 201, 300, 401];
/** The seconds of a title card. */
const TITLE_CARD = 3;

const DESCRIPTIONS: Readonly<Record<string, string>> = {
  [MAIN]: PARAGRAPHS[0]?.[0] ?? "",
  "bank-reserves": "A bank keeps a small part of each deposit. This is what the small part is for.",
  "compound-interest": "Interest earns interest. After thirty years, most of the money is interest.",
  "card-payment": "Two banks and a network agree in one second. The money moves later.",
  mortgage: "Each payment is the same, but at first most of it is interest.",
  "central-bank": "One rate changes the price of each loan in the country.",
  "equity-in-one-line": "What is left when the debts are paid.",
  "cash-is-not-profit": "A company can have a good year and no money in the bank.",
  "three-statements": "What a company owns, what it earned, and what came in.",
  "bond-prices": "A new bond with a better rate makes the old bond worth less.",
};

const built = version.current?.videos ?? [];

const chaptersOf = (id: string, title: string): readonly MockChapter[] => {
  const chapters = built.find((video) => video.id === id)?.chapters ?? [];
  return [
    { title, start: 0 },
    ...chapters.map((chapter, at) => ({
      title: chapter.heading,
      start: id === MAIN ? (MAIN_STARTS[at + 1] ?? 0) : TITLE_CARD + (chapter.start ?? 0),
    })),
  ];
};

const ALL_VIEWS: readonly View[] = ["video", "article", "slides", "markdown"];

export const PLAYLISTS: readonly MockPlaylist[] = project.series.map(({ title, videos }) => ({
  id: title,
  title,
  videos: videos.map((video) => ({
    id: video.video,
    title: video.title,
    description: DESCRIPTIONS[video.video] ?? "",
    still: video.still,
    views: video.video === MAIN ? ALL_VIEWS : ["video"],
    chapters: chaptersOf(video.video, video.title),
  })),
}));

/** The video of the pictures: only it has a text and slides in the mock. */
export const isMain = (video: MockVideo): boolean => video.id === MAIN;

/** The playlist at `at`, which is there. */
export function playlistAt(at: number): MockPlaylist {
  const playlist = PLAYLISTS[at];
  if (playlist == null) throw new Error(`the mock has no playlist ${String(at)}`);
  return playlist;
}

/** The video at `at` of `playlist`, which is there. */
export function videoAt(playlist: MockPlaylist, at: number): MockVideo {
  const video = playlist.videos[at];
  if (video == null) throw new Error(`the playlist ${playlist.title} has no video ${String(at)}`);
  return video;
}

/** "3 videos", "1 chapter": the count in the forms of the catalog. */
export const counted = (forms: Plural, count: number): string =>
  fill(plural(forms, count, STRINGS.language), { count });

/** The count of the chapters of `video`, without its title card. */
export const chapterCount = (video: MockVideo): string =>
  counted(STRINGS.library.chaptersCount, video.chapters.length - 1);
