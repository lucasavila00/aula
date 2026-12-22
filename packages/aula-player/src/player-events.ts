// The events that the player sends to the host that shows it (ADR 43). The entry of the page gives
// the one handler (`PageLike.events`): the check of the version on a static host (site-version.ts),
// or a message to the page that shows the player in a frame (frame-host.ts). A page of `aula dev`
// has none. The other code of the player sends the events and does not know what the host does.

import type { Crash } from "aula-ui/crash";

/** Where the player is in the video: the video second, and whether the viewer wants playback. */
export interface Moment {
  seconds: number;
  plays: boolean;
}

/** What each event has: the id of the video of the page (null on a list), and the moment of the
 * video now (null when it is at its start and does not play). A handler that waits reads the
 * moment after its wait. */
interface PlayerPlace {
  video: string | null | undefined;
  moment: () => Moment | null | undefined;
}

/** An event of the player: another page is open, or the file at the URL `file` did not load. */
export type PlayerEvent = PlayerPlace & ({ kind: "page-opened" } | { kind: "file-missing"; file: string });

/** The handler of a host. It gives true when it puts another page in place of this one: the player
 * then shows no error. */
export type PlayerEventHandler = (event: PlayerEvent) => Promise<boolean>;

/** The events of a page. */
export interface PlayerEvents {
  /** Tells the host that another page is open. */
  opened(): void;
  /** Tells the host that the file at the URL `file` did not load. */
  missing(file: string): void;
  /** Shows the error `crash`. The host gets a file that did not load first. */
  crashed(crash: Crash): void;
}

/** The events of the page at `place`, for `handler`. `show` shows an error. An error that comes
 * while the handler works waits for its answer: it can come from the page that the host takes
 * away. */
export function playerEvents(
  handler: PlayerEventHandler | null | undefined,
  place: () => PlayerPlace,
  show: (crash: Crash) => void,
): PlayerEvents {
  let held: Crash[] | null | undefined = null;
  const send = async (event: { kind: "page-opened" } | { kind: "file-missing"; file: string }): Promise<void> => {
    if (handler == null || held != null) return;
    const crashes: Crash[] = [];
    held = crashes;
    const replaced = await handler({ ...place(), ...event });
    held = null;
    if (!replaced) for (const crash of crashes) show(crash);
  };
  return {
    opened: () => void send({ kind: "page-opened" }),
    missing: (file) => void send({ kind: "file-missing", file }),
    crashed: (crash) => {
      if (crash.missingFile != null) void send({ kind: "file-missing", file: crash.missingFile });
      if (held == null) show(crash);
      else held.push(crash);
    },
  };
}
