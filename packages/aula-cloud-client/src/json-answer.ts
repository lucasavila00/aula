// A question to the server that is no visit: its answer is JSON.
import type { Capabilities } from "@beff/diy";
import { type Either, parseJson, settled } from "aula-contract/either";

import type { FetchCapability } from "./capabilities.ts";

/** Why there is no answer: the network or the server failed, or the sign-in ended. After the end of the sign-in, the next visit
 * of the page goes to the sign-in. */
type NoAnswer = "failed" | "signedOut";

async function textAt(capabilities: Capabilities<FetchCapability>, url: string) {
  const answer = await capabilities.http(url, { redirect: "manual" });
  return { answer, text: await answer.text() };
}

/** The JSON at the link `url` of the server. */
export async function jsonAt(
  capabilities: Capabilities<FetchCapability>,
  url: string,
): Promise<Either<NoAnswer, unknown>> {
  const got = await settled(textAt(capabilities, url));
  if (got._tag === "Left" || got.right.answer.status >= 500) return { _tag: "Left", left: "failed" };
  const { answer, text } = got.right;
  if (answer.type === "opaqueredirect") return { _tag: "Left", left: "signedOut" };
  if (!answer.ok) throw new Error(`${url}: ${String(answer.status)} ${text}`);
  const json = parseJson(text);
  if (json._tag === "Left") throw json.left;
  return json;
}
