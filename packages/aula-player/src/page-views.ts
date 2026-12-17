// The values of the views of the page that live as long as the page, each a function of the bag
// kept in its `runStorage`: what the side column shows, the stills of the articles and the
// thumbnails of the lists, and the slides of the videos.

import { createStore, type Store } from "@tanstack/store";

import type { Capabilities } from "@beff/diy";
import { once, type RunStorageCapability } from "aula-engine";
import type { ClockCapability, HttpCapability, LogCapability } from "aula-engine/capability";

import { getBuildClientMemoized } from "./build/page-build.ts";
import type {
  DocumentCapability,
  FilesCapability,
  PageAssetsCapability,
  PageCapability,
  PageNarratorCapability,
  SettingsCapability,
  ThreadCapability,
} from "./capabilities.ts";
import { paintSlide, paintStills, paintThumbnail } from "./render/client.ts";
import { SIDE_START, type SideState } from "./shell.ts";
import { type Slides, videoSlides } from "./slides.ts";
import { getSplashMemoized } from "./splash/splash.ts";
import { articleStills, type Stills } from "./stills.ts";

/** What the views use: the build of the videos and the render worker. */
type ViewCapabilities = Capabilities<
  | ClockCapability
  | DocumentCapability
  | FilesCapability
  | HttpCapability
  | LogCapability
  | PageAssetsCapability
  | PageCapability
  | PageNarratorCapability
  | RunStorageCapability
  | SettingsCapability
  | ThreadCapability
>;

/** What the side column shows: the player island (view.ts) writes it, and React reads it. */
export const getSideMemoized = (capabilities: Capabilities<RunStorageCapability>): Store<SideState> =>
  once(capabilities, "side", () => createStore<SideState>(SIDE_START));

/** The stills of the articles (#1265): the build draws them, and the render task paints them. */
export function getStillsMemoized(capabilities: ViewCapabilities): Stills {
  return once(capabilities, "stills", () =>
    articleStills({
      ask: (name, chapter) => getBuildClientMemoized(capabilities).stills(name, chapter),
      // The thumbnail of a video comes from the entry file of the bundle (ADR 16): no chapter loads.
      thumbnail: (name) => getBuildClientMemoized(capabilities).thumbnail(name),
      paint: (scene, frames) => paintStills(capabilities, scene, frames),
      paintThumbnail: (scene) => paintThumbnail(capabilities, scene),
      url: (blob) => capabilities.page.blobUrl(blob),
      drop: (url) => {
        capabilities.page.dropUrl(url);
      },
    }),
  );
}

/** The slides of the videos (#1262): the build draws a chapter's slides on demand, and the render
 * task paints the current slide live. The slide show follows the URL and the keys. A slide that
 * settled ends the splash. */
export function getSlidesMemoized(capabilities: ViewCapabilities): Slides {
  return once(capabilities, "slides", () =>
    videoSlides({
      ask: (name, chapter, key) => getBuildClientMemoized(capabilities).slides(name, chapter, key),
      paint: (message) => paintSlide(capabilities, message),
      frame: () =>
        new Promise((resolve) => {
          capabilities.page.frame(resolve);
        }),
      side: getSideMemoized(capabilities),
      settled: () => {
        getSplashMemoized(capabilities).end();
      },
    }),
  );
}
