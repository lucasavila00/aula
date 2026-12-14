// The player's markup (`markup` of aula-app's src/markup.ts) with no video: its control bar, with
// aula's mark at its right (#1532), in the language of a root. No load, no timer, no network.
import { useLayoutEffect, useRef } from "react";

import { uiStrings } from "@beff/aula-video";

import { markup } from "../../../aula-app/src/markup.ts";

export interface PlayerFrameProps {
  /** The language of the root: `en`, `pt-BR` or `es-419`. */
  language: string;
}

export function PlayerFrame({ language }: PlayerFrameProps) {
  const root = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (root.current) root.current.innerHTML = markup(uiStrings(language));
  }, [language]);
  return <div ref={root} />;
}
