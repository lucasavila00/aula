// The web app asks the Worker if it has a new version (ADR 43). A chunk of the web app that is
// missing (missing-chunks.ts) and a message of the player (player-messages.ts) both use `versionCheck`.

import type { RouterOptions } from "aula-inertia/react";

/** Asks for a new version. The page loads in full when there is one, else `stays` runs. `seconds`:
 * the page that loads starts its video there. */
export type AskVersion = (stays: () => void, seconds?: number | null | undefined) => void;

/** The question: an Inertia visit to the URL of the page, `url`. The Worker answers a visit of
 * another version with 409, and Inertia then loads the URL in full. Else the answer changes nothing
 * on the page: it is a partial reload with none of the props, because a new URL of the frame of a
 * video would load the player again.
 * One question runs at a time. */
export function versionCheck(visit: (url: string, options: RouterOptions) => void, url: () => string): AskVersion {
  let waiting: (() => void)[] | null | undefined = null;
  return (stays, seconds) => {
    if (waiting != null) {
      waiting.push(stays);
      return;
    }
    const callers = [stays];
    waiting = callers;
    const end = (): void => {
      waiting = null;
      for (const caller of callers.splice(0)) caller();
    };
    const failed = (): false => {
      end();
      return false;
    };
    const at = new URL(url());
    // The start of a video in its link is a whole number of seconds.
    if (seconds != null) at.searchParams.set("t", String(Math.floor(seconds)));
    visit(at.href, {
      // It does not stop a visit of the person.
      async: true,
      only: ["errors"],
      preserveState: true,
      preserveScroll: true,
      preserveUrl: true,
      onSuccess: end,
      onCancel: end,
      onHttpException: failed,
      onNetworkError: failed,
    });
  };
}
