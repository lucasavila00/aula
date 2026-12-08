// The host of each family of files that the page loads from outside the site (#956): the build
// (vite.ts) writes them. The build of `aula site` loads each family from its own host
// (`AULA_VOICE_HOST` and `MUSIC_HOST` of @beff/aula-narration). The build of `aula web` loads
// them from its server (`LOCAL_ASSETS`), which serves them from the CLI's asset cache.

/** The base URL of each family of hosted files, for `assetUrl`. */
export interface Hosts {
  voice: string;
  music: string;
  /** The files of the Phonon voices (#934): a file is at `<phonon><sha256>/<file>`. */
  phonon: string;
}

const value = (raw: unknown, name: string): string => {
  if (typeof raw !== "string") throw new Error(`the build has no ${name}`);
  return raw;
};

/** The hosts of this build. */
export const buildHosts = (): Hosts => ({
  voice: value(import.meta.env.AULA_VOICE_HOST, "AULA_VOICE_HOST"),
  music: value(import.meta.env.AULA_MUSIC_HOST, "AULA_MUSIC_HOST"),
  phonon: value(import.meta.env.AULA_PHONON_HOST, "AULA_PHONON_HOST"),
});
