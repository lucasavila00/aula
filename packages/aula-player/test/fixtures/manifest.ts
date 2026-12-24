// The manifest of a video bundle, as `aula build` writes it.

import type { BundleManifest } from "aula-engine/site";

/** The text of the manifest of the video `demo` of aula 0.34.0, with `fields`. */
export const manifestText = (fields: Partial<BundleManifest>): string =>
  JSON.stringify({
    aula: "0.34.0",
    id: "demo",
    title: "Demo",
    description: null,
    language: "en",
    narrator: "aula/george",
    prebuiltVoices: ["aula/george"],
    music: null,
    chapters: 1,
    code: { formulas: { chapters: false, thumbnail: false }, script: "script.json", entry: "code/index.js" },
    media: {},
    files: [],
    ...fields,
  } satisfies BundleManifest);
