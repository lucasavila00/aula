import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { cp, mkdtempDisposable, readFile, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import process from "node:process";

import { expect } from "@playwright/test";
import { CONTRACT_AULA } from "aula-cloud-core";

import {
  aiCallsIn,
  CHAPTER,
  CLOUD_TEST_TIMEOUT,
  CONTRACT_ROWS,
  d1Execute,
  d1Rows,
  DRAFTS,
  git,
  gitOk,
  gitShellOk,
  ONBOARDING,
  openApp,
  pushOnboarding,
  refOf,
  remoteGit,
  repositories,
  rowDraft,
  shellQuote,
  signInPage,
  storedPlayersIn,
  testRepository,
  tool,
  untilBuilt,
  VERSION,
  writerHtml,
} from "../cloud-flow.ts";
import {
  APP,
  endIssuerSession,
  mcp,
  r2Has,
  ROOT,
  setLimits,
  signIn,
  webSession,
  test,
  appToken,
  wranglerDev,
} from "../cloud-setup.ts";
import { rpc } from "../mcp-host.ts";
import { FIXTURES_SITE } from "../sites.ts";

// aula-cloud end to end, as a company runs it (../cloud-setup.ts), the first of three tests
// (../cloud-flow.ts): a copy of example/ of @beff/aula-cloud with the packed package, a local fake
// aula host that serves the hosted files of the asset cache, and `wrangler dev` with the local URLs
// (on this machine, with its Containers in Docker). The Worker starts with no player and no hosted
// file in R2: the first build gets each hosted file that its site names from the fake host one
// time, each build sends the player files that its `aula build` wrote, and R2 keeps one copy of
// each file. The app is the OAuth server of the MCP clients, and a real Keycloak (Docker, the
// realm of ../keycloak/) is its sign-in: a client registers, signs in, calls a tool, refreshes
// its token and calls again, and a refresh fails once the session at Keycloak ended.
// With no route to aula.lucasavila.com, the CLI of this checkout checks a repository whose
// aula.json has the app as its `cloud`, and downloads its hosted files from the app. Then real
// `git` pushes a repository of two videos of the fixtures (npm ci gets the packed aula and CLI
// from R2) to branches with the clone command of `remote`, whose token is in an Authorization
// header and not in the URL. Each push is built in a Container: `list` gives the links of each
// build, the errors of a broken commit, of a repository of another language, of a hosted file
// with other bytes and of a failed model call, and the requests that code in the Container can
// make. Git only grows: the guard refuses a force push, a deletion and a push to a taken draft
// name. A project pinned to an old aula is refused, and the limits refuse a build and a token.
// tests/cloud-app.spec.ts plays the builds in the web app and publishes them;
// tests/cloud-drafts.spec.ts shows the drafts in the web app, merges them and signs out.
// Only in Chromium: the other browsers play the same player in player-package.spec.ts.

/** The first aula that writes contract 1: the Worker refuses an older one. Before a release
 * writes it (CONTRACT_AULA has no entry), the aula of the install, this checkout's, is the first. */
const FIRST_AULA = CONTRACT_AULA[1]?.first ?? VERSION;

/** The low limits of the step that tests the limit reached: one build per person per hour, one at
 * once, and one write token per person per hour. */
const LOW_LIMITS = {
  buildsPerPersonPerHour: 1,
  buildsAtOnce: 1,
  tokensPerPersonPerHour: 1,
  toolCallsPerPersonPerHour: 1_000_000,
};

/** The CLI of this checkout. */
const CLI = join(ROOT, "packages/aula-cli/src/cli.ts");

/** The environment of a process with no route to aula.lucasavila.com, nor to any host but this
 * machine: Node's fetch sends every other request to a proxy that is not there. */
const OFFLINE = {
  ...process.env,
  NODE_USE_ENV_PROXY: "1",
  HTTP_PROXY: "http://127.0.0.1:9",
  HTTPS_PROXY: "http://127.0.0.1:9",
  NO_PROXY: "localhost,127.0.0.1",
};

/** The keys (`<sha256>/<name>`) of the hosted files of the site of the fixtures: the test
 * repositories name the same files (two of its videos, with `phonon/maeve`). */
function hostedOfFixtures(): string[] {
  const list = fixtureSiteList();
  const paths: unknown = Reflect.get(Object(Reflect.get(Object(list), "right")), "paths");
  const hosted: unknown = Reflect.get(Object(paths), "hosted");
  return (Array.isArray(hosted) ? hosted : []).map((file: unknown) => String(Reflect.get(Object(file), "path")));
}

/** The site list of the fixtures site. */
function fixtureSiteList(): unknown {
  const name = readdirSync(FIXTURES_SITE).find((file) => /^site-[0-9a-f]+\.json$/.test(file));
  if (name == null) throw new Error(`the site in ${FIXTURES_SITE} has no site list`);
  return JSON.parse(readFileSync(join(FIXTURES_SITE, name), "utf8"));
}

/** The path of each hosted file of the voice `id` on aula's host, as the fake host receives it. */
function hostedPathsOfVoice(id: string): string[] {
  const list = fixtureSiteList();
  const catalog: unknown = Reflect.get(Object(Reflect.get(Object(list), "right")), "catalog");
  const voices: unknown = Reflect.get(Object(catalog), "voices");
  const voice = (Array.isArray(voices) ? voices : []).find((one: unknown) => Reflect.get(Object(one), "id") === id);
  const files: unknown = Reflect.get(Object(voice), "files");
  return (Array.isArray(files) ? files : []).flatMap((file: unknown) => {
    const host: unknown = Reflect.get(Object(file), "host");
    const sha256: unknown = Reflect.get(Object(file), "sha256");
    const name: unknown = Reflect.get(Object(file), "name");
    return typeof host === "string" && typeof sha256 === "string" && typeof name === "string"
      ? [`${new URL(host).pathname}${sha256}/${name}`]
      : [];
  });
}

/** The script that the branch `egress` runs in the Container (the preinstall script of npm ci):
 * one line for each request, with its status or `blocked`, then it fails the build. */
const probe = (hosted: string) => `const net = require("node:net");
const { createHash } = require("node:crypto");
const tcp = (host, port) =>
  new Promise((resolve) => {
    // A connection counts only when bytes come back: a proxy may accept it and send nothing.
    const socket = net.connect(port, host);
    socket.setTimeout(5000);
    socket.on("connect", () => socket.write("GET / HTTP/1.0\\r\\nHost: " + host + "\\r\\n\\r\\n"));
    socket.on("data", () => { socket.destroy(); resolve("open"); });
    socket.on("end", () => resolve("blocked"));
    socket.on("timeout", () => { socket.destroy(); resolve("blocked"); });
    socket.on("error", () => resolve("blocked"));
  });
async function http(method, url, hash) {
  try {
    const answer = await fetch(url, { method, signal: AbortSignal.timeout(10000), body: method === "GET" ? undefined : "x" });
    const bytes = Buffer.from(await answer.arrayBuffer());
    return String(answer.status) + (hash ? " " + createHash("sha256").update(bytes).digest("hex") : "");
  } catch {
    return "blocked";
  }
}
(async () => {
  // All the requests at the same time: a blocked one waits for its timeout.
  const lines = [];
  for (const [method, url, hash] of [
    ["GET", "https://example.com/"],
    ["GET", "http://example.com/"],
    ["GET", "http://1.1.1.1/"],
    ["GET", "https://1.1.1.1/"],
    ["GET", "https://registry.npmjs.org/left-pad"],
    ["PUT", "https://registry.npmjs.org/left-pad"],
    ["GET", "https://aula.lucasavila.com/"],
    ["GET", "https://aula.lucasavila.com/aula-voice/models/aula-voice/${"0".repeat(64)}/aula-voice.avw"],
    ["GET", ${JSON.stringify(hosted)}, true],
    ["POST", "http://source/finance.git/git-receive-pack"],
  ]) {
    lines.push(http(method, url, hash).then((result) => method + " " + url + " " + result));
  }
  for (const [host, port] of [["1.1.1.1", 80], ["github.com", 22]]) {
    lines.push(tcp(host, port).then((result) => "TCP " + host + ":" + String(port) + " " + result));
  }
  for (const line of await Promise.all(lines)) console.log(line);
  process.exit(1);
})();
`;

/** Why the guard refuses a push that does not keep the head of `draft`. */
const taken = (draft: string) =>
  `(the draft ${draft} has commits that this push does not have: merge them (git pull --no-rebase) and push again, or push to a new name, for example ${draft}-2)`;

test("aula-cloud: builds give links that play, and git keeps a repository, with the tokens of the app", async ({
  browser,
  page,
  cloud,
}) => {
  test.setTimeout(CLOUD_TEST_TIMEOUT);
  cloud.host.requests.length = 0;
  await using temp = await mkdtempDisposable(join(tmpdir(), "aula-cloud-e2e-"));
  const { app, weights, source, onboardingSource } = await openApp(page, cloud, temp.path);
  const version = VERSION;
  const { url: hostedUrl, sha256: hostedSha256, name: hostedName } = weights;
  const siteHosted = hostedOfFixtures();

  await test.step("the install starts with no hosted file in R2", async () => {
    expect(r2Has(app, `hosted/${hostedSha256}/${hostedName}`)).toBe(false);
    expect(cloud.host.requests).toEqual([]);
  });
  let dev = await wranglerDev(app, "wrangler-dev.log", cloud.host.url);
  /** The players that the Worker stored so far: the id and the number of new blobs of each. */
  const storedPlayers = () => storedPlayersIn(dev.log());
  /** How many times the Worker asked the fake host for `path`. */
  const asked = (path: string): number => cloud.host.requests.filter((one) => one === path).length;
  await using stopped = {
    [Symbol.asyncDispose]: async () => {
      await dev[Symbol.asyncDispose]();
    },
  };
  /** The calls that the builds gave to Cloudflare AI so far: `DevAI` of `aula-cloud wrangler --dev`
   * logs each call. */
  const aiCalls = () => aiCallsIn(dev.log());

  await test.step("the discovery names the app as the authorization server of /mcp", async () => {
    const resource = await fetch(`${APP}/.well-known/oauth-protected-resource/mcp`);
    expect(resource.status).toBe(200);
    expect(await resource.json()).toMatchObject({ resource: `${APP}/mcp`, authorization_servers: [APP] });
    const server = await fetch(`${APP}/.well-known/oauth-authorization-server`);
    expect(server.status).toBe(200);
    expect(await server.json()).toMatchObject({
      issuer: APP,
      authorization_endpoint: `${APP}/authorize`,
      token_endpoint: `${APP}/token`,
      registration_endpoint: `${APP}/register`,
    });
  });

  await test.step("/signed-out answers with no session, and does not send the browser to the issuer", async () => {
    // The page after Sign out at an issuer with no end_session_endpoint (test/session.test.ts of
    // the Worker): a redirect to the sign-in would sign the browser in again at once.
    const answer = await fetch(`${APP}/signed-out`, { redirect: "manual" });
    expect(answer.status).toBe(200);
    expect(await answer.text()).toContain("You signed out of aula-cloud");
  });

  await test.step("the MCP server refuses each tool with no token", async () => {
    const calls: [string, object][] = [
      ["list", {}],
      ["remote", { repository: "finance" }],
      ["publish", { repository: "finance", draft: "maria/two-columns", commit: "0".repeat(40) }],
      ["retry", { job: `finance@${"0".repeat(40)}/build/1` }],
    ];
    for (const [name, args] of calls) {
      expect((await mcp(null, "tools/call", { name, arguments: args })).status, name).toBe(401);
    }
  });

  await test.step("the MCP server refuses a call with no token or a wrong token", async () => {
    for (const [what, bearer] of Object.entries({ none: null, "not a token": "abc" })) {
      const answer = await mcp(bearer, "tools/call", { name: "list", arguments: {} });
      expect(answer.status, what).toBe(401);
      expect(answer.headers.get("www-authenticate"), what).toContain(
        `resource_metadata="${APP}/.well-known/oauth-protected-resource/mcp"`,
      );
    }
  });

  // An MCP client of its own browser context: the web app signs in later in `page`.
  const clientBrowser = await browser.newContext();
  await using closeClientBrowser = { [Symbol.asyncDispose]: () => clientBrowser.close() };
  let bearer = "";
  let session = "";

  await test.step("an MCP client registers, signs in, calls a tool, refreshes its token and calls a tool again", async () => {
    const signed = await signIn(clientBrowser);
    session = await webSession(clientBrowser);
    expect(signed.expiresIn).toBe(3600);
    expect((await tool(signed.access, "list", {})).refused).toBe(false);
    const refreshed = await appToken({
      grant_type: "refresh_token",
      refresh_token: signed.refresh,
      client_id: signed.client,
    });
    expect(refreshed.status).toBe(200);
    if (refreshed.tokens == null) throw new Error("the refresh gave no tokens");
    expect(refreshed.tokens.access).not.toBe(signed.access);
    expect((await tool(refreshed.tokens.access, "list", {})).refused).toBe(false);
    bearer = refreshed.tokens.access;
  });

  await test.step("a refresh fails once the session at Keycloak ended, and the client must sign in again", async () => {
    // A second client, in its own context. The app's sign-in asks for offline_access, whose
    // offline tokens survive a browser sign-out: revoke alice's consent and offline tokens for
    // the app's client at Keycloak, which makes the refresh fail.
    const other = await browser.newContext();
    await using closeOther = { [Symbol.asyncDispose]: () => other.close() };
    const signed = await signIn(other);
    await endIssuerSession();
    const grant = { grant_type: "refresh_token", refresh_token: signed.refresh, client_id: signed.client };
    const refused = await appToken(grant);
    expect(refused.status).toBe(400);
    expect(refused.error).toBe("invalid_grant");
    // The refusal deleted the grant: its tokens are gone too.
    expect((await appToken(grant)).error).toBe("invalid_grant");
    expect((await mcp(signed.access, "tools/call", { name: "list", arguments: {} })).status).toBe(401);
  });

  await test.step("the MCP server says how to use the app: its instructions and the tool descriptions", async () => {
    const started = await rpc(bearer, "initialize", {
      protocolVersion: "2025-06-18",
      capabilities: {},
      clientInfo: { name: "test", version: "1.0.0" },
    });
    const instructions = String(Reflect.get(started, "instructions"));
    for (const phrase of [
      // The workflow.
      "Call remote",
      "git clone",
      "git switch -c",
      "git push origin",
      "Call list again until",
      "Call show",
      "call publish with the draft and its commit",
      "update @beff/aula-cli to the version of the app",
      "lucas-video-01-edit-1219",
      "A draft name stays taken forever",
      "Never rebase or force push",
      "retry a job that stopped or failed because of the install, not one whose video has errors",
      // What a repository must have.
      "aula.json at the top",
      "package.json and package-lock.json",
      "npm ci",
      "@beff/aula-cli in the dependencies",
      'The language of this app, en, as the "language" of aula.json',
      // How long a build takes.
      "call list again after about 15 seconds",
      // The build has no Internet.
      "The build has no Internet",
      "registry.npmjs.org",
      "aula's hosted files",
      // The tokens.
      "the git URL holds no token",
      "If git says that the token expired, call remote again and run the git config command that it gives.",
      "One token per clone",
      "Do not give a token to the person",
      "do not write it into a commit",
      "Each commit must have the email of the signed-in person as its committer",
      "The author is not checked",
      // The two forms of a link.
      `${APP}/r/<repository>/@<commit>/<video>/`,
      `${APP}/r/<repository>/<video>/`,
    ]) {
      expect(instructions).toContain(phrase);
    }
    expect(instructions).not.toContain("<video> part");
    expect(instructions).not.toContain("/v/<id>/");
    expect(instructions).not.toContain("A video with no repository");
    const tools: unknown = Reflect.get(await rpc(bearer, "tools/list", {}), "tools");
    const names: string[] = Array.isArray(tools) ? tools.map((one) => String(Reflect.get(Object(one), "name"))) : [];
    expect(names).not.toContain("upload");
    for (const name of names) expect(name).not.toMatch(/approve|verdict/i);
    const description = (name: string): string => {
      const found: unknown = Array.isArray(tools)
        ? tools.find((one) => Reflect.get(Object(one), "name") === name)
        : null;
      return String(Reflect.get(Object(found), "description"));
    };
    for (const phrase of [
      "git config",
      "refused as a whole",
      "Authorization header",
      "not in the URL",
      "a force push",
      "One token per clone",
    ]) {
      expect(description("remote")).toContain(phrase);
    }
    for (const phrase of [
      "the step that failed",
      "the last 20,000 characters",
      "building: <step>",
      "the latest version of each",
      "A published or closed draft is not listed",
      "older aula than this app",
    ]) {
      expect(description("list")).toContain(phrase);
    }
    expect(description("list")).not.toContain("<video> part");
    for (const phrase of ["one new commit, a new version", "merges the draft into main", "squashed"]) {
      expect(description("publish")).toContain(phrase);
    }
    expect(description("publish")).not.toMatch(/approv|verdict/i);
    for (const phrase of [
      "same kind and input",
      "waiting or running",
      "<project>@<commit>/<kind>/<n>",
      "no automatic retries",
    ]) {
      expect(description("retry")).toContain(phrase);
    }
  });

  const repos = repositories(temp.path, bearer);
  const { work, commits, branch, edit, listed, preview } = repos;
  let firstWeek = "";
  /** The commit of the draft of each row of the build contract (CONTRACT_ROWS), by its version. */
  let rowCommits: Record<string, string> = {};

  await test.step("remote makes a repository; a branch push goes through, also one over 1 MiB, and list shows it at once", async () => {
    expect((await tool(bearer, "list", {})).text).toContain("no repository yet");
    expect((await tool(bearer, "remote", { repository: "../finance" })).refused).toBe(true);
    const remote = await remoteGit(bearer, "finance");
    expect(remote.command).toContain('-c user.name="Alice Example"');
    expect(remote.command).toContain('-c user.email="alice@example.com"');
    gitShellOk(temp.path, remote.command);
    expect(gitOk(work, "remote", "get-url", "origin")).toBe(remote.url);
    expect(gitOk(work, "remote", "get-url", "origin")).not.toContain(remote.token);
    expect(gitOk(work, "config", "user.name")).toBe("Alice Example");
    expect(gitOk(work, "config", "user.email")).toBe("alice@example.com");
    // The repository with recording.bin (2 MiB): over 1 MiB, git sends a
    // probe request first (its body is only a flush, 0000).
    await cp(source, work, { recursive: true });
    gitOk(work, "switch", "-c", "maria/two-columns");
    gitOk(work, "add", ".");
    gitOk(work, "commit", "-m", "two columns");
    gitOk(work, "push", "origin", "maria/two-columns");
    commits["maria/two-columns"] = gitOk(work, "rev-parse", "HEAD");
    // The guard writes the head and a waiting job when Artifacts accepts the push: list shows the
    // draft before the push event starts the Workflow.
    expect(await listed("finance", "maria/two-columns")).toMatch(
      /^ {2}maria\/two-columns @[0-9a-f]{40}: building: [a-zA-Z ]+, \d+ s$/,
    );
  });

  await test.step("an expired or wrong token, or two tokens, says how to fix it, and a push and fetch after the refresh work", async () => {
    const message = `fatal: remote error: the aula-cloud token of this clone expired. Call the tool remote of aula-cloud with the repository "finance", then run: git config http.${APP}/git/.extraHeader "Authorization: Bearer <the new token>"`;
    const fresh = await remoteGit(bearer, "finance");
    // Artifacts does not check the expiry in the text of the token: it keeps the expiry with the
    // token. Change one character of the token itself so Artifacts refuses it with 401, as it
    // refuses an expired token.
    const query = fresh.token.indexOf("?");
    const end = query < 0 ? fresh.token.length : query;
    expect(end).toBeGreaterThan(0);
    const wrong = `${fresh.token.slice(0, end - 1)}${fresh.token.charAt(end - 1) === "0" ? "1" : "0"}${fresh.token.slice(end)}`;
    expect(wrong).not.toBe(fresh.token);
    gitOk(work, "config", `http.${APP}/git/.extraHeader`, `Authorization: Bearer ${wrong}`);
    const pushed = git(work, "push", "origin", "HEAD:refs/heads/wrong-token");
    expect(pushed.status).not.toBe(0);
    expect(pushed.output).toContain(message);
    const fetched = git(work, "fetch", "origin");
    expect(fetched.status).not.toBe(0);
    expect(fetched.output).toContain(message);
    const remote = await remoteGit(bearer, "finance");
    gitOk(work, "config", `http.${APP}/git/.extraHeader`, `Authorization: Bearer ${remote.token}`);
    gitOk(work, "push", "origin", "maria/two-columns");
    gitOk(work, "fetch", "origin");
    expect(gitOk(work, "ls-remote", "origin", "refs/heads/wrong-token")).toBe("");
    // A -c with a second token, in a clone that keeps one: git sends two Authorization headers.
    const twice = git(
      work,
      "-c",
      `http.${APP}/git/.extraHeader=Authorization: Bearer ${fresh.token}`,
      "push",
      "origin",
      "HEAD:refs/heads/two-tokens",
    );
    expect(twice.status).not.toBe(0);
    expect(twice.output).toContain(
      `fatal: remote error: this request has two Authorization headers. A clone keeps one token: call the tool remote of aula-cloud with the repository "finance", then run: git config http.${APP}/git/.extraHeader "Authorization: Bearer <the new token>" (it replaces the old one), and do not also pass -c`,
    );
  });

  await test.step("a second remote clones the branch back", async () => {
    const back = join(temp.path, "finance-back");
    const remote = await remoteGit(bearer, "finance");
    const clone = remote.command.replace("git clone ", "git clone --branch maria/two-columns ");
    gitShellOk(temp.path, `${clone} ${shellQuote(back)}`);
    expect(gitOk(back, "remote", "get-url", "origin")).toBe(remote.url);
    expect(gitOk(back, "rev-parse", "HEAD")).toBe(commits["maria/two-columns"]);
    // The same bytes. `equals`: a deep equality of the two buffers of 17 MB takes about 20 s, and
    // blocks the event loop that long.
    const cloned = await readFile(join(back, "recording.bin"));
    expect(cloned.equals(await readFile(join(work, "recording.bin")))).toBe(true);
  });

  // The other branches start from the first commit: their builds run at the same time.
  const base = commits["maria/two-columns"] ?? "";
  let firstHosted: string[] = [];
  await test.step("the first build gets each hosted file that its site names from aula's host one time, and stores one player", async () => {
    await expect
      .poll(
        async () => {
          const line = await listed("finance", "maria/two-columns");
          return line.includes(": building") ? "" : line;
        },
        { timeout: 300_000, intervals: [2000] },
      )
      .toContain(preview("maria/two-columns", "two-columns"));
    firstHosted = [...cloud.host.requests];
    expect(new Set(firstHosted).size, firstHosted.join("\n")).toBe(firstHosted.length);
    expect(firstHosted).toContain(new URL(hostedUrl).pathname);
    for (const key of siteHosted) {
      expect(
        firstHosted.some((path) => path.endsWith(`/${key}`)),
        key,
      ).toBe(true);
      expect(r2Has(app, `hosted/${key}`), key).toBe(true);
    }
    // The player files are in R2 by their SHA-256, not by an aula version.
    expect(r2Has(app, `players/${version}/aula-player.json`)).toBe(false);
    const [first, ...more] = storedPlayers();
    expect(more).toEqual([]);
    expect(first?.blobs).toBeGreaterThan(0);
    // The result of a build is at its job id, and no route writes a running/ object.
    expect(r2Has(app, `jobs/finance@${base}/build/1.json`)).toBe(true);
    expect(r2Has(app, `jobs/finance@${base}/build/1.snapshot.json`)).toBe(true);
    expect(r2Has(app, `running/finance/${base}.json`)).toBe(false);
  });

  await test.step("the same push event twice makes one job", async () => {
    // Push the same commit to another branch: Artifacts sends a second push event for the same
    // commit, and newJobOnce keeps its one job.
    gitOk(work, "push", "origin", `${base}:refs/heads/same-commit-base`);
    await expect
      .poll(() => listed("finance", "same-commit-base"), { timeout: 60_000, intervals: [500] })
      .toContain(`@${base}: `);
    expect(d1Rows(app, `SELECT id, kind, n FROM jobs WHERE project = 'finance' AND "commit" = '${base}'`)).toEqual([
      { id: `finance@${base}/build/1`, kind: "build", n: 1 },
    ]);
  });

  await test.step("each push starts a build", async () => {
    // A second repository, of one video: its build runs with those of finance.
    // The rows of the build contract: first-week with a released aula from npm, built with the
    // others.
    ({ firstWeek, rowCommits } = await pushOnboarding(repos, bearer, temp.path, onboardingSource, CONTRACT_ROWS));
    for (const name of ["bob/columns", "carol/columns", "alice/short", "broken", "portuguese"] as const) {
      await branch(name, base, () => DRAFTS[name](repos));
    }
    // The fake host gives other bytes for the files of this voice: the build fails, and R2 keeps
    // none of them.
    for (const path of hostedPathsOfVoice("phonon/zoey")) cloud.host.corrupt.add(path);
    await branch("zoey", base, () => edit("aula.json", '"phonon/maeve"', '"phonon/zoey"'));
    // The dev AI fails a text with the word xyzzy: the build fails at the narration phase of aula build.
    await branch("mute", base, () => edit(CHAPTER, "say`it owes deposits.`", "say`it owes xyzzy deposits.`"));
    // Code of the repository: npm ci runs the preinstall script of the repository's package.json.
    // The branch has no package, so its Container installs nothing.
    await branch("egress", base, async () => {
      await writeFile(join(work, "probe.cjs"), probe(hostedUrl));
      const bare = { name: "finance", private: true, scripts: { preinstall: "node probe.cjs" } };
      await writeFile(join(work, "package.json"), JSON.stringify(bare, null, 2) + "\n");
      const lock = { name: "finance", lockfileVersion: 3, requires: true, packages: { "": { name: "finance" } } };
      await writeFile(join(work, "package-lock.json"), JSON.stringify(lock, null, 2) + "\n");
    });
  });

  await test.step("a push with another committer email is refused; the author is not checked", async () => {
    const name = "bob-wrong-email";
    gitOk(work, "switch", "-c", name, base);
    await writeFile(join(work, "committer.txt"), "from bob\n");
    gitOk(work, "add", "committer.txt");
    gitOk(work, "-c", "user.email=bob@acme.com", "commit", "-m", "committed by bob");
    const wrong = gitOk(work, "rev-parse", "HEAD");
    const push = git(work, "push", "origin", name);
    expect(push.status).not.toBe(0);
    expect(push.output).toContain(
      `commit ${wrong.slice(0, 7)} has the committer bob@acme.com, but this token is for alice@example.com.\nRun: git config user.email alice@example.com, then amend the commit and push again.`,
    );
    expect(refOf(work, `refs/heads/${name}`)).toBe("");
    // Amend with the clone's user.email as the committer, and another person as the author.
    gitOk(work, "commit", "--amend", "--no-edit", "--author", "Bob <bob@acme.com>");
    const amended = gitOk(work, "rev-parse", "HEAD");
    gitOk(work, "push", "origin", name);
    expect(refOf(work, `refs/heads/${name}`)).toBe(amended);
    commits[name] = amended;
  });

  await test.step("the builds list shows a build while it is building, and then its state", async () => {
    await expect
      .poll(() => writerHtml(session, "/builds"), { timeout: 180_000, intervals: [1000] })
      .toMatch(/"state":"(?:waiting|running)"/);
  });
  await test.step("the upload route and the old upload links are gone", async () => {
    expect((await fetch(`${APP}/v/nosuchlinkxx/`, { redirect: "manual" })).status).toBe(404);
    const upload = await fetch(`${APP}/upload/anything`, {
      method: "POST",
      body: "x",
      redirect: "manual",
    });
    expect([404, 405]).toContain(upload.status);
  });

  await test.step("each push is built: list gives its step while it runs, then its links or its errors", async () => {
    const names = [
      ...Object.keys(commits).map((name) => ["finance", name] as const),
      ["onboarding", "first-week"] as const,
      ...CONTRACT_ROWS.map((row) => ["onboarding", rowDraft(row)] as const),
    ];
    const building = await untilBuilt(listed, names);
    // A build that waits or runs gives its step ("waiting" before its Job starts) and the
    // seconds since the push.
    for (const line of building) expect(line).toMatch(/: building(: [a-zA-Z ]+(, \d+\/\d+ cues)?, \d+ s)?$/);
    // After the build, the time of each step, from the push to the store of the site.
    const times =
      /^ {4}wait \d+ s · Container start \d+ s · git checkout \d+ s · npm ci \d+ s · aula check \d+ s · narration \d+ s · aula site \d+ s · hosted files \d+ s · store \d+ s \(total \d+ s\)$/;
    const changes = /^ {4}changes \d+ videos?, \d+ chapters?$/;
    for (const name of ["maria/two-columns", "bob/columns", "carol/columns", "alice/short"]) {
      const [line, changesLine, steps] = (await listed("finance", name)).split("\n");
      expect(line).toBe(
        `  ${name} @${commits[name] ?? ""}: ${preview(name, "two-columns")} ${preview(name, "two-columns-short")} (finance@${commits[name] ?? ""}/build/1)`,
      );
      expect(changesLine).toMatch(changes);
      expect(steps).toMatch(times);
    }
    const [firstWeekLine, firstWeekChanges, firstWeekSteps] = (await listed("onboarding", "first-week")).split("\n");
    expect(firstWeekLine).toBe(
      `  first-week @${firstWeek}: ${APP}/r/onboarding/@${firstWeek}/two-columns-short/ (onboarding@${firstWeek}/build/1)`,
    );
    expect(firstWeekChanges).toMatch(changes);
    expect(firstWeekSteps).toMatch(times);
    // Each row of the build contract passes, with the links of its video and its older aula.
    for (const row of CONTRACT_ROWS) {
      const commit = rowCommits[row] ?? "";
      const [rowLine, rowAula] = (await listed("onboarding", rowDraft(row))).split("\n");
      expect(rowLine).toBe(
        `  ${rowDraft(row)} @${commit}: ${APP}/r/onboarding/@${commit}/two-columns-short/ (onboarding@${commit}/build/1)`,
      );
      expect(rowAula).toBe(`    aula ${row} (the app is on ${VERSION})`);
    }
    const broken = await listed("finance", "broken");
    expect(broken).toContain("the build failed");
    expect(broken).toContain("aula build failed");
    expect(broken).toContain("a broken chapter");
    expect(broken).not.toContain(APP);
    expect(
      (
        await fetch(preview("broken", "two-columns"), {
          redirect: "manual",
          headers: { Cookie: `aula-session=${session}` },
        })
      ).status,
    ).toBe(404);
    const mute = await listed("finance", "mute");
    expect(mute).toContain("aula build failed");
    expect(mute).toContain("Cloudflare AI (@cf/deepgram/aura-2-en)");
    expect(mute).toMatch(/the dev AI fails the text "[^"]*it owes xyzzy deposits\."/);
    expect(mute).not.toContain(APP);
    // Each cue that a build made is in R2, and a build of the same cues again calls no model.
    const enCalls = aiCalls();
    expect(enCalls.some(({ text }) => text.includes("it owes deposits."))).toBe(true);
    expect(enCalls.length).toBeGreaterThan(0);
    for (const call of enCalls) {
      expect(call.model).toBe("@cf/deepgram/aura-2-en");
      expect(call.speaker).toBe("pandora");
      expect(call.input).toMatchObject({ encoding: "linear16", container: "wav" });
    }
    // A repository of another language fails before aula build.
    const portuguese = await listed("finance", "portuguese");
    expect(portuguese).toContain(
      "the repository is in pt-BR: this app builds repositories in en (language en of aula-cloud.jsonc)",
    );
    expect(portuguese).not.toContain("aula build failed");
    // A hosted file with other bytes fails the build before it passes, and R2 does not keep it.
    const zoey = await listed("finance", "zoey");
    expect(zoey).toContain("hosted files failed");
    const wrong = new RegExp(`${cloud.host.url}(\\S+/([0-9a-f]{64}/[^/\\s]+)) does not have its SHA-256`).exec(zoey);
    expect(wrong, zoey).not.toBeNull();
    expect(r2Has(app, `hosted/${wrong?.[2] ?? ""}`)).toBe(false);
    expect(zoey).not.toContain(APP);
    // The other builds got no hosted file of the first build from aula's host, and stored no
    // player: they have the player bytes of the first build. Each row of the build contract
    // stores the player of its aula.
    for (const path of firstHosted) expect(asked(path), path).toBe(1);
    expect(storedPlayers()).toHaveLength(1 + CONTRACT_ROWS.length);
  });

  await test.step("the builds list has the passed and failed states, and a failed build names its step", async () => {
    const html = await writerHtml(session, "/builds");
    expect(html).toContain('"state":"passed"');
    expect(html).toContain('"state":"failed"');
    expect(html).toContain('"step":"aula build"');
  });

  await test.step("with no route to aula.lucasavila.com, a repository whose cloud is the app checks with the hosted files of the app", async () => {
    // A repository of two-columns whose aula.json names the app as its cloud, with the packages of the
    // fixtures, and an empty asset cache: the CLI must download the voice weights.
    const root = join(temp.path, "cloud-root");
    await cp(join(ROOT, "fixtures/two-columns"), join(root, "two-columns"), { recursive: true });
    await symlink(join(ROOT, "fixtures/node_modules"), join(root, "node_modules"));
    await writeFile(join(root, "package.json"), JSON.stringify({ name: "cloud-root", private: true, type: "module" }));
    await writeFile(
      join(root, "aula.json"),
      JSON.stringify({ entry: "./index.ts", theme: "./theme.ts", language: "en", cloud: APP }),
    );
    await writeFile(join(root, "theme.ts"), "const theme = {};\nexport default theme;\n");
    await writeFile(join(root, "index.ts"), 'export { default } from "./two-columns/index.ts";\n');
    const cache = join(temp.path, "cloud-cache");
    const env = { ...OFFLINE, AULA_CACHE: cache };
    const blocked = spawnSync(
      process.execPath,
      ["-e", 'fetch("https://aula.lucasavila.com/").then(() => process.exit(0), () => process.exit(3))'],
      { env, timeout: 30_000 },
    );
    expect(blocked.status).toBe(3);
    const aula = (...args: string[]) => {
      const done = spawnSync(process.execPath, [CLI, ...args], { cwd: root, env, encoding: "utf8", timeout: 300_000 });
      expect(done.status, done.stdout + done.stderr).toBe(0);
    };
    aula("check");
    expect(existsSync(join(cache, hostedSha256, hostedName))).toBe(true);
  });

  await test.step("code in the Container reaches only npm's registry and the hosted files of R2", async () => {
    const egress = await listed("finance", "egress");
    expect(egress).toContain("npm ci failed");
    for (const line of [
      "GET https://example.com/ blocked",
      "GET http://example.com/ blocked",
      "GET http://1.1.1.1/ blocked",
      "GET https://1.1.1.1/ blocked",
      "TCP 1.1.1.1:80 blocked",
      "TCP github.com:22 blocked",
      "GET https://registry.npmjs.org/left-pad 200",
      "PUT https://registry.npmjs.org/left-pad 403",
      "GET https://aula.lucasavila.com/ 403",
      `GET https://aula.lucasavila.com/aula-voice/models/aula-voice/${"0".repeat(64)}/aula-voice.avw 404`,
      `GET ${hostedUrl} 200 ${hostedSha256}`,
      "POST http://source/finance.git/git-receive-pack 403",
    ]) {
      expect(egress, line).toContain(line);
    }
  });

  await test.step("git only grows: a force push, a deletion, a tag and other history on a taken draft name are refused", async () => {
    const egress = commits["egress"] ?? "";
    // A force push: the draft's head is not in the history of the new commit.
    gitOk(work, "switch", "egress");
    gitOk(work, "commit", "--amend", "-m", "egress, rewritten");
    const forced = git(work, "push", "--force", "origin", "egress");
    expect(forced.status).not.toBe(0);
    expect(forced.output).toContain(`! [remote rejected] egress -> egress ${taken("egress")}`);
    // Other history on a taken name: a draft of another person with the same name.
    gitOk(work, "switch", "--orphan", "other-person");
    await writeFile(join(work, "other.txt"), "another draft\n");
    gitOk(work, "add", "other.txt");
    gitOk(work, "commit", "-m", "another draft");
    const other = git(work, "push", "--force", "origin", "HEAD:refs/heads/portuguese");
    expect(other.status).not.toBe(0);
    expect(other.output).toContain(`! [remote rejected] HEAD -> portuguese ${taken("portuguese")}`);
    gitOk(work, "switch", "-f", "maria/two-columns");
    // A deletion, and a ref that is not a draft.
    const deleted = git(work, "push", "origin", ":egress");
    expect(deleted.status).not.toBe(0);
    expect(deleted.output).toContain("! [remote rejected] egress (a draft is never deleted: close it in the app)");
    const tag = git(work, "push", "origin", "HEAD:refs/tags/v1");
    expect(tag.status).not.toBe(0);
    expect(tag.output).toContain("(push a draft: a ref of refs/heads/)");
    expect(refOf(work, "refs/heads/egress")).toBe(egress);
    expect(refOf(work, "refs/heads/portuguese")).toBe(commits["portuguese"] ?? "");
    expect(refOf(work, "refs/tags/v1")).toBe("");
  });

  await test.step("a project pinned to 0.41.0 of npm is refused with the one-line aula build error", async () => {
    // The real 0.41.0, as a row of the build contract gets its aula: it has no aula build.
    const olderSource = await testRepository(temp.path, "0.41.0", "legacy", ONBOARDING);
    const remote = await remoteGit(bearer, "legacy");
    const legacy = join(temp.path, "legacy");
    gitShellOk(temp.path, remote.command);
    await cp(olderSource, legacy, { recursive: true });
    gitOk(legacy, "switch", "-c", "old");
    gitOk(legacy, "add", ".");
    gitOk(legacy, "commit", "-m", "older aula");
    gitOk(legacy, "push", "origin", "old");
    const olderCommit = gitOk(legacy, "rev-parse", "HEAD");
    const refused = `aula 0.41.0 has no aula build: use aula ${FIRST_AULA} or later`;
    await expect
      .poll(
        async () => {
          const line = await listed("legacy", "old");
          return line.includes(": building") ? "" : line;
        },
        { timeout: 180_000, intervals: [2000] },
      )
      .toContain(refused);
    const olderList = await listed("legacy", "old");
    expect(olderList).toContain("the build failed");
    expect(olderList).toContain(`    ${refused}`);
    expect(olderList).not.toContain(`${APP}/r/legacy/@`);
    expect(r2Has(app, `jobs/legacy@${olderCommit}/build/1.snapshot.json`)).toBe(false);
    expect(r2Has(app, `jobs/legacy@${olderCommit}/build/1.diff.json`)).toBe(false);
    const branchHtml = await writerHtml(session, "/projects/legacy/drafts/old");
    expect(branchHtml).toContain(refused);
    const commitHtml = await writerHtml(session, `/projects/legacy/commit/${olderCommit}`);
    expect(commitHtml).toContain(refused);
    const refusedPublish = await tool(bearer, "publish", { repository: "legacy", draft: "old", commit: olderCommit });
    expect(refusedPublish.refused).toBe(true);
    expect(refusedPublish.text).toContain("failed its build");
  });

  await test.step("limits: a build over the limit is refused, an empty commit after the hour builds, and a token over the limit gets HTTP 429", async () => {
    // The pages of a refused build need the web app signed in (tests/cloud-app.spec.ts tests the
    // sign-in). After the builds: the browser is idle while their Containers stop.
    await signInPage(page);
    await dev[Symbol.asyncDispose]();
    await setLimits(app, LOW_LIMITS);
    dev = await wranglerDev(app, "wrangler-dev-limits.log", cloud.host.url);
    const email = "alice@example.com";
    // A new push over buildsPerPersonPerHour (1): the builds of alice in the last hour are over it.
    gitOk(work, "switch", "-c", "limits/refused", base);
    await writeFile(join(work, "limits.txt"), "over the limit\n");
    gitOk(work, "add", "limits.txt");
    gitOk(work, "commit", "-m", "over the limit");
    gitOk(work, "push", "origin", "limits/refused");
    const refusedCommit = gitOk(work, "rev-parse", "HEAD");
    commits["limits/refused"] = refusedCommit;
    await expect
      .poll(async () => (await listed("finance", "limits/refused")).split("\n")[0] ?? "", { timeout: 60_000 })
      .toContain(": the build was refused");
    const refused = await listed("finance", "limits/refused");
    expect(refused).toContain(`Build limit reached: 1 build in one hour (buildsPerPersonPerHour) for ${email}.`);
    expect(refused).toContain(`The commit ${refusedCommit.slice(0, 7)} was not built. After `);
    expect(refused).toMatch(/The commit [0-9a-f]{7} was not built\. After \d\d:\d\d, push a new commit to build it:/);
    expect(refused).toContain('git commit --allow-empty -m "Build again" && git push');
    expect(refused).not.toContain("/r/finance/@");
    expect(r2Has(app, `jobs/finance@${refusedCommit}/build/1.json`)).toBe(true);
    expect(r2Has(app, `running/finance/${refusedCommit}.json`)).toBe(false);
    expect(
      d1Rows(
        app,
        `SELECT state FROM jobs WHERE project = 'finance' AND "commit" = '${refusedCommit}' AND id = 'finance@${refusedCommit}/build/1'`,
      )[0]?.["state"],
    ).toBe("refused");
    // The job page, the draft page and the commit page show the state and the message.
    expect(await writerHtml(session, `/repositories/finance/jobs/${refusedCommit}/build/1`)).toContain(
      '"state":"refused"',
    );
    await page.goto(`${APP}/projects/finance/drafts/limits/refused`);
    await expect(page.getByText("refused", { exact: true }).first()).toBeVisible();
    await expect(
      page
        .locator("pre")
        .filter({ hasText: `Build limit reached: 1 build in one hour (buildsPerPersonPerHour) for ${email}.` })
        .first(),
    ).toBeVisible();
    await page.goto(`${APP}/projects/finance/commit/${refusedCommit}`);
    await expect(
      page
        .locator("pre")
        .filter({ hasText: `Build limit reached: 1 build in one hour (buildsPerPersonPerHour) for ${email}.` })
        .first(),
    ).toBeVisible();

    // An empty commit after the hour (age the rows of D1 instead of waiting an hour) builds.
    const old = new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString();
    d1Execute(app, `UPDATE jobs SET started_at = '${old}' WHERE pushed_by = '${email}' AND state <> 'refused'`);
    gitOk(work, "commit", "--allow-empty", "-m", "Build again");
    gitOk(work, "push", "origin", "limits/refused");
    const afterHour = gitOk(work, "rev-parse", "HEAD");
    commits["limits/refused"] = afterHour;
    await expect
      .poll(
        async () => {
          const line = (await listed("finance", "limits/refused")).split("\n")[0] ?? "";
          return line.includes(": building") ? "" : line;
        },
        { timeout: 180_000, intervals: [2000] },
      )
      .toContain(`@${afterHour}: ${APP}/r/finance/@${afterHour}/two-columns/`);

    // A retried job counts as a start of its kind for buildsPerPersonPerHour: age the builds again
    // so the retry is allowed, and the next retry is refused by the limit.
    d1Execute(app, `UPDATE jobs SET started_at = '${old}' WHERE pushed_by = '${email}' AND state <> 'refused'`);
    const retried = await tool(bearer, "retry", { job: `finance@${afterHour}/build/1` });
    expect(retried.refused, retried.text).toBe(false);
    expect(retried.text).toContain(`build 2 of finance@${afterHour} passed (finance@${afterHour}/build/2)`);
    expect(retried.text).toContain(`${APP}/r/finance/@${afterHour}/two-columns/`);
    const retriedJob = d1Rows(app, `SELECT state, pushed_by FROM jobs WHERE id = 'finance@${afterHour}/build/2'`)[0];
    expect(retriedJob).toEqual({ state: "passed", pushed_by: email });
    const refusedRetry = await tool(bearer, "retry", { job: `finance@${afterHour}/build/1` });
    expect(refusedRetry.refused, refusedRetry.text).toBe(true);
    expect(refusedRetry.text).toContain(
      `Build limit reached: 1 build in one hour (buildsPerPersonPerHour) for ${email}.`,
    );
    expect(d1Rows(app, `SELECT state, pushed_by FROM jobs WHERE id = 'finance@${afterHour}/build/3'`)[0]).toEqual({
      state: "refused",
      pushed_by: email,
    });
    expect((await listed("finance", "limits/refused")).split("\n")[0]).toContain(
      `@${afterHour}: ${APP}/r/finance/@${afterHour}/two-columns/`,
    );

    // A write token of remote over tokensPerPersonPerHour (1) gets HTTP 429 with the time. The
    // tokens of the steps before are in the hour: age them, as the builds above.
    d1Execute(app, `UPDATE starts SET at = at - ${String(2 * 60 * 60 * 1000)} WHERE person = '${email}'`);
    const remote = { name: "remote", arguments: { repository: "finance" } };
    expect((await mcp(bearer, "tools/call", remote)).status).toBe(200);
    const refusedToken = await mcp(bearer, "tools/call", remote);
    expect(refusedToken.status).toBe(429);
    const tokenRefused = await refusedToken.text();
    expect(tokenRefused).toContain(
      `Token limit reached: 1 write token in one hour (tokensPerPersonPerHour) for ${email}.`,
    );
    expect(tokenRefused).toMatch(/Try again after \d\d:\d\d\./);
  });
});
