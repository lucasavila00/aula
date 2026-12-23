// The mode of the page, light or dark, when the viewer picked none in the player: the mode of the
// browser, or on a page of aula-cloud the mode of the web app that shows the player in its frame
// (docs/contracts/build-play.md). The script of the splash sets the first one before the first paint.

import { readPageMessage } from "aula-engine/contract";
import type { Mode } from "./settings.ts";

/** Where the mode comes from. */
export interface PageModeSource {
  /** The host has the setting of the mode: the player shows no Appearance row, and reads no kept mode. */
  readonly ofHost: boolean;
  /** Calls `show` with the mode now, and at each change. */
  watch(show: (mode: Mode) => void): void;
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

/** The mode of the web app that shows the window `page` in its frame. It listens at once, because the web app
 * can send a mode before the host data gives the app origin: only a message of the parent window from that
 * origin counts. It also reads the first mode at once: the first draw of the player writes the root. */
export function frameMode(
  page: Pick<Window, "parent" | "document" | "addEventListener">,
): (app: string) => PageModeSource {
  const first = page.document.documentElement.getAttribute("data-mode") === "dark" ? "dark" : "light";
  let last: Pick<MessageEvent, "data" | "origin"> | null | undefined = null;
  let came: (() => void) | null | undefined = null;
  page.addEventListener("message", (event) => {
    if (event.source !== page.parent) return;
    last = event;
    came?.();
  });
  return (app) => ({
    ofHost: true,
    watch: (show) => {
      show(first);
      came = () => {
        const message = last?.origin === app ? readPageMessage(last.data) : null;
        if (message != null) show(message.mode);
      };
      came();
    },
  });
}
