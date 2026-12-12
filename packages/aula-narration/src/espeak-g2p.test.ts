// The Portuguese map of misaki 0.9.4 `EspeakG2P`, with no eSpeak: the raw line is the input.
import { expect, test } from "vitest";

import { mapEspeakG2p, prepareEspeakText } from "./espeak-g2p.ts";
import { tokenBatches } from "./tokens.ts";
import { KOKORO_VOCAB } from "./vocab.ts";

test("a raw pt-br line loses the tie and keeps the nasal vowel", () => {
  // phonemizer on "coração", before the map: the tie sits between the two vowels.
  expect(mapEspeakG2p("kˌoɾasˈɐ̃^ʊ̃ ")).toBe("kˌoɾasˈɐ̃ʊ̃");
});

test("the tie map uses Kokoro's letters, and a hyphen goes", () => {
  expect(mapEspeakG2p("a^ɪ")).toBe("I");
  expect(mapEspeakG2p("t^ʃ")).toBe("ʧ");
  expect(mapEspeakG2p("a-b")).toBe("ab");
});

test("parentheses go to angles for eSpeak and come back", () => {
  expect(prepareEspeakText("(oi)")).toBe("«oi»");
  expect(prepareEspeakText("«x»")).toBe("\u201Cx\u201D");
  expect(mapEspeakG2p("«oi»")).toBe("(oi)");
});

const coracao = async () => mapEspeakG2p("kˌoɾasˈɐ̃^ʊ̃ ");

test("coração is one Kokoro batch, with the combining tilde in the table", async () => {
  expect(await tokenBatches(KOKORO_VOCAB, coracao, "coração")).toEqual([
    { phonemes: "kˌoɾasˈɐ̃ʊ̃", ids: [53, 157, 57, 125, 43, 61, 156, 70, 17, 135, 17] },
  ]);
});
