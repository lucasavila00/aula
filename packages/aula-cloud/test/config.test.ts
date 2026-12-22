// The settings of an install (aula-cloud.jsonc) against the base config of the release: the
// routes and the vars that `aula-cloud wrangler` adds, and the errors of a missing or wrong field.

import { readFileSync } from "node:fs";

import { parse } from "jsonc-parser";
import { expect, test } from "vitest";

import { wranglerConfig } from "../src/config.ts";

const BASE = readFileSync(new URL("../wrangler.base.jsonc", import.meta.url), "utf8");
const WORKFLOW = readFileSync(new URL("../example/.github/workflows/deploy.yml", import.meta.url), "utf8");
const EXAMPLE = readFileSync(new URL("../example/aula-cloud.jsonc", import.meta.url), "utf8");

/** The files of the web app, which Cloudflare serves with no run of the Worker. */
const ASSETS = {
  directory: "../node_modules/@beff/aula-cloud/dist/public",
  run_worker_first: ["/*", "!/app/*"],
};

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

test("the deploy script of the example makes the database that the config binds", () => {
  const databases: unknown = Reflect.get(Object(parse(wranglerConfig(BASE, EXAMPLE, false))), "d1_databases");
  expect(databases).toMatchObject([{ binding: "DB", database_name: "aula-cloud-db" }]);
  expect(WORKFLOW).toContain("npx wrangler d1 info aula-cloud-db || npx wrangler d1 create aula-cloud-db\n");
});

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
    CLOUD_VOICES: "cloud-aura2/pandora,cloud-gemini/kore",
    BUILDS_PER_PERSON_PER_HOUR: 20,
    BUILDS_AT_ONCE: 4,
    TOKENS_PER_PERSON_PER_HOUR: 30,
    TOOL_CALLS_PER_PERSON_PER_HOUR: 600,
  });
  expect(Reflect.get(Object(config), "ratelimits")).toBeUndefined();
  expect(Reflect.get(Object(config), "main")).toBe("../node_modules/@beff/aula-cloud/dist/worker.js");
  expect(Reflect.get(Object(config), "assets")).toEqual(ASSETS);
  expect(Reflect.get(Object(config), "observability")).toEqual({ enabled: true });
  expect(config).not.toHaveProperty("placement");
  expect(Reflect.get(Object(config), "ai")).toEqual({ binding: "AI" });
});

test("--dev binds AI to the entrypoint DevAI of the Worker", () => {
  const config: unknown = parse(wranglerConfig(BASE, EXAMPLE, true));
  expect(Reflect.get(Object(config), "ai")).toBeUndefined();
  expect(Reflect.get(Object(config), "services")).toEqual([
    { binding: "AI", service: "aula-cloud", entrypoint: "DevAI" },
  ]);
  expect(Reflect.get(Object(config), "assets")).toEqual(ASSETS);
});

test("traces: true turns on the traces", () => {
  const config: unknown = parse(wranglerConfig(BASE, settings({ traces: true }), false));
  expect(Reflect.get(Object(config), "observability")).toEqual({ enabled: true, traces: { enabled: true } });
});

test("placement gives the region of the Worker", () => {
  const config: unknown = parse(wranglerConfig(BASE, settings({ placement: "gcp:us-south1" }), false));
  expect(Reflect.get(Object(config), "placement")).toEqual({ region: "gcp:us-south1" });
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

test("the install can select one cloud voice for its language", () => {
  const narration = { providers: [{ id: "cloudflare", voices: ["cloud-aura2/pandora"] }] };
  const config: unknown = parse(wranglerConfig(BASE, settings({ narration }), false));
  expect(Reflect.get(Object(config), "vars")).toMatchObject({ CLOUD_VOICES: "cloud-aura2/pandora" });
});

const pandora = { id: "cloudflare", voices: ["cloud-aura2/pandora"] };
test.each([
  { providers: [], problem: "at least one cloud provider" },
  { providers: [{ id: "cloudflare", voices: [] }], problem: "at least one cloud voice" },
  { providers: [{ id: "unknown", voices: ["cloud-aura2/pandora"] }], problem: "providers" },
  { providers: [pandora, pandora], problem: "duplicate provider" },
  { providers: [{ id: "cloudflare", voices: ["aula/george"] }], problem: "unknown voice" },
  { providers: [{ id: "cloudflare", voices: ["cloud-aura2/aquila"] }], problem: "does not support en" },
  { providers: [{ id: "cloudflare", voices: ["cloud-gemini/kore", "cloud-gemini/kore"] }], problem: "duplicate voice" },
])("reject invalid speech settings: $problem", ({ providers, problem }) => {
  expect(() => wranglerConfig(BASE, settings({ narration: { providers } }), false)).toThrow(problem);
});

test("omitting narration keeps all supported voices for the install language", () => {
  const config: unknown = parse(wranglerConfig(BASE, settings({ narration: undefined }), false));
  expect(Reflect.get(Object(config), "vars")).not.toHaveProperty("CLOUD_VOICES");
  expect(Reflect.get(Object(config), "ai")).toEqual({ binding: "AI" });
});
