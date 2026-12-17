// The stems of the music beds in the page's build (#961): from their URLs in the site bundle (its
// hosted files, found by SHA-256), or the copy in the Cache Storage (../asset-cache.ts). The player does not start a video before all the
// stems of its bed are loaded, so the build asks for all of them at the same time: the wait is
// the slowest stem, not the sum of the stems. One after the other, the stems took most of the
// time from a click on a video to its sound (2 of 2.6 s in the WebKit of CI).
//
// The build keeps the samples of each stem for the page, by its file (#1101), a lazy of the
// build's scope: a video whose bed has a stem that another video of the page loaded takes it,
// with no download and no decode, and two videos that ask for one stem at the same time load it
// one time. A stem that fails is kept too: there is no retry. The state of a video still has
// `stems` until every stem of its bed is loaded (ADR 06): a kept stem only loads at once.

import type { Capabilities } from "@beff/diy";
import { type AssetsCapability, type Either, getEngineMemoized, type RunStorageCapability, once } from "aula-engine";
import { stemSamples, type StemFile } from "aula-music";
import type { MusicCapability } from "aula-site";

import { type AssetStore, assetResponse, keepAsset } from "../asset-cache.ts";

/** The absolute URL of a hosted file, from the site bundle (the page answers it). */
export type HostedUrl = (file: Pick<StemFile, "name" | "sha256">) => Promise<string>;

/** The stems through `store` and the network (`fetcher`): given `hostedUrl`, the music
 * capability that downloads each stem at its URL. Each stem is a lazy of `capabilities.runStorage`,
 * by its SHA-256 and its name. */
export function hostedStems(
  capabilities: Capabilities<AssetsCapability | RunStorageCapability>,
  store: AssetStore,
  fetcher: (url: string) => Promise<Response>,
): (hostedUrl: HostedUrl) => Capabilities<MusicCapability>["musicStems"] {
  return (hostedUrl) => {
    /** The samples of the stem at `<sha256>/<name>`, from its URL, checked by its SHA-256, and kept
     * in Cache Storage. */
    const stem = (key: string): Promise<Either<string, Int16Array>> =>
      once(capabilities, `music-stem:${key}`, async (): Promise<Either<string, Int16Array>> => {
        const at = key.indexOf("/");
        const sha256 = key.slice(0, at);
        const name = key.slice(at + 1);
        const url = await hostedUrl({ name, sha256 });
        const response = await assetResponse(store, url, fetcher);
        if (!response.ok) return { _tag: "Left", left: `${url}: HTTP ${String(response.status)}` };
        const bytes = new Uint8Array(await response.arrayBuffer());
        const checked = await keepAsset(store, url, bytes, sha256);
        if (checked._tag === "Left") return checked;
        return { _tag: "Right", right: stemSamples(await getEngineMemoized(capabilities), bytes, name) };
      });
    return async (files, loaded) => {
      let done = 0;
      const got = await Promise.all(
        files.map(async (file) => {
          const one = await stem(`${file.sha256}/${file.name}`);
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
    };
  };
}
