// The speech service of the Container of a build. The Container runs code of the repository, so the
// service speaks only the sentences of the missing cues of the build, each as many times as they
// have it: `aula narrate` asks for each sentence of each cue one time.
import type { Capabilities } from "@beff/diy";
import type { MissingCue } from "aula-cloud-core";
import { cloud } from "aula-engine/cloud";

import type { BindingsCapability, FetchCapability } from "./capabilities.ts";
import { speak } from "./narration.ts";

const sentenceKey = (voice: string, text: string): string => JSON.stringify([voice, text]);

/** The sentences of `missing`, with the number of times that `aula narrate` asks for each. */
export async function sentencesOf(missing: readonly MissingCue[]): Promise<Map<string, number>> {
  const engine = await cloud();
  const sentences = new Map<string, number>();
  for (const { key, voice } of missing) {
    for (const text of engine.sentenceTexts([...key.plain], Uint32Array.from(key.sentences))) {
      const sentence = sentenceKey(voice, text);
      sentences.set(sentence, (sentences.get(sentence) ?? 0) + 1);
    }
  }
  return sentences;
}

/** Takes one request of `text` in `voice` from `sentences`: false when none is left. */
export function takeSentence(sentences: Map<string, number>, voice: string, text: string): boolean {
  const sentence = sentenceKey(voice, text);
  const left = sentences.get(sentence) ?? 0;
  if (left === 0) return false;
  sentences.set(sentence, left - 1);
  return true;
}

const refused = (): Response => new Response("the build did not ask for this sentence", { status: 403 });

/** Answers `POST /speech?voice=<id>` when `take` allows its sentence. */
export async function handleNarration(
  capabilities: Capabilities<FetchCapability | BindingsCapability>,
  take: (voice: string, text: string) => Promise<boolean>,
  request: Request,
): Promise<Response> {
  const url = new URL(request.url);
  const voice = url.searchParams.get("voice");
  if (request.method !== "POST" || url.pathname !== "/speech" || voice == null) return refused();
  const text = await request.text();
  if (!(await take(voice, text))) return refused();
  const spoken = await speak(capabilities, voice, text);
  if ("failed" in spoken) return new Response(spoken.failed, { status: 502 });
  return new Response(spoken.wav, { headers: { "Content-Type": "audio/wav" } });
}
