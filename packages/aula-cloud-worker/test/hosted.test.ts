// The hosted files that a build mirrors (src/hosted.ts): every file of the site list, or only the
// files of the voices that `bundle.voices` of aula.json names, with their shared files.

import { expect, test } from "vitest";

import { hostedUrls, siteHostedUrls } from "../src/hosted.ts";

const file = (sha256: string, url: string) => ({ sha256, url });
const phononFile = (sha256: string) =>
  file(sha256, `https://assets.example/aula-models/phonon/${sha256}/voice.safetensors`);

const voice = (id: string, ...sha256: readonly string[]) => ({
  id,
  files: sha256.map((hash) => ({ sha256: hash })),
});

const voices = [
  voice("aula/emma", "weight"),
  voice("phonon/maeve", "shared", "maeve"),
  voice("phonon/zoey", "shared", "zoey"),
  voice("phonon/debora", "pt", "debora"),
];

const hosted = [
  file("weight", "https://assets.example/aula-voice/models/aula-voice/weight/aula-voice.avw"),
  phononFile("shared"),
  phononFile("maeve"),
  phononFile("zoey"),
  phononFile("pt"),
  phononFile("debora"),
  file("stem", "https://assets.example/aula-ost/stems/stem/take.wav"),
];

test("the hosted files of a build are the files of the language's default voice, the bundled voices and the stems", () => {
  expect(hostedUrls(hosted, voices, ["phonon/maeve"], "aula/emma")).toEqual([
    "https://assets.example/aula-voice/models/aula-voice/weight/aula-voice.avw",
    "https://assets.example/aula-models/phonon/shared/voice.safetensors",
    "https://assets.example/aula-models/phonon/maeve/voice.safetensors",
    "https://assets.example/aula-ost/stems/stem/take.wav",
  ]);
});

test("a bundle of no voice keeps the default voice and the stems, and no bundle keeps every voiced file", () => {
  expect(hostedUrls(hosted, voices, [], "aula/emma")).toEqual([
    "https://assets.example/aula-voice/models/aula-voice/weight/aula-voice.avw",
    "https://assets.example/aula-ost/stems/stem/take.wav",
  ]);
  expect(hostedUrls(hosted, voices, null, "aula/emma")).toEqual(hosted.map((one) => one.url));
});

/** A site list as `aula build` writes it, with its catalog shape. */
const siteList = (catalog: unknown, hostedFiles: readonly unknown[]) =>
  JSON.stringify({ _tag: "Right", right: { paths: { hosted: hostedFiles }, catalog } });

test("a site list with no per-language default voice (old aula) mirrors its paths.hosted unfiltered", () => {
  // An aula 0.43.0 site list: the catalog languages have `aulaVoice` and no `defaultVoice`.
  const old = siteList(
    {
      voices: [voice("aula/aula", "weight"), voice("phonon/maeve", "shared", "maeve")],
      languages: [
        {
          language: "en",
          tag: "en",
          locales: ["en-GB", "en-US"],
          aulaVoice: { host: "https://assets.example/", name: "aula-voice.avw", bytes: 1, sha256: "weight" },
        },
      ],
    },
    [hosted[0], hosted[1], hosted[2], hosted[6]],
  );
  expect(siteHostedUrls(old, ["phonon/maeve"], "en")).toEqual([
    "https://assets.example/aula-voice/models/aula-voice/weight/aula-voice.avw",
    "https://assets.example/aula-models/phonon/shared/voice.safetensors",
    "https://assets.example/aula-models/phonon/maeve/voice.safetensors",
    "https://assets.example/aula-ost/stems/stem/take.wav",
  ]);
});

test("a site list with per-language default voices filters to the default voice and the bundled voices", () => {
  const current = siteList(
    {
      voices,
      languages: [{ language: "en", tag: "en", locales: ["en-GB", "en-US"], defaultVoice: "aula/emma" }],
    },
    hosted,
  );
  expect(siteHostedUrls(current, ["phonon/maeve"], "en")).toEqual([
    "https://assets.example/aula-voice/models/aula-voice/weight/aula-voice.avw",
    "https://assets.example/aula-models/phonon/shared/voice.safetensors",
    "https://assets.example/aula-models/phonon/maeve/voice.safetensors",
    "https://assets.example/aula-ost/stems/stem/take.wav",
  ]);
});
