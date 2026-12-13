// The host of each family of files that the page loads from outside its build (#956): the build
// (vite.ts) writes them in the page's HTML, in the element `HOSTS_ID` of @beff/aula-narration. The
// page of `aula site` loads each family from its own host (`AULA_VOICE_HOST` and `MUSIC_HOST`), or,
// with `aula site --copy-assets` and in `aula web`, from the site (`SITE_ASSETS`, #958): `aula web`
// serves them from the CLI's asset cache.

import { HOSTS_ID, type Hosts } from "@beff/aula-narration";

/** The hosts of the page `document`, as absolute URLs: a relative host is resolved against the
 * page's base, so a worker can use it too. Call it when the page opens: its base is the site root
 * then (`siteRoot` in route.ts), and a later move to a video's URL changes it. */
export function pageHosts(document: {
  readonly baseURI: string;
  getElementById(id: string): { readonly textContent: string | null } | null;
}): Hosts {
  const text = document.getElementById(HOSTS_ID)?.textContent;
  if (!text) throw new Error(`the page has no element #${HOSTS_ID}`);
  const raw: unknown = JSON.parse(text);
  const host = (family: keyof Hosts): string => {
    const value: unknown = typeof raw === "object" && raw !== null ? Reflect.get(raw, family) : undefined;
    if (typeof value !== "string") throw new Error(`the page has no host of ${family}`);
    return new URL(value, document.baseURI).href;
  };
  const optional = (family: keyof Hosts): string | undefined => {
    const value: unknown = typeof raw === "object" && raw !== null ? Reflect.get(raw, family) : undefined;
    return typeof value === "string" ? new URL(value, document.baseURI).href : undefined;
  };
  const language: unknown = typeof raw === "object" && raw !== null ? Reflect.get(raw, "language") : undefined;
  const voicePt = optional("voicePt");
  return {
    voice: host("voice"),
    music: host("music"),
    phonon: host("phonon"),
    ...(voicePt === undefined ? {} : { voicePt }),
    ...(typeof language === "string" ? { language } : {}),
  };
}
