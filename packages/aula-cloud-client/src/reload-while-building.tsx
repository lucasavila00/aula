// The part of a page that loads the page again while a build runs.
import { usePoll } from "@inertiajs/react";

/** How often a page with a running build reloads its data. */
const RELOAD_WHILE_BUILDING_MS = 2000;

/** Loads the page again and again. It goes away when the page says that the build ended. */
export function ReloadWhileBuilding({
  onReloaded,
}: {
  /** The page has its new data. It runs one more time after the end of the build. */
  readonly onReloaded?: (() => void) | null | undefined;
}) {
  usePoll(RELOAD_WHILE_BUILDING_MS, { onFinish: () => onReloaded?.() }, { autoStart: true });
  return null;
}
