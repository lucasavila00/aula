// The hosts of the files that the page loads from outside the site (#956): aula-voice's weight
// file, the stems and the files of the Phonon voices. In the tests, a local server
// (hosts-server.ts) serves them from the asset cache (`pnpm test` and CI fill it with
// fetch-assets.ts), with the headers of the real hosts. The sites of the web tests load the files
// from it (build-site.ts): no download from the real hosts, and no need of a network. The server
// is on another port: each request to it is cross-origin, as a request to a real host is. A server, not a `route`: a route turns off the HTTP cache of Chromium (#1048).
import { assetUrl, type Hosts } from "../aula-narration/src/assets.ts";
import { AULA_VOICE_HOST, AULA_VOICE_WEIGHTS } from "../aula-narration/src/aula-voice.ts";
import { MUSIC_HOST } from "../aula-narration/src/music.ts";
import { PHONON_HOST } from "../aula-narration/src/phonon-files.ts";

/** The port of the hosts server. */
export const HOSTS_PORT = 8770;

/** The origin of the hosts server. */
export const HOSTS_ORIGIN = `http://127.0.0.1:${String(HOSTS_PORT)}`;

/** The hosts of the sites of the tests: one folder of the hosts server for each family. */
export const TEST_HOSTS: Hosts = {
  voice: `${HOSTS_ORIGIN}/voice/`,
  music: `${HOSTS_ORIGIN}/music/`,
  phonon: `${HOSTS_ORIGIN}/phonon/`,
};

/** The URL of aula-voice's weight file on the hosts of the tests. */
export const HOSTED_WEIGHTS = assetUrl(TEST_HOSTS.voice, AULA_VOICE_WEIGHTS);

/** Whether `url` is on a host of the tests. */
export const isHosted = (url: string): boolean => url.startsWith(`${HOSTS_ORIGIN}/`);

/** Whether `url` is on a real host of aula: no page of the tests asks for a file there. */
export const isPublicHost = (url: string): boolean =>
  [AULA_VOICE_HOST, MUSIC_HOST, PHONON_HOST].some((host) => url.startsWith(host));
