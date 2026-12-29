// The search of a list: its text, the words of the text and its field. list-head.tsx shows it. The browser or the server keeps
// the items that match the words.
import { usePage, useRemember } from "@inertiajs/react";
import { useRef, useState } from "react";

import { wordsOf } from "./search.ts";

/** `shown`: the text of the items on the page. While the server searches, it is the text before `text`. */
function useField(name: string, text: string, shown: string, onChange: (text: string) => void) {
  const field = useRef<HTMLInputElement>(null);
  return {
    name,
    text,
    shown,
    words: wordsOf(shown),
    /** For the server: the query of the items on the page. */
    query: { q: shown === "" ? null : shown },
    field,
    onChange,
    /** Makes the text empty. The field takes the focus, because the button that clears goes away. */
    onClear: (): void => {
      onChange("");
      field.current?.focus();
    },
  };
}
export type ListSearch = ReturnType<typeof useField>;

const textOf = (url: string): string => new URLSearchParams(url.split("?")[1]).get("q") ?? "";

/** The search of a page that has all its list, with the name `name`, for example "Search drafts". Its text is `?q=` of the page,
 * so a reload and Back keep it. `replace` puts the page with this `q` in the address bar. */
export function usePageSearch(name: string, replace: (q: string | null | undefined) => void): ListSearch {
  const { url } = usePage();
  const [text, setText] = useState(() => textOf(url));
  return useField(name, text, text, (next) => {
    setText(next);
    replace(next === "" ? null : next);
  });
}

/** How a page visits its own link with the text of `useServerSearch`. A visit cancels the one before it. */
export const SEARCH_VISIT = { replace: true, preserveState: true, preserveScroll: true } as const;

/** The same for a page whose list has pages: the server gives the first page of the items that match. `visit` asks for the page
 * with this `q`, with `SEARCH_VISIT`. */
export function useServerSearch(name: string, visit: (q: string | null | undefined) => void): ListSearch {
  const { url } = usePage();
  const [text, setText] = useState(() => textOf(url));
  return useField(name, text, textOf(url), (next) => {
    setText(next);
    visit(next === "" ? null : next);
  });
}

/** The search of a list in another page. The history entry of the page keeps its text, by `key`. */
export function useRememberedSearch(name: string, key: string): ListSearch {
  const [text, setText] = useRemember("", key);
  return useField(name, text, text, setText);
}
