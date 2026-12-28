// The video (#1003): `AulaVideo` keeps only what its author wrote (#1461). `aula.json` lists the videos of
// a project: it gives each one its id, its playlist and the theme parts of the project and of the playlist.
// Everything else is derived in one place, `resolveVideo`, from the video and the inputs of the run
// (`VideoInputs`). The theme of a video (#1157, #1433) is `m.theme`, then the part of the project, then that of
// its playlist, then its own part. Its narrator is the initial voice (ADR 22), and
// its notice is only the one its author wrote: the voice that speaks and its notice are chosen at
// the narration step (`renderChapter`, the build, `aula export`). Only `aula.json` gives
// the warnings-are-errors mode (#1409). A change of any input resolves again: no derived value is
// kept and patched.
// Apart from `engine.ts`: the default theme holds the default card, which is made of the classes
// of the engine.
import {
  type Asset,
  ownModule,
  AulaError,
  fault,
  importUserModule,
  propertyOf,
  type SayPart,
  type NarrationLanguage,
} from "aula-engine";
import {
  type AulaChapter,
  checkUnique,
  hasTag,
  isAulaChapter,
  type SayTimelineItem,
  spokenField,
  type Weight,
} from "./engine.ts";
import { runDefaultVoice } from "./run-engine.ts";
import type { AulaThumbnail, Lazy } from "./thumbnail.ts";
import type { Rule } from "./rules.ts";
import { checkThemePart, theme as defaultTheme, mergeTheme, type Theme, type ThemePart, type Track } from "./theme.ts";

// A frame of this module is never the line of a use: an error of a font file is at the line of
// the `AulaVideo` call.
ownModule(new Error("video.ts"));

/** The fields of `AulaVideo`. Its id is in `aula.json`. */
interface AulaVideoFields {
  /** The title of the video: the title card (chapter 0), spoken first. A ``say`…` ``, like each text
   * that the narrator speaks. aula derives nothing from it. The title card shows the written
   * text, and the narrator speaks the reading of each `pronounce`. */
  title: SayTimelineItem;
  /** The storyboard header: recurring objects, symbols and colour rules. */
  storyboard?: string | null | undefined;
  /** The house style of the video: its part of a theme. For each field, the video's value wins,
   * then the theme of its playlist, then the theme of the project (both in `aula.json`),
   * then `m.theme` (`resolveVideo`). The font files, the words of
   * the lexicon and the rules (`rules`) add up. */
  theme?: ThemePart | null | undefined;
  /** The chapters, in order, as lazy parts (ADR 16): `() => import("./chapter.ts")` for each, a
   * module whose default export is an `AulaChapter`. The page loads a chapter only when it plays
   * the video. */
  chapters: readonly Lazy<AulaChapter>[];
  /** The picture of the video in the lists of the site, as a lazy part (ADR 16):
   * `() => import("./thumbnail.ts")`, a module whose default export is
   * `AulaThumbnail((theme) => m.Mobject)`. It imports only what it draws, never a chapter. aula
   * puts the one mobject on `theme.picture.background` in the 16:9 frame of a chapter and draws
   * one frame, in the browser, when its card shows. Required. */
  thumbnail: Lazy<AulaThumbnail>;
  /** The music bed under the narration: `false` for no music, or `{ seed: "…" }` for aula's bed.
   * Required: there is no default. The seed picks one take of each instrument of aula's stem
   * library, with a fixed hash; it has no other meaning, so a change of the seed is safe. In one
   * version of aula, the same seed gives the same bed. A new stem library can give a seed
   * another bed. */
  music: Music;
}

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

/** The music of a project: `false` (none), or `{ seed }` (aula's bed, picked by the seed). */
type Music = false | { readonly seed: string };

/** The music of a resolved video: `false` (none), or its seed and the track of its theme. */
type ResolvedMusic = false | { readonly seed: string; readonly track: Track };

/** The fields of `AulaVideo` with a seed of type `S`: an empty seed is a type error. */
type AulaVideoFieldsOf<S extends string> = Omit<AulaVideoFields, "music"> & {
  music: false | { readonly seed: S extends "" ? never : S };
};

/** What `AulaVideo` returns: a plain object with the tag `"AulaVideo"`. */
export interface AulaVideo extends Required<Omit<AulaVideoFields, "theme" | "title">> {
  /** The part of a theme that the video gives itself (`AulaVideo({ theme })`), `{}` for none. */
  readonly theme: ThemePart;
  /** The title as written: the title card, the list of videos and `aula timeline` show it. */
  readonly title: string;
  /** The parts of the title's `say`. */
  readonly titleParts: readonly SayPart[];
  /** The call of the title's `say` (its line). */
  readonly titleCall: Error;
  /** The kind of the value: aula recognizes a video only by this tag (`isAulaVideo`). */
  readonly _tag: "AulaVideo";
  /** The AulaVideo call: its second frame is the project module (`definedAt` in
   * the run helpers). */
  readonly call: Error;
}

/** The fields that a video has. */
const VIDEO_KEYS: readonly (keyof AulaVideoFields)[] = [
  "title",
  "storyboard",
  "theme",
  "chapters",
  "thumbnail",
  "music",
];

/** `export default AulaVideo({ title, storyboard, theme, music, thumbnail, chapters })`:
 * one video. Makes no engine call. */
export function AulaVideo<S extends string>(fields: AulaVideoFieldsOf<S>): AulaVideo {
  const call = new Error("AulaVideo");
  for (const key of Object.keys(fields)) {
    if (!(VIDEO_KEYS as readonly string[]).includes(key)) {
      fault(`AulaVideo: a video has no field ${key}`, `give only ${VIDEO_KEYS.join(", ")}`);
    }
  }
  const title = spokenField("AulaVideo", "title", fields.title, call);
  checkMusic(fields.music);
  checkThumbnail(fields.thumbnail, call);
  checkThemePart("AulaVideo", fields.theme, call, "theme");
  const given: unknown = fields.chapters;
  if (!Array.isArray(given) || !(given as readonly unknown[]).every((chapter) => typeof chapter === "function")) {
    fault("AulaVideo: chapters must be a list of functions that import a chapter module", CHAPTERS_HINT);
  }
  return {
    storyboard: "",
    ...fields,
    _tag: "AulaVideo",
    theme: fields.theme ?? {},
    title: title.text,
    titleParts: title.parts,
    titleCall: title.call,
    call,
  };
}

/** How to write the chapters of a video. */
const CHAPTERS_HINT = 'chapters: [() => import("./first-chapter.ts"), () => import("./second-chapter.ts")]';

/** The error `thumbnail-missing` at the `AulaVideo` call when `thumbnail` is not a function. */
function checkThumbnail(thumbnail: unknown, call: Error): void {
  if (typeof thumbnail === "function") return;
  throw new AulaError(
    {
      severity: "error",
      code: "thumbnail-missing",
      message: "AulaVideo: the thumbnail field is required, and it is a function that imports a module",
      hint: 'write `thumbnail: () => import("./thumbnail.ts")`, and in that file `export default AulaThumbnail((theme) => m.Circle({ radius: 2, color: theme.picture.accent }))`',
      stack: [],
      related: [],
    },
    call,
  );
}

/** Faults when `music` is not `false` or `{ seed }` with a seed that is not empty. A project in
 * JavaScript, or a bundle, has no type check: this is the same rule at run time. */
function checkMusic(music: unknown): void {
  const usage = 'music: { seed: "my-video" } for aula\'s music bed, or music: false for no music';
  if (music === false) return;
  if (music == null) fault("AulaVideo: the music field is required", usage);
  const text =
    typeof music === "object" && music != null && Object.keys(music).length === 1 && "seed" in music
      ? music.seed
      : undefined;
  if (typeof text !== "string") fault("AulaVideo: music must be false or { seed: string }", usage);
  if (text.trim() === "") {
    fault(
      "AulaVideo: the seed of music is empty",
      'set a seed that is not empty, for example music: { seed: "my-video" }: it picks the bed',
    );
  }
}

/** True for an `AulaVideo`: an object with the tag `"AulaVideo"`. */
export function isAulaVideo(v: unknown): v is AulaVideo {
  return hasTag(v, "AulaVideo");
}

/** What `aula.json` gives a video: `resolveVideo` derives the video of a run from them and what its author wrote. */
export interface VideoInputs {
  /** The id of the video: its URL (`/<id>/`), its name in `aula check` and its `--video` name. */
  readonly id: string;
  /** The theme part of the project. */
  readonly projectTheme: ThemePart;
  /** The theme part of its playlist: null when the playlist has none. */
  readonly playlistTheme?: ThemePart | null | undefined;
  /** The language of the project. */
  readonly language: NarrationLanguage;
  /** The `warningsAreErrors` field: `aula check` reports each warning
   * as an error. */
  readonly warningsAreErrors: boolean;
}

/** One video of a run, derived from what its author wrote and the inputs (`resolveVideo`), with
 * its chapters not loaded: `resolveChapters` gives the `ResolvedVideo`. */
export interface LazyVideo extends Omit<AulaVideo, "_tag" | "theme" | "music"> {
  /** The kind of the value: a video that `resolveVideo` derived. */
  readonly _tag: "LazyVideo";
  /** Its id. */
  readonly id: string;
  /** The complete theme: `m.theme`, then the project's theme, then the theme of
   * its playlist, then its own part. Its narrator is the initial voice and its notice
   * only the notice of the video. */
  readonly theme: Theme;
  /** The music of the video: `false`, or its seed and the track of its theme. */
  readonly music: ResolvedMusic;
  /** The language of the narration: the project's. */
  readonly language: NarrationLanguage;
  /** The warnings-are-errors mode of the project's `aula.json`. */
  readonly warningsAreErrors: boolean;
}

/** One video of a run with its chapters loaded (`resolveChapters`): the chapter runs take it. */
export interface ResolvedVideo extends Omit<LazyVideo, "_tag" | "chapters"> {
  readonly _tag: "ResolvedVideo";
  /** The chapters, in order: the default exports of their chapter modules. A chapter that is not
   * loaded keeps its place: its run throws (`unloaded`). */
  readonly chapters: readonly AulaChapter[];
  /** The chapters (from 1) that are not loaded: not asked for, or their module did not load. */
  readonly unloaded: ReadonlySet<number>;
}

/** The chapter at `index` (from 1) of `video` that is not loaded: its id is its number, and its
 * run throws `thrown`, at the `AulaVideo` call when the error has no line of the author. */
function unloadedChapter(video: LazyVideo, index: number, thrown: unknown): AulaChapter {
  return {
    _tag: "AulaChapter",
    id: String(index),
    heading: "",
    headingParts: [],
    headingCall: video.call,
    call: video.call,
    metaphor: "",
    ambientMotion: "off",
    timeline: () => {
      throw thrown;
    },
  };
}

/** The chapter at `index` (from 1) of `video`: its thunk, called. A module that does not load, or
 * whose default export is not an `AulaChapter`, gives a chapter whose run throws that error. */
async function loadChapter(video: LazyVideo, index: number): Promise<AulaChapter | { readonly thrown: unknown }> {
  const loaded = await importUserModule(() => video.chapters[index - 1]?.() ?? fault(`no chapter ${String(index)}`));
  if (loaded._tag === "Left") return { thrown: loaded.left };
  const chapter = propertyOf(loaded.right, "default");
  if (isAulaChapter(chapter)) return chapter;
  return {
    thrown: new AulaError(
      {
        severity: "error",
        code: "api-error",
        message: "the chapter module has no AulaChapter as its default export",
        hint: `write \`export default AulaChapter({ ... })\` in the chapter module, and ${CHAPTERS_HINT}`,
        stack: [],
        related: [],
      },
      video.call,
    ),
  };
}

/** `video` with its chapters: it calls the thunk of each chapter of `only` (numbers from 1; every
 * chapter when null). A chapter that is not called, or whose module does not load, keeps its
 * place (`unloaded`): its run throws, so its error is a finding of that chapter alone. Two loaded
 * chapters with one id throw at the `AulaVideo` call. */
export async function resolveChapters(
  video: LazyVideo,
  only?: readonly number[] | null | undefined,
): Promise<ResolvedVideo> {
  const notAsked = new Error(`chapter not loaded: aula asked for chapters ${String(only)} only`);
  const chapters = await Promise.all(
    video.chapters.map(async (_, i) =>
      only == null || only.includes(i + 1) ? await loadChapter(video, i + 1) : { thrown: notAsked },
    ),
  );
  const unloaded = new Set(chapters.flatMap((chapter, i) => ("thrown" in chapter ? [i + 1] : [])));
  const loaded = chapters.flatMap((chapter) => ("thrown" in chapter ? [] : [chapter]));
  checkUnique(
    "AulaVideo",
    "chapters",
    loaded.map((c) => ({ id: c.id, title: c.heading })),
    video.call,
  );
  return {
    ...video,
    _tag: "ResolvedVideo",
    chapters: chapters.map((chapter, i) =>
      "thrown" in chapter ? unloadedChapter(video, i + 1, chapter.thrown) : chapter,
    ),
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

/** Faults when `theme` has an entry of `rules` that is still a setting: the id has no rule. */
function checkRules(theme: Theme, call: Error): void {
  const entries: readonly (readonly [string, unknown])[] = Object.entries(theme.rules);
  const ids = entries.filter(([, value]) => isRule(value)).map(([id]) => id);
  for (const [id, value] of entries) {
    if (isRule(value)) continue;
    const near = nearest(id, ids);
    throw new AulaError(
      {
        severity: "error",
        code: "api-error",
        message:
          near === ""
            ? `AulaVideo: theme.rules: unknown rule id ${JSON.stringify(id)}`
            : `AulaVideo: theme.rules: unknown rule id ${JSON.stringify(id)}; did you mean ${JSON.stringify(near)}?`,
        hint: "give a rule in the theme, or correct the id",
        stack: [],
        related: [],
      },
      call,
    );
  }
}

/** `video`, derived for `inputs`. */
export function resolveVideo(video: AulaVideo, inputs: VideoInputs): LazyVideo {
  const theme = mergeTheme(
    defaultTheme,
    { narration: { narrator: runDefaultVoice(inputs.language) } },
    inputs.projectTheme,
    inputs.playlistTheme ?? {},
    video.theme,
  );
  checkRules(theme, video.call);
  return {
    ...video,
    _tag: "LazyVideo",
    id: inputs.id,
    theme,
    music: video.music === false ? false : { seed: video.music.seed, track: theme.music.track },
    language: inputs.language,
    warningsAreErrors: inputs.warningsAreErrors,
  };
}
