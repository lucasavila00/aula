// The types of the part of engine.js that index.ts uses.

import type { GGUF } from "./gguf.js";

export class Phonemizer {
  phonemize(text: string): { symbols: string[]; ids: number[]; stress: number[]; unknown: string[] };
}

export function fromGGUF(file: GGUF): Promise<Phonemizer>;
