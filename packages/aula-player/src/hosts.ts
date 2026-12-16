// The host of each family of files that the page loads from outside its build (#956): the build
// (vite.ts) writes them in the page's HTML, in the element `HOSTS_ID` of aula-voice. The
// page of `aula site` loads each family from its own host (`AULA_VOICE_HOST` and `MUSIC_HOST`), or,
// with `aula site --copy-assets` and in `aula web`, from the site (`SITE_ASSETS`, #958): `aula web`
// serves them from the CLI's asset cache.
//
// The JSON of that element comes from an earlier build of the page, so it is data this build did
// not write: it is parsed with `Parsers.Hosts` of aula-project, and a failure is one error of
// its failures. A missing or wrong-typed family (and a missing or wrong-typed `language`, required
// declared data) is that error; an absent optional `voicePt` or `voiceEs` stays absent.

import { Parsers } from "aula-project";
import { printErrors } from "@beff/client";
import { HOSTS_ID, type Hosts } from "aula-voice";

/** The hosts of the page `document`, as absolute URLs: a relative host is resolved against the
 * page's base, so a worker can use it too. Call it when the page opens: its base is the site root
 * then (`siteRoot` in route.ts), and a later move to a video's URL changes it. */
export function pageHosts(document: {
  readonly baseURI: string;
  getElementById(id: string): { readonly textContent: string | null | undefined } | null | undefined;
}): Hosts {
  const text = document.getElementById(HOSTS_ID)?.textContent;
  if (!text) throw new Error(`the page has no element #${HOSTS_ID}`);
  const parsed = Parsers.Hosts.safeParse(JSON.parse(text));
  if (!parsed.success) {
    throw new Error(`the page's hosts (#${HOSTS_ID}): ${printErrors(parsed.errors)}`);
  }
  const resolve = (value: string): string => new URL(value, document.baseURI).href;
  const { voice, voicePt, voiceEs, music, phonon, tagger, language, voices } = parsed.data;
  return {
    voice: resolve(voice),
    music: resolve(music),
    phonon: resolve(phonon),
    tagger: { "pt-BR": resolve(tagger["pt-BR"]), es: resolve(tagger.es) },
    ...(voicePt == null ? {} : { voicePt: resolve(voicePt) }),
    ...(voiceEs == null ? {} : { voiceEs: resolve(voiceEs) }),
    language,
    ...(voices == null ? {} : { voices }),
  };
}
