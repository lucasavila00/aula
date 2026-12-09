// The browser, behind one interface (#1049): the UI loop (ui.ts) does each effect of the state
// (state.ts) only through a `UiEdge`. Tests give a plain fake.

import type { SettingStore } from "../settings.ts";

export interface UiEdge {
  /** The store of the kept settings: the page's `localStorage`. */
  settings: SettingStore;
}

/** The edge of the page: `settings` is its `localStorage`. */
export function browserEdge(settings: SettingStore): UiEdge {
  return { settings };
}
