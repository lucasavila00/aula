// The setting Appearance of the web app: the mode of each page, light or dark. The browser keeps the
// choice of the person; with none, the mode is the one of the computer. `data-mode` of the root element
// has the mode, and the stylesheet picks the colours from it. The player in the frame of a video page gets
// the mode from here (player-messages.ts).

import type { PageMode } from "aula-engine/contract";

/** The choice of the person. Automatic is the mode of the computer. */
export type AppearanceChoice = "automatic" | PageMode;

/** The setting, as the components read it (`useSyncExternalStore`) and change it. */
export interface Appearance {
  readonly choice: () => AppearanceChoice;
  /** The mode of the page now. */
  readonly mode: () => PageMode;
  readonly choose: (choice: AppearanceChoice) => void;
  /** Calls `changed` after each change of the choice or of the mode, until the function that it returns. */
  readonly subscribe: (changed: () => void) => () => void;
}

/** The key in the `localStorage` of the app origin. No key is Automatic. */
const KEY = "aula-cloud.appearance";
const DARK = "(prefers-color-scheme: dark)";

/** What the setting uses of the window. */
type Page = Pick<Window, "localStorage" | "matchMedia" | "document">;

/** The choice that the browser keeps. `MODE_SCRIPT` has the source of this function and of the next one, so
 * they name nothing outside their body. */
function keptChoice(page: Page, key: string): AppearanceChoice {
  const kept = page.localStorage.getItem(key);
  return kept === "light" || kept === "dark" ? kept : "automatic";
}

/** Puts the mode of `choice` on the root element. */
function showMode(page: Page, choice: AppearanceChoice, dark: string): PageMode {
  const mode = choice !== "automatic" ? choice : page.matchMedia(dark).matches ? "dark" : "light";
  page.document.documentElement.setAttribute("data-mode", mode);
  return mode;
}

/** The inline script of the head of each page: it sets the mode before the first paint. */
export const MODE_SCRIPT = `(${showMode.toString()})(window,(${keptChoice.toString()})(window,${JSON.stringify(KEY)}),${JSON.stringify(DARK)});`;

/** The setting of the page `page`. A change in another tab changes this one too. */
export function appearance(page: Page & Pick<Window, "addEventListener">): Appearance {
  const listeners = new Set<() => void>();
  let choice = keptChoice(page, KEY);
  let mode = showMode(page, choice, DARK);
  const update = (): void => {
    choice = keptChoice(page, KEY);
    mode = showMode(page, choice, DARK);
    for (const changed of listeners) changed();
  };
  page.matchMedia(DARK).addEventListener("change", update);
  page.addEventListener("storage", update);
  return {
    choice: () => choice,
    mode: () => mode,
    choose: (next) => {
      if (next === "automatic") page.localStorage.removeItem(KEY);
      else page.localStorage.setItem(KEY, next);
      update();
    },
    subscribe: (changed) => {
      listeners.add(changed);
      return () => listeners.delete(changed);
    },
  };
}
