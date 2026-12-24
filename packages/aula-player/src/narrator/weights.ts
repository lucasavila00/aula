// The page side of the default aula voice: the read of its weight file (about 20 MB). Only the
// player full (src/main.ts) loads this module, with a dynamic `import()` when the page opens a
// video: the player lite (src/main-lite.ts) plays the speech of its build and has no copy of this
// code (test/vite.test.ts checks it in the build).

import type { Capabilities } from "@beff/diy";
import { fault, type RunStorageCapability } from "aula-engine";
import type { ClockCapability } from "aula-engine/capability";
import type { PageData } from "aula-engine/site";
import { FileError } from "aula-ui/crash";

import { keepAsset } from "../asset-cache.ts";
import type { DocumentCapability, PageAssetsCapability } from "../capabilities.ts";
import { getSplashMemoized } from "../splash/splash.ts";
import { namedByUrl, readWithProgress } from "./download.ts";

/** The weight file `file` of the narrator's voice (`PageData.weights`: its URL, its length and
 * its SHA-256). On a page that plays a video, its request (`request`: the inline script in the
 * page's head, `voiceScript` of `early.ts`) starts at the first byte of the HTML, in parallel
 * with the engine; on another page, at the first call. A page with
 * host data gives a request of its own, at the `cdn` of the host data (src/main.ts). This checks the SHA-256 of the bytes and
 * keeps them in the page's Cache Storage (src/asset-cache.ts). The splash shows the download. One
 * try, with no retry: a failure is the error screen, with the URL of the file. */
export async function readWeights(
  capabilities: Capabilities<ClockCapability | DocumentCapability | PageAssetsCapability | RunStorageCapability>,
  file: PageData["weights"],
  request: (() => Promise<Response>) | null | undefined,
): Promise<Uint8Array<ArrayBuffer>> {
  const start = request ?? fault("the page has no request for the weight file of the narrator", "report it");
  const { url } = file;
  const splash = getSplashMemoized(capabilities);
  splash.voice("download", 0, null);
  const response = await namedByUrl(url, start());
  if (!response.ok) throw new FileError(url, new Error(`HTTP ${String(response.status)}`));
  const bytes = await namedByUrl(
    url,
    readWithProgress(
      response,
      file.bytes,
      (received, total) => {
        splash.voice("download", received, total);
      },
      () => capabilities.clock.now(),
      100,
    ),
  );
  const checked = await keepAsset(capabilities.assets.cache, url, bytes, file.sha256);
  if (checked._tag === "Left") throw new Error(checked.left);
  splash.voice("downloaded", bytes.length, bytes.length);
  return bytes;
}
