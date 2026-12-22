/** The key in the origin's storage of the key `key` on the site of the page whose base URL is
 * `baseURI`: the path of the site's root, then `key` (`/aula/en/aula.mode`). Two sites of one origin
 * never share a key (#1528). The splash script of the page writes this function's source into the
 * page (src/splash/markup.ts), so it names nothing outside its body. */
export function siteKey(baseURI: string, key: string): string {
  return new URL("./", baseURI).pathname + key;
}
