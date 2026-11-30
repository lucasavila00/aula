import { describe, expect, test } from "vitest";

import { Parsers } from "./parsers.ts";
import { currentSettings, type Settings, type SettingsStorage } from "./settings.ts";

const defaults: Settings = { narrator: { kind: "webgpu" } };
const storage = (text: string | null): SettingsStorage => ({
  load: () => text,
  save: () => undefined,
  clear: () => undefined,
});
const validate = (value: unknown): value is Settings => Parsers.Settings.validate(value);

describe("settings", () => {
  test("the saved settings override the build's defaults", () => {
    const saved = JSON.stringify({ narrator: { kind: "server", url: "http://127.0.0.1:8080" } });
    expect(currentSettings(defaults, storage(saved), validate)).toEqual({
      narrator: { kind: "server", url: "http://127.0.0.1:8080" },
    });
  });

  test("nothing saved, or something invalid, gives the defaults", () => {
    expect(currentSettings(defaults, storage(null), validate)).toBe(defaults);
    expect(currentSettings(defaults, storage("{"), validate)).toBe(defaults);
    expect(currentSettings(defaults, storage(JSON.stringify({ narrator: { kind: "server" } })), validate)).toBe(
      defaults,
    );
  });
});
