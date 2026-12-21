// The install validator and the speech service use the same stable voice IDs.
export interface CloudVoice {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly languages: readonly string[];
  readonly provider: "cloudflare";
  readonly model: string;
  readonly speaker: string;
}

export const VOICE_TABLE: readonly CloudVoice[] = [
  {
    id: "cloud-aura2/pandora",
    name: "Pandora",
    description: "English · Aura 2",
    languages: ["en"],
    provider: "cloudflare",
    model: "@cf/deepgram/aura-2-en",
    speaker: "pandora",
  },
  {
    id: "cloud-aura2/aquila",
    name: "Aquila",
    description: "Spanish · Aura 2",
    languages: ["es"],
    provider: "cloudflare",
    model: "@cf/deepgram/aura-2-es",
    speaker: "aquila",
  },
  {
    id: "cloud-gemini/kore",
    name: "Kore",
    description: "Multilingual · Gemini",
    languages: ["en", "es", "pt-BR"],
    provider: "cloudflare",
    model: "google/gemini-3.8-flash-tts",
    speaker: "Kore",
  },
];
