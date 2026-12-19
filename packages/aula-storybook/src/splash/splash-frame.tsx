// One frozen state of the loading splash: the markup that the build writes into the page
// (`splashMarkup`), painted by the code that paints it in the page (`paintSplash`, `endSplash`),
// with no load, no timer and no network.
import MARK from "aula-engine/mark.svg?raw";
import { uiStrings } from "../../../aula-player/src/ui-catalog/index.ts";

import { splashMarkup } from "../../../aula-player/src/splash/markup.ts";
import { endSplash, paintSplash } from "../../../aula-player/src/splash/splash.ts";
import { SPLASH_STATES, type SplashStateName } from "./states.ts";

export interface SplashFrameProps {
  /** The language of the repository: `en`, `pt-BR` or `es`. */
  language: string;
  state: SplashStateName;
}

export function SplashFrame({ language, state }: SplashFrameProps) {
  // A plain ref callback (#1554): React calls it on each render of the frame, and it paints the
  // frame again from nothing.
  const paint = (element: HTMLDivElement | null | undefined): void => {
    if (!element) return;
    const strings = uiStrings(language);
    element.innerHTML = splashMarkup(MARK);
    element.removeAttribute("data-state");
    element.removeAttribute("data-failed");
    element.removeAttribute("data-live");
    element.style.removeProperty("--splash-progress");
    if (state === "failed") {
      // What the inline script of the head does (`splashScript` of markup.ts) when a script of
      // the page does not load.
      element.setAttribute("data-failed", "");
      const line = element.querySelector(".splash-status");
      if (line) line.textContent = strings.splash.appDidNotLoad;
      return;
    }
    if (state !== "start") element.setAttribute("data-live", "");
    paintSplash(element, SPLASH_STATES[state], strings);
    if (state === "done") endSplash(element);
  };
  return <div id="splash" lang={language} ref={paint} />;
}
