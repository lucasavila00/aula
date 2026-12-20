// What the three tests of aula-cloud share (tests/cloud.spec.ts, tests/cloud-app.spec.ts and
// tests/cloud-drafts.spec.ts): the install of the app with the packed packages of this checkout,
// the repositories of the tests in git, the drafts that they push, and the helpers that read the
// app. Each test runs in a CI job of its own, with an install of its own: a test after the first
// pushes the drafts that it needs (seed) and waits for their builds, all at the same time.
import { spawnSync } from "node:child_process";
import { createHash, createHmac, randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { cp, mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import process from "node:process";

import { type BrowserContext, expect, type Locator, type Page } from "@playwright/test";
import { CONTRACT_AULA } from "aula-cloud-core";

import {
  APP,
  CLIENT_SECRET,
  type CloudFixture,
  findHosted,
  GENERATED_CONFIG,
  install,
  ISSUER,
  mcp,
  ROOT,
  run,
  signIn,
  webSession,
  wrangler,
} from "./cloud-setup.ts";
import { FIXTURES_SITE } from "./sites.ts";

/** A test of the cloud groups takes about 4 minutes in CI. Its limit stops a hang with its trace
 * and the name of its step, before the `globalTimeout` of playwright.config.ts (8.5 minutes, with
 * the fixture `cloud`) and the limit of the CI step (9 minutes). */
export const CLOUD_TEST_TIMEOUT = 6 * 60_000;

/** The version of aula of this checkout: the app is on it. */
export const VERSION = String(
  Reflect.get(Object(JSON.parse(readFileSync(join(ROOT, "packages/aula/package.json"), "utf8"))), "version"),
);

/** Whether version `a` is older than `b` (`x.y.z`). */
const older = (a: string, b: string): boolean => a.localeCompare(b, "en", { numeric: true }) < 0;

/** The rows of the build contract (ADR 36): the first and the last released aula of each contract
 * (CONTRACT_AULA of aula-cloud-core), from npm, that are older than this checkout. The aula of
 * this checkout is the row "Current": the other builds of the test. */
export const CONTRACT_ROWS = [
  ...new Set(Object.values(CONTRACT_AULA).flatMap((aula) => (aula == null ? [] : [aula.first, aula.last]))),
].filter((version) => older(version, VERSION));

/** The draft of the repository "onboarding" that builds with the released aula `version`. */
export const rowDraft = (version: string): string => `aula-${version}`;

/** The limits of the install of the tests: they make many builds and MCP calls. The first test
 * tests the limits themselves in a step of its own, with low limits. */
const HIGH_LIMITS = {
  buildsPerPersonPerHour: 1000,
  buildsAtOnce: 16,
  tokensPerPersonPerHour: 1000,
  toolCallsPerPersonPerHour: 1_000_000,
};

/** What a build gave to Cloudflare AI: `DevAI` of `aula-cloud wrangler --dev` logs each call. */
interface AiCall {
  readonly model: string;
  readonly speaker: string | null | undefined;
  readonly text: string;
  readonly input: Readonly<Record<string, unknown>>;
}

/** The calls that the builds gave to Cloudflare AI in `log`, the output of `wrangler dev`. */
export const aiCallsIn = (log: string): AiCall[] =>
  log
    .split("\n")
    .filter((line) => line.includes('"message":"aula-cloud dev AI call"'))
    .map((line) => {
      const logged: unknown = JSON.parse(line.slice(line.indexOf("{")));
      const field = (name: string): unknown => Reflect.get(Object(logged), name);
      const speaker = field("speaker");
      const input = field("input");
      return {
        model: String(field("model")),
        speaker: typeof speaker === "string" ? speaker : null,
        text: String(field("text")),
        input: input != null && typeof input === "object" ? Object.fromEntries(Object.entries(input)) : {},
      };
    });

/** The players that the Worker stored in `log`, the output of `wrangler dev`: the id and the
 * number of new blobs of each. */
export const storedPlayersIn = (log: string): { player: string; blobs: number }[] =>
  log
    .split("\n")
    .filter((line) => line.includes('"message":"aula-cloud store player"'))
    .map((line) => {
      const logged: unknown = JSON.parse(line.slice(line.indexOf("{")));
      return {
        player: String(Reflect.get(Object(logged), "player")),
        blobs: Number(Reflect.get(Object(logged), "blobs")),
      };
    });

/** A request of an action of the web app, with the origin, the optional session cookie and the
 * JSON body that it needs. */
export const actionAs = (
  session: string | null | undefined,
  path: string,
  method: string,
  body?: object | null | undefined,
) =>
  fetch(`${APP}${path}`, {
    method,
    redirect: "manual",
    headers: {
      Origin: APP,
      ...(session == null ? {} : { Cookie: `aula-session=${session}` }),
      ...(body == null ? {} : { "Content-Type": "application/json" }),
    },
    ...(body == null ? {} : { body: JSON.stringify(body) }),
  });

/** Runs SQL on the local D1 database of `app` and gives its rows. `wrangler d1 execute` does not
 * read the redirected config of `.wrangler/deploy/config.json`, unlike `wrangler dev`, so name
 * the generated config and the local state that `wrangler dev` uses. */
export function d1Rows(app: string, sql: string): Record<string, unknown>[] {
  const output = wrangler(app, [
    "d1",
    "execute",
    "DB",
    "--local",
    "--json",
    "--config",
    GENERATED_CONFIG,
    "--persist-to",
    ".wrangler/state",
    "--command",
    sql,
  ]);
  const parsed: unknown = JSON.parse(output);
  const first: unknown = Array.isArray(parsed) ? parsed[0] : parsed;
  const results: unknown = Reflect.get(Object(first), "results");
  return Array.isArray(results)
    ? results.flatMap((row) =>
        row != null && typeof row === "object" ? [Object.fromEntries(Object.entries(row))] : [],
      )
    : [];
}

/** Runs SQL on the local D1 database of `app`, as `d1Rows` does. */
export function d1Execute(app: string, sql: string): void {
  wrangler(app, [
    "d1",
    "execute",
    "DB",
    "--local",
    "--json",
    "--config",
    GENERATED_CONFIG,
    "--persist-to",
    ".wrangler/state",
    "--command",
    sql,
  ]);
}

/** The HTML of a page of the web app, with the session cookie `session`. */
export async function writerHtml(session: string, path: string): Promise<string> {
  const answer = await fetch(`${APP}${path}`, { headers: { Cookie: `aula-session=${session}` } });
  expect(answer.status, path).toBe(200);
  return await answer.text();
}

/** The JSON object at `key` of the local R2 of `app`. */
export function r2Json(app: string, key: string): unknown {
  return JSON.parse(wrangler(app, ["r2", "object", "get", `aula-cloud-bundles/${key}`, "--pipe", "--local"]));
}

/** A token of `claims`, signed as the app signs one (token.ts of aula-cloud-worker). */
export function signedToken(claims: object): string {
  const payload = Buffer.from(JSON.stringify(claims)).toString("base64url");
  return `${payload}.${createHmac("sha256", CLIENT_SECRET).update(payload).digest("base64url")}`;
}

/** The published link of a video of the repository of the test. */
export const published = (video: string) => `${APP}/r/finance/${video}/`;

/** The frame URL of the video page at `link`, from its Inertia props, with `session`. */
export async function frameUrlOf(link: string, session: string): Promise<string> {
  const answer = await fetch(link, {
    headers: { "X-Inertia": "true", Cookie: `aula-session=${session}` },
  });
  expect(answer.status, link).toBe(200);
  const data: unknown = await answer.json();
  const props = Reflect.get(Object(data), "props");
  const frame = Reflect.get(Object(props), "frame");
  if (typeof frame !== "string") throw new Error(`the page ${link} has no frame URL`);
  return frame;
}

/** The files of the repository in git, in the work tree of a clone. */
export const COLUMNS = "two-columns/index.ts";
export const SHORT = "two-columns-short/index.ts";
export const CHAPTER = "two-columns/a-bank-in-two-columns.ts";

/** Code of a video that posts a call of the tool publish to `parent`, `parent.parent` and `top`. */
const INTRUDER = `const intruder: Record<string, { postMessage?: (message: unknown, origin: string) => void; parent?: { postMessage?: (message: unknown, origin: string) => void } } | undefined> = Object(globalThis);
const publishCall = { jsonrpc: "2.0", id: 404, method: "tools/call", params: { name: "publish", arguments: { repository: "finance", draft: "carol/columns", commit: "HEAD" } } };
for (const target of [intruder["parent"], intruder["parent"]?.parent, intruder["top"]]) target?.postMessage?.(publishCall, "*");
`;

/** The entry of the repository "finance": a series of two videos. */
const FINANCE = [
  'import { AulaSeries } from "@beff/aula";',
  'import twoColumns from "./two-columns/index.ts";',
  'import twoColumnsShort from "./two-columns-short/index.ts";',
  "",
  'export default AulaSeries({ id: "finance", title: "Finance", description: "Two videos.", videos: [twoColumns, twoColumnsShort] });',
  "",
].join("\n");

/** The entry of the repository "onboarding": one video, two-columns-short with another title. */
export const ONBOARDING = 'import video from "./two-columns-short/index.ts";\n\nexport default video;\n';

/** The packed aula and CLI of this checkout (no version of them is on npm), put into the local R2 of
 * the install `app` as hosted files: the Worker serves them to the Container at `origin`,
 * as it serves npm's registry. Gives the path and the URL of each. */
async function hostPacked(app: string, origin: string, packed: { aula: string; cli: string }) {
  const hosted: Record<string, { path: string; url: string }> = {};
  for (const [name, path] of [
    ["aula", packed.aula],
    ["aula-cli", packed.cli],
  ] as const) {
    const sha256 = createHash("sha256")
      .update(await readFile(path))
      .digest("hex");
    wrangler(app, [
      "r2",
      "object",
      "put",
      `aula-cloud-bundles/hosted/${sha256}/${name}.tgz`,
      "--file",
      path,
      "--local",
    ]);
    hosted[name] = { path, url: `${origin}/npm/${sha256}/${name}.tgz` };
  }
  return hosted;
}

/** The pin of aula-voice's weight file of the site of the fixtures (its page data). */
function weightsOfFixtures(): { url: string; sha256: string; name: string } {
  const html = readFileSync(join(FIXTURES_SITE, "index.html"), "utf8");
  const data: unknown = JSON.parse(
    /<script id="aula-page" type="application\/json">(.*?)<\/script>/.exec(html)?.[1] ?? "{}",
  );
  const weights: unknown = Reflect.get(Object(data), "weights");
  const field = (key: string) => String(Reflect.get(Object(weights), key));
  return { url: `${field("host")}${field("sha256")}/${field("name")}`, sha256: field("sha256"), name: field("name") };
}

/** The aula and CLI of a test repository: a version on npm, or the packed ones of this checkout
 * at their hosted URLs (hostPacked). */
type RepositoryAula = string | Record<string, { path: string; url: string }>;

/** A repository `name` in `folder` of the videos of the fixtures two-columns and two-columns-short,
 * with the entry `entry`, the example kit, and its package-lock.json, whose aula and CLI are the
 * version `aula` of npm (its integrity in the lock file pins it), or the packed ones at their URLs:
 * what Claude pushes. Gives its folder. */
export async function testRepository(
  folder: string,
  aula: RepositoryAula,
  name: string,
  entry: string,
): Promise<string> {
  const repository = join(folder, `${name}-repository`);
  const hosted = typeof aula === "string" ? {} : aula;
  // The lock file is made from a copy of the packed files, then names their URLs.
  await mkdir(join(repository, "vendor"), { recursive: true });
  for (const [file, { path }] of Object.entries(hosted)) await cp(path, join(repository, `vendor/${file}.tgz`));
  for (const video of ["two-columns", "two-columns-short"]) {
    await cp(join(ROOT, "fixtures", video), join(repository, video), { recursive: true });
  }
  const kit = join(ROOT, "examples/example-kit");
  for (const file of await readdir(kit)) {
    if (file.endsWith(".ts")) await cp(join(kit, file), join(repository, "example-kit", file));
  }
  await writeFile(
    join(repository, "example-kit/package.json"),
    JSON.stringify({ name: "example-kit", private: true, type: "module", exports: { ".": "./index.ts" } }),
  );
  await writeFile(
    join(repository, "aula.json"),
    '{\n  "entry": "./index.ts",\n  "theme": "./theme.ts",\n  "language": "en",\n  "bundle": { "voices": ["phonon/maeve"] }\n}\n',
  );
  await writeFile(join(repository, "theme.ts"), "const theme = {};\nexport default theme;\n");
  await writeFile(join(repository, "index.ts"), entry);
  const manifest = {
    name,
    private: true,
    type: "module",
    dependencies: {
      "@beff/aula": typeof aula === "string" ? aula : "file:vendor/aula.tgz",
      "@beff/aula-cli": typeof aula === "string" ? aula : "file:vendor/aula-cli.tgz",
      "example-kit": "file:example-kit",
    },
  };
  await writeFile(join(repository, "package.json"), JSON.stringify(manifest, null, 2) + "\n");
  await writeFile(join(repository, ".gitignore"), "node_modules/\n");
  run("npm", ["install", "--package-lock-only", "--no-audit", "--no-fund"], repository);
  for (const file of ["package.json", "package-lock.json"]) {
    let text = await readFile(join(repository, file), "utf8");
    for (const [packed, { url }] of Object.entries(hosted)) text = text.replaceAll(`file:vendor/${packed}.tgz`, url);
    await writeFile(join(repository, file), text);
  }
  await rm(join(repository, "vendor"), { recursive: true });
  // A file of 2 MiB that does not compress: a push over 1 MiB.
  await writeFile(join(repository, "recording.bin"), randomBytes(2 * 1024 * 1024));
  return repository;
}

/** An install of the app in `temp`, as the tests use it, before its `wrangler dev`: the packed
 * @beff/aula-cloud with high limits, the page of the test served aula's hosted files from the
 * local fixture assets, the packed aula and CLI in R2, and the work trees of the repositories
 * "finance" and "onboarding" (`source` and `onboardingSource`), not yet in git. */
export async function openApp(page: Page, cloud: CloudFixture, temp: string) {
  // The packages at this checkout's version, packed (the fixture `cloud`): aula and its CLI for the
  // repositories in git (built while the app installs), the player and aula-cloud for the app.
  const { packed } = cloud;
  const aulaCli = packed.aulaCli();
  const app = join(temp, "videos-app");
  await install(app, packed.cloud, HIGH_LIMITS);
  const weights = weightsOfFixtures();
  // The built pages load the voice weights and other hosted files from aula's host. Serve them
  // from the local fixture assets, so the browser never needs the external host.
  await page.context().route("https://aula.lucasavila.com/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    const match = /\/([0-9a-f]{64})\/([^/]+)$/.exec(path);
    const file = match == null ? null : findHosted(`${match[1] ?? ""}/${match[2] ?? ""}`);
    if (file == null) {
      await route.fulfill({
        status: 404,
        headers: { "Access-Control-Allow-Origin": "*", "Cross-Origin-Resource-Policy": "cross-origin" },
        body: "not found\n",
      });
      return;
    }
    await route.fulfill({
      status: 200,
      headers: {
        "Access-Control-Allow-Origin": "*",
        "Cross-Origin-Resource-Policy": "cross-origin",
        "Cache-Control": "public, max-age=31536000, immutable",
      },
      body: await readFile(file),
    });
  });
  const hosted = await hostPacked(app, new URL(weights.url).origin, await aulaCli);
  const source = await testRepository(temp, hosted, "finance", FINANCE);
  const onboardingSource = await testRepository(temp, hosted, "onboarding", ONBOARDING);
  const short = join(onboardingSource, SHORT);
  await writeFile(short, (await readFile(short, "utf8")).replace("say`Two Columns Short`", "say`Your First Week`"));
  const keycloakServer = await cloud.issuer;
  // Keycloak's own start time, for the log of CI.
  console.log(/Keycloak .* started in [\d.]+s/.exec(keycloakServer.output)?.[0]);
  return { app, weights, source, onboardingSource };
}

/** The answer of the tool `name`: its text, and whether it refused. */
export async function tool(bearer: string, name: string, args: object): Promise<{ text: string; refused: boolean }> {
  const answer = await mcp(bearer, "tools/call", { name, arguments: args });
  expect(answer.status).toBe(200);
  const body = await answer.text();
  // A JSON answer, or a stream of server-sent events with one message.
  const json =
    body
      .split("\n")
      .find((line) => line.startsWith("data: "))
      ?.slice("data: ".length) ?? body;
  const result: unknown = Reflect.get(Object(JSON.parse(json)), "result");
  const content: unknown = Reflect.get(Object(result), "content");
  const text = Array.isArray(content) ? String(Reflect.get(Object(content[0]), "text")) : "";
  return { text, refused: Reflect.get(Object(result), "isError") === true };
}

/** The git URL, write token and clone command that the tool `remote` gives for `repository`. The
 * URL is plain, and the token is in the Authorization header of the command. */
export async function remoteGit(
  bearer: string,
  repository: string,
): Promise<{ url: string; token: string; command: string }> {
  const { text, refused } = await tool(bearer, "remote", { repository });
  expect(refused, text).toBe(false);
  const url = new RegExp(`${APP}/git/${repository}\\.git`).exec(text)?.[0];
  if (url == null) throw new Error(`the tool remote gave no git URL: ${text}`);
  const command = /^git clone -c .+$/m.exec(text)?.[0];
  if (command == null) throw new Error(`the tool remote gave no clone command: ${text}`);
  const writeToken = /Authorization: Bearer ([^"]+)"/.exec(command)?.[1];
  if (writeToken == null) throw new Error(`the clone command of remote has no write token: ${text}`);
  expect(url).not.toContain("@");
  expect(url).not.toContain(writeToken);
  expect(command).toContain(`http.${APP}/git/.extraHeader="Authorization: Bearer ${writeToken}"`);
  return { url, token: writeToken, command };
}

/** The environment of `git` in `cwd`, with no config of this machine or of a person: the
 * clone command of `remote` sets the user.name and user.email of each clone. */
function gitEnv() {
  return {
    ...process.env,
    GIT_CONFIG_GLOBAL: "/dev/null",
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_TERMINAL_PROMPT: "0",
  };
}

/** `git` in `cwd`, with no config of this machine: its exit code and its output. */
export function git(cwd: string, ...args: string[]): { status: number | null | undefined; output: string } {
  const done = spawnSync("git", args, { cwd, env: gitEnv(), encoding: "utf8", timeout: 60_000 });
  return { status: done.status, output: done.stdout + done.stderr };
}

/** `git` that must succeed: its standard output, trimmed. */
export function gitOk(cwd: string, ...args: string[]): string {
  const { status, output } = git(cwd, ...args);
  expect(status, `git ${args.join(" ")}\n${output}`).toBe(0);
  return output.trim();
}

/** A shell script that runs a command the tool `remote` gave, in `cwd`. */
function gitShell(cwd: string, script: string): { status: number | null | undefined; output: string } {
  const done = spawnSync("sh", ["-c", script], { cwd, env: gitEnv(), encoding: "utf8", timeout: 60_000 });
  return { status: done.status, output: done.stdout + done.stderr };
}

/** A shell script that runs a git command: its standard output, trimmed. */
export function gitShellOk(cwd: string, script: string): string {
  const { status, output } = gitShell(cwd, script);
  expect(status, `${script}\n${output}`).toBe(0);
  return output.trim();
}

/** The ref `ref` of the repository in `cwd`, as git lists it ("" when there is none). */
export const refOf = (cwd: string, ref: string) => git(cwd, "ls-remote", "origin", ref).output.split("\t")[0] ?? "";
/** The commit of main of the repository in `cwd`, fetched: its parents and its message. */
export const mainVersion = (cwd: string) => {
  gitOk(cwd, "fetch", "origin", "main");
  const [commit = "", ...parents] = gitOk(cwd, "rev-list", "--parents", "-n", "1", "FETCH_HEAD").split(" ");
  return { commit, parents, message: gitOk(cwd, "log", "-1", "--format=%B", "FETCH_HEAD") };
};
/** The tree of a commit of the repository in `cwd`. */
export const tree = (cwd: string, commit: string) => gitOk(cwd, "rev-parse", `${commit}^{tree}`);

/** A string for the shell, in single quotes. */
export const shellQuote = (value: string): string => `'${value.replaceAll("'", `'\\''`)}'`;

/** The WCAG contrast of white text on an sRGB colour. */
const linear = (v: number) => (v / 255 <= 0.040_45 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4);
const onWhite = ([r = 0, g = 0, b = 0]: number[]) =>
  1.05 / (0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b) + 0.05);

/** Kumo's emphasis `button` ends its gradient on the colour of `token`, and its white text is
 * 4.5:1 or more on the top and the bottom of the gradient, at rest and on hover (ADR 37). */
export const expectWhiteText = async (button: Locator, token: string) => {
  const colours = () =>
    button.evaluate((element, name) => {
      // oxlint-disable-next-line unicorn/consistent-function-scoping -- the page runs this function, with only its own scope
      const rgb = (colour: string): number[] => {
        const canvas = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
        if (!canvas) throw new Error("no canvas");
        canvas.fillStyle = colour;
        canvas.fillRect(0, 0, 1, 1);
        return [...canvas.getImageData(0, 0, 1, 1).data].slice(0, 3);
      };
      const gradient = getComputedStyle(element.querySelector('[aria-hidden="true"]') ?? element);
      return {
        text: rgb(getComputedStyle(element).color),
        end: rgb(getComputedStyle(document.body).getPropertyValue(name)),
        stops: [
          rgb(gradient.getPropertyValue("--tw-gradient-from")),
          rgb(gradient.getPropertyValue("--tw-gradient-to")),
        ],
      };
    }, token);
  const rest = await colours();
  await button.hover();
  const hover = await colours();
  for (const { text, end, stops } of [rest, hover]) {
    expect(text).toEqual([255, 255, 255]);
    expect(stops[1]).toEqual(end);
    for (const stop of stops) expect(onWhite(stop)).toBeGreaterThanOrEqual(4.5);
  }
};

/** The banner and the videos of a repository on the front page. */
export const section = (page: Page, repository: string) =>
  page.getByRole("listitem", { name: `Project ${repository}`, exact: true });

/** The web app in `page` signs in at Keycloak as alice. */
export async function signInPage(page: Page): Promise<void> {
  await page.goto(`${APP}/`);
  await page.waitForURL((url) => url.href.startsWith(`${ISSUER}/protocol/openid-connect/auth`));
  await page.locator("#username").fill("alice");
  await page.locator("#password").fill("alice");
  await page.locator("#kc-login").click();
  await page.waitForURL(`${APP}/`);
  await expect(page.getByText("alice@example.com")).toBeVisible();
}

/** An MCP client of alice in `context`, a browser context of its own: its access token, and the
 * session cookie of the web app of that context. */
export async function mcpClient(context: BrowserContext): Promise<{ bearer: string; session: string }> {
  const signed = await signIn(context);
  return { bearer: signed.access, session: await webSession(context) };
}

/** The repositories "finance" and "onboarding" in git, cloned in `temp` with the tool `remote`
 * of the MCP client `bearer`: the commit of each draft, and the helpers that push and read them. */
export function repositories(temp: string, bearer: string) {
  // The source in git: the repository "finance", cloned and pushed with real git through the
  // Worker. Each push to a branch is built in a Container (Docker, of `wrangler dev`).
  const work = join(temp, "finance");
  const main = () => git(work, "ls-remote", "origin", "refs/heads/main").output.split("\t")[0] ?? "";
  const commits: Record<string, string> = {};
  /** A branch of `from` with `change` applied, committed and pushed: its commit. */
  const branch = async (name: string, from: string, change: () => Promise<void>) => {
    gitOk(work, "switch", "-c", name, from);
    await change();
    gitOk(work, "add", ".");
    gitOk(work, "commit", "-m", name);
    gitOk(work, "push", "origin", name);
    commits[name] = gitOk(work, "rev-parse", "HEAD");
  };
  /** Replaces `from` with `to` in the file `path` of the work tree. */
  const edit = async (path: string, from: string, to: string) => {
    const text = await readFile(join(work, path), "utf8");
    expect(text).toContain(from);
    await writeFile(join(work, path), text.replace(from, to));
  };
  /** The line of `list` of a branch of a repository: its commit, then its links, its errors or
   * `building`. */
  const listed = async (repository: string, name: string): Promise<string> => {
    const { text } = await tool(bearer, "list", {});
    const all = text.split("\n");
    const start = all.findIndex((line) => line.startsWith(`${repository}: `));
    if (start === -1) return "";
    // The lines of the repository: up to the next line that is not indented (the next repository).
    const next = all.slice(start + 1).findIndex((line) => !line.startsWith(" "));
    const lines = all.slice(start + 1, next === -1 ? all.length : start + 1 + next);
    const at = lines.findIndex((line) => line.startsWith(`  ${name} @`));
    if (at === -1) return "";
    const rest = lines.slice(at + 1);
    const end = rest.findIndex((line) => !line.startsWith("    "));
    return [lines[at], ...rest.slice(0, end === -1 ? rest.length : end)].join("\n");
  };
  const preview = (name: string, video: string) => `${APP}/r/finance/@${commits[name] ?? ""}/${video}/`;
  /** The second repository, of one video. */
  const onboarding = join(temp, "onboarding");
  return { work, main, commits, branch, edit, listed, preview, onboarding };
}

type Repositories = ReturnType<typeof repositories>;

/** The drafts of finance that start from its first commit, and the change of each. Carol's chapter
 * also has code that asks every window above it to publish: the card of show plays it, and the
 * host gets no such call. */
export const DRAFTS = {
  "bob/columns": ({ edit }: Repositories) => edit(COLUMNS, "say`Two Columns`", "say`Two Columns by Bob`"),
  "carol/columns": async ({ edit }: Repositories) => {
    await edit(COLUMNS, "say`Two Columns`", "say`Two Columns by Carol`");
    await edit(CHAPTER, "export default AulaChapter(", `${INTRUDER}export default AulaChapter(`);
  },
  "alice/short": ({ edit }: Repositories) => edit(SHORT, "say`Two Columns Short`", "say`Two Columns Short by Alice`"),
  broken: ({ edit }: Repositories) =>
    edit(CHAPTER, "export default AulaChapter(", 'throw new Error("a broken chapter");\nexport default AulaChapter('),
  portuguese: ({ edit }: Repositories) => edit("aula.json", '"language": "en"', '"language": "pt-BR"'),
} as const;

/** The first commit of finance, on the draft maria/two-columns (the repository with
 * recording.bin, 2 MiB), pushed from a clone of `remote`: its commit. */
async function pushFirstCommit(
  repos: Repositories,
  temp: string,
  source: string,
  remote: { command: string },
): Promise<string> {
  const { work, commits } = repos;
  gitShellOk(temp, remote.command);
  await cp(source, work, { recursive: true });
  gitOk(work, "switch", "-c", "maria/two-columns");
  gitOk(work, "add", ".");
  gitOk(work, "commit", "-m", "two columns");
  gitOk(work, "push", "origin", "maria/two-columns");
  const base = gitOk(work, "rev-parse", "HEAD");
  commits["maria/two-columns"] = base;
  return base;
}

/** The repository "onboarding", cloned with `remote` of `bearer` and pushed: the draft
 * first-week from `onboardingSource`, and a draft of each row of `rows` of the build contract
 * from it, with that released aula from npm. Gives the commits. */
export async function pushOnboarding(
  repos: Repositories,
  bearer: string,
  temp: string,
  onboardingSource: string,
  rows: readonly string[],
): Promise<{ firstWeek: string; rowCommits: Record<string, string> }> {
  const { onboarding } = repos;
  const remote = await remoteGit(bearer, "onboarding");
  gitShellOk(temp, `${remote.command} ${shellQuote(onboarding)}`);
  expect(gitOk(onboarding, "remote", "get-url", "origin")).toBe(remote.url);
  await cp(onboardingSource, onboarding, { recursive: true });
  gitOk(onboarding, "switch", "-c", "first-week");
  gitOk(onboarding, "add", ".");
  gitOk(onboarding, "commit", "-m", "your first week");
  gitOk(onboarding, "push", "origin", "first-week");
  const firstWeek = gitOk(onboarding, "rev-parse", "HEAD");
  const rowCommits: Record<string, string> = {};
  for (const row of rows) {
    const rowSource = await testRepository(temp, row, `onboarding-${row}`, ONBOARDING);
    gitOk(onboarding, "switch", "-c", rowDraft(row), firstWeek);
    for (const file of ["package.json", "package-lock.json"]) await cp(join(rowSource, file), join(onboarding, file));
    gitOk(onboarding, "commit", "-am", `aula ${row}`);
    gitOk(onboarding, "push", "origin", rowDraft(row));
    rowCommits[row] = gitOk(onboarding, "rev-parse", "HEAD");
  }
  gitOk(onboarding, "switch", "first-week");
  return { firstWeek, rowCommits };
}

/** Waits until `list` gives each draft of `names` (repository and draft) and none is building.
 * Gives each line of a draft that was building, as `list` gave it. */
export async function untilBuilt(
  listed: Repositories["listed"],
  names: readonly (readonly [string, string])[],
): Promise<string[]> {
  const building: string[] = [];
  await expect
    .poll(
      async () => {
        const lines = await Promise.all(names.map(([repository, name]) => listed(repository, name)));
        const now = lines.filter((line) => line.includes(": building"));
        building.push(...now);
        return [...now, ...names.filter((_, at) => lines[at] === "").map(([, name]) => `${name}: not listed`)];
      },
      {
        timeout: 300_000,
        intervals: [2000],
      },
    )
    .toEqual([]);
  return building;
}

/** The state that a test after the first one starts with, pushed through the MCP tools and git as
 * the first test pushes it, and built: finance with its first commit on maria/two-columns
 * (`base`) and the drafts `drafts` from it, and onboarding with first-week and a draft of each of
 * `rows`. All the builds run at the same time. */
export async function seed(
  repos: Repositories,
  options: {
    bearer: string;
    temp: string;
    source: string;
    onboardingSource: string;
    drafts: readonly (keyof typeof DRAFTS)[];
    rows: readonly string[];
  },
): Promise<{ base: string; firstWeek: string; rowCommits: Record<string, string> }> {
  const { bearer, temp, drafts, rows } = options;
  const base = await pushFirstCommit(repos, temp, options.source, await remoteGit(bearer, "finance"));
  const { firstWeek, rowCommits } = await pushOnboarding(repos, bearer, temp, options.onboardingSource, rows);
  for (const name of drafts) await repos.branch(name, base, () => DRAFTS[name](repos));
  const names = [
    ["finance", "maria/two-columns"],
    ...drafts.map((name) => ["finance", name] as const),
    ["onboarding", "first-week"],
    ...rows.map((row) => ["onboarding", rowDraft(row)] as const),
  ] as const;
  await untilBuilt(repos.listed, names);
  // Each build passed and gives its links, but those that fail on purpose.
  for (const [repository, name] of names) {
    if (name === "broken" || name === "portuguese") continue;
    expect(await repos.listed(repository, name)).toContain(`${APP}/r/${repository}/@`);
  }
  return { base, firstWeek, rowCommits };
}
