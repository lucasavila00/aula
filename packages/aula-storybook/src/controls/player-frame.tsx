// The player's markup (`markup` of aula-player's src/markup.ts) with no video: its control bar, with
// aula's mark at its right (#1532), in the language of a repository. No load, no timer, no network.
import { uiStrings } from "../../../aula-player/src/ui-catalog/index.ts";

import { markup } from "../../../aula-player/src/markup.ts";

export interface PlayerFrameProps {
  /** The language of the repository: `en`, `pt-BR` or `es`. */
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
