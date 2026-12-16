// The video, the series and the library (#1003, #1642): `AulaVideo`, one project, `AulaSeries`, a
// playlist of videos, and `AulaLibrary`, the series of a site. Each keeps only what its author
// wrote (#1461).
// Everything else is derived in one place, `resolveVideos`, from them and the inputs of the run
// (`VideoInputs`: the root's theme and language, the voice that speaks, `--notice`). The theme of
// each video (#1157, #1433) is `m.theme`, then the root's theme, then the part of its library and
// of its series, then its own part; its narrator is the voice that speaks, and a
// non-commercial voice puts its notice first (#1438, #1460). The warnings-are-errors mode (#1409)
// resolves the same way: the video's value, else its series'. A change of any
// input resolves again: no derived value is kept and patched.
// Apart from `engine.ts`: the default theme holds the default card, which is made of the classes
// of the engine.
import { type Asset, ownModule, AulaError, fault, type SayPart, type NarrationLanguage, type Voice } from "aula-engine";
import {
  type AulaChapter,
  checkId,
  checkUnique,
  hasTag,
  isAulaChapter,
  type Mobject,
  type SayTimelineItem,
  spokenField,
  type Weight,
} from "./engine.ts";
import {
  checkThemePart,
  theme as defaultTheme,
  mergeTheme,
  type Theme,
  type ThemePart,
  type Track,
  trackOf,
  withVoiceNotice,
} from "./theme.ts";

// A frame of this module is never the line of a use: an error of a font file is at the line of
// the `AulaVideo` call.
ownModule(new Error("video.ts"));

/** The fields of `AulaVideo`: one project. */
export interface AulaVideoFields {
  /** The id of the video: lowercase letters and digits, in words joined by one `-`. It is the name of
   * the video: its URL (`/<id>/`), its line in `aula check` and its `--video` name. aula never
   * makes or changes an id. */
  id: string;
  /** The project title: the title card (chapter 0), spoken first. A ``say`…` ``, like each text
   * that the narrator speaks. aula derives nothing from it. The title card shows the written
   * text, and the narrator speaks the reading of each `pronounce`. */
  title: SayTimelineItem;
  /** The storyboard header: recurring objects, symbols and colour rules. */
  storyboard?: string | null | undefined;
  /** The house style of the video: its part of a theme. For each field, the video's value wins,
   * then its series, then its library, then the theme of the root's `aula.json`,
   * then `m.theme` (`resolveVideos`). The font files, the words of
   * the lexicon and the rules (`ruleSet`) add up. */
  theme?: ThemePart | null | undefined;
  /** The chapters, in order: the default exports of their chapter modules. */
  chapters: readonly AulaChapter[];
  /** The picture of the video in the lists of the site: one mobject (`m.VGroup` for more), made
   * from the theme of the video. aula puts it on `theme.picture.background` in the 16:9 frame of
   * a chapter and draws one frame, in the browser, when its card shows. It gets no scene: no
   * `play`, no `wait`, no narration and no heading. Do not write the title in it: the card shows
   * the title below. Required. */
  thumbnail: (theme: Theme) => Mobject;
  /** A project that is not complete. `aula check`, `aula web` and `aula site` skip it unless
   * you pass `--include-drafts`. The default is false. */
  draft?: boolean | null | undefined;
  /** Whether `aula check` reports each warning of the video as an error: a finding of a
   * rule of the theme or of a kit (`s.warn`) prints as `error[<code>]`, counts as an error and
   * makes the exit code 1. The nearest value applies: the video's, else its series'. The default is false. A note (a word whose reading is not clear) is not a warning and
   * does not change; a rule that is off gives no finding. Only `aula check` changes: `timeline`,
   * `preview` and `export` keep the warnings as warnings. */
  warningsAreErrors?: boolean | null | undefined;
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
export type Music = false | { readonly seed: string };

/** The music of a resolved video: `false` (none), or its seed and the track of its theme. */
export type ResolvedMusic = false | { readonly seed: string; readonly track: Track };

/** The fields of `AulaVideo` with a seed of type `S`: an empty seed is a type error. */
export type AulaVideoFieldsOf<S extends string> = Omit<AulaVideoFields, "music"> & {
  music: false | { readonly seed: S extends "" ? never : S };
};

/** What `AulaVideo` returns: a plain object with the tag `"AulaVideo"`. */
export interface AulaVideo extends Required<Omit<AulaVideoFields, "theme" | "title" | "warningsAreErrors">> {
  /** The part of a theme that the video gives itself (`AulaVideo({ theme })`), `{}` for none. */
  readonly theme: ThemePart;
  /** The title as written: the title card, the list of videos and `aula timeline` show it. */
  readonly title: string;
  /** The parts of the title's `say`. */
  readonly titleParts: readonly SayPart[];
  /** The call of the title's `say` (its line). */
  readonly titleCall: Error;
  /** The warnings-are-errors mode that the video gives itself, `undefined` for none. */
  readonly warningsAreErrors: boolean | null | undefined;
  /** The kind of the value: aula recognizes a video only by this tag (`isAulaVideo`). */
  readonly _tag: "AulaVideo";
  /** The AulaVideo call: its second frame is the project module (`definedAt` in
   * the run helpers). */
  readonly call: Error;
}

/** The fields that a video has. */
const VIDEO_KEYS: readonly (keyof AulaVideoFields)[] = [
  "id",
  "title",
  "storyboard",
  "theme",
  "chapters",
  "thumbnail",
  "draft",
  "music",
  "warningsAreErrors",
];

/** Faults when `warningsAreErrors` is given and is not a boolean: a project in JavaScript has no
 * type check. `name` is the function that takes it. */
function checkWarningsAreErrors(name: "AulaVideo" | "AulaSeries", value: unknown): void {
  if (value != null && typeof value !== "boolean") {
    fault(`${name}: warningsAreErrors must be true or false`, "warningsAreErrors: true");
  }
}

/** `export default AulaVideo({ id, title, storyboard, theme, draft, warningsAreErrors, music, thumbnail, chapters })`:
 * one project. Makes no engine call. */
export function AulaVideo<S extends string>(fields: AulaVideoFieldsOf<S>): AulaVideo {
  const call = new Error("AulaVideo");
  checkId("AulaVideo", fields.id, call);
  for (const key of Object.keys(fields)) {
    if (!(VIDEO_KEYS as readonly string[]).includes(key)) {
      fault(`AulaVideo: a video has no field ${key}`, `give only ${VIDEO_KEYS.join(", ")}`);
    }
  }
  checkWarningsAreErrors("AulaVideo", fields.warningsAreErrors);
  const title = spokenField("AulaVideo", "title", fields.title, call);
  checkMusic(fields.music);
  checkThumbnail(fields.thumbnail, call);
  checkThemePart("AulaVideo", fields.theme, call, "theme");
  const given: unknown = fields.chapters;
  if (!Array.isArray(given))
    fault("AulaVideo: chapters must be a list of chapters", "chapters: [firstChapter, secondChapter]");
  for (const [i, chapter] of (given as readonly unknown[]).entries()) {
    if (!isAulaChapter(chapter)) {
      fault(
        `AulaVideo: chapters[${String(i)}] is not an AulaChapter`,
        "import the default export of the chapter module",
      );
    }
  }
  checkUnique(
    "AulaVideo",
    "chapters",
    fields.chapters.map((c) => ({ id: c.id, title: c.heading })),
    call,
  );
  return {
    storyboard: "",
    draft: false,
    ...fields,
    _tag: "AulaVideo",
    theme: fields.theme ?? {},
    warningsAreErrors: fields.warningsAreErrors,
    title: title.text,
    titleParts: title.parts,
    titleCall: title.call,
    call,
  };
}

/** The error `thumbnail-missing` at the `AulaVideo` call when `thumbnail` is not a function. */
function checkThumbnail(thumbnail: unknown, call: Error): void {
  if (typeof thumbnail === "function") return;
  throw new AulaError(
    {
      severity: "error",
      code: "thumbnail-missing",
      message: "AulaVideo: the thumbnail field is required, and it is a function",
      hint: "thumbnail: (theme) => m.Circle({ color: theme.picture.accent }): the picture of the video in the lists of the site",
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

/** The fields of `AulaSeries`: a playlist of videos, in order, with one house style. */
export interface AulaSeriesFields {
  /** The id of the series: lowercase letters and digits, in words joined by one `-`. In a
   * library it is the URL of its page (`/<id>/`): the ids of the series and of the videos of a
   * root are one namespace. */
  id: string;
  /** The title of the series: a plain string, for people. */
  title: string;
  /** What the series is about: a plain string, for people. The page of the series shows it. */
  description?: string | null | undefined;
  /** The videos, in order. A series holds only videos: `AulaLibrary` holds series. */
  videos: readonly AulaVideo[];
  /** The house style of its videos: its part of a theme. A video takes each field from its own
   * part, else from its series, else from its library, else from the theme of the root's
   * `aula.json`, else from `m.theme` (`resolveVideos`); the font files, the words of the lexicon
   * and the rules (`ruleSet`) add up. */
  theme?: ThemePart | null | undefined;
  /** Whether `aula check` reports each warning of its videos as an error. The nearest value
   * applies: a video's own, else its series'. The default is false. */
  warningsAreErrors?: boolean | null | undefined;
}

/** What `AulaSeries` returns: a plain object with the tag `"AulaSeries"`. */
export interface AulaSeries extends Readonly<AulaSeriesFields> {
  /** The kind of the value: aula recognizes a series only by this tag (`isAulaSeries`). */
  readonly _tag: "AulaSeries";
  /** The AulaSeries call. */
  readonly call: Error;
}

/** The fields of `AulaLibrary`: the series of a site, in order. */
export interface AulaLibraryFields {
  /** The id of the library: lowercase letters and digits, in words joined by one `-`. */
  id: string;
  /** The title of the site: a plain string, for people. */
  title: string;
  /** What the site is about: a plain string, for people. The landing page shows it. */
  description?: string | null | undefined;
  /** The series, in order. A library holds only series. */
  series: readonly AulaSeries[];
  /** The house style of all its videos: its part of a theme, under the part of each series. */
  theme?: ThemePart | null | undefined;
}

/** What `AulaLibrary` returns: a plain object with the tag `"AulaLibrary"`. */
export interface AulaLibrary extends Readonly<AulaLibraryFields> {
  /** The kind of the value: aula recognizes a library only by this tag (`isAulaLibrary`). */
  readonly _tag: "AulaLibrary";
  /** The AulaLibrary call. */
  readonly call: Error;
}

/** The fields that a series has. */
const SERIES_KEYS: readonly (keyof AulaSeriesFields)[] = [
  "id",
  "title",
  "description",
  "videos",
  "theme",
  "warningsAreErrors",
];

/** The fields that a library has. */
const LIBRARY_KEYS: readonly (keyof AulaLibraryFields)[] = ["id", "title", "description", "series", "theme"];

/** Faults when the fields of a series or a library are not what `name` takes: the id, a title
 * that is not empty, a description that is a string, only `keys` and the theme part. */
function checkGroup(
  name: "AulaSeries" | "AulaLibrary",
  fields: AulaSeriesFields | AulaLibraryFields,
  keys: readonly string[],
  call: Error,
): void {
  const given: Partial<Record<string, unknown>> = { ...fields };
  checkId(name, given["id"], call);
  const title = given["title"];
  if (typeof title !== "string" || title.trim() === "") {
    fault(`${name}: the title must be a string that is not empty`, 'title: "Aula examples"');
  }
  const description = given["description"];
  if (description != null && typeof description !== "string") {
    fault(`${name}: the description must be a string`, 'description: "Short lessons in geometry."');
  }
  for (const key of Object.keys(fields)) {
    if (!keys.includes(key)) {
      fault(
        `${name}: a ${name === "AulaSeries" ? "series" : "library"} has no field ${key}`,
        `give only ${keys.join(", ")}; the other fields belong to each video`,
      );
    }
  }
  checkThemePart(name, fields.theme, call, "theme");
}

/** `export default AulaSeries({ id, title, description, videos, theme, warningsAreErrors })`: a
 * playlist of videos. The series gives its videos its part of a theme (`resolveVideos`). Makes no
 * engine call. */
export function AulaSeries(fields: AulaSeriesFields): AulaSeries {
  const call = new Error("AulaSeries");
  checkGroup("AulaSeries", fields, SERIES_KEYS, call);
  checkWarningsAreErrors("AulaSeries", fields.warningsAreErrors);
  const videos: unknown = fields.videos;
  if (!Array.isArray(videos) || videos.length === 0) {
    fault("AulaSeries: videos must be a list of videos", "videos: [firstVideo, secondVideo]");
  }
  for (const [i, entry] of (videos as readonly unknown[]).entries()) {
    if (isAulaSeries(entry)) {
      fault(
        `AulaSeries: videos[${String(i)}] is a series: a series holds only videos`,
        "put the series in an AulaLibrary: AulaLibrary({ id, title, series: [firstSeries, secondSeries] })",
      );
    }
    if (!isAulaVideo(entry)) {
      fault(
        `AulaSeries: videos[${String(i)}] is not an AulaVideo`,
        "import the default export of the module of the video",
      );
    }
  }
  return { ...fields, _tag: "AulaSeries", call };
}

/** `export default AulaLibrary({ id, title, description, series, theme })`: the series of a
 * site. The landing page has one row for each series. Makes no engine call. */
export function AulaLibrary(fields: AulaLibraryFields): AulaLibrary {
  const call = new Error("AulaLibrary");
  checkGroup("AulaLibrary", fields, LIBRARY_KEYS, call);
  const series: unknown = fields.series;
  if (!Array.isArray(series) || series.length === 0) {
    fault("AulaLibrary: series must be a list of series", "series: [firstSeries, secondSeries]");
  }
  for (const [i, entry] of (series as readonly unknown[]).entries()) {
    if (!isAulaSeries(entry)) {
      fault(
        `AulaLibrary: series[${String(i)}] is not an AulaSeries`,
        "import the default export of the module of the series; put each video in a series",
      );
    }
  }
  return { ...fields, _tag: "AulaLibrary", call };
}

/** True for an `AulaSeries`: an object with the tag `"AulaSeries"`. */
export function isAulaSeries(v: unknown): v is AulaSeries {
  return hasTag(v, "AulaSeries");
}

/** True for an `AulaLibrary`: an object with the tag `"AulaLibrary"`. */
export function isAulaLibrary(v: unknown): v is AulaLibrary {
  return hasTag(v, "AulaLibrary");
}

/** The inputs of a run beside what the authors wrote: `resolveVideos` derives every
 * video from them and the entry module's video, series or library. */
export interface VideoInputs {
  /** The theme part of the root's `aula.json`, `{}` with no `aula.json`. */
  readonly rootTheme: ThemePart;
  /** The language of the root. */
  readonly language: NarrationLanguage;
  /** The voice that speaks a video that recommends `recommended` (its theme's narrator) in
   * `language`: the viewer's pick in the player, `--voice` in the CLI, else `recommended`. */
  readonly voice: (recommended: Voice, language: NarrationLanguage) => Voice;
  /** The notice of the run in place of the theme's (`--notice` of `aula export`), or undefined. */
  readonly notice: string | undefined | null;
}

/** The voice of a run that gives none: the voice that the video recommends. */
export const recommendedVoice = (recommended: Voice): Voice => recommended;

/** One video of a run, derived from what its author wrote and the inputs (`resolveVideos`). */
export interface ResolvedVideo extends Omit<AulaVideo, "_tag" | "theme" | "warningsAreErrors" | "music"> {
  /** The kind of the value: a video that `resolveVideos` derived. */
  readonly _tag: "ResolvedVideo";
  /** The complete theme: `m.theme`, then the root's theme, then the part of its library and of
   * its series, then its own part, then the notice of the run. Its narrator is the voice that
   * speaks, and a non-commercial voice puts its notice first. */
  readonly theme: Theme;
  /** The music of the video: `false`, or its seed and the track of its theme (`track-missing`
   * when the theme gives none). */
  readonly music: ResolvedMusic;
  /** The voice that the video's theme recommends: the narrator before the run's voice. */
  readonly recommended: Voice;
  /** The language of the narration: the root's. */
  readonly language: NarrationLanguage;
  /** The warnings-are-errors mode: the video's own value, else its series', else false. */
  readonly warningsAreErrors: boolean;
  /** The id of its series. A root video is its own series: its id. */
  readonly series: string;
}

/** A series of a run: its id, its title, its description (null: none) and the ids of its videos,
 * in order. */
export interface ResolvedSeries {
  readonly id: string;
  readonly title: string;
  readonly description: string | null | undefined;
  readonly videos: readonly string[];
}

/** What `resolveVideos` gives: the kind of the root, its title and description, its series and
 * all its videos, in order. */
export interface ResolvedRoot {
  /** What the entry module exports: a library (a landing page with the series), a series (its
   * page is the root) or a video (the root is its player). */
  readonly kind: "library" | "series" | "video";
  readonly title: string;
  readonly description: string | null | undefined;
  /** The series, in order. A root series or a root video is one series. */
  readonly series: readonly ResolvedSeries[];
  /** Every video, in the order of the series, then of `videos`. */
  readonly videos: ResolvedVideo[];
}

/** `video`, in the series `series`, under the theme parts `parts` from the root down, for
 * `inputs`. */
function resolved(
  video: AulaVideo,
  series: string,
  parts: readonly ThemePart[],
  warningsAreErrors: boolean,
  inputs: VideoInputs,
): ResolvedVideo {
  const notice: ThemePart = inputs.notice == null ? {} : { picture: { notice: inputs.notice } };
  const written = mergeTheme(defaultTheme, inputs.rootTheme, ...parts, video.theme, notice);
  const recommended = written.narration.narrator;
  const voice = inputs.voice(recommended, inputs.language);
  const theme = withVoiceNotice({ ...written, narration: { ...written.narration, narrator: voice } });
  return {
    ...video,
    _tag: "ResolvedVideo",
    theme,
    music: video.music === false ? false : { seed: video.music.seed, track: trackOf(written, video.call) },
    recommended,
    language: inputs.language,
    warningsAreErrors,
    series,
  };
}

/** The `id-duplicate` error of a second use of `id`: its first use `first` (a video or a series)
 * and the second `second`, at the call of the second. The ids of the videos and of the series are
 * one namespace: each is a URL. */
function duplicate(first: AulaVideo | AulaSeries, second: AulaVideo | AulaSeries): never {
  const name = (one: AulaVideo | AulaSeries): string =>
    `${isAulaSeries(one) ? "the series" : "the video"} ${JSON.stringify(one.title)}`;
  throw new AulaError(
    {
      severity: "error",
      code: "id-duplicate",
      message:
        first === second
          ? `${isAulaSeries(second) ? "AulaLibrary: the series" : "AulaSeries: the video"} ${JSON.stringify(second.id)} is listed two times`
          : `two parts of the site have the id ${JSON.stringify(second.id)}: ${name(first)} and ${name(second)}`,
      hint: "list each video and each series one time, and give each one its own id: the id is its URL",
      stack: [],
      related: [],
    },
    second.call,
  );
}

/** The videos of `root` (the default export of the entry module), in order, with its series,
 * its title and its description, each video derived from what its authors wrote and `inputs`
 * (`ResolvedVideo`). A video alone is a series of one. Two videos or series with one id, or the
 * same video two times, throw `id-duplicate` at the call of the second. */
export function resolveVideos(root: AulaVideo | AulaSeries | AulaLibrary, inputs: VideoInputs): ResolvedRoot {
  if (isAulaVideo(root)) {
    const video = resolveVideo(root, inputs);
    return {
      kind: "video",
      title: root.title,
      description: null,
      series: [{ id: root.id, title: root.title, description: null, videos: [root.id] }],
      videos: [video],
    };
  }
  const library = isAulaLibrary(root) ? root : null;
  const all = isAulaLibrary(root) ? root.series : [root];
  const above = library?.theme == null ? [] : [library.theme];
  const videos: ResolvedVideo[] = [];
  const seen = new Map<string, AulaVideo | AulaSeries>();
  const see = (one: AulaVideo | AulaSeries): void => {
    const first = seen.get(one.id);
    if (first != null) duplicate(first, one);
    seen.set(one.id, one);
  };
  const series = all.map((group): ResolvedSeries => {
    if (library != null) see(group);
    const parts = group.theme == null ? above : [...above, group.theme];
    const warnings = group.warningsAreErrors;
    for (const video of group.videos) {
      see(video);
      videos.push(resolved(video, group.id, parts, video.warningsAreErrors ?? warnings ?? false, inputs));
    }
    return {
      id: group.id,
      title: group.title,
      description: group.description,
      videos: group.videos.map((video) => video.id),
    };
  });
  return {
    kind: library == null ? "series" : "library",
    title: root.title,
    description: root.description,
    series,
    videos,
  };
}

/** `video` alone (not in a series), derived for `inputs`. */
export function resolveVideo(video: AulaVideo, inputs: VideoInputs): ResolvedVideo {
  return resolved(video, video.id, [], video.warningsAreErrors ?? false, inputs);
}
