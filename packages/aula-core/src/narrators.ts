// Written by packages/dev-scripts/phonon-voices.ts from the pinned catalogue. Do not edit.

import type { NarratorInfo } from "./voices.ts";

/** The voices of aula, by id `<provider>/<voice>` (#1040, #1071): `aula/aula` (the model
 * aula-voice, which learns from Kokoro's British voice bf_emma), then the English voices of the
 * catalogue of Phonon (#934), `phonon/<name>`. */
export const NARRATORS = {
  "aula/aula": {
    provider: "aula",
    language: "en-gb",
    name: "aula-voice",
    gender: "female",
    description: "Fast, and loaded by default. aula's own voice.",
  },
  "phonon/zoey": {
    provider: "phonon",
    language: "en-us",
    name: "Zoey",
    gender: "female",
    description:
      "Playful, upbeat and Gen Z energy voice with a standard American accent. Perfect for engaging conversations!",
  },
  "phonon/juniper": {
    provider: "phonon",
    language: "en-us",
    name: "Juniper",
    gender: "female",
    description:
      "Cheerful presence with real resonance under it, personable when the copy turns intimate and decisive on the final line.",
  },
  "phonon/everly": {
    provider: "phonon",
    language: "en-us",
    name: "Everly",
    gender: "female",
    description: "Rounded, soft-edged tone with gentle lift at the end of phrases and an easy, relaxed delivery.",
  },
  "phonon/harper": {
    provider: "phonon",
    language: "en-us",
    name: "Harper",
    gender: "female",
    description: "Modern, confident and friendly voice with a standard American accent.",
  },
  "phonon/hadley": {
    provider: "phonon",
    language: "en-us",
    name: "Hadley",
    gender: "female",
    description: "Settled, even-toned and genuinely kind, with crisp consonants that hold up over a handset.",
  },
  "phonon/delia": {
    provider: "phonon",
    language: "en-us",
    name: "Delia",
    gender: "female",
    description: "Low, grounded and quick to the point, with a sincerity that keeps an apology honest.",
  },
  "phonon/easton": {
    provider: "phonon",
    language: "en-us",
    name: "Easton",
    gender: "male",
    description:
      "Punchy and close in, with crisp consonant attack that cuts through a music bed and pitch that lifts across each line.",
  },
  "phonon/micah": {
    provider: "phonon",
    language: "en-us",
    name: "Micah",
    gender: "male",
    description:
      "Buoyant and high in energy, with a playful lift at the ends of phrases and clean attack that survives a loud mix.",
  },
  "phonon/trevor": {
    provider: "phonon",
    language: "en-us",
    name: "Trevor",
    gender: "male",
    description:
      "Buoyant energy over a resonant mid-low core, phrases landing softly and consonants cutting through a handset.",
  },
  "phonon/russell": {
    provider: "phonon",
    language: "en-us",
    name: "Russell",
    gender: "male",
    description:
      "A high-energy American adult voice that pushes and encourages with the intensity of someone who genuinely believes in you.",
  },
  "phonon/preston": {
    provider: "phonon",
    language: "en-us",
    name: "Preston",
    gender: "male",
    description:
      "Trim, focused delivery with clean edges on every consonant and a steady, low-set core that carries through phone bandwidth.",
  },
  "phonon/miles": {
    provider: "phonon",
    language: "en-us",
    name: "Miles",
    gender: "male",
    description:
      "Resonant and decisive, with genuine dynamic range, dropping right down for one clause then driving back up.",
  },
  "phonon/maeve": {
    provider: "phonon",
    language: "en-gb",
    name: "Maeve",
    gender: "female",
    description:
      "A sparky, attentive British English adult voice that gets to the point with a smile. Ideal for fast, efficient customer support and helpful voice assistants.",
  },
  "phonon/freya": {
    provider: "phonon",
    language: "en-gb",
    name: "Freya",
    gender: "female",
    description:
      "A young British voice, glossy and confident with fast, girly chatter and bubbly sparkle, perfect for a friendly receptionist or assistant.",
  },
  "phonon/pippa": {
    provider: "phonon",
    language: "en-gb",
    name: "Pippa",
    gender: "female",
    description:
      "A confident, upbeat British English adult voice with infectious energy. Perfect for proactive assistants and motivating customer success calls.",
  },
  "phonon/elodie-rose": {
    provider: "phonon",
    language: "en-gb",
    name: "Elodie-Rose",
    gender: "female",
    description:
      "A young British voice with sharp, enthusiastic energy and crisp articulation, sparky and to the point for customer support and care.",
  },
  "phonon/imogen": {
    provider: "phonon",
    language: "en-gb",
    name: "Imogen",
    gender: "female",
    description:
      "A bubbly, friendly British English adult voice that puts callers instantly at ease. Great for onboarding assistants and warm concierge interactions.",
  },
  "phonon/lottie": {
    provider: "phonon",
    language: "en-gb",
    name: "Lottie",
    gender: "female",
    description:
      "Sparky and to the point, high forward energy with clean edges on the consonants and the range to drop low for one line then climb back.",
  },
  "phonon/alfie": {
    provider: "phonon",
    language: "en-gb",
    name: "Alfie",
    gender: "male",
    description:
      "Punchy and forward, with crisp consonant attack and a pitch that lifts across a line, sitting high over a music bed.",
  },
  "phonon/hugh": {
    provider: "phonon",
    language: "en-gb",
    name: "Hugh",
    gender: "male",
    description: "Soft and close, airy in texture, with lively pitch movement and an attentive, sincere delivery.",
  },
  "phonon/edwin": {
    provider: "phonon",
    language: "en-gb",
    name: "Edwin",
    gender: "male",
    description: "Efficient and firm, sincere in attention, with tidy articulation that holds up at phone bandwidth.",
  },
  "phonon/spencer": {
    provider: "phonon",
    language: "en-gb",
    name: "Spencer",
    gender: "male",
    description: "Light and airy, sitting a touch higher, with crisp consonants and a slow, patient delivery.",
  },
  "phonon/toby": {
    provider: "phonon",
    language: "en-gb",
    name: "Toby",
    gender: "male",
    description:
      "A sparky, attentive British English adult voice that gets to the point with a smile. Ideal for fast, efficient customer support and helpful voice assistants.",
  },
  "phonon/teddy": {
    provider: "phonon",
    language: "en-gb",
    name: "Teddy",
    gender: "male",
    description:
      "Sparky and close in, quick off the mark, with firm consonants and the range to drop right down for a clause then come back up.",
  },
  "phonon/bryony": {
    provider: "phonon",
    language: "en-gb",
    name: "Bryony",
    gender: "female",
    description:
      "Full, rich mid-range tones, softly relaxed and spoken close to the mic, moving briskly with light pitch play.",
  },
} as const satisfies Record<string, NarratorInfo>;

/** The id of a voice: a key of `NARRATORS`. */
export type Narrator = keyof typeof NARRATORS;
