// The stems of the music beds in the page's build (#961): from the host of the stems, or the copy
// in the Cache Storage (../asset-cache.ts). The player does not start a video before all the
// stems of its bed are loaded, so the build asks for all of them at the same time: the wait is
// the slowest stem, not the sum of the stems. One after the other, the stems took most of the
// time from a click on a video to its sound (2 of 2.6 s in the WebKit of CI).

import type { Either } from "aula-engine";
import { assetUrl } from "aula-voice";
import { type StemFile, stemSamples } from "aula-music";
import type { MusicLike } from "aula-site";

import { type AssetStore, assetResponse, keepAsset } from "../asset-cache.ts";

/** The stems of `host` (an absolute URL), through `store` and the network (`fetcher`). */
export function hostedStems(store: AssetStore, host: string, fetcher: (url: string) => Promise<Response>): MusicLike {
  /** The samples of `file`, checked by its SHA-256, and kept. */
  const stem = async (file: StemFile): Promise<Either<string, Int16Array>> => {
    const url = assetUrl(host, file);
    const response = await assetResponse(store, url, fetcher);
    if (!response.ok) return { _tag: "Left", left: `${url}: HTTP ${String(response.status)}` };
    const bytes = new Uint8Array(await response.arrayBuffer());
    const checked = await keepAsset(store, url, bytes, file.sha256);
    if (checked._tag === "Left") return checked;
    return { _tag: "Right", right: stemSamples(bytes, file.path) };
  };
  return {
    stems: async (files, loaded) => {
      let done = 0;
      const got = await Promise.all(
        files.map(async (file) => {
          const one = await stem(file);
          if (one._tag === "Right") loaded(++done);
          return one;
        }),
      );
      const stems: Int16Array[] = [];
      for (const one of got) {
        if (one._tag === "Left") return one;
        stems.push(one.right);
      }
      return { _tag: "Right", right: stems };
    },
  };
}
