// The HTML of the splash, with aula's mark from `Icon` of aula-ui (#2285). The Vite config of
// the player loads this file through Vite, because Node cannot load the `.tsx` of `Icon`.

import { iconHtml } from "aula-ui/icon";

import { splashSpans } from "./markup.ts";

/** The inside of `#splash`, with the text of each language: the build writes it into the page.
 * The mark of aula is `Icon` of aula-ui, name `aula` (#2285). */
export function splashMarkup(): string {
  const stages: [name: string, label: string, detail: string, mode: string][] = [
    ["app", splashSpans("appRow"), splashSpans("loadingRow"), "loading"],
    ["engine", splashSpans("engineRow"), splashSpans("waiting"), "waiting"],
    ["videos", splashSpans("videosRow"), splashSpans("waiting"), "waiting"],
    ["voice", splashSpans("voiceRow"), splashSpans("waiting"), "waiting"],
  ];
  const rows = stages
    .map(
      ([name, label, detail, mode]) =>
        `<li data-stage="${name}" data-mode="${mode}"><span class="splash-mark"></span><span class="splash-label">${label}</span><span class="splash-detail">${detail}</span></li>`,
    )
    .join("");
  return `<div class="splash-card"><p class="splash-name">${iconHtml("aula", "splash-logo")}<span>aula</span></p><p class="splash-status" role="status">${splashSpans("loadingAula")}</p><div class="splash-bar" aria-hidden="true"><span></span></div><ul class="splash-stages">${rows}</ul><noscript><style>#splash .splash-card>.splash-status,#splash .splash-bar,#splash .splash-stages{display:none}</style><p class="splash-status">${splashSpans("needsJavaScript")}</p></noscript></div>`;
}
