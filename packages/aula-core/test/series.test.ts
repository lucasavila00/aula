// AulaSeries (#1003): a group of videos in order, with one house style. The theme of a video
// (#1157) is `m.theme`, then the part of each series from the root down, then its own part: for
// each field the nearest value wins, and the font files and the words of the lexicon add up.
import { expect, test } from "vitest";

import { AulaError } from "../src/errors.ts";
import { fileAsset } from "../src/asset.ts";
import { AulaChapter, AulaVideo, AulaSeries, m, resolveVideo, resolveVideos, say } from "../src/index.ts";
import { EN, resolvedVideo } from "../src/test-inputs.ts";
import type { ResolvedVideo, VideoInputs } from "../src/video.ts";
import type { Card } from "../src/index.ts";
import { diagnosticOf, v8Frames } from "../src/run.ts";
import { runUserCode } from "../src/user-code.ts";

const video = (id: string, more: Partial<Parameters<typeof AulaVideo>[0]>): AulaVideo =>
  AulaVideo({ id, title: say`Video`, music: false, chapters: [], ...more });

const card: Card = () => undefined;
const own: Card = () => undefined;
const rule = (id: string) => ({ id, options: {}, create: () => ({}) });
const timeline = (): [] => [];
/** A series `id` with one video, whose id is its title in lowercase. */
const series = (id: string, title: string): AulaSeries =>
  AulaSeries({ id, title, videos: [video(title.toLowerCase(), {})] });

/** The project of the video `id` of `root`. */
const of = (root: AulaVideo | AulaSeries, id: string, inputs: VideoInputs): ResolvedVideo => {
  const found = resolveVideos(root, inputs).videos.find((each) => each.id === id);
  if (found == null) throw new Error(`no video ${id}`);
  return found;
};

test("the videos come in the order of videos, with the nested series that hold them", () => {
  const root = AulaSeries({
    id: "root",
    title: "Root",
    videos: [
      video("b", {}),
      AulaSeries({
        id: "inner",
        title: "Inner",
        videos: [AulaSeries({ id: "deep", title: "Deep", videos: [video("c", {})] })],
      }),
      video("a", {}),
    ],
  });
  const { title, videos } = resolveVideos(root, EN);
  expect(title).toBe("Root");
  expect(videos.map((each) => [each.id, each.sections.map((section) => section.title)])).toEqual([
    ["b", []],
    ["c", ["Inner", "Deep"]],
    ["a", []],
  ]);
});

test("each field comes from the video, else the nearest series, else m.theme", () => {
  const root = AulaSeries({
    id: "root",
    title: "Root",
    theme: {
      picture: { background: "#101010", card },
      narration: { narrator: "phonon/maeve", paragraphPauseSeconds: 3, sentencePauseSeconds: 0.5 },
    },
    videos: [
      video("plain", {}),
      video("own", { theme: { narration: { narrator: "phonon/hugh", paragraphPauseSeconds: 0 } } }),
      AulaSeries({
        id: "inner",
        title: "Inner",
        theme: { picture: { card: own }, narration: { narrator: "aula/aula", sentencePauseSeconds: 0.75 } },
        videos: [video("nested", {})],
      }),
    ],
  });
  const plain = of(root, "plain", EN).theme;
  expect(plain.picture).toEqual({ ...m.theme.picture, background: "#101010", card });
  expect(plain.narration).toEqual({
    ...m.theme.narration,
    narrator: "phonon/maeve",
    paragraphPauseSeconds: 3,
    sentencePauseSeconds: 0.5,
  });
  expect(plain.captions).toEqual(m.theme.captions);
  expect(plain.page).toEqual(m.theme.page);
  const ownTheme = of(root, "own", EN).theme;
  expect(ownTheme.narration).toMatchObject({
    narrator: "phonon/hugh",
    paragraphPauseSeconds: 0,
    sentencePauseSeconds: 0.5,
  });
  expect(ownTheme.picture.card).toBe(card);
  const nested = of(root, "nested", EN).theme;
  expect(nested.picture).toMatchObject({ background: "#101010", card: own });
  expect(nested.narration).toMatchObject({
    narrator: "aula/aula",
    paragraphPauseSeconds: 3,
    sentencePauseSeconds: 0.75,
  });
});

test("the font files and the words of the lexicon add up from the root down; the nearest wins for one face or one word", () => {
  const root = AulaSeries({
    id: "root",
    title: "Root",
    theme: {
      picture: {
        fonts: [
          { family: "A", file: fileAsset("fonts/a.ttf") },
          { family: "B", weight: 700, file: fileAsset("fonts/b-root.ttf") },
        ],
      },
      narration: { lexicon: { Phonon: { say: "foe non" }, Aula: { say: "aw la" } } },
    },
    videos: [
      video("v", {
        theme: {
          picture: { fonts: [{ family: "b", weight: "BOLD", file: fileAsset("fonts/b-video.ttf") }] },
          narration: { lexicon: { Aula: { say: "ow la" } } },
        },
      }),
    ],
  });
  const { picture, narration } = of(root, "v", EN).theme;
  expect(picture.fonts.map((font) => font.file.file)).toEqual(["fonts/a.ttf", "fonts/b-video.ttf"]);
  expect(narration.lexicon).toEqual({ Phonon: { say: "foe non" }, Aula: { say: "ow la" } });
});

test("the theme of aula.json applies under the theme parts: series parts and the video's own win per field (#1433)", () => {
  const rootTheme: m.ThemePart = { picture: { background: "#101010", ink: "#111111" } };
  const root = AulaSeries({
    id: "root",
    title: "Root",
    theme: { picture: { accent: "#FF0000" } },
    videos: [
      video("plain", {}),
      video("own", { theme: { picture: { ink: "#333333" } } }),
      AulaSeries({
        id: "inner",
        title: "Inner",
        theme: { picture: { background: "#202020" } },
        videos: [video("nested", {})],
      }),
    ],
  });
  const applied = { ...EN, rootTheme };
  expect(of(root, "plain", applied).theme.picture).toMatchObject({
    background: "#101010",
    ink: "#111111",
    accent: "#FF0000",
  });
  // The video's own theme part wins over the root theme; the series part over both under it.
  expect(of(root, "own", applied).theme.picture).toMatchObject({
    background: "#101010",
    ink: "#333333",
    accent: "#FF0000",
  });
  // The nearest series theme part wins over the root theme, field by field.
  expect(of(root, "nested", applied).theme.picture).toMatchObject({ background: "#202020", accent: "#FF0000" });
  // A video alone with the root theme applied: m.theme, then the root theme, then its own part.
  const alone = resolveVideo(video("alone", { theme: { picture: { ink: "#333333" } } }), applied);
  expect(alone.theme.picture).toMatchObject({ background: "#101010", ink: "#333333" });
  // With no root theme, a video has only m.theme and its own part.
  expect(resolvedVideo(video("plain-alone", {})).theme.picture.background).not.toBe("#101010");
});

test("the rules add up from the root theme, the series and the video; the nearest part wins for one id", () => {
  const [a, b, c] = [rule("a"), rule("b"), rule("c")];
  const aAgain = { ...a, options: { again: true } };
  const root = AulaSeries({
    id: "root",
    title: "Root",
    theme: { ruleSet: [b] },
    videos: [video("v", { theme: { ruleSet: [c, aAgain] } })],
  });
  const { ruleSet } = of(root, "v", { ...EN, rootTheme: { ruleSet: [a] } }).theme;
  expect(ruleSet.map((each) => each.id)).toEqual(["a", "b", "c"]);
  expect(ruleSet[0]).toBe(aAgain);
});

test("base is no longer a field: AulaVideo and AulaSeries reject it (#1433)", () => {
  expect(() =>
    Reflect.apply(AulaVideo, undefined, [{ id: "v", title: say`V`, music: false, chapters: [], base: {} }]),
  ).toThrow("AulaVideo: a video has no field base");
  expect(() =>
    Reflect.apply(AulaSeries, undefined, [{ id: "s", title: "S", base: {}, videos: [video("v", {})] }]),
  ).toThrow("AulaSeries: a series has no field base");
});

test("the nearest warningsAreErrors applies: the video's, else the nearest series above it, else false (#1409)", () => {
  const root = AulaSeries({
    id: "root",
    title: "Root",
    warningsAreErrors: true,
    videos: [
      video("inherits", {}),
      video("own-off", { warningsAreErrors: false }),
      video("own-on", { warningsAreErrors: true }),
      AulaSeries({
        id: "inner",
        title: "Inner",
        warningsAreErrors: false,
        videos: [video("nested-off", {}), video("nested-on", { warningsAreErrors: true })],
      }),
      AulaSeries({ id: "plain", title: "Plain", videos: [video("nested-inherits", {})] }),
    ],
  });
  // The video's own value wins over the series above it, false included.
  expect(of(root, "inherits", EN).warningsAreErrors).toBe(true);
  expect(of(root, "own-off", EN).warningsAreErrors).toBe(false);
  expect(of(root, "own-on", EN).warningsAreErrors).toBe(true);
  // The nearest series above the video wins over the root series.
  expect(of(root, "nested-off", EN).warningsAreErrors).toBe(false);
  expect(of(root, "nested-on", EN).warningsAreErrors).toBe(true);
  expect(of(root, "nested-inherits", EN).warningsAreErrors).toBe(true);
  // No value anywhere: false, resolved by resolveVideos for a series and for a video alone.
  expect(of(AulaSeries({ id: "s", title: "S", videos: [video("v", {})] }), "v", EN).warningsAreErrors).toBe(false);
  const alone = video("alone-warnings", {});
  expect(alone.warningsAreErrors).toBeUndefined();
  expect(resolveVideos(alone, EN).videos[0]?.warningsAreErrors).toBe(false);
  expect(resolveVideos(video("alone-on", { warningsAreErrors: true }), EN).videos[0]?.warningsAreErrors).toBe(true);
});

test("warningsAreErrors must be a boolean, and a video has no other field than its own (#1409)", () => {
  expect(() =>
    Reflect.apply(AulaVideo, undefined, [
      { id: "v", title: say`V`, music: false, chapters: [], warningsAreErrors: "yes" },
    ]),
  ).toThrow("AulaVideo: warningsAreErrors must be true or false");
  expect(() =>
    Reflect.apply(AulaSeries, undefined, [{ id: "s", title: "S", warningsAreErrors: 1, videos: [video("v", {})] }]),
  ).toThrow("AulaSeries: warningsAreErrors must be true or false");
  expect(() =>
    Reflect.apply(AulaVideo, undefined, [{ id: "v", title: say`V`, music: false, chapters: [], bogus: true }]),
  ).toThrow("AulaVideo: a video has no field bogus");
});

test("a video alone has its own part over m.theme, and no part of a series", () => {
  const alone = video("alone", { theme: { picture: { background: "#202020" } } });
  AulaSeries({ id: "root", title: "Root", theme: { narration: { narrator: "phonon/maeve" } }, videos: [alone] });
  const [only] = resolveVideos(alone, EN).videos;
  // The resolved video has warningsAreErrors false (#1409); the video alone keeps its own value,
  // undefined, and only its own theme part (#1461).
  expect(only?.warningsAreErrors).toBe(false);
  expect(only?.sections).toEqual([]);
  expect(alone.warningsAreErrors).toBeUndefined();
  expect(alone.theme).toEqual({ picture: { background: "#202020" } });
  expect(only?.theme).toEqual({ ...m.theme, picture: { ...m.theme.picture, background: "#202020" } });
  expect(resolvedVideo(video("plain", {})).theme).toEqual(m.theme);
});

test("a font file that is not an imported file is an error of the call, with the fix", () => {
  const given = { picture: { fonts: [{ family: "C", file: "fonts/c.ttf" }] } };
  expect(() =>
    Reflect.apply(AulaSeries, undefined, [{ id: "root", title: "Root", theme: given, videos: [video("v", {})] }]),
  ).toThrow('AulaSeries: theme.picture.fonts[0].file: give an imported file, not the string "fonts/c.ttf"');
});

test("a narrator that is not a voice is voice-unknown at the AulaSeries call", () => {
  const run = runUserCode(() =>
    // @ts-expect-error "nope" is not a voice.
    AulaSeries({ id: "s", title: "S", theme: { narration: { narrator: "nope" } }, videos: [video("v")] }),
  );
  const line = v8Frames(new Error("the line"))[0]?.line ?? 0;
  const thrown = run._tag === "Left" ? run.left : undefined;
  expect(thrown).toBeInstanceOf(AulaError);
  const diagnostic = diagnosticOf(thrown, "", { frames: v8Frames, name: (file) => file, exists: () => true });
  expect(diagnostic.code).toBe("voice-unknown");
  expect(diagnostic.message).toContain("AulaSeries: theme.narration.narrator");
  expect(diagnostic.location?.line).toBe(line - 2);
});

test("a pause that is below 0 or not a finite number is pause-invalid at the define call", () => {
  for (const value of [-0.5, Number.NaN, Number.POSITIVE_INFINITY, "1"]) {
    const makes: (() => unknown)[] = [
      // @ts-expect-error a pause is a number.
      () => video("v", { theme: { narration: { sentencePauseSeconds: value } } }),
      () =>
        AulaSeries({
          id: "s",
          title: "S",
          // @ts-expect-error a pause is a number.
          theme: { narration: { paragraphPauseSeconds: value } },
          videos: [video("v", {})],
        }),
    ];
    for (const make of makes) {
      const run = runUserCode(make);
      const thrown = run._tag === "Left" ? run.left : undefined;
      expect(thrown).toBeInstanceOf(AulaError);
      const diagnostic = diagnosticOf(thrown, "", { frames: v8Frames, name: (file) => file, exists: () => true });
      expect(diagnostic.code).toBe("pause-invalid");
    }
  }
});

test("an id is required, lowercase letters and digits in words joined by one -, for a video, a series and a chapter; a chapter is not title", () => {
  // @ts-expect-error The id is required.
  expect(() => AulaVideo({ title: say`T`, music: false, chapters: [] })).toThrow("AulaVideo: the id is required");
  expect(() => video("Bad Id", {})).toThrow(
    'AulaVideo: the id "Bad Id" is not lowercase letters and digits, in words joined by one "-"',
  );
  expect(() => AulaSeries({ id: "a--b", title: "S", videos: [video("v", {})] })).toThrow("in words joined by one");
  expect(() => AulaChapter({ id: "-x", heading: say`H`, metaphor: "m", camera: "off", timeline: () => [] })).toThrow(
    "AulaChapter: the id",
  );
  const title = runUserCode(() =>
    AulaChapter({ id: "title", heading: say`H`, metaphor: "m", camera: "off", timeline }),
  );
  const thrown = title._tag === "Left" ? title.left : undefined;
  expect(thrown).toBeInstanceOf(AulaError);
  const diagnostic = diagnosticOf(thrown, "", { frames: v8Frames, name: (file) => file, exists: () => true });
  expect(diagnostic.code).toBe("id-invalid");
  expect(diagnostic.message).toBe('AulaChapter: the id "title" is the name of the title card');
});

test("a chapter has no field but its own: `rows` is not accepted (#1419)", () => {
  expect(() =>
    Reflect.apply(AulaChapter, undefined, [
      { id: "c", heading: say`H`, metaphor: "m", camera: "off", timeline: () => [], rows: () => [] },
    ]),
  ).toThrow("AulaChapter: a chapter has no field rows");
  expect(() =>
    Reflect.apply(AulaChapter, undefined, [{ id: "c", heading: say`H`, metaphor: "m", camera: "off", bogus: true }]),
  ).toThrow("AulaChapter: a chapter has no field bogus");
});

test("two chapters or two sibling series with one id, two videos with one id in the tree, or one video two times are errors", () => {
  expect(() =>
    AulaVideo({
      id: "v",
      title: say`V`,
      music: false,
      chapters: [
        AulaChapter({ id: "same", heading: say`One`, metaphor: "m", camera: "off", timeline }),
        AulaChapter({ id: "same", heading: say`Two`, metaphor: "m", camera: "off", timeline }),
      ],
    }),
  ).toThrow('AulaVideo: two chapters have the id "same": "One" and "Two"');
  expect(() => AulaSeries({ id: "s", title: "S", videos: [series("same", "One"), series("same", "Two")] })).toThrow(
    'AulaSeries: two series have the id "same": "One" and "Two"',
  );
  expect(() =>
    resolveVideos(AulaSeries({ id: "s", title: "S", videos: [video("same", {}), video("same", {})] }), EN),
  ).toThrow('AulaSeries: two videos have the id "same": "Video" and "Video"');
  // A video and a series of one list can share an id: a video id is unique among the videos.
  const shared = AulaSeries({ id: "s", title: "S", videos: [video("same", {}), series("same", "Other")] });
  expect(resolveVideos(shared, EN).videos.map((each) => each.id)).toEqual(["same", "other"]);
  const deep = AulaSeries({
    id: "s",
    title: "S",
    videos: [video("same", {}), AulaSeries({ id: "inner", title: "Inner", videos: [video("same", {})] })],
  });
  expect(() => resolveVideos(deep, EN)).toThrow('two videos have the id "same"');
  const once = video("once", {});
  const twice = AulaSeries({
    id: "s",
    title: "S",
    videos: [once, AulaSeries({ id: "inner", title: "Inner", videos: [once] })],
  });
  expect(() => resolveVideos(twice, EN)).toThrow('the video "once" is two times in the series');
});

test("a series takes only its fields, and a section is a video or a series", () => {
  // @ts-expect-error A series has no music: each video has its own.
  expect(() => AulaSeries({ id: "s", title: "S", music: false, videos: [video("v")] })).toThrow(
    "AulaSeries: a series has no field music",
  );
  // @ts-expect-error The style of a series is in its theme.
  expect(() => AulaSeries({ id: "s", title: "S", lexicon: {}, videos: [video("v")] })).toThrow(
    "AulaSeries: a series has no field lexicon",
  );
  // @ts-expect-error A section is a video or a series.
  expect(() => AulaSeries({ id: "s", title: "S", videos: [1] })).toThrow(
    "AulaSeries: videos[0] is not an AulaVideo or an AulaSeries",
  );
});
