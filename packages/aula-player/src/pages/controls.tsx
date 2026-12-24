// The React part of the player lite (src/main-lite.ts), which plays one video: only the settings menu and the dialogs, in
// the player box. It has no router: the page stays at its one video.

import type { ReactPart, Shell } from "../shell.ts";
import type { DialogsShell } from "./dialogs.tsx";
import { commit, mount } from "./mount.tsx";
import { PlayerControls } from "./settings.tsx";

/** Shows the settings menu and the dialogs of `shell` in the player box of `document`, on the page of `video`. */
export function showControls(shell: Pick<Shell, DialogsShell>, document: Document, video: string): ReactPart {
  mount(document, <PlayerControls shell={shell} />);
  const router = {
    current: () => ({ video, view: "video" as const }),
    push: () => undefined,
    changed: () => undefined,
  };
  return { router, commit };
}
