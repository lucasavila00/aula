// The React part of the page (#1281): one React root for each load of the page, on the router of
// the site. The player island (the app) is in `main` before React starts; the root route puts the
// view of the URL and the side column beside it (root.tsx). An edit of the files (`aula dev`) loads
// the data of the route again. The player lite (src/main-lite.ts) plays one video: it has no
// router, and its React part is only the settings menu and the dialogs in the player box.

import { RouterProvider } from "@tanstack/react-router";
import { type ReactNode, StrictMode } from "react";
import { createRoot, type Root } from "react-dom/client";

import type { Shell } from "../shell.ts";
import type { SiteRouter } from "./router.tsx";
import type { DialogsShell } from "./dialogs.tsx";
import { PlayerControls } from "./settings.tsx";

/** Renders the views of `router` in `document`, beside the player; the root of React. */
export function mountPages(shell: Pick<Shell, "changes">, document: Document, router: SiteRouter): Root {
  shell.changes.changed(() => {
    void router.invalidate();
  });
  return render(
    document,
    <StrictMode>
      <RouterProvider router={router} />
    </StrictMode>,
  );
}

/** Renders the settings menu and the dialogs of `shell` in the player box of `document`: the React
 * part of the player lite. */
export const mountControls = (shell: Pick<Shell, DialogsShell>, document: Document): Root =>
  render(
    document,
    <StrictMode>
      <PlayerControls shell={shell} />
    </StrictMode>,
  );

/** The root of React in `document`, with `node`: it renders nothing of its own, only portals. */
function render(document: Document, node: ReactNode): Root {
  const container = document.createElement("div");
  container.hidden = true;
  document.body.append(container);
  const root = createRoot(container);
  root.render(node);
  return root;
}
