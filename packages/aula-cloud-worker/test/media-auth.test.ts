// The media origin's sign-in (media-auth.ts): the single-use grant in the frame URL, the cookie of
// one site, and the refusal of anything else.

import { expect, test } from "vitest";

import { authorizeMedia, mediaRedirect, mediaUrl } from "../src/media-auth.ts";
import { signToken } from "../src/token.ts";
import { bindingsOf, clockAt, NOW } from "./capabilities.ts";

const SITE = "abcdefghijkl";
const OTHER = "zzzzzzzzzzzz";
const FUTURE = 4_000_000_000;
const MEDIA = "https://media.example.com";

const capabilities = (kv: FakeGrants, media: string) => ({
  ...clockAt(() => NOW),
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- a fake KV with the calls that a media grant uses
  ...bindingsOf({ OAUTH_KV: kv as unknown as KVNamespace, MEDIA_URL: media }),
});

/** The grants in memory: each id, with the TTL that it was stored with. */
class FakeGrants {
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
  const url = await mediaUrl(capabilities(grants, MEDIA), SITE, "two-columns/", "alice@example.com");
  const parsed = new URL(url);
  expect(parsed.pathname).toBe(`/s/${SITE}/two-columns/`);
  expect(parsed.searchParams.get("grant")).not.toBeNull();
  expect([...grants.entries.values()].map((entry) => entry.ttl)).toEqual([60]);
  const access = await authorizeMedia(capabilities(grants, MEDIA), new Request(parsed), parsed, SITE);
  expect("denied" in access).toBe(false);
  expect("user" in access ? access.user : null).toBe("alice@example.com");
  expect("redirect" in access ? access.redirect : null).toBe(`/s/${SITE}/two-columns/`);
  const setCookie = "setCookie" in access ? access.setCookie : null;
  const value = cookieValue(setCookie);
  expect(value).not.toBe("");
  expect(grants.entries.size).toBe(0);
  const nextUrl = new URL(`https://media.example.com/s/${SITE}/two-columns/`);
  const next = new Request(nextUrl, { headers: { Cookie: `aula-media=${value}` } });
  expect(await authorizeMedia(capabilities(grants, MEDIA), next, nextUrl, SITE)).toEqual({
    user: "alice@example.com",
    setCookie: null,
    redirect: null,
  });
});

test("authorizeMedia: a grant trades once, and the second request with it gets 403", async () => {
  const grants = new FakeGrants();
  const url = new URL(await mediaUrl(capabilities(grants, MEDIA), SITE, "two-columns/"));
  const first = await authorizeMedia(capabilities(grants, MEDIA), new Request(url), url, SITE);
  expect("denied" in first).toBe(false);
  expect(grants.entries.size).toBe(0);
  const second = await authorizeMedia(capabilities(grants, MEDIA), new Request(url), url, SITE);
  expect("denied" in second && second.denied.status).toBe(403);
});

test("mediaUrl: always adds a grant for the site", async () => {
  const grants = new FakeGrants();
  const url = await mediaUrl(capabilities(grants, MEDIA), SITE, "two-columns/");
  const parsed = new URL(url);
  expect(parsed.pathname).toBe(`/s/${SITE}/two-columns/`);
  expect(parsed.searchParams.get("grant")).not.toBeNull();
});

test("authorizeMedia: a request with no grant or cookie gets 403", async () => {
  const grants = new FakeGrants();
  const url = new URL(`https://media.example.com/s/${SITE}/two-columns/`);
  const access = await authorizeMedia(capabilities(grants, MEDIA), new Request(url), url, SITE);
  expect("denied" in access && access.denied.status).toBe(403);
});

test("authorizeMedia: a valid grant sets the site's cookie, trades for a redirect, and the cookie opens the site", async () => {
  const grants = new FakeGrants();
  const url = new URL(await mediaUrl(capabilities(grants, MEDIA), SITE, "two-columns/"));
  const access = await authorizeMedia(capabilities(grants, MEDIA), new Request(url), url, SITE);
  expect("setCookie" in access).toBe(true);
  expect("redirect" in access ? access.redirect : null).toBe(`/s/${SITE}/two-columns/`);
  const setCookie = "setCookie" in access ? access.setCookie : null;
  expect(setCookie).toMatch(
    new RegExp(`^aula-media=[^;]+; Path=/s/${SITE}/; Max-Age=\\d+; HttpOnly; SameSite=None; Secure; Partitioned$`),
  );
  const value = cookieValue(setCookie);
  expect(value).not.toBe("");

  const nextUrl = new URL(`https://media.example.com/s/${SITE}/two-columns/aula-bundle-0a1b2c3d.json`);
  const next = new Request(nextUrl, { headers: { Cookie: `aula-media=${value}` } });
  const after = await authorizeMedia(capabilities(grants, MEDIA), next, nextUrl, SITE);
  expect(after).toEqual({ user: null, setCookie: null, redirect: null });

  const otherUrl = new URL(`https://media.example.com/s/${OTHER}/two-columns/`);
  const other = await authorizeMedia(capabilities(grants, MEDIA), next, otherUrl, OTHER);
  expect("denied" in other && other.denied.status).toBe(403);
});

test("authorizeMedia: the cookie is SameSite=None; Secure; Partitioned also on an http media origin", async () => {
  const grants = new FakeGrants();
  const url = new URL(await mediaUrl(capabilities(grants, "http://127.0.0.1:8787"), SITE, "two-columns/"));
  const access = await authorizeMedia(capabilities(grants, "http://127.0.0.1:8787"), new Request(url), url, SITE);
  const setCookie = "setCookie" in access ? access.setCookie : null;
  expect(setCookie).toMatch(
    new RegExp(`^aula-media=[^;]+; Path=/s/${SITE}/; Max-Age=\\d+; HttpOnly; SameSite=None; Secure; Partitioned$`),
  );
});

test("authorizeMedia: a grant of another site and a token of another kind are refused", async () => {
  const grants = new FakeGrants();
  const url = new URL(`https://media.example.com/s/${SITE}/two-columns/`);
  const tokens = [
    await signToken("client secret", { kind: "media-grant", site: OTHER, id: "a", exp: FUTURE }),
    await signToken("client secret", { kind: "media-grant", site: SITE, exp: FUTURE }),
    await signToken("client secret", { id: SITE, exp: FUTURE }),
  ];
  for (const token of tokens) {
    const withGrant = new URL(url);
    withGrant.searchParams.set("grant", token);
    const access = await authorizeMedia(capabilities(grants, MEDIA), new Request(withGrant), withGrant, SITE);
    expect("denied" in access && access.denied.status).toBe(403);
  }
});

test("authorizeMedia: a grant works for 60 s, and its cookie for one hour", async () => {
  let now = NOW;
  const clocked = (kv: FakeGrants) => ({
    ...clockAt(() => now),
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- a fake KV with the calls that a media grant uses
    ...bindingsOf({ OAUTH_KV: kv as unknown as KVNamespace }),
  });
  const grants = new FakeGrants();
  const late = new URL(await mediaUrl(clocked(grants), SITE, "two-columns/"));
  const url = new URL(await mediaUrl(clocked(grants), SITE, "two-columns/"));
  now += 59_000;
  const access = await authorizeMedia(clocked(grants), new Request(url), url, SITE);
  expect("denied" in access).toBe(false);
  now += 2_000;
  const expired = await authorizeMedia(clocked(grants), new Request(late), late, SITE);
  expect("denied" in expired && expired.denied.status).toBe(403);

  const value = cookieValue("setCookie" in access ? access.setCookie : null);
  const nextUrl = new URL(`https://media.example.com/s/${SITE}/two-columns/`);
  const next = new Request(nextUrl, { headers: { Cookie: `aula-media=${value}` } });
  now = NOW + 59_000 + 3_599_000;
  expect("denied" in (await authorizeMedia(clocked(grants), next, nextUrl, SITE))).toBe(false);
  now += 2_000;
  const ended = await authorizeMedia(clocked(grants), next, nextUrl, SITE);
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
