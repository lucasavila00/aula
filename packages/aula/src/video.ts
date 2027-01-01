// The videos of a run. `aula.json` gives all of a video but its chapters, its thumbnail and its theme parts, which are code.
// Everything else is derived in one place, `resolveVideo`. The theme of a video (#1157, #1433) is `m.theme`, then the part of
// the project, then that of its playlist, then its own part. Its narrator is the initial voice (ADR 22), and
// its notice is only the one its author wrote: the voice that speaks and its notice are chosen at
// the narration step (`renderChapter`, the build, `aula export`). A change of any input resolves again: no derived value is
// kept and patched.
// Apart from `engine.ts`: the default theme holds the default card, which is made of the classes
// of the engine.
import {
  type Asset,
  AulaError,
  DEFAULT_VOICES,
  error,
  importUserModule,
  ownModule,
  propertyOf,
  type FilePlace,
} from "aula-engine";
import type { NarrationLanguage } from "aula-contract";
import { type AulaChapter, INTRO_ID, isAulaChapter, isAulaIntro, type Weight } from "./engine.ts";
import type { Rule } from "./rules.ts";
import { theme as defaultTheme, mergeTheme, mergeThemeFiles, type Theme, type ThemeFile, type Track } from "./theme.ts";

// A frame of this module is never the line of a use.
ownModule(new Error("video.ts"));

/** A font file of the project: one face of a family. */
export interface FontFile {
  /** The name of the family, as texts give it in `font`. */
  family: string;
  /** The TTF or OTF file: an imported file (`import serif from "./fonts/NotoSerif.ttf"`). aula
   * does not read WOFF or WOFF2 files: convert them to TTF or OTF. */
  file: Asset;
  /** The weight of this face: a Pango name or a number from 1 to 1000. The default is 400
   * (`m.NORMAL`) for a static file, and every weight of the weight axis (`wght`) for a variable
   * file; a weight given for a variable file pins the file to that weight. */
  weight?: Weight | null | undefined;
  /** `"italic"` for the italic face of the weight. An italic text in a project family needs an
   * italic face of its weight: an italic file, or a variable file with an italic axis (`ital` or
   * `slnt`). The default is `"normal"`. */
  style?: "normal" | "italic" | null | undefined;
}

/** A chapter or a thumbnail of `aula.json`: its module loads when a step needs it (ADR 16). */
export interface VideoPart {
  /** The path of the module, from the folder of `aula.json`. */
  readonly file: string;
  /** Imports the module, and gives its exports. */
  readonly load: () => Promise<unknown>;
}

/** The error of the default export of `part`, which must be the result of `name`. */
const badPart = (part: VideoPart, name: string): AulaError =>
  new AulaError(
    error(`the default export of the module is not an ${name}`, {
      code: "bad-module",
      hint: `write \`export default ${name}(…)\` in the module: aula.json lists it`,
    }),
    null,
    { id: part.file, line: 1, col: 0 },
  );

/** What `aula.json` gives a video: `resolveVideo` derives the video of a run from it. */
export interface VideoInputs {
  /** The `localId` of the video, a local reference: its name in `aula check`, its `--video` name and its URL in one build of the
   * site (`/<localId>/`). */
  readonly localId: string;
  /** The title: the card of the intro (chapter 0), spoken first. */
  readonly title: string;
  /** The place of the title in `aula.json`: that of each error of the video that
   * no module has. */
  readonly place: FilePlace;
  /** The seed of the music: it picks one take of each instrument of aula's stem library, with a fixed hash. None: the video
   * has no music. */
  readonly seed?: string | null | undefined;
  /** The theme parts: that of the project, that of the playlist, then that of the video. The later one wins. */
  readonly themes: readonly ThemeFile[];
  readonly thumbnail: VideoPart;
  /** The module of the intro. None: the intro is only the title. */
  readonly intro?: VideoPart | null | undefined;
  /** The chapters, in order. */
  readonly chapters: readonly VideoPart[];
  /** The language of the project. */
  readonly language: NarrationLanguage;
  /** The `warningsAreErrors` field: `aula check` reports each warning
   * as an error. */
  readonly warningsAreErrors: boolean;
}

/** One video of a run, with its chapters not loaded: `resolveChapters` gives the `ResolvedVideo`. */
export interface LazyVideo extends Omit<VideoInputs, "seed" | "themes"> {
  /** The complete theme. Its narrator is the initial voice and its notice only the notice of the video. */
  readonly theme: Theme;
  /** The music of the video: `false`, or its seed and the track of its theme. */
  readonly music: false | { readonly seed: string; readonly track: Track };
}

/** One video of a run with its chapters loaded (`resolveChapters`): the chapter runs take it. */
export interface ResolvedVideo extends Omit<LazyVideo, "intro" | "chapters"> {
  /** The chapters, in order: the intro, then the default exports of the chapter modules. The index of a chapter is its number.
   * A chapter that is not loaded keeps its place: its run throws (`unloaded`). */
  readonly chapters: readonly AulaChapter[];
  /** The numbers of the chapters that are not loaded: not asked for, or their module did not load. */
  readonly unloaded: ReadonlySet<number>;
}

/** The chapter `number` that is not loaded: its id is its number, and its run throws `thrown`. */
function unloadedChapter(number: number, thrown: unknown): AulaChapter {
  const call = new Error("AulaChapter");
  return {
    _tag: "AulaChapter",
    id: number === 0 ? INTRO_ID : String(number),
    heading: "",
    headingParts: [],
    headingCall: call,
    call,
    metaphor: "",
    ambientMotion: "off",
    timeline: () => {
      throw thrown;
    },
  };
}

/** A chapter, or the error of its module: it does not load, or its default export is another value. */
type LoadedChapter = AulaChapter | { readonly thrown: unknown };

/** The intro of `video`: the chapter whose heading is the title. With no module, it has only the title, and its place is that
 * of the title in `aula.json`. */
async function loadIntro({ title, place, intro }: LazyVideo): Promise<LoadedChapter> {
  const heading = { id: INTRO_ID, heading: title, headingParts: [{ text: title }] };
  if (intro == null) {
    const none = { metaphor: "", ambientMotion: "off", timeline: () => [] } as const;
    return { _tag: "AulaChapter", ...heading, ...none, headingCall: place, call: place };
  }
  const loaded = await importUserModule(intro.load);
  if (loaded._tag === "Left") return { thrown: loaded.left };
  const made = propertyOf(loaded.right, "default");
  if (!isAulaIntro(made)) return { thrown: badPart(intro, "AulaIntro") };
  return { ...made, _tag: "AulaChapter", ...heading, headingCall: made.call };
}

/** The chapter of `part`. */
async function loadChapter(part: VideoPart): Promise<LoadedChapter> {
  const loaded = await importUserModule(part.load);
  if (loaded._tag === "Left") return { thrown: loaded.left };
  const chapter = propertyOf(loaded.right, "default");
  return isAulaChapter(chapter) ? chapter : { thrown: badPart(part, "AulaChapter") };
}

/** `video` with its chapters: it loads each chapter of `only` (numbers, 0 is the intro; every
 * chapter when null). A chapter that is not asked for, or whose module does not load, keeps its
 * place (`unloaded`): its run throws, so its error is a finding of that chapter alone. Two loaded
 * chapters with one id throw. */
export async function resolveChapters(
  video: LazyVideo,
  only?: readonly number[] | null | undefined,
): Promise<ResolvedVideo> {
  const notAsked = new Error(`chapter not loaded: aula asked for chapters ${String(only)} only`);
  const chapters = await Promise.all(
    [null, ...video.chapters].map(async (part, number): Promise<LoadedChapter> => {
      if (only != null && !only.includes(number)) return { thrown: notAsked };
      return part == null ? await loadIntro(video) : await loadChapter(part);
    }),
  );
  const unloaded = new Set(chapters.flatMap((chapter, i) => ("thrown" in chapter ? [i] : [])));
  const seen = new Map<string, string>();
  for (const chapter of chapters) {
    if ("thrown" in chapter) continue;
    const { id, heading } = chapter;
    const first = seen.get(id);
    if (first != null) {
      throw new AulaError(
        error(
          `two chapters of the video have the id ${JSON.stringify(id)}: ${JSON.stringify(first)} and ${JSON.stringify(heading)}`,
          { code: "id-duplicate", hint: "give each chapter its own id" },
        ),
        null,
        video.place,
      );
    }
    seen.set(id, heading);
  }
  const { intro: _intro, ...of } = video;
  return {
    ...of,
    chapters: chapters.map((chapter, i) => ("thrown" in chapter ? unloadedChapter(i, chapter.thrown) : chapter)),
    unloaded,
  };
}

/** True for a rule: an object of its `options` and its `create` function. */
const isRule = (v: unknown): v is Rule =>
  typeof v === "object" && v != null && !Array.isArray(v) && typeof Reflect.get(v, "create") === "function";

/** The edit distance of `a` and `b`. */
function distance(a: string, b: string): number {
  const row = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    let diagonal = row[0] ?? 0;
    row[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const above = row[j] ?? 0;
      row[j] = Math.min(above + 1, (row[j - 1] ?? 0) + 1, diagonal + (a[i - 1] === b[j - 1] ? 0 : 1));
      diagonal = above;
    }
  }
  return row[b.length] ?? 0;
}

/** The rule id of `ids` nearest to `id` (the first, in the order of the record, of the nearest). */
function nearest(id: string, ids: readonly string[]): string {
  let best = "";
  let bestDistance = Number.POSITIVE_INFINITY;
  for (const candidate of ids) {
    const d = distance(id, candidate);
    if (d < bestDistance) {
      best = candidate;
      bestDistance = d;
    }
  }
  return best;
}

/** Throws when `theme` has an entry of `rules` that is still a setting: the id has no rule. The error is in the first of
 * `files` that has the setting. */
function checkRules(theme: Theme, files: readonly ThemeFile[]): void {
  const entries: readonly (readonly [string, unknown])[] = Object.entries(theme.rules);
  const ids = entries.filter(([, value]) => isRule(value)).map(([id]) => id);
  for (const [id, value] of entries) {
    if (isRule(value)) continue;
    const from = files.find(({ part }) => Object.hasOwn(part.rules ?? {}, id));
    const near = nearest(id, ids);
    const guess = near === "" ? "" : `; did you mean ${JSON.stringify(near)}?`;
    throw new AulaError(
      error(`theme.rules: unknown rule id ${JSON.stringify(id)}${guess}`, {
        code: "api-error",
        hint: "give a rule in the theme, or correct the id",
      }),
      null,
      from == null ? null : { id: from.id, line: 1, col: 0 },
    );
  }
}

/** The video of `inputs`. */
export function resolveVideo({ seed, themes, ...video }: VideoInputs): LazyVideo {
  const narrator = { narration: { narrator: DEFAULT_VOICES[video.language] } };
  const theme = mergeThemeFiles(mergeTheme(defaultTheme, narrator), themes);
  checkRules(theme, themes);
  return { ...video, theme, music: seed == null ? false : { seed, track: theme.music.track } };
}
