// The values of the views of the page that live as long as the page, each a function of the bag
// kept in its `runStorage`: what the side column shows here, the stills of the articles and the
// thumbnails of the lists (stills.ts), and the slides of the videos (slides.ts).

import { createStore, type Store } from "@tanstack/store";

import type { Capabilities } from "@beff/diy";
import { once, type RunStorageCapability } from "aula-engine";

import { SIDE_START, type SideState } from "./shell.ts";

/** What the side column shows: the player island (view.ts) writes it, and React reads it. */
export const getSideMemoized = (capabilities: Capabilities<RunStorageCapability>): Store<SideState> =>
  once(capabilities, "side", () => createStore<SideState>(SIDE_START));
