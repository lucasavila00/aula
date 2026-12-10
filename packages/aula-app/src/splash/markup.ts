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

/** The CSS of the splash, for a `<style>` in the head. */
export const SPLASH_STYLE = `
#splash{position:fixed;inset:0;z-index:1000;display:grid;place-items:center;background:#fff;color:#1d1d1f;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;opacity:1;visibility:visible}
#splash[data-state="done"]{opacity:0;visibility:hidden;pointer-events:none;transition:opacity .25s ease,visibility 0s linear .25s}
#splash .splash-card{width:min(22rem,calc(100vw - 3rem))}
#splash .splash-name{margin:0 0 1.25rem;font-size:.8rem;font-weight:600;letter-spacing:.06em;text-transform:uppercase;color:#6e6e73}
#splash .splash-status{margin:0 0 .75rem;height:1.5rem;font-size:1.1rem;font-weight:600;line-height:1.5rem;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
#splash[data-failed] .splash-status{color:#b3261e}
#splash .splash-bar{height:4px;margin-bottom:1.25rem;overflow:hidden;border-radius:2px;background:#e5e5ea}
#splash .splash-bar span{display:block;height:100%;width:100%;background:#0b57d0;transform-origin:left;transform:scaleX(var(--splash-progress,.02));transition:transform .3s ease}
#splash .splash-stages{margin:0;padding:0;list-style:none}
#splash li{display:flex;align-items:center;gap:.65rem;height:1.9rem;font-size:.9rem}
#splash .splash-mark{flex:none;box-sizing:border-box;width:.9rem;height:.9rem;border:2px solid #c7c7cc;border-radius:50%}
#splash li[data-mode="loading"] .splash-mark{border-color:#0b57d0 #0b57d0 #c7c7cc #c7c7cc;animation:splash-spin .9s linear infinite}
#splash li[data-mode="done"] .splash-mark{border-color:#0b57d0;background:#0b57d0 radial-gradient(circle,#fff 28%,transparent 32%)}
#splash[data-failed] li .splash-mark,#splash[data-state="done"] li .splash-mark{animation:none}
#splash .splash-label{flex:none;width:3.6rem;font-weight:600}
#splash li[data-mode="waiting"] .splash-label,#splash li[data-mode="waiting"] .splash-detail{color:#8e8e93}
#splash .splash-detail{flex:1;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-variant-numeric:tabular-nums;color:#6e6e73}
:root[data-mode="dark"] #splash{background:#121417;color:#e8eaed}
:root[data-mode="dark"] #splash .splash-name,:root[data-mode="dark"] #splash .splash-detail{color:#9aa0a6}
:root[data-mode="dark"] #splash[data-failed] .splash-status{color:#f2b8b5}
:root[data-mode="dark"] #splash .splash-bar{background:#2a2e35}
:root[data-mode="dark"] #splash .splash-bar span{background:#8ab4f8}
:root[data-mode="dark"] #splash .splash-mark{border-color:#5f6368}
:root[data-mode="dark"] #splash li[data-mode="loading"] .splash-mark{border-color:#8ab4f8 #8ab4f8 #5f6368 #5f6368}
:root[data-mode="dark"] #splash li[data-mode="done"] .splash-mark{border-color:#8ab4f8;background:#8ab4f8 radial-gradient(circle,#121417 28%,transparent 32%)}
:root[data-mode="dark"] #splash li[data-mode="waiting"] .splash-label,:root[data-mode="dark"] #splash li[data-mode="waiting"] .splash-detail{color:#80868b}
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
