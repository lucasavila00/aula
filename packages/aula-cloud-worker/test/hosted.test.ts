// The hosted files that a build mirrors (src/hosted.ts): every file of the site list, or only the
// files of the voices that `bundle.voices` of aula.json names, with their shared files.

import { expect, test } from "vitest";

import { hostedUrls } from "../src/hosted.ts";

const file = (sha256: string, url: string) => ({ sha256, url });
const phononFile = (sha256: string) =>
  file(sha256, `https://aula.lucasavila.com/aula-models/phonon/${sha256}/voice.safetensors`);

const voice = (id: string, ...sha256: readonly string[]) => ({
  id,
  files: sha256.map((hash) => ({ sha256: hash })),
});

const voices = [
  voice("aula/aula", "weight"),
  voice("phonon/maeve", "shared", "maeve"),
  voice("phonon/zoey", "shared", "zoey"),
  voice("phonon/debora", "pt", "debora"),
];

const hosted = [
  file("weight", "https://aula.lucasavila.com/aula-voice/models/aula-voice/weight/aula-voice.avw"),
  phononFile("shared"),
  phononFile("maeve"),
  phononFile("zoey"),
  phononFile("pt"),
  phononFile("debora"),
  file("stem", "https://aula.lucasavila.com/aula-ost/stems/stem/take.wav"),
];

test("the hosted files of a build are the files of aula/aula, the bundled voices and the stems", () => {
  expect(hostedUrls(hosted, voices, ["phonon/maeve"])).toEqual([
    "https://aula.lucasavila.com/aula-voice/models/aula-voice/weight/aula-voice.avw",
    "https://aula.lucasavila.com/aula-models/phonon/shared/voice.safetensors",
    "https://aula.lucasavila.com/aula-models/phonon/maeve/voice.safetensors",
    "https://aula.lucasavila.com/aula-ost/stems/stem/take.wav",
  ]);
});

test("a bundle of no voice keeps aula/aula and the stems, and no bundle keeps every voiced file", () => {
  expect(hostedUrls(hosted, voices, [])).toEqual([
    "https://aula.lucasavila.com/aula-voice/models/aula-voice/weight/aula-voice.avw",
    "https://aula.lucasavila.com/aula-ost/stems/stem/take.wav",
  ]);
  expect(hostedUrls(hosted, voices, null)).toEqual(hosted.map((one) => one.url));
});
