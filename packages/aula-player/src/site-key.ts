/** The key in the origin's `sessionStorage` of the mark `key` on the site of the page whose base URL is
 * `baseURI`: the path of the site's root, then `key` (`/aula/en/aula-plays`). Two sites of one origin
 * never share a mark (#1528): it is about the load of one page, not about the viewer. */
export function siteKey(baseURI: string, key: string): string {
  return new URL("./", baseURI).pathname + key;
}
