// Starts the page on its capabilities: the player, its controls, the animation frames and the
// list of videos. Both entry files (src/main.ts, src/pages.ts) call it.

import { createPlayer, type PlayerCapabilities } from "./player.ts";
import type { Page } from "./view.ts";

/** Starts the page; `frame` is `requestAnimationFrame`. Returns `list`, which lists the videos
 * (again). */
export function start(
  capabilities: PlayerCapabilities,
  page: Page,
  frame: (callback: () => void) => void,
): { list: () => Promise<void> } {
  const player = createPlayer(capabilities, page);
  page.wire(player, (level) => {
    capabilities.audio.volume(level);
  });
  const tick = (): void => {
    frame(tick);
    const moment = player.tick();
    if (moment) page.render(moment);
  };
  frame(tick);
  const list = async (): Promise<void> => {
    try {
      page.videos(await capabilities.files.videos(), (slug) => {
        player.choose(slug);
      });
    } catch (error) {
      page.fail(`The videos could not load: ${error instanceof Error ? error.message : String(error)}`);
    }
  };
  return { list };
}
