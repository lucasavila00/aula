import { generateKeyPairSync, randomBytes, sign } from "node:crypto";
import { readdirSync } from "node:fs";
import { mkdtempDisposable } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { expect } from "@playwright/test";

import { APP, CLIENT_ID, installImage, ISSUER, listening, MEDIA, ROOT, test, webSession } from "../cloud-setup.ts";

// The sign-in of the Docker image of aula-cloud (crates/aula-cloud-server): with a real Keycloak in a
// browser, and with an issuer that gives the discovery and the tokens of Cloudflare Access for SaaS, which
// Keycloak cannot make. The Vitest tests of the Worker (session.test.ts, auth.test.ts) check the same there.

/** A page that needs a session. Its project does not exist: a person with a session gets 404. */
const PAGE = "/projects/finance?tab=commits&file=a%3Bb";

const get = (path: string, headers: Record<string, string>) => fetch(`${APP}${path}`, { redirect: "manual", headers });

const signOut = (origin: string, headers: Record<string, string>) =>
  fetch(`${APP}/actions/sign-out`, { method: "POST", redirect: "manual", headers: { Origin: origin, ...headers } });

test("a person signs in at Keycloak, comes back to the link, and signs out", async ({ page, cloud }) => {
  test.setTimeout(120_000);
  await using temp = await mkdtempDisposable(join(tmpdir(), "aula-cloud-sign-in-"));
  await using installed = await installImage(temp.path, ISSUER);
  await cloud.issuer;
  let session = "";
  {
    await using _stopped = await installed.start();

    // The files of the web app: for anyone, on both origins.
    const [script = ""] = readdirSync(join(ROOT, "packages/aula-cloud-client/dist/app")).filter((name) =>
      name.endsWith(".js"),
    );
    for (const origin of [APP, MEDIA]) {
      const file = await fetch(`${origin}/app/${script}`);
      expect(file.status).toBe(200);
      expect(Object.fromEntries(file.headers)).toMatchObject({
        "content-type": "text/javascript; charset=utf-8",
        "cache-control": "public, max-age=31536000, immutable",
        "cross-origin-opener-policy": "same-origin",
        "cross-origin-embedder-policy": "require-corp",
        "cross-origin-resource-policy": "same-origin",
      });
      const etag = file.headers.get("etag") ?? "";
      expect((await fetch(`${origin}/app/${script}`, { headers: { "If-None-Match": etag } })).status).toBe(304);
      const missing = await fetch(`${origin}/app/app-00000000.js`);
      expect(missing.status).toBe(404);
      expect(missing.headers.get("cache-control")).toBeNull();
    }
    expect((await get("/app/%2e%2e%2faula-cloud-server", {})).status).toBe(404);

    // With no session: a load goes to the sign-in, and a visit of the web app loads the sign-in in full.
    const next = `/login?next=${encodeURIComponent(PAGE)}`;
    const load = await get(PAGE, {});
    expect([load.status, load.headers.get("location")]).toEqual([302, next]);
    expect(load.headers.get("cache-control")).toBe("no-cache");
    const visit = await get(PAGE, { "X-Inertia": "true" });
    expect([visit.status, visit.headers.get("x-inertia-location")]).toEqual([409, next]);

    // A callback that this browser did not ask for.
    const foreign = await get("/callback?code=a&state=b", { Cookie: "aula-login=c.d./" });
    expect([foreign.status, await foreign.text()]).toEqual([
      400,
      "this sign-in did not start here: open the app again\n",
    ]);

    await page.goto(`${APP}${PAGE}`);
    await page.locator("#username").fill("alice");
    await page.locator("#password").fill("alice");
    await page.locator("#kc-login").click();
    await page.waitForURL(`${APP}${PAGE}`);
    await expect(page.getByText("there is no repository finance")).toBeVisible();
    const cookies = await page.context().cookies(APP);
    expect(cookies.map(({ name }) => name)).toEqual(["aula-session"]);
    expect(cookies[0]).toMatchObject({ path: "/", httpOnly: true, sameSite: "Lax", secure: false });
    session = await webSession(page.context());

    // The browser renders a page of the web app.
    await page.goto(`${APP}/`);
    await expect(page.getByRole("heading", { level: 1, name: "Projects", exact: true })).toBeVisible();
  }

  // A stop and a start of the server keep the session: it is in the volume `data`.
  await using _stopped = await installed.start();
  const cookie = { Cookie: `aula-session=${session}` };
  expect((await get(PAGE, cookie)).status).toBe(404);
  expect((await get(PAGE, { Cookie: "aula-session=another" })).status).toBe(302);

  expect((await get("/actions/sign-out", cookie)).status).toBe(405);
  expect((await signOut(MEDIA, cookie)).status).toBe(403);
  const out = await signOut(APP, { ...cookie, "X-Inertia": "true" });
  expect(out.status).toBe(409);
  expect(out.headers.get("set-cookie")).toMatch(/^aula-session=; Path=\/; Max-Age=0;/);
  // The browser of the sign-in ends its session at Keycloak too, with no page to confirm.
  await page.goto(out.headers.get("x-inertia-location") ?? "");
  await page.waitForURL((url) => url.href.startsWith(`${ISSUER}/protocol/openid-connect/auth`));
  await expect(page.locator("#username")).toBeVisible();
  expect((await get(PAGE, cookie)).status).toBe(302);
});

/** A part of a JWT. */
const encode = (part: object): string => Buffer.from(JSON.stringify(part)).toString("base64url");

/** An issuer like Cloudflare Access for SaaS: it has no page of its own for the sign-out, and the
 * audience of its access token is the redirect URI. `clientOf` gives the client of the next token. */
async function accessIssuer(clientOf: () => string) {
  const { publicKey, privateKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
  const accessToken = (issuer: string): string => {
    const now = Math.floor(Date.now() / 1000);
    const claims = {
      iss: issuer,
      sub: "alice",
      aud: [`${APP}/callback`],
      client_id: clientOf(),
      iat: now,
      exp: now + 900,
    };
    const signed = `${encode({ alg: "ES256", kid: "key", typ: "at+jwt" })}.${encode(claims)}`;
    const signature = sign("sha256", Buffer.from(signed), { key: privateKey, dsaEncoding: "ieee-p1363" });
    return `${signed}.${signature.toString("base64url")}`;
  };
  const answers: Record<string, (issuer: string) => object> = {
    "/.well-known/openid-configuration": (issuer) => ({
      issuer,
      authorization_endpoint: `${issuer}/authorization`,
      token_endpoint: `${issuer}/token`,
      jwks_uri: `${issuer}/jwks`,
      scopes_supported: ["openid", "email", "profile"],
      grant_types_supported: ["authorization_code_with_pkce", "refresh_tokens"],
      response_types_supported: ["code"],
      id_token_signing_alg_values_supported: ["RS256"],
      subject_types_supported: ["public"],
    }),
    "/jwks": () => ({ keys: [{ ...publicKey.export({ format: "jwk" }), alg: "ES256", kid: "key", use: "sig" }] }),
    "/token": (issuer) => ({ access_token: accessToken(issuer), token_type: "Bearer", expires_in: 900 }),
  };
  const server = createServer((request, response) => {
    const answer = answers[request.url ?? ""];
    response.writeHead(answer == null ? 404 : 200, { "Content-Type": "application/json" });
    response.end(JSON.stringify(answer?.(`http://${String(request.headers.host)}`) ?? {}));
  });
  return await listening(server);
}

test("a person signs in at an issuer like Cloudflare Access", async () => {
  let client = CLIENT_ID;
  await using temp = await mkdtempDisposable(join(tmpdir(), "aula-cloud-sign-in-"));
  await using issuer = await accessIssuer(() => client);
  await using installed = await installImage(temp.path, issuer.url);
  await using _stopped = await installed.start();

  /** The answer of /callback to a sign-in that goes back to `next`. */
  const signedIn = async (next: string): Promise<Response> => {
    const login = await get(`/login?next=${encodeURIComponent(next)}`, {});
    const target = new URL(login.headers.get("location") ?? "");
    expect(target.href.startsWith(`${issuer.url}/authorization?`)).toBe(true);
    const state = target.searchParams.get("state") ?? "";
    const pending = login.headers.get("set-cookie")?.split(";")[0] ?? "";
    return await get(`/callback?code=${randomBytes(8).toString("hex")}&state=${state}`, { Cookie: pending });
  };

  for (const [next, back] of [
    ["/r/finance/demo/?t=95", "/r/finance/demo/?t=95"],
    ["/tree?file=a;b", "/tree?file=a%3Bb"],
    ["//elsewhere.example/?t=1", "/"],
    ["/\\elsewhere.example/", "/"],
  ] as const) {
    const answer = await signedIn(next);
    expect([answer.status, answer.headers.get("location")], next).toEqual([302, back]);
    const session = answer.headers.getSetCookie()[0]?.split(";")[0] ?? "";
    expect((await get("/projects", { Cookie: session })).status).toBe(404);
  }

  client = "another-app";
  const refused = await signedIn("/");
  expect([refused.status, await refused.text()]).toEqual([
    403,
    `the token of ${issuer.url} is not for ${APP}: give the client ${CLIENT_ID} this audience\n`,
  ]);

  client = CLIENT_ID;
  const cookie = (await signedIn("/")).headers.getSetCookie()[0]?.split(";")[0] ?? "";
  const out = await signOut(APP, { Cookie: cookie });
  expect([out.status, out.headers.get("location")]).toEqual([302, "/signed-out"]);
});
