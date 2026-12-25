/** The attribute of the `<html>` element of a page that aula loads again (`loadNewVersion` of
 * src/site-version.ts). The reload stops the work of the page: its fetches, its module imports and its workers
 * fail (Firefox and WebKit fail them at once, while the page still shows). Those errors are not crashes, so the
 * page shows no error screen for them (services.ts, the splash script of splash/markup.ts). Its value is the URL
 * that loads: `loadNewVersion` compares it with the page that the person opened since. The attribute goes with
 * the old document: the new page does not have it. */
export const RELOAD_MARK = "data-aula-reload";
