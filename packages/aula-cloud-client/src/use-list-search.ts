// The search, the filter and the page of a list: they are in the query of the page (ADR 48), with the same names on each page.
// list-head.tsx shows the search and the filter, and page-controls.tsx the pages. The browser or the server finds the items.
import type { Capabilities } from "@beff/diy";
import { usePage } from "@inertiajs/react";
import { type Ref, useRef, useState } from "react";

import type { CloudInertiaCapability } from "./capabilities.ts";
import { wordsOf } from "./search.ts";

/** The values of some names of a query. Null: the URL does not have the name. */
type Query = Readonly<Record<string, string | null | undefined>>;

/** The path of `url`, and its query. A value in the query can have a `?`. */
function partsOf(url: string): { readonly path: string; readonly query: URLSearchParams } {
  const [path = "", ...query] = url.split("?");
  return { path, query: new URLSearchParams(query.join("?")) };
}

/** The value of `name` in the query of `url`. Null: the URL does not have the name. */
export const inQuery = (url: string, name: string): string | null | undefined => partsOf(url).query.get(name);

/** The URL `url` with the values of `change` in its query. It keeps each other name. */
export function withQuery(url: string, change: Query): string {
  const { path, query } = partsOf(url);
  for (const [name, value] of Object.entries(change)) {
    if (value == null) query.delete(name);
    else query.set(name, value);
  }
  const text = query.toString();
  return `${path}${text === "" ? "" : `?${text}`}`;
}

/** The names of a list in the query of its page. Its page is always `cursor`. */
interface ListNames {
  readonly q: string;
  readonly view: string;
}

/** The names of a list that the server searches. */
export const namesOf = (names?: Partial<ListNames> | null | undefined): readonly string[] =>
  Object.values({ q: "q", view: "view", cursor: "cursor", ...names });

/** What each list says of itself. */
interface ListOf<View extends string> {
  /** The name of the field, for example "Search drafts". */
  readonly name: string;
  /** The values of the filter, the default first: the URL does not have the default. A list with no filter has `ONE_VIEW`. */
  readonly views: readonly [View, ...View[]];
  /** The names of the list. Null: `q` and `view`. */
  readonly names?: Partial<ListNames> | null | undefined;
}

/** The filter of a list that has none. */
export const ONE_VIEW = ["all"] as const;

/** The search of a list. `shown`: the text of the items on the page. While the server searches, it is the text before
 * `text`. */
export interface ListSearch {
  readonly name: string;
  readonly text: string;
  readonly shown: string;
  readonly words: readonly string[];
  readonly field: Ref<HTMLInputElement>;
  readonly onChange: (text: string) => void;
  /** Makes the text empty. */
  readonly onClear: () => void;
}

/** How the page goes to a URL. A key press replaces the step of the history, and a click adds one. */
interface QueryChange {
  readonly url: string;
  readonly adds: boolean;
}

/** A list whose state is in the query of the page. `start` is the change that shows its first page. `go` puts a URL in the address bar, and says when the page has it. */
function useList<View extends string>(
  { name, views, names }: ListOf<View>,
  start: Query,
  go: (move: QueryChange, onFinish: () => void) => void,
) {
  const { q, view } = { q: "q", view: "view", ...names };
  const { url } = usePage();
  /** The last move while the page does not have its URL. After its end, also after an error, the state is that of the page. */
  const [asked, setAsked] = useState<QueryChange | null | undefined>(null);
  const field = useRef<HTMLInputElement>(null);
  const viewIn = (at: string): View => {
    const text = inQuery(at, view);
    return views.find((one) => one === text) ?? views[0];
  };
  const textIn = (at: string): string => inQuery(at, q) ?? "";
  const now = asked?.url ?? url;
  const change = (values: Query, click: boolean): void => {
    // A move that takes the place of one that adds a step adds it too.
    const move = { url: withQuery(now, values), adds: click || asked?.adds === true };
    setAsked(move);
    go(move, () => setAsked((last) => (last === move ? null : last)));
  };
  const search = (text: string): void => change({ ...start, [q]: text === "" ? null : text }, false);
  return {
    search: {
      name,
      text: textIn(now),
      shown: textIn(url),
      words: wordsOf(textIn(url)),
      field,
      onChange: search,
      onClear: () => {
        search("");
        // The button that clears goes away.
        field.current?.focus();
      },
    } satisfies ListSearch,
    /** The value of the filter. */
    value: viewIn(now),
    /** The value of the filter of the items on the page. */
    shown: viewIn(url),
    onChange: (next: View): void => change({ ...start, [view]: next === views[0] ? null : next }, true),
    onCursor: (cursor: string | null | undefined): void => change({ cursor }, true),
  };
}

/** A list whose items the page has all: the browser finds those that match. */
export function usePageList<View extends string>(
  capabilities: Capabilities<CloudInertiaCapability>,
  list: ListOf<View>,
) {
  const { search, value, onChange } = useList(list, {}, ({ url, adds }, onFinish) => {
    if (adds) capabilities.inertia.push({ href: url }, onFinish);
    else capabilities.inertia.replace({ href: url }, onFinish);
  });
  // The browser has the items of each key press at once.
  return { search: { ...search, shown: search.text, words: wordsOf(search.text) }, value, onChange };
}

/** A list whose items the server finds, in pages. `only`: the props of the list. The person can choose and type before an
 * answer is there: a visit cancels the one before it, and asks for the newest filter and the newest text. */
export function useServerList<View extends string>(
  capabilities: Capabilities<CloudInertiaCapability>,
  { only, ...list }: ListOf<View> & { readonly only: readonly string[] },
) {
  return useList(list, { cursor: null }, ({ url, adds }, onFinish) => {
    capabilities.inertia.visitQuery(url, namesOf(list.names), {
      only: [...only],
      replace: !adds,
      preserveState: true,
      preserveScroll: true,
      onFinish,
    });
  });
}
