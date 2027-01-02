// The video (#1003). Its theme (#1157) is `m.theme`, then the theme of the project, then that of its playlist, then its own
// part: for each field the nearest value wins, and the font files and the words of the lexicon add up.
import { expect, test } from "vitest";

import { AulaError, diagnosticOf, runUserCode, stackFrames } from "aula-engine";
import { AulaChapter, m, paragraph, say } from "../src/index.ts";
import { resolveChapters, videoRun } from "../src/commands.ts";
import { lazyVideo, partOf, resolvedVideo } from "./test-inputs.ts";
import type { Card } from "../src/index.ts";
import { fileAsset, pageEngine } from "aula-engine/test";

/** The root bag of the tests. */
const tested = await pageEngine();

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
  const plain = lazyVideo({ themes: [projectTheme] }).theme;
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
  const themes = [projectTheme, playlistTheme];
  const nested = lazyVideo({ themes }).theme;
  expect(nested.picture).toMatchObject({ background: "#101010", card: own });
  expect(nested.narration).toMatchObject({
    narrator: "aula/george",
    paragraphPauseSeconds: 3,
    sentencePauseSeconds: 0.75,
  });
  const theme: m.ThemePart = { narration: { narrator: "acme/hugh", paragraphPauseSeconds: 0.35 } };
  const ownTheme = lazyVideo({ themes, theme }).theme;
  expect(ownTheme.picture.card).toBe(own);
  expect(ownTheme.narration).toMatchObject({
    narrator: "acme/hugh",
    paragraphPauseSeconds: 0.35,
    sentencePauseSeconds: 0.75,
  });
  expect((await resolvedVideo({})).theme).toEqual(m.theme);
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
    narration: { lexicon: { Kokoro: { ipa: "ˈkəʊkəʊ ˈɹəʊ" }, Aula: { ipa: "ˈɔː ˈlɑː" } } },
  };
  const theme: m.ThemePart = {
    picture: { fonts: [{ family: "b", weight: "BOLD", file: fileAsset("fonts/b-video.ttf") }] },
    narration: { lexicon: { Aula: { ipa: "ˈaʊ ˈlɑː" } } },
  };
  const { picture, narration } = lazyVideo({ themes: [projectTheme], theme }).theme;
  expect(picture.fonts.map((font) => font.file.file)).toEqual(["fonts/a.ttf", "fonts/b-video.ttf"]);
  expect(narration.lexicon).toEqual({ Kokoro: { ipa: "ˈkəʊkəʊ ˈɹəʊ" }, Aula: { ipa: "ˈaʊ ˈlɑː" } });
});

test("the rules add up from the project theme, the playlist and the video; the nearest part wins for one id", async () => {
  await using _run = await videoRun(await pageEngine());
  const [a, b, c] = [rule(), rule(), rule()];
  const aAgain = { ...a, options: { again: true } };
  const { rules } = lazyVideo({
    themes: [{ rules: { a } }, { rules: { b } }],
    theme: { rules: { c, a: aAgain } },
  }).theme;
  expect(Object.keys(rules)).toEqual(["a", "b", "c"]);
  expect(rules["a"]).toBe(aAgain);
});

test("a font file that is not an imported file is an error, with the fix", async () => {
  await using _run = await videoRun(await pageEngine());
  const given = { picture: { fonts: [{ family: "C", file: "fonts/c.ttf" }] } };
  // @ts-expect-error a font file is an imported file.
  expect(() => lazyVideo({ theme: given })).toThrow(
    'theme.picture.fonts[0].file: give an imported file, not the string "fonts/c.ttf"',
  );
});

test("a pause that is below the smallest one or not a finite number is pause-invalid", async () => {
  await using _opened = await videoRun(await pageEngine());
  for (const value of [-0.5, 0, 0.3, Number.NaN, Number.POSITIVE_INFINITY, "1"]) {
    const makes: (() => unknown)[] = [
      // @ts-expect-error a pause is a number.
      () => lazyVideo({ theme: { narration: { sentencePauseSeconds: value } } }),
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
      expect(diagnostic.message).toContain("must be a number of seconds, 0.35 or more; it is ");
    }
  }
});

test("the id of a chapter is lowercase letters and digits in words joined by one -", async () => {
  await using _run = await videoRun(await pageEngine());
  expect(() =>
    AulaChapter({ id: "-x", heading: say`H`, metaphor: "m", ambientMotion: "off", timeline: () => [] }),
  ).toThrow("AulaChapter: the id");
});

test("a chapter has no field but its own: `rows` is not accepted (#1419)", async () => {
  await using _run = await videoRun(await pageEngine());
  expect(() =>
    Reflect.apply(AulaChapter, undefined, [
      { id: "c", heading: say`H`, metaphor: "m", ambientMotion: "off", timeline: () => [], rows: () => [] },
    ]),
  ).toThrow("AulaChapter: no field rows");
  expect(() =>
    Reflect.apply(AulaChapter, undefined, [
      { id: "c", heading: say`H`, metaphor: "m", ambientMotion: "off", bogus: true },
    ]),
  ).toThrow("AulaChapter: no field bogus");
});

test("a chapter with no metaphor or no timeline, or with a bad one, is an error that names the field (#2730)", async () => {
  await using _run = await videoRun(await pageEngine());
  const fields = { id: "c", heading: say`H`, metaphor: "m", ambientMotion: "off", timeline };
  const chapter = (more: object) => () => Reflect.apply(AulaChapter, undefined, [{ ...fields, ...more }]);
  expect(chapter({ metaphor: undefined })).toThrow("AulaChapter: there is no metaphor");
  expect(chapter({ metaphor: 3 })).toThrow("AulaChapter: the metaphor is not a string");
  expect(chapter({ timeline: undefined })).toThrow("AulaChapter: there is no timeline");
  expect(chapter({ timeline: [] })).toThrow("AulaChapter: the timeline is not a function");
});

test("two chapters with one id are an error", async () => {
  await using _run = await videoRun(await pageEngine());
  await expect(
    resolvedVideo({
      chapters: [
        AulaChapter({ id: "same", heading: say`One`, metaphor: "m", ambientMotion: "off", timeline }),
        AulaChapter({ id: "same", heading: say`Two`, metaphor: "m", ambientMotion: "off", timeline }),
      ],
    }),
  ).rejects.toThrow('two chapters of the video have the id "same": chapter 1 "One" and chapter 2 "Two"');
  // The intro is a chapter with the id `intro`, also when only the other chapter loads.
  const banks = lazyVideo({
    title: "Banks",
    chapters: [AulaChapter({ id: "intro", heading: say`One`, metaphor: "m", ambientMotion: "off", timeline })],
  });
  for (const only of [null, [1]]) {
    const resolved = resolveChapters(banks, { defaultExport: () => [3, 1] }, only);
    await expect(resolved).rejects.toMatchObject({
      message: 'two chapters of the video have the id "intro": chapter 0 "Banks" and chapter 1 "One"',
      hint: "give chapter 1 another id",
      at: { line: 3, col: 1 },
    });
  }
});

test("resolveChapters loads only the chapters that it is asked for; a chapter that does not load keeps its place", async () => {
  await using _run = await videoRun(await pageEngine());
  const called: number[] = [];
  const chapter = (at: number) => ({
    file: `c${String(at)}.ts`,
    load: () => {
      called.push(at);
      return Promise.resolve({
        default: AulaChapter({ id: `c${String(at)}`, heading: say`C`, metaphor: "m", ambientMotion: "off", timeline }),
      });
    },
  });
  const broken = new Error("half-written");
  const video = {
    ...lazyVideo({}),
    chapters: [chapter(1), { file: "c2.ts", load: () => Promise.reject(broken) }, partOf({ id: "c3" }), chapter(4)],
  };
  const fourth = await resolveChapters(video, {}, [4]);
  expect(called).toEqual([4]);
  expect(fourth.chapters.map((c) => c.id)).toEqual(["intro", "1", "2", "3", "c4"]);
  expect([...fourth.unloaded]).toEqual([0, 1, 2, 3]);
  const all = await resolveChapters(video, {});
  expect(all.chapters.map((c) => c.id)).toEqual(["intro", "c1", "2", "3", "c4"]);
  expect([...all.unloaded]).toEqual([2, 3]);
  expect(() => all.chapters[2]?.timeline()).toThrow(broken);
  expect(() => all.chapters[3]?.timeline()).toThrow("the default export of the module is not an AulaChapter");
});
