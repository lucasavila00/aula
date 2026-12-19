// The media origin's sign-in on a private install, and its open files on a public install
// (media-auth.ts): the single-use grant in the frame URL, the cookie of one site, and the refusal
// of anything else.

import { expect, test } from "vitest";

import type { Settings } from "../src/env.ts";
import { authorizeMedia, type GrantStore, mediaUrl } from "../src/media-auth.ts";
import { signToken } from "../src/token.ts";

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
  visibility: "private",
};

const SITE = "abcdefghijkl";
const OTHER = "zzzzzzzzzzzz";
const FUTURE = 4_000_000_000;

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

test("mediaUrl: a public install opens a site with no grant", async () => {
  const grants = new FakeGrants();
  const url = await mediaUrl(grants, { ...config, visibility: "public" }, SITE, "two-columns/");
  expect(url).toBe("https://media.example.com/s/abcdefghijkl/two-columns/");
  expect(grants.entries.size).toBe(0);
});

test("mediaUrl: a signed-in user gets a grant on a public install, and the user survives in the cookie", async () => {
  const grants = new FakeGrants();
  const publicConfig = { ...config, visibility: "public" as const };
  const url = await mediaUrl(grants, publicConfig, SITE, "two-columns/", "alice@example.com");
  const parsed = new URL(url);
  expect(parsed.pathname).toBe(`/s/${SITE}/two-columns/`);
  expect(parsed.searchParams.get("grant")).not.toBeNull();
  expect([...grants.entries.values()].map((entry) => entry.ttl)).toEqual([60]);
  const access = await authorizeMedia(grants, new Request(parsed), parsed, publicConfig, SITE);
  expect("denied" in access).toBe(false);
  expect("user" in access ? access.user : null).toBe("alice@example.com");
  expect("redirect" in access ? access.redirect : null).toBe(`/s/${SITE}/two-columns/`);
  const setCookie = "setCookie" in access ? access.setCookie : null;
  const value = cookieValue(setCookie);
  expect(value).not.toBe("");
  expect(grants.entries.size).toBe(0);
  const nextUrl = new URL(`https://media.example.com/s/${SITE}/two-columns/`);
  const next = new Request(nextUrl, { headers: { Cookie: `aula-media=${value}` } });
  expect(await authorizeMedia(grants, next, nextUrl, publicConfig, SITE)).toEqual({
    user: "alice@example.com",
    setCookie: null,
    redirect: null,
  });
});

test("authorizeMedia: a grant trades once, and the second request with it gets 403", async () => {
  const grants = new FakeGrants();
  const url = new URL(await mediaUrl(grants, config, SITE, "two-columns/"));
  const first = await authorizeMedia(grants, new Request(url), url, config, SITE);
  expect("denied" in first).toBe(false);
  expect(grants.entries.size).toBe(0);
  const second = await authorizeMedia(grants, new Request(url), url, config, SITE);
  expect("denied" in second && second.denied.status).toBe(403);
  // On a public install too, a grant that was used is refused, not read as an anonymous reader.
  const publicConfig = { ...config, visibility: "public" as const };
  const used = await authorizeMedia(grants, new Request(url), url, publicConfig, SITE);
  expect("denied" in used && used.denied.status).toBe(403);
});

test("authorizeMedia: a public request with no grant is a reader with no user", async () => {
  const grants = new FakeGrants();
  const publicConfig = { ...config, visibility: "public" as const };
  const url = new URL(`https://media.example.com/s/${SITE}/two-columns/`);
  expect(await authorizeMedia(grants, new Request(url), url, publicConfig, SITE)).toEqual({
    user: null,
    setCookie: null,
    redirect: null,
  });
});

test("mediaUrl: a private install adds a grant for the site", async () => {
  const grants = new FakeGrants();
  const url = await mediaUrl(grants, config, SITE, "two-columns/");
  const parsed = new URL(url);
  expect(parsed.pathname).toBe(`/s/${SITE}/two-columns/`);
  expect(parsed.searchParams.get("grant")).not.toBeNull();
});

test("authorizeMedia: a private request with no grant or cookie gets 403", async () => {
  const grants = new FakeGrants();
  const url = new URL(`https://media.example.com/s/${SITE}/two-columns/`);
  const access = await authorizeMedia(grants, new Request(url), url, config, SITE);
  expect("denied" in access && access.denied.status).toBe(403);
});

test("authorizeMedia: a valid grant sets the site's cookie, trades for a redirect, and the cookie opens the site", async () => {
  const grants = new FakeGrants();
  const url = new URL(await mediaUrl(grants, config, SITE, "two-columns/"));
  const access = await authorizeMedia(grants, new Request(url), url, config, SITE);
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
  const after = await authorizeMedia(grants, next, nextUrl, config, SITE);
  expect(after).toEqual({ user: null, setCookie: null, redirect: null });

  const otherUrl = new URL(`https://media.example.com/s/${OTHER}/two-columns/`);
  const other = await authorizeMedia(grants, next, otherUrl, config, OTHER);
  expect("denied" in other && other.denied.status).toBe(403);
});

test("authorizeMedia: the cookie is SameSite=None; Secure; Partitioned also on an http media origin", async () => {
  const grants = new FakeGrants();
  const httpConfig = { ...config, media: new URL("http://127.0.0.1:8787") };
  const url = new URL(await mediaUrl(grants, httpConfig, SITE, "two-columns/"));
  const access = await authorizeMedia(grants, new Request(url), url, httpConfig, SITE);
  const setCookie = "setCookie" in access ? access.setCookie : null;
  expect(setCookie).toMatch(
    new RegExp(`^aula-media=[^;]+; Path=/s/${SITE}/; Max-Age=\\d+; HttpOnly; SameSite=None; Secure; Partitioned$`),
  );
});

test("authorizeMedia: a grant of another site, an expired grant, and a token of another kind are refused", async () => {
  const grants = new FakeGrants();
  const url = new URL(`https://media.example.com/s/${SITE}/two-columns/`);
  const tokens = [
    await signToken(config.clientSecret, { kind: "media-grant", site: OTHER, id: "a", exp: FUTURE }),
    await signToken(config.clientSecret, { kind: "media-grant", site: SITE, id: "b", exp: 1 }),
    await signToken(config.clientSecret, { kind: "media-grant", site: SITE, exp: FUTURE }),
    await signToken(config.clientSecret, { id: SITE, exp: FUTURE }),
  ];
  for (const token of tokens) {
    const withGrant = new URL(url);
    withGrant.searchParams.set("grant", token);
    const access = await authorizeMedia(grants, new Request(withGrant), withGrant, config, SITE);
    expect("denied" in access && access.denied.status).toBe(403);
  }
});
