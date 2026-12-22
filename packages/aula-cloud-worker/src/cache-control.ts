// The `Cache-Control` of each answer of the Worker (ADR 44). `cache-control` of the cloud component
// has the two rules: a file whose name has a hash of its content is immutable, and the browser asks
// the server each time for a fixed name. No route writes a header of its own, but the host data of a
// site, which the browser must not keep (`no-store`).

import { cloud } from "aula-engine/cloud";

/** The `Cache-Control` of the file at `path`. `signedIn`: a person must sign in to get it, so only
 * their browser keeps it. */
export const cacheControl = async (path: string, signedIn: boolean): Promise<string> =>
  (await cloud()).cacheControl(path, signedIn);

/** `answer`, for the browser: one with no `Cache-Control` is an answer that the Worker made for
 * this request, or an error, so it gets the header of a fixed name. */
export async function withCacheControl(answer: Response): Promise<Response> {
  if (answer.headers.has("Cache-Control")) return answer;
  const response = new Response(answer.body, answer);
  response.headers.set("Cache-Control", await cacheControl("", true));
  return response;
}
