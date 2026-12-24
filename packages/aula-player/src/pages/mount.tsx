// The React root of the page (#1281): one for each load of the page. It renders nothing of its own, only portals.

import { type ReactNode, StrictMode } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";

/** Shows `node` in `document`, now: the root of React. */
export function mount(document: Document, node: ReactNode): Root {
  const container = document.createElement("div");
  container.hidden = true;
  document.body.append(container);
  const root = createRoot(container);
  flushSync(() => {
    root.render(<StrictMode>{node}</StrictMode>);
  });
  return root;
}

/** `commit` of `ReactPart` (src/shell.ts): React renders the state that changed in this event. */
export const commit = (): void => {
  flushSync(() => undefined);
};
