// The narration Container can request speech only for host voices of this step.
import type { Capabilities } from "@beff/diy";
import type { BindingsCapability, FetchCapability } from "./capabilities.ts";
import { speak } from "./narration.ts";

export async function handleNarration(
  capabilities: Capabilities<FetchCapability | BindingsCapability>,
  voices: readonly string[],
  request: Request,
): Promise<Response> {
  const url = new URL(request.url);
  const voice = url.searchParams.get("voice");
  if (request.method !== "POST" || url.pathname !== "/speech" || voice == null || !voices.includes(voice))
    return new Response("the narration step did not request this voice", { status: 403 });
  const spoken = await speak(capabilities, voice, await request.text());
  if ("failed" in spoken) return new Response(spoken.failed, { status: 502 });
  return new Response(spoken.wav, { headers: { "Content-Type": "audio/wav" } });
}
