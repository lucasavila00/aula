// The settings of an install (aula-cloud.jsonc) against the base config of the release: the
// routes, the vars and the rate limiting bindings that `aula-cloud wrangler` adds, and the errors
// of a missing or wrong field.

import { readFileSync } from "node:fs";

import { parse } from "jsonc-parser";
import { expect, test } from "vitest";

import { wranglerConfig } from "../../cli/config.ts";

const BASE = readFileSync(new URL("../../../aula-cloud/wrangler.base.jsonc", import.meta.url), "utf8");
const EXAMPLE = readFileSync(new URL("../../../aula-cloud/example/aula-cloud.jsonc", import.meta.url), "utf8");

const LIMITS = {
  buildsPerPersonPerHour: 20,
  buildsAtOnce: 4,
  tokensPerPersonPerHour: 30,
  toolCallsPerPersonPerHour: 600,
};

/** The settings of the example with `change` applied, as JSON. */
const settings = (change: Record<string, unknown>) => {
  const json: unknown = parse(EXAMPLE);
  return JSON.stringify({ ...Object(json), ...change });
};

/** The settings of the example with the fields of `change` changed in `limits`. */
const limits = (change: Record<string, unknown>) => settings({ limits: { ...LIMITS, ...change } });

test("the example gives the routes, the vars and the rate limits, and keeps the base config", () => {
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
    BUILDS_PER_PERSON_PER_HOUR: 20,
    BUILDS_AT_ONCE: 4,
    TOKENS_PER_PERSON_PER_HOUR: 30,
    TOOL_CALLS_PER_PERSON_PER_HOUR: 600,
  });
  expect(Reflect.get(Object(config), "ratelimits")).toEqual([
    { name: "TOKEN_LIMIT", namespace_id: "2132001", simple: { limit: 30, period: 60 } },
    { name: "TOOL_CALL_LIMIT", namespace_id: "2132002", simple: { limit: 600, period: 60 } },
  ]);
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

test("a config with no limits fails and names limits", () => {
  expect(() => wranglerConfig(BASE, settings({ limits: undefined }), false)).toThrow("limits");
});

test.each(Object.keys(LIMITS))("a limits field %s that is missing fails and names it", (field) => {
  expect(() => wranglerConfig(BASE, limits({ [field]: undefined }), false)).toThrow(field);
});

test.each(Object.keys(LIMITS))("a limits field %s that is zero fails and names it", (field) => {
  expect(() => wranglerConfig(BASE, limits({ [field]: 0 }), false)).toThrow(field);
});

test.each(Object.keys(LIMITS))("a limits field %s that is not a whole number fails and names it", (field) => {
  expect(() => wranglerConfig(BASE, limits({ [field]: 1.5 }), false)).toThrow(field);
  expect(() => wranglerConfig(BASE, limits({ [field]: "20" }), false)).toThrow(field);
});

test("one origin for the app and the media fails", () => {
  expect(() => wranglerConfig(BASE, settings({ media: "https://videos.example.com/media" }), false)).toThrow(
    "app and media must be two origins",
  );
});
