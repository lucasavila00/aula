// The level of a request, and sign out at an issuer with no end_session_endpoint (Cloudflare
// Access for SaaS): Keycloak, the issuer of the cloud tests, always has one, so this test gives the
// discovery itself.

import { Capabilities } from "@beff/diy";
import { expect, test } from "vitest";

import type { FetchCapability } from "../src/capabilities.ts";
import { levelOf, logout, signedOut } from "../src/session.ts";
import { bindingsOf } from "./capabilities.ts";

// The discovery of the issuer, which the fake network answers.
const discovery = {
  issuer: "https://issuer.example.com",
  authorization_endpoint: "https://issuer.example.com/authorization",
  token_endpoint: "https://issuer.example.com/token",
  jwks_uri: "https://issuer.example.com/jwks",
};

const ISSUER = "https://issuer.example.com";

const capabilities = {
  ...Capabilities.create<FetchCapability>({
    http: async (input) => {
      if (input !== `${ISSUER}/.well-known/openid-configuration`)
        throw new Error("the fake network has only the discovery");
      return Response.json(discovery);
    },
  }),
  ...bindingsOf({}),
};

test("Sign out at an issuer with no sign-out ends the session and goes to /signed-out", async () => {
  const answer = await logout(capabilities, new Request("https://videos.example.com/logout", { method: "POST" }));
  expect(answer.status).toBe(302);
  expect(answer.headers.get("Location")).toBe("/signed-out");
  expect(answer.headers.get("Set-Cookie")).toMatch(/^aula-session=; Path=\/; Max-Age=0;/);

  const page = signedOut(capabilities);
  expect(page.status).toBe(200);
  expect(await page.text()).toContain("You signed out of aula-cloud");
});

test("levelOf: a request with no session gives no level, so the app sends the browser to /login", async () => {
  const request = new Request("https://videos.example.com/");
  expect(await levelOf(capabilities, request)).toBeNull();
  expect(await levelOf(capabilities, null)).toBeNull();
});
