// The files that the tests read come through the product's download (#1530), as a user's install
// gets them: aula-voice's weight files, the Phonon files and the stems. `TEST_DOWNLOAD` is the
// narrator's options of the CLI: a missing file is downloaded from its host into the asset cache
// (`AULA_CACHE`, or `~/.cache/aula/assets`) and checked by its SHA-256. A failed download fails
// the test with the file and its URL. CI keeps the asset cache in the Actions cache.

import os from "node:os";

import { assetCache, type AulaVoiceOptions } from "../aula-narration/src/node.ts";

/** aula's asset cache: the CLI and the tests keep the pinned files here. */
export const ASSETS = assetCache(process.env, os.homedir());

/** The narrator's options of the tests: the CLI's download into `ASSETS`, with a line for each
 * download (a run with a warm cache prints none). */
export const TEST_DOWNLOAD: AulaVoiceOptions = {
  fetch: (url, init) => fetch(url, init),
  cache: ASSETS,
  downloading: (file) => {
    console.error(`Downloading ${file} into ${ASSETS}`);
  },
};

/** The Phonon voice of the tests. */
export const PHONON_TEST_VOICE = "phonon/maeve";
/** A second Phonon voice (its voice file alone: the model is the same). */
export const PHONON_SECOND_VOICE = "phonon/hugh";
