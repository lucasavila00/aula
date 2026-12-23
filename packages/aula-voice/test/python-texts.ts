// The narrator's tokens of a text, and those of the Python model of the G2P for the texts of
// crates/aula-voice-g2p/tests/data. The Rust test reads all of those texts with the model alone. The
// engine first says numbers, symbols and file names as words, so the texts with those are not here.
import { readFileSync } from "node:fs";

import { pageEngine } from "aula-engine/test";
import { textTokens } from "../src/program.ts";

/** The engine of the tests, as a capability. */
export const engineCapabilities = await pageEngine();

/** The phonemes of a text that the narrator reads with the video lexicon `lexicon`. */
export const reader =
  (lexicon: Parameters<typeof textTokens>[1], language: Parameters<typeof textTokens>[2]) =>
  async (text: string): Promise<string> =>
    (await textTokens(engineCapabilities, lexicon, language)(text)).map((batch) => batch.phonemes).join(" ");

const FILES = { "pt-br": "neural_pt.tsv", es: "neural_es.tsv" } as const;

/** A text that the engine changes before the model: a digit, a power, a symbol or a file name, or a text with
 * no letter, which the model does not read. */
const CHANGED = /[\d²³/]|\w\.\w|^\P{L}*$/u;

const tokenizer: { model: { vocab: Readonly<Record<string, number>> } } = JSON.parse(
  readFileSync(new URL("../../dev-scripts/fixtures/kokoro-tokenizer.json", import.meta.url), "utf8"),
);

interface Tokens {
  text: string;
  ids: number[];
}

/** The token ids of each text of Python: a symbol that is not in the token table is dropped, as the
 * tokenizer of aula-voice does. The engine keeps one space where a dropped mark has a space on each side. */
export const pythonTokens = (language: keyof typeof FILES): Tokens[] =>
  readFileSync(new URL(`../../../crates/aula-voice-g2p/tests/data/${FILES[language]}`, import.meta.url), "utf8")
    .split("\n")
    .filter((line) => line !== "")
    .map((line) => line.split("\t"))
    .filter(([text = ""]) => !CHANGED.test(text))
    .map(([text = "", phonemes = ""]) => {
      const kept = Array.from(phonemes).filter((symbol) => symbol in tokenizer.model.vocab);
      const said = kept.join("").replace(/ +/g, " ").trim();
      return { text, ids: Array.from(said).flatMap((symbol) => tokenizer.model.vocab[symbol] ?? []) };
    });

/** The token ids that the voice gets for each of `texts`. */
export const engineTokens = (language: keyof typeof FILES, texts: readonly string[]): Promise<Tokens[]> =>
  Promise.all(
    texts.map(async (text) => {
      const batches = await textTokens(engineCapabilities, {}, language)(text);
      return { text, ids: batches.flatMap((batch) => [...batch.ids]) };
    }),
  );
