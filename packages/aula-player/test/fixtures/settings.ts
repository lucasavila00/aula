// The kept settings and the video of the tests of the UI: a store in memory, what the app gives the
// page, and a video that starts with Maeve.
import type { Offered } from "../../src/page-start.ts";
import type { SettingStore, VideoTheme } from "../../src/settings.ts";
import type { Outside } from "../../src/ui/edge.ts";
import { spokenBy, voices } from "./voices.ts";

/** A store in memory, as `localStorage`. */
export const memory = (): SettingStore & { entries: Map<string, string> } => {
  const entries = new Map<string, string>();
  return {
    entries,
    getItem: (key) => {
      const value = entries.get(key);
      return value == null ? null : value;
    },
    setItem: (key, value) => {
      entries.set(key, value);
    },
    removeItem: (key) => {
      entries.delete(key);
    },
  };
};

/** What the app gives the page, as plain fakes on the store `settings`: `calls` has the calls of the
 * voice, the speed and the mix. */
export const fakeOutside = (settings: SettingStore): { outside: Outside; calls: string[] } => {
  const calls: string[] = [];
  const outside: Outside = {
    settings,
    expect: (voice) => {
      calls.push(`expect ${voice}`);
    },
    useVoice: (voice) => {
      calls.push(`use ${voice}`);
    },
    useSpeed: (speed) => {
      calls.push(`speed ${String(speed)}`);
    },
    useMix: (mix) => {
      calls.push(`mix ${JSON.stringify(mix)}`);
    },
  };
  return { outside, calls };
};

/** The voices of a video that starts with Maeve. */
export const MAEVE: Offered = { initial: "acme/maeve", voices: voices(spokenBy("en")) };

/** The fields of the theme of a video with the default captions. */
export const THEME: VideoTheme = {
  captions: { on: true, size: "medium", colors: "white-on-dark" },
};
