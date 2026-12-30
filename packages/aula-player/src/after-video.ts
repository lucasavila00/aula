// What comes after a video (`AfterVideo` of crates/aula-contract, the one rule): the list of a static site has it for each
// of its videos, and a page of aula-cloud sends it to the player in its frame (`aula-after` of frame-host.ts). The screen at
// the end of a video (pages/end-screen.tsx) shows it.

import type { AfterVideo, NextVideo } from "aula-contract";
import type { Listing } from "aula-engine";

import { shownAt } from "./library.ts";
import { type PageStart, videoOf } from "./page-start.ts";

/** What comes after a video, with what the page needs to show it. */
export type ShownAfter = AfterVideo<NextVideo>;

/** What comes after the video `localId` of the static site of `listing`, whose root is `root`. */
export function afterVideo(
  site: PageStart,
  listing: Listing,
  root: string,
  localId: string,
): ShownAfter | null | undefined {
  const shown = shownAt(listing, localId);
  const after = shown?.kind === "video" ? shown.video.after : null;
  if (after == null || after.type === "end") return after;
  const player = videoOf(site, after.next);
  const link = new URL(`${player.localId}/`, root).href;
  return { ...after, next: { title: player.title, link, files: site.files, player } };
}
