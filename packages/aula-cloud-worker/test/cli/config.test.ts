// The settings of an install (aula-cloud.jsonc) against the base config of the release: the
// routes and the vars that `aula-cloud wrangler` adds, and the errors of a missing or wrong field.

import { readFileSync } from "node:fs";

import { parse } from "jsonc-parser";
import { expect, test } from "vitest";

import { wranglerConfig } from "../../cli/config.ts";

const BASE = readFileSync(new URL("../../../aula-cloud/wrangler.base.jsonc", import.meta.url), "utf8");
const EXAMPLE = readFileSync(new URL("../../../aula-cloud/example/aula-cloud.jsonc", import.meta.url), "utf8");

/** The settings of the example with `change` applied, as JSON. */
const settings = (change: Record<string, unknown>) => {
  const json: unknown = parse(EXAMPLE);
  return JSON.stringify({ ...Object(json), ...change });
};

test("the example gives the routes and the vars, and keeps the base config", () => {
  const config: unknown = parse(wranglerConfig(BASE, EXAMPLE, false));
  expect(Reflect.get(Object(config), "routes")).toEqual([
    { pattern: "videos.example.com", custom_domain: true },
    { pattern: "media.example.com", custom_domain: true },
  ]);
  expect(Reflect.get(Object(config), "vars")).toEqual({
    APP_URL: "https://videos.example.com",
    MEDIA_URL: "https://media.example.com",
    OIDC_ISSUER: "https://keycloak.example.com/realms/videos",
    OIDC_CLIENT_ID: "aula-cloud",
    AULA_LANGUAGE: "en",
  });
  expect(Reflect.get(Object(config), "main")).toBe("../node_modules/@beff/aula-cloud/dist/worker.js");
  expect(Reflect.get(Object(config), "observability")).toEqual({ enabled: true });
  expect(Reflect.get(Object(config), "ai")).toEqual({ binding: "AI" });
});

test("--dev binds AI to the entrypoint DevAI of the Worker", () => {
  const config: unknown = parse(wranglerConfig(BASE, EXAMPLE, true));
  expect(Reflect.get(Object(config), "ai")).toBeUndefined();
  expect(Reflect.get(Object(config), "services")).toEqual([
    { binding: "AI", service: "aula-cloud", entrypoint: "DevAI" },
  ]);
});

test("traces: true turns on the traces", () => {
  const config: unknown = parse(wranglerConfig(BASE, settings({ traces: true }), false));
  expect(Reflect.get(Object(config), "observability")).toEqual({ enabled: true, traces: { enabled: true } });
});

test.each([
  ["a missing field", { clientId: undefined }, "clientId"],
  ["a wrong language", { language: "fr" }, "language"],
  ["a URL that is not one", { media: "media.example.com" }, "media"],
  ["an unknown field", { visibilty: "public" }, "visibilty"],
  ["the visibility field", { visibility: "public" }, "visibility"],
])("%s fails with its name", (_name, change, field) => {
  expect(() => wranglerConfig(BASE, settings(change), false)).toThrow(field);
});

test("one origin for the app and the media fails", () => {
  expect(() => wranglerConfig(BASE, settings({ media: "https://videos.example.com/media" }), false)).toThrow(
    "app and media must be two origins",
  );
});
