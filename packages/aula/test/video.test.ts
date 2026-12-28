// The video (#1003). Its theme (#1157) is `m.theme`, then the theme of the project, then that of its playlist, then its own
// part: for each field the nearest value wins, and the font files and the words of the lexicon add up.
import { expect, test } from "vitest";

import { AulaError, diagnosticOf, fileAsset, runUserCode, stackFrames } from "aula-engine";
import {
  AulaChapter,
  AulaThumbnail,
  AulaVideo,
  resolveChapters,
  m,
  paragraph,
  resolveVideo,
  say,
  videoRun,
} from "../src/index.ts";
import { EN, resolvedVideo, lazy } from "./test-inputs.ts";
import type { Card } from "../src/index.ts";
import { pageEngine } from "aula-engine/test";

/** The root bag of the tests. */
const tested = await pageEngine();

const video = (more: Partial<Parameters<typeof AulaVideo>[0]>): AulaVideo =>
  AulaVideo({
    thumbnail: () => Promise.resolve({ default: AulaThumbnail(() => m.Circle()) }),
    title: say`Video`,
    music: false,
    chapters: [],
    ...more,
  });

const card: Card = () => undefined;
const own: Card = () => undefined;
const rule = () => ({ options: {}, create: () => ({}) });
const timeline = (): [] => [];
test("each field comes from the video, else its playlist, else the project, else m.theme", async () => {
  await using _run = await videoRun(await pageEngine());
  const projectTheme: m.ThemePart = {
    picture: { background: "#101010", card },
    narration: { narrator: "acme/maeve", paragraphPauseSeconds: 3, sentencePauseSeconds: 0.5 },
  };
  const plain = resolveVideo(video({}), { ...EN, projectTheme }).theme;
  expect(plain.picture).toEqual({ ...m.theme.picture, background: "#101010", card });
  expect(plain.narration).toEqual({
    ...m.theme.narration,
    narrator: "acme/maeve",
    paragraphPauseSeconds: 3,
    sentencePauseSeconds: 0.5,
  });
  expect(plain.captions).toEqual(m.theme.captions);
  const playlistTheme: m.ThemePart = {
    picture: { card: own },
    narration: { narrator: "aula/george", sentencePauseSeconds: 0.75 },
  };
  const inPlaylist = { ...EN, projectTheme, playlistTheme };
  const nested = resolveVideo(video({}), inPlaylist).theme;
  expect(nested.picture).toMatchObject({ background: "#101010", card: own });
  expect(nested.narration).toMatchObject({
    narrator: "aula/george",
    paragraphPauseSeconds: 3,
    sentencePauseSeconds: 0.75,
  });
  const theme: m.ThemePart = { narration: { narrator: "acme/hugh", paragraphPauseSeconds: 0 } };
  const ownTheme = resolveVideo(video({ theme }), inPlaylist).theme;
  expect(ownTheme.picture.card).toBe(own);
  expect(ownTheme.narration).toMatchObject({
    narrator: "acme/hugh",
    paragraphPauseSeconds: 0,
    sentencePauseSeconds: 0.75,
  });
  // The video keeps only its own part (#1461).
  expect(video({ theme }).theme).toEqual(theme);
  expect((await resolvedVideo(video({}))).theme).toEqual(m.theme);
});

test("the font files and the words of the lexicon add up from the project down; the nearest wins for one face or one word", async () => {
  await using _run = await videoRun(await pageEngine());
  const projectTheme: m.ThemePart = {
    picture: {
      fonts: [
        { family: "A", file: fileAsset("fonts/a.ttf") },
        { family: "B", weight: 700, file: fileAsset("fonts/b-root.ttf") },
      ],
    },
    narration: { lexicon: { Phonon: { say: "foe non" }, Aula: { say: "aw la" } } },
  };
  const theme: m.ThemePart = {
    picture: { fonts: [{ family: "b", weight: "BOLD", file: fileAsset("fonts/b-video.ttf") }] },
    narration: { lexicon: { Aula: { say: "ow la" } } },
  };
  const { picture, narration } = resolveVideo(video({ theme }), { ...EN, projectTheme }).theme;
  expect(picture.fonts.map((font) => font.file.file)).toEqual(["fonts/a.ttf", "fonts/b-video.ttf"]);
  expect(narration.lexicon).toEqual({ Phonon: { say: "foe non" }, Aula: { say: "ow la" } });
});

test("the rules add up from the project theme, the playlist and the video; the nearest part wins for one id", async () => {
  await using _run = await videoRun(await pageEngine());
  const [a, b, c] = [rule(), rule(), rule()];
  const aAgain = { ...a, options: { again: true } };
  const { rules } = resolveVideo(video({ theme: { rules: { c, a: aAgain } } }), {
    ...EN,
    projectTheme: { rules: { a } },
    playlistTheme: { rules: { b } },
  }).theme;
  expect(Object.keys(rules)).toEqual(["a", "b", "c"]);
  expect(rules["a"]).toBe(aAgain);
});

test("a video has no other field than its own", async () => {
  await using _run = await videoRun(await pageEngine());
  expect(() =>
    Reflect.apply(AulaVideo, undefined, [{ title: say`V`, music: false, chapters: [], bogus: true }]),
  ).toThrow("AulaVideo: a video has no field bogus");
  // aula.json gives them.
  for (const field of ["id", "linkId", "warningsAreErrors"])
    expect(() => Reflect.apply(AulaVideo, undefined, [{ title: say`V`, [field]: "x" }])).toThrow(
      `AulaVideo: a video has no field ${field}`,
    );
});

test("a font file that is not an imported file is an error of the call, with the fix", async () => {
  await using _run = await videoRun(await pageEngine());
  const given = { picture: { fonts: [{ family: "C", file: "fonts/c.ttf" }] } };
  // @ts-expect-error a font file is an imported file.
  expect(() => video({ theme: given })).toThrow(
    'AulaVideo: theme.picture.fonts[0].file: give an imported file, not the string "fonts/c.ttf"',
  );
});

test("a pause that is below 0 or not a finite number is pause-invalid at the define call", async () => {
  await using _opened = await videoRun(await pageEngine());
  for (const value of [-0.5, Number.NaN, Number.POSITIVE_INFINITY, "1"]) {
    const makes: (() => unknown)[] = [
      // @ts-expect-error a pause is a number.
      () => video({ theme: { narration: { sentencePauseSeconds: value } } }),
      // @ts-expect-error a pause is a number.
      () => paragraph({}, { paragraphPauseSeconds: value }),
    ];
    for (const make of makes) {
      const run = runUserCode(make);
      const thrown = run._tag === "Left" ? run.left : undefined;
      expect(thrown).toBeInstanceOf(AulaError);
      const diagnostic = diagnosticOf(tested, thrown, "", {
        frames: (made: Error) => stackFrames(tested, made),
        name: (file) => file,
        exists: () => true,
      });
      expect(diagnostic.code).toBe("pause-invalid");
    }
  }
});

test("an id is lowercase letters and digits in words joined by one -, for a chapter; a chapter is not title", async () => {
  await using _run = await videoRun(await pageEngine());
  expect(() =>
    AulaChapter({ id: "-x", heading: say`H`, metaphor: "m", ambientMotion: "off", timeline: () => [] }),
  ).toThrow("AulaChapter: the id");
  const title = runUserCode(() =>
    AulaChapter({ id: "title", heading: say`H`, metaphor: "m", ambientMotion: "off", timeline }),
  );
  const thrown = title._tag === "Left" ? title.left : undefined;
  expect(thrown).toBeInstanceOf(AulaError);
  const diagnostic = diagnosticOf(tested, thrown, "", {
    frames: (made: Error) => stackFrames(tested, made),
    name: (file) => file,
    exists: () => true,
  });
  expect(diagnostic.code).toBe("id-invalid");
  expect(diagnostic.message).toBe('AulaChapter: the id "title" is the name of the title card');
});

test("a chapter has no field but its own: `rows` is not accepted (#1419)", async () => {
  await using _run = await videoRun(await pageEngine());
  expect(() =>
    Reflect.apply(AulaChapter, undefined, [
      { id: "c", heading: say`H`, metaphor: "m", ambientMotion: "off", timeline: () => [], rows: () => [] },
    ]),
  ).toThrow("AulaChapter: a chapter has no field rows");
  expect(() =>
    Reflect.apply(AulaChapter, undefined, [
      { id: "c", heading: say`H`, metaphor: "m", ambientMotion: "off", bogus: true },
    ]),
  ).toThrow("AulaChapter: a chapter has no field bogus");
});

test("a chapter with no metaphor or no timeline, or with a bad one, is an error that names the field (#2730)", async () => {
  await using _run = await videoRun(await pageEngine());
  const fields = { id: "c", heading: say`H`, metaphor: "m", ambientMotion: "off", timeline };
  const chapter = (more: object) => () => Reflect.apply(AulaChapter, undefined, [{ ...fields, ...more }]);
  expect(chapter({ metaphor: undefined })).toThrow("AulaChapter: the chapter has no metaphor");
  expect(chapter({ metaphor: 3 })).toThrow("AulaChapter: the metaphor is not a string");
  expect(chapter({ timeline: undefined })).toThrow("AulaChapter: the chapter has no timeline");
  expect(chapter({ timeline: [] })).toThrow("AulaChapter: the timeline is not a function");
});

test("two chapters with one id are an error", async () => {
  await using _run = await videoRun(await pageEngine());
  await expect(
    resolveChapters(
      resolveVideo(
        AulaVideo({
          thumbnail: () => Promise.resolve({ default: AulaThumbnail(() => m.Circle()) }),
          title: say`V`,
          music: false,
          chapters: [
            lazy(AulaChapter({ id: "same", heading: say`One`, metaphor: "m", ambientMotion: "off", timeline })),
            lazy(AulaChapter({ id: "same", heading: say`Two`, metaphor: "m", ambientMotion: "off", timeline })),
          ],
        }),
        EN,
      ),
    ),
  ).rejects.toThrow('AulaVideo: two chapters have the id "same": "One" and "Two"');
});

test("resolveChapters calls only the thunks of the chapters that it is asked for; a chapter that does not load keeps its place", async () => {
  await using _run = await videoRun(await pageEngine());
  const called: number[] = [];
  const chapter = (at: number) => () => {
    called.push(at);
    return Promise.resolve({
      default: AulaChapter({ id: `c${String(at)}`, heading: say`C`, metaphor: "m", ambientMotion: "off", timeline }),
    });
  };
  const broken = new Error("half-written");
  const lazyVideo = resolveVideo(
    AulaVideo({
      thumbnail: () => Promise.reject(new Error("no thumbnail loads")),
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
