// The part of a page that loads the page again and again.
import { usePoll } from "@inertiajs/react";

/** The time between two loads of a page: while a build runs, and while an open draft can get a new revision. */
const EVERY_MS = { building: 2000, draft: 10_000 } as const;

/** Loads the page again and again. It goes away when the page can get nothing new. A reload that fails in the
 * server or in the network changes nothing on the page: the next one comes. */
export function ReloadPage({
  onReloaded,
  only,
  every,
}: {
  /** The page has its new data. It runs one more time after the end of the build. */
  readonly onReloaded?: (() => void) | null | undefined;
  /** The props that it loads again. Null: all. It never changes: give the part a new `key`. */
  readonly only?: string[] | null | undefined;
  /** What the page waits for. It never changes, as `only`. */
  readonly every: keyof typeof EVERY_MS;
}) {
  usePoll(
    EVERY_MS[every],
    {
      ...(only == null ? {} : { only }),
      onHttpException: ({ status }) => status < 500,
      onNetworkError: () => false,
      onSuccess: () => onReloaded?.(),
    },
    { autoStart: true },
  );
  return null;
}
