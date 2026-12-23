// The loading splash as plain HTML and CSS: the app's build (vite.ts) writes it into the page's
// `index.html`, so it paints on the first response, before the stylesheet and the script bundle
// (the app's own CSS is a file, and the script is 3 MB). Nothing here needs a file or a font.
//
// The splash is a layer over the page, not a part of its layout: `position: fixed`, over the
// whole window. The app's markup (src/markup.ts) goes into the body beside it and lays out
// as it always does, so when the splash goes nothing moves. Its card has the look of the dialogs of the
// page (Kumo's `LayerDialog`), which the error screen of aula-ui has too: a frame with a white box, the
// title, and the button under the box. Its rows are one grid with a fixed row
// height: the label column is as wide as the longest label of the language (labels never change
// while the page loads), every detail starts at the same x, and its numbers are tabular, so a
// text that changes moves no other. A failed load is the last state: the title says it, the row of the
// app has a cross, the bar hides, and a button loads the page again.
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

import { PAGE_DATA_ID } from "aula-engine";

import { RELOAD_MARK } from "../isolation/register.ts";
import { SETTINGS } from "../settings.ts";
import { settingKey } from "../site-key.ts";
import { UI_CATALOGS, uiStrings, type UiStrings } from "../ui-catalog/index.ts";

/** The tags of the languages that the page has a text of. */
const TAGS = Object.keys(UI_CATALOGS);

/** `text` as HTML text. */
const escapeHtml = (text: string): string => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** The string `pick(strings)` of each language, by its tag: an inline script picks the one of the
 * page's `lang`. */
export const byLanguage = (pick: (strings: UiStrings) => string): Record<string, string> =>
  Object.fromEntries(TAGS.map((tag) => [tag, pick(uiStrings(tag))]));

/** The string `pick(strings)` of each language, each in a span of its `lang`. */
const spans = (pick: (strings: UiStrings) => string): string =>
  TAGS.map((tag) => `<span lang="${tag}">${escapeHtml(pick(uiStrings(tag)))}</span>`).join("");

/** A mark of a row that is a line: the check of `done`, and the cross of the app that did not load. */
const line = (name: "check" | "cross", path: string): string =>
  `<svg class="splash-${name}" viewBox="0 0 16 16" aria-hidden="true"><path d="${path}"/></svg>`;

/** The inside of `#splash`, with the text of each language: the build writes it into the page. */
export function splashMarkup(): string {
  const waiting = spans(({ splash }) => splash.waiting);
  const stages: [name: string, label: string, detail: string, mode: string][] = [
    ["app", spans(({ splash }) => splash.appRow), spans(({ splash }) => splash.loadingRow), "loading"],
    ["engine", spans(({ splash }) => splash.engineRow), waiting, "waiting"],
    ["videos", spans(({ splash }) => splash.videosRow), waiting, "waiting"],
    ["voice", spans(({ splash }) => splash.voiceRow), waiting, "waiting"],
  ];
  const check = line("check", "M2.5 8.5l3.5 3.5 7.5-8");
  const cross = line("cross", "M3.5 3.5l9 9M12.5 3.5l-9 9");
  const failed = `<span class="splash-failed">${spans(({ splash }) => splash.didNotLoad)}</span>`;
  const rows = stages
    .map(
      ([name, label, detail, mode]) =>
        `<li data-stage="${name}" data-mode="${mode}"><span class="splash-mark">${check}${name === "app" ? cross : ""}</span><span class="splash-label">${label}</span><span class="splash-detail">${detail}</span>${name === "app" ? failed : ""}</li>`,
    )
    .join("");
  const title = spans(({ splash }) => splash.loadingAula);
  const error = spans(({ splash }) => splash.appDidNotLoad);
  const reload = spans(({ crash }) => crash.reload);
  const noScript = `<noscript><style>#splash .splash-box>.splash-status,#splash .splash-bar,#splash .splash-stages{display:none}</style><p class="splash-title">${spans(({ splash }) => splash.needsJavaScript)}</p></noscript>`;
  return `<div class="splash-card"><div class="splash-box"><p class="splash-title splash-status" role="status">${title}</p><p class="splash-title splash-error" role="alert">${error}</p><div class="splash-bar" aria-hidden="true"><span></span></div><ul class="splash-stages">${rows}</ul>${noScript}</div><div class="splash-actions"><button type="button" onclick="location.reload()">${reload}</button></div></div>`;
}

/** The CSS that shows the text of the page's language only: the spans of `splashMarkup`. */
const LANGUAGE_STYLE = `#splash [lang]{display:none}\n${TAGS.map((tag) => `#splash:lang(${tag}) [lang="${tag}"]`).join(",")}{display:inline}`;

/** The CSS of the splash, for a `<style>` in the head (after `PAGE_STYLE`, whose tokens it
 * uses: no colour of its own, in either mode). The sizes are those of Kumo's dialog, bar and button. */
export const SPLASH_STYLE = `
#splash{position:fixed;inset:0;z-index:1000;box-sizing:border-box;display:grid;place-items:center;padding:1.5rem 1rem;background:var(--aula-page-canvas);color:var(--aula-page-fg);font:14px/20px ui-sans-serif,system-ui,-apple-system,"Segoe UI",Roboto,"Helvetica Neue",Arial,sans-serif;opacity:1;visibility:visible}
#splash[data-state="done"]{opacity:0;visibility:hidden;pointer-events:none;transition:opacity .25s ease,visibility 0s linear .25s}
#splash .splash-card{box-sizing:border-box;width:100%;max-width:448px;padding:6px;border-radius:12px;background:var(--aula-page-elevated);box-shadow:0 0 0 1px var(--aula-page-line),0 10px 15px -3px rgb(0 0 0/.1),0 4px 6px -4px rgb(0 0 0/.1)}
#splash .splash-box{border-radius:8px;padding:16px 18px 18px;background:var(--aula-page-bg);box-shadow:0 0 0 1px var(--aula-page-line)}
#splash .splash-title{margin:0 0 18px;font-size:16px;line-height:24px;font-weight:500}
#splash .splash-status{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
#splash .splash-bar{height:8px;margin-bottom:20px;overflow:hidden;border-radius:4px;background:var(--aula-page-line)}
#splash .splash-bar span{display:block;height:100%;width:100%;border-radius:4px;background:var(--aula-accent);transform:translateX(calc((var(--splash-progress,.02) - 1)*100%));transition:transform .3s ease}
#splash .splash-stages{margin:0;padding:0;list-style:none;display:grid;grid-template-columns:auto auto minmax(0,1fr);grid-auto-rows:20px;align-items:center;gap:12px}
#splash li{display:contents}
#splash .splash-mark{box-sizing:border-box;width:16px;height:16px;border:2px solid var(--splash-mark);border-radius:50%}
#splash .splash-mark svg{display:none;width:16px;height:16px;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round}
#splash li[data-mode="loading"] .splash-mark{border-color:var(--aula-accent) var(--aula-accent) var(--splash-mark) var(--splash-mark);animation:splash-spin .9s linear infinite}
#splash li[data-mode="done"] .splash-mark,#splash[data-failed] [data-stage="app"] .splash-mark{border:0;animation:none;color:var(--aula-accent)}
#splash li[data-mode="done"] .splash-check,#splash[data-failed] .splash-cross{display:block}
#splash[data-state="done"] li .splash-mark{animation:none}
#splash .splash-label{white-space:nowrap;font-weight:500}
#splash li[data-mode="waiting"] .splash-label{font-weight:400;color:var(--aula-page-fg-2)}
#splash .splash-detail{min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-variant-numeric:tabular-nums;color:var(--aula-page-fg-2)}
#splash .splash-error,#splash .splash-failed,#splash .splash-actions,#splash[data-failed] .splash-status,#splash[data-failed] .splash-bar,#splash[data-failed] [data-stage="app"] .splash-detail{display:none}
#splash[data-failed] .splash-error,#splash[data-failed] .splash-failed{display:block}
#splash[data-failed] .splash-failed,#splash[data-failed] [data-stage="app"] .splash-mark{color:var(--aula-error)}
#splash[data-failed] .splash-actions{display:flex;justify-content:flex-end;padding-top:7px}
#splash button{height:36px;padding:0 12px;border:0;border-radius:8px;background:var(--aula-accent-fill);color:white;font:inherit;font-weight:500;cursor:pointer}
#splash button:hover{filter:brightness(.9)}
#splash button:focus-visible{outline:2px solid var(--aula-accent);outline-offset:2px}
@media (max-width:430px){#splash{padding-inline:8px}#splash .splash-box{padding-inline:12px}#splash .splash-stages{column-gap:6px;font-size:13px}}
@keyframes splash-spin{to{transform:rotate(360deg)}}
@media (prefers-reduced-motion:reduce){#splash[data-state="done"]{transition:none}#splash .splash-bar span{transition:none}#splash li[data-mode="loading"] .splash-mark{animation:none}}
${LANGUAGE_STYLE}
`.trim();

/** The splash's inline script: `splashScript` turns its source into the script of the page's head,
 * so it names only its parameters and the page it gets. A classic script for the head, run before
 * anything else. It sets the mode of the page (`data-mode` of the root, #1214) before the first
 * paint, so a dark page has no white flash: the viewer's kept mode (`SETTINGS.mode` of
 * src/settings.ts, under the key of `settingKey`, whose source this script carries,
 * as `siteStore` reads it), else the browser's. This read is display-only: it cannot import the
 * app's Beff parsers, and it decides nothing trusted — `SETTINGS.mode` re-reads the same key with
 * `Parsers.KeptMode` (src/parsers.ts) when the app starts, and an invalid kept value falls back
 * there as it does here. The UI sets it again when it starts, with the mode that a video forces.
 * And while the page's script has not started (`data-live`), an error of the page (a file that did
 * not load, or a script that threw at once) sets `data-failed` on the splash: it says that the app did
 * not load, in place of a splash that waits for ever. A page that aula loads again (`RELOAD_MARK`)
 * says nothing: the reload stops its files.
 * It is inline and classic, because the page's own script is the file that can be missing. */
function splashScriptRun(
  page: Pick<Window, "localStorage" | "document" | "matchMedia" | "addEventListener">,
  modeKey: string,
  reloadMark: string,
  keyOf: (baseURI: string, key: string) => string,
): void {
  let mode: string | null | undefined;
  try {
    const kept = page.localStorage.getItem(keyOf(page.document.baseURI, modeKey));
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
    },
    true,
  );
}

/** The inline script. A page with no `kept` settings (the card:
 * an opaque origin has no `localStorage`) reads no kept mode: it has the browser's. It has no key
 * either: its document is a `blob:` URL, which `settingKey` cannot resolve a path against. The key
 * needs the host of the page: the script reads it in the page's data, which is before it in the head
 * (vite.ts). */
export function splashScript(kept: boolean): string {
  const store = kept ? "localStorage" : "{getItem:function(){return null}}";
  const host = `JSON.parse(document.getElementById(${JSON.stringify(PAGE_DATA_ID)}).textContent).host.kind`;
  const keyOf = kept ? `function(b,k){return (${settingKey.toString()})(${host},b,k)}` : 'function(){return ""}';
  return `(${splashScriptRun.toString()})({localStorage:${store},document:document,matchMedia:function(q){return matchMedia(q)},addEventListener:function(t,f,c){addEventListener(t,f,c)}},${JSON.stringify(SETTINGS.mode.key)},${JSON.stringify(RELOAD_MARK)},(${keyOf}));`;
}
