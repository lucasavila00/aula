// The hosted files of a site of `aula site --copy-assets` (#1560): the aula voice and the voices of
// `bundle.voices`, and only the stems of the beds of the videos. A voice that a video recommends or
// uses and that the site does not bundle is an error.
import { beforeAll, expect, test } from "vitest";

import { TAGGER_FILES } from "aula-engine";
import { voiceFiles, VOICES } from "aula-voice";
import { type Track, voices } from "@beff/aula";

import { pickBed } from "../src/music.ts";
import { projectFiles, siteVoices } from "../src/hosted.ts";
import { nodeEngine } from "@beff/aula/node";
import { g2p } from "aula-engine";

/** The engine of the tests. */
const engine = await g2p(await nodeEngine());

beforeAll(async () => {});

const video = (
  id: string,
  narrator: "aula/aula" | "phonon/hugh" | "phonon/maeve",
  seed: string | null | undefined,
  track: Track,
) =>
  ({
    id,
    music: seed == null ? false : { seed, track },
    narrator,
    voice: narrator,
    language: "en",
  }) as const;

/** The SHA-256 of each of `files`. */
const paths = (files: readonly { sha256: string }[]): string[] => files.map((file) => file.sha256);

test("the aula voice, the voices of bundle.voices and the stems of the beds of the videos, and no other", () => {
  const files = projectFiles(
    engine,
    [
      video("a", "phonon/hugh", "a", "major-125"),
      video("b", "aula/aula", null, "major-125"),
      video("c", "aula/aula", "c", "minor-94"),
    ],
    ["phonon/hugh"],
  );
  const expected = [
    ...paths(voiceFiles("aula/aula", "en")),
    ...paths(VOICES["phonon/hugh"].files),
    ...paths(pickBed(engine, "major-125", "a")),
    ...paths(pickBed(engine, "minor-94", "c")),
  ];
  expect(paths(files)).toEqual([...new Set(expected)].toSorted());
});

test('"all" bundles every voice', () => {
  expect(siteVoices("all")).toEqual(voices);
  expect(siteVoices([])).toEqual(["aula/aula"]);
  const files = paths(projectFiles(engine, [video("a", "phonon/hugh", null, "major-125")], "all"));
  for (const file of VOICES["phonon/maeve"].files) expect(files).toContain(file.sha256);
});

test("a voice that a video recommends or uses and that the site does not bundle is an error", () => {
  expect(() => projectFiles(engine, [video("intro", "phonon/hugh", null, "major-125")], [])).toThrow(
    'video "intro" recommends "phonon/hugh", but --copy-assets bundles only the voices in bundle.voices of aula.json, and "phonon/hugh" is not there',
  );
  expect(() =>
    projectFiles(
      engine,
      [{ ...video("intro", "aula/aula", null, "major-125"), voice: "phonon/maeve" }],
      ["phonon/hugh"],
    ),
  ).toThrow(
    'video "intro" uses "phonon/maeve", but --copy-assets bundles only the voices in bundle.voices of aula.json, and "phonon/maeve" is not there',
  );
});

test("a pt-BR or an es video adds the files of the tagger of its language only, with their license files; an en video adds none", () => {
  const taggerPaths = (language: "pt-BR" | "es") => paths(Object.values(TAGGER_FILES[language]));
  for (const language of ["pt-BR", "es"] as const) {
    const project = { ...video("p", "aula/aula", null, "major-125"), language } as const;
    expect(paths(projectFiles(engine, [project], []))).toEqual(
      [...new Set([...paths(voiceFiles("aula/aula", language)), ...taggerPaths(language)])].toSorted(),
    );
  }
  // A pt-BR video has no file of the Spanish tagger.
  const pt = paths(projectFiles(engine, [{ ...video("p", "aula/aula", null, "major-125"), language: "pt-BR" }], []));
  expect(pt.filter((file) => taggerPaths("es").includes(file))).toEqual([]);
  const en = paths(projectFiles(engine, [video("e", "aula/aula", null, "major-125")], []));
  expect(en.filter((file) => [...taggerPaths("pt-BR"), ...taggerPaths("es")].includes(file))).toEqual([]);
});
