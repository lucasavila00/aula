// One frozen state of the loading card of a dynamic page: the markup that the build writes into the page
// (`cardMarkup`) with its style, painted by the code that paints it in the page (`paintCard`),
// with no load, no timer and no network.
import { uiStrings } from "../../../aula-player/src/ui-catalog/index.ts";

import { CARD_STYLE, cardMarkup } from "../../../aula-player/src/splash/card-markup.ts";
import { paintCard } from "../../../aula-player/src/splash/card.ts";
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
    element.innerHTML = cardMarkup();
    element.removeAttribute("data-state");
    element.removeAttribute("data-failed");
    element.removeAttribute("data-live");
    element.style.removeProperty("--splash-progress");
    if (state === "failed") {
      // What the inline script of the head does (`splashScript` of markup.ts) when a script of
      // the page does not load.
      element.setAttribute("data-failed", "");
      return;
    }
    if (state !== "start") element.setAttribute("data-live", "");
    paintCard(element, SPLASH_STATES[state], uiStrings(language));
    if (state === "done") element.setAttribute("data-state", "done");
  };
  return (
    <>
      <style>{CARD_STYLE}</style>
      <div id="splash" lang={language} ref={paint} />
    </>
  );
}
