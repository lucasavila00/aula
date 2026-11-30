// `files` and `build` over the HTTP routes of the Node server (`lonim web`, src/web/server.ts
// in @beff/lonim-cli). Beff validates every answer.

import type { BuildLike, FilesLike } from "./capabilities.ts";
import { Parsers } from "./parsers.ts";

/** The part of `fetch` this module uses. */
export type Fetch = (url: string, init?: { method: "POST" }) => Promise<Response>;

const ok = async (response: Response): Promise<Response> => {
  if (!response.ok) throw new Error(await response.text());
  return response;
};

/** The services of the Node server, reached with `fetch`. */
export function http(fetch: Fetch): { files: FilesLike; build: BuildLike } {
  return {
    files: {
      videos: async () => Parsers.Videos.parse(await (await ok(await fetch("/videos"))).json()).videos,
      section: async (slug, index) => {
        const name = `/files/${slug}/watch/${String(index).padStart(4, "0")}`;
        const [wav, json] = await Promise.all([fetch(`${name}.wav`), fetch(`${name}.json`)]);
        if (!wav.ok || !json.ok)
          throw new Error(`section ${String(index)}: HTTP ${String(wav.status)} ${String(json.status)}`);
        const animation: unknown = await json.json();
        if (!Parsers.LottieAnimation.validate(animation))
          throw new Error(`section ${String(index)}: not a Lottie animation`);
        return { wav: await wav.arrayBuffer(), animation };
      },
    },
    build: {
      watch: async (slug) => {
        await ok(await fetch(`/watch/${slug}`, { method: "POST" }));
      },
      seek: async (slug, seconds) => {
        await ok(await fetch(`/watch/${slug}/seek?t=${String(seconds)}`, { method: "POST" }));
      },
      progress: async (slug) => Parsers.Progress.parse(await (await ok(await fetch(`/progress/${slug}`))).json()),
    },
  };
}
