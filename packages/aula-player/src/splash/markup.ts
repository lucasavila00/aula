// The loading splash as plain HTML and CSS: the app's build (vite.ts) writes it into the page's
// `index.html`, so it paints on the first response, before the stylesheet and the script bundle
// (the app's own CSS is a file, and the script is 3 MB). Nothing here needs a file or a font.
//
// The splash is a layer over the page, not a part of its layout: `position: fixed`, over the
// whole window. The app's markup (src/markup.ts) goes into the body beside it and lays out
// as it always does, so when the splash goes nothing moves. Its rows are one grid with a fixed row
// height: the label column is as wide as the longest label of the language (labels never change
// while the page loads), every detail starts at the same x, and its numbers are tabular, so a
// text that changes moves no other. A failed load is the last state: its line wraps, so the reload
// that it asks for always shows, and the bar and the rows, which say nothing more then, hide.
//
// The page has the text of each language (`UI_CATALOGS` of src/ui-catalog/): each text is one
// `<span lang="<tag>">` for each language, and the CSS shows the span of the page's language (the
// `lang` that the host writes on the root element). So the splash needs no script, and a host
// gives no string (#1943).
//
// splash.ts changes it while the page loads, with plain text in the page's language. The attributes it uses:
// - `#splash[data-live]`: the page's script started (the splash is the page's, not the HTML's);
// - `#splash[data-state="done"]`: the first video is drawn (or the load failed, and the page
//   shows why): the splash fades out;
// - `#splash[data-failed]`: a script of the page did not load;
// - `li[data-stage][data-mode]`: a row, and `waiting`, `loading` or `done`.

import { RELOAD_MARK } from "../isolation/register.ts";
import { SETTINGS, siteKey } from "../settings.ts";
import { UI_CATALOGS, uiStrings, type UiStrings } from "../ui-catalog/index.ts";
import { inlineMark } from "aula-engine";

/** The keys of the splash strings (`splash` of the UI strings) that the markup shows. */
type SplashKey =
  | "appRow"
  | "engineRow"
  | "videosRow"
  | "voiceRow"
  | "loadingRow"
  | "waiting"
  | "loadingAula"
  | "needsJavaScript";

/** The tags of the languages that the page has a text of. */
const TAGS = Object.keys(UI_CATALOGS);

/** `text` as HTML text. */
const escapeHtml = (text: string): string => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** The string `pick(strings)` of each language, by its tag: an inline script picks the one of the
 * page's `lang`. */
export const byLanguage = (pick: (strings: UiStrings) => string): Record<string, string> =>
  Object.fromEntries(TAGS.map((tag) => [tag, pick(uiStrings(tag))]));

/** The splash string `key` of each language, each in a span of its `lang`. */
const spans = (key: SplashKey): string =>
  TAGS.map((tag) => `<span lang="${tag}">${escapeHtml(uiStrings(tag).splash[key])}</span>`).join("");

/** The inside of `#splash`, with the text of each language: the build writes it into the page.
 * `mark` is the source of aula's mark (`aula-engine/mark.svg`, #1532), which goes before the
 * wordmark. */
export function splashMarkup(mark: string): string {
  const stages: [name: string, label: string, detail: string, mode: string][] = [
    ["app", spans("appRow"), spans("loadingRow"), "loading"],
    ["engine", spans("engineRow"), spans("waiting"), "waiting"],
    ["videos", spans("videosRow"), spans("waiting"), "waiting"],
    ["voice", spans("voiceRow"), spans("waiting"), "waiting"],
  ];
  const rows = stages
    .map(
      ([name, label, detail, mode]) =>
        `<li data-stage="${name}" data-mode="${mode}"><span class="splash-mark"></span><span class="splash-label">${label}</span><span class="splash-detail">${detail}</span></li>`,
    )
    .join("");
  return `<div class="splash-card"><p class="splash-name">${inlineMark(mark, "splash-logo")}<span>aula</span></p><p class="splash-status" role="status">${spans("loadingAula")}</p><div class="splash-bar" aria-hidden="true"><span></span></div><ul class="splash-stages">${rows}</ul><noscript><style>#splash .splash-card>.splash-status,#splash .splash-bar,#splash .splash-stages{display:none}</style><p class="splash-status">${spans("needsJavaScript")}</p></noscript></div>`;
}

/** The CSS that shows the text of the page's language only: the spans of `splashMarkup`. */
const LANGUAGE_STYLE = `#splash [lang]{display:none}\n${TAGS.map((tag) => `#splash:lang(${tag}) [lang="${tag}"]`).join(",")}{display:inline}`;

/** The CSS of the splash, for a `<style>` in the head (after `PAGE_STYLE`, whose tokens it
 * uses: no colour of its own, in either mode). A waiting row's label is `--aula-page-fg-2`, as
 * its detail always is. */
export const SPLASH_STYLE = `
#splash{position:fixed;inset:0;z-index:1000;display:grid;place-items:center;background:var(--aula-page-bg);color:var(--aula-page-fg);font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;opacity:1;visibility:visible}
#splash[data-state="done"]{opacity:0;visibility:hidden;pointer-events:none;transition:opacity .25s ease,visibility 0s linear .25s}
#splash .splash-card{width:min(22rem,calc(100vw - 2rem))}
#splash .splash-name{display:flex;align-items:center;gap:.4rem;height:1.25rem;margin:0 0 1.25rem;font-size:.8rem;font-weight:600;letter-spacing:.06em;text-transform:uppercase;color:var(--aula-page-fg-2)}
#splash .splash-logo{flex:none;width:1.25rem;height:1.25rem}
#splash .splash-status{margin:0 0 .75rem;height:1.5rem;font-size:1.1rem;font-weight:600;line-height:1.5rem;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
#splash[data-failed] .splash-status{height:auto;white-space:normal;color:var(--aula-error)}
#splash[data-failed] .splash-bar,#splash[data-failed] .splash-stages{display:none}
#splash .splash-bar{height:4px;margin-bottom:1.25rem;overflow:hidden;border-radius:2px;background:var(--aula-page-line)}
#splash .splash-bar span{display:block;height:100%;width:100%;background:var(--aula-accent);transform-origin:left;transform:scaleX(var(--splash-progress,.02));transition:transform .3s ease}
#splash .splash-stages{margin:0;padding:0;list-style:none;display:grid;grid-template-columns:auto auto 1fr;grid-auto-rows:1.9rem;align-items:center;column-gap:.65rem}
#splash li{display:contents;font-size:.9rem}
#splash .splash-mark{box-sizing:border-box;width:.9rem;height:.9rem;border:2px solid var(--splash-mark);border-radius:50%}
#splash li[data-mode="loading"] .splash-mark{border-color:var(--aula-accent) var(--aula-accent) var(--splash-mark) var(--splash-mark);animation:splash-spin .9s linear infinite}
#splash li[data-mode="done"] .splash-mark{border-color:var(--aula-accent);background:var(--aula-accent) radial-gradient(circle,var(--aula-page-bg) 28%,transparent 32%)}
#splash[data-failed] li .splash-mark,#splash[data-state="done"] li .splash-mark{animation:none}
#splash .splash-label{white-space:nowrap;font-size:.9rem;font-weight:600}
#splash li[data-mode="waiting"] .splash-label,#splash li[data-mode="waiting"] .splash-detail{color:var(--aula-page-fg-2)}
#splash .splash-detail{min-width:0;font-size:.9rem;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-variant-numeric:tabular-nums;color:var(--aula-page-fg-2)}
@keyframes splash-spin{to{transform:rotate(360deg)}}
@media (prefers-reduced-motion:reduce){#splash[data-state="done"]{transition:none}#splash .splash-bar span{transition:none}#splash li[data-mode="loading"] .splash-mark{animation:none}}
${LANGUAGE_STYLE}
`.trim();

/** The splash's inline script: `splashScript` turns its source into the script of the page's head,
 * so it names only its parameters and the page it gets. A classic script for the head, run before
 * anything else. It sets the mode of the page (`data-mode` of the root, #1214) before the first
 * paint, so a dark page has no white flash: the viewer's kept mode (`SETTINGS.mode` of
 * src/settings.ts, under the key of the page's site: `siteKey`, whose source this script carries,
 * as `siteStore` reads it), else the browser's. This read is display-only: it cannot import the
 * app's Beff parsers, and it decides nothing trusted — `SETTINGS.mode` re-reads the same key with
 * `Parsers.KeptMode` (src/parsers.ts) when the app starts, and an invalid kept value falls back
 * there as it does here. The UI sets it again when it starts, with the mode that a video forces.
 * And while the page's script has not started (`data-live`), an error of the page (a file that did
 * not load, or a script that threw at once) says so on the splash, in place of a splash that waits
 * for ever. A page that aula loads again (`RELOAD_MARK`) says nothing: the reload stops its files.
 * It is inline and classic, because the page's own script is the file that can be missing. */
function splashScriptRun(
  page: Pick<Window, "localStorage" | "document" | "matchMedia" | "addEventListener">,
  appDidNotLoad: Record<string, string>,
  modeKey: string,
  reloadMark: string,
  siteKeyOf: (baseURI: string, key: string) => string,
): void {
  let mode: string | null | undefined;
  try {
    const kept = page.localStorage.getItem(siteKeyOf(page.document.baseURI, modeKey));
    const parsed: unknown = kept == null ? null : JSON.parse(kept);
    if (typeof parsed === "object" && parsed != null && "mode" in parsed) {
      const value = parsed.mode;
      if (typeof value === "string") mode = value;
    }
  } catch (error) {
    if (!(error instanceof SyntaxError)) throw error;
  }
  if (mode !== "light" && mode !== "dark") {
    mode = page.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
  }
  page.document.documentElement.setAttribute("data-mode", mode);
  page.addEventListener(
    "error",
    () => {
      const splash = page.document.getElementById("splash");
      if (!splash || splash.hasAttribute("data-live") || page.document.documentElement.hasAttribute(reloadMark)) return;
      splash.setAttribute("data-failed", "");
      const status = splash.querySelector(".splash-status");
      if (status) status.textContent = appDidNotLoad[page.document.documentElement.lang] ?? appDidNotLoad["en"] ?? "";
    },
    true,
  );
}

/** The inline script, with the message of a page whose script did not load in each language
 * (`byLanguage`): it shows the one of the page's `lang`. A page with no `kept` settings (the card:
 * an opaque origin has no `localStorage`) reads no kept mode: it has the browser's. It has no site
 * key either: its document is a `blob:` URL, which `siteKey` cannot resolve a path against. */
export function splashScript(appDidNotLoad: Record<string, string>, kept: boolean): string {
  const store = kept ? "localStorage" : "{getItem:function(){return null}}";
  const keyOf = kept ? siteKey.toString() : 'function(){return ""}';
  return `(${splashScriptRun.toString()})({localStorage:${store},document:document,matchMedia:function(q){return matchMedia(q)},addEventListener:function(t,f,c){addEventListener(t,f,c)}},${JSON.stringify(appDidNotLoad)},${JSON.stringify(SETTINGS.mode.key)},${JSON.stringify(RELOAD_MARK)},(${keyOf}));`;
}
