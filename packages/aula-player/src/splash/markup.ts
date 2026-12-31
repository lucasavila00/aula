// The loading screens of a page, as plain HTML and CSS: the app's build (vite.ts) writes them into the page's
// `index.html`, so they paint on the first response, before the stylesheet and the script. Each kind of page has the
// skeleton of its shape (skeleton.ts), and the code that writes a page (`player_page` of aula-site) keeps one of them.
//
// A loading screen is a layer over the page, not a part of its layout. The app's markup (src/markup.ts) goes into the
// body beside it and lays out as it always does, so when the screen goes nothing moves. This file has what they have
// in common: the text in each language, the box that says that the app did not load, and the script of the head.
//
// The page has the text of each language (`UI_CATALOGS` of src/ui-catalog/): each text is one
// `<span lang="<tag>">` for each language, and the CSS shows the span of the page's language (the
// `lang` that the host writes on the root element). So a screen needs no script, and a host
// gives no string (#1943).
//
// The attributes of `#splash`, which splash.ts and the script of the head change:
// - `data-live`: the page's script started (the screen is the page's, not the HTML's);
// - `data-state="done"`: the page shows its content: the screen hides, but for the shape of the side column of a video.
//   When React has rendered too, splash.ts removes `#splash` from the document;
// - `data-failed`: a script of the page did not load. The box says it, with a button that loads the page again.

import { MODE_FRAME, type PlayerMessage, START_ID } from "aula-contract";

import { RELOAD_MARK } from "../reload-mark.ts";
import { SETTINGS } from "../settings.ts";
import { UI_CATALOGS, uiStrings, type UiStrings } from "../ui-catalog/index.ts";

/** The tags of the languages that the page has a text of. */
const TAGS = Object.keys(UI_CATALOGS);

/** `text` as HTML text. */
const escapeHtml = (text: string): string => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** The string `pick(strings)` of each language, each in a span of its `lang`. */
export const spans = (pick: (strings: UiStrings) => string): string =>
  TAGS.map((tag) => `<span lang="${tag}">${escapeHtml(pick(uiStrings(tag)))}</span>`).join("");

/** The box of a loading screen: `content`, and what it says when a script of the page did not load (`data-failed`), with the
 * button that loads the page again. With no JavaScript, it says that aula needs it, and `hidden` does not show. It has the
 * look of the dialogs of the page (Kumo's `LayerDialog`), as the error screen of aula-ui. */
export function screenBox(content: string, hidden: string): string {
  const error = spans(({ splash }) => splash.appDidNotLoad);
  const reload = spans(({ crash }) => crash.reload);
  const noScript = `<noscript><style>${hidden}{display:none!important}#splash .splash-card{display:block}</style><p class="splash-title">${spans(({ splash }) => splash.needsJavaScript)}</p></noscript>`;
  return `<div class="splash-card"><div class="splash-box">${content}<p class="splash-title splash-error" role="alert">${error}</p>${noScript}</div><div class="splash-actions"><button type="button" onclick="location.reload()">${reload}</button></div></div>`;
}

/** The CSS that shows the text of the page's language only: the spans of `splashMarkup`. */
const LANGUAGE_STYLE = `#splash [lang]{display:none}\n${TAGS.map((tag) => `#splash:lang(${tag}) [lang="${tag}"]`).join(",")}{display:inline}`;

/** The CSS of `screenBox` and of the languages: each loading screen has it. It uses the tokens of `PAGE_STYLE`, and
 * has no colour of its own. The sizes are those of Kumo's dialog and button. */
export const SCREEN_STYLE = `
#splash .splash-card{box-sizing:border-box;width:100%;max-width:448px;padding:6px;border-radius:12px;background:var(--aula-page-elevated);box-shadow:0 0 0 1px var(--aula-page-line),0 10px 15px -3px rgb(0 0 0/.1),0 4px 6px -4px rgb(0 0 0/.1)}
#splash .splash-box{border-radius:8px;padding:16px 18px 18px;background:var(--aula-page-bg);box-shadow:0 0 0 1px var(--aula-page-line)}
#splash .splash-title{margin:0 0 18px;font-size:16px;line-height:24px;font-weight:500}
#splash button{height:36px;padding:0 12px;border:0;border-radius:8px;background:var(--aula-accent-fill);color:white;font:inherit;font-weight:500;cursor:pointer}
#splash button:hover{filter:brightness(.9)}
#splash button:focus-visible{outline:2px solid var(--aula-accent);outline-offset:2px}
#splash .splash-error,#splash .splash-actions{display:none}
#splash[data-failed] .splash-error{display:block}
#splash[data-failed] .splash-actions{display:flex;justify-content:flex-end;padding-top:7px}
@media (max-width:430px){#splash .splash-box{padding-inline:12px}}
${LANGUAGE_STYLE}
`.trim();

/** The splash's inline script: `splashScript` turns its source into the script of the page's head,
 * so it names only its parameters and the page it gets. A classic script for the head, run before
 * anything else. On a page of aula-cloud (it has a start), it first tells the page around the frame that the player
 * started: the browser did not refuse the frame. It sets the mode of the page (`data-mode` of the root, #1214) before the first
 * paint, so a dark page has no white flash: on aula-cloud the mode of the web app, which is in the name of the
 * frame (`MODE_FRAME`, docs/contracts/build-play.md); else the viewer's kept mode (`SETTINGS.mode` of
 * src/settings.ts), else the browser's. This read is display-only: it cannot import the
 * app's Beff parsers, and it decides nothing trusted — `SETTINGS.mode` re-reads the same key with
 * `Parsers.KeptMode` (src/parsers.ts) when the app starts, and an invalid kept value falls back
 * there as it does here. The UI sets it again when it starts.
 * And while the page's script has not started (`data-live`), an error of the page (a file that did
 * not load, or a script that threw at once) sets `data-failed` on the splash: it says that the app did
 * not load, in place of a loading screen that waits for ever. The picture of the video does not count. A page that aula loads again (`RELOAD_MARK`)
 * says nothing: the reload stops its files.
 * The host of the player lite says in the start of the player (`fills` of `Start`) whether the player fills its frame: the
 * root element gets `data-fills` (the variant `filled` of the stylesheet) before the first paint.
 * It is inline and classic, because the page's own script is the file that can be missing. */
function splashScriptRun(
  page: Pick<Window, "name" | "parent" | "localStorage" | "document" | "matchMedia" | "addEventListener">,
  modeFrame: string,
  modeKey: string,
  reloadMark: string,
  startId: string,
): void {
  const start: unknown = JSON.parse(page.document.getElementById(startId)?.textContent ?? "null");
  // The origin of a card is opaque or of the chat. The message has no secret.
  if (start != null) page.parent.postMessage({ type: "aula-started" } satisfies PlayerMessage, "*");
  let mode = ["light", "dark"].find((one) => page.name === modeFrame + one);
  try {
    const kept = page.localStorage.getItem(modeKey);
    const parsed: unknown = kept == null ? null : JSON.parse(kept);
    if (typeof parsed === "object" && parsed != null && "mode" in parsed) {
      const value = parsed.mode;
      if (typeof value === "string") mode ??= value;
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
    (event) => {
      // The page works without the picture of the video.
      if (event.target instanceof HTMLImageElement) return;
      const splash = page.document.getElementById("splash");
      if (!splash || splash.hasAttribute("data-live") || page.document.documentElement.hasAttribute(reloadMark)) return;
      splash.setAttribute("data-failed", "");
    },
    true,
  );
  if (typeof start === "object" && start != null && "fills" in start)
    page.document.documentElement.toggleAttribute("data-fills", start.fills === true);
}

/** The inline script. A page with no `kept` settings (the card:
 * an opaque origin has no `localStorage`) reads no kept mode: it has the browser's. */
export function splashScript(kept: boolean): string {
  const store = kept ? "localStorage" : "{getItem:function(){return null}}";
  return `(${splashScriptRun.toString()})({name:window.name,parent:window.parent,localStorage:${store},document:document,matchMedia:function(q){return matchMedia(q)},addEventListener:function(t,f,c){addEventListener(t,f,c)}},${JSON.stringify(MODE_FRAME)},${JSON.stringify(SETTINGS.mode.key)},${JSON.stringify(RELOAD_MARK)},${JSON.stringify(START_ID)});`;
}
