// AulaSeries (#1003) and AulaLibrary (#1642): a series is videos in order, with one house style,
// and a library is series in order. The theme of a video (#1157) is `m.theme`, then the part of
// the library, then the part of its series, then its own part: for each field the nearest value
// wins, and the font files and the words of the lexicon add up.
import { expect, test } from "vitest";

import { AulaError, diagnosticOf, fileAsset, getG2pMemoized, runUserCode, stackFrames } from "aula-engine";
import {
  AulaChapter,
  AulaLibrary,
  AulaThumbnail,
  AulaVideo,
  AulaSeries,
  resolveChapters,
  m,
  resolveVideo,
  resolveVideos,
  say,
  videoRun,
} from "../src/index.ts";
import { EN, resolvedVideo, lazy } from "./test-inputs.ts";
import type { LazyVideo, VideoInputs } from "../src/video.ts";
import type { Card } from "../src/index.ts";
import { nodeEngine } from "../src/node.ts";

/** The engine of the tests. */
const engine = await getG2pMemoized(await nodeEngine());

const video = (id: string, more: Partial<Parameters<typeof AulaVideo>[0]>): AulaVideo =>
  AulaVideo({
    thumbnail: () => Promise.resolve({ default: AulaThumbnail(() => m.Circle()) }),
    id,
    title: say`Video`,
    music: false,
    chapters: [],
    ...more,
  });

const card: Card = () => undefined;
const own: Card = () => undefined;
const rule = (id: string) => ({ id, options: {}, create: () => ({}) });
const timeline = (): [] => [];
/** A series `id` with one video, whose id is its title in lowercase. */
const series = (id: string, title: string): AulaSeries =>
  AulaSeries({ id, title, videos: [video(title.toLowerCase(), {})] });

/** The project of the video `id` of `root`. */
const of = (root: AulaVideo | AulaSeries | AulaLibrary, id: string, inputs: VideoInputs): LazyVideo => {
  const found = resolveVideos(root, inputs).videos.find((each) => each.id === id);
  if (found == null) throw new Error(`no video ${id}`);
  return found;
};

test("a library has its series in order, and each video has the id of its series", async () => {
  await using run = await videoRun(await nodeEngine());
  const root = AulaLibrary({
    id: "root",
    title: "Root",
    description: "All of it.",
    series: [
      AulaSeries({ id: "first", title: "First", description: "One.", videos: [video("b", {}), video("a", {})] }),
      AulaSeries({ id: "second", title: "Second", videos: [video("c", {})] }),
    ],
  });
  const resolved = resolveVideos(root, EN);
  expect(resolved).toMatchObject({ kind: "library", title: "Root", description: "All of it." });
  expect(resolved.series).toEqual([
    { id: "first", title: "First", description: "One.", videos: ["b", "a"] },
    { id: "second", title: "Second", description: undefined, videos: ["c"] },
  ]);
  expect(resolved.videos.map((each) => [each.id, each.series])).toEqual([
    ["b", "first"],
    ["a", "first"],
    ["c", "second"],
  ]);
  // A root series is a list of one series; a root video is a series of one video.
  const one = resolveVideos(AulaSeries({ id: "s", title: "S", videos: [video("v", {})] }), EN);
  expect(one).toMatchObject({ kind: "series", series: [{ id: "s", videos: ["v"] }] });
  const alone = resolveVideos(video("v", {}), EN);
  expect(alone).toMatchObject({ kind: "video", series: [{ id: "v", videos: ["v"] }] });
  expect(alone.videos[0]?.series).toBe("v");
});

test("each field comes from the video, else its series, else the library, else m.theme", async () => {
  await using run = await videoRun(await nodeEngine());
  const root = AulaLibrary({
    id: "root",
    title: "Root",
    theme: {
      picture: { background: "#101010", card },
      narration: { narrator: "phonon/maeve", paragraphPauseSeconds: 3, sentencePauseSeconds: 0.5 },
    },
    series: [
      AulaSeries({
        id: "outer",
        title: "Outer",
        videos: [
          video("plain", {}),
          video("own", { theme: { narration: { narrator: "phonon/hugh", paragraphPauseSeconds: 0 } } }),
        ],
      }),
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

test("the font files and the words of the lexicon add up from the root down; the nearest wins for one face or one word", async () => {
  await using run = await videoRun(await nodeEngine());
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

test("the theme of aula.json applies under the theme parts: series parts and the video's own win per field (#1433)", async () => {
  await using run = await videoRun(await nodeEngine());
  const rootTheme: m.ThemePart = { picture: { background: "#101010", ink: "#111111" } };
  const root = AulaLibrary({
    id: "root",
    title: "Root",
    theme: { picture: { accent: "#FF0000" } },
    series: [
      AulaSeries({
        id: "outer",
        title: "Outer",
        videos: [video("plain", {}), video("own", { theme: { picture: { ink: "#333333" } } })],
      }),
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
  // The theme part of the series wins over the library and the root theme, field by field.
  expect(of(root, "nested", applied).theme.picture).toMatchObject({ background: "#202020", accent: "#FF0000" });
  // A video alone with the root theme applied: m.theme, then the root theme, then its own part.
  const alone = resolveVideo(video("alone", { theme: { picture: { ink: "#333333" } } }), applied);
  expect(alone.theme.picture).toMatchObject({ background: "#101010", ink: "#333333" });
  // With no root theme, a video has only m.theme and its own part.
  expect((await resolvedVideo(video("plain-alone", {}))).theme.picture.background).not.toBe("#101010");
});

test("the rules add up from the root theme, the series and the video; the nearest part wins for one id", async () => {
  await using run = await videoRun(await nodeEngine());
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

test("base is no longer a field: AulaVideo and AulaSeries reject it (#1433)", async () => {
  await using run = await videoRun(await nodeEngine());
  expect(() =>
    Reflect.apply(AulaVideo, undefined, [{ id: "v", title: say`V`, music: false, chapters: [], base: {} }]),
  ).toThrow("AulaVideo: a video has no field base");
  expect(() =>
    Reflect.apply(AulaSeries, undefined, [{ id: "s", title: "S", base: {}, videos: [video("v", {})] }]),
  ).toThrow("AulaSeries: a series has no field base");
});

test("warningsAreErrors is a field of aula.json, not of a video or a series (#1652)", async () => {
  await using run = await videoRun(await nodeEngine());
  expect(() =>
    Reflect.apply(AulaVideo, undefined, [
      {
        thumbnail: () => Promise.resolve({ default: AulaThumbnail(() => m.Circle()) }),
        id: "v",
        title: say`V`,
        music: false,
        chapters: [],
        warningsAreErrors: true,
      },
    ]),
  ).toThrow("AulaVideo: a video has no field warningsAreErrors");
  expect(() =>
    Reflect.apply(AulaSeries, undefined, [{ id: "s", title: "S", warningsAreErrors: true, videos: [video("v", {})] }]),
  ).toThrow("AulaSeries: a series has no field warningsAreErrors");
  expect(() =>
    Reflect.apply(AulaLibrary, undefined, [
      { id: "l", title: "L", warningsAreErrors: true, series: [series("s", "V")] },
    ]),
  ).toThrow("AulaLibrary: a library has no field warningsAreErrors");
  // The value of the inputs (the root's aula.json) applies to every video.
  const root = AulaSeries({ id: "s", title: "S", videos: [video("a", {}), video("b", {})] });
  const strict = { ...EN, warningsAreErrors: true };
  expect(resolveVideos(root, strict).videos.map((each) => each.warningsAreErrors)).toEqual([true, true]);
  expect(resolveVideos(root, EN).videos.map((each) => each.warningsAreErrors)).toEqual([false, false]);
});

test("a video has no other field than its own", async () => {
  await using run = await videoRun(await nodeEngine());
  expect(() =>
    Reflect.apply(AulaVideo, undefined, [{ id: "v", title: say`V`, music: false, chapters: [], bogus: true }]),
  ).toThrow("AulaVideo: a video has no field bogus");
});

test("a video alone has its own part over m.theme, and no part of a series", async () => {
  await using run = await videoRun(await nodeEngine());
  const alone = video("alone", { theme: { picture: { background: "#202020" } } });
  AulaSeries({ id: "root", title: "Root", theme: { narration: { narrator: "phonon/maeve" } }, videos: [alone] });
  const [only] = resolveVideos(alone, EN).videos;
  // The video alone keeps only its own theme part (#1461).
  expect(only?.series).toBe("alone");
  expect(alone.theme).toEqual({ picture: { background: "#202020" } });
  expect(only?.theme).toEqual({ ...m.theme, picture: { ...m.theme.picture, background: "#202020" } });
  expect((await resolvedVideo(video("plain", {}))).theme).toEqual(m.theme);
});

test("a font file that is not an imported file is an error of the call, with the fix", async () => {
  await using run = await videoRun(await nodeEngine());
  const given = { picture: { fonts: [{ family: "C", file: "fonts/c.ttf" }] } };
  expect(() =>
    Reflect.apply(AulaSeries, undefined, [{ id: "root", title: "Root", theme: given, videos: [video("v", {})] }]),
  ).toThrow('AulaSeries: theme.picture.fonts[0].file: give an imported file, not the string "fonts/c.ttf"');
});

test("a narrator that is not a voice is voice-unknown at the AulaSeries call, when the run resolves it", async () => {
  await using opened = await videoRun(await nodeEngine());
  // The series is written with no run, as a module does at import: the run checks its narrator.
  const nope = AulaSeries({
    id: "s",
    title: "S",
    theme: { narration: { narrator: "nope" } },
    videos: [video("v", {})],
  });
  const line = stackFrames(engine, new Error("the line"))[0]?.line ?? 0;
  const run = runUserCode(() => resolveVideos(nope, EN));
  const thrown = run._tag === "Left" ? run.left : undefined;
  expect(thrown).toBeInstanceOf(AulaError);
  const diagnostic = diagnosticOf(engine, thrown, "", {
    frames: (made: Error) => stackFrames(engine, made),
    name: (file) => file,
    exists: () => true,
  });
  expect(diagnostic.code).toBe("voice-unknown");
  expect(diagnostic.message).toContain("AulaSeries: theme.narration.narrator");
  expect(diagnostic.location?.line).toBe(line - 6);
});

test("a pause that is below 0 or not a finite number is pause-invalid at the define call", async () => {
  await using opened = await videoRun(await nodeEngine());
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
      const diagnostic = diagnosticOf(engine, thrown, "", {
        frames: (made: Error) => stackFrames(engine, made),
        name: (file) => file,
        exists: () => true,
      });
      expect(diagnostic.code).toBe("pause-invalid");
    }
  }
});

test("an id is required, lowercase letters and digits in words joined by one -, for a video, a series and a chapter; a chapter is not title", async () => {
  await using run = await videoRun(await nodeEngine());
  expect(() =>
    // @ts-expect-error The id is required.
    AulaVideo({
      thumbnail: () => Promise.resolve({ default: AulaThumbnail(() => m.Circle()) }),
      title: say`T`,
      music: false,
      chapters: [],
    }),
  ).toThrow("AulaVideo: the id is required");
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
  const diagnostic = diagnosticOf(engine, thrown, "", {
    frames: (made: Error) => stackFrames(engine, made),
    name: (file) => file,
    exists: () => true,
  });
  expect(diagnostic.code).toBe("id-invalid");
  expect(diagnostic.message).toBe('AulaChapter: the id "title" is the name of the title card');
});

test("a chapter has no field but its own: `rows` is not accepted (#1419)", async () => {
  await using run = await videoRun(await nodeEngine());
  expect(() =>
    Reflect.apply(AulaChapter, undefined, [
      { id: "c", heading: say`H`, metaphor: "m", camera: "off", timeline: () => [], rows: () => [] },
    ]),
  ).toThrow("AulaChapter: a chapter has no field rows");
  expect(() =>
    Reflect.apply(AulaChapter, undefined, [{ id: "c", heading: say`H`, metaphor: "m", camera: "off", bogus: true }]),
  ).toThrow("AulaChapter: a chapter has no field bogus");
});

test("two chapters with one id, two videos or series with one id, or one video two times are errors", async () => {
  await using run = await videoRun(await nodeEngine());
  await expect(
    resolveChapters(
      resolveVideo(
        AulaVideo({
          thumbnail: () => Promise.resolve({ default: AulaThumbnail(() => m.Circle()) }),
          id: "v",
          title: say`V`,
          music: false,
          chapters: [
            lazy(AulaChapter({ id: "same", heading: say`One`, metaphor: "m", camera: "off", timeline })),
            lazy(AulaChapter({ id: "same", heading: say`Two`, metaphor: "m", camera: "off", timeline })),
          ],
        }),
        EN,
      ),
    ),
  ).rejects.toThrow('AulaVideo: two chapters have the id "same": "One" and "Two"');
  expect(() =>
    resolveVideos(AulaSeries({ id: "s", title: "S", videos: [video("same", {}), video("same", {})] }), EN),
  ).toThrow('two parts of the site have the id "same"');
  // The ids of the series and of the videos of a library are one namespace: the URL of each.
  const sharing = AulaLibrary({
    id: "l",
    title: "L",
    series: [AulaSeries({ id: "same", title: "S", videos: [video("same", {})] })],
  });
  expect(() => resolveVideos(sharing, EN)).toThrow('two parts of the site have the id "same"');
  const twoSeries = AulaLibrary({ id: "l", title: "L", series: [series("same", "One"), series("same", "Two")] });
  expect(() => resolveVideos(twoSeries, EN)).toThrow('two parts of the site have the id "same"');
  const once = video("once", {});
  const twice = AulaLibrary({
    id: "l",
    title: "L",
    series: [AulaSeries({ id: "a", title: "A", videos: [once] }), AulaSeries({ id: "b", title: "B", videos: [once] })],
  });
  expect(() => resolveVideos(twice, EN)).toThrow('AulaSeries: the video "once" is listed two times');
});

test("a series takes only its fields and holds only videos; a library holds only series", async () => {
  await using run = await videoRun(await nodeEngine());
  // @ts-expect-error A series has no music: each video has its own.
  expect(() => AulaSeries({ id: "s", title: "S", music: false, videos: [video("v")] })).toThrow(
    "AulaSeries: a series has no field music",
  );
  // @ts-expect-error The style of a series is in its theme.
  expect(() => AulaSeries({ id: "s", title: "S", lexicon: {}, videos: [video("v")] })).toThrow(
    "AulaSeries: a series has no field lexicon",
  );
  // @ts-expect-error A series holds only videos.
  expect(() => AulaSeries({ id: "s", title: "S", videos: [1] })).toThrow("AulaSeries: videos[0] is not an AulaVideo");
  // @ts-expect-error A series holds only videos: AulaLibrary holds series.
  expect(() => AulaSeries({ id: "s", title: "S", videos: [series("inner", "V")] })).toThrow(
    "AulaSeries: videos[0] is a series: a series holds only videos",
  );
  // @ts-expect-error A library holds only series.
  expect(() => AulaLibrary({ id: "l", title: "L", series: [video("v", {})] })).toThrow(
    "AulaLibrary: series[0] is not an AulaSeries",
  );
  // @ts-expect-error A description is a string.
  expect(() => AulaLibrary({ id: "l", title: "L", description: 1, series: [series("s", "V")] })).toThrow(
    "AulaLibrary: the description must be a string",
  );
});

test("resolveChapters calls only the thunks of the chapters that it is asked for; a chapter that does not load keeps its place", async () => {
  await using run = await videoRun(await nodeEngine());
  const called: number[] = [];
  const chapter = (at: number) => () => {
    called.push(at);
    return Promise.resolve({
      default: AulaChapter({ id: `c${String(at)}`, heading: say`C`, metaphor: "m", camera: "off", timeline }),
    });
  };
  const broken = new Error("half-written");
  const lazyVideo = resolveVideo(
    AulaVideo({
      thumbnail: () => Promise.reject(new Error("no thumbnail loads")),
      id: "v",
      title: say`V`,
      music: false,
      chapters: [
        chapter(1),
        () => Promise.reject(broken),
        // @ts-expect-error A module with no AulaChapter as its default export.
        () => Promise.resolve({ default: { id: "c3" } }),
        chapter(4),
      ],
    }),
    EN,
  );
  const fourth = await resolveChapters(lazyVideo, [4]);
  expect(called).toEqual([4]);
  expect(fourth.chapters.map((c) => c.id)).toEqual(["1", "2", "3", "c4"]);
  expect([...fourth.unloaded]).toEqual([1, 2, 3]);
  const all = await resolveChapters(lazyVideo);
  expect(all.chapters.map((c) => c.id)).toEqual(["c1", "2", "3", "c4"]);
  expect([...all.unloaded]).toEqual([2, 3]);
  expect(() => all.chapters[1]?.timeline()).toThrow(broken);
  expect(() => all.chapters[2]?.timeline()).toThrow("the chapter module has no AulaChapter as its default export");
});
