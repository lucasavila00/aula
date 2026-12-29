// The search of a list: its text, the words of the text and its field. list-head.tsx shows it. The browser or the server keeps
// the items that match the words.
import type { Capabilities } from "@beff/diy";
import { usePage, useRemember } from "@inertiajs/react";
import type { PageLink } from "aula-inertia";
import { navigate } from "aula-inertia/react";
import { useRef, useState } from "react";

import type { CloudDecl } from "./app.ts";
import type { CloudInertiaCapability } from "./capabilities.ts";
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

/** How a page asks for the items that match. A visit cancels the one before it. */
export const SEARCH_VISIT = { replace: true, preserveState: true, preserveScroll: true } as const;

/** The text of a search that the server answers. `visit` asks for the items that match `q`. */
function useServerText(name: string, visit: (q: string | null | undefined) => void): ListSearch {
  const { url } = usePage();
  const [text, setText] = useState(() => textOf(url));
  return useField(name, text, textOf(url), (next) => {
    setText(next);
    visit(next === "" ? null : next);
  });
}

/** The same for a page whose list has pages: the server gives the first page of the items that match. `page` is the page with
 * this `q`. */
export function useServerSearch(
  capabilities: Capabilities<CloudInertiaCapability>,
  name: string,
  page: (q: string | null | undefined) => PageLink<CloudDecl>,
): ListSearch {
  return useServerText(name, (q) => navigate(capabilities, page(q), SEARCH_VISIT));
}

/** What a person asks of a list: its choice and its text. */
interface Ask<View> {
  readonly view: View;
  readonly q: string | null | undefined;
}

/** The same with a choice that the server answers, for example Open or Closed. The person can choose and type before an answer
 * is there: a visit cancels the one before it, so each visit asks for the newest choice and the newest text.
 * `view`: the choice of the items on the page. `visit` gives `how` to its visit. */
export function useServerChoice<View extends string>(
  name: string,
  view: View,
  visit: (ask: Ask<View>, how: typeof SEARCH_VISIT & { readonly onFinish: () => void }) => void,
): { readonly search: ListSearch; readonly value: View; readonly onChange: (next: View) => void } {
  // The choice of the last visit while it has no answer. After its end, also after an error, the choice is that of the items.
  const [asked, setAsked] = useState<Ask<View> | null | undefined>(null);
  const value = asked?.view ?? view;
  const show = (ask: Ask<View>): void => {
    setAsked(ask);
    visit(ask, { ...SEARCH_VISIT, onFinish: () => setAsked((last) => (last === ask ? null : last)) });
  };
  const search = useServerText(name, (q) => show({ view: value, q }));
  return { search, value, onChange: (next) => show({ view: next, q: search.text === "" ? null : search.text }) };
}

/** The same for a choice that is in the query of the page, as the text is. `page` is the page with this choice and this text. */
export function useServerFilter<View extends string>(
  capabilities: Capabilities<CloudInertiaCapability>,
  name: string,
  view: View,
  page: (ask: Ask<View>) => PageLink<CloudDecl>,
): ReturnType<typeof useServerChoice<View>> {
  return useServerChoice(name, view, (ask, how) => navigate(capabilities, page(ask), how));
}

/** The search of a list in another page. The history entry of the page keeps its text, by `key`. */
export function useRememberedSearch(name: string, key: string): ListSearch {
  const [text, setText] = useRemember("", key);
  return useField(name, text, text, setText);
}
