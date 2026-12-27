import { createHash, generateKeyPairSync, randomBytes, sign } from "node:crypto";
import { readdirSync } from "node:fs";
import { mkdtempDisposable, readFile, writeFile } from "node:fs/promises";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as consumers from "node:stream/consumers";
import { setTimeout } from "node:timers/promises";

import { expect } from "@playwright/test";

import {
  APP,
  SESSION_COOKIE,
  SPACE,
  appToken,
  CLIENT_ID,
  installImages,
  ISSUER,
  listening,
  LOW_LIMITS,
  mcp,
  ROOT,
  test,
  webSession,
} from "../cloud-setup.ts";

// The sign-in of the Docker images of aula-cloud (crates/aula-cloud-bff): with a real Keycloak in a
// browser, and with an issuer that has no sign-out page.

/** A page that needs a session. Its project does not exist: a person with a session gets 404. */
const PAGE = "/acme/projects/finance?a=1&file=a%3Bb";

/** Makes the last yes of the issuer one hour older for each sign-in: the server asks it again. */
const OLD_YES = "UPDATE sign_ins SET confirmed_at = confirmed_at - interval '1 hour'";

const get = (path: string, headers: Record<string, string>) => fetch(`${APP}${path}`, { redirect: "manual", headers });

const signOut = (origin: string, headers: Record<string, string>) =>
  fetch(`${SPACE}/actions/sign-out`, { method: "POST", redirect: "manual", headers: { Origin: origin, ...headers } });

test("a person signs in at Keycloak, comes back to the link, and signs out", async ({ page, cloud }) => {
  test.setTimeout(120_000);
  await using temp = await mkdtempDisposable(join(tmpdir(), "aula-cloud-sign-in-"));
  const installed = await installImages(temp.path, ISSUER, LOW_LIMITS, null);
  await cloud.issuer;
  // The server does not start in another language.
  const settings = join(temp.path, "aula-cloud.jsonc");
  const english = await readFile(settings, "utf8");
  await writeFile(settings, english.replace('"videoLanguage": "en"', '"videoLanguage": "pt-BR"'));
  await expect(installed.start()).rejects.toThrow(
    'videoLanguage is "pt-BR", but aula-cloud supports only English for now: set "videoLanguage": "en"',
  );
  await writeFile(settings, english);
  let session = "";
  {
    await using _stopped = await installed.start();

    // The files of the web app: for anyone.
    const [script = ""] = readdirSync(join(ROOT, "packages/aula-cloud-client/dist/app")).filter((name) =>
      name.endsWith(".js"),
    );
    const file = await fetch(`${APP}/app/${script}`);
    expect(file.status).toBe(200);
    expect(Object.fromEntries(file.headers)).toMatchObject({
      "content-type": "text/javascript",
      "cache-control": "public, max-age=31536000, immutable",
      "cross-origin-resource-policy": "same-origin",
    });
    const tag = file.headers.get("etag") ?? "";
    const again = await fetch(`${APP}/app/${script}`, { headers: { "If-None-Match": tag } });
    expect(again.status).toBe(304);
    const missing = await fetch(`${APP}/app/app-00000000.js`);
    expect(missing.status).toBe(404);
    expect(missing.headers.get("cache-control")).toBe("private, no-store");
    expect((await get("/app/%2e%2e%2faula-cloud-bff", {})).status).toBe(404);

    // With no session: a load goes to the sign-in, and a visit of the web app loads the sign-in in full.
    const next = `/acme/login?next=${encodeURIComponent(PAGE)}`;
    const load = await get(PAGE, {});
    expect([load.status, load.headers.get("location")]).toEqual([302, next]);
    expect(load.headers.get("cache-control")).toBe("private, no-store");
    const visit = await get(PAGE, { "X-Inertia": "true" });
    expect([visit.status, visit.headers.get("x-inertia-location")]).toEqual([409, next]);

    // A callback that this browser did not ask for.
    const foreign = await get("/callback?code=a&state=b", { Cookie: "aula-login=c.d./" });
    expect(foreign.status).toBe(400);
    expect(await foreign.text()).toContain(
      "The sign-in took more than 10 minutes, or it started in another browser. Start it again.",
    );

    await page.goto(`${APP}${PAGE}`);
    await page.locator("#username").fill("alice");
    await page.locator("#password").fill("alice");
    await page.locator("#kc-login").click();
    await page.waitForURL(`${APP}${PAGE}`);
    await expect(page.getByText("there is no project finance")).toBeVisible();
    const cookies = await page.context().cookies(APP);
    expect(cookies.map(({ name }) => name)).toEqual([SESSION_COOKIE]);
    expect(cookies[0]).toMatchObject({ path: "/", httpOnly: true, sameSite: "Lax", secure: false });
    session = await webSession(page.context(), "alice");

    // The browser renders a page of the web app.
    await page.goto(SPACE);
    await expect(page.getByRole("heading", { level: 1, name: "Projects", exact: true })).toBeVisible();
  }

  // A stop and a start of the server keep the sign-in: it is in the volume `data`. The server asks Keycloak again.
  await installed.state.run(OLD_YES);
  await using _stopped = await installed.start();
  const cookie = { Cookie: `${SESSION_COOKIE}=${session}` };
  expect((await get(PAGE, cookie)).status).toBe(404);
  expect((await get(PAGE, { Cookie: `${SESSION_COOKIE}=another` })).status).toBe(302);

  expect((await get("/acme/actions/sign-out", cookie)).status).toBe(405);
  expect((await signOut("https://elsewhere.example", cookie)).status).toBe(403);
  const out = await signOut(APP, { ...cookie, "X-Inertia": "true" });
  expect(out.status).toBe(409);
  expect(out.headers.get("set-cookie")).toContain(`${SESSION_COOKIE}=; Path=/; Max-Age=0;`);
  // The browser of the sign-in ends its session at Keycloak too, with no page to confirm.
  await page.goto(out.headers.get("x-inertia-location") ?? "");
  await page.waitForURL(SPACE);
  await page.getByRole("link", { name: "Sign in", exact: true }).click();
  // Keycloak asks for the password again.
  await expect(page.locator("#username")).toBeVisible();
  expect((await get(PAGE, cookie)).status).toBe(302);
});

/** A part of a JWT. */
const encode = (part: object): string => Buffer.from(JSON.stringify(part)).toString("base64url");

/** The answer of the token endpoint of `plainIssuer`: the client of the ID token, the refresh token and
 * the status. */
interface Answer {
  client: string;
  refresh?: string | null | undefined;
  status?: number | null | undefined;
}

/** An issuer that is not like Keycloak: it has no page of its own for the sign-out, its
 * access token is no JWT, and a refresh brings no ID token. The code of a sign-in is its nonce. `next` gives the answer of its token endpoint to a form.
 * `down` says how each other request fails: with a status, or with no answer. */
async function plainIssuer(
  next: (form: URLSearchParams) => Answer | Promise<Answer>,
  down?: (() => number | "no answer" | null | undefined) | null | undefined,
) {
  const { publicKey, privateKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
  const idToken = (issuer: string, client: string, nonce: string): string => {
    const now = Math.floor(Date.now() / 1000);
    const claims = {
      iss: issuer,
      sub: "alice",
      email: "alice@example.com",
      aud: client,
      nonce,
      iat: now,
      exp: now + 900,
    };
    const signed = `${encode({ alg: "ES256", kid: "key", typ: "JWT" })}.${encode(claims)}`;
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
      id_token_signing_alg_values_supported: ["ES256"],
      subject_types_supported: ["public"],
    }),
    "/jwks": () => ({ keys: [{ ...publicKey.export({ format: "jwk" }), alg: "ES256", kid: "key", use: "sig" }] }),
  };
  const answered = async (request: IncomingMessage, response: ServerResponse) => {
    const issuer = `http://${String(request.headers.host)}`;
    const send = (status: number, body: object) => {
      response.writeHead(status, { "Content-Type": "application/json" });
      response.end(JSON.stringify(body));
    };
    if (request.url !== "/acme/token") {
      const failure = down?.();
      if (failure === "no answer") {
        request.socket.destroy();
        return;
      }
      if (failure != null) {
        send(failure, {});
        return;
      }
      const answer = answers[request.url ?? ""];
      send(answer == null ? 404 : 200, answer?.(issuer) ?? {});
      return;
    }
    const form = new URLSearchParams(await consumers.text(request));
    const { client, refresh, status } = await next(form);
    if (status != null && status !== 200) {
      send(status, { error: "invalid_grant" });
      return;
    }
    const nonce = form.get("code");
    send(200, {
      access_token: "opaque",
      token_type: "Bearer",
      expires_in: 900,
      ...(nonce == null ? {} : { id_token: idToken(issuer, client, nonce) }),
      ...(refresh == null ? {} : { refresh_token: refresh }),
    });
  };
  const server = createServer((request, response) => void answered(request, response));
  return await listening(server);
}

test("a person signs in at an issuer with no sign-out page", async () => {
  let client = CLIENT_ID;
  await using temp = await mkdtempDisposable(join(tmpdir(), "aula-cloud-sign-in-"));
  await using issuer = await plainIssuer(() => ({ client, refresh: "a refresh token" }));
  const installed = await installImages(temp.path, issuer.url, LOW_LIMITS, null);
  await using _stopped = await installed.start();

  /** The answer of /callback to a sign-in that goes back to `next`. */
  const signedIn = async (next: string, code?: string | null | undefined): Promise<Response> => {
    const login = await get(`/acme/login?next=${encodeURIComponent(next)}`, {});
    const target = new URL(login.headers.get("location") ?? "");
    expect(target.href.startsWith(`${issuer.url}/authorization?`)).toBe(true);
    const state = target.searchParams.get("state") ?? "";
    const pending = login.headers.get("set-cookie")?.split(";")[0] ?? "";
    const nonce = target.searchParams.get("nonce") ?? "";
    return await get(`/callback?code=${code ?? nonce}&state=${state}`, { Cookie: pending });
  };

  for (const [next, back] of [
    ["/acme/v/3q2-7wAAECk0NTY3ODkxMg?a=1", "/acme/v/3q2-7wAAECk0NTY3ODkxMg?a=1"],
    ["/tree?file=a;b", "/tree?file=a%3Bb"],
    ["//elsewhere.example/?a=1", "/acme"],
    ["/\\elsewhere.example/", "/acme"],
  ] as const) {
    const answer = await signedIn(next);
    expect([answer.status, answer.headers.get("location")], next).toEqual([302, back]);
    const session = answer.headers.getSetCookie()[0]?.split(";")[0] ?? "";
    expect((await get("/acme/projects", { Cookie: session })).status).toBe(404);
  }

  // The ID token of another sign-in, and that of another client.
  const replayed = await signedIn("/", "another-nonce");
  expect(replayed.status).toBe(403);
  expect(await replayed.text()).toContain(`the ID token of ${issuer.url} is not valid: Invalid nonce`);
  client = "another-app";
  const refused = await signedIn("/");
  expect(refused.status).toBe(403);
  expect(await refused.text()).toContain(`the ID token of ${issuer.url} is not valid: Invalid audiences`);

  client = CLIENT_ID;
  const cookie = (await signedIn("/")).headers.getSetCookie()[0]?.split(";")[0] ?? "";
  const out = await signOut(APP, { Cookie: cookie });
  expect([out.status, out.headers.get("location")]).toEqual([302, "/"]);
});

/** Registers an MCP client: the status and the JSON of the answer. */
const register = async (metadata: object) => {
  const answer = await fetch(`${SPACE}/register`, { method: "POST", body: JSON.stringify(metadata) });
  const json: unknown = await answer.json();
  return { status: answer.status, json };
};

/** The cookies that an answer sets, as the browser sends them back. */
const cookies = (answer: Response) =>
  answer.headers
    .getSetCookie()
    .filter((one) => !one.includes("Max-Age=0"))
    .map((one) => one.split(";")[0] ?? "")
    .join("; ");

/** Where an answer sends the browser. */
const goesTo = (answer: Response) => new URL(answer.headers.get("location") ?? "");

/** The refusal of the OAuth server to a request: its status and its error code. No cache keeps it. */
const refusal = async (path: string, init: RequestInit) => {
  const answer = await fetch(`${APP}${path}`, init);
  expect(answer.headers.get("cache-control"), path).toBe("private, no-store");
  const json: unknown = await answer.json();
  return [answer.status, Reflect.get(Object(json), "error")];
};

/** The refusal of /token to `form`, with `more` at its end. */
const tokenRefusal = (form: Record<string, string>, more: string, headers: Record<string, string>) =>
  refusal("/acme/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", ...headers },
    body: `${new URLSearchParams(form).toString()}${more}`,
  });

/** The status of a call of a tool with the token `access`. */
const listStatus = async (access: string | null | undefined) =>
  (await mcp(access, "tools/call", { name: "list", arguments: {} })).status;

/** An MCP client on the computer of the person, and the steps of its sign-ins. */
const mcpClient = async (clientState: string) => {
  const registered = await register({
    client_name: "A client",
    redirect_uris: ["http://127.0.0.1/callback"],
    token_endpoint_auth_method: "none",
  });
  const client = String(Reflect.get(Object(registered.json), "client_id"));
  // A client on the computer of the person listens on any port.
  const callback = "http://127.0.0.1:4321/callback";
  const verifier = randomBytes(32).toString("base64url");
  const authorizeUrl = (query: Record<string, string>, more: string) => {
    const asked = new URLSearchParams({
      response_type: "code",
      client_id: client,
      redirect_uri: callback,
      state: clientState,
      code_challenge: createHash("sha256").update(verifier).digest("base64url"),
      code_challenge_method: "S256",
      ...query,
    });
    return `/acme/authorize?${asked.toString()}${more}`;
  };
  const authorize = (query: Record<string, string>, more: string) => get(authorizeUrl(query, more), {});
  /** Opens the consent page: its cookie, and what sends an answer to it. */
  const consent = async (query: Record<string, string>) => {
    const page = await authorize(query, "");
    expect(page.status).toBe(200);
    expect(page.headers.get("content-security-policy")).toBe("frame-ancestors 'none'");
    const html = (await page.text()).replaceAll("&quot;", '"');
    const handle = /"handle":"([\w-]+)"/.exec(html)?.[1] ?? "";
    const answer = (decision: string, cookie: string) =>
      fetch(`${SPACE}/authorize`, {
        method: "POST",
        redirect: "manual",
        headers: { Cookie: cookie },
        body: new URLSearchParams({ handle, decision }),
      });
    return { answer, cookie: cookies(page) };
  };
  /** The answer of /callback to a person who allowed the client and signed in. */
  const signedIn = async (query: Record<string, string>) => {
    const page = await consent(query);
    const allowed = await page.answer("allow", page.cookie);
    const { searchParams } = goesTo(allowed);
    const [state, nonce] = [searchParams.get("state") ?? "", searchParams.get("nonce") ?? ""];
    return await get(`/callback?code=${nonce}&state=${state}`, { Cookie: cookies(allowed) });
  };
  /** A code of the app for a person who signed in. */
  const newCode = async () => goesTo(await signedIn({})).searchParams.get("code") ?? "";
  const exchange = (code: string, codeVerifier: string) =>
    appToken({
      grant_type: "authorization_code",
      client_id: client,
      code,
      code_verifier: codeVerifier,
      redirect_uri: callback,
    });
  /** The tokens of a new sign-in. */
  const newTokens = async () => {
    const { tokens } = await exchange(await newCode(), verifier);
    if (tokens == null) throw new Error("/token gave no tokens for the code");
    return tokens;
  };
  const refresh = (token: string) => appToken({ grant_type: "refresh_token", client_id: client, refresh_token: token });
  const consentUrl = `${APP}${authorizeUrl({}, "")}`;
  return {
    client,
    callback,
    verifier,
    consentUrl,
    authorize,
    consent,
    signedIn,
    newCode,
    exchange,
    newTokens,
    refresh,
  };
};

test("the MCP client gets its state back after consent and after cancellation", async () => {
  await using temp = await mkdtempDisposable(join(tmpdir(), "aula-cloud-state-"));
  await using issuer = await plainIssuer(() => ({ client: CLIENT_ID, refresh: "issuer-refresh" }));
  const installed = await installImages(temp.path, issuer.url, LOW_LIMITS, null);
  await using _stopped = await installed.start();
  const state = "project=first+draft&return=/work%20in%20progress#scene";
  const { callback, consent, signedIn, exchange, verifier } = await mcpClient(state);
  const page = await consent({});
  const cancelled = goesTo(await page.answer("deny", page.cookie));
  const allowed = goesTo(await signedIn({}));
  for (const redirect of [cancelled, allowed]) {
    expect(redirect.origin + redirect.pathname).toBe(callback);
    expect(redirect.searchParams.getAll("state")).toEqual([state]);
  }
  expect(cancelled.searchParams.get("error")).toBe("access_denied");
  const signed = await exchange(allowed.searchParams.get("code") ?? "", verifier);
  expect(await listStatus(signed.tokens?.access)).toBe(200);
});

test("an MCP client can refresh its sign-in after the server restarts", async () => {
  await using temp = await mkdtempDisposable(join(tmpdir(), "aula-cloud-restart-"));
  let down: number | "no answer" | null | undefined;
  await using issuer = await plainIssuer(
    () => ({ client: CLIENT_ID, refresh: "issuer-refresh" }),
    () => down,
  );
  const limits = { ...LOW_LIMITS, mcpToolCallsPerPersonPerHour: 2 };
  const installed = await installImages(temp.path, issuer.url, limits, null);
  const signIn = async () => {
    await using _stopped = await installed.start();
    const { newTokens, refresh } = await mcpClient("s");
    const tokens = await newTokens();
    expect(await listStatus(tokens.access)).toBe(200);
    return { refresh, tokens };
  };
  const { refresh, tokens } = await signIn();
  await installed.state.run(OLD_YES);
  // The issuer is down when the server reads its discovery: the sign-in stays, and the log has the cause. The
  // server reads again after some seconds.
  down = 503;
  await using running = await installed.start();
  for (const [failure, cause] of [
    [503, "Server returned invalid response: HTTP status code 503"],
    ["no answer", "Request failed: "],
  ] as const) {
    down = failure;
    await expect(async () => {
      expect(await refresh(tokens.refresh)).toMatchObject({ status: 503, error: "temporarily_unavailable" });
      expect(running.log()).toContain(`a refresh at ${issuer.url} failed: ${cause}`);
    }).toPass({ timeout: 15_000 });
  }
  down = null;
  let renewed = await refresh(tokens.refresh);
  await expect(async () => {
    if (renewed.status !== 200) renewed = await refresh(tokens.refresh);
    expect(renewed.status).toBe(200);
  }).toPass({ timeout: 15_000 });
  expect(await listStatus(renewed.tokens?.access)).toBe(200);
});

test("the OAuth server refuses a code, a token and a browser that are not the right ones", async () => {
  let status = 200;
  let refresh: string | null | undefined = "the refresh token of the issuer";
  await using temp = await mkdtempDisposable(join(tmpdir(), "aula-cloud-oauth-"));
  await using issuer = await plainIssuer(() => ({ client: CLIENT_ID, status, refresh }));
  const limits = { ...LOW_LIMITS, mcpToolCallsPerPersonPerHour: 1000 };
  const installed = await installImages(temp.path, issuer.url, limits, null);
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
    expect(await refusal("/acme/register", { method: "POST", body: JSON.stringify(metadata) })).toEqual(refused);
  }
  for (const path of ["/acme/register", "/acme/token"]) {
    expect(await refusal(path, {})).toEqual([405, "invalid_request"]);
    const body = "a".repeat(1024 * 1024 + 1);
    expect(await refusal(path, { method: "POST", body })).toEqual([413, "invalid_request"]);
  }
  const { client, callback, verifier, authorize, consent, signedIn, newCode, exchange } = await mcpClient("s");

  // A redirect URI that the client did not register gets nothing. Another error goes to the client.
  expect((await authorize({ redirect_uri: "https://elsewhere.example/" }, "")).status).toBe(400);
  const plain = await authorize({ code_challenge_method: "plain" }, "");
  expect(plain.headers.get("location")).toContain(`${callback}?error=invalid_request`);
  expect((await authorize({ client_id: "unknown" }, "")).status).toBe(400);
  // A parameter comes one time. When it is the client or the redirect URI, the browser goes nowhere.
  for (const name of ["response_type", "state", "scope", "code_challenge"]) {
    const repeated = goesTo(await authorize({ scope: "a" }, `&${name}=code`));
    expect(repeated.origin + repeated.pathname).toBe(callback);
    expect(repeated.searchParams.get("error"), name).toBe("invalid_request");
  }
  for (const [name, value] of Object.entries({ client_id: client, redirect_uri: callback })) {
    const repeated = await authorize({}, `&${name}=${encodeURIComponent(value)}`);
    expect([repeated.status, repeated.headers.get("location")], name).toEqual([400, null]);
  }
  const implicit = await authorize({ response_type: "token" }, "");
  expect(goesTo(implicit).searchParams.get("error")).toBe("unsupported_response_type");
  // Each resource must be the app.
  const resources = await authorize({ resource: `${SPACE}/mcp` }, "&resource=https%3A%2F%2Felsewhere.example");
  expect(goesTo(resources).searchParams.get("error")).toBe("invalid_target");

  // A redirect URI is the whole registered one: with another host, path or scheme, the browser goes nowhere.
  const web = await register({ redirect_uris: ["https://client.example/callback"] });
  const webClient = String(Reflect.get(Object(web.json), "client_id"));
  for (const [id, uri] of [
    [client, "http://127.0.0.1:4321/other"],
    [client, "http://127.0.0.1:4321/callback/../other"],
    [client, "http://127.0.0.1:4321/callback?more=1"],
    [client, "http://localhost:4321/callback"],
    [client, "https://127.0.0.1:4321/callback"],
    [client, "http://127.0.0.1.elsewhere.example/callback"],
    [webClient, "http://client.example/callback"],
    [webClient, "https://client.example:8443/callback"],
    [webClient, "https://client.example/callback/"],
    [webClient, "https://client.example/callback#part"],
    [webClient, "https://client.example.elsewhere.example/callback"],
    [webClient, "https://client.example@elsewhere.example/callback"],
    [webClient, "https://elsewhere.example\\@client.example/callback"],
    [webClient, "client.example:/callback"],
  ] as const) {
    const refused = await authorize({ client_id: id, redirect_uri: uri }, "");
    expect([refused.status, refused.headers.get("location")], uri).toEqual([400, null]);
  }
  const known = await authorize({ client_id: webClient, redirect_uri: "https://client.example/callback" }, "");
  expect(known.status).toBe(200);
  // Each client must use PKCE, also one with a secret.
  for (const query of [{}, { client_id: webClient, redirect_uri: "https://client.example/callback" }]) {
    const open = await authorize({ ...query, code_challenge: "", code_challenge_method: "" }, "");
    expect(goesTo(open).searchParams.get("error")).toBe("invalid_request");
  }

  // The answer to the consent page is of the browser that opened it, one time.
  const page = await consent({});
  expect((await page.answer("allow", "")).status).toBe(400);
  const other = await consent({});
  expect((await page.answer("allow", other.cookie)).status).toBe(400);
  const deny = await page.answer("deny", page.cookie);
  expect(deny.headers.get("cache-control")).toBe("private, no-store");
  expect(deny.headers.getSetCookie()).toEqual([expect.stringContaining("Max-Age=0")]);
  expect(Object.fromEntries(goesTo(deny).searchParams)).toEqual({ error: "access_denied", state: "s", iss: APP });
  expect((await page.answer("allow", cookies(deny))).status).toBe(400);

  // A sign-in that one browser started, and another one ends: the link of a stranger signs nobody in.
  const mine = await consent({});
  const theirs = goesTo(await mine.answer("allow", mine.cookie)).searchParams.get("state") ?? "";
  for (const cookie of ["", cookies(await other.answer("allow", other.cookie))]) {
    const moved = await get(`/callback?code=c&state=${theirs}`, { Cookie: cookie });
    expect([moved.status, moved.headers.get("location")]).toEqual([400, null]);
  }

  // The issuer refuses the person: the client gets the error, and the browser forgets the sign-in.
  const next = await consent({});
  const allowed = await next.answer("allow", next.cookie);
  const state = goesTo(allowed).searchParams.get("state") ?? "";
  const failed = await get(`/callback?error=access_denied&state=${state}`, { Cookie: cookies(allowed) });
  expect(goesTo(failed).searchParams.get("error")).toBe("access_denied");
  expect(failed.headers.get("cache-control")).toBe("private, no-store");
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
  const wrongVerifier = randomBytes(32).toString("base64url");
  expect(await exchange(code, wrongVerifier)).toMatchObject({ status: 400, error: "invalid_grant" });
  const { tokens } = await exchange(code, verifier);
  expect(await listStatus(tokens?.access)).toBe(200);
  // Only a page of the app can call the tools, not a page of another site.
  for (const [origin, called] of [
    [APP, 200],
    ["https://elsewhere.example", 403],
  ] as const) {
    const headers = {
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
      Authorization: `Bearer ${tokens?.access ?? ""}`,
      Origin: origin,
    };
    const body = JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list", params: {} });
    expect((await fetch(`${SPACE}/mcp`, { method: "POST", headers, body })).status, origin).toBe(called);
  }
  expect(await exchange(code, verifier)).toMatchObject({ status: 400, error: "invalid_grant" });
  expect(await listStatus(tokens?.access)).toBe(401);

  // A verifier that is too short, too long or has another character is refused, also when it is the right one.
  for (const weak of ["a".repeat(42), "a".repeat(129), `${"a".repeat(43)}+`]) {
    const challenge = createHash("sha256").update(weak).digest("base64url");
    const given = goesTo(await signedIn({ code_challenge: challenge })).searchParams.get("code") ?? "";
    expect(await exchange(given, weak), weak).toMatchObject({ status: 400, error: "invalid_grant" });
  }

  // Two uses at the same time: the two cannot have tokens, and those of the first one end.
  const twice = await newCode();
  const uses = await Promise.all([exchange(twice, verifier), exchange(twice, verifier)]);
  expect(uses.map((use) => use.status).toSorted((a, b) => a - b)).toEqual([200, 400]);
  const won = uses.find((use) => use.tokens != null)?.tokens;
  await expect.poll(() => listStatus(won?.access)).toBe(401);

  // An issuer that is down keeps the sign-in. The server asks again after some seconds.
  const signed = await exchange(await newCode(), verifier);
  const again = { grant_type: "refresh_token", client_id: client, refresh_token: signed.tokens?.refresh ?? "" };
  await installed.state.run(OLD_YES);
  status = 503;
  expect(await appToken(again)).toMatchObject({ status: 503, error: "temporarily_unavailable" });
  status = 200;
  // A refresh of another client, or for another resource, gets nothing, and the sign-in stays.
  const { client_id: _own, ...stolen } = again;
  const refusedStolen = () => tokenRefusal(stolen, "", proved);
  await expect.poll(refusedStolen, { timeout: 15_000 }).toEqual([400, "invalid_grant"]);
  const elsewhere = "&resource=https%3A%2F%2Felsewhere.example%2Fmcp";
  expect(await tokenRefusal(again, elsewhere, {})).toEqual([400, "invalid_target"]);
  const last = await appToken(again);
  expect(await listStatus(last.tokens?.access)).toBe(200);
  // Another client cannot end the sign-in. The client ends it.
  for (const token of [last.tokens?.refresh, last.tokens?.access]) {
    expect(await tokenRefusal({ token: token ?? "" }, "", proved)).toEqual([400, "invalid_grant"]);
  }
  expect(await listStatus(last.tokens?.access)).toBe(200);
  const ended = await fetch(`${SPACE}/token`, {
    method: "POST",
    body: new URLSearchParams({ client_id: client, token: last.tokens?.refresh ?? "" }),
  });
  expect(ended.status).toBe(200);
  expect(await listStatus(last.tokens?.access)).toBe(401);

  // The person lost the access at the issuer: the next refresh ends the sign-in, also when the access comes back.
  const lost = await exchange(await newCode(), verifier);
  const lostGrant = { ...again, refresh_token: lost.tokens?.refresh ?? "" };
  await installed.state.run(OLD_YES);
  status = 400;
  expect(await appToken(lostGrant)).toMatchObject({ status: 400, error: "invalid_grant" });
  expect(await listStatus(lost.tokens?.access)).toBe(401);
  status = 200;
  expect(await appToken(lostGrant)).toMatchObject({ status: 400, error: "invalid_grant" });

  refresh = null;
  const none = await signedIn({});
  expect(none.status).toBe(403);
  expect(await none.text()).toContain(`${issuer.url} gave no refresh token: `);
});

test("an old refresh token ends the sign-in, and the database keeps no token that works", async () => {
  test.setTimeout(90_000);
  // An issuer whose refresh token works one time. `hold` stops its next answer.
  const live = new Set<string>();
  let count = 0;
  let hold: (() => Promise<void>) | null | undefined;
  await using temp = await mkdtempDisposable(join(tmpdir(), "aula-cloud-refresh-"));
  await using issuer = await plainIssuer(async (form) => {
    const given = form.get("refresh_token");
    if (given != null && !live.delete(given)) return { client: CLIENT_ID, status: 400 };
    const refresh = `issuer-refresh-${String(++count)}`;
    live.add(refresh);
    await hold?.();
    return { client: CLIENT_ID, refresh };
  });
  const limits = { ...LOW_LIMITS, mcpToolCallsPerPersonPerHour: 1000 };
  const installed = await installImages(temp.path, issuer.url, limits, null);
  const { state } = installed;
  const ended = { status: 400, error: "invalid_grant" };
  let kept = { client: "", refresh: "" };
  {
    await using _stopped = await installed.start();
    const { newTokens, refresh } = await mcpClient("s");

    // A client that lost the answer sends the same token again. The new answer takes the place of the lost one.
    const first = await newTokens();
    const lost = await refresh(first.refresh);
    const again = await refresh(first.refresh);
    expect(await listStatus(lost.tokens?.access)).toBe(401);
    expect(await listStatus(again.tokens?.access)).toBe(200);
    const next = await refresh(again.tokens?.refresh ?? "");
    expect(await listStatus(next.tokens?.access)).toBe(200);
    // The lost answer was not lost: two clients have the sign-in, and it ends for the two.
    expect(await refresh(lost.tokens?.refresh ?? "")).toMatchObject(ended);
    expect(await listStatus(next.tokens?.access)).toBe(401);
    expect(await refresh(next.tokens?.refresh ?? "")).toMatchObject(ended);

    // One minute after the refresh, the token before it is old.
    const early = await newTokens();
    const late = await refresh(early.refresh);
    expect(late.status).toBe(200);
    await state.run("UPDATE oauth_refresh_tokens SET accepted_until = accepted_until - interval '60 seconds'");
    expect(await refresh(early.refresh)).toMatchObject(ended);
    expect(await listStatus(late.tokens?.access)).toBe(401);
    expect(await refresh(late.tokens?.refresh ?? "")).toMatchObject(ended);

    // The client used the answer: its token before that is old at once.
    const one = await newTokens();
    const two = await refresh(one.refresh);
    const three = await refresh(two.tokens?.refresh ?? "");
    expect(three.status).toBe(200);
    expect(await refresh(one.refresh)).toMatchObject(ended);
    expect(await listStatus(three.tokens?.access)).toBe(401);

    // Two requests at the same time use the token of the issuer one time.
    const both = await newTokens();
    await state.run(OLD_YES);
    const before = count;
    const answers = await Promise.all([refresh(both.refresh), refresh(both.refresh)]);
    expect(answers.map(({ status }) => status)).toEqual([200, 200]);
    const works = await Promise.all(answers.map(({ tokens }) => listStatus(tokens?.access)));
    expect(works.toSorted((a, b) => a - b)).toEqual([200, 401]);
    expect(count).toBe(before + 1);

    // A client that goes away while the issuer answers: the server keeps the new token of the issuer.
    const { client, newTokens: ownTokens, refresh: ownRefresh } = await mcpClient("s");
    const gone = await ownTokens();
    const neighbour = await mcpClient("s");
    const near = await neighbour.newTokens();
    await state.run(OLD_YES);
    const asked = Promise.withResolvers<void>();
    const answer = Promise.withResolvers<void>();
    hold = async () => {
      asked.resolve();
      await answer.promise;
    };
    const left = new AbortController();
    const request = fetch(`${SPACE}/token`, {
      method: "POST",
      signal: left.signal,
      body: new URLSearchParams({ grant_type: "refresh_token", client_id: client, refresh_token: gone.refresh }),
    });
    await asked.promise;
    hold = null;
    // The refresh of another sign-in does not wait. The ids of the two sign-ins follow each other: they have two locks.
    expect((await neighbour.refresh(near.refresh)).status).toBe(200);
    left.abort();
    await expect(request).rejects.toThrow("aborted");
    // The server sees the end of the connection before the issuer answers.
    await setTimeout(200);
    const asks = count;
    answer.resolve();
    const back = await ownRefresh(gone.refresh);
    expect(back.status).toBe(200);
    expect(count).toBe(asks);

    // The database has no token of the issuer as text. A dump has the bytes of a column in hexadecimal.
    const dump = state.dump();
    expect(dump).toContain("COPY public.sign_ins ");
    for (const token of ["issuer-refresh-", Buffer.from("issuer-refresh-").toString("hex")])
      expect(dump.includes(token), token).toBe(false);
    // The encrypted token of one person does not work in the row of another one.
    const stranger = await mcpClient("s");
    const moved = await stranger.newTokens();
    await state.run(OLD_YES);
    await state.run(`INSERT INTO people (id, email) VALUES ('bob', 'bob@example.com');
      INSERT INTO identities (issuer, subject, person) SELECT DISTINCT issuer, 'bob', 'bob' FROM sign_ins;
      UPDATE sign_ins SET subject = 'bob' WHERE id = (SELECT MAX(id) FROM sign_ins)`);
    expect(await stranger.refresh(moved.refresh)).toMatchObject(ended);
    kept = { client, refresh: (await ownTokens()).refresh };
  }

  // Another client secret: the person stays signed in, also when the server asks the issuer again.
  await state.run(OLD_YES);
  const asksBefore = count;
  await using server = await installed.start("another secret");
  const grant = { grant_type: "refresh_token", client_id: kept.client, refresh_token: kept.refresh };
  const stays = await appToken(grant);
  expect(stays.status).toBe(200);
  expect(await listStatus(stays.tokens?.access)).toBe(200);
  expect(count).toBe(asksBefore + 1);
  expect(server.log()).not.toContain("aula-cloud error");
});

test("a page of another site cannot show the consent page or answer it", async ({ page }) => {
  await using temp = await mkdtempDisposable(join(tmpdir(), "aula-cloud-consent-"));
  await using issuer = await plainIssuer(() => ({ client: CLIENT_ID, refresh: "a refresh token" }));
  const installed = await installImages(temp.path, issuer.url, LOW_LIMITS, null);
  await using _stopped = await installed.start();
  const { consentUrl } = await mcpClient("s");
  let html = `<iframe src="${consentUrl.replaceAll("&", "&amp;")}"></iframe>`;
  const elsewhere = createServer((_request, response) => {
    response.writeHead(200, { "Content-Type": "text/html" });
    response.end(html);
  });
  await using site = await listening(elsewhere);

  await page.goto(site.url);
  await expect.poll(() => page.frames()[1]?.url()).toBe("chrome-error://chromewebdata/");

  // The person has the consent page open. The other site knows even its handle.
  const consent = await page.context().newPage();
  const opened = await consent.goto(consentUrl);
  const allow = consent.getByRole("button", { name: "Allow" });
  await expect(allow).toBeVisible();
  const handle = /"handle":"([\w-]+)"/.exec(((await opened?.text()) ?? "").replaceAll("&quot;", '"'))?.[1] ?? "";
  expect(handle).not.toBe("");
  html = `<form method="post" action="${SPACE}/authorize"><input name="handle" value="${handle}"><input name="decision" value="allow"><button>Win a prize</button></form>`;
  await page.goto(site.url);
  await page.getByRole("button", { name: "Win a prize" }).click();
  await expect(page.getByText("This authorization was not started in this browser")).toBeVisible();

  // The click of the person on the page still works.
  await allow.click();
  await consent.waitForURL((url) => url.href.startsWith(`${issuer.url}/authorization?`));
});
