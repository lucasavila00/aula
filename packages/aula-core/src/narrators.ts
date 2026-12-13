// Written by packages/dev-scripts/phonon-voices.ts from the pinned catalogue. Do not edit.

import type { NarratorInfo } from "./voices.ts";

/** The voices of aula, by id `<provider>/<voice>` (#1040, #1071): `aula/aula` (the model
 * aula-voice, which learns from Kokoro's British voice bf_emma), then the English voices of the
 * catalogue of Phonon (#934), its Brazilian Portuguese voices (#1438) and its Spanish voices
 * (#1440), `phonon/<name>`. The
 * license of each is the license of its model: a `CC-BY-NC-4.0` voice (Phonon 40M) is
 * non-commercial. */
export const NARRATORS = {
  "aula/aula": {
    provider: "aula",
    language: "en-gb",
    name: "aula-voice",
    gender: "female",
    description: "Fast, and loaded by default. aula's own voice.",
    license: "Apache-2.0",
  },
  "phonon/zoey": {
    provider: "phonon",
    language: "en-us",
    name: "Zoey",
    gender: "female",
    description:
      "Playful, upbeat and Gen Z energy voice with a standard American accent. Perfect for engaging conversations!",
    license: "Apache-2.0",
  },
  "phonon/juniper": {
    provider: "phonon",
    language: "en-us",
    name: "Juniper",
    gender: "female",
    description:
      "Cheerful presence with real resonance under it, personable when the copy turns intimate and decisive on the final line.",
    license: "Apache-2.0",
  },
  "phonon/everly": {
    provider: "phonon",
    language: "en-us",
    name: "Everly",
    gender: "female",
    description: "Rounded, soft-edged tone with gentle lift at the end of phrases and an easy, relaxed delivery.",
    license: "Apache-2.0",
  },
  "phonon/harper": {
    provider: "phonon",
    language: "en-us",
    name: "Harper",
    gender: "female",
    description: "Modern, confident and friendly voice with a standard American accent.",
    license: "Apache-2.0",
  },
  "phonon/hadley": {
    provider: "phonon",
    language: "en-us",
    name: "Hadley",
    gender: "female",
    description: "Settled, even-toned and genuinely kind, with crisp consonants that hold up over a handset.",
    license: "Apache-2.0",
  },
  "phonon/delia": {
    provider: "phonon",
    language: "en-us",
    name: "Delia",
    gender: "female",
    description: "Low, grounded and quick to the point, with a sincerity that keeps an apology honest.",
    license: "Apache-2.0",
  },
  "phonon/easton": {
    provider: "phonon",
    language: "en-us",
    name: "Easton",
    gender: "male",
    description:
      "Punchy and close in, with crisp consonant attack that cuts through a music bed and pitch that lifts across each line.",
    license: "Apache-2.0",
  },
  "phonon/micah": {
    provider: "phonon",
    language: "en-us",
    name: "Micah",
    gender: "male",
    description:
      "Buoyant and high in energy, with a playful lift at the ends of phrases and clean attack that survives a loud mix.",
    license: "Apache-2.0",
  },
  "phonon/trevor": {
    provider: "phonon",
    language: "en-us",
    name: "Trevor",
    gender: "male",
    description:
      "Buoyant energy over a resonant mid-low core, phrases landing softly and consonants cutting through a handset.",
    license: "Apache-2.0",
  },
  "phonon/russell": {
    provider: "phonon",
    language: "en-us",
    name: "Russell",
    gender: "male",
    description:
      "A high-energy American adult voice that pushes and encourages with the intensity of someone who genuinely believes in you.",
    license: "Apache-2.0",
  },
  "phonon/preston": {
    provider: "phonon",
    language: "en-us",
    name: "Preston",
    gender: "male",
    description:
      "Trim, focused delivery with clean edges on every consonant and a steady, low-set core that carries through phone bandwidth.",
    license: "Apache-2.0",
  },
  "phonon/miles": {
    provider: "phonon",
    language: "en-us",
    name: "Miles",
    gender: "male",
    description:
      "Resonant and decisive, with genuine dynamic range, dropping right down for one clause then driving back up.",
    license: "Apache-2.0",
  },
  "phonon/maeve": {
    provider: "phonon",
    language: "en-gb",
    name: "Maeve",
    gender: "female",
    description:
      "A sparky, attentive British English adult voice that gets to the point with a smile. Ideal for fast, efficient customer support and helpful voice assistants.",
    license: "Apache-2.0",
  },
  "phonon/freya": {
    provider: "phonon",
    language: "en-gb",
    name: "Freya",
    gender: "female",
    description:
      "A young British voice, glossy and confident with fast, girly chatter and bubbly sparkle, perfect for a friendly receptionist or assistant.",
    license: "Apache-2.0",
  },
  "phonon/pippa": {
    provider: "phonon",
    language: "en-gb",
    name: "Pippa",
    gender: "female",
    description:
      "A confident, upbeat British English adult voice with infectious energy. Perfect for proactive assistants and motivating customer success calls.",
    license: "Apache-2.0",
  },
  "phonon/elodie-rose": {
    provider: "phonon",
    language: "en-gb",
    name: "Elodie-Rose",
    gender: "female",
    description:
      "A young British voice with sharp, enthusiastic energy and crisp articulation, sparky and to the point for customer support and care.",
    license: "Apache-2.0",
  },
  "phonon/imogen": {
    provider: "phonon",
    language: "en-gb",
    name: "Imogen",
    gender: "female",
    description:
      "A bubbly, friendly British English adult voice that puts callers instantly at ease. Great for onboarding assistants and warm concierge interactions.",
    license: "Apache-2.0",
  },
  "phonon/lottie": {
    provider: "phonon",
    language: "en-gb",
    name: "Lottie",
    gender: "female",
    description:
      "Sparky and to the point, high forward energy with clean edges on the consonants and the range to drop low for one line then climb back.",
    license: "Apache-2.0",
  },
  "phonon/alfie": {
    provider: "phonon",
    language: "en-gb",
    name: "Alfie",
    gender: "male",
    description:
      "Punchy and forward, with crisp consonant attack and a pitch that lifts across a line, sitting high over a music bed.",
    license: "Apache-2.0",
  },
  "phonon/hugh": {
    provider: "phonon",
    language: "en-gb",
    name: "Hugh",
    gender: "male",
    description: "Soft and close, airy in texture, with lively pitch movement and an attentive, sincere delivery.",
    license: "Apache-2.0",
  },
  "phonon/edwin": {
    provider: "phonon",
    language: "en-gb",
    name: "Edwin",
    gender: "male",
    description: "Efficient and firm, sincere in attention, with tidy articulation that holds up at phone bandwidth.",
    license: "Apache-2.0",
  },
  "phonon/spencer": {
    provider: "phonon",
    language: "en-gb",
    name: "Spencer",
    gender: "male",
    description: "Light and airy, sitting a touch higher, with crisp consonants and a slow, patient delivery.",
    license: "Apache-2.0",
  },
  "phonon/toby": {
    provider: "phonon",
    language: "en-gb",
    name: "Toby",
    gender: "male",
    description:
      "A sparky, attentive British English adult voice that gets to the point with a smile. Ideal for fast, efficient customer support and helpful voice assistants.",
    license: "Apache-2.0",
  },
  "phonon/teddy": {
    provider: "phonon",
    language: "en-gb",
    name: "Teddy",
    gender: "male",
    description:
      "Sparky and close in, quick off the mark, with firm consonants and the range to drop right down for a clause then come back up.",
    license: "Apache-2.0",
  },
  "phonon/noa": {
    provider: "phonon",
    language: "es-es",
    name: "Noa",
    gender: "female",
    description:
      "A glossy, confident young Castilian Spanish voice with fast, girly charm and warmth, a bubbly assistant that makes every chat sparkle.",
    license: "CC-BY-NC-4.0",
  },
  "phonon/lucia-sol": {
    provider: "phonon",
    language: "es-es",
    name: "Lucía-Sol",
    gender: "female",
    description:
      "A bouncy, chipper young Castilian Spanish voice with a cute upward lilt, bringing playful energy to friendly reception and support.",
    license: "CC-BY-NC-4.0",
  },
  "phonon/candela": {
    provider: "phonon",
    language: "es-es",
    name: "Candela",
    gender: "female",
    description:
      "An enthusiastic, bubbly young Castilian Spanish voice, animated like a beauty guru mid-tutorial, adding fun energy to customer care.",
    license: "CC-BY-NC-4.0",
  },
  "phonon/celia": {
    provider: "phonon",
    language: "es-es",
    name: "Celia",
    gender: "female",
    description:
      "Sparky and forward, light on the air but firm on every consonant, landing the final line without pushing.",
    license: "CC-BY-NC-4.0",
  },
  "phonon/alba": {
    provider: "phonon",
    language: "es-es",
    name: "Alba",
    gender: "female",
    description:
      "A sweet, expressive young Castilian Spanish voice, soft and girly with lively emphasis, sparky and to the point for efficient support.",
    license: "CC-BY-NC-4.0",
  },
  "phonon/alicia": {
    provider: "phonon",
    language: "es-es",
    name: "Alicia",
    gender: "female",
    description:
      "Rounded and softly resonant, settling low in the range, with phrases that land gently and an apology that sounds genuinely meant.",
    license: "CC-BY-NC-4.0",
  },
  "phonon/marcos": {
    provider: "phonon",
    language: "es-es",
    name: "Marcos",
    gender: "male",
    description:
      "A confident, upbeat Peninsular Spanish adult voice with infectious energy. Perfect for proactive assistants and motivating customer success calls.",
    license: "CC-BY-NC-4.0",
  },
  "phonon/borja": {
    provider: "phonon",
    language: "es-es",
    name: "Borja",
    gender: "male",
    description:
      "Resonant and punchy, driving a rhythmic read that cuts over a loud music bed and lands squarely on the brand name.",
    license: "CC-BY-NC-4.0",
  },
  "phonon/iker": {
    provider: "phonon",
    language: "es-es",
    name: "Iker",
    gender: "male",
    description:
      "An easy-going, friendly Peninsular Spanish adult voice that puts callers instantly at ease. Great for onboarding assistants and warm concierge interactions.",
    license: "CC-BY-NC-4.0",
  },
  "phonon/nuno": {
    provider: "phonon",
    language: "es-es",
    name: "Nuno",
    gender: "male",
    description:
      "Resonant and easy-going, with a relaxed mid-range delivery and a hint of playful lift at the end of phrases.",
    license: "CC-BY-NC-4.0",
  },
  "phonon/izan": {
    provider: "phonon",
    language: "es-es",
    name: "Izan",
    gender: "male",
    description: "Crisp consonant attack, forward energy and a punchy delivery that sits on top of a music bed.",
    license: "CC-BY-NC-4.0",
  },
  "phonon/guillermo": {
    provider: "phonon",
    language: "es-es",
    name: "Guillermo",
    gender: "male",
    description:
      "Low and resonant, settled in tone, with phrases that land softly and an apology that sounds genuinely meant.",
    license: "CC-BY-NC-4.0",
  },
  "phonon/rebeca": {
    provider: "phonon",
    language: "es-mx",
    name: "Rebeca",
    gender: "female",
    description:
      "Fuller and grounded in the low end, with hard consonant edges and a decisive punch saved for the brand name.",
    license: "CC-BY-NC-4.0",
  },
  "phonon/regina": {
    provider: "phonon",
    language: "es-mx",
    name: "Regina",
    gender: "female",
    description:
      "A confident, upbeat Mexican Spanish adult voice with the natural assurance of a closer. Ideal for proactive assistants and sales-led customer interactions.",
    license: "CC-BY-NC-4.0",
  },
  "phonon/danae": {
    provider: "phonon",
    language: "es-mx",
    name: "Danae",
    gender: "female",
    description:
      "Sparky and punchy, with a light, airy top end, clean attack on every word and a brisk rhythm that lands the brand name.",
    license: "CC-BY-NC-4.0",
  },
  "phonon/azucena": {
    provider: "phonon",
    language: "es-mx",
    name: "Azucena",
    gender: "female",
    description:
      "Weighted lower register with steady authority that comes from calm rather than volume, and diction that survives raised playback speed.",
    license: "CC-BY-NC-4.0",
  },
  "phonon/jimena": {
    provider: "phonon",
    language: "es-mx",
    name: "Jimena",
    gender: "female",
    description:
      "Crisp consonant attack and a forward, sparky delivery that sits over a music bed, with pitch that lifts and drops inside a single line.",
    license: "CC-BY-NC-4.0",
  },
  "phonon/ximena": {
    provider: "phonon",
    language: "es-mx",
    name: "Ximena",
    gender: "female",
    description:
      "A playful, expressive Mexican Spanish adult voice that turns everyday moments into stories. Great for engaging assistants and personable conversational AI.",
    license: "CC-BY-NC-4.0",
  },
  "phonon/lalo": {
    provider: "phonon",
    language: "es-mx",
    name: "Lalo",
    gender: "male",
    description:
      "Fuller and rounder low end, concise phrasing and a decisive drop on the last line, with range to pull back for one clause and push again.",
    license: "CC-BY-NC-4.0",
  },
  "phonon/aldo": {
    provider: "phonon",
    language: "es-mx",
    name: "Aldo",
    gender: "male",
    description:
      "Forward, close-miked energy with crisp consonant attack and pitch that climbs and drops across a line.",
    license: "CC-BY-NC-4.0",
  },
  "phonon/yael": {
    provider: "phonon",
    language: "es-mx",
    name: "Yael",
    gender: "male",
    description:
      "Close, ringing tone with a grin in it, dropping right down for one clause then climbing into the payoff.",
    license: "CC-BY-NC-4.0",
  },
  "phonon/ulises": {
    provider: "phonon",
    language: "es-mx",
    name: "Ulises",
    gender: "male",
    description: "Low and resonant, with a settled delivery and consonants that survive a handset.",
    license: "CC-BY-NC-4.0",
  },
  "phonon/leonel": {
    provider: "phonon",
    language: "es-mx",
    name: "Leonel",
    gender: "male",
    description:
      "Velvety and even tempered, sincere when an apology is due and genuinely pleased when the news is good.",
    license: "CC-BY-NC-4.0",
  },
  "phonon/nico": {
    provider: "phonon",
    language: "es-mx",
    name: "Nico",
    gender: "male",
    description:
      "Sparky and to the point, with clean articulation that cuts through a loud music bed and a brisk rhythm that follows the copy's beats.",
    license: "CC-BY-NC-4.0",
  },
  "phonon/manuela-lu": {
    provider: "phonon",
    language: "pt-br",
    name: "Manuela-Lu",
    gender: "female",
    description:
      "A bright, sweet, chirpy young voice with breathless excitement and a constant smile, a warm receptionist who greets everyone like a friend.",
    license: "CC-BY-NC-4.0",
  },
  "phonon/isadora": {
    provider: "phonon",
    language: "pt-br",
    name: "Isadora",
    gender: "female",
    description:
      "An upbeat young voice with a light girlish tone and warm bounce, quick and to the point, ideal for efficient, caring customer service.",
    license: "CC-BY-NC-4.0",
  },
  "phonon/debora": {
    provider: "phonon",
    language: "pt-br",
    name: "Débora",
    gender: "female",
    description: "Low-set and resonant, with firm even phrasing and short decisive sentences.",
    license: "CC-BY-NC-4.0",
  },
  "phonon/rafaela": {
    provider: "phonon",
    language: "pt-br",
    name: "Rafaela",
    gender: "female",
    description:
      "A spirited young voice with bell-like clarity and joyful bounce, narrating like the best sleepover ever, a light, fun personal assistant.",
    license: "CC-BY-NC-4.0",
  },
  "phonon/clarice": {
    provider: "phonon",
    language: "pt-br",
    name: "Clarice",
    gender: "female",
    description:
      "Quiet authority in a deep, resonant lower range, even in dynamics and firm at the end of every sentence.",
    license: "CC-BY-NC-4.0",
  },
  "phonon/flavia": {
    provider: "phonon",
    language: "pt-br",
    name: "Flávia",
    gender: "female",
    description: "Compact, resonant timbre with crisp consonants and focused, forward phrasing.",
    license: "CC-BY-NC-4.0",
  },
  "phonon/davi": {
    provider: "phonon",
    language: "pt-br",
    name: "Davi",
    gender: "male",
    description:
      "A confident, upbeat Brazilian Portuguese adult voice with infectious energy. Perfect for proactive assistants and motivating customer success calls.",
    license: "CC-BY-NC-4.0",
  },
  "phonon/igor": {
    provider: "phonon",
    language: "pt-br",
    name: "Igor",
    gender: "male",
    description: "Lifted and lively, pitch moving across a phrase, articulation quick and tidy.",
    license: "CC-BY-NC-4.0",
  },
  "phonon/kaua": {
    provider: "phonon",
    language: "pt-br",
    name: "Kauã",
    gender: "male",
    description:
      "Sparky and close, with clean attack, brisk rhythm and a decisive push on the final clause that cuts over a loud music bed.",
    license: "CC-BY-NC-4.0",
  },
  "phonon/vitor": {
    provider: "phonon",
    language: "pt-br",
    name: "Vitor",
    gender: "male",
    description: "Lean and focused, with light pitch movement and a tidy rhythm that stays on point.",
    license: "CC-BY-NC-4.0",
  },
  "phonon/otavio": {
    provider: "phonon",
    language: "pt-br",
    name: "Otávio",
    gender: "male",
    description: "Low, chest-resonant and settled, with even dynamics and real pauses that hold a paragraph together.",
    license: "CC-BY-NC-4.0",
  },
  "phonon/marcelo": {
    provider: "phonon",
    language: "pt-br",
    name: "Marcelo",
    gender: "male",
    description: "Low and grounded, consonants firm, phrases short and sure of themselves.",
    license: "CC-BY-NC-4.0",
  },
  "phonon/bryony": {
    provider: "phonon",
    language: "en-gb",
    name: "Bryony",
    gender: "female",
    description:
      "Full, rich mid-range tones, softly relaxed and spoken close to the mic, moving briskly with light pitch play.",
    license: "Apache-2.0",
  },
  "phonon/nerea": {
    provider: "phonon",
    language: "es-es",
    name: "Nerea",
    gender: "female",
    description: "Rounded, lightly resonant tone with gentle lift at the end of phrases and an even, relaxed delivery.",
    license: "CC-BY-NC-4.0",
  },
} as const satisfies Record<string, NarratorInfo>;

/** The id of a voice: a key of `NARRATORS`. */
export type Narrator = keyof typeof NARRATORS;
