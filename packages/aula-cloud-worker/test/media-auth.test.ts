// The media origin's sign-in (media-auth.ts): the single-use grant in the frame URL, the cookie of
// one site, and the refusal of anything else.

import { expect, test } from "vitest";

import type { Settings } from "../src/env.ts";
import { authorizeMedia, type GrantStore, mediaRedirect, mediaUrl } from "../src/media-auth.ts";
import { signToken } from "../src/token.ts";
import { clockAt, NOW } from "./capabilities.ts";

const discovery = {
  issuer: "https://issuer.example.com",
  authorization_endpoint: "https://issuer.example.com/authorization",
  token_endpoint: "https://issuer.example.com/token",
  jwks_uri: "https://issuer.example.com/jwks",
};

const config: Settings = {
  app: new URL("https://videos.example.com"),
  media: new URL("https://media.example.com"),
  issuer: `data:application/json,${encodeURIComponent(JSON.stringify(discovery))}#`,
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

const SITE = "abcdefghijkl";
const OTHER = "zzzzzzzzzzzz";
const FUTURE = 4_000_000_000;

const capabilities = clockAt(() => NOW);

/** The grants in memory: each id, with the TTL that it was stored with. */
class FakeGrants implements GrantStore {
  readonly entries = new Map<string, { readonly value: string; readonly ttl: number | null | undefined }>();

  async put(
    key: string,
    value: string,
    options?: { readonly expirationTtl?: number | null | undefined } | null | undefined,
  ): Promise<void> {
    this.entries.set(key, { value, ttl: options?.expirationTtl });
  }

  async get(key: string): Promise<string | null | undefined> {
    return this.entries.get(key)?.value;
  }

  async delete(key: string): Promise<void> {
    this.entries.delete(key);
  }
}

/** The cookie value of the Set-Cookie header `setCookie`. */
const cookieValue = (setCookie: string | null | undefined): string =>
  /^aula-media=([^;]+)/.exec(setCookie ?? "")?.[1] ?? "";

test("mediaUrl: a signed-in user gets a grant, and the user survives in the cookie", async () => {
  const grants = new FakeGrants();
  const url = await mediaUrl(capabilities, grants, config, SITE, "two-columns/", "alice@example.com");
  const parsed = new URL(url);
  expect(parsed.pathname).toBe(`/s/${SITE}/two-columns/`);
  expect(parsed.searchParams.get("grant")).not.toBeNull();
  expect([...grants.entries.values()].map((entry) => entry.ttl)).toEqual([60]);
  const access = await authorizeMedia(capabilities, grants, new Request(parsed), parsed, config, SITE);
  expect("denied" in access).toBe(false);
  expect("user" in access ? access.user : null).toBe("alice@example.com");
  expect("redirect" in access ? access.redirect : null).toBe(`/s/${SITE}/two-columns/`);
  const setCookie = "setCookie" in access ? access.setCookie : null;
  const value = cookieValue(setCookie);
  expect(value).not.toBe("");
  expect(grants.entries.size).toBe(0);
  const nextUrl = new URL(`https://media.example.com/s/${SITE}/two-columns/`);
  const next = new Request(nextUrl, { headers: { Cookie: `aula-media=${value}` } });
  expect(await authorizeMedia(capabilities, grants, next, nextUrl, config, SITE)).toEqual({
    user: "alice@example.com",
    setCookie: null,
    redirect: null,
  });
});

test("authorizeMedia: a grant trades once, and the second request with it gets 403", async () => {
  const grants = new FakeGrants();
  const url = new URL(await mediaUrl(capabilities, grants, config, SITE, "two-columns/"));
  const first = await authorizeMedia(capabilities, grants, new Request(url), url, config, SITE);
  expect("denied" in first).toBe(false);
  expect(grants.entries.size).toBe(0);
  const second = await authorizeMedia(capabilities, grants, new Request(url), url, config, SITE);
  expect("denied" in second && second.denied.status).toBe(403);
});

test("mediaUrl: always adds a grant for the site", async () => {
  const grants = new FakeGrants();
  const url = await mediaUrl(capabilities, grants, config, SITE, "two-columns/");
  const parsed = new URL(url);
  expect(parsed.pathname).toBe(`/s/${SITE}/two-columns/`);
  expect(parsed.searchParams.get("grant")).not.toBeNull();
});

test("authorizeMedia: a request with no grant or cookie gets 403", async () => {
  const grants = new FakeGrants();
  const url = new URL(`https://media.example.com/s/${SITE}/two-columns/`);
  const access = await authorizeMedia(capabilities, grants, new Request(url), url, config, SITE);
  expect("denied" in access && access.denied.status).toBe(403);
});

test("authorizeMedia: a valid grant sets the site's cookie, trades for a redirect, and the cookie opens the site", async () => {
  const grants = new FakeGrants();
  const url = new URL(await mediaUrl(capabilities, grants, config, SITE, "two-columns/"));
  const access = await authorizeMedia(capabilities, grants, new Request(url), url, config, SITE);
  expect("setCookie" in access).toBe(true);
  expect("redirect" in access ? access.redirect : null).toBe(`/s/${SITE}/two-columns/`);
  const setCookie = "setCookie" in access ? access.setCookie : null;
  expect(setCookie).toMatch(
    new RegExp(`^aula-media=[^;]+; Path=/s/${SITE}/; Max-Age=\\d+; HttpOnly; SameSite=None; Secure; Partitioned$`),
  );
  const value = cookieValue(setCookie);
  expect(value).not.toBe("");

  const nextUrl = new URL(`https://media.example.com/s/${SITE}/two-columns/aula-bundle.json`);
  const next = new Request(nextUrl, { headers: { Cookie: `aula-media=${value}` } });
  const after = await authorizeMedia(capabilities, grants, next, nextUrl, config, SITE);
  expect(after).toEqual({ user: null, setCookie: null, redirect: null });

  const otherUrl = new URL(`https://media.example.com/s/${OTHER}/two-columns/`);
  const other = await authorizeMedia(capabilities, grants, next, otherUrl, config, OTHER);
  expect("denied" in other && other.denied.status).toBe(403);
});

test("authorizeMedia: the cookie is SameSite=None; Secure; Partitioned also on an http media origin", async () => {
  const grants = new FakeGrants();
  const httpConfig = { ...config, media: new URL("http://127.0.0.1:8787") };
  const url = new URL(await mediaUrl(capabilities, grants, httpConfig, SITE, "two-columns/"));
  const access = await authorizeMedia(capabilities, grants, new Request(url), url, httpConfig, SITE);
  const setCookie = "setCookie" in access ? access.setCookie : null;
  expect(setCookie).toMatch(
    new RegExp(`^aula-media=[^;]+; Path=/s/${SITE}/; Max-Age=\\d+; HttpOnly; SameSite=None; Secure; Partitioned$`),
  );
});

test("authorizeMedia: a grant of another site and a token of another kind are refused", async () => {
  const grants = new FakeGrants();
  const url = new URL(`https://media.example.com/s/${SITE}/two-columns/`);
  const tokens = [
    await signToken(config.clientSecret, { kind: "media-grant", site: OTHER, id: "a", exp: FUTURE }),
    await signToken(config.clientSecret, { kind: "media-grant", site: SITE, exp: FUTURE }),
    await signToken(config.clientSecret, { id: SITE, exp: FUTURE }),
  ];
  for (const token of tokens) {
    const withGrant = new URL(url);
    withGrant.searchParams.set("grant", token);
    const access = await authorizeMedia(capabilities, grants, new Request(withGrant), withGrant, config, SITE);
    expect("denied" in access && access.denied.status).toBe(403);
  }
});

test("authorizeMedia: a grant works for 60 s, and its cookie for one hour", async () => {
  let now = NOW;
  const clocked = clockAt(() => now);
  const grants = new FakeGrants();
  const late = new URL(await mediaUrl(clocked, grants, config, SITE, "two-columns/"));
  const url = new URL(await mediaUrl(clocked, grants, config, SITE, "two-columns/"));
  now += 59_000;
  const access = await authorizeMedia(clocked, grants, new Request(url), url, config, SITE);
  expect("denied" in access).toBe(false);
  now += 2_000;
  const expired = await authorizeMedia(clocked, grants, new Request(late), late, config, SITE);
  expect("denied" in expired && expired.denied.status).toBe(403);

  const value = cookieValue("setCookie" in access ? access.setCookie : null);
  const nextUrl = new URL(`https://media.example.com/s/${SITE}/two-columns/`);
  const next = new Request(nextUrl, { headers: { Cookie: `aula-media=${value}` } });
  now = NOW + 59_000 + 3_599_000;
  expect("denied" in (await authorizeMedia(clocked, grants, next, nextUrl, config, SITE))).toBe(false);
  now += 2_000;
  const ended = await authorizeMedia(clocked, grants, next, nextUrl, config, SITE);
  expect("denied" in ended && ended.denied.status).toBe(403);
});

test("mediaRedirect: the grant redirect is cross-origin so a page with COEP loads the frame", () => {
  const response = mediaRedirect(
    `/s/${SITE}/two-columns/`,
    "aula-media=token; Path=/s/abcdefghijkl/; SameSite=None; Secure; Partitioned",
  );
  expect(response.status).toBe(302);
  expect(response.headers.get("location")).toBe(`/s/${SITE}/two-columns/`);
  expect(response.headers.get("cross-origin-resource-policy")).toBe("cross-origin");
  expect(response.headers.get("set-cookie")).toContain("aula-media=token");
  const noCookie = mediaRedirect(`/s/${SITE}/two-columns/`, null);
  expect(noCookie.headers.get("set-cookie")).toBeNull();
});
