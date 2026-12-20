// The request parsing of the narration service (src/narration-service.ts), the build API of
// contract 1: POST /start (the voice, or 409 and one line), POST /cues with the Beff type of
// aula-cloud-core, POST /speech and PUT /cue/<hash>.

import { expect, test } from "vitest";

import { Parsers as CloudParsers } from "aula-cloud-core";

import type { NarrationBuilder } from "../src/narration-service.ts";
import { handleNarration } from "../src/narration-service.ts";
import { cueKey } from "../src/narration.ts";
import { bindingsOf, NO_NETWORK } from "./capabilities.ts";

/** A fake bucket: `has` are the cue hashes whose key it has, and `puts` records each put. */
function bucket(has: readonly string[]): {
  puts: { key: string; bytes: Uint8Array }[];
  head: (key: string) => Promise<object | null | undefined>;
  put: (key: string, bytes: Uint8Array) => Promise<object>;
} {
  const puts: { key: string; bytes: Uint8Array }[] = [];
  return {
    puts,
    head: async (key) => (has.some((hash) => key === cueKey(hash)) ? {} : null),
    put: async (key, bytes) => {
      puts.push({ key, bytes });
      return {};
    },
  };
}

/** A fake builder: records the cues it was asked for and whether it expects each cue. */
function builder(expected: readonly string[]): NarrationBuilder & {
  asked: { cues: readonly string[]; missing: readonly string[] }[];
  narrated: string[];
  refused: string[];
} {
  const asked: { cues: readonly string[]; missing: readonly string[] }[] = [];
  const narrated: string[] = [];
  const refused: string[] = [];
  return {
    asked,
    narrated,
    refused,
    narrationRefused: async (line) => {
      refused.push(line);
    },
    narrationCues: async (cues, missing) => {
      asked.push({ cues, missing });
    },
    expectsCue: async (hash) => expected.includes(hash),
    narratedCue: async (hash) => {
      narrated.push(hash);
    },
  };
}

/** A WAV file of 16-bit mono PCM at `rate`. */
function wav(samples: readonly number[], rate: number): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(44 + samples.length * 2);
  const view = new DataView(out.buffer);
  const ascii = (at: number, text: string): void => {
    for (let i = 0; i < text.length; i++) out[at + i] = text.charCodeAt(i);
  };
  ascii(0, "RIFF");
  view.setUint32(4, 36 + samples.length * 2, true);
  ascii(8, "WAVE");
  ascii(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, rate, true);
  view.setUint32(28, rate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  ascii(36, "data");
  view.setUint32(40, samples.length * 2, true);
  for (let i = 0; i < samples.length; i++) view.setInt16(44 + i * 2, samples[i] ?? 0, true);
  return out;
}

/** The narration bag of `language` with fake `AI`, and `bundles` as the bucket. */
function service(language: string, bundles: ReturnType<typeof bucket>) {
  const calls: { text: string; speaker: string | null | undefined }[] = [];
  return {
    calls,
    capabilities: {
      ...NO_NETWORK,
      ...bindingsOf({
        AULA_LANGUAGE: language,
        // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- a fake R2 bucket with the calls that the narration service uses
        BUNDLES: bundles as unknown as R2Bucket,
        AI: {
          run(_model, input) {
            calls.push({ text: input["text"] ?? "", speaker: input["speaker"] ?? input["voice"] });
            return new Response(wav([0, 800, -800, 0], 48_000), { headers: { "Content-Type": "audio/wav" } });
          },
        },
      }),
    },
  };
}

const HASH = "a".repeat(64);
const OTHER = "b".repeat(64);

/** `POST /start` with `body`. */
const start = (body: unknown): Request =>
  new Request("http://narration/start", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });

test("POST /start answers the voice id and the cue voice of the language of the install", async () => {
  const made = builder([]);
  const response = await handleNarration(
    service("en", bucket([])).capabilities,
    made,
    start({ contract: 1, aula: "0.44.0", language: "en" }),
  );
  expect(response.status).toBe(200);
  const voice = CloudParsers.NarrationVoice.safeParse(await response.json());
  expect(voice).toEqual({
    success: true,
    data: { narrator: "cloud-aura2/pandora", cueVoice: "cloud-aura2/pandora:@cf/deepgram/aura-2-en:pandora" },
  });
  const es = await handleNarration(
    service("es", bucket([])).capabilities,
    made,
    start({ contract: 1, aula: "0.44.0", language: "es" }),
  );
  expect(await es.json()).toEqual({
    narrator: "cloud-aura2/aquila",
    cueVoice: "cloud-aura2/aquila:@cf/deepgram/aura-2-es:aquila",
  });
  expect(made.refused).toEqual([]);
});

test("POST /start refuses another contract (higher and lower) and another language with 409 and one line", async () => {
  const cases = [
    [
      { contract: 2, aula: "0.50.0", language: "en" },
      "aula 0.50.0 writes contract 2: this install reads contract 1: update aula-cloud",
    ],
    [
      { contract: 0, aula: "0.40.0", language: "en" },
      "aula 0.40.0 writes contract 0: this install reads contract 1: update aula-cloud",
    ],
    [
      { contract: 1, aula: "0.44.0", language: "pt-BR" },
      "the repository is in pt-BR: this install builds repositories in en",
    ],
  ] as const;
  for (const [body, line] of cases) {
    const made = builder([]);
    const response = await handleNarration(service("en", bucket([])).capabilities, made, start(body));
    expect(response.status).toBe(409);
    expect(await response.text()).toBe(`${line}\n`);
    // The Pipeline keeps the line: it is the error of the build.
    expect(made.refused).toEqual([line]);
  }
  const bad = await handleNarration(
    service("en", bucket([])).capabilities,
    builder([]),
    start({ contract: 1, language: "en" }),
  );
  expect(bad.status).toBe(400);
});

test("POST /cues parses { cues } with the Beff type, and gives and records the missing hashes", async () => {
  const { capabilities } = service("en", bucket([HASH]));
  const made = builder([]);
  const response = await handleNarration(
    capabilities,
    made,
    new Request("http://narration/cues", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ cues: [HASH, OTHER] }),
    }),
  );
  expect(response.status).toBe(200);
  const value: unknown = await response.json();
  const parsed = CloudParsers.NarrationCuesAnswer.safeParse(value);
  expect(parsed.success).toBe(true);
  if (!parsed.success) throw new Error("the answer is not a NarrationCuesAnswer");
  expect(parsed.data).toEqual({ missing: [OTHER] });
  expect(made.asked).toEqual([{ cues: [HASH, OTHER], missing: [OTHER] }]);
});

test("POST /cues refuses a body that is not a cues request or has a hash that is not a cue hash", async () => {
  const bodies = [
    JSON.stringify({}),
    JSON.stringify({ cues: "no" }),
    JSON.stringify({ cues: [1] }),
    JSON.stringify({ cues: ["not-a-hash"] }),
  ];
  for (const body of bodies) {
    const made = builder([]);
    const response = await handleNarration(
      service("en", bucket([])).capabilities,
      made,
      new Request("http://narration/cues", { method: "POST", body }),
    );
    expect(response.status).toBe(400);
    expect(made.asked).toEqual([]);
  }
});

test("POST /speech speaks the sentence through Cloudflare AI and answers the WAV file of the model", async () => {
  const made = service("en", bucket([]));
  const response = await handleNarration(
    made.capabilities,
    builder([]),
    new Request("http://narration/speech", { method: "POST", body: "Hello." }),
  );
  expect(response.status).toBe(200);
  expect(response.headers.get("content-type")).toBe("audio/wav");
  expect(made.calls).toEqual([{ text: "Hello.", speaker: "pandora" }]);
  const bytes = new Uint8Array(await response.arrayBuffer());
  expect(bytes).toEqual(wav([0, 800, -800, 0], 48_000));
});

test("PUT /cue/<hash> stores a cue only when the build asked for it, and records it", async () => {
  const bundles = bucket([]);
  const made = service("en", bundles);
  const refused = await handleNarration(
    made.capabilities,
    builder([]),
    new Request(`http://narration/cue/${HASH}`, { method: "PUT", body: new Uint8Array([1, 2, 3]) }),
  );
  expect(refused.status).toBe(403);

  const expecting = builder([HASH]);
  const bytes = new Uint8Array([1, 2, 3]);
  const stored = await handleNarration(
    made.capabilities,
    expecting,
    new Request(`http://narration/cue/${HASH}`, { method: "PUT", body: bytes }),
  );
  expect(stored.status).toBe(204);
  expect(bundles.puts).toEqual([{ key: cueKey(HASH), bytes }]);
  expect(expecting.narrated).toEqual([HASH]);
  expect(
    (
      await handleNarration(
        made.capabilities,
        expecting,
        new Request("http://narration/cue/not-a-hash", { method: "PUT", body: bytes }),
      )
    ).status,
  ).toBe(403);
});
