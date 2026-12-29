// The search of a list: its text, the words of the text and its field. list-head.tsx shows it, and the list keeps the items
// that match the words.
import { usePage, useRemember } from "@inertiajs/react";
import { useRef, useState } from "react";

import { wordsOf } from "./search.ts";

function useField(name: string, text: string, onChange: (text: string) => void) {
  const field = useRef<HTMLInputElement>(null);
  return {
    name,
    text,
    words: wordsOf(text),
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

/** The search of a page that is a list, with the name `name`, for example "Search drafts". Its text is `?q=` of the page, so
 * a reload and Back keep it. `replace` puts the page with this `q` in the address bar. */
export function usePageSearch(name: string, replace: (q: string | null | undefined) => void): ListSearch {
  const { url } = usePage();
  const [text, setText] = useState(() => new URLSearchParams(url.split("?")[1]).get("q") ?? "");
  return useField(name, text, (next) => {
    setText(next);
    replace(next === "" ? null : next);
  });
}

/** The search of a list in another page. The history entry of the page keeps its text, by `key`. */
export function useRememberedSearch(name: string, key: string): ListSearch {
  const [text, setText] = useRemember("", key);
  return useField(name, text, setText);
}
