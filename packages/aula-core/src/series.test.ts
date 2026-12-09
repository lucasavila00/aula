// defineSeries (#1003): a group of videos in order, with one look and one voice. A video uses each
// of `recommendedNarrator`, `theme`, `card`, `fonts`, `lexicon` and the two pauses (#1009) that it
// does not give itself from the nearest series above it that gives it: the whole value, with no
// merge.
import { expect, test } from "vitest";

import { AulaError } from "./errors.ts";
import { asset, isAsset } from "./asset.ts";
import { defineChapter, defineProject, defineSeries, m, seriesVideos } from "./index.ts";
import type { Card, ProjectDefinition, SeriesDefinition } from "./index.ts";
import { diagnosticOf, v8Frames } from "./run.ts";
import { runUserCode } from "./user-code.ts";

const video = (id: string, more: Partial<Parameters<typeof defineProject>[0]> = {}): ProjectDefinition =>
  defineProject({ id, title: id.toUpperCase(), music: false, chapters: [], ...more });

const card: Card = () => undefined;
const own: Card = () => undefined;
const theme = { ...m.theme, background: "#101010" };
const rows = (): [] => [];
/** A series `id` with one video, whose id is its title in lowercase. */
const series = (id: string, title: string): SeriesDefinition =>
  defineSeries({ id, title, videos: [video(title.toLowerCase())] });

/** The project of the video `id` of `root`. */
const of = (root: ProjectDefinition | SeriesDefinition, id: string): ProjectDefinition => {
  const found = seriesVideos(root).videos.find((each) => each.project.id === id)?.project;
  if (found === undefined) throw new Error(`no video ${id}`);
  return found;
};

test("the videos come in the order of videos, with the nested series that hold them", () => {
  const root = defineSeries({
    id: "root",
    title: "Root",
    videos: [
      video("b"),
      defineSeries({
        id: "inner",
        title: "Inner",
        videos: [defineSeries({ id: "deep", title: "Deep", videos: [video("c")] })],
      }),
      video("a"),
    ],
  });
  const { title, videos } = seriesVideos(root);
  expect(title).toBe("Root");
  expect(videos.map((each) => [each.project.id, each.sections.map((section) => section.title)])).toEqual([
    ["b", []],
    ["c", ["Inner", "Deep"]],
    ["a", []],
  ]);
});

test("the nearest series wins, a video's own value wins, and a value replaces as a whole", () => {
  const lexicon = { phonon: { Phonon: { say: "foe non" } } };
  const root = defineSeries({
    id: "root",
    title: "Root",
    recommendedNarrator: "phonon/maeve",
    theme,
    card,
    lexicon,
    videos: [
      video("plain"),
      video("voiced", { recommendedNarrator: "phonon/hugh", lexicon: { aula: { Aula: { say: "ow la" } } } }),
      defineSeries({
        id: "inner",
        title: "Inner",
        recommendedNarrator: "aula-voice",
        card: own,
        videos: [video("nested")],
      }),
    ],
  });
  const plain = of(root, "plain");
  expect(plain.recommendedNarrator).toBe("phonon/maeve");
  expect(plain.theme).toBe(theme);
  expect(plain.card).toBe(card);
  expect(plain.lexicon).toBe(lexicon);
  const voiced = of(root, "voiced");
  expect(voiced.recommendedNarrator).toBe("phonon/hugh");
  // Its own lexicon, whole: no word of the series.
  expect(voiced.lexicon).toEqual({ aula: { Aula: { say: "ow la" } } });
  expect(voiced.theme).toBe(theme);
  const nested = of(root, "nested");
  expect(nested.recommendedNarrator).toBe("aula-voice");
  expect(nested.card).toBe(own);
  expect(nested.theme).toBe(theme);
});

test("a video alone uses only its own fields and aula's defaults", () => {
  const alone = video("alone");
  defineSeries({ id: "root", title: "Root", theme, recommendedNarrator: "phonon/maeve", videos: [alone] });
  const { videos } = seriesVideos(alone);
  expect(videos).toEqual([{ project: alone, sections: [] }]);
  expect(alone.recommendedNarrator).toBe("aula-voice");
  expect(alone.theme).toBeUndefined();
});

test("a font path of a series starts at the file of the defineSeries call", () => {
  const root = defineSeries({
    id: "root",
    title: "Root",
    fonts: [
      { family: "A", path: "fonts/a.ttf" },
      { family: "B", path: asset("./fonts/b.ttf") },
    ],
    videos: [video("v")],
  });
  const [first, second] = of(root, "v").fonts;
  expect(isAsset(first?.path)).toBe(true);
  expect(isAsset(first?.path) ? first.path.call : undefined).toBe(root.call);
  expect(isAsset(second?.path) ? second.path.path : "").toBe("./fonts/b.ttf");
});

test("a recommendedNarrator that is not a voice is voice-unknown at the defineSeries call", () => {
  const run = runUserCode(() =>
    // @ts-expect-error "nope" is not a voice.
    defineSeries({ id: "s", title: "S", recommendedNarrator: "nope", videos: [video("v")] }),
  );
  const line = v8Frames(new Error("the line"))[0]?.line ?? 0;
  const thrown = run._tag === "Left" ? run.left : undefined;
  expect(thrown).toBeInstanceOf(AulaError);
  const diagnostic = diagnosticOf(thrown, "", { frames: v8Frames, name: (file) => file, exists: () => true });
  expect(diagnostic.code).toBe("voice-unknown");
  expect(diagnostic.message).toContain("defineSeries");
  expect(diagnostic.location?.line).toBe(line - 2);
});

test("the pauses of a video are its own, else of the nearest series, else 2.0 s and 1.0 s", () => {
  const root = defineSeries({
    id: "root",
    title: "Root",
    pauseBetweenParagraphsSeconds: 3,
    pauseBetweenSentencesSeconds: 0.5,
    videos: [
      video("plain"),
      video("own", { pauseBetweenParagraphsSeconds: 0, pauseBetweenSentencesSeconds: 1.25 }),
      defineSeries({ id: "inner", title: "Inner", pauseBetweenSentencesSeconds: 0.75, videos: [video("nested")] }),
    ],
  });
  const pauses = (id: string): [number, number] => {
    const project = of(root, id);
    return [project.pauseBetweenParagraphsSeconds, project.pauseBetweenSentencesSeconds];
  };
  expect(pauses("plain")).toEqual([3, 0.5]);
  expect(pauses("own")).toEqual([0, 1.25]);
  expect(pauses("nested")).toEqual([3, 0.75]);
  const alone = video("alone");
  expect([alone.pauseBetweenParagraphsSeconds, alone.pauseBetweenSentencesSeconds]).toEqual([2, 1]);
});

test("a pause that is below 0 or not a finite number is pause-invalid at the define call", () => {
  for (const value of [-0.5, Number.NaN, Number.POSITIVE_INFINITY, "1"]) {
    const makes: (() => unknown)[] = [
      // @ts-expect-error a pause is a number.
      () => video("v", { pauseBetweenSentencesSeconds: value }),
      // @ts-expect-error a pause is a number.
      () => defineSeries({ id: "s", title: "S", pauseBetweenParagraphsSeconds: value, videos: [video("v")] }),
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
  expect(() => defineProject({ title: "T", music: false, chapters: [] })).toThrow("defineProject: the id is required");
  expect(() => video("Bad Id")).toThrow(
    'defineProject: the id "Bad Id" is not lowercase letters and digits, in words joined by one "-"',
  );
  expect(() => defineSeries({ id: "a--b", title: "S", videos: [video("v")] })).toThrow("in words joined by one");
  expect(() => defineChapter({ id: "-x", heading: "H", metaphor: "m", camera: "off", rows: () => [] })).toThrow(
    "defineChapter: the id",
  );
  const title = runUserCode(() => defineChapter({ id: "title", heading: "H", metaphor: "m", camera: "off", rows }));
  const thrown = title._tag === "Left" ? title.left : undefined;
  expect(thrown).toBeInstanceOf(AulaError);
  const diagnostic = diagnosticOf(thrown, "", { frames: v8Frames, name: (file) => file, exists: () => true });
  expect(diagnostic.code).toBe("id-invalid");
  expect(diagnostic.message).toBe('defineChapter: the id "title" is the name of the title card');
});

test("two chapters or two sibling series with one id, two videos with one id in the tree, or one video two times are errors", () => {
  expect(() =>
    defineProject({
      id: "v",
      title: "V",
      music: false,
      chapters: [
        defineChapter({ id: "same", heading: "One", metaphor: "m", camera: "off", rows }),
        defineChapter({ id: "same", heading: "Two", metaphor: "m", camera: "off", rows }),
      ],
    }),
  ).toThrow('defineProject: two chapters have the id "same": "One" and "Two"');
  expect(() => defineSeries({ id: "s", title: "S", videos: [series("same", "One"), series("same", "Two")] })).toThrow(
    'defineSeries: two series have the id "same": "One" and "Two"',
  );
  expect(() => seriesVideos(defineSeries({ id: "s", title: "S", videos: [video("same"), video("same")] }))).toThrow(
    'defineSeries: two videos have the id "same": "SAME" and "SAME"',
  );
  // A video and a series of one list can share an id: a video id is unique among the videos.
  const shared = defineSeries({ id: "s", title: "S", videos: [video("same"), series("same", "Other")] });
  expect(seriesVideos(shared).videos.map((each) => each.project.id)).toEqual(["same", "other"]);
  const deep = defineSeries({
    id: "s",
    title: "S",
    videos: [video("same"), defineSeries({ id: "inner", title: "Inner", videos: [video("same")] })],
  });
  expect(() => seriesVideos(deep)).toThrow('two videos have the id "same"');
  const once = video("once");
  const twice = defineSeries({
    id: "s",
    title: "S",
    videos: [once, defineSeries({ id: "inner", title: "Inner", videos: [once] })],
  });
  expect(() => seriesVideos(twice)).toThrow('the video "once" is two times in the series');
});

test("a series takes only its fields, and a section is a video or a series", () => {
  // @ts-expect-error A series has no music: each video has its own.
  expect(() => defineSeries({ id: "s", title: "S", music: false, videos: [video("v")] })).toThrow(
    "defineSeries: a series has no field music",
  );
  // @ts-expect-error A section is a video or a series.
  expect(() => defineSeries({ id: "s", title: "S", videos: [1] })).toThrow(
    "defineSeries: videos[0] is not made by defineProject or defineSeries",
  );
});
