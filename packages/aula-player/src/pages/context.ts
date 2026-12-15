// The app in the React part of the page (#1281): one context, whose value is the `Shell` that the
// entry file made. Its value never changes, so a component reads the app with no prop. A component
// reads the stores of the shell with `useSelector` of `@tanstack/react-store`.

import { createContext, use } from "react";

import type { Shell } from "../shell.ts";

export const ShellContext = createContext<Shell | null | undefined>(null);

/** The app. A component out of `ShellContext` is an error. */
export function useShell(): Shell {
  const shell = use(ShellContext);
  if (shell == null) throw new Error("a component of the page is out of ShellContext");
  return shell;
}
