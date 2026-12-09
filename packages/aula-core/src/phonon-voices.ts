// Written by packages/dev-scripts/phonon-voices.ts from the pinned catalogue. Do not edit.

import type { VoiceInfo } from "./voices.ts";

/** The ids of the Phonon voices (#934): the English voices of the catalogue, `phonon/<name>`. */
export const PHONON_VOICES = [
  "phonon/zoey",
  "phonon/juniper",
  "phonon/everly",
  "phonon/harper",
  "phonon/hadley",
  "phonon/delia",
  "phonon/easton",
  "phonon/micah",
  "phonon/trevor",
  "phonon/russell",
  "phonon/preston",
  "phonon/miles",
  "phonon/maeve",
  "phonon/freya",
  "phonon/pippa",
  "phonon/elodie-rose",
  "phonon/imogen",
  "phonon/lottie",
  "phonon/alfie",
  "phonon/hugh",
  "phonon/edwin",
  "phonon/spencer",
  "phonon/toby",
  "phonon/teddy",
  "phonon/bryony",
] as const;

/** The name, the gender, the accent and the description of each Phonon voice, from the catalogue. */
export const PHONON_VOICE_INFO: { readonly [V in (typeof PHONON_VOICES)[number]]: VoiceInfo } = {
  "phonon/zoey": {
    name: "Zoey",
    gender: "female",
    accent: "American English",
    description:
      "Playful, upbeat and Gen Z energy voice with a standard American accent. Perfect for engaging conversations!",
  },
  "phonon/juniper": {
    name: "Juniper",
    gender: "female",
    accent: "American English",
    description:
      "Cheerful presence with real resonance under it, personable when the copy turns intimate and decisive on the final line.",
  },
  "phonon/everly": {
    name: "Everly",
    gender: "female",
    accent: "American English",
    description: "Rounded, soft-edged tone with gentle lift at the end of phrases and an easy, relaxed delivery.",
  },
  "phonon/harper": {
    name: "Harper",
    gender: "female",
    accent: "American English",
    description: "Modern, confident and friendly voice with a standard American accent.",
  },
  "phonon/hadley": {
    name: "Hadley",
    gender: "female",
    accent: "American English",
    description: "Settled, even-toned and genuinely kind, with crisp consonants that hold up over a handset.",
  },
  "phonon/delia": {
    name: "Delia",
    gender: "female",
    accent: "American English",
    description: "Low, grounded and quick to the point, with a sincerity that keeps an apology honest.",
  },
  "phonon/easton": {
    name: "Easton",
    gender: "male",
    accent: "American English",
    description:
      "Punchy and close in, with crisp consonant attack that cuts through a music bed and pitch that lifts across each line.",
  },
  "phonon/micah": {
    name: "Micah",
    gender: "male",
    accent: "American English",
    description:
      "Buoyant and high in energy, with a playful lift at the ends of phrases and clean attack that survives a loud mix.",
  },
  "phonon/trevor": {
    name: "Trevor",
    gender: "male",
    accent: "American English",
    description:
      "Buoyant energy over a resonant mid-low core, phrases landing softly and consonants cutting through a handset.",
  },
  "phonon/russell": {
    name: "Russell",
    gender: "male",
    accent: "American English",
    description:
      "A high-energy American adult voice that pushes and encourages with the intensity of someone who genuinely believes in you.",
  },
  "phonon/preston": {
    name: "Preston",
    gender: "male",
    accent: "American English",
    description:
      "Trim, focused delivery with clean edges on every consonant and a steady, low-set core that carries through phone bandwidth.",
  },
  "phonon/miles": {
    name: "Miles",
    gender: "male",
    accent: "American English",
    description:
      "Resonant and decisive, with genuine dynamic range, dropping right down for one clause then driving back up.",
  },
  "phonon/maeve": {
    name: "Maeve",
    gender: "female",
    accent: "British English",
    description:
      "A sparky, attentive British English adult voice that gets to the point with a smile. Ideal for fast, efficient customer support and helpful voice assistants.",
  },
  "phonon/freya": {
    name: "Freya",
    gender: "female",
    accent: "British English",
    description:
      "A young British voice, glossy and confident with fast, girly chatter and bubbly sparkle, perfect for a friendly receptionist or assistant.",
  },
  "phonon/pippa": {
    name: "Pippa",
    gender: "female",
    accent: "British English",
    description:
      "A confident, upbeat British English adult voice with infectious energy. Perfect for proactive assistants and motivating customer success calls.",
  },
  "phonon/elodie-rose": {
    name: "Elodie-Rose",
    gender: "female",
    accent: "British English",
    description:
      "A young British voice with sharp, enthusiastic energy and crisp articulation, sparky and to the point for customer support and care.",
  },
  "phonon/imogen": {
    name: "Imogen",
    gender: "female",
    accent: "British English",
    description:
      "A bubbly, friendly British English adult voice that puts callers instantly at ease. Great for onboarding assistants and warm concierge interactions.",
  },
  "phonon/lottie": {
    name: "Lottie",
    gender: "female",
    accent: "British English",
    description:
      "Sparky and to the point, high forward energy with clean edges on the consonants and the range to drop low for one line then climb back.",
  },
  "phonon/alfie": {
    name: "Alfie",
    gender: "male",
    accent: "British English",
    description:
      "Punchy and forward, with crisp consonant attack and a pitch that lifts across a line, sitting high over a music bed.",
  },
  "phonon/hugh": {
    name: "Hugh",
    gender: "male",
    accent: "British English",
    description: "Soft and close, airy in texture, with lively pitch movement and an attentive, sincere delivery.",
  },
  "phonon/edwin": {
    name: "Edwin",
    gender: "male",
    accent: "British English",
    description: "Efficient and firm, sincere in attention, with tidy articulation that holds up at phone bandwidth.",
  },
  "phonon/spencer": {
    name: "Spencer",
    gender: "male",
    accent: "British English",
    description: "Light and airy, sitting a touch higher, with crisp consonants and a slow, patient delivery.",
  },
  "phonon/toby": {
    name: "Toby",
    gender: "male",
    accent: "British English",
    description:
      "A sparky, attentive British English adult voice that gets to the point with a smile. Ideal for fast, efficient customer support and helpful voice assistants.",
  },
  "phonon/teddy": {
    name: "Teddy",
    gender: "male",
    accent: "British English",
    description:
      "Sparky and close in, quick off the mark, with firm consonants and the range to drop right down for a clause then come back up.",
  },
  "phonon/bryony": {
    name: "Bryony",
    gender: "female",
    accent: "British English",
    description:
      "Full, rich mid-range tones, softly relaxed and spoken close to the mic, moving briskly with light pitch play.",
  },
};
