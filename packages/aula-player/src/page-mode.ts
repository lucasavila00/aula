// The mode of the page, light or dark, when the viewer picked none in the player: the mode of the
// browser, or on a page of aula-cloud the mode of the web app that shows the player in its frame
// (`webAppOf` of src/frame-host.ts). The script of the splash sets the first one before the first paint.

import type { PageMode } from "aula-engine/contract";

/** Where the mode comes from. */
export interface PageModeSource {
  /** The host has the setting of the mode: the player shows no Appearance row, and reads no kept mode. */
  readonly ofHost: boolean;
  /** Calls `show` with the mode now, and at each change. */
  watch(show: (mode: PageMode) => void): void;
}

/** The mode of the browser. */
export const browserMode = (page: Pick<Window, "matchMedia">): PageModeSource => ({
  ofHost: false,
  watch: (show) => {
    const dark = page.matchMedia("(prefers-color-scheme: dark)");
    const send = (): void => {
      show(dark.matches ? "dark" : "light");
    };
    send();
    dark.addEventListener("change", send);
  },
});
