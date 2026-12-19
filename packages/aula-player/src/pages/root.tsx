// The root route of the page (#1281): it mounts one time and never unmounts. The player island is
// in `main` (the app made it before React), and the root puts the view of the URL and the side
// column beside it, in `main`, with a portal. A page of the list (the landing page or the
// page of a series) takes the whole of `main`: it has no side column. The settings menu and its dialogs
// (settings.tsx) are the one React part in the player box, in their own portal into it.

import { type ErrorComponentProps, Outlet } from "@tanstack/react-router";
import { createPortal } from "react-dom";

import type { Shell } from "../shell.ts";
import { ListPage, type ListPageShell, useListPage } from "./library.tsx";
import { type DialogsShell, PlayerDialogs } from "./settings.tsx";
import { Side, type SideColumnShell } from "./side.tsx";

/** What the root route uses: the mounts, the side state, and what its views use. */
export type RootShell = "mounts" | "side" | ListPageShell | SideColumnShell | DialogsShell;

export function Root({ shell }: { shell: Pick<Shell, RootShell> }) {
  const list = useListPage(shell);
  return (
    <>
      {createPortal(
        <>
          {list == null ? (
            <>
              <Outlet />
              <Side shell={shell} />
            </>
          ) : (
            <ListPage shell={shell} listing={list.listing} shown={list.shown} />
          )}
          <PlayerDialogs shell={shell} />
        </>,
        shell.mounts.main,
      )}
    </>
  );
}

/** A route that failed: its error goes up to the error screen of the page (crash.ts), as each
 * other error of the page. There is no fallback page. */
export function Failed({ error }: ErrorComponentProps): never {
  throw error;
}

/** A URL that no route has. The host has no page at such a path (it answers 404), so the router
 * never gets one: it is an error. */
export function NotFound(): never {
  throw new Error("the page has no route for its URL");
}
