// The video and the series (#1003): `AulaVideo`, one project, and
// `AulaSeries`, a group of videos and series. Both keep only what their author wrote (#1461).
// Everything else is derived in one place, `resolveVideos`, from them and the inputs of the run
// (`VideoInputs`: the root's theme and language, the voice that speaks, `--notice`). The theme of
// each video (#1157, #1433) is `m.theme`, then the root's theme, then the part of each series
// above it from the root down, then its own part; its narrator is the voice that speaks, and a
// non-commercial voice puts its notice first (#1438, #1460). The warnings-are-errors mode (#1409)
// resolves the same way: the video's value, else the nearest series above it. A change of any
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
   * then the nearest series above it that gives one, then the theme of the root's `aula.json`,
   * then `m.theme` (`resolveVideos`). The font files, the words of
   * the lexicon and the rules (`ruleSet`) add up. */
  theme?: ThemePart | null | undefined;
  /** The chapters, in order: the default exports of their chapter modules. */
  chapters: readonly AulaChapter[];
  /** A project that is not complete. `aula check`, `aula web` and `aula site` skip it unless
   * you pass `--include-drafts`. The default is false. */
  draft?: boolean | null | undefined;
  /** Whether `aula check` reports each warning of the video as an error: a finding of a
   * rule of the theme or of a kit (`s.warn`) prints as `error[<code>]`, counts as an error and
   * makes the exit code 1. The nearest value applies: the video's, else the nearest series above
   * it. The default is false. A note (a word whose reading is not clear) is not a warning and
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
  "draft",
  "music",
  "warningsAreErrors",
];

/** Faults when `warningsAreErrors` is given and is not a boolean: a project in JavaScript has no
 * type check. `name` is `"AulaVideo"` or `"AulaSeries"`. */
function checkWarningsAreErrors(name: "AulaVideo" | "AulaSeries", value: unknown): void {
  if (value != null && typeof value !== "boolean") {
    fault(`${name}: warningsAreErrors must be true or false`, "warningsAreErrors: true");
  }
}

/** `export default AulaVideo({ id, title, storyboard, theme, draft, warningsAreErrors, music, chapters })`:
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

/** The fields of `AulaSeries`: a group of videos, with one house style. */
export interface AulaSeriesFields {
  /** The id of the series: lowercase letters and digits, in words joined by one `-`. It is unique
   * among the series of one `videos` list. */
  id: string;
  /** The site title (the root series) or the heading of the section (a nested series): a plain
   * string, for people. */
  title: string;
  /** Videos and nested series, in order. */
  videos: readonly (AulaVideo | AulaSeries)[];
  /** The house style of its videos: its part of a theme. A video takes each field from its own
   * part, else from the nearest series above it that gives it, else from the theme of the root's
   * `aula.json`, else from `m.theme` (`resolveVideos`); the font
   * files, the words of the lexicon and the rules (`ruleSet`) add up. */
  theme?: ThemePart | null | undefined;
  /** Whether `aula check` reports each warning of its videos as an error. The nearest
   * value applies: a video's own, else the nearest series above it that gives one. A series root
   * writes it one time for all its videos. The default is false. */
  warningsAreErrors?: boolean | null | undefined;
}

/** What `AulaSeries` returns: a plain object with the tag `"AulaSeries"`. */
export interface AulaSeries extends Readonly<AulaSeriesFields> {
  /** The kind of the value: aula recognizes a series only by this tag (`isAulaSeries`). */
  readonly _tag: "AulaSeries";
  /** The AulaSeries call. */
  readonly call: Error;
}

/** The fields that a series has. */
const SERIES_KEYS: readonly (keyof AulaSeriesFields)[] = ["id", "title", "videos", "theme", "warningsAreErrors"];

/** `export default AulaSeries({ id, title, videos, theme, warningsAreErrors })`: a group of videos.
 * Each entry of `videos` is a video or a nested series. The series
 * gives its videos its part of a theme (`resolveVideos`). Makes no engine call. */
export function AulaSeries(fields: AulaSeriesFields): AulaSeries {
  const call = new Error("AulaSeries");
  checkId("AulaSeries", fields.id, call);
  if (typeof fields.title !== "string" || fields.title.trim() === "") {
    fault("AulaSeries: the title must be a string that is not empty", 'title: "Aula examples"');
  }
  for (const key of Object.keys(fields)) {
    if (!(SERIES_KEYS as readonly string[]).includes(key)) {
      fault(
        `AulaSeries: a series has no field ${key}`,
        `give only ${SERIES_KEYS.join(", ")}; the other fields belong to each video`,
      );
    }
  }
  const videosOrSeries: unknown = fields.videos;
  if (!Array.isArray(videosOrSeries) || videosOrSeries.length === 0) {
    fault("AulaSeries: videos must be a list of videos and series", "videos: [firstVideo, otherSeries]");
  }
  // resolveVideos checks the ids of the videos across the whole tree; here, the nested series.
  const series = (videosOrSeries as readonly unknown[]).map((entry, i) => {
    if (isAulaVideo(entry)) return undefined;
    if (isAulaSeries(entry)) return { id: entry.id, title: entry.title };
    return fault(
      `AulaSeries: videos[${String(i)}] is not an AulaVideo or an AulaSeries`,
      "import the default export of the module of the video or of the series",
    );
  });
  checkUnique("AulaSeries", "series", series, call);
  checkThemePart("AulaSeries", fields.theme, call, "theme");
  checkWarningsAreErrors("AulaSeries", fields.warningsAreErrors);
  return { ...fields, _tag: "AulaSeries", call };
}

/** True for an `AulaSeries`: an object with the tag `"AulaSeries"`. */
export function isAulaSeries(v: unknown): v is AulaSeries {
  return hasTag(v, "AulaSeries");
}

/** A nested series that holds a video: its id and its title (the heading of its section). */
export interface SeriesSection {
  id: string;
  title: string;
}

/** The inputs of a run beside what the authors wrote: `resolveVideos` derives every
 * video from them and the entry module's video or series. */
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
  /** The complete theme: `m.theme`, then the root's theme, then the part of each series above the
   * video from the root down, then its own part, then the notice of the run. Its narrator is the
   * voice that speaks, and a non-commercial voice puts its notice first. */
  readonly theme: Theme;
  /** The music of the video: `false`, or its seed and the track of its theme (`track-missing`
   * when the theme gives none). */
  readonly music: ResolvedMusic;
  /** The voice that the video's theme recommends: the narrator before the run's voice. */
  readonly recommended: Voice;
  /** The language of the narration: the root's. */
  readonly language: NarrationLanguage;
  /** The warnings-are-errors mode: the video's own value, else the nearest series above
   * it that gives one, else false. */
  readonly warningsAreErrors: boolean;
  /** The nested series that hold the video, from the root down (the root is not one). */
  readonly sections: readonly SeriesSection[];
}

/** `video`, under the theme parts `parts` of its series from the root down, for `inputs`. */
function resolved(
  video: AulaVideo,
  parts: readonly ThemePart[],
  warningsAreErrors: boolean,
  sections: readonly SeriesSection[],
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
    sections,
  };
}

/** The videos of `root` (the default export of the entry module), in the order of `videos`, and
 * its title, each derived from what its authors wrote and `inputs` (`ResolvedVideo`). A video
 * alone is a list of one. Two videos with one id, or the same video two times, throw
 * `id-duplicate` at the AulaVideo call of the second. */
export function resolveVideos(
  root: AulaVideo | AulaSeries,
  inputs: VideoInputs,
): { title: string; videos: ResolvedVideo[] } {
  if (isAulaVideo(root)) return { title: root.title, videos: [resolveVideo(root, inputs)] };
  const videos: ResolvedVideo[] = [];
  const seen = new Map<string, AulaVideo>();
  const visit = (
    series: AulaSeries,
    given: readonly ThemePart[],
    headings: readonly SeriesSection[],
    nearestWarnings: boolean | undefined | null,
  ): void => {
    const here = series.theme == null ? given : [...given, series.theme];
    const hereWarnings = series.warningsAreErrors ?? nearestWarnings;
    for (const entry of series.videos) {
      if (isAulaSeries(entry)) {
        visit(entry, here, [...headings, { id: entry.id, title: entry.title }], hereWarnings);
        continue;
      }
      const first = seen.get(entry.id);
      if (first != null) {
        throw new AulaError(
          {
            severity: "error",
            code: "id-duplicate",
            message:
              first === entry
                ? `AulaSeries: the video ${JSON.stringify(entry.id)} is two times in the series`
                : `AulaSeries: two videos have the id ${JSON.stringify(entry.id)}: ${JSON.stringify(first.title)} and ${JSON.stringify(entry.title)}`,
            hint: "list each video one time, and give each video its own id",
            stack: [],
            related: [],
          },
          entry.call,
        );
      }
      seen.set(entry.id, entry);
      videos.push(resolved(entry, here, entry.warningsAreErrors ?? hereWarnings ?? false, headings, inputs));
    }
  };
  visit(root, [], [], undefined);
  return { title: root.title, videos };
}

/** `video` alone (not in a series), derived for `inputs`. */
export function resolveVideo(video: AulaVideo, inputs: VideoInputs): ResolvedVideo {
  return resolved(video, [], video.warningsAreErrors ?? false, [], inputs);
}
