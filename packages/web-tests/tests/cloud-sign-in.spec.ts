import { createHash, generateKeyPairSync, randomBytes, sign } from "node:crypto";
import { readdirSync } from "node:fs";
import { mkdtempDisposable, readFile, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { expect } from "@playwright/test";

import {
  APP,
  appToken,
  CLIENT_ID,
  installImage,
  ISSUER,
  listening,
  LOW_LIMITS,
  mcp,
  MEDIA,
  ROOT,
  test,
  webSession,
} from "../cloud-setup.ts";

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
  await using installed = await installImage(temp.path, ISSUER, LOW_LIMITS, null);
  await cloud.issuer;
  // The server does not start in another language.
  const settings = join(temp.path, "aula-cloud.jsonc");
  const english = await readFile(settings, "utf8");
  await writeFile(settings, english.replace('"language": "en"', '"language": "pt-BR"'));
  await expect(installed.start()).rejects.toThrow(
    'language is "pt-BR", but aula-cloud supports only English for now: set "language": "en"',
  );
  await writeFile(settings, english);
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

    // A callback that this browser did not ask for: it can only be of an MCP client.
    const foreign = await get("/callback?code=a&state=b", { Cookie: "aula-login=c.d./" });
    expect([foreign.status, await foreign.text()]).toEqual([
      400,
      "This authorization was not started in this browser; start again: start the sign-in again in the MCP client\n",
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
 * audience of its access token is the redirect URI. `next` gives the next answer of its token endpoint: the
 * client and the refresh token, and the status. */
async function accessIssuer(
  next: () => { client: string; refresh?: string | null | undefined; status?: number | null | undefined },
) {
  const { publicKey, privateKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
  const accessToken = (issuer: string): string => {
    const now = Math.floor(Date.now() / 1000);
    const claims = {
      iss: issuer,
      sub: "alice",
      aud: [`${APP}/callback`],
      client_id: next().client,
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
    "/token": (issuer) => {
      const { refresh } = next();
      const access = { access_token: accessToken(issuer), token_type: "Bearer", expires_in: 900 };
      return refresh == null ? access : { ...access, refresh_token: refresh };
    },
  };
  const server = createServer((request, response) => {
    const answer = answers[request.url ?? ""];
    const status = request.url === "/token" ? (next().status ?? 200) : 200;
    response.writeHead(answer == null ? 404 : status, { "Content-Type": "application/json" });
    response.end(JSON.stringify(answer?.(`http://${String(request.headers.host)}`) ?? {}));
  });
  return await listening(server);
}

test("a person signs in at an issuer like Cloudflare Access", async () => {
  let client = CLIENT_ID;
  await using temp = await mkdtempDisposable(join(tmpdir(), "aula-cloud-sign-in-"));
  await using issuer = await accessIssuer(() => ({ client }));
  await using installed = await installImage(temp.path, issuer.url, LOW_LIMITS, null);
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

/** Registers an MCP client: the status and the JSON of the answer. */
const register = async (metadata: object) => {
  const answer = await fetch(`${APP}/register`, { method: "POST", body: JSON.stringify(metadata) });
  const json: unknown = await answer.json();
  return { status: answer.status, json };
};

/** The cookies that an answer sets, as the browser sends them back. */
const cookies = (answer: Response) =>
  answer.headers
    .getSetCookie()
    .map((one) => one.split(";")[0] ?? "")
    .join("; ");

/** Where an answer sends the browser. */
const goesTo = (answer: Response) => new URL(answer.headers.get("location") ?? "");

/** The refusal of the OAuth server to a request: its status and its error code. No cache keeps it. */
const refusal = async (path: string, init: RequestInit) => {
  const answer = await fetch(`${APP}${path}`, init);
  expect(answer.headers.get("cache-control"), path).toBe("no-store");
  const json: unknown = await answer.json();
  return [answer.status, Reflect.get(Object(json), "error")];
};

/** The refusal of /token to `form`, with `more` at its end. */
const tokenRefusal = (form: Record<string, string>, more: string, headers: Record<string, string>) =>
  refusal("/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", ...headers },
    body: `${new URLSearchParams(form).toString()}${more}`,
  });

/** The status of a call of a tool with the token `access`. */
const listStatus = async (access: string | null | undefined) =>
  (await mcp(access, "tools/call", { name: "list", arguments: {} })).status;

test("the OAuth server refuses a code, a token and a browser that are not the right ones", async () => {
  let status = 200;
  let refresh: string | null | undefined = "the refresh token of the issuer";
  await using temp = await mkdtempDisposable(join(tmpdir(), "aula-cloud-oauth-"));
  await using issuer = await accessIssuer(() => ({ client: CLIENT_ID, status, refresh }));
  const limits = { ...LOW_LIMITS, toolCallsPerPersonPerHour: 1000 };
  await using installed = await installImage(temp.path, issuer.url, limits, null);
  await using _stopped = await installed.start();

  expect(await register({ redirect_uris: ["http://elsewhere.example/"] })).toMatchObject({
    status: 400,
    json: { error: "invalid_client_metadata" },
  });
  for (const metadata of [
    {},
    { redirect_uris: ["javascript:alert(1)"] },
    { redirect_uris: ["https://client.example/#part"] },
    { redirect_uris: ["https://client.example/"], response_types: ["token"] },
    { redirect_uris: ["https://client.example/"], grant_types: ["client_credentials"] },
    { redirect_uris: ["https://client.example/"], token_endpoint_auth_method: "private_key_jwt" },
  ]) {
    const refused = [400, "invalid_client_metadata"];
    expect(await refusal("/register", { method: "POST", body: JSON.stringify(metadata) })).toEqual(refused);
  }
  for (const path of ["/register", "/token"]) {
    expect(await refusal(path, {})).toEqual([405, "invalid_request"]);
    const body = "a".repeat(1024 * 1024 + 1);
    expect(await refusal(path, { method: "POST", body })).toEqual([413, "invalid_request"]);
  }
  const registered = await register({
    client_name: "A client",
    redirect_uris: ["http://127.0.0.1/callback"],
    token_endpoint_auth_method: "none",
  });
  const client = String(Reflect.get(Object(registered.json), "client_id"));
  // A client on the computer of the person listens on any port.
  const callback = "http://127.0.0.1:4321/callback";
  const verifier = randomBytes(32).toString("base64url");
  const authorize = (query: Record<string, string>, more: string) => {
    const asked = new URLSearchParams({
      response_type: "code",
      client_id: client,
      redirect_uri: callback,
      state: "s",
      code_challenge: createHash("sha256").update(verifier).digest("base64url"),
      code_challenge_method: "S256",
      ...query,
    });
    return get(`/authorize?${asked.toString()}${more}`, {});
  };
  /** Opens the consent page: its cookie, and what sends an answer to it. */
  const consent = async () => {
    const page = await authorize({}, "");
    expect(page.status).toBe(200);
    expect(page.headers.get("content-security-policy")).toBe("frame-ancestors 'none'");
    const html = (await page.text()).replaceAll("&quot;", '"');
    const handle = /"handle":"([\w-]+)"/.exec(html)?.[1] ?? "";
    const answer = (decision: string, cookie: string) =>
      fetch(`${APP}/authorize`, {
        method: "POST",
        redirect: "manual",
        headers: { Cookie: cookie },
        body: new URLSearchParams({ handle, decision }),
      });
    return { answer, cookie: cookies(page) };
  };
  /** The answer of /callback to a person who allowed the client and signed in. */
  const signedIn = async () => {
    const page = await consent();
    const allowed = await page.answer("allow", page.cookie);
    const state = goesTo(allowed).searchParams.get("state") ?? "";
    return await get(`/callback?code=c&state=${state}`, { Cookie: cookies(allowed) });
  };
  const newCode = async () => goesTo(await signedIn()).searchParams.get("code") ?? "";
  const exchange = (code: string, codeVerifier: string) =>
    appToken({
      grant_type: "authorization_code",
      client_id: client,
      code,
      code_verifier: codeVerifier,
      redirect_uri: callback,
    });

  // A redirect URI that the client did not register gets nothing. Another error goes to the client.
  expect((await authorize({ redirect_uri: "https://elsewhere.example/" }, "")).status).toBe(400);
  const plain = await authorize({ code_challenge_method: "plain" }, "");
  expect(plain.headers.get("location")).toContain(`${callback}?error=invalid_request`);
  expect((await authorize({ client_id: "unknown" }, "")).status).toBe(400);
  const implicit = await authorize({ response_type: "token" }, "");
  expect(goesTo(implicit).searchParams.get("error")).toBe("unsupported_response_type");
  // Each resource must be the app.
  const resources = await authorize({ resource: `${APP}/mcp` }, "&resource=https%3A%2F%2Felsewhere.example");
  expect(goesTo(resources).searchParams.get("error")).toBe("invalid_target");

  // The answer to the consent page is of the browser that opened it, one time.
  const page = await consent();
  expect((await page.answer("allow", "")).status).toBe(400);
  const deny = await page.answer("deny", page.cookie);
  expect(deny.headers.get("cache-control")).toBe("no-store");
  expect(Object.fromEntries(goesTo(deny).searchParams)).toEqual({ error: "access_denied", state: "s", iss: APP });
  expect((await page.answer("allow", page.cookie)).status).toBe(400);

  // The issuer refuses the person: the client gets the error, and the browser forgets the sign-in.
  const next = await consent();
  const allowed = await next.answer("allow", next.cookie);
  const state = goesTo(allowed).searchParams.get("state") ?? "";
  const failed = await get(`/callback?error=access_denied&state=${state}`, { Cookie: cookies(allowed) });
  expect(goesTo(failed).searchParams.get("error")).toBe("access_denied");
  expect(failed.headers.get("cache-control")).toBe("no-store");
  expect(failed.headers.getSetCookie()[0]).toContain("Max-Age=0");

  // A wrong verifier gets nothing. A code that comes again ends the tokens of its first use.
  const code = await newCode();
  const right = { grant_type: "authorization_code", client_id: client, code, code_verifier: verifier };
  const secret = await register({ redirect_uris: ["https://client.example/"] });
  const another = String(Reflect.get(Object(secret.json), "client_id"));
  const basic = (password: string) => ({
    Authorization: `Basic ${Buffer.from(`${another}:${password}`).toString("base64")}`,
  });
  const proved = basic(String(Reflect.get(Object(secret.json), "client_secret")));
  for (const [form, more, headers, refused] of [
    [{ ...right, code_verifier: "" }, "", {}, [400, "invalid_request"]],
    [{ ...right, code: "" }, "", {}, [400, "invalid_request"]],
    [right, `&client_id=${client}`, {}, [400, "invalid_request"]],
    [right, "&redirect_uri=http%3A%2F%2F127.0.0.1%3A1%2Fcallback", {}, [400, "invalid_grant"]],
    [right, "&resource=https%3A%2F%2Felsewhere.example", {}, [400, "invalid_target"]],
    [right, "&client_secret=a", {}, [401, "invalid_client"]],
    [{ ...right, client_id: "unknown" }, "", {}, [401, "invalid_client"]],
    [{ ...right, grant_type: "password" }, "", {}, [400, "unsupported_grant_type"]],
    // Another client: with no secret, with a wrong one, with the id of the first one, and with its own code only.
    [{ ...right, client_id: another }, "", {}, [401, "invalid_client"]],
    [{ ...right, client_id: another }, "", basic("a"), [401, "invalid_client"]],
    [right, "", proved, [400, "invalid_request"]],
    [{ ...right, client_id: another }, "", proved, [400, "invalid_grant"]],
  ] as const) {
    expect(await tokenRefusal(form, more, headers), JSON.stringify([form, more, headers])).toEqual(refused);
  }
  expect(await exchange(code, "another verifier")).toMatchObject({ status: 400, error: "invalid_grant" });
  const { tokens } = await exchange(code, verifier);
  expect(await listStatus(tokens?.access)).toBe(200);
  // Only a page of the app can call the tools, not a page of another site or of the media origin.
  for (const [origin, called] of [
    [APP, 200],
    [MEDIA, 403],
    ["https://elsewhere.example", 403],
  ] as const) {
    const headers = {
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
      Authorization: `Bearer ${tokens?.access ?? ""}`,
      Origin: origin,
    };
    const body = JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list", params: {} });
    expect((await fetch(`${APP}/mcp`, { method: "POST", headers, body })).status, origin).toBe(called);
  }
  expect(await exchange(code, verifier)).toMatchObject({ status: 400, error: "invalid_grant" });
  expect(await listStatus(tokens?.access)).toBe(401);

  // An issuer that is down keeps the grant. The refresh token before the last one works too.
  const signed = await exchange(await newCode(), verifier);
  const again = { grant_type: "refresh_token", client_id: client, refresh_token: signed.tokens?.refresh ?? "" };
  status = 503;
  expect(await appToken(again)).toMatchObject({ status: 503, error: "temporarily_unavailable" });
  status = 200;
  expect((await appToken(again)).status).toBe(200);
  const last = await appToken(again);
  expect(await listStatus(last.tokens?.access)).toBe(200);
  // Another client cannot end the sign-in. The client ends it.
  const byAnother = await fetch(`${APP}/token`, {
    method: "POST",
    headers: proved,
    body: new URLSearchParams({ token: last.tokens?.refresh ?? "" }),
  });
  expect(byAnother.status).toBe(200);
  expect(await listStatus(last.tokens?.access)).toBe(200);
  const ended = await fetch(`${APP}/token`, {
    method: "POST",
    body: new URLSearchParams({ client_id: client, token: last.tokens?.refresh ?? "" }),
  });
  expect(ended.status).toBe(200);
  expect(await listStatus(last.tokens?.access)).toBe(401);

  refresh = null;
  const none = await signedIn();
  expect(none.status).toBe(403);
  expect(await none.text()).toContain(`${issuer.url} gave no refresh token (its answer had access_token, `);
});
