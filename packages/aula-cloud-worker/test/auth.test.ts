// Tokens shaped like those of Cloudflare Access for SaaS: `aud` is the redirect URI of the sign-in
// and `client_id` is the client. Keycloak, the issuer of the cloud tests, cannot make them, so this
// test signs them with a local key.

import { exportJWK, generateKeyPair, SignJWT } from "jose";
import { Capabilities } from "@beff/diy";
import { expect, test } from "vitest";

import { validToken } from "../src/auth.ts";
import type { FetchCapability } from "../src/capabilities.ts";
import type { Settings } from "../src/env.ts";

const { publicKey, privateKey } = await generateKeyPair("ES256");
const jwks = { keys: [{ ...(await exportJWK(publicKey)), alg: "ES256", kid: "key" }] };

// The discovery of the issuer, which the fake network answers.
const discovery = {
  issuer: "https://issuer.example.com",
  authorization_endpoint: "https://issuer.example.com/authorization",
  token_endpoint: "https://issuer.example.com/token",
  jwks_uri: `data:application/json,${encodeURIComponent(JSON.stringify(jwks))}`,
};

const config: Settings = {
  app: new URL("https://videos.example.com"),
  media: new URL("https://media.example.com"),
  issuer: "https://issuer.example.com",
  clientId: "aula-cloud",
  clientSecret: "client secret",
  maxBytes: 1000,
  language: "en",
  limits: {
    buildsPerPersonPerHour: 20,
    buildsAtOnce: 4,
    tokensPerPersonPerHour: 30,
    toolCallsPerPersonPerHour: 600,
  },
};

const capabilities = Capabilities.create<FetchCapability>({
  http: async (input) => {
    if (input !== `${config.issuer}/.well-known/openid-configuration`)
      throw new Error("the fake network has only the discovery");
    return Response.json(discovery);
  },
});

const token = (claims: Record<string, unknown>, audience: string): Promise<string> =>
  new SignJWT({ scope: ["openid"], email: "alice@example.com", ...claims })
    .setProtectedHeader({ alg: "ES256", kid: "key" })
    .setIssuer(config.issuer)
    .setSubject("alice")
    .setAudience(audience)
    .setIssuedAt()
    .setExpirationTime("1h")
    .sign(privateKey);

test("A token of Cloudflare Access (aud is the redirect URI, client_id is the client) is valid", async () => {
  expect(
    await validToken(capabilities, await token({ client_id: "aula-cloud" }, "http://localhost:53117/callback"), config),
  ).toBe(true);
  expect(
    await validToken(
      capabilities,
      await token({ client_id: "aula-cloud" }, "https://claude.ai/api/mcp/auth_callback"),
      config,
    ),
  ).toBe(true);
});

test("A token of another client with a foreign aud is refused", async () => {
  expect(
    await validToken(capabilities, await token({ client_id: "other-app" }, "http://localhost:53117/callback"), config),
  ).toBe(false);
  expect(await validToken(capabilities, await token({}, "http://localhost:53117/callback"), config)).toBe(false);
});
