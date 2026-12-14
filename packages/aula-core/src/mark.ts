// The mark of aula (#1532): "Play a", a lowercase "a" whose solid bowl has a play triangle cut
// out and whose stem ends in a foot. Its one source is mark.svg beside this file
// (`@beff/aula-core/mark.svg`): one colour, through `currentColor`, with a `<style>` that colours
// it with the page text token of each mode (`--aula-page-fg` of page-tokens.ts) when it stands
// alone (the favicon, README.md). Each user reads that file and derives its form here, at build
// time: the app's control bar and splash, the favicon of the app's page and of the homepage, and
// the homepage's header. To replace the logo, replace mark.svg.

/** The mark as inline SVG in a page: the source without its `<style>` (whose `:root` rule would
 * colour the whole page), so it takes the colour of its text; with the class `className`, and
 * hidden from assistive technology (the element around it carries the name). */
export function inlineMark(source: string, className: string): string {
  const svg = source
    .replace(/<\?xml[^>]*\?>/g, "")
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<style[\s\S]*?<\/style>/g, "")
    .trim();
  if (!svg.startsWith("<svg")) throw new Error("the mark's source is not an <svg> element");
  return `<svg class="${className}" aria-hidden="true" focusable="false"${svg.slice("<svg".length)}`;
}

/** The mark as the `href` of a page's `<link rel="icon">`: the source itself, as a data URL, so
 * it keeps the colour of each mode of its `<style>`. */
export function faviconHref(source: string): string {
  return `data:image/svg+xml,${encodeURIComponent(source.trim())}`;
}

/** The `<link rel="icon">` of a page's head. */
export function faviconLink(source: string): string {
  return `<link rel="icon" type="image/svg+xml" href="${faviconHref(source)}" />`;
}
