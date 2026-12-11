// The loading splash as plain HTML and CSS: the app's build (vite.ts) writes it into the page's
// `index.html`, so it paints on the first response, before the stylesheet and the script bundle
// (the app's own CSS is a file, and the script is 3 MB). Nothing here needs a file or a font.
//
// The splash is a layer over the page, not a part of its layout: `position: fixed`, over the
// whole window. The app's markup (src/markup.ts) goes into the body beside it and lays out
// as it always does, so when the splash goes nothing moves. Its rows have a fixed height and a
// fixed width, and its numbers are tabular, so a text that changes moves no other.
//
// splash.ts changes it while the page loads. The attributes it uses:
// - `#splash[data-live]`: the page's script started (the splash is the page's, not the HTML's);
// - `#splash[data-state="done"]`: the first video is drawn (or the load failed, and the page
//   shows why): the splash fades out;
// - `#splash[data-failed]`: a script of the page did not load;
// - `li[data-stage][data-mode]`: a row, and `waiting`, `loading` or `done`.

import { RELOAD_MARK } from "../isolation/register.ts";

const STAGES: [name: string, label: string, detail: string, mode: string][] = [
  ["app", "App", "Loading…", "loading"],
  ["engine", "Engine", "Waiting", "waiting"],
  ["videos", "Videos", "Waiting", "waiting"],
  ["voice", "Voice", "Waiting", "waiting"],
];

const ROWS = STAGES.map(
  ([name, label, detail, mode]) =>
    `<li data-stage="${name}" data-mode="${mode}"><span class="splash-mark"></span><span class="splash-label">${label}</span><span class="splash-detail">${detail}</span></li>`,
).join("");

/** The inside of `#splash`. */
export const SPLASH_MARKUP = `<div class="splash-card"><p class="splash-name">aula</p><p class="splash-status" role="status">Loading aula…</p><div class="splash-bar" aria-hidden="true"><span></span></div><ul class="splash-stages">${ROWS}</ul><noscript><style>#splash .splash-status,#splash .splash-bar,#splash .splash-stages{display:none}</style><p class="splash-status">aula needs JavaScript to run.</p></noscript></div>`;

/** The colours of the page in each mode (#1270): the one copy. `PAGE_STYLE` (below) puts them in
 * the page in a `<style>` before `SPLASH_STYLE`, so the splash paints with them before the app's
 * stylesheet loads, and `app.css` does not declare them again. The page tokens
 * (`--aula-page-*`), the default accent and error, and the splash's own mark colour
 * (`--splash-mark`, the ring's rest) are here; the UI still sets `--aula-accent` of the video,
 * which wins over this default. The text of the page and of the splash is `--aula-page-fg` and
 * `--aula-page-fg-2` on `--aula-page-bg`: 4.5:1 or more in each mode (`markup.test.ts`, and
 * `player-look.spec.ts` of web-tests). */
export const PAGE_TOKENS = {
  light: {
    "--aula-page-bg": "#ffffff",
    "--aula-page-fg": "#1d1d1f", // 16.8:1 on the page background
    "--aula-page-fg-2": "#5f6368", // 6.05:1: labels, numbers, build tag, the splash's rows
    "--aula-page-line": "#e5e5ea",
    "--aula-page-hover": "#f2f2f7",
    "--aula-accent": "#0b57d0", // 6.39:1; 5.3:1 on accent-soft
    "--aula-error": "#b3261e",
    "--splash-mark": "#c7c7cc",
  },
  dark: {
    "--aula-page-bg": "#121417",
    "--aula-page-fg": "#e8eaed", // 15.3:1 on the page background
    "--aula-page-fg-2": "#9aa0a6", // 6.99:1: labels, numbers, build tag, the splash's rows
    "--aula-page-line": "#2a2e35",
    "--aula-page-hover": "#1e2228",
    "--aula-accent": "#8ab4f8", // 8.76:1; 7.1:1 on accent-soft
    "--aula-error": "#f2b8b5", // 10.8:1: #b3261e is 2.8:1 here
    "--splash-mark": "#5f6368",
  },
} as const;

/** `PAGE_TOKENS[mode]` as the rules of `:root` (light) or of `:root[data-mode="dark"]`. */
const tokenRule = (mode: keyof typeof PAGE_TOKENS): string =>
  `:root${mode === "dark" ? '[data-mode="dark"]' : ""}{${Object.entries(PAGE_TOKENS[mode])
    .map(([token, colour]) => `${token}:${colour}`)
    .join(";")}}`;

/** The page tokens as CSS, for a `<style>` in the head before `SPLASH_STYLE`. */
export const PAGE_STYLE = `${tokenRule("light")}\n${tokenRule("dark")}`;

/** The CSS of the splash, for a `<style>` in the head (after `PAGE_STYLE`, whose tokens it
 * uses: no colour of its own, in either mode). A waiting row's label is `--aula-page-fg-2`, as
 * its detail always is. */
export const SPLASH_STYLE = `
#splash{position:fixed;inset:0;z-index:1000;display:grid;place-items:center;background:var(--aula-page-bg);color:var(--aula-page-fg);font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;opacity:1;visibility:visible}
#splash[data-state="done"]{opacity:0;visibility:hidden;pointer-events:none;transition:opacity .25s ease,visibility 0s linear .25s}
#splash .splash-card{width:min(22rem,calc(100vw - 3rem))}
#splash .splash-name{margin:0 0 1.25rem;font-size:.8rem;font-weight:600;letter-spacing:.06em;text-transform:uppercase;color:var(--aula-page-fg-2)}
#splash .splash-status{margin:0 0 .75rem;height:1.5rem;font-size:1.1rem;font-weight:600;line-height:1.5rem;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
#splash[data-failed] .splash-status{color:var(--aula-error)}
#splash .splash-bar{height:4px;margin-bottom:1.25rem;overflow:hidden;border-radius:2px;background:var(--aula-page-line)}
#splash .splash-bar span{display:block;height:100%;width:100%;background:var(--aula-accent);transform-origin:left;transform:scaleX(var(--splash-progress,.02));transition:transform .3s ease}
#splash .splash-stages{margin:0;padding:0;list-style:none}
#splash li{display:flex;align-items:center;gap:.65rem;height:1.9rem;font-size:.9rem}
#splash .splash-mark{flex:none;box-sizing:border-box;width:.9rem;height:.9rem;border:2px solid var(--splash-mark);border-radius:50%}
#splash li[data-mode="loading"] .splash-mark{border-color:var(--aula-accent) var(--aula-accent) var(--splash-mark) var(--splash-mark);animation:splash-spin .9s linear infinite}
#splash li[data-mode="done"] .splash-mark{border-color:var(--aula-accent);background:var(--aula-accent) radial-gradient(circle,var(--aula-page-bg) 28%,transparent 32%)}
#splash[data-failed] li .splash-mark,#splash[data-state="done"] li .splash-mark{animation:none}
#splash .splash-label{flex:none;width:3.6rem;font-weight:600}
#splash li[data-mode="waiting"] .splash-label,#splash li[data-mode="waiting"] .splash-detail{color:var(--aula-page-fg-2)}
#splash .splash-detail{flex:1;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-variant-numeric:tabular-nums;color:var(--aula-page-fg-2)}
@keyframes splash-spin{to{transform:rotate(360deg)}}
@media (prefers-reduced-motion:reduce){#splash[data-state="done"]{transition:none}#splash .splash-bar span{transition:none}#splash li[data-mode="loading"] .splash-mark{animation:none}}
`.trim();

/** A classic inline script for the head, run before anything else. It sets the mode of the page
 * (`data-mode` of the root, #1214) before the first paint, so a dark page has no white flash: the
 * viewer's kept mode (`aula.mode`, as `SETTINGS.mode` of src/settings.ts reads it), else the
 * browser's. The UI sets it again when it starts, with the mode that a video forces. And while the
 * page's script has not started (`data-live`), an error of the page (a file that did not load, or a
 * script that threw at once) says so on the splash, in place of a splash that waits for ever. A
 * page that aula loads again (`RELOAD_MARK`) says nothing: the reload stops its files. It is
 * inline and classic, because the page's own script is the file that can be missing. */
export const SPLASH_SCRIPT = `(function(){var m;try{m=JSON.parse(localStorage.getItem("aula.mode")).mode}catch(e){}if(m!=="light"&&m!=="dark")m=matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light";document.documentElement.setAttribute("data-mode",m)})();addEventListener("error",function(){var s=document.getElementById("splash");if(!s||s.hasAttribute("data-live")||document.documentElement.hasAttribute("${RELOAD_MARK}"))return;s.setAttribute("data-failed","");var t=s.querySelector(".splash-status");if(t)t.textContent="The app did not load. Reload the page."},true);`;
