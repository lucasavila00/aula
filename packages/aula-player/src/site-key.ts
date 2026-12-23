import type { PageData } from "aula-engine/site";

/** The key in the origin's storage of the key `key` on the site of the page whose base URL is
 * `baseURI`: the path of the site's root, then `key` (`/aula/en/aula-plays`). Two sites of one origin
 * never share a key (#1528). */
export function siteKey(baseURI: string, key: string): string {
  return new URL("./", baseURI).pathname + key;
}

/** The key in the origin's `localStorage` of the setting `key`. On a static host it is the key of the
 * site (`/aula/en/aula.mode`), because the sites of one origin can be of different owners. On
 * aula-cloud each build is a site of its own, so the key has no path (`aula.mode`): all the videos of
 * an install have the same settings (#2794). The splash script of the page writes this function's
 * source into the page (src/splash/markup.ts), so it names nothing outside its body. */
export function settingKey(host: PageData["host"]["kind"], baseURI: string, key: string): string {
  return host === "cloud" ? key : new URL("./", baseURI).pathname + key;
}
