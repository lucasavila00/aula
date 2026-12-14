// The hosts of the files that the page loads from outside the site (#956): aula-voice's weight
// file (`AULA_VOICE_HOST`) and the stems (`MUSIC_HOST`). The tests do not serve them: the page
// downloads each file from its real host with its own code (aula-app's narrator/download.ts and
// services.ts), checks its SHA-256 and keeps it, as a viewer's browser does (#1530). A broken host
// or a broken download fails the tests.

import { assetUrl } from "../aula-narration/src/assets.ts";
import { AULA_VOICE_HOST, AULA_VOICE_WEIGHTS } from "../aula-narration/src/aula-voice.ts";
import { MUSIC_HOST } from "../aula-narration/src/music.ts";

/** The URL of aula-voice's weight file on its host. */
export const HOSTED_WEIGHTS = assetUrl(AULA_VOICE_HOST, AULA_VOICE_WEIGHTS);

/** Whether `url` is on a host of the hosted files. */
export const isHosted = (url: string): boolean => url.startsWith(AULA_VOICE_HOST) || url.startsWith(MUSIC_HOST);
