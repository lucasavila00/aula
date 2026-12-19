// The media origin's sign-in on a private install, and its open files on a public install
// (media-auth.ts): the grant in the link, the cookie of one site, and the refusal of anything
// else.

import { expect, test } from "vitest";

import type { Settings } from "../src/env.ts";
import { authorizeMedia, mediaUrl } from "../src/media-auth.ts";
import { signToken } from "../src/token.ts";
import { uploadClaims } from "../src/upload.ts";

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
  secret: "secret",
  maxBytes: 1000,
  language: "en",
  visibility: "private",
};

const SITE = "abcdefghijkl";
const OTHER = "zzzzzzzzzzzz";
const FUTURE = 4_000_000_000;

test("mediaUrl: a public install opens a site with no grant", async () => {
  const url = await mediaUrl({ ...config, visibility: "public" }, SITE, "two-columns/");
  expect(url).toBe("https://media.example.com/s/abcdefghijkl/two-columns/");
});

test("mediaUrl: a signed-in user gets a grant on a public install, and the user survives in the cookie", async () => {
  const publicConfig = { ...config, visibility: "public" as const };
  const url = await mediaUrl(publicConfig, SITE, "two-columns/", "alice@example.com");
  const parsed = new URL(url);
  expect(parsed.pathname).toBe(`/s/${SITE}/two-columns/`);
  expect(parsed.searchParams.get("grant")).not.toBeNull();
  const access = await authorizeMedia(new Request(parsed), parsed, publicConfig, SITE);
  expect("denied" in access).toBe(false);
  expect("user" in access ? access.user : null).toBe("alice@example.com");
  const setCookie = "setCookie" in access ? access.setCookie : null;
  const value = /^aula-media=([^;]+)/.exec(setCookie ?? "")?.[1] ?? "";
  expect(value).not.toBe("");
  const nextUrl = new URL(`https://media.example.com/s/${SITE}/two-columns/`);
  const next = new Request(nextUrl, { headers: { Cookie: `aula-media=${value}` } });
  expect(await authorizeMedia(next, nextUrl, publicConfig, SITE)).toEqual({
    user: "alice@example.com",
    setCookie: null,
  });
});

test("authorizeMedia: a public request with no grant is a reader with no user", async () => {
  const publicConfig = { ...config, visibility: "public" as const };
  const url = new URL(`https://media.example.com/s/${SITE}/two-columns/`);
  expect(await authorizeMedia(new Request(url), url, publicConfig, SITE)).toEqual({
    user: null,
    setCookie: null,
  });
});

test("mediaUrl: a private install adds a grant for the site", async () => {
  const url = await mediaUrl(config, SITE, "two-columns/");
  const parsed = new URL(url);
  expect(parsed.pathname).toBe(`/s/${SITE}/two-columns/`);
  expect(parsed.searchParams.get("grant")).not.toBeNull();
});

test("authorizeMedia: a private request with no grant or cookie gets 403", async () => {
  const url = new URL(`https://media.example.com/s/${SITE}/two-columns/`);
  const access = await authorizeMedia(new Request(url), url, config, SITE);
  expect("denied" in access && access.denied.status).toBe(403);
});

test("authorizeMedia: a valid grant sets the site's cookie, and the cookie opens the site", async () => {
  const url = new URL(await mediaUrl(config, SITE, "two-columns/"));
  const access = await authorizeMedia(new Request(url), url, config, SITE);
  expect("setCookie" in access).toBe(true);
  const setCookie = "setCookie" in access ? access.setCookie : null;
  expect(setCookie).toMatch(
    new RegExp(`^aula-media=[^;]+; Path=/s/${SITE}/; Max-Age=\\d+; HttpOnly; SameSite=None; Secure$`),
  );
  const value = /^aula-media=([^;]+)/.exec(setCookie ?? "")?.[1] ?? "";
  expect(value).not.toBe("");

  const nextUrl = new URL(`https://media.example.com/s/${SITE}/two-columns/aula-bundle.json`);
  const next = new Request(nextUrl, { headers: { Cookie: `aula-media=${value}` } });
  const after = await authorizeMedia(next, nextUrl, config, SITE);
  expect(after).toEqual({ user: null, setCookie: null });

  const otherUrl = new URL(`https://media.example.com/s/${OTHER}/two-columns/`);
  const other = await authorizeMedia(next, otherUrl, config, OTHER);
  expect("denied" in other && other.denied.status).toBe(403);
});

test("authorizeMedia: the cookie is SameSite=None; Secure also on an http media origin", async () => {
  const httpConfig = { ...config, media: new URL("http://127.0.0.1:8787") };
  const url = new URL(await mediaUrl(httpConfig, SITE, "two-columns/"));
  const access = await authorizeMedia(new Request(url), url, httpConfig, SITE);
  const setCookie = "setCookie" in access ? access.setCookie : null;
  expect(setCookie).toMatch(
    new RegExp(`^aula-media=[^;]+; Path=/s/${SITE}/; Max-Age=\\d+; HttpOnly; SameSite=None; Secure$`),
  );
});

test("authorizeMedia: a grant of another site, an expired grant, and an upload token are refused", async () => {
  const url = new URL(`https://media.example.com/s/${SITE}/two-columns/`);
  const tokens = [
    await signToken(config.secret, { kind: "media-grant", site: OTHER, exp: FUTURE }),
    await signToken(config.secret, { kind: "media-grant", site: SITE, exp: 1 }),
    await signToken(config.secret, { id: SITE, exp: FUTURE }),
  ];
  for (const token of tokens) {
    const withGrant = new URL(url);
    withGrant.searchParams.set("grant", token);
    const access = await authorizeMedia(new Request(withGrant), withGrant, config, SITE);
    expect("denied" in access && access.denied.status).toBe(403);
  }
});

test("uploadClaims: a media grant is not an upload token", async () => {
  const grant = await signToken(config.secret, { kind: "media-grant", site: SITE, exp: FUTURE });
  expect(await uploadClaims(grant, config.secret)).toBeNull();
  const upload = await signToken(config.secret, { id: SITE, exp: FUTURE });
  expect(await uploadClaims(upload, config.secret)).toEqual({ id: SITE, exp: FUTURE });
});
