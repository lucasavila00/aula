// AulaSeries (#1003): a group of videos in order, with one house style. The theme of a video
// (#1157) is `m.theme`, then the part of each series from the root down, then its own part: for
// each field the nearest value wins, and the font files and the words of the lexicon add up.
import { expect, test } from "vitest";

import { AulaError } from "./errors.ts";
import { fileAsset } from "./asset.ts";
import { AulaChapter, AulaVideo, AulaSeries, m, seriesVideos, say } from "./index.ts";
import type { Card } from "./index.ts";
import { diagnosticOf, v8Frames } from "./run.ts";
import { runUserCode } from "./user-code.ts";

const video = (id: string, more: Partial<Parameters<typeof AulaVideo>[0]> = {}): AulaVideo =>
  AulaVideo({ id, title: say`Video`, music: false, chapters: [], ...more });

const card: Card = () => undefined;
const own: Card = () => undefined;
const rule = (id: string) => ({ id, options: {}, create: () => ({}) });
const timeline = (): [] => [];
/** A series `id` with one video, whose id is its title in lowercase. */
const series = (id: string, title: string): AulaSeries =>
  AulaSeries({ id, title, videos: [video(title.toLowerCase())] });

/** The project of the video `id` of `root`. */
const of = (root: AulaVideo | AulaSeries, id: string): AulaVideo => {
  const found = seriesVideos(root).videos.find((each) => each.video.id === id)?.video;
  if (found === undefined) throw new Error(`no video ${id}`);
  return found;
};

test("the videos come in the order of videos, with the nested series that hold them", () => {
  const root = AulaSeries({
    id: "root",
    title: "Root",
    videos: [
      video("b"),
      AulaSeries({
        id: "inner",
        title: "Inner",
        videos: [AulaSeries({ id: "deep", title: "Deep", videos: [video("c")] })],
      }),
      video("a"),
    ],
  });
  const { title, videos } = seriesVideos(root);
  expect(title).toBe("Root");
  expect(videos.map((each) => [each.video.id, each.sections.map((section) => section.title)])).toEqual([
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
      video("plain"),
      video("own", { theme: { narration: { narrator: "phonon/hugh", paragraphPauseSeconds: 0 } } }),
      AulaSeries({
        id: "inner",
        title: "Inner",
        theme: { picture: { card: own }, narration: { narrator: "aula/aula", sentencePauseSeconds: 0.75 } },
        videos: [video("nested")],
      }),
    ],
  });
  const plain = of(root, "plain").theme;
  expect(plain.picture).toEqual({ ...m.theme.picture, background: "#101010", card });
  expect(plain.narration).toEqual({
    ...m.theme.narration,
    narrator: "phonon/maeve",
    paragraphPauseSeconds: 3,
    sentencePauseSeconds: 0.5,
  });
  expect(plain.captions).toEqual(m.theme.captions);
  expect(plain.page).toEqual(m.theme.page);
  const ownTheme = of(root, "own").theme;
  expect(ownTheme.narration).toMatchObject({
    narrator: "phonon/hugh",
    paragraphPauseSeconds: 0,
    sentencePauseSeconds: 0.5,
  });
  expect(ownTheme.picture.card).toBe(card);
  const nested = of(root, "nested").theme;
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
  const { picture, narration } = of(root, "v").theme;
  expect(picture.fonts.map((font) => font.file.file)).toEqual(["fonts/a.ttf", "fonts/b-video.ttf"]);
  expect(narration.lexicon).toEqual({ Phonon: { say: "foe non" }, Aula: { say: "ow la" } });
});

test("the nearest base applies: the video's, else the nearest series above it; the base is under the theme parts", () => {
  const rootBase: m.ThemePart = { picture: { background: "#101010", ink: "#111111" } };
  const innerBase: m.ThemePart = { picture: { background: "#202020" } };
  const ownBase: m.ThemePart = { picture: { background: "#303030" } };
  const root = AulaSeries({
    id: "root",
    title: "Root",
    base: rootBase,
    theme: { picture: { accent: "#FF0000" } },
    videos: [
      video("plain"),
      video("own-base", { base: ownBase, theme: { picture: { ink: "#333333" } } }),
      AulaSeries({
        id: "inner",
        title: "Inner",
        base: innerBase,
        videos: [video("nested"), video("nested-own", { base: ownBase })],
      }),
    ],
  });
  const plain = of(root, "plain");
  expect(plain.base).toBe(rootBase);
  expect(plain.theme.picture).toMatchObject({ background: "#101010", ink: "#111111", accent: "#FF0000" });
  const ownVideo = of(root, "own-base");
  expect(ownVideo.base).toBe(ownBase);
  // The video's own base wins over the series base; its theme part wins over its base.
  expect(ownVideo.theme.picture).toMatchObject({ background: "#303030", ink: "#333333", accent: "#FF0000" });
  // The nearest series above the video wins over the root series.
  const nested = of(root, "nested");
  expect(nested.base).toBe(innerBase);
  expect(nested.theme.picture).toMatchObject({ background: "#202020", accent: "#FF0000" });
  expect(of(root, "nested-own").base).toBe(ownBase);
  // A video alone: m.theme, then its base, then its own part.
  const alone = video("alone-base", { base: ownBase, theme: { picture: { ink: "#333333" } } });
  expect(alone.base).toBe(ownBase);
  expect(alone.theme.picture).toMatchObject({ background: "#303030", ink: "#333333" });
  // base: {} is a base (only the core): it applies, and is not undefined.
  const coreOnly = of(AulaSeries({ id: "s", title: "S", base: {}, videos: [video("v")] }), "v");
  expect(coreOnly.base).toEqual({});
});

test("the rules add up from the base, the series and the video; the nearest part wins for one id", () => {
  const [a, b, c] = [rule("a"), rule("b"), rule("c")];
  const aAgain = { ...a, options: { again: true } };
  const root = AulaSeries({
    id: "root",
    title: "Root",
    base: { ruleSet: [a] },
    theme: { ruleSet: [b] },
    videos: [video("v", { theme: { ruleSet: [c, aAgain] } })],
  });
  const { ruleSet } = of(root, "v").theme;
  expect(ruleSet.map((each) => each.id)).toEqual(["a", "b", "c"]);
  expect(ruleSet[0]).toBe(aAgain);
});

test("a base that is not a part of a theme is an error of the call, at the base", () => {
  const given = { picture: { ink: 0 } };
  expect(() =>
    Reflect.apply(AulaVideo, undefined, [{ id: "v", title: say`V`, music: false, chapters: [], base: given }]),
  ).toThrow('AulaVideo: base.picture.ink must be a colour "#RRGGBB"; it is 0');
  expect(() =>
    Reflect.apply(AulaSeries, undefined, [{ id: "s", title: "S", base: given, videos: [video("v")] }]),
  ).toThrow('AulaSeries: base.picture.ink must be a colour "#RRGGBB"; it is 0');
});

test("the nearest warningsAreErrors applies: the video's, else the nearest series above it, else false (#1409)", () => {
  const root = AulaSeries({
    id: "root",
    title: "Root",
    warningsAreErrors: true,
    videos: [
      video("inherits"),
      video("own-off", { warningsAreErrors: false }),
      video("own-on", { warningsAreErrors: true }),
      AulaSeries({
        id: "inner",
        title: "Inner",
        warningsAreErrors: false,
        videos: [video("nested-off"), video("nested-on", { warningsAreErrors: true })],
      }),
      AulaSeries({ id: "plain", title: "Plain", videos: [video("nested-inherits")] }),
    ],
  });
  // The video's own value wins over the series above it, false included.
  expect(of(root, "inherits").warningsAreErrors).toBe(true);
  expect(of(root, "own-off").warningsAreErrors).toBe(false);
  expect(of(root, "own-on").warningsAreErrors).toBe(true);
  // The nearest series above the video wins over the root series.
  expect(of(root, "nested-off").warningsAreErrors).toBe(false);
  expect(of(root, "nested-on").warningsAreErrors).toBe(true);
  expect(of(root, "nested-inherits").warningsAreErrors).toBe(true);
  // No value anywhere: false, resolved by seriesVideos for a series and for a video alone.
  expect(of(AulaSeries({ id: "s", title: "S", videos: [video("v")] }), "v").warningsAreErrors).toBe(false);
  const alone = video("alone-warnings");
  expect(alone.warningsAreErrors).toBeUndefined();
  expect(seriesVideos(alone).videos[0]?.video.warningsAreErrors).toBe(false);
  expect(seriesVideos(video("alone-on", { warningsAreErrors: true })).videos[0]?.video.warningsAreErrors).toBe(true);
});

test("warningsAreErrors must be a boolean, and a video has no other field than its own (#1409)", () => {
  expect(() =>
    Reflect.apply(AulaVideo, undefined, [
      { id: "v", title: say`V`, music: false, chapters: [], warningsAreErrors: "yes" },
    ]),
  ).toThrow("AulaVideo: warningsAreErrors must be true or false");
  expect(() =>
    Reflect.apply(AulaSeries, undefined, [{ id: "s", title: "S", warningsAreErrors: 1, videos: [video("v")] }]),
  ).toThrow("AulaSeries: warningsAreErrors must be true or false");
  expect(() =>
    Reflect.apply(AulaVideo, undefined, [{ id: "v", title: say`V`, music: false, chapters: [], bogus: true }]),
  ).toThrow("AulaVideo: a video has no field bogus");
});

test("a video alone has its own part over m.theme, and no part of a series", () => {
  const alone = video("alone", { theme: { picture: { background: "#202020" } } });
  AulaSeries({ id: "root", title: "Root", theme: { narration: { narrator: "phonon/maeve" } }, videos: [alone] });
  const { videos } = seriesVideos(alone);
  // seriesVideos resolves warningsAreErrors (false here) on the copy it returns (#1409); the
  // video alone keeps its own value, undefined.
  expect(videos).toEqual([{ video: { ...alone, warningsAreErrors: false }, sections: [] }]);
  expect(alone.warningsAreErrors).toBeUndefined();
  expect(alone.theme).toEqual({ ...m.theme, picture: { ...m.theme.picture, background: "#202020" } });
  expect(video("plain").theme).toEqual(m.theme);
});

test("a font file that is not an imported file is an error of the call, with the fix", () => {
  const given = { picture: { fonts: [{ family: "C", file: "fonts/c.ttf" }] } };
  expect(() =>
    Reflect.apply(AulaSeries, undefined, [{ id: "root", title: "Root", theme: given, videos: [video("v")] }]),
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
          videos: [video("v")],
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
  expect(() => video("Bad Id")).toThrow(
    'AulaVideo: the id "Bad Id" is not lowercase letters and digits, in words joined by one "-"',
  );
  expect(() => AulaSeries({ id: "a--b", title: "S", videos: [video("v")] })).toThrow("in words joined by one");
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
  expect(() => seriesVideos(AulaSeries({ id: "s", title: "S", videos: [video("same"), video("same")] }))).toThrow(
    'AulaSeries: two videos have the id "same": "Video" and "Video"',
  );
  // A video and a series of one list can share an id: a video id is unique among the videos.
  const shared = AulaSeries({ id: "s", title: "S", videos: [video("same"), series("same", "Other")] });
  expect(seriesVideos(shared).videos.map((each) => each.video.id)).toEqual(["same", "other"]);
  const deep = AulaSeries({
    id: "s",
    title: "S",
    videos: [video("same"), AulaSeries({ id: "inner", title: "Inner", videos: [video("same")] })],
  });
  expect(() => seriesVideos(deep)).toThrow('two videos have the id "same"');
  const once = video("once");
  const twice = AulaSeries({
    id: "s",
    title: "S",
    videos: [once, AulaSeries({ id: "inner", title: "Inner", videos: [once] })],
  });
  expect(() => seriesVideos(twice)).toThrow('the video "once" is two times in the series');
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
