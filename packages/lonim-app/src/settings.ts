// The app's settings. Each build chooses the defaults (src/main.ts, src/pages.ts); what the
// viewer saves on the settings page overrides them, kept in the browser (localStorage) and
// validated when read.

/** Who speaks the narration: Kokoro on WebGPU in this browser, or a narration server (the
 * `POST /speak` API of `lonim web`) at `url`. */
export type NarratorSetting = { kind: "webgpu" } | { kind: "server"; url: string };

export interface Settings {
  narrator: NarratorSetting;
}

/** Where the saved settings live (localStorage). */
export interface SettingsStorage {
  load(): string | null;
  save(text: string): void;
  clear(): void;
}

/** The settings: the saved ones when they are valid, else `defaults`. */
export function currentSettings(
  defaults: Settings,
  storage: SettingsStorage,
  validate: (value: unknown) => value is Settings,
): Settings {
  const text = storage.load();
  if (text === null) return defaults;
  try {
    const value: unknown = JSON.parse(text);
    return validate(value) ? value : defaults;
    // oxlint-disable-next-line lonim/no-catch -- saved settings that do not parse give the defaults
  } catch {
    return defaults;
  }
}

/** A short description of a narrator setting. */
export function describeNarrator(setting: NarratorSetting): string {
  return setting.kind === "webgpu" ? "Kokoro on WebGPU, in this browser" : `the narration server at ${setting.url}`;
}
