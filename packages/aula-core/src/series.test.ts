// defineSeries (#1003): a group of videos in order, with one look and one voice. A video uses each
// of `recommendedNarrator`, `theme`, `card`, `fonts` and `lexicon` that it does not give itself
// from the nearest series above it that gives it: the whole value, with no merge.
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

/** The project of the video `id` of `root`. */
const of = (root: ProjectDefinition | SeriesDefinition, id: string): ProjectDefinition => {
  const found = seriesVideos(root).videos.find((each) => each.project.id === id)?.project;
  if (found === undefined) throw new Error(`no video ${id}`);
  return found;
};

test("the videos come in the order of sections, with the nested series that hold them", () => {
  const root = defineSeries({
    id: "root",
    title: "Root",
    sections: [
      video("b"),
      defineSeries({
        id: "inner",
        title: "Inner",
        sections: [defineSeries({ id: "deep", title: "Deep", sections: [video("c")] })],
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
  const lexicon = { Phonon: { say: "foe non" } };
  const root = defineSeries({
    id: "root",
    title: "Root",
    recommendedNarrator: "phonon/maeve",
    theme,
    card,
    lexicon,
    sections: [
      video("plain"),
      video("voiced", { recommendedNarrator: "phonon/hugh", lexicon: { Aula: { say: "ow la" } } }),
      defineSeries({
        id: "inner",
        title: "Inner",
        recommendedNarrator: "aula-voice",
        card: own,
        sections: [video("nested")],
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
  expect(voiced.lexicon).toEqual({ Aula: { say: "ow la" } });
  expect(voiced.theme).toBe(theme);
  const nested = of(root, "nested");
  expect(nested.recommendedNarrator).toBe("aula-voice");
  expect(nested.card).toBe(own);
  expect(nested.theme).toBe(theme);
});

test("a video alone uses only its own fields and aula's defaults", () => {
  const alone = video("alone");
  defineSeries({ id: "root", title: "Root", theme, recommendedNarrator: "phonon/maeve", sections: [alone] });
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
    sections: [video("v")],
  });
  const [first, second] = of(root, "v").fonts;
  expect(isAsset(first?.path)).toBe(true);
  expect(isAsset(first?.path) ? first.path.call : undefined).toBe(root.call);
  expect(isAsset(second?.path) ? second.path.path : "").toBe("./fonts/b.ttf");
});

test("a recommendedNarrator that is not a voice is voice-unknown at the defineSeries call", () => {
  const run = runUserCode(() =>
    // @ts-expect-error "nope" is not a voice.
    defineSeries({ id: "s", title: "S", recommendedNarrator: "nope", sections: [video("v")] }),
  );
  const line = v8Frames(new Error("the line"))[0]?.line ?? 0;
  const thrown = run._tag === "Left" ? run.left : undefined;
  expect(thrown).toBeInstanceOf(AulaError);
  const diagnostic = diagnosticOf(thrown, "", { frames: v8Frames, name: (file) => file, exists: () => true });
  expect(diagnostic.code).toBe("voice-unknown");
  expect(diagnostic.message).toContain("defineSeries");
  expect(diagnostic.location?.line).toBe(line - 2);
});

test("an id is required and URL-safe, for a video, a series and a chapter", () => {
  // @ts-expect-error The id is required.
  expect(() => defineProject({ title: "T", music: false, chapters: [] })).toThrow("defineProject: the id is required");
  expect(() => video("Bad Id")).toThrow('defineProject: the id "Bad Id" is not a URL-safe slug');
  expect(() => defineSeries({ id: "a--b", title: "S", sections: [video("v")] })).toThrow("is not a URL-safe slug");
  expect(() => defineChapter({ id: "-x", heading: "H", metaphor: "m", camera: "off", rows: () => [] })).toThrow(
    "defineChapter: the id",
  );
});

test("two siblings with one id, two videos with one id in the tree, or one video two times are errors", () => {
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
  expect(() => defineSeries({ id: "s", title: "S", sections: [video("same"), video("same")] })).toThrow(
    'defineSeries: two sections have the id "same": "SAME" and "SAME"',
  );
  const deep = defineSeries({
    id: "s",
    title: "S",
    sections: [video("same"), defineSeries({ id: "inner", title: "Inner", sections: [video("same")] })],
  });
  expect(() => seriesVideos(deep)).toThrow('two videos have the id "same"');
  const once = video("once");
  const twice = defineSeries({
    id: "s",
    title: "S",
    sections: [once, defineSeries({ id: "inner", title: "Inner", sections: [once] })],
  });
  expect(() => seriesVideos(twice)).toThrow('the video "once" is two times in the series');
});

test("a series takes only its fields, and a section is a video or a series", () => {
  // @ts-expect-error A series has no music: each video has its own.
  expect(() => defineSeries({ id: "s", title: "S", music: false, sections: [video("v")] })).toThrow(
    "defineSeries: a series has no field music",
  );
  // @ts-expect-error A section is a video or a series.
  expect(() => defineSeries({ id: "s", title: "S", sections: [1] })).toThrow(
    "defineSeries: sections[0] is not made by defineProject or defineSeries",
  );
});
