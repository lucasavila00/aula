// The player's markup (`markup` of aula-app's src/markup.ts) with no video: its control bar, with
// aula's mark at its right (#1532), in the language of a root. No load, no timer, no network.
import { uiStrings } from "@beff/aula-video";

import { markup } from "../../../aula-app/src/markup.ts";

export interface PlayerFrameProps {
  /** The language of the root: `en`, `pt-BR` or `es-419`. */
  language: string;
}

export function PlayerFrame({ language }: PlayerFrameProps) {
  // A plain ref callback (#1554): React calls it on each render of the frame, and it writes the
  // markup again from nothing.
  const paint = (element: HTMLDivElement | null | undefined): void => {
    if (element) element.innerHTML = markup(uiStrings(language));
  };
  return <div ref={paint} />;
}
