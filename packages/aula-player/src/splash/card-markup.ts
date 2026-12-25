// The loading card of a page whose browser speaks (card.ts draws the state of the load into it): the card has the rows
// app, engine, videos and voice, and a bar. A prebuilt page has no card.
//
// Its rows are one grid with a fixed row height: the label column is as wide as the longest label of the language (labels
// never change while the page loads), every detail starts at the same x, and its numbers are tabular, so a text that
// changes moves no other. When a script of the page did not load, the row of the app has a cross, and the bar hides.
//
// `li[data-stage][data-mode]` is a row, and `waiting`, `loading` or `done`.

import { SCREEN_STYLE, screenBox, spans } from "./markup.ts";

/** A mark of a row that is a line: the check of `done`, and the cross of the app that did not load. */
const line = (name: "check" | "cross", path: string): string =>
  `<svg class="splash-${name}" viewBox="0 0 16 16" aria-hidden="true"><path d="${path}"/></svg>`;

/** The inside of `#splash`, with the text of each language: the build writes it into the page. */
export function cardMarkup(): string {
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
  return screenBox(
    `<p class="splash-title splash-status" role="status">${title}</p><div class="splash-bar" aria-hidden="true"><span></span></div><ul class="splash-stages">${rows}</ul>`,
    "#splash .splash-status,#splash .splash-bar,#splash .splash-stages",
  );
}

/** The CSS of the card, for a `<style>` in the head (after `PAGE_STYLE`, whose tokens it uses: no colour of its own, in
 * either mode). The size of the bar is the one of Kumo's. */
export const CARD_STYLE = `
${SCREEN_STYLE}
#splash{position:fixed;inset:0;z-index:1000;box-sizing:border-box;display:grid;place-items:center;padding:1.5rem 1rem;background:var(--aula-page-canvas);color:var(--aula-page-fg);font:14px/20px ui-sans-serif,system-ui,-apple-system,"Segoe UI",Roboto,"Helvetica Neue",Arial,sans-serif;opacity:1;visibility:visible}
#splash[data-state="done"]{opacity:0;visibility:hidden;pointer-events:none;transition:opacity .25s ease,visibility 0s linear .25s}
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
#splash[data-state="done"] .splash-bar span{transform:none}
#splash .splash-label{white-space:nowrap;font-weight:500}
#splash li[data-mode="waiting"] .splash-label{font-weight:400;color:var(--aula-page-fg-2)}
#splash .splash-detail{min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-variant-numeric:tabular-nums;color:var(--aula-page-fg-2)}
#splash .splash-failed,#splash[data-failed] .splash-status,#splash[data-failed] .splash-bar,#splash[data-failed] [data-stage="app"] .splash-detail{display:none}
#splash[data-failed] .splash-failed{display:block}
#splash[data-failed] .splash-failed,#splash[data-failed] [data-stage="app"] .splash-mark{color:var(--aula-error)}
@media (max-width:430px){#splash{padding-inline:8px}#splash .splash-stages{column-gap:6px;font-size:13px}}
@keyframes splash-spin{to{transform:rotate(360deg)}}
@media (prefers-reduced-motion:reduce){#splash[data-state="done"]{transition:none}#splash .splash-bar span{transition:none}#splash li[data-mode="loading"] .splash-mark{animation:none}}
`.trim();
