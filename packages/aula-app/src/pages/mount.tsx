// The React part of the page (#1281): one React root for each load of the page, on the router of
// the site. The player island (the app) is in `main` before React starts; the root route puts the
// view of the URL and the side column beside it (root.tsx). An edit of the files (`aula web`) loads
// the data of the route again.

import { RouterProvider } from "@tanstack/react-router";
import { StrictMode } from "react";
import { createRoot, type Root } from "react-dom/client";

import type { Shell } from "../shell.ts";
import { ShellContext } from "./context.ts";
import type { SiteRouter } from "./router.ts";

/** Renders the views of `router` in `document`, beside the player of `shell`; the root of React. */
export function mountPages(document: Document, shell: Shell, router: SiteRouter): Root {
  // The root of React: it renders nothing of its own, only the portal into `main`.
  const container = document.createElement("div");
  container.hidden = true;
  document.body.append(container);
  shell.changed(() => {
    void router.invalidate();
  });
  const root = createRoot(container);
  root.render(
    <StrictMode>
      <ShellContext value={shell}>
        <RouterProvider router={router} />
      </ShellContext>
    </StrictMode>,
  );
  return root;
}
