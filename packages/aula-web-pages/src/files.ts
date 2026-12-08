// The site build's files module: the prebuilt bundle that `aula site` wrote beside the page
// (`siteBundle` of aula-app), `bundle.json` and `media/`. The page opens it at start without
// loading `esbuild-wasm`. A zip that the viewer drops or opens is the app's own control (aula-app).

import { type FilesModule, siteBundle } from "aula-app";

/** The prebuilt bundle of the site. `download` gets the bytes at a URL (relative to the page);
 * an HTTP error throws. */
export function pageFiles(download: (url: string) => Promise<Uint8Array>): FilesModule {
  const files = siteBundle(download);
  return { files: () => files };
}
