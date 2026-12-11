// The app in the React part of the page (#1281): one context, whose value is the `Shell` that the
// entry file made. Its value never changes, so a component reads the app with no prop.

import { createContext, use, useSyncExternalStore } from "react";

import type { Shell, Store } from "../shell.ts";

/** The route id of the article: the side column reads its data. */
export const ARTICLE_ROUTE = "/$video/article";

export const ShellContext = createContext<Shell | null>(null);

/** The app. A component out of `ShellContext` is an error. */
export function useShell(): Shell {
  const shell = use(ShellContext);
  if (shell === null) throw new Error("a component of the page is out of ShellContext");
  return shell;
}

/** The value of `store` now: the component renders again after each change. */
export function useStore<T>(store: Store<T>): T {
  return useSyncExternalStore(
    (listener) => store.subscribe(listener),
    () => store.get(),
  );
}
