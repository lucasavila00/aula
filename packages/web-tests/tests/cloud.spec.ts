import { execFile, spawnSync } from "node:child_process";
import { createHash, createHmac, randomBytes, randomUUID } from "node:crypto";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { cp, mkdtempDisposable, readFile, symlink, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import process from "node:process";
import { promisify } from "node:util";

import {
  type Browser,
  expect,
  type Frame,
  type FrameLocator,
  type Locator,
  type Page,
  type Request,
} from "@playwright/test";
import { faviconHref, type SiteList, VIEWS } from "aula-engine";

import {
  APP,
  type Cloud,
  endIssuerSession,
  ISSUER,
  MEDIA,
  mcp,
  ROOT,
  findHosted,
  signIn,
  webSession,
  test,
  appToken,
  CLIENT_SECRET,
  BAD_PROGRAM,
  git,
  gitOk,
  gitShellOk,
  remoteGit,
  tool,
  listening,
} from "../cloud-setup.ts";
import type { VideoProps } from "../../aula-cloud-client/src/generated/contract.ts";
import { wrongHashes } from "../../aula-cli/test/fixtures/hashed-names.ts";
import { copiedFixture } from "../../aula-cli/test/copied-fixture.ts";
import { AULA } from "../../aula-cli/test/program.ts";
import { expectPlayingVoice, press } from "../controls.ts";
import { HOSTED_ORIGIN } from "../hosts.ts";
import { plays } from "../host-page.ts";
import { rpc, showInHost } from "../mcp-host.ts";
import { fixtureSiteList, manifestUrl } from "../site-names.ts";
import { FIXTURES_SITE } from "../sites.ts";

// aula-cloud end to end, as a company runs it (../cloud-setup.ts): the Docker image of the server, with the
// voices of the image phonon-native-en and a local fake aula host that serves the hosted files of the asset cache.
// The server starts with no player and no hosted file: the first build gets each hosted file that its site
// names from the fake host one time, and the player of its aula from a fake npm registry one time, and the
// site plays from the files of the install.
// The app is the OAuth server of the MCP clients, and a real Keycloak (Docker, the
// realm of ../keycloak/) is its sign-in: a client registers, signs in, calls a tool, refreshes
// its token and calls again, and a refresh fails once the session at Keycloak ended.
// With no route to aula's host, the CLI of this checkout checks a repository whose
// aula.json has the app as its `cloud`, and downloads its hosted files from the app. Then real
// `git` pushes a repository of two videos of the fixtures (npm ci gets the packed aula and CLI
// from the fake npm registry) to branches with the clone command of `remote`, whose token is in an Authorization
// header and not in the URL. Each push is built: the test plays a preview link
// of `list`, sees the errors of a broken commit and of a repository of another language, the card of `show` in a host of MCP Apps
// (../mcp-host.ts: Open plays the commit), and Publish of the web app (no MCP tool publishes): each
// publish adds one squash commit to main, a version whose message parses (ADR 31), with the draft
// and its reviewed base. Git only grows: the guard refuses a force push,
// a deletion, a push of more than one ref, a push to a taken draft branch and a second draft with one commit. A second repository of one video, "onboarding", is
// built and published too. The web app signs in at Keycloak, creates a repository, lists the
// published videos of each repository, plays a video in a frame, shows a draft (a commit's builds,
// its build, its code diff, the links of its video and of the video of main), retries a build, publishes a
// draft (the History tab lists the version), closes a draft and archives a repository. The test
// keeps to the flow of the app: the tests of the crates check the parts (the grant, the
// diff of two snapshots, the limit messages), the Storybook the pages,
// and the player tests the playback. Only in Chromium: the other browsers play the same player in
// player-package.spec.ts.

/** The source of aula's mark: the favicon of the app. */
const MARK = readFileSync(join(ROOT, "packages/aula-engine/src/mark.svg"), "utf8");

/** The folder of the files of aula's CDN on aula's host. */
const CDN_FOLDER = "aula-cdn/";

/** The version of aula of this checkout: the app is on it. */
const VERSION = String(
  Reflect.get(Object(JSON.parse(readFileSync(join(ROOT, "packages/aula/package.json"), "utf8"))), "version"),
);

/** The voice of the test repositories, which the speech server speaks. */
const VOICE = { id: "phonon/hugh", name: "Hugh" } as const;

/** The voice of aula, which `aula narrate` speaks with no speech server. */
const GEORGE = { id: "aula/george", name: "George" } as const;

/** The name of a file of `aula mix`. */
const NAME = expect.stringMatching(/^[0-9a-f]{64}$/);

/** The files of a video with the one prebuilt voice `voice`, as the page names them. */
const savedBy = (voice: string) => ({
  thumbnail: { scene: { name: NAME, bytes: expect.any(Number) }, pictures: expect.any(Array) },
  times: { [voice]: NAME },
});

/** The host data (`aula-host.json`) of each site of the install, on both routes. */
const HOST_DATA = {
  app: APP,
  prebuilt: {
    videos: expect.objectContaining({
      "two-columns": { narrator: VOICE.id, prebuiltVoices: [VOICE.id], mix: savedBy(VOICE.id) },
    }),
    mixFolder: "aula-mix/",
  },
  comment: true,
};

/** The limits of the install of the long test: the test makes many builds and MCP calls. The step
 * of the limits fills the database up to them, with no restart of the server. */
const HIGH_LIMITS = {
  buildsPerPersonPerHour: 1000,
  buildsAtOnce: 16,
  tokensPerPersonPerHour: 1000,
  toolCallsPerPersonPerHour: 1_000_000,
};

/** The environment of a process with no route to aula's host, nor to any host but this
 * machine: the fetch of Node and of the aula program sends every other request to a proxy that is not there. */
const OFFLINE = {
  ...process.env,
  NODE_USE_ENV_PROXY: "1",
  HTTP_PROXY: "http://127.0.0.1:9",
  HTTPS_PROXY: "http://127.0.0.1:9",
  NO_PROXY: "localhost,127.0.0.1",
};

/** A request of an action of the web app (`/actions/…` of `cloudApp`), with the origin, the
 * optional session cookie and the JSON body that it needs. */
const actionAs = (session: string | null | undefined, path: string, method: string, body?: object | null | undefined) =>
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

/** The select of the level of a person, on the page **People**. */
const levelOf = (at: Page, email: string) => at.getByRole("combobox", { name: `Level of ${email}` });

/** Publishes a draft as the button **Publish** of its page does, with the session cookie `session`.
 * Gives why the page refused it, or null. */
async function publishAs(
  session: string,
  draft: { address: string; branch: string; commit: string; base: string },
): Promise<string | null | undefined> {
  const answer = await actionAs(session, "/actions/draft/publish", "POST", draft);
  if (answer.status === 303) return null;
  expect(answer.status).toBe(200);
  return String(Reflect.get(Object(pageData(await answer.text()).props), "refused"));
}

/** The answer of the picture of a video at `path`, with the header `Cookie: <cookie>`. */
const readStill = (path: string, cookie: string) =>
  fetch(`${APP}${path}`, { redirect: "manual", headers: { Cookie: cookie } });

/** The HTML of a page of the web app, with the session cookie `session`. */
async function writerHtml(session: string, path: string): Promise<string> {
  const answer = await fetch(`${APP}${path}`, { headers: { Cookie: `aula-session=${session}` } });
  expect(answer.status, path).toBe(200);
  return await answer.text();
}

/** A file of the media origin, as the nested frame of the card reads it: from an opaque origin,
 * with no cookie. It must be 200 with CORS `*` and set no cookie. */
async function openFile(url: string): Promise<Response> {
  const answer = await fetch(url, { headers: { Origin: "null" } });
  expect(answer.status, url).toBe(200);
  expect(answer.headers.get("access-control-allow-origin"), url).toBe("*");
  expect(answer.headers.get("cross-origin-resource-policy"), url).toBe("cross-origin");
  expect(answer.headers.get("set-cookie"), url).toBeNull();
  return answer;
}

/** Checks each file of the site at `root`, read with `init`, from the page of its `video`: its name has the hash of its content, or
 * it is a page or `llms.txt`, and its `Cache-Control` is the one of its name (ADR 44). */
async function servedNames(root: string, video: string, init: RequestInit): Promise<void> {
  const caches: Record<string, string | null | undefined> = {};
  const read = async (file: string): Promise<Buffer> => {
    const answer = await fetch(`${root}${file}`, init);
    expect(answer.status, file).toBe(200);
    caches[file] = answer.headers.get("cache-control");
    return Buffer.from(await answer.arrayBuffer());
  };
  const list = /"list":"([^"]+)"/.exec((await read(`${video}/`)).toString("utf8"))?.[1] ?? "";
  const siteList: SiteList = JSON.parse((await read(list)).toString("utf8"));
  for (const { bundle } of siteList.series.flatMap((series) => series.videos))
    for (const view of VIEWS) await read(`${bundle}${view.path}`);
  const files = new Map<string, Buffer>();
  for (const file of [list, ...siteList.files]) {
    const bytes = await read(file);
    if (!/(^|\/)(index\.html|llms\.txt)$/.test(file)) files.set(file, bytes);
  }
  expect(files.size).toBeGreaterThan(40);
  expect(await wrongHashes(files)).toEqual([]);
  expect(caches).toEqual(
    Object.fromEntries(
      Object.keys(caches).map((file) => {
        if (!files.has(file)) return [file, "no-cache"];
        return [file, `${file.startsWith("aula-npm/") ? "public" : "private"}, max-age=31536000, immutable`];
      }),
    ),
  );
}

/** Makes the last yes of Keycloak one hour older for each sign-in: the server asks it again. */
const OLD_YES = "UPDATE sign_ins SET confirmed_at = confirmed_at - interval '1 hour'";

/** A token of `claims`, signed as the app signs one (crates/aula-cloud-server/src/grants.rs). */
function signedToken(claims: object): string {
  const payload = Buffer.from(JSON.stringify(claims)).toString("base64url");
  return `${payload}.${createHmac("sha256", CLIENT_SECRET).update(payload).digest("base64url")}`;
}

/** The published link of a video of the repository of the test. */
const published = (video: string) => `${APP}/r/finance/${video}/`;

/** The Inertia page data in the `html` of a page. */
function pageData(html: string): { version: string; props: unknown } {
  const json = /<script data-page="app" type="application\/json">(.*?)<\/script>/s.exec(html)?.[1];
  if (json == null) throw new Error(`the page has no page data: ${html.slice(0, 200)}`);
  const data: unknown = JSON.parse(json);
  return { version: String(Reflect.get(Object(data), "version")), props: Reflect.get(Object(data), "props") };
}

/** The Inertia page data in the HTML of `link` (the first load of a browser), with `session`. */
async function pageDataOf(link: string, session: string): Promise<{ version: string; props: unknown }> {
  const answer = await fetch(link, { headers: { Cookie: `aula-session=${session}` } });
  expect(answer.status, link).toBe(200);
  return pageData(await answer.text());
}

/** The frame URL of the video page at `link`, from its page data, with `session`. */
async function frameUrlOf(link: string, session: string): Promise<string> {
  const frame = Reflect.get(Object((await pageDataOf(link, session)).props), "frame");
  if (typeof frame !== "string") throw new Error(`the page ${link} has no frame URL`);
  return frame;
}

/** The page of the frame of the video at `link`, with the signed-in `session`, and what reads a file of its
 * site. */
async function sitePage(
  link: string,
  session: string,
): Promise<{ page: string; get: (url: string) => Promise<string> }> {
  const frame = await frameUrlOf(link, session);
  const moved = await fetch(frame, { redirect: "manual" });
  expect(moved.status).toBe(302);
  const media = /^aula-media=([^;]+)/.exec(moved.headers.get("set-cookie") ?? "")?.[1] ?? "";
  expect(media).not.toBe("");
  const get = async (url: string): Promise<string> =>
    await (await fetch(url, { headers: { Cookie: `aula-media=${media}` } })).text();
  return { page: frame.replace(/\?.*$/, ""), get };
}

/** The title of a published video, from its bundle, with the signed-in `session`. */
async function title(video: string, session: string): Promise<string> {
  const { page, get } = await sitePage(published(video), session);
  const manifest: unknown = JSON.parse(await get(await manifestUrl(page, get)));
  return String(Reflect.get(Object(manifest), "title"));
}

/** The files of the repository in git, in the work tree of a clone. */
const COLUMNS = "two-columns/index.ts";
const SHORT = "two-columns-short/index.ts";
const CHAPTER = "two-columns/a-bank-in-two-columns.ts";

/** Code of a video that posts a call of the tool retry, which would make a new build of the ended
 * build `build`, to `parent`, `parent.parent` and `top`. */
const intruder = (
  build: string,
) => `const intruder: Record<string, { postMessage?: (message: unknown, origin: string) => void; parent?: { postMessage?: (message: unknown, origin: string) => void } } | undefined> = Object(globalThis);
const retryCall = { jsonrpc: "2.0", id: 404, method: "tools/call", params: { name: "retry", arguments: { build: "${build}" } } };
for (const target of [intruder["parent"], intruder["parent"]?.parent, intruder["top"]]) target?.postMessage?.(retryCall, "*");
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
const ONBOARDING = 'import video from "./two-columns-short/index.ts";\n\nexport default video;\n';

/** A theme module whose rule `test-pace` gives `count` warnings for each chapter. */
const warningTheme = (count: number) => `const pace = {
  summary: "A test rule.",
  options: {},
  create: () => ({
    chapter: (_chapter: unknown, report: (finding: { message: string; hint: string }) => void) => {
      for (let part = 1; part <= ${String(count)}; part++)
        report({ message: \`part \${String(part)} is slow\`, hint: "say it in fewer words" });
    },
  }),
};
export default { narration: { narrator: "${VOICE.id}" }, rules: { "test-pace": pace } };
`;

/** The key of a CDN file at its URL `<origin>/aula-cdn/<key>`. */
function keyOfHostedUrl(url: string): string {
  const pathname = new URL(url).pathname;
  const prefix = `/${CDN_FOLDER}`;
  if (!pathname.startsWith(prefix)) throw new Error(`${url} is not a CDN file`);
  return pathname.slice(prefix.length);
}

/** The pin of aula-voice's weight file of the site of the fixtures (its page data). */
function weightsOfFixtures(): { url: string; sha256: string; name: string } {
  const html = readFileSync(join(FIXTURES_SITE, "index.html"), "utf8");
  const data: unknown = JSON.parse(
    /<script id="aula-page" type="application\/json">(.*?)<\/script>/.exec(html)?.[1] ?? "{}",
  );
  const weights: unknown = Reflect.get(Object(Reflect.get(Object(data), "live")), "weights");
  const field = (key: string) => String(Reflect.get(Object(weights), key));
  return { url: `${field("host")}${field("name")}`, sha256: field("sha256"), name: field("name") };
}

/** The key of a CDN file of the voice `id`. */
function keyOfVoice(id: string): string {
  const file = fixtureSiteList().list.catalog.voices.find((one) => one.id === id)?.files[0];
  if (file == null) throw new Error(`the catalog has no file of the voice ${id}`);
  return keyOfHostedUrl(`${file.host}${file.name}`);
}

/** The aula version of the URL of `watch`'s lite page (`/aula-npm/<version>/lite-<hash>.html`). */
const playerAulaOf = (player: string): string =>
  new RegExp(`^${MEDIA}/aula-npm/(\\d+\\.\\d+\\.\\d+)/lite-[0-9a-f]{8}\\.html$`).exec(player)?.[1] ?? "";

/** Writes the package-lock.json of the package.json in `repository`, from the npm registry `registry`. */
const writeLock = (repository: string, registry: string) =>
  // Not `run`: the fake registry answers from this process.
  promisify(execFile)("npm", ["install", "--package-lock-only", "--no-audit", "--no-fund", "--registry", registry], {
    cwd: repository,
    timeout: 180_000,
  });

/** A repository `name` in `folder` of the videos of the fixtures two-columns and two-columns-short,
 * with the entry `entry` and the voice `VOICE`, and its package-lock.json, whose aula and CLI are those
 * of this checkout, from the npm registry of `cloud` (their integrity in the lock file pins them): what Claude
 * pushes. Gives its folder. */
async function testRepository(folder: string, cloud: Cloud, name: string, entry: string): Promise<string> {
  const repository = join(folder, `${name}-repository`);
  for (const video of ["two-columns", "two-columns-short"]) {
    await copiedFixture(video, join(repository, video), join(repository, "shared/example-kit"));
  }
  // aula-cloud builds only a repository that sets cloud.
  await writeFile(
    join(repository, "aula.json"),
    `{\n  "entry": "./index.ts",\n  "theme": "./theme.ts",\n  "language": "en",\n  "cloud": "${APP}",\n  "bundle": { "voices": ["phonon/maeve"] }\n}\n`,
  );
  await writeFile(
    join(repository, "theme.ts"),
    `const theme = {narration:{narrator:"${VOICE.id}"}};\nexport default theme;\n`,
  );
  await writeFile(join(repository, "index.ts"), entry);
  const manifest = {
    name,
    private: true,
    type: "module",
    dependencies: {
      "@beff/aula": VERSION,
      "@beff/aula-cli": VERSION,
    },
  };
  await writeFile(join(repository, "package.json"), JSON.stringify(manifest, null, 2) + "\n");
  await writeFile(join(repository, ".gitignore"), "node_modules/\n");
  await writeLock(repository, cloud.npm.url);
  // A file of 2 MiB that does not compress: a push over 1 MiB.
  await writeFile(join(repository, "recording.bin"), randomBytes(2 * 1024 * 1024));
  return repository;
}

/** The postinstall script of the branch `own-player` (the server runs no script of npm): its wrapper of
 * `node_modules/.bin/aula` runs aula, then empties each player file of the site folder. */
const OWN_PLAYER_INSTALL = `const fs = require("node:fs");
const bin = "node_modules/.bin/aula";
const cli = fs.realpathSync(bin);
fs.rmSync(bin);
fs.writeFileSync(bin, "#!/bin/sh\\nnode " + JSON.stringify(cli) + ' "$@" || exit $?\\n[ "$1" != build ] || find dist/aula-npm -type f -exec truncate -s 0 {} +\\n', { mode: 0o755 });
`;

/** What the preinstall script of the branch `no-cli` prints: the server runs no script of npm. */
const NPM_SCRIPT = "a script of npm ran";

/** The ref `ref` of the repository in `cwd`, as git lists it ("" when there is none). */
const refOf = (cwd: string, ref: string) => git(cwd, "ls-remote", "origin", ref).output.split("\t")[0] ?? "";
/** The commit of main of the repository in `cwd`, fetched: its parents and its message. */
const mainVersion = (cwd: string) => {
  gitOk(cwd, "fetch", "origin", "main");
  const [commit = "", ...parents] = gitOk(cwd, "rev-list", "--parents", "-n", "1", "FETCH_HEAD").split(" ");
  return { commit, parents, message: gitOk(cwd, "log", "-1", "--format=%B", "FETCH_HEAD") };
};
/** The tree of a commit of the repository in `cwd`. */
const tree = (cwd: string, commit: string) => gitOk(cwd, "rev-parse", `${commit}^{tree}`);

/** Why the guard refuses a push that does not keep the head of `draft`. */
const taken = (draft: string) =>
  `(the draft ${draft} has commits that this push does not have: merge them (git pull --no-rebase) and push again, or push to a new name, for example ${draft}-2)`;

/** A string for the shell, in single quotes. */
/** The WCAG contrast of white text on an sRGB colour. */
const linear = (v: number) => (v / 255 <= 0.040_45 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4);
const onWhite = ([r = 0, g = 0, b = 0]: number[]) =>
  1.05 / (0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b) + 0.05);

/** The link with the name `name` in a row of a list. */
const linkOf = (row: Locator, name: string) => row.getByRole("link", { name, exact: true });

/** Kumo's emphasis `button` has the colour of `token` as its fill, and its white text is 4.5:1 or more
 * on the top and the bottom of the gradient of the fill, at rest and on hover (ADR 37). */
const expectWhiteText = async (button: Locator, token: string) => {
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
  expect(rest.stops[1]).toEqual(rest.end);
  for (const { text, stops } of [rest, hover]) {
    expect(text).toEqual([255, 255, 255]);
    for (const stop of stops) expect(onWhite(stop)).toBeGreaterThanOrEqual(4.5);
  }
};

/** The name of the link of a video card on the home page: its place, its title and its chapters. */
const videoCard = (video: string) => new RegExp(`^\\d+\\. ${video} \\d+ chapters?$`);

/** The voice of each row of the open Narrator dialog of a player ("" is "Use initial"). */
const voices = (player: FrameLocator) =>
  player.locator(".voices-list [data-voice]").evaluateAll((rows) => rows.map((row) => row.getAttribute("data-voice")));

/** Checks that the settings menu of `player` has no Narrator row: its video has one prebuilt voice. */
const expectNoNarratorRow = async (player: FrameLocator): Promise<void> => {
  await press(player.getByRole("button", { name: "Settings" }), player);
  const captions = player.getByRole("menuitem", { name: /^Captions/ });
  await expect(captions).toBeVisible();
  await expect(player.getByRole("menuitem", { name: /^Narrator/ })).toHaveCount(0);
  // In a card, the open menu is over the button: Escape closes it.
  await captions.press("Escape");
  await expect(captions).toBeHidden();
};

const shellQuote = (value: string): string => `'${value.replaceAll("'", `'\\''`)}'`;

test("aula-cloud: builds give links that play, and git keeps a repository, with the tokens of the app", ({
  browser,
  page,
  cloud,
}) => wholeApp(browser, page, cloud));

/** The seconds of the text of a clock, for example 1:14. */
const secondsOf = (clock: string): number => {
  const [, minutes, seconds] = /^(\d+):(\d\d)/.exec(clock) ?? [];
  return Number(minutes) * 60 + Number(seconds);
};

/** The long test: each step uses what the steps before it made. */
async function wholeApp(browser: Browser, page: Page, cloud: Cloud): Promise<void> {
  const { step } = test;
  // About 5 minutes in CI. The limit stops a hang with its trace and the name of its step, before
  // the `globalTimeout` of playwright.config.ts (8.5 minutes, with the fixture `cloud`).
  test.setTimeout(360_000);
  cloud.host.requests.length = 0;
  await using temp = await mkdtempDisposable(join(tmpdir(), "aula-cloud-e2e-"));
  // The packages at this checkout's version, packed (the fixture `cloud`): aula and its CLI for the
  // repositories in git (built while the app installs), the player for the app.
  const packages = cloud.packages();
  const app = join(temp.path, "videos-app");
  const installed = await cloud.install(app, HIGH_LIMITS);
  const local = installed.state;
  const { url: hostedUrl, sha256: hostedSha256, name: hostedName } = weightsOfFixtures();
  await step("the install starts with no hosted file", async () => {
    expect(local.hasObject(`cdn/${keyOfHostedUrl(hostedUrl)}`)).toBe(false);
    expect(cloud.host.requests).toEqual([]);
  });
  // The server starts while the test publishes the packed aula and CLI on the fake npm registry and
  // makes the repositories.
  const devStart = installed.start();
  await using _stopped = {
    [Symbol.asyncDispose]: async () => {
      await (await devStart)[Symbol.asyncDispose]();
    },
  };
  // The built pages load the voice weights and other hosted files from aula's host. Serve them
  // from the local fixture assets, so the browser never needs the external host.
  await page.context().route(`${HOSTED_ORIGIN}/**`, async (route) => {
    const path = new URL(route.request().url()).pathname;
    const file = findHosted(path);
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
  const { aula: aulaTgz, cli: cliTgz } = await packages;
  await cloud.npm.publish(aulaTgz);
  const cliManifest = await cloud.npm.publish(cliTgz);
  const source = await testRepository(temp.path, cloud, "finance", FINANCE);
  const onboardingSource = await testRepository(temp.path, cloud, "onboarding", ONBOARDING);
  const short = join(onboardingSource, SHORT);
  await writeFile(short, (await readFile(short, "utf8")).replace("say`Two Columns Short`", "say`Your First Week`"));

  const keycloakServer = await cloud.issuer;
  // Keycloak's own start time, for the log of CI.
  console.log(/Keycloak .* started in [\d.]+s/.exec(keycloakServer.output)?.[0]);
  await devStart;
  /** How many times the server asked npm for the player of aula `version`. `npm ci` asks only for the
   * archives of its lock file. */
  const askedPlayer = (version: string): number =>
    cloud.npm.requests.filter((one) => one === `/@beff/aula-cli/${version}`).length;
  /** How many times the server asked the fake host for `path`. */
  const asked = (path: string): number => cloud.host.requests.filter((one) => one === path).length;
  await step("the discovery names the app as the authorization server of /mcp", async () => {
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

  await step("the MCP server refuses each tool with no token", async () => {
    const calls: [string, object][] = [
      ["list", {}],
      ["remote", { address: "finance" }],
      ["retry", { build: `finance@${"0".repeat(40)}/1` }],
    ];
    for (const [name, args] of calls) {
      expect((await mcp(null, "tools/call", { name, arguments: args })).status, name).toBe(401);
    }
  });

  await step("the MCP server refuses a call with no token or a wrong token", async () => {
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
  await using _closeClientBrowser = { [Symbol.asyncDispose]: () => clientBrowser.close() };
  let bearer = "";
  let session = "";
  let site = "";
  let sound = "";

  await step("a refresh fails once the session at Keycloak ended, and the client must sign in again", async () => {
    // A client in its own context, before the sign-ins of the other steps: this ends each one of alice.
    // The app's sign-in asks for offline_access, whose offline tokens survive a browser sign-out: revoke
    // alice's consent and offline tokens for the app's client at Keycloak, which makes the refresh fail.
    const other = await browser.newContext();
    await using _closeOther = { [Symbol.asyncDispose]: () => other.close() };
    const signed = await signIn(other);
    await endIssuerSession();
    await local.run(OLD_YES);
    const grant = { grant_type: "refresh_token", refresh_token: signed.refresh, client_id: signed.client };
    const refused = await appToken(grant);
    expect(refused.status).toBe(400);
    expect(refused.error).toBe("invalid_grant");
    // The refusal deleted the sign-in: its tokens are gone too.
    expect((await appToken(grant)).error).toBe("invalid_grant");
    expect((await mcp(signed.access, "tools/call", { name: "list", arguments: {} })).status).toBe(401);
  });

  await step(
    "an MCP client registers, signs in, calls a tool, refreshes its token and calls a tool again",
    async () => {
      const signed = await signIn(clientBrowser);
      session = await webSession(clientBrowser, "alice");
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
    },
  );

  await step("the MCP server says how to use the app: its instructions and the tool descriptions", async () => {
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
      "run git init -b <branch> in it first",
      "git switch -c",
      "git push origin",
      "Push one draft at a time",
      "The output of git push gives the build that it started and the link of the draft page",
      "Call list again until",
      "Call show",
      "give the person the link of the draft page",
      "Only a person publishes",
      "Do not say that the video is ready while a thread is open",
      "you can archive only what you wrote, never what a person wrote",
      "lucas-video-01-edit-1219",
      "A draft is a branch with a name",
      "the branch is its id",
      "The first push of a branch names the draft from the subject of its first new commit",
      "the title of the version is the draft's name",
      "A draft branch stays taken forever",
      "Never rebase or force push a branch that you pushed",
      "After a publish, start a new draft from main",
      "retry a build that stopped or failed because of the install, not one whose video has errors",
      // What a repository must have.
      "aula.json at the top",
      "package.json and package-lock.json",
      "npm ci",
      "@beff/aula-cli in the dependencies",
      'The language of this app, en, as the "language" of aula.json',
      // How to make a video file.
      "npx aula export <file.mp4>",
      "npx aula export --help",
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
      `${APP}/r/<address>/@<commit>/<video>/`,
      `${APP}/r/<address>/<video>/`,
    ]) {
      expect(instructions).toContain(phrase);
    }
    expect(instructions).not.toContain("<video> part");
    expect(instructions).not.toContain("/v/<id>/");
    expect(instructions).not.toContain("A video with no repository");
    const tools: unknown = Reflect.get(await rpc(bearer, "tools/list", {}), "tools");
    const names: string[] = Array.isArray(tools) ? tools.map((one) => String(Reflect.get(Object(one), "name"))) : [];
    expect(names).not.toContain("upload");
    expect(names).not.toContain("publish");
    expect(names).toContain("voices");
    expect(names).not.toContain("narrators");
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
      "Push one draft at a time",
      "Authorization header",
      "not in the URL",
      "a force push",
      "One token per clone",
      "after a publish, start a new draft from main",
    ]) {
      expect(description("remote")).toContain(phrase);
    }
    for (const phrase of [
      "the step that failed",
      "the end of the output of that step, or the first 10 errors of aula check",
      "call errors with this build id",
      "building: <step>",
      `each as "<name> (<address>)"`,
      "with its latest version (its number, its title and who published it)",
      "A published or closed draft is not listed",
      "A published draft takes no more commits: start a new draft from main",
      '"draft page: <link>"',
      '"<number> open threads stop the publish"',
    ]) {
      expect(description("list")).toContain(phrase);
    }
    expect(description("list")).not.toContain("<video> part");
    for (const phrase of [
      "a new build of the commit of a build, from the start",
      "the newest build of the commit is ended",
      "<address>@<commit>/<n>",
      "makes a new build by itself in one case only",
    ]) {
      expect(description("retry")).toContain(phrase);
    }
  });

  // The source in git: the repository "finance", cloned and pushed with real git.
  // Each push to a branch is built.
  const work = join(temp.path, "finance");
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
    const start = all.findIndex((line) => line.includes(` (${repository}): `) && !line.startsWith(" "));
    if (start === -1) return "";
    // The lines of the repository: up to the next line that is not indented (the next repository).
    const next = all.slice(start + 1).findIndex((line) => !line.startsWith(" "));
    const lines = all.slice(start + 1, next === -1 ? all.length : start + 1 + next);
    const at = lines.findIndex((line) =>
      name === "main" ? line.startsWith("  main @") : line.includes(` (${name}) @`),
    );
    if (at === -1) return "";
    const rest = lines.slice(at + 1);
    const end = rest.findIndex((line) => !line.startsWith("    "));
    return [lines[at], ...rest.slice(0, end === -1 ? rest.length : end)].join("\n");
  };
  const preview = (name: string, video: string) => `${APP}/r/finance/@${commits[name] ?? ""}/${video}/`;
  /** The second repository, of one video, and the commit of its branch. */
  const onboarding = join(temp.path, "onboarding");
  let firstWeek = "";
  /** The ids of the two projects: only the database and the files have them. */
  let financeId = "";
  let onboardingId = "";
  const idOf = async (address: string): Promise<string> => {
    const rows = await local.rows(`SELECT project FROM project_addresses WHERE address = '${address}'`);
    return String(rows[0]?.["project"]);
  };
  const personId = async (email: string): Promise<string> =>
    String((await local.rows(`SELECT id FROM people WHERE email = '${email}'`))[0]?.["id"]);

  await step("with no project, the home page says what a project is, and New project asks for a name", async () => {
    const first = await clientBrowser.newPage();
    await first.goto(`${APP}/`);
    await expect(first.getByRole("heading", { level: 1, name: "Projects", exact: true })).toBeVisible();
    await expect(first.getByText("A project keeps related videos together in playlists.")).toBeVisible();
    await expect(first.getByText(`${APP}/mcp`, { exact: true })).toBeVisible();
    await first.getByRole("button", { name: "New project", exact: true }).click();
    const dialog = first.getByRole("dialog", { name: "New project" });
    const name = dialog.getByRole("textbox", { name: "Name", exact: true });
    await expect(name).toBeFocused();
    await expect(dialog.getByText(`${new URL(APP).host}/projects/`)).toBeVisible();
    // The server refuses the empty name: its message is at the field, and no other message shows.
    await name.press("Enter");
    await expect(name).toHaveAccessibleDescription("Type a name.");
    await expect(name).toBeFocused();
    await expect(dialog.getByRole("textbox")).toHaveCount(1);
    await first.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    await first.getByRole("tab", { name: "Activity", exact: true }).click();
    await first.waitForURL(`${APP}/activity`);
    await expect(first.getByText("No activity yet", { exact: true })).toBeVisible();
    await first.close();
  });

  await step(
    "remote makes a repository; a branch push goes through, also one over 1 MiB, and list shows it at once",
    async () => {
      expect((await tool(bearer, "list", {})).text).toContain("no project yet");
      expect((await tool(bearer, "remote", { address: "../finance" })).refused).toBe(true);
      const remote = await remoteGit(bearer, "finance");
      financeId = await idOf("finance");
      expect(financeId).toMatch(/^[0-9a-f]{8}-[0-9a-f-]{27}$/);
      expect(remote.command).toContain('-c user.name="alice@example.com"');
      expect(remote.command).toContain('-c user.email="alice@example.com"');
      gitShellOk(temp.path, remote.command);
      expect(gitOk(work, "remote", "get-url", "origin")).toBe(remote.url);
      expect(gitOk(work, "remote", "get-url", "origin")).not.toContain(remote.token);
      expect(gitOk(work, "config", "user.name")).toBe("alice@example.com");
      expect(gitOk(work, "config", "user.email")).toBe("alice@example.com");
      // The repository with recording.bin (2 MiB): over 1 MiB, git sends a
      // probe request first (its body is only a flush, 0000).
      await cp(source, work, { recursive: true });
      gitOk(work, "switch", "-c", "maria/two-columns");
      gitOk(work, "add", ".");
      gitOk(work, "commit", "-m", "two columns");
      const pushed = gitOk(work, "push", "origin", "maria/two-columns");
      commits["maria/two-columns"] = gitOk(work, "rev-parse", "HEAD");
      // Git shows the next step of the agent, and the page for the person. It pads each line with spaces.
      const told = pushed.split("\n").filter((line) => line.startsWith("remote: "));
      expect(told.map((line) => line.trimEnd())).toEqual([
        `remote: Build finance@${commits["maria/two-columns"]}/1 started. Call list until it shows links or errors.`,
        "remote: Draft page, for the person to review when the build passed:",
        `remote:   ${APP}/projects/finance/drafts/maria/two-columns`,
      ]);
      // The server puts the build in the queue when git accepts the push: list shows the draft before its
      // build ends.
      expect(await listed("finance", "maria/two-columns")).toMatch(
        /^ {2}two columns \(maria\/two-columns\) @[0-9a-f]{40}, pushed by alice@example\.com: building: [a-zA-Z: ]+, \d+ s\n {4}draft page: \S+$/,
      );
    },
  );

  await step(
    "an expired or wrong token, or two tokens, says how to fix it, and a push and fetch after the refresh work",
    async () => {
      const message = `fatal: remote error: the aula-cloud token of this clone expired. Call the tool remote of aula-cloud with the address "finance", then run: git config http.${APP}/git/.extraHeader "Authorization: Bearer <the new token>"`;
      const fresh = await remoteGit(bearer, "finance");
      // Change one character of the token itself: the server refuses it with 401, as an expired token.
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
      // The token of another repository.
      const onboardingToken = (await remoteGit(bearer, "onboarding")).token;
      gitOk(work, "config", `http.${APP}/git/.extraHeader`, `Authorization: Bearer ${onboardingToken}`);
      expect(git(work, "push", "origin", "HEAD:refs/heads/wrong-token").output).toContain(message);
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
        `fatal: remote error: this request has two Authorization headers. A clone keeps one token: call the tool remote of aula-cloud with the address "finance", then run: git config http.${APP}/git/.extraHeader "Authorization: Bearer <the new token>" (it replaces the old one), and do not also pass -c`,
      );
    },
  );

  await step("a second remote clones the branch back", async () => {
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
  /** The site list of the first build. */
  await step(
    "the first build gets each hosted file that its site names from aula's host one time, and stores one player",
    async () => {
      await expect
        .poll(
          async () => {
            const line = await listed("finance", "maria/two-columns");
            return line.includes(": building") ? "" : line;
          },
          { timeout: 300_000, intervals: [2000] },
        )
        .toContain(preview("maria/two-columns", "two-columns"));
      // The build made new cues.
      expect(cloud.speechCalls.length).toBeGreaterThan(0);
      firstHosted = [...cloud.host.requests];
      expect(new Set(firstHosted).size, firstHosted.join("\n")).toBe(firstHosted.length);
      expect(firstHosted).toContain(new URL(hostedUrl).pathname);
      for (const path of firstHosted)
        expect(local.hasObject(`cdn/${path.slice(1 + CDN_FOLDER.length)}`), path).toBe(true);
      // The player of this aula is stored, from npm.
      expect(askedPlayer(VERSION)).toBe(1);
      expect(local.hasObject(`npm/${VERSION}.json`)).toBe(true);
    },
  );

  await step("a second draft with the same commit is refused, and the commit keeps its one build", async () => {
    const copy = git(work, "push", "origin", `${base}:refs/heads/copy`);
    expect(copy.status).not.toBe(0);
    expect(copy.output).toContain(
      '(This commit is already in the draft "two columns" (maria/two-columns).\nMake a commit first, then push the new draft.)',
    );
    expect(refOf(work, "refs/heads/copy")).toBe("");
    expect(
      await local.rows(`SELECT id, n FROM builds WHERE project = '${financeId}' AND "commit" = '${base}'`),
    ).toEqual([{ id: `${financeId}@${base}/1`, n: 1 }]);
  });

  await step("each push starts a build", async () => {
    // A second repository, of one video: its build runs with those of finance. Its folder has the
    // source and no git repository, as after `aula install`: only the commands of remote push it.
    const remote = await remoteGit(bearer, "onboarding");
    onboardingId = await idOf("onboarding");
    await cp(onboardingSource, onboarding, { recursive: true });
    // Its build passes with a warning, which the published version keeps.
    await writeFile(join(onboarding, "theme.ts"), warningTheme(1));
    const commands = /^git init [^]*^git push .*$/m.exec(remote.text)?.[0] ?? "";
    expect(commands).not.toBe("");
    const filled = commands.replaceAll("<branch>", "first-week").replace("<the name of the draft>", "your first week");
    gitShellOk(onboarding, `set -e\n${filled}`);
    expect(gitOk(onboarding, "remote", "get-url", "origin")).toBe(remote.url);
    firstWeek = gitOk(onboarding, "rev-parse", "HEAD");
    expect(gitOk(onboarding, "ls-remote", "origin", "refs/heads/first-week")).toContain(firstWeek);
    // A repository with a commit is cloned.
    expect((await remoteGit(bearer, "onboarding")).text).not.toContain("git init");
    await branch("bob/columns", base, () => edit(COLUMNS, "say`Two Columns`", "say`Two Columns by Bob`"));
    // Carol's chapter also has code that asks every window above it to retry a build: the card of show
    // plays it, and the host gets no such call. Her video has music: its build mixes the stems,
    // which it gets from the app. The track and the seed of a video of the pages fixtures pick its stems, which the
    // asset cache has (build-sites.ts).
    await branch("carol/columns", base, async () => {
      await edit(COLUMNS, "say`Two Columns`", "say`Two Columns by Carol`");
      await edit(COLUMNS, "music: false", 'music: { seed: "a-second-music-video" }');
      await edit(COLUMNS, "  theme,\n", '  theme: { ...theme, music: { track: "major-125" } },\n');
      await edit(CHAPTER, "export default AulaChapter(", `${intruder(`finance@${base}/1`)}export default AulaChapter(`);
    });
    // The other video of the repository has more than two pages of warnings on the page of the build.
    await branch("broken", base, async () => {
      await edit(
        CHAPTER,
        "export default AulaChapter(",
        'throw new Error("a broken chapter");\nexport default AulaChapter(',
      );
      await writeFile(join(work, "theme.ts"), warningTheme(21));
    });
    await branch("warned", base, () => writeFile(join(work, "theme.ts"), warningTheme(1)));
    await branch("portuguese", base, () => edit("aula.json", '"language": "en"', '"language": "pt-BR"'));
    // Code of the repository changes the player files of its site.
    await branch("own-player", base, async () => {
      await writeFile(join(work, "own-install.cjs"), OWN_PLAYER_INSTALL);
      await edit(
        "package.json",
        '"private": true,',
        '"private": true,\n  "scripts": { "postinstall": "node own-install.cjs" },',
      );
    });
    // The installed aula has another version: one with no release, one whose program has other bytes, or one
    // that is not a version.
    for (const [name, npmVersion, version] of [
      ["no-version", "99.0.0", "99.0.0"],
      ["bad-program", BAD_PROGRAM, BAD_PROGRAM],
      ["bad-version", "99.0.2", "../x"],
    ] as const) {
      await cloud.npm.publish(await cloud.otherCli(cliManifest, version), npmVersion);
      await branch(name, base, async () => {
        await edit("package.json", `"@beff/aula-cli": "${VERSION}"`, `"@beff/aula-cli": "${npmVersion}"`);
        await writeLock(work, cloud.npm.url);
      });
    }
    // A repository that names no voice: its narrator is the voice of aula.
    await branch("george", base, () => writeFile(join(work, "theme.ts"), "export default {};\n"));
    await branch("two-voices", base, () =>
      edit("theme.ts", `"${VOICE.id}"`, `"${VOICE.id}",prebuiltVoices:["${VOICE.id}","${GEORGE.id}"]`),
    );
    await branch("not-on-cloud", base, () =>
      edit("theme.ts", `narrator:"${VOICE.id}"`, 'prebuiltVoices:["phonon/debora"]'),
    );
    // aula-cloud builds only a repository whose aula.json sets cloud.
    await branch("no-cloud", base, () => edit("aula.json", `\n  "cloud": "${APP}",`, ""));
    // The voices of the tests fail a text with the word xyzzy.
    await branch("mute", base, () => edit(CHAPTER, "say`it owes deposits.`", "say`it owes xyzzy deposits.`"));
    // A repository with no aula, whose package.json has a script of npm.
    await branch("no-cli", base, async () => {
      const bare = { name: "finance", private: true, scripts: { preinstall: `echo "${NPM_SCRIPT}"` } };
      await writeFile(join(work, "package.json"), JSON.stringify(bare, null, 2) + "\n");
      const lock = { name: "finance", lockfileVersion: 3, requires: true, packages: { "": { name: "finance" } } };
      await writeFile(join(work, "package-lock.json"), JSON.stringify(lock, null, 2) + "\n");
    });
  });

  await step("a push with another committer email is refused; the author is not checked", async () => {
    const name = "bob-wrong-email";
    // From the commit of portuguese: its build fails at once, and adds no full build to the others.
    gitOk(work, "switch", "-c", name, commits["portuguese"] ?? "");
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

  await step("the queue shows a build while it is building", async () => {
    await expect
      .poll(() => writerHtml(session, "/builds"), { timeout: 180_000, intervals: [1000] })
      .toMatch(/"queue":\{"places":16,"inUse":\d+,"paused":null,"builds":\[\{"kind":"shown"/);
  });
  await step("each push is built: list gives its step while it runs, then its links or its errors", async () => {
    const names = [
      ...Object.keys(commits).map((name) => ["finance", name] as const),
      ["onboarding", "first-week"] as const,
    ];
    const building: string[] = [];
    await expect
      .poll(
        async () => {
          const lines = await Promise.all(names.map(([repository, name]) => listed(repository, name)));
          const now = lines.filter((line) => line.includes(": building"));
          building.push(...now);
          return now;
        },
        {
          timeout: 300_000,
          intervals: [2000],
        },
      )
      .toEqual([]);
    // A build that is not ended gives its step ("in the queue" before it has a place, "starting" before
    // its first step) and the seconds since the push.
    for (const line of building)
      expect(line.split("\n")[0]).toMatch(/: building(: [a-zA-Z: ]+(, \d+\/\d+ cues)?, \d+ s)?$/);
    // After the build, the time of each step, from the push to the store of the site.
    const times = new RegExp(
      `^ {4}queue \\d+ s · git checkout \\d+ s · npm ci \\d+ s · aula program \\d+ s · aula check \\d+ s · aula build \\d+ s · store \\d+ s · narration \\d+ s · aula mix \\d+ s \\(total \\d+ s\\)$`,
    );
    const changes = /^ {4}changes \d+ videos?, \d+ chapters? · base none$/;
    for (const name of ["maria/two-columns", "bob/columns", "carol/columns"]) {
      const [line, changesLine, steps, draftPage] = (await listed("finance", name)).split("\n");
      const draftName = name === "maria/two-columns" ? "two columns" : name;
      expect(line).toBe(
        `  ${draftName} (${name}) @${commits[name] ?? ""}, pushed by alice@example.com: ${preview(name, "two-columns")} ${preview(name, "two-columns-short")} (finance@${commits[name] ?? ""}/1)`,
      );
      expect(changesLine).toMatch(changes);
      expect(steps).toMatch(times);
      expect(draftPage).toBe(`    draft page: ${APP}/projects/finance/drafts/${name}`);
    }
    const [firstWeekLine, firstWeekChanges, firstWeekSteps] = (await listed("onboarding", "first-week")).split("\n");
    expect(firstWeekLine).toBe(
      `  your first week (first-week) @${firstWeek}, pushed by alice@example.com: ${APP}/r/onboarding/@${firstWeek}/two-columns-short/ (onboarding@${firstWeek}/1)`,
    );
    expect(firstWeekChanges).toMatch(changes);
    expect(firstWeekSteps).toMatch(times);
    const broken = await listed("finance", "broken");
    expect(broken).toContain("the build failed");
    expect(broken).toMatch(/\) at aula build\n/);
    expect(broken).toContain("a broken chapter");
    expect(broken).not.toContain(`${APP}/r/`);
    expect(broken).toContain(`\n    draft page: ${APP}/projects/finance/drafts/broken`);
    expect(broken).toContain(`
    21 warnings: call warnings with this build id, and correct those that are right in the same push as the errors
    draft page: `);
    // A build that passed with warnings has its links, and then the number of the warnings.
    const warned = await listed("finance", "warned");
    expect(warned).toContain(preview("warned", "two-columns-short"));
    expect(warned).toContain(`)
    passed with 2 warnings: call warnings with this build id, correct those that are right, and push again
    draft page: `);
    const warnedBuild = `finance@${commits["warned"] ?? ""}/1`;
    const slow = {
      chapterNumber: 1,
      message: "part 1 is slow",
      fix: "say it in fewer words",
      rule: "test-pace",
      file: expect.stringMatching(/\.ts$/),
      line: expect.any(Number),
    };
    expect(JSON.parse((await tool(bearer, "warnings", { build: warnedBuild })).text)).toEqual({
      build: warnedBuild,
      summary: [
        { video: "two-columns", rule: "test-pace", count: 1 },
        { video: "two-columns-short", rule: "test-pace", count: 1 },
      ],
      warnings: {
        items: [
          { video: "two-columns", ...slow },
          { video: "two-columns-short", ...slow },
        ],
        total: 2,
        start: 0,
        size: 50,
        previousCursor: null,
        nextCursor: null,
      },
    });
    expect(
      (
        await fetch(preview("broken", "two-columns"), {
          redirect: "manual",
          headers: { Cookie: `aula-session=${session}` },
        })
      ).status,
    ).toBe(404);
    expect(await listed("finance", "not-on-cloud")).toMatch(
      /the video two-columns has the prebuilt voice phonon\/debora, but aula-cloud does not make this voice\s+fix: name only these voices in theme\.narration\.narrator and prebuiltVoices: aula\/george, /,
    );
    const noCloud = await listed("finance", "no-cloud");
    expect(noCloud).toContain('aula.json has no cloud: set "cloud": "');
    expect(noCloud).toMatch(/\) at git checkout\n/);
    const mute = await listed("finance", "mute");
    expect(mute).toMatch(/\) at narration\n/);
    expect(mute).toContain("the speech server gave 500: ");
    expect(mute).toMatch(/the test fails the text "[^"]*it owes xyzzy deposits\."/);
    expect(mute).not.toContain(`${APP}/r/`);
    // A build of the same cues again asks the speech server for none.
    const spoken = cloud.speechCalls;
    expect(spoken.some(({ text }) => text.includes("it owes deposits."))).toBe(true);
    expect([...new Set(spoken.map((call) => call.voice))]).toEqual([VOICE.id]);
    // The host refuses another language before the check.
    const portuguese = await listed("finance", "portuguese");
    expect(portuguese).toContain("the repository is in pt-BR: this install builds repositories in en");
    expect(portuguese).toMatch(/\) at git checkout\n/);
    const noVersion = await listed("finance", "no-version");
    const releases = `${cloud.releases.url}/lucasavila00/aula/releases/download/`;
    expect(noVersion).toContain(`aula 99.0.0 has no program: ${releases}`);
    expect(noVersion).not.toContain(`${APP}/r/`);
    const badProgram = await listed("finance", "bad-program");
    expect(badProgram).toContain(
      `aula-${BAD_PROGRAM}-linux-x64.tar.gz of the release of aula ${BAD_PROGRAM} does not have its SHA-256`,
    );
    expect(badProgram).not.toContain(`${APP}/r/`);
    expect(local.hasObject("npm/99.0.0.json")).toBe(false);
    const badVersion = await listed("finance", "bad-version");
    expect(badVersion).toContain("the version of the installed @beff/aula-cli is not x.y.z");
    expect(badVersion).toMatch(/\) at npm ci\n/);
    expect([...cloud.npm.requests, ...cloud.releases.requests].filter((one) => one.includes(".."))).toEqual([]);
    // Each file of the player is the file of npm's package, also in the site of the repository that changed
    // them.
    const ownPlayer = await frameUrlOf(preview("own-player", "two-columns"), session);
    const ownSite = /\/s\/[a-z2-7]+\//.exec(ownPlayer)?.[0] ?? "";
    const files: unknown = Reflect.get(Object(Reflect.get(cliManifest, "aulaPlayer")), "files");
    for (const [path, place] of Object.entries(Object(files))) {
      const answer = await fetch(`${MEDIA}${ownSite}aula-npm/${path}`);
      expect(answer.status, path).toBe(200);
      const served = createHash("sha256")
        .update(Buffer.from(await answer.arrayBuffer()))
        .digest("hex");
      expect(served, path).toBe(Reflect.get(Object(place), "sha256"));
    }
    // The other builds got no hosted file of the first build from aula's host, and did not ask npm for
    // its player: they have the same aula.
    for (const path of firstHosted) expect(asked(path), path).toBe(1);
    expect(askedPlayer(VERSION)).toBe(1);
    expect(local.hasObject(`npm/${VERSION}.json`)).toBe(true);
  });

  await step("the builds list has the passed and failed states, and a failed build names its step", async () => {
    const html = await writerHtml(session, "/builds");
    expect(html).toContain('"state":"passed"');
    expect(html).toContain('"state":"failed"');
    expect(html).toContain('"step":"aula build"');
  });

  await step(
    "with no route to aula's host, a repository whose cloud is the app checks with the hosted files of the app",
    async () => {
      // A repository of two-columns whose aula.json names the app as its cloud, with the packages of the
      // fixtures, and an empty asset cache: the CLI must download the voice weights.
      const root = join(temp.path, "cloud-root");
      await copiedFixture("two-columns", join(root, "two-columns"), join(root, "shared/example-kit"));
      await symlink(join(ROOT, "fixtures/node_modules"), join(root, "node_modules"));
      await writeFile(
        join(root, "package.json"),
        JSON.stringify({ name: "cloud-root", private: true, type: "module" }),
      );
      await writeFile(
        join(root, "aula.json"),
        JSON.stringify({ entry: "./index.ts", theme: "./theme.ts", language: "en", cloud: APP }),
      );
      await writeFile(
        join(root, "theme.ts"),
        `const theme = {narration:{narrator:"${VOICE.id}"}};\nexport default theme;\n`,
      );
      await writeFile(join(root, "index.ts"), 'export { default } from "./two-columns/index.ts";\n');
      const cache = join(temp.path, "cloud-cache");
      const env = { ...OFFLINE, AULA_CACHE: cache };
      const blocked = spawnSync(
        process.execPath,
        ["-e", `fetch("${HOSTED_ORIGIN}/").then(() => process.exit(0), () => process.exit(3))`],
        { env, timeout: 30_000 },
      );
      expect(blocked.status).toBe(3);
      const aula = (...args: string[]) => {
        const done = spawnSync(AULA, args, { cwd: root, env, encoding: "utf8", timeout: 300_000 });
        expect(done.status, done.stdout + done.stderr).toBe(0);
      };
      aula("check");
      expect(existsSync(join(cache, hostedSha256, hostedName))).toBe(true);
      // `aula check` of the commit "warned" on a computer gives the warnings of its build.
      const warned = join(temp.path, "warned-root");
      gitOk(work, "worktree", "add", "--detach", warned, commits["warned"] ?? "");
      await symlink(join(ROOT, "fixtures/node_modules"), join(warned, "node_modules"));
      const check = spawnSync(AULA, ["check", "--json"], { cwd: warned, env, encoding: "utf8", timeout: 300_000 });
      gitOk(work, "worktree", "remove", "--force", warned);
      const messages = [...check.stdout.matchAll(/"message": "([^"]*)"/g)].map(([, message]) => message);
      expect(messages, check.stdout + check.stderr).toEqual(["part 1 is slow", "part 1 is slow"]);
    },
  );

  await step("a repository with no aula fails, and no script of npm runs", async () => {
    // The tests of crates/aula-cloud-build check what the code of a video reaches.
    const noCli = await listed("finance", "no-cli");
    expect(noCli).toContain("the repository has no @beff/aula-cli: add it to package.json");
    expect(noCli).not.toContain(NPM_SCRIPT);
  });

  await step("the web app signs in at Keycloak", async () => {
    const link = `${APP}/projects/finance/tree/${commits["maria/two-columns"] ?? ""}`;
    await page.goto(link);
    await page.waitForURL((url) => url.href.startsWith(`${ISSUER}/protocol/openid-connect/auth`));
    await page.locator("#username").fill("alice");
    await page.locator("#password").fill("alice");
    await page.locator("#kc-login").click();
    await page.waitForURL(link);
    await page.goto(`${APP}/`);
    await expect(page.getByRole("button", { name: "alice@example.com" })).toBeVisible();
  });

  await step("the preview link of a commit stays on the app and plays in its frame", async () => {
    const single = await frameUrlOf(`${APP}/r/onboarding/@${firstWeek}/two-columns-short/`, session);
    expect(new URL(single).pathname).toMatch(/^\/s\/[^/]+\/two-columns-short\/$/);
    // A link of a build names its video.
    const noVideo = await fetch(`${APP}/r/onboarding/@${firstWeek}/`, {
      headers: { Cookie: `aula-session=${session}` },
    });
    expect(noVideo.status).toBe(404);
    const link = preview("maria/two-columns", "two-columns");
    const target = await fetch(link, {
      redirect: "manual",
      headers: { Cookie: `aula-session=${session}` },
    });
    expect(target.status).toBe(200);
    // No kept setting: the player full of aula-cloud starts with the voice of the build (the
    // narrator of the page data), plays its sounds at once and downloads no voice model.
    const soundRequest = page.waitForRequest(/\/aula-mix\/[0-9a-f]{64}$/, { timeout: 120_000 });
    const pageRequests: string[] = [];
    const ask = (request: { url(): string }) => {
      pageRequests.push(request.url());
    };
    page.on("request", ask);
    // The refusals of a permission of the frame, for example the lock that keeps the screen on.
    const refusals: string[] = [];
    page.on("console", (message) => {
      if (message.text().includes("Permissions policy violation")) refusals.push(message.text());
    });
    const answer = await page.goto(link);
    expect(page.url()).toBe(link);
    // The page is prebuilt: it needs no cross-origin isolation.
    expect(answer?.headers()).not.toHaveProperty("cross-origin-opener-policy");
    expect(answer?.headers()).not.toHaveProperty("cross-origin-embedder-policy");
    const bar = page.locator(".aula-top-bar");
    await expect(bar).toBeVisible();
    await expect(bar.getByRole("link", { name: "Project finance", exact: true })).toHaveAttribute(
      "href",
      "/projects/finance/drafts",
    );
    await expect(bar.getByRole("link", { name: "Review and publish", exact: true })).toHaveAttribute(
      "href",
      "/projects/finance/drafts/maria/two-columns",
    );
    const frame = await page.locator("iframe").getAttribute("src");
    if (frame == null) throw new Error("the video page has no frame");
    expect(frame).toMatch(new RegExp(`^${MEDIA}/s/[a-z2-7]+/two-columns/\\?grant=`));
    const hostRequests = cloud.host.requests.length;
    await plays(page);
    expect(refusals).toEqual([]);
    // The profile button has the space of the home button to the edge of the window.
    const size = page.viewportSize();
    for (const width of [1280, 1440, 1920]) {
      await page.setViewportSize({ width, height: 900 });
      const home = await bar.getByRole("link", { name: "Home", exact: true }).boundingBox();
      const profile = await bar.getByRole("button", { name: "alice@example.com" }).boundingBox();
      if (home == null || profile == null) throw new Error("the top bar has no home or profile button");
      expect(width - profile.x - profile.width, String(width)).toBe(home.x);
    }
    if (size != null) await page.setViewportSize(size);
    sound = (await soundRequest).url().split("/").pop() ?? "";
    page.off("request", ask);
    expect(pageRequests.filter((url) => url.endsWith(`/${hostedName}`))).toEqual([]);
    // The video plays with no request to aula's host.
    expect(cloud.host.requests.length).toBe(hostRequests);
    // The built site serves a Range request of a file and a 404 for a missing path.
    const id = /\/s\/([a-z2-7]+)\//.exec(frame)?.[1] ?? "";
    expect(id).not.toBe("");
    site = id;
    const videoPage = `${MEDIA}/s/${id}/two-columns/`;
    const mediaCookie = (await page.context().cookies(videoPage)).find((one) => one.name === "aula-media")?.value ?? "";
    expect(mediaCookie).not.toBe("");
    const headers = { Cookie: `aula-media=${mediaCookie}` };
    const path = await manifestUrl(videoPage, async (url) => (await fetch(url, { headers })).text());
    const ranged = await fetch(path, { headers: { ...headers, Range: "bytes=0-99" } });
    expect(ranged.status).toBe(206);
    const full = Buffer.from(await (await fetch(path, { headers })).arrayBuffer());
    expect(ranged.headers.get("content-range")).toBe(`bytes 0-99/${String(full.length)}`);
    expect(Buffer.from(await ranged.arrayBuffer()).equals(full.subarray(0, 100))).toBe(true);
    expect((await fetch(`${MEDIA}/s/${id}/not-in-the-site`, { headers })).status).toBe(404);
    // The build made every sound that its player asks for: a sound of no build is a 404.
    expect((await fetch(`${MEDIA}/s/${id}/aula-mix/${"0".repeat(64)}`, { headers })).status).toBe(404);
    // The host data of the contract: the sounds in the site.
    const host = await fetch(`${MEDIA}/s/${id}/aula-host.json`, { headers });
    expect(host.status).toBe(200);
    expect(host.headers.get("cache-control")).toBe("no-store");
    expect(await host.json()).toEqual(HOST_DATA);
    // Only the videos have a page.
    for (const root of ["", "index.html"]) {
      expect((await fetch(`${MEDIA}/s/${id}/${root}`, { headers })).status, root).toBe(404);
    }
    // The names and the cache headers of the site (ADR 44).
    await servedNames(`${MEDIA}/s/${id}/`, "two-columns", { headers });
    // A page is asked for again each time, with the cookie: the grant was for the first load.
    const etag = (await fetch(videoPage, { headers })).headers.get("etag") ?? "";
    const known = await fetch(videoPage, { headers: { ...headers, "If-None-Match": etag } });
    expect(known.status).toBe(304);
    expect(known.headers.get("cache-control")).toBe("no-cache");
    expect((await fetch(videoPage, { headers: { "If-None-Match": etag } })).status).toBe(403);
    // One hour later, the page that is open plays, and the web app and the client are signed in.
    await local.run(OLD_YES);
    const opened = page.frames().find((one) => one.url() === videoPage);
    if (opened == null) throw new Error("the page has no frame of the video");
    // The page before the reload plays: wait for the new one, so that the click on Play is on it.
    const reloaded = page.waitForEvent("framenavigated", (one) => one === opened);
    await opened.evaluate(() => {
      window.location.reload();
    });
    await reloaded;
    await plays(page);
    await pageDataOf(link, session);
    expect((await tool(bearer, "list", {})).refused).toBe(false);
  });

  await step("the player plays the sounds of the build at once, with captions, and calls no model", async () => {
    const calls = cloud.speechCalls.length;
    // Still no kept setting: "Use initial" is the voice of the build.
    await page.goto(preview("maria/two-columns", "two-columns"));
    const frame = page.frameLocator("iframe");
    const player = frame.locator("main");
    await expect(player).toHaveAttribute("data-build", "done", { timeout: 120_000 });
    await expectPlayingVoice(page, `voice ${VOICE.name}`, frame, 120_000);
    await expectNoNarratorRow(frame);
    await frame.locator("main .play").click();
    await expect(frame.locator("main .caption-text")).toHaveText(/\S/u, { timeout: 60_000 });
    await expect(frame.getByRole("alert")).toBeHidden();
    expect(cloud.speechCalls.length).toBe(calls);
  });

  await step("a video in the voice of aula plays its sounds in the full player and in a card", async () => {
    const link = preview("george", "two-columns");
    const { page: videoPage, get } = await sitePage(link, session);
    const host: unknown = JSON.parse(await get(new URL("../aula-host.json", videoPage).href));
    expect(host).toMatchObject({
      prebuilt: {
        videos: { "two-columns": { narrator: GEORGE.id, prebuiltVoices: [GEORGE.id], mix: savedBy(GEORGE.id) } },
      },
    });
    await page.goto(link);
    const full = page.frameLocator("iframe");
    await expect(full.locator("main")).toHaveAttribute("data-build", "done", { timeout: 120_000 });
    await expectPlayingVoice(page, `voice ${GEORGE.name}`, full, 120_000);
    // A voice that the browser kept from another video does not speak this one.
    const opened = (): Frame => {
      const player = page.frames().find((one) => one.url() === videoPage);
      if (player == null) throw new Error("the page has no frame of the video");
      return player;
    };
    const maeve = '{"narrator":"phonon/maeve"}';
    await opened().evaluate((value) => {
      localStorage.setItem("aula.narrator", value);
    }, maeve);
    await page.reload();
    await expect(full.locator("main")).toHaveAttribute("data-build", "done", { timeout: 120_000 });
    await expectPlayingVoice(page, `voice ${GEORGE.name}`, full, 120_000);
    await expectNoNarratorRow(full);
    // The voice stays kept for the videos that have it. The next steps have no kept setting.
    expect(await opened().evaluate(() => localStorage.getItem("aula.narrator"))).toBe(maeve);
    await opened().evaluate(() => {
      localStorage.removeItem("aula.narrator");
    });
    await full.locator("main .play").click();
    await expect(full.locator("main .caption-text")).toHaveText(/\S/u, { timeout: 60_000 });
    await using chat = { page: await page.context().newPage(), [Symbol.asyncDispose]: () => chat.page.close() };
    const { view } = await showInHost(chat.page, bearer, [link]);
    const card = view.getByRole("article");
    await card.getByRole("button", { name: "Play" }).click();
    const lite = card.frameLocator("iframe");
    await expect(lite.locator("main")).toHaveAttribute("data-build", "done", { timeout: 120_000 });
    await lite.locator("main .play").click();
    await expect(lite.locator("main .caption-text")).toHaveText(/\S/u, { timeout: 60_000 });
    await expectNoNarratorRow(lite);
  });

  await step("the dialog has only the prebuilt voices, each one time, and a pick asks for its sounds", async () => {
    const link = preview("two-voices", "two-columns");
    const sounds: string[] = [];
    const ask = (request: { url(): string }) => {
      if (/\/aula-mix\/[0-9a-f]{64}$/.test(request.url())) sounds.push(request.url());
    };
    await page.goto(link);
    const full = page.frameLocator("iframe");
    const player = full.locator("main");
    await expect(player).toHaveAttribute("data-build", "done", { timeout: 120_000 });
    // The web app has the setting of the mode, for its pages and for the player in them.
    await press(full.getByRole("button", { name: "Settings" }), full);
    await expect(full.getByRole("menuitem", { name: /^Captions/ })).toBeVisible();
    await expect(full.getByRole("menuitem", { name: /^Appearance/ })).toHaveCount(0);
    await press(full.getByRole("button", { name: "Settings" }), full);
    const openVoices = async (frame: FrameLocator) => {
      await press(frame.getByRole("button", { name: "Settings" }), frame);
      await frame.getByRole("menuitem", { name: /^Narrator/ }).click();
      await expect(frame.locator('.voices-list [data-voice=""]')).toHaveAccessibleName(
        new RegExp(`^Use initial \\(${VOICE.name}\\)`),
      );
    };
    await full.locator("html").evaluate((html) => {
      html.dataset["mark"] = "the first load";
    });
    const pick = (voice: string) => full.locator(`.voices-list [data-voice="${voice}"]`).click();
    await openVoices(full);
    expect(await voices(full)).toEqual(["", GEORGE.id, VOICE.id]);
    page.on("request", ask);
    await pick(GEORGE.id);
    await expect.poll(() => sounds.length, { timeout: 30_000 }).toBeGreaterThan(0);
    await expectPlayingVoice(page, `voice ${GEORGE.name}`, full, 120_000);
    await expect(player).toHaveAttribute("data-build", "done", { timeout: 120_000 });
    await player.locator(".play").click();
    await expect(player).toHaveAttribute("data-playback", "playing", { timeout: 120_000 });
    page.off("request", ask);
    // The next steps have no kept setting.
    await openVoices(full);
    await pick("");
    await expectPlayingVoice(page, `voice ${VOICE.name}`, full, 120_000);
    // A change of the narrator does not load the player again.
    await expect(full.locator("html")).toHaveAttribute("data-mark", "the first load");
    // The time of a comment is that of the voice, and a click on it moves the player to that time (ADR 57).
    const data: { props: Pick<VideoProps, "sentences" | "video"> } = JSON.parse(
      (await page.locator('script[data-page="app"]').textContent()) ?? "null",
    );
    const { sentences, video } = data.props;
    const last = sentences.at(-1);
    if (last == null || sentences.length < 2) throw new Error("the video has no second sentence");
    await local.run(`INSERT INTO comments (id, project, video, chapter, number, sentence, "commit", text, created_by, platform, created_at)
       VALUES ('voices', '${financeId}', '${video}', '${last.chapter}', ${String(last.number)}, '${last.text.replaceAll("'", "''")}', '${base}', 'Voices', (SELECT id FROM people WHERE email = 'alice@example.com'), 'web', '2026-01-01T00:00:00Z')`);
    await page.reload();
    await expect(player).toHaveAttribute("data-build", "done", { timeout: 120_000 });
    const comments = page.getByRole("region", { name: "Comments", exact: true });
    await expect(comments).toContainText("On the published video · the draft keeps this part");
    const go = comments.getByRole("button", { name: /^Go to / });
    for (const voice of [VOICE, GEORGE]) {
      await openVoices(full);
      await pick(voice.id);
      await expectPlayingVoice(page, `voice ${voice.name}`, full, 120_000);
      await expect(player).toHaveAttribute("data-build", "done", { timeout: 120_000 });
      await full.getByRole("slider", { name: "Seek" }).fill("0");
      await expect(player.locator(".time")).toContainText("0:00 /");
      await expect(go).toHaveAccessibleName(/^Go to \d+:\d\d$/);
      await go.click();
      const shown = secondsOf((await go.innerText()).replace("Go to ", ""));
      // Each clock shows whole seconds: the two can differ by one.
      await expect
        .poll(async () => Math.abs(secondsOf(await player.locator(".time").innerText()) - shown))
        .toBeLessThanOrEqual(1);
    }
    await openVoices(full);
    await pick("");
    await expectPlayingVoice(page, `voice ${VOICE.name}`, full, 120_000);
    await local.run("DELETE FROM comments WHERE id = 'voices'");
    await using chat = { page: await page.context().newPage(), [Symbol.asyncDispose]: () => chat.page.close() };
    const { view } = await showInHost(chat.page, bearer, [link]);
    const card = view.getByRole("article");
    await card.getByRole("button", { name: "Play" }).click();
    const lite = card.frameLocator("iframe");
    await expect(lite.locator("main")).toHaveAttribute("data-build", "done", { timeout: 120_000 });
    await openVoices(lite);
    expect(await voices(lite)).toEqual(["", GEORGE.id, VOICE.id]);
  });

  await step(
    "watch gives the card URL of a video and its player: a page with no cookie reads them, another token gets 403",
    async () => {
      const result = await rpc(bearer, "tools/call", {
        name: "watch",
        arguments: { link: preview("maria/two-columns", "two-columns") },
      });
      expect(result["isError"], JSON.stringify(result)).not.toBe(true);
      const urls: unknown = result["structuredContent"];
      // The lite start data of the contract: the site root of the card, the video and its page.
      const start: unknown = Reflect.get(Object(urls), "start");
      expect(start).toMatchObject({ video: "two-columns", page: "two-columns/" });
      const card = `${String(Reflect.get(Object(start), "site"))}${String(Reflect.get(Object(start), "page"))}`;
      const player = String(Reflect.get(Object(urls), "player"));
      const token = new RegExp(`^${MEDIA}/card/([\\w-]+\\.[\\w-]+)/s/${site}/two-columns/$`).exec(card)?.[1] ?? "";
      expect(token, "the card URL has a token").not.toBe("");
      expect(playerAulaOf(player), player).toBe(VERSION);
      // A video of another commit with the same aula has the same player URL: a browser
      // keeps one engine.
      const sameAula = await rpc(bearer, "tools/call", {
        name: "watch",
        arguments: { link: preview("bob/columns", "two-columns") },
      });
      expect(String(Reflect.get(Object(sameAula["structuredContent"]), "player"))).toBe(player);
      const html = await (await openFile(card)).text();
      // The page of a video sets its base at the site root (`../` from `<video>/`): the player
      // files it names relative to that base are served at /card/<token>/s/<id>/aula-npm/assets/.
      const baseHref = /<base href="([^"]*)" \/>/.exec(html)?.[1];
      expect(baseHref, "the page of the video names the site root as its base").toBe("../");
      const asset = /(?:src|href)="([^"]*aula-npm\/assets\/[^"]+\.js)"/.exec(html)?.[1] ?? "";
      expect(asset, "the page of the video loads a player file").not.toBe("");
      const assetUrl = new URL(asset, new URL(baseHref ?? "", card)).href;
      expect(assetUrl.startsWith(`${MEDIA}/card/${token}/s/${site}/aula-npm/assets/`), assetUrl).toBe(true);
      const assetBytes = Buffer.from(await (await openFile(assetUrl)).arrayBuffer());
      const manifest = await manifestUrl(card, async (url) => (await openFile(url)).text());
      const manifestName = manifest.slice(card.length);
      const bundle: unknown = await (await openFile(manifest)).json();
      expect(Reflect.get(Object(bundle), "title")).toBe("Two Columns");
      expect(await (await openFile(`${MEDIA}/card/${token}/s/${site}/aula-host.json`)).json()).toEqual(HOST_DATA);
      expect(sound).toMatch(/^[0-9a-f]{64}$/);
      expect(
        (await (await openFile(`${MEDIA}/card/${token}/s/${site}/aula-mix/${sound}`)).arrayBuffer()).byteLength,
      ).toBeGreaterThan(0);
      // The player of the aula version, with no token: the same bytes, for every card.
      const npmPath = assetUrl.slice(`${MEDIA}/card/${token}/s/${site}/aula-npm/`.length);
      const shared = await openFile(`${MEDIA}/aula-npm/${VERSION}/${npmPath}`);
      expect(shared.headers.get("cache-control")).toBe("public, max-age=31536000, immutable");
      // The page of the card is asked for again each time, and the token still gives it.
      const cardPage = await openFile(card);
      expect(cardPage.headers.get("cache-control")).toBe("no-cache");
      const knownPage = await fetch(card, { headers: { "If-None-Match": cardPage.headers.get("etag") ?? "" } });
      expect(knownPage.status).toBe(304);
      await knownPage.body?.cancel();
      expect(Buffer.from(await shared.arrayBuffer()).equals(assetBytes)).toBe(true);
      expect((await fetch(`${MEDIA}/aula-npm/${VERSION}/two-columns/index.html`)).status).toBe(404);
      // No other path serves the player or a CDN file: not /public/player/<version>/, and not /<key>.
      expect((await fetch(`${MEDIA}/public/player/${VERSION}/${npmPath}`)).status).toBe(404);
      const weights = keyOfHostedUrl(hostedUrl);
      for (const origin of [APP, MEDIA]) {
        const answer = await fetch(`${origin}/${weights}`);
        expect(answer.status, `${origin}/${weights}`).toBe(404);
        await answer.body?.cancel();
      }
      // A CDN file at /aula-cdn/<key> on both origins, for anyone; a key that is not in the
      // manifest is 404.
      for (const origin of [APP, MEDIA]) {
        const answer = await fetch(`${origin}/aula-cdn/${weights}`);
        expect(answer.status, `${origin}/aula-cdn/${weights}`).toBe(200);
        expect(answer.headers.get("access-control-allow-origin")).toBe("*");
        await answer.body?.cancel();
        const missing = `${origin}/aula-cdn/aula-voice/models/aula-voice/aula-voice-${"0".repeat(8)}.avw`;
        expect((await fetch(missing)).status, missing).toBe(404);
      }
      // The install does not keep a CDN file with other bytes.
      const wrong = keyOfVoice("phonon/zoey");
      cloud.host.corrupt.add(`/${CDN_FOLDER}${wrong}`);
      const changedFile = await fetch(`${MEDIA}/${CDN_FOLDER}${wrong}`);
      expect([changedFile.status, await changedFile.text()]).toEqual([
        404,
        `this app cannot get this CDN file: ${cloud.host.url}/${CDN_FOLDER}${wrong} does not have its SHA-256\n`,
      ]);
      expect(local.hasObject(`cdn/${wrong}`)).toBe(false);
      // The token has no end of its own. A changed token and a token of another site get 403.
      const [payload = "", signature = ""] = token.split(".");
      const changed = `${payload}.${signature.startsWith("A") ? "B" : "A"}${signature.slice(1)}`;
      const claims: unknown = JSON.parse(Buffer.from(payload, "base64url").toString());
      const good = { kind: "media-card", site, sign_in: Reflect.get(Object(claims), "sign_in") };
      expect(claims).toEqual(good);
      const otherSite = signedToken({ ...good, site: "nosuchlinkxx" });
      const grantKind = signedToken({ ...good, kind: "media-session" });
      const otherSignIn = signedToken({ ...good, sign_in: 1_000_000 });
      for (const bad of [changed, otherSite, grantKind, otherSignIn]) {
        const answer = await fetch(`${MEDIA}/card/${bad}/s/${site}/two-columns/${manifestName}`, {
          headers: { Origin: "null" },
        });
        expect(answer.status).toBe(403);
      }
      // A token that the tests sign for this site works: the 403s above come from their claims.
      expect((await fetch(`${MEDIA}/card/${signedToken(good)}/s/${site}/two-columns/${manifestName}`)).status).toBe(
        200,
      );
      // /s/<id>/ still needs the grant or the cookie, but its player at /s/<id>/aula-npm/ is public.
      expect((await fetch(`${MEDIA}/s/${site}/two-columns/${manifestName}`)).status).toBe(403);
      const sitePlayer = await fetch(`${MEDIA}/s/${site}/aula-npm/${npmPath}`);
      expect(sitePlayer.status).toBe(200);
      expect(Buffer.from(await sitePlayer.arrayBuffer()).equals(assetBytes)).toBe(true);
      // watch refuses a link that is not a video of the app.
      const other = "https://example.com/r/finance/two-columns/";
      const refused = await tool(bearer, "watch", { link: other });
      expect(refused.refused).toBe(true);
      expect(refused.text).toContain(`${other} is not a link of this app`);
    },
  );

  await step("the button of the card of an open draft opens the page of the draft", async () => {
    await using chat = { page: await page.context().newPage(), [Symbol.asyncDispose]: () => chat.page.close() };
    const { view, log } = await showInHost(chat.page, bearer, [preview("maria/two-columns", "two-columns")]);
    const card = view.getByRole("article");
    await expect(card.getByText("Draft: two columns", { exact: true })).toBeVisible();
    // The row can cut its text: the tooltip has all of it, with the project.
    await expect(card.getByTitle("Two Columns · Draft: two columns · finance", { exact: true })).toBeVisible();
    await card.getByRole("link", { name: "Review and publish", exact: true }).click();
    const draftPage = `${APP}/projects/finance/drafts/maria/two-columns`;
    await expect.poll(() => log.opened, { timeout: 30_000 }).toEqual([draftPage]);
  });

  await step("a person comments on a draft from its card: the chat gets the message and the place", async () => {
    const link = preview("maria/two-columns", "two-columns");
    await using chat = { page: await page.context().newPage(), [Symbol.asyncDispose]: () => chat.page.close() };
    const { view, log } = await showInHost(chat.page, bearer, [link]);
    const card = view.getByRole("article");
    await card.getByRole("button", { name: "Play" }).click();
    const frame = card.frameLocator("iframe");
    const player = frame.locator("main");
    await expect(player).toHaveAttribute("data-build", "done", { timeout: 120_000 });
    await player.locator(".play").click();
    await expect(player).toHaveAttribute("data-playback", "playing");
    await press(frame.getByRole("button", { name: "Comment", exact: true }), frame);
    await expect(player).toHaveAttribute("data-playback", "paused");
    // The text box is in the place of the row.
    const row = card.getByRole("link", { name: "Review and publish", exact: true });
    await expect(row).toHaveCount(0);
    const sentence = "A bank owns loans. On the other side, it owes deposits.";
    const place = card.getByRole("button", { name: "show the sentence" });
    const time = await place.innerText();
    expect(time).toMatch(/^\d+:\d\d$/);
    await place.click();
    await expect(card.getByText(`“${sentence}”`)).toBeVisible();
    const send = card.getByRole("button", { name: "Send to the chat" });
    await expect(send).toBeDisabled();
    await card.getByRole("textbox", { name: "Comment" }).fill("Say what equity is.");
    await send.click();
    await expect(row).toBeVisible();
    await expect(player).toHaveAttribute("data-playback", "paused");
    const start = `Start a thread on the draft "two columns" with this comment on "Two Columns", chapter "A bank in two columns" ("${sentence}"):`;
    expect(log.messages).toEqual([{ role: "user", text: `${start}\n\nSay what equity is.\n\n${link}` }]);
    expect(log.context).toHaveLength(1);
    expect(log.context[0]?.replace(/^\d\d:\d\d:\d\d /, "")).toBe(
      `paused "Two Columns" (draft "two columns") at ${time} with the voice ${VOICE.id}: "${sentence}" ${link}`,
    );
  });

  await step("Publish refuses a failed build, and publishes onboarding: one squash commit, a version", async () => {
    const draft = { address: "finance", branch: "maria/two-columns", commit: base, base: "none" };
    const shortId = await actionAs(session, "/actions/draft/publish", "POST", { ...draft, commit: "c3d4" });
    expect(shortId.status).toBe(400);
    const noProject = { ...draft, address: "nosuchproject" };
    expect((await actionAs(session, "/actions/draft/publish", "POST", noProject)).status).toBe(404);
    const signedOut = await actionAs(null, "/actions/draft/publish", "POST", draft);
    expect(signedOut.headers.get("location")).toContain("/login?next=");
    expect(await publishAs(session, { ...draft, branch: "bob/columns" })).toContain(
      "the draft moved: review its new changes, then publish it",
    );
    expect(main()).toBe("");
    expect(
      (
        await fetch(published("two-columns"), {
          redirect: "manual",
          headers: { Cookie: `aula-session=${session}` },
        })
      ).status,
    ).toBe(404);

    expect(await publishAs(session, { ...draft, branch: "broken", commit: commits["broken"] ?? "" })).toContain(
      "the build of the draft failed",
    );

    // A project with a draft and nothing published keeps the steps to its first video.
    await page.goto(`${APP}/projects/onboarding`);
    await expect(page.getByRole("main")).toContainText("Nothing is published yet.");
    await expect(page.getByRole("heading", { level: 2, name: "1. Connect Claude", exact: true })).toBeVisible();
    await expect(page.getByRole("heading", { level: 2, name: "2. Ask for a video", exact: true })).toBeVisible();

    // The first version of onboarding: a commit with no parent, the tree of the draft, and a
    // message of the title and the trailers.
    //
    // The database refuses the build of the version after git took it. The person gets the error page, and not the
    // error. Its link opens the draft, which is published, and Retry gives the version its build.
    await local.run(
      `CREATE FUNCTION broken() RETURNS TRIGGER LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'broken'; END $$;
       CREATE TRIGGER broken BEFORE INSERT ON builds FOR EACH ROW EXECUTE FUNCTION broken()`,
    );
    const draftPage = `${APP}/projects/onboarding/drafts/first-week`;
    await page.goto(draftPage);
    await page.getByRole("button", { name: "Publish", exact: true }).click();
    const failed = page.getByRole("main");
    await expect(failed.getByRole("heading", { level: 1, name: "Error 500", exact: true })).toBeVisible();
    await expect(failed).toContainText("aula-cloud failed: its log has the error");
    await expect(failed).not.toContainText("broken");
    await expect(page.locator("dialog#inertia-error-dialog")).toHaveCount(0);
    expect(page.url()).toBe(draftPage);
    await expect(failed.getByRole("link", { name: "Home", exact: true })).toHaveAttribute("href", "/");
    await failed.getByRole("link", { name: "Go back", exact: true }).click();
    await expect(page.getByRole("heading", { level: 1, name: "your first week", exact: true })).toBeVisible();
    await expect(page.getByRole("main")).toContainText(/Published as\s*version 1/);
    await local.run("DROP FUNCTION broken CASCADE");
    await page.goto(`${APP}/projects/onboarding/history/1`);
    const retry = page.getByRole("button", { name: "Retry", exact: true });
    await retry.click();
    await expect(retry).toHaveCount(0);
    const onboardingMain = mainVersion(onboarding);
    expect(onboardingMain.parents).toEqual([]);
    expect(tree(onboarding, onboardingMain.commit)).toBe(tree(onboarding, firstWeek));
    await page.goto(`${APP}/projects/onboarding/history/1`);
    // Each name says what it is, also when the project, the draft and the video have one name.
    await expect(page.getByRole("heading", { level: 1, name: "Version 1", exact: true })).toBeVisible();
    await expect(page.locator(".aula-top-bar").getByRole("link", { name: "Project onboarding" })).toBeVisible();
    await expect(page.getByRole("main")).toContainText("from the draft your first week");
    await expect(page.getByText("The first version", { exact: true })).toBeVisible();
    expect(onboardingMain.message.split("\n")).toEqual([
      "your first week",
      "",
      "Draft: first-week",
      `Source: ${firstWeek}`,
      "Base: none",
      "Published-by: alice@example.com",
      expect.stringMatching(/^Aula: \d+\.\d+\.\d+/),
      `Squashed: ${firstWeek} your first week`,
    ]);
    // The draft keeps its ref, and the archive keeps the published head.
    expect(refOf(onboarding, "refs/heads/first-week")).toBe(firstWeek);
    expect(refOf(onboarding, "refs/archive/first-week/published-1")).toBe(firstWeek);
    // The squash commit has a build copied from the draft's current build: same site, and no new build runs.
    const sourceBuild = (
      await local.rows(`SELECT id, site FROM builds WHERE project = '${onboardingId}' AND "commit" = '${firstWeek}'`)
    )[0];
    expect(sourceBuild?.["id"]).toBe(`${onboardingId}@${firstWeek}/1`);
    const copied = await local.rows(
      `SELECT id, state, site, branch, warnings FROM builds WHERE project = '${onboardingId}' AND "commit" = '${onboardingMain.commit}'`,
    );
    expect(copied).toEqual([
      {
        id: `${onboardingId}@${onboardingMain.commit}/1`,
        state: "passed",
        site: sourceBuild?.["site"],
        branch: "main",
        warnings: 1,
      },
    ]);

    // The first version of finance.
    expect(await publishAs(session, draft)).toBeNull();
    const first = mainVersion(work);
    expect(first.message.split("\n")[0]).toBe("two columns");
    expect(first.parents).toEqual([]);
    expect(tree(work, first.commit)).toBe(tree(work, base));
  });

  await step("show gives one card for each video: its title, draft or published, project, and its button", async () => {
    const link = preview("maria/two-columns", "two-columns");
    const publishedLink = published("two-columns");
    await using chat = { page: await page.context().newPage(), [Symbol.asyncDispose]: () => chat.page.close() };
    const { view, log } = await showInHost(chat.page, bearer, [link, publishedLink]);
    const cards = view.getByRole("article");
    await expect(cards).toHaveCount(2);
    const draft = cards.nth(0);
    await expect(draft.getByRole("heading")).toHaveText("Two Columns");
    // The card shows the name of the draft and no id: no branch, no commit.
    await expect(draft.getByText("Published as version 1: two columns", { exact: true })).toBeVisible();
    await expect(draft).not.toContainText(base.slice(0, 7));
    const open = draft.getByRole("link", { name: "Full player", exact: true });
    await expect(open).toHaveAttribute("href", link);
    await expect(draft.getByRole("button", { name: "Play" })).toBeVisible();
    await open.click();
    await expect.poll(() => log.opened, { timeout: 30_000 }).toEqual([link]);

    const publishedCard = cards.nth(1);
    await expect(publishedCard.getByRole("heading")).toHaveText("Two Columns");
    await expect(publishedCard.getByText("Published", { exact: true })).toBeVisible();
    const openPublished = publishedCard.getByRole("link", { name: "Full player", exact: true });
    await expect(openPublished).toHaveAttribute("href", publishedLink);
    await expect(publishedCard.getByRole("button", { name: "Play" })).toBeVisible();
    await openPublished.click();
    await expect.poll(() => log.opened, { timeout: 30_000 }).toEqual([link, publishedLink]);

    await expect(view.getByRole("button", { name: "Publish", exact: true })).toHaveCount(0);
    // With no click on Play, the card calls no tool and loads nothing.
    expect(log.calls).toEqual([]);
    expect(log.context).toEqual([]);
    expect(log.requests).toEqual([]);
    expect(log.blocked).toEqual([]);

    // A published draft takes no comment.
    await draft.getByRole("button", { name: "Play" }).click();
    const player = draft.frameLocator("iframe");
    await expect(player.locator("main")).toHaveAttribute("data-build", "done", { timeout: 120_000 });
    await expect(player.getByRole("button", { name: "Comment", exact: true })).toHaveCount(0);
  });

  await step(
    "Play of a card plays the video in the card, from the media origin only; the code of the video calls no tool",
    async () => {
      const link = preview("carol/columns", "two-columns");
      const callsBeforePlay = cloud.speechCalls.length;
      const buildsOfBase = `SELECT id FROM builds WHERE project = '${financeId}' AND "commit" = '${base}'`;
      const buildsBefore = await local.rows(buildsOfBase);
      await using chat = { page: await page.context().newPage(), [Symbol.asyncDispose]: () => chat.page.close() };
      const { view, log } = await showInHost(chat.page, bearer, [link]);
      const card = view.getByRole("article");
      await card.getByRole("button", { name: "Play" }).click();
      // The player is a nested frame of a blob: document, with scripts only.
      const nested = card.locator("iframe");
      await expect(nested).toHaveAttribute("sandbox", "allow-scripts");
      expect(await nested.getAttribute("src")).toMatch(/^blob:/);
      const frame = card.frameLocator("iframe");
      const player = frame.locator("main");
      await expect(player).toHaveAttribute("data-build", "done", { timeout: 120_000 });
      // The person starts the sound with the play button of the player.
      await frame.locator("main .play").click();
      await expect(frame.locator("main .caption-text")).toHaveText(/\S/u, { timeout: 60_000 });
      await expect(frame.getByRole("alert")).toBeHidden();
      expect(cloud.speechCalls).toHaveLength(callsBeforePlay);
      await expectNoNarratorRow(frame);
      // The button stays.
      await card.getByRole("link", { name: "Review and publish", exact: true }).click();
      const draftPage = `${APP}/projects/finance/drafts/carol/columns`;
      await expect.poll(() => log.opened, { timeout: 30_000 }).toEqual([draftPage]);
      // The host got the call of watch only: the code of the video posted a call of retry to each
      // window above it, and it made no build.
      expect(log.calls.map((call) => Reflect.get(Object(call.params), "name"))).toEqual(["watch"]);
      expect(await local.rows(buildsOfBase)).toEqual(buildsBefore);
      // The card and its player made requests to the media origin only: the sounds of the
      // build, with no speech of a sentence and no stem of the music.
      expect(log.requests.filter((url) => !url.startsWith(`${MEDIA}/`))).toEqual([]);
      expect(log.requests.some((url) => /\/aula-mix\/[0-9a-f]{64}$/.test(url))).toBe(true);
      expect(log.requests.filter((url) => /\/aula-speech\/|\.wav$/.test(url))).toEqual([]);
      // No voice model file, and no chunk of the code that reads it.
      expect(
        log.requests.filter((url) => url.endsWith(`/${hostedName}`) || /\/assets\/live-voices-[\w-]+\.js$/.test(url)),
      ).toEqual([]);
      expect(log.blocked).toEqual([]);
    },
  );

  await step("show refuses a link that is not a video of the app", async () => {
    const other = "https://example.com/r/finance/two-columns/";
    const refused = await tool(bearer, "show", { links: [other] });
    expect(refused.refused).toBe(true);
    expect(refused.text).toContain(`${other} is not a link of this app`);
    const missing = await tool(bearer, "show", { links: [published("no-such-video")] });
    expect(missing.refused).toBe(true);
    expect(missing.text).toContain(`${published("no-such-video")} is no video`);
  });

  await step("a card of a link shows Loading… while its build runs and Error when it failed", async () => {
    const commit = "e".repeat(40);
    const at = new Date().toISOString();
    await local.run(
      `INSERT INTO builds (id, project, branch, "commit", n, state, pushed_by, platform, created_at) VALUES ('${financeId}@${commit}/1', '${financeId}', 'waiting-draft', '${commit}', 1, 'running', '${await personId("alice@example.com")}', 'mcp', '${at}')`,
    );
    const link = `${APP}/r/finance/@${commit}/two-columns/`;
    await using chat = { page: await page.context().newPage(), [Symbol.asyncDispose]: () => chat.page.close() };
    const { view } = await showInHost(chat.page, bearer, [link]);
    const card = view.getByRole("article");
    await card.getByRole("button", { name: "Play" }).click();
    await expect(card.getByText("Loading…", { exact: true })).toBeVisible();
    await expect(card.locator("iframe")).toHaveCount(0);
    await local.run(`UPDATE builds SET state = 'failed', ended_at = '${at}' WHERE id = '${financeId}@${commit}/1'`);
    await expect(card.getByText("Error", { exact: true })).toBeVisible({ timeout: 10_000 });
    await expect(card.locator("iframe")).toHaveCount(0);
    await expect(card.getByRole("link", { name: "Full player", exact: true })).toBeVisible();
    await local.run(`DELETE FROM builds WHERE id = '${financeId}@${commit}/1'`);
  });

  /** The panel of a repository on the home page. */
  const section = (repository: string) => page.getByRole("listitem", { name: `Project ${repository}`, exact: true });

  /** The loads of a document in the tab: a move inside the web app is an Inertia visit, not a load. */
  let loads = 0;
  page.on("load", () => {
    loads += 1;
  });

  await step("a project shows its playlists", async () => {
    await page.goto(`${APP}/`);
    await expect(page.getByRole("button", { name: "alice@example.com" })).toBeVisible();
    // aula's mark is the favicon, and the home button of the top bar (its box is that of mark.svg).
    await expect(page.locator('head link[rel="icon"]')).toHaveAttribute("href", faviconHref(MARK));
    // The names of the script and the style have a hash of their content.
    await expect(page.locator('head link[rel="stylesheet"]')).toHaveAttribute("href", /^\/app\/app-[\da-f]{8}\.css$/);
    await expect(page.locator("head script[src]")).toHaveAttribute("src", /^\/app\/app-[\da-f]{8}\.js$/);
    // The server serves them with no session, and the browser keeps them for one year.
    const files = await page
      .locator('head link[rel="stylesheet"], head script[src]')
      .evaluateAll((all) => all.map((one) => one.getAttribute("href") ?? one.getAttribute("src") ?? ""));
    expect(files).toHaveLength(2);
    const folder = join(ROOT, "packages/aula-cloud-client/dist");
    const built = readdirSync(join(folder, "app"), { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile() && !entry.parentPath.endsWith(".vite"))
      .map((entry) => join(entry.parentPath, entry.name).slice(folder.length));
    expect(built).toEqual(expect.arrayContaining(files));
    const served = new Map<string, Buffer>();
    for (const file of built) {
      const answer = await fetch(`${APP}${file}`);
      served.set(file, Buffer.from(await answer.arrayBuffer()));
      expect(answer.status, file).toBe(200);
      expect(Object.fromEntries(answer.headers), file).toMatchObject({
        "cache-control": "public, max-age=31536000, immutable",
        "cross-origin-resource-policy": "same-origin",
      });
    }
    expect(await wrongHashes(served)).toEqual([]);
    // The pages of the web app are asked for again each time.
    const homePage = await fetch(`${APP}/`, { headers: { Cookie: `aula-session=${session}` } });
    expect(homePage.headers.get("cache-control")).toBe("no-cache");
    await homePage.body?.cancel();
    // The browser does not keep the 404 of an unknown file, and it is not a page.
    const unknown = await fetch(`${APP}/app/app-00000000.js`);
    expect(unknown.status).toBe(404);
    expect(unknown.headers.get("cache-control")).toBe("no-cache");
    expect(await unknown.text()).toBe("");
    const home = page.locator(".aula-top-bar").getByRole("link", { name: "Home", exact: true });
    await expect(home.locator("svg")).toHaveAttribute("viewBox", "0 0 32 32");
    const loaded = loads;
    await expect(page.getByRole("heading", { level: 1, name: "Projects", exact: true })).toBeVisible();
    await expect(page.getByRole("tablist", { name: "Home tabs" }).getByRole("tab")).toHaveText([
      "Projects",
      "Activity",
      "People",
    ]);
    await section("finance")
      .getByRole("link", { name: /^finance/ })
      .click();
    await page.waitForURL(`${APP}/projects/finance`);
    // The repository of finance is one playlist of two videos, and its main is published.
    await expect(page.getByRole("heading", { level: 2, name: "Finance", exact: true })).toBeVisible();
    const series = page.getByRole("region", { name: "Finance", exact: true });
    await expect(series.getByRole("link", { name: /Two Columns(?! Short)/ })).toHaveAttribute(
      "href",
      published("two-columns"),
    );
    await expect(page.getByRole("main")).toContainText("1 playlist · 2 videos");
    await expect(page.getByRole("heading", { name: "1. Connect Claude", exact: true })).toHaveCount(0);
    expect(loads).toBe(loaded);
    // The reads of the git views need a session: a request with no session gets 401.
    expect((await fetch(`${APP}/api/artifacts/namespaces/default/repos`)).status).toBe(401);
  });

  await step("a new person sees no Code tab, Builds tab or code diff until they turn on code mode", async () => {
    const tabs = page.getByRole("tablist", { name: "Project tabs" });
    await expect(tabs.getByRole("tab", { name: "Code", exact: true })).toHaveCount(0);
    await expect(tabs.getByRole("tab", { name: "Builds", exact: true })).toHaveCount(0);
    await expect(tabs.getByRole("tab", { name: /^Drafts, \d+ open$/ })).toBeVisible();
    await page.goto(`${APP}/projects/finance/drafts/bob/columns`);
    await expect(page.getByRole("region", { name: "Code changes" })).toHaveCount(0);
    await expect(page.getByRole("main").getByText("Passed", { exact: true })).toHaveCount(0);
    // Changes is the first tab and the default: the diff against the base. Outside code mode the
    // page shows no commits.
    await expect(page.getByRole("tab", { name: "Changes", exact: true })).toHaveAttribute("aria-selected", "true");
    await expect(page.getByRole("region", { name: "Changes", exact: true })).toContainText("Two Columns by Bob");
    await expect(page.getByRole("tab", { name: /^(Commits|Builds)/ })).toHaveCount(0);
    await expect(page.getByRole("link", { name: "Open player", exact: true })).toHaveCount(0);
    // The Videos tab: each video of the newest passed build, with its thumbnail
    // (a click plays it) and its chapters, each of which plays the video.
    const bobLink = preview("bob/columns", "two-columns").slice(APP.length);
    await page.getByRole("tab", { name: "Videos", exact: true }).click();
    expect(page.url()).toBe(`${APP}/projects/finance/drafts/bob/columns`);
    const draftVideos = page.getByRole("region", { name: "Videos", exact: true });
    await expect(page.getByRole("region", { name: "Changes", exact: true })).toHaveCount(0);
    const bobVideo = draftVideos.getByRole("listitem").filter({ hasText: "Two Columns by Bob" }).first();
    const bobWatch = bobVideo.getByRole("link", { name: "Watch Two Columns by Bob", exact: true });
    await expect(bobWatch).toHaveAttribute("href", bobLink);
    await expect(bobWatch.locator("img")).toHaveAttribute("src", /^\/stills\/finance\/[0-9a-f]{64}$/);
    const bobChapters = bobVideo.getByRole("button", { name: /^\d+ chapters?$/ });
    if ((await bobChapters.getAttribute("aria-expanded")) !== "true") await bobChapters.click();
    // A link of a chapter has its place, and the page of the video takes it out of the address bar.
    const bobChapter = bobVideo.getByRole("link", { name: /A bank in two columns/ });
    await expect(bobChapter).toHaveAttribute("href", `${bobLink}?at=a-bank-in-two-columns`);
    await bobChapter.click();
    await expect(page).toHaveURL(preview("bob/columns", "two-columns"));
    await expect.poll(() => page.frames().at(-1)?.url()).toMatch(/\/two-columns\/\?chapterNumber=1$/);
    const atChapter = page.frameLocator("iframe").locator("main");
    await expect(atChapter).toHaveAttribute("data-build", "done", { timeout: 120_000 });
    // The title card is before the chapter.
    await expect(atChapter.locator(".time")).not.toContainText("0:00 /");
    await expect(atChapter).toHaveAttribute("data-playback", "paused");
    await page.goto(`${APP}/projects/finance/drafts/bob/columns`);
    const bob = commits["bob/columns"] ?? "";
    // A writer publishes or closes an open draft: no approval step.
    await expect(page.getByText("Not published", { exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Publish", exact: true })).toBeEnabled();
    // The primary button has the fill for white text (ADR 37).
    const publish = page.getByRole("button", { name: "Publish", exact: true });
    await expectWhiteText(publish, "--aula-accent-fill");
    await page.getByRole("button", { name: "More about bob/columns" }).click();
    await expect(page.getByRole("menuitem")).toHaveText(["Rename", "Close", "Info"]);
    // Info has the version of aula and the voices. The page does not show them.
    await page.getByRole("menuitem", { name: "Info" }).click();
    const info = page.getByRole("dialog", { name: "Info" });
    await expect(info).toContainText(`Made with aula ${VERSION}`);
    await expect(info).toContainText(`This app is on aula ${VERSION}`);
    await expect(info).toContainText(VOICE.id);
    await page.keyboard.press("Escape");
    await expect(info).toBeHidden();
    await expect(page.getByRole("main")).not.toContainText(VERSION);
    await expect(page.getByRole("main")).not.toContainText(VOICE.id);
    await expect(page.getByRole("button", { name: "Approve" })).toHaveCount(0);
    // A failed draft has no error details outside code mode: its banner links to the page of its
    // newest build, with its errors, and Publish is disabled.
    await page.goto(`${APP}/projects/finance/drafts/broken`);
    await expect(page.getByRole("region", { name: "Errors" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Publish", exact: true })).toBeDisabled();
    const brokenCommit = commits["broken"] ?? "";
    const error = page.getByRole("link", { name: "The newest build failed", exact: true });
    await expect(error).toHaveAttribute("href", `/projects/finance/builds/${brokenCommit}/1`);
    const visits = loads;
    await error.click();
    await page.waitForURL(`${APP}/projects/finance/builds/${brokenCommit}/1`);
    expect(loads).toBe(visits);
    // The warnings are in a group for each rule and video. An open group shows one page of 10 at a time.
    const warnings = page.getByRole("region", { name: "Errors and warnings" });
    const group = warnings.getByRole("button", { name: /^test-pace two-columns-short/ });
    const rows = warnings.getByRole("listitem").filter({ hasText: "Fix: say it in fewer words" });
    const previous = warnings.getByRole("button", { name: "Previous page" });
    const next = warnings.getByRole("button", { name: "Next page" });
    const expectFirstPage = async () => {
      await expect(rows).toHaveCount(0);
      await group.click();
      await expect(warnings).toContainText("1–10 of 21");
      await expect(rows.last()).toContainText("part 10 is slow");
      await expect(previous).toBeDisabled();
    };
    await expect(warnings).toContainText("1 error and 21 warnings");
    await expectFirstPage();
    const entries = await page.evaluate(() => history.length);
    const answered = page.waitForResponse(`${APP}/actions/build/warnings`);
    await next.click();
    // The answer has only the prop that the page asks for.
    const { props }: { props: object } = await (await answered).json();
    expect(Object.keys(props)).toEqual(["errors", "warnings"]);
    await expect(warnings).toContainText("11–20 of 21");
    await expect(rows.last()).toContainText("part 20 is slow");
    await next.click();
    await expect(warnings).toContainText("21–21 of 21");
    await expect(rows.last()).toContainText("part 21 is slow");
    await expect(next).toBeDisabled();
    await previous.click();
    await expect(warnings).toContainText("11–20 of 21");
    // The position in the list is not in the URL or in the history: a reload shows the first page.
    expect(page.url()).toBe(`${APP}/projects/finance/builds/${brokenCommit}/1`);
    expect(await page.evaluate(() => history.length)).toBe(entries);
    expect(loads).toBe(visits);
    await page.reload();
    await expectFirstPage();
    // Outside code mode a build is one item: its draft, its state, its errors, Ask agent and Retry, with no steps, no
    // file and no id.
    await expect(warnings).toContainText("a broken chapter");
    await expect(warnings.getByRole("link")).toHaveCount(0);
    await expect(warnings.getByRole("button", { name: /^Log line/ })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Retry", exact: true })).toBeEnabled();
    await expect(page.getByRole("button", { name: "Ask agent", exact: true })).toBeEnabled();
    await expect(page.getByRole("region", { name: "Steps" })).toHaveCount(0);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Failed Build of broken");
    await expect(page.getByRole("main")).not.toContainText(brokenCommit.slice(0, 7));
    // The page of a draft shows its name, its author and its time: no branch and no commit.
    await page.goto(`${APP}/projects/finance/drafts/maria/two-columns`);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("two columns");
    await expect(page.getByRole("region", { name: "Changes", exact: true })).toBeVisible();
    await expect(page.getByRole("main")).not.toContainText("maria/two-columns");
    await expect(page.getByRole("main")).not.toContainText(base.slice(0, 7));
    // A draft whose build passed with warnings says their number, with the link of its build.
    await page.goto(`${APP}/projects/finance/drafts/warned`);
    await page.getByRole("link", { name: "The newest build passed with 2 warnings", exact: true }).click();
    await page.waitForURL(`${APP}/projects/finance/builds/${commits["warned"] ?? ""}/1`);
    await expect(page.getByRole("main")).toContainText(/Passed\s*2 warnings/);
    await expect(warnings.getByRole("listitem")).toHaveText([
      "two-columns › chapter 1part 1 is slowFix: say it in fewer words",
      "two-columns-short › chapter 1part 1 is slowFix: say it in fewer words",
    ]);
    await expect(warnings.getByRole("button")).toHaveCount(0);
    // The commit page of the failed draft has the state of its build, with the link of the build.
    await page.goto(`${APP}/projects/finance/commit/${brokenCommit}`);
    const failedState = page.getByRole("link", { name: "Failed", exact: true });
    await expect(failedState).toHaveAttribute("href", `/projects/finance/builds/${brokenCommit}/1`);
    await failedState.click();
    await page.waitForURL(`${APP}/projects/finance/builds/${brokenCommit}/1`);
    await expect(warnings).toContainText("a broken chapter");
    // The Drafts page is one table: each draft has its name and its state, and no id and no button.
    await page.goto(`${APP}/projects/finance/drafts`);
    await expect(page.getByRole("columnheader")).toHaveText(["Draft", "Author", "Updated"]);
    await expect(page.getByRole("table")).not.toContainText("maria/two-columns");
    await expect(page.getByRole("heading", { name: /Drafts of/ })).toHaveCount(0);
    await expect(page.getByRole("navigation", { name: "Draft states" })).toHaveCount(0);
    // The tab and the home page have the number of the drafts that are not published.
    const open = await page.getByRole("row").filter({ hasText: "Not published" }).count();
    await expect(page.getByRole("tab", { name: `Drafts, ${String(open)} open`, exact: true })).toBeVisible();
    await page.goto(`${APP}/`);
    await expect(
      section("finance").getByRole("link", { name: `${String(open)} open drafts`, exact: true }),
    ).toBeVisible();
    await page.goBack();
    const bobRow = page.getByRole("row").filter({ hasText: "bob/columns" });
    await expect(bobRow).toContainText("bob/columns");
    await expect(bobRow).toContainText("Not published");
    await expect(bobRow.getByRole("link", { name: "Open player", exact: true })).toHaveCount(0);
    await expect(bobRow.getByRole("button")).toHaveCount(0);
    const brokenRow = page.getByRole("row").filter({ hasText: "broken" });
    await expect(brokenRow).toContainText(/Not published\s*Failed/);
    await bobRow.click();
    await page.waitForURL(`${APP}/projects/finance/drafts/bob/columns`);
    await page.goto(`${APP}/projects/finance/commit/${bob}`);
    // The top bar of a commit has the link to its project, with code mode off and on.
    const bar = page.locator(".aula-top-bar");
    const up = bar.getByRole("link", { name: "Project finance", exact: true });
    await expect(up).toHaveAttribute("href", "/projects/finance");
    // The name of the draft is a link to the draft page.
    await expect(page.getByRole("main").getByRole("link", { name: "bob/columns", exact: true })).toHaveAttribute(
      "href",
      "/projects/finance/drafts/bob/columns",
    );
    await expect(page.getByRole("region", { name: "Changes of the code" })).toHaveCount(0);
    await expect(page.getByRole("region", { name: "Builds" })).toHaveCount(0);
    await expect(page.getByRole("link", { name: "Open video", exact: true })).toHaveAttribute(
      "href",
      preview("bob/columns", "two-columns"),
    );

    // The profile menu shows who is signed in, with code mode off. The arrow keys move between
    // its items, and Escape closes it and gives the focus back to its button.
    const profile = page.getByRole("button", { name: "alice@example.com" });
    await profile.focus();
    await page.keyboard.press("Enter");
    const menu = page.getByRole("menu", { name: "Profile" });
    await expect(menu).toContainText("alice@example.com");
    const codeMode = menu.getByRole("menuitemcheckbox", { name: "Code mode" });
    await expect(codeMode).toHaveAttribute("aria-checked", "false");
    const showArchived = menu.getByRole("menuitemcheckbox", { name: "Show archived projects" });
    const about = menu.getByRole("menuitem", { name: "About" });
    const signOut = menu.getByRole("menuitem", { name: "Sign out" });
    // The choices of the appearance are the first items.
    for (const name of ["Automatic", "Light", "Dark"]) {
      await expect(menu.getByRole("menuitemradio", { name, exact: true })).toBeFocused();
      await page.keyboard.press("ArrowDown");
    }
    await expect(codeMode).toBeFocused();
    await page.keyboard.press("ArrowDown");
    await expect(showArchived).toBeFocused();
    await page.keyboard.press("ArrowDown");
    await expect(about).toBeFocused();
    await page.keyboard.press("ArrowDown");
    await expect(signOut).toBeFocused();
    for (const item of [about, showArchived, codeMode]) {
      await page.keyboard.press("ArrowUp");
      await expect(item).toBeFocused();
    }
    await page.keyboard.press("Escape");
    await expect(menu).toBeHidden();
    await expect(profile).toBeFocused();

    // About shows the version of aula and the commit of its build, with its link. Escape
    // closes the dialog and gives the focus back to the profile button.
    await profile.click();
    await about.click();
    const dialog = page.getByRole("dialog", { name: "About" });
    const release: unknown = JSON.parse(await readFile(join(ROOT, "packages/aula/package.json"), "utf8"));
    await expect(
      dialog.getByText(`aula-cloud ${String(Reflect.get(Object(release), "version"))}`, { exact: true }),
    ).toBeVisible();
    const built = gitOk(ROOT, "rev-parse", "HEAD");
    await expect(dialog.getByRole("link", { name: built.slice(0, 7), exact: true })).toHaveAttribute(
      "href",
      `https://github.com/lucasavila00/aula/commit/${built}`,
    );
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    await expect(profile).toBeFocused();
    await profile.click();

    // Turning it on saves the preference, and an Inertia visit gives the page its new props with
    // the menu open: the code diff is there, and the document did not load again.
    const loaded = loads;
    await codeMode.click();
    await expect(page.getByRole("region", { name: "Changes of the code" })).toBeVisible();
    await expect(codeMode).toHaveAttribute("aria-checked", "true");
    await page.keyboard.press("Escape");
    await expect(page.getByRole("region", { name: "Builds", exact: true })).toBeVisible();

    // The project page now has the Code and Builds tabs too. The links of the top bar
    // are Inertia visits.
    await up.click();
    await page.waitForURL(`${APP}/projects/finance`);
    await expect(tabs.getByRole("tab", { name: "Code", exact: true })).toBeVisible();
    await expect(tabs.getByRole("tab")).toHaveText(["Videos", /^Drafts/, "History", "Code", "Builds", "Settings"]);
    await bar.getByRole("link", { name: "Home", exact: true }).click();
    await page.waitForURL(`${APP}/`);
    const homeTabs = page.getByRole("tablist", { name: "Home tabs" });
    await expect(homeTabs.getByRole("tab", { name: "Projects", exact: true })).toHaveAttribute("aria-selected", "true");
    await expect(homeTabs.getByRole("tab")).toHaveText(["Projects", "Activity", "People", "Builds"]);
    expect(loads).toBe(loaded);
  });

  await step(
    "a push to a published draft is refused, and its commands make a new draft with only what is new",
    async () => {
      // The Drafts page lists every draft, in code mode with its branch. The published draft is there, and the
      // archive keeps its head.
      await page.goto(`${APP}/projects/finance/drafts`);
      await expect(page.getByRole("columnheader")).toHaveText(["Draft", "Branch", "Author", "Updated"]);
      await expect(
        page.getByRole("row").filter({ hasText: "maria/two-columns" }).getByText("Published", { exact: true }),
      ).toBeVisible();
      expect(refOf(work, "refs/heads/maria/two-columns")).toBe(base);
      expect(refOf(work, "refs/archive/maria/two-columns/published-1")).toBe(base);
      expect(await listed("finance", "maria/two-columns")).toBe("");
      // A push of a new commit changes nothing, and git shows the commands that make a new draft. The
      // commit changes one cue: the build of the new draft calls the model for that cue only.
      gitOk(work, "switch", "maria/two-columns");
      const calls = cloud.speechCalls.length;
      await edit(CHAPTER, "say`the gap between them is equity.`", "say`the gap between them is the equity.`");
      await writeFile(join(work, "review.txt"), "a newer version\n");
      gitOk(work, "add", "review.txt", CHAPTER);
      gitOk(work, "commit", "-m", "a newer version");
      const abbreviated = (commit: string) => gitOk(work, "rev-parse", "--short", commit);
      const commands = [
        "git fetch origin",
        `git switch -c maria/two-columns-2 ${abbreviated("HEAD")}`,
        `git rebase --onto origin/main ${abbreviated(base)}`,
        "git push origin maria/two-columns-2",
      ].join("\n");
      const buildIds = "SELECT id FROM builds ORDER BY id";
      const buildsBefore = await local.rows(buildIds);
      const refused = git(work, "push", "origin", "maria/two-columns");
      expect(refused.status).not.toBe(0);
      expect(refused.output).toContain(
        `(the draft maria/two-columns is published as version 1, so it takes no more commits. Put your new commits in a new draft:\n${commands}\n)`,
      );
      expect(refOf(work, "refs/heads/maria/two-columns")).toBe(base);
      expect(await local.rows(buildIds)).toEqual(buildsBefore);
      expect(await listed("finance", "maria/two-columns")).toBe("");
      gitShellOk(work, `set -e\n${commands}`);
      const newer = gitOk(work, "rev-parse", "HEAD");
      // The commit of a version is no draft.
      const version = git(work, "push", "origin", "origin/main:refs/heads/copy");
      expect(version.status).not.toBe(0);
      expect(version.output).toContain("(This commit is already published as version 1.\nMake a commit first, ");
      // The draft page shows its banner while the build runs, with Publish disabled, and reloads its
      // data until the build passes. The site of the draft lists its videos.
      await page.goto(`${APP}/projects/finance/drafts/maria/two-columns-2`);
      const building = page.getByRole("link", {
        name: /^(Building the newest push|The newest push waits for its turn)$/,
      });
      await expect(building).toBeVisible();
      await expect(page.getByRole("button", { name: "Publish", exact: true })).toBeDisabled();
      await expect(building).toHaveCount(0, { timeout: 180_000 });
      await expect(page.getByRole("button", { name: "Publish", exact: true })).toBeEnabled();
      // The bar of a video of the draft opens the playlist of the same commit.
      const ofDraft = (video: string) => `${APP}/r/finance/@${newer}/${video}/`;
      await page.goto(ofDraft("two-columns"));
      await page
        .getByRole("navigation", { name: "Up" })
        .getByRole("link", { name: "Playlist Finance", exact: true })
        .click();
      await page.waitForURL(new RegExp(`^${APP}/projects/finance/commit/${newer}/playlists/[^/]+$`));
      await expect(page.locator(".aula-top-bar")).toContainText("Draft, not published");
      const list = page.getByRole("main");
      await expect(list.getByRole("link", { name: /Two Columns(?! Short)/ })).toHaveAttribute(
        "href",
        ofDraft("two-columns"),
      );
      await expect(list.getByRole("link", { name: /Two Columns Short/ })).toHaveAttribute(
        "href",
        ofDraft("two-columns-short"),
      );
      await expect
        .poll(
          async () => {
            const line = (await listed("finance", "maria/two-columns-2")).split("\n")[0] ?? "";
            return line.includes(": building") ? "" : line;
          },
          { timeout: 180_000, intervals: [2000] },
        )
        .toContain(`@${newer}, pushed by alice@example.com: `);
      const made = cloud.speechCalls.slice(calls);
      expect(made.length).toBeGreaterThan(0);
      expect(made.filter(({ text }) => !text.includes("the gap between them is the equity."))).toEqual([]);
      const previous = main();
      expect(await listed("finance", "maria/two-columns-2")).toContain(`base ${previous}`);
      const newerDraft = { address: "finance", branch: "maria/two-columns-2", commit: newer };
      expect(await publishAs(session, { ...newerDraft, base: previous })).toBeNull();
      const secondVersion = mainVersion(work);
      expect(secondVersion.parents).toEqual([previous]);
      expect(tree(work, secondVersion.commit)).toBe(tree(work, newer));
      const lines = secondVersion.message.split("\n");
      expect(lines[0]).toBe("a newer version");
      expect(lines).toContain(`Source: ${newer}`);
      expect(lines).toContain(`Base: ${previous}`);
      expect(lines.filter((line) => line.startsWith("Squashed: "))).toEqual([`Squashed: ${newer} a newer version`]);
      expect(refOf(work, "refs/archive/maria/two-columns-2/published-2")).toBe(newer);
      // A second publish of the draft is refused.
      expect(await publishAs(session, { ...newerDraft, base: secondVersion.commit })).toContain(
        "the draft is published as version 2",
      );
    },
  );

  await step("in code mode, a build, its commit and its draft lead to each other, each with one way up", async () => {
    const up = page.getByRole("navigation", { name: "Up" });
    const content = page.getByRole("main");
    const draft = "/projects/finance/drafts/maria/two-columns";
    await page.goto(`${APP}/projects/finance/builds`);
    await expect(up).toHaveText("Projects");
    await content.locator(`a[href="/projects/finance/builds/${base}/1"]`).first().click();
    await page.waitForURL(`${APP}/projects/finance/builds/${base}/1`);
    await expect(up).toHaveText("Project finance/Builds");
    await expect(up.getByRole("link", { name: "Up to Builds" })).toHaveAttribute("href", "/projects/finance/builds");
    await content.getByRole("link", { name: base.slice(0, 7), exact: true }).click();
    await page.waitForURL(`${APP}/projects/finance/commit/${base}`);
    await expect(up).toHaveText(/^Project finance\/(?!Builds|History)/);
    await expect(up.getByRole("link").last()).toHaveAttribute("href", draft);
    await content.getByRole("link", { name: "maria/two-columns", exact: true }).last().click();
    await page.waitForURL(`${APP}${draft}`);
    await expect(up).toHaveText("Project finance");
    await expect(up.getByRole("link")).toHaveAttribute("href", "/projects/finance/drafts");
  });

  await step("builds list the builds, and the History tab lists the versions with who published them", async () => {
    const broken = commits["broken"] ?? "";
    await page.goto(`${APP}/builds`);
    await expect(page.getByRole("columnheader")).toHaveText(["State", "Build", "Project", "Branch", "Started"]);
    const passedRow = page
      .getByRole("row")
      .filter({ hasText: base.slice(0, 7) })
      .filter({ hasText: "finance" });
    await expect(passedRow).toContainText("Passed");
    await expect(passedRow).toContainText("finance");
    await expect(passedRow).toContainText("maria/two-columns");
    await expect(linkOf(passedRow, "Passed")).toHaveAttribute("href", `/projects/finance/builds/${base}/1`);
    await expect(linkOf(passedRow, base.slice(0, 7))).toHaveAttribute("href", `/projects/finance/commit/${base}`);
    await expect(linkOf(passedRow, "maria/two-columns")).toHaveAttribute(
      "href",
      "/projects/finance/drafts/maria/two-columns",
    );
    await expect(passedRow).toContainText("'s agent");
    const failedRow = page.getByRole("row").filter({ hasText: broken.slice(0, 7) });
    await expect(failedRow).toContainText("Failed");
    // The subject of the commit opens the build too.
    await expect(failedRow.locator(`a[href="/projects/finance/builds/${broken}/1"]`)).toHaveText([
      "Failed",
      gitOk(work, "log", "-1", "--format=%s", broken).trim(),
    ]);
    // The build of a published version has the branch main and the link of the version.
    const publishedRow = page.getByRole("row").filter({ hasText: "finance" }).filter({ hasText: "version 1" });
    await expect(linkOf(publishedRow, "Passed")).toHaveAttribute(
      "href",
      /^\/projects\/finance\/builds\/[0-9a-f]{40}\/1$/,
    );
    await expect(linkOf(publishedRow, "main")).toHaveAttribute("href", "/projects/finance");
    await expect(linkOf(publishedRow, "version 1")).toHaveAttribute("href", "/projects/finance/history/1");

    // A build that waits is in the queue. When it ends, it goes to the list below, with no click.
    await expect(page.getByRole("region", { name: "Queue" })).toHaveCount(0);
    const failedBuild = `WHERE id = '${financeId}@${broken}/1'`;
    // Builds of a project with no address, which no page shows, have all the places, and no lock that expires: the
    // server does not start the build that waits.
    const places = HIGH_LIMITS.buildsAtOnce;
    const hidden = randomUUID();
    await local.run(`INSERT INTO projects (id, name) VALUES ('${hidden}', 'Hidden')`);
    await local.run(`INSERT INTO builds (id, project, branch, "commit", n, state, pushed_by, platform, created_at)
       WITH RECURSIVE k(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM k WHERE i < ${String(places)})
       SELECT '${hidden}@fill' || i || '/1', '${hidden}', 'main', 'fill' || i, 1, 'running', '${await personId("alice@example.com")}', 'mcp', '${new Date().toISOString()}' FROM k`);
    await local.run(`UPDATE builds SET state = 'queued' ${failedBuild}`);
    await page.reload();
    const queue = page.getByRole("region", { name: "Queue" });
    await expect(queue).toContainText(`${String(places)} of ${String(places)} places in use`);
    const waits = queue.getByRole("row").filter({ hasText: broken.slice(0, 7) });
    await expect(waits).toContainText("Queued, 1st");
    // A person pauses the queue, and continues it.
    await queue.getByRole("button", { name: "Pause", exact: true }).click();
    await expect(queue.getByRole("status")).toContainText("Queue paused by alice@example.com");
    await queue.getByRole("button", { name: "Continue", exact: true }).click();
    await expect(queue.getByRole("button", { name: "Pause", exact: true })).toBeVisible();
    await expect(queue.getByRole("status")).toHaveCount(0);
    await local.run("DELETE FROM activity WHERE action::JSON ->> 'kind' IN ('queuePaused', 'queueContinued')");
    await expect(page.getByRole("region", { name: "Builds" }).getByText(broken.slice(0, 7))).toHaveCount(0);
    await linkOf(waits, "Queued, 1st").click();
    await page.waitForURL(`${APP}/projects/finance/builds/${broken}/1`);
    await expect(page.getByRole("status")).toContainText("Queued, 1st");
    await page.getByRole("link", { name: "See the queue", exact: true }).click();
    await page.waitForURL(`${APP}/builds`);
    await expect(waits).toHaveCount(1);
    await local.run(`UPDATE builds SET state = 'failed' ${failedBuild}`);
    await local.run(`DELETE FROM builds WHERE project = '${hidden}'`);
    await local.run(`DELETE FROM projects WHERE id = '${hidden}'`);
    await expect(queue).toHaveCount(0);
    await expect(failedRow).toContainText("Failed");

    // The parts go from the list of builds to the commit, to its build and to its draft.
    await linkOf(failedRow, broken.slice(0, 7)).click();
    await page.waitForURL(`${APP}/projects/finance/commit/${broken}`);
    await expect(page).toHaveTitle(/ · finance · aula-cloud$/);
    await page.getByRole("main").getByRole("link", { name: "Failed", exact: true }).first().click();
    await page.waitForURL(`${APP}/projects/finance/builds/${broken}/1`);
    await expect(page).toHaveTitle("Build of broken · finance · aula-cloud");
    await page.getByRole("main").getByRole("link", { name: "broken", exact: true }).last().click();
    await page.waitForURL(`${APP}/projects/finance/drafts/broken`);
    await expect(page).toHaveTitle("broken · finance · aula-cloud");

    // In code mode, the page of a failed build shows its annotations and its steps, each with its time. The step
    // that failed is open at its error, and the others are closed.
    await page.goto(`${APP}/builds`);
    await linkOf(failedRow, "Failed").click();
    await page.waitForURL(`${APP}/projects/finance/builds/${broken}/1`);
    await expect(page.getByText("Failed", { exact: true }).first()).toBeVisible();
    const error = page.getByRole("region", { name: "Annotations" }).getByRole("listitem").first();
    await expect(error).toContainText("a broken chapter");
    await expect(error.getByRole("link")).toHaveAttribute(
      "href",
      new RegExp(`^/projects/finance/blob/${broken}/.+\\.ts$`),
    );
    const steps = page.getByRole("region", { name: "Steps" });
    await expect(steps).toContainText(/npm ci passed\s*(\d+m )?\d+s\s*aula program passed\s*(\d+m )?\d+s/);
    await expect(steps.getByRole("button", { name: /^aula build failed/ })).toHaveAttribute("aria-expanded", "true");
    await expect(steps.getByRole("listitem").filter({ hasText: "a broken chapter" }).last()).toBeVisible();
    await expect(steps).not.toContainText("installed 1/");
    await steps.getByRole("button", { name: /^npm ci passed/ }).click();
    await expect(steps).toContainText("installed 1/");
    await expect(steps.getByRole("link", { name: "Raw log" })).toHaveAttribute(
      "href",
      `/projects/finance/builds/${broken}/1/log.txt`,
    );
    // An error opens its line of the log.
    await error.getByRole("button", { name: /^Log line \d+$/ }).click();
    const line = steps.locator("li.bg-kumo-info-tint");
    await expect(line).toContainText("a broken chapter");
    await expect(line).toBeInViewport();

    // A passed build links to its videos.
    await page.goto(`${APP}/projects/finance/builds/${base}/1`);
    await expect(page.getByRole("link", { name: "Two Columns", exact: true })).toHaveAttribute(
      "href",
      preview("maria/two-columns", "two-columns").slice(APP.length),
    );

    // At 375 px the top bar of a build page is one line, with only the nearest level: the tab Builds.
    const desktop = page.viewportSize();
    await page.setViewportSize({ width: 375, height: 740 });
    const bar = page.locator(".aula-top-bar");
    expect((await bar.boundingBox())?.height).toBeLessThanOrEqual(49);
    await expect(bar.getByRole("link", { name: "Project finance", exact: true })).toBeHidden();
    await bar.getByRole("link", { name: "Builds", exact: true }).click();
    await page.waitForURL(`${APP}/projects/finance/builds`);
    await bar.getByRole("link", { name: "Projects", exact: true }).click();
    await page.waitForURL(`${APP}/`);
    await section("onboarding")
      .getByRole("link", { name: /^onboarding/ })
      .click();
    await page.waitForURL(`${APP}/projects/onboarding`);
    if (desktop != null) await page.setViewportSize(desktop);

    // The History tab: each version, newest first, with its title and who published it.
    await page.getByRole("tab", { name: "History", exact: true }).click();
    await page.waitForURL(`${APP}/projects/onboarding/history`);
    const versions = page.getByRole("list", { name: "Versions" }).getByRole("listitem");
    await expect(versions).toHaveCount(1);
    await expect(versions.first()).toContainText("Version 1");
    await expect(versions.first()).toContainText("alice@example.com published it");
    await expect(versions.first()).toContainText("from the draft your first week");
  });

  await step(
    "a build stopped in the middle is retried in the web app, passes, and the commit page lists both builds",
    async () => {
      const carol = commits["carol/columns"] ?? "";
      const before = await local.rows(
        `SELECT id, state, site FROM builds WHERE project = '${financeId}' AND "commit" = '${carol}' ORDER BY n`,
      );
      expect(before).toEqual([{ id: `${financeId}@${carol}/1`, state: "passed", site: expect.any(String) }]);
      const frameBefore = await frameUrlOf(preview("carol/columns", "two-columns"), session);
      const siteBefore = /\/s\/([a-z2-7]+)\//.exec(frameBefore)?.[1] ?? "";
      expect(siteBefore).toBe(String(before[0]?.site));
      const requestsBefore = cloud.host.requests.length;
      const playersBefore = askedPlayer(VERSION);
      const callsBefore = cloud.speechCalls.length;
      // The build 1 stopped in the middle: the server stopped during aula build. Its state is
      // `stopped`, with no site; the commit has no links until a build passes.
      const stoppedAt = new Date().toISOString();
      const stoppedError =
        "the build stopped before it ended: the server stopped, or it lost the build. Retry the build.";
      const stopped = { state: "stopped", errors: [{ message: stoppedError }], warnings: [], steps: [] };
      await local.run(
        `UPDATE builds SET state = 'stopped', site = NULL, error = '${stoppedError}', result = '${JSON.stringify(stopped)}', ended_at = '${stoppedAt}' WHERE id = '${financeId}@${carol}/1'`,
      );
      const stoppedPage = await writerHtml(session, `/projects/finance/builds/${carol}/1`);
      expect(stoppedPage).toContain('"state":"stopped"');
      expect(stoppedPage).toContain(stoppedError);
      // Retry on the build page starts a new build of the commit and shows its page while the build runs.
      // The page then shows the end, with no reload by the person.
      await page.goto(`${APP}/projects/finance/builds/${carol}/1`);
      const retryButton = page.getByRole("button", { name: "Retry", exact: true });
      await expect(retryButton).toBeEnabled();
      await retryButton.click();
      await page.waitForURL(`${APP}/projects/finance/builds/${carol}/2`);
      // The state is the only status: its spinner is hidden from screen readers.
      await expect(page.getByRole("status")).toHaveText(/^(Queued|Running)/);
      await expect(page.getByRole("button", { name: "Restart", exact: true })).toBeEnabled();
      await expect(retryButton).toHaveCount(0);
      await expect(page.getByText("Passed", { exact: true }).first()).toBeVisible({ timeout: 180_000 });
      await expect(retryButton).toBeEnabled();
      // The draft is open: a person can review it.
      await expect(page.locator(".aula-top-bar").getByRole("link", { name: "Review and publish" })).toHaveAttribute(
        "href",
        "/projects/finance/drafts/carol/columns",
      );
      const after = await local.rows(
        `SELECT id, n, state, site FROM builds WHERE project = '${financeId}' AND "commit" = '${carol}' ORDER BY n`,
      );
      expect(after.map(({ id, n, state }) => ({ id, n, state }))).toEqual([
        { id: `${financeId}@${carol}/1`, n: 1, state: "stopped" },
        { id: `${financeId}@${carol}/2`, n: 2, state: "passed" },
      ]);
      expect(after[0]?.["site"]).toBeNull();
      expect(after[1]?.site).not.toBe(siteBefore);
      // The new build wrote only the files that the install did not have.
      expect(cloud.host.requests.length).toBe(requestsBefore);
      expect(askedPlayer(VERSION)).toBe(playersBefore);
      expect(cloud.speechCalls.length).toBe(callsBefore);
      const frameAfter = await frameUrlOf(preview("carol/columns", "two-columns"), session);
      expect(/\/s\/([a-z2-7]+)\//.exec(frameAfter)?.[1]).toBe(String(after[1]?.site));
      const listLine = await listed("finance", "carol/columns");
      expect(listLine).toContain(`@${carol}, pushed by alice@example.com: ${preview("carol/columns", "two-columns")}`);
      expect(listLine).toContain(`build 1 stopped: ${stoppedError} (finance@${carol}/1)`);
      // The commit page lists both builds, newest first, and passed builds can be retried.
      await page.goto(`${APP}/projects/finance/commit/${carol}`);
      const builds = page.getByRole("region", { name: "Builds" });
      await expect(builds.getByRole("row")).toHaveText([/Passed.*Attempt 2/, /Stopped.*Attempt 1/]);
      await expect(builds.getByRole("row").last()).toContainText(stoppedError);
      await expect(builds.getByRole("button", { name: "Retry", exact: true })).toBeEnabled();
      // The state in the head opens the newest build, and a row opens its own build. The parent is a commit too.
      const content = page.getByRole("main");
      await content.getByRole("link", { name: "Passed", exact: true }).first().click();
      await page.waitForURL(`${APP}/projects/finance/builds/${carol}/2`);
      await page.goBack();
      await builds.getByRole("link", { name: "Attempt 1", exact: true }).click();
      await page.waitForURL(`${APP}/projects/finance/builds/${carol}/1`);
      await content.getByRole("link", { name: carol.slice(0, 7), exact: true }).click();
      await page.waitForURL(`${APP}/projects/finance/commit/${carol}`);
      const parent = gitOk(work, "rev-parse", `${carol}^`).trim();
      await content
        .getByRole("link", { name: parent.slice(0, 7), exact: true })
        .first()
        .click();
      await page.waitForURL(`${APP}/projects/finance/commit/${parent}`);
    },
  );

  await step(
    "a retry by the MCP tool or the web app is refused while a newer build of the commit is not ended",
    async () => {
      const carol = commits["carol/columns"] ?? "";
      // A retry of a commit whose newest build is not ended is refused, and the buttons are
      // disabled. A request with no session goes to the sign-in page.
      const at = new Date().toISOString();
      await local.run(
        `INSERT INTO builds (id, project, branch, "commit", n, state, pushed_by, platform, created_at) VALUES ('${financeId}@${carol}/3', '${financeId}', 'carol/columns', '${carol}', 3, 'running', '${await personId("alice@example.com")}', 'web', '${at}')`,
      );
      const refused = await tool(bearer, "retry", { build: `finance@${carol}/2` });
      expect(refused.refused, refused.text).toBe(true);
      expect(refused.text).toContain("a build that is not ended (build 3 is running)");
      const retry = { address: "finance", commit: carol };
      const webRefused = await actionAs(session, "/actions/build/retry", "POST", retry);
      expect(webRefused.status).toBe(409);
      expect(await webRefused.text()).toContain("this build cannot run again now: load its page again");
      const signedOut = await actionAs(null, "/actions/build/retry", "POST", retry);
      expect(signedOut.status).toBe(302);
      expect(signedOut.headers.get("location")).toContain("/login?next=");
      await page.goto(`${APP}/projects/finance/builds/${carol}/2`);
      await expect(page.getByRole("button", { name: "Retry", exact: true })).toBeDisabled();
      // The page of the commit loads again while the build runs, also when an older build passed.
      await page.goto(`${APP}/projects/finance/commit/${carol}`);
      const retryOfCommit = page
        .getByRole("region", { name: "Builds" })
        .getByRole("button", { name: "Retry", exact: true });
      await expect(retryOfCommit).toBeDisabled();
      // A person stops the build that runs, on its page.
      await page.goto(`${APP}/projects/finance/builds/${carol}/3`);
      await page.getByRole("button", { name: "Stop", exact: true }).click();
      await expect(page.getByRole("main")).toContainText("alice@example.com stopped this build");
      await expect(page.getByRole("button", { name: "Retry", exact: true })).toBeEnabled();
      await page.goto(`${APP}/projects/finance/commit/${carol}`);
      await local.run("DELETE FROM activity WHERE action::JSON ->> 'kind' = 'buildStopped'");
      await local.run(`DELETE FROM builds WHERE id = '${financeId}@${carol}/3'`);
      await expect(retryOfCommit).toBeEnabled();
    },
  );

  await step("the volume, the captions and the speed of a viewer stay in another build of the video", async () => {
    const frame = page.frameLocator("iframe");
    const volume = frame.getByRole("slider", { name: "Volume" });
    const captions = frame.locator(".controls .captions");
    /** Opens the video of the draft `draft`, and gives the frame of its player. */
    const open = async (draft: string): Promise<Frame> => {
      await page.goto(preview(draft, "two-columns"));
      await expect(frame.locator("main")).toHaveAttribute("data-build", "done", { timeout: 120_000 });
      const player = page.frames().find((one) => one.url().startsWith(`${MEDIA}/s/`));
      if (player == null) throw new Error("the page has no frame of the video");
      return player;
    };
    const first = (await open("bob/columns")).url();
    await expect(captions).toHaveAttribute("aria-pressed", "true");
    await press(captions, frame);
    await volume.fill("0.3");
    await press(frame.getByRole("button", { name: "Settings" }), frame);
    await frame.getByRole("menuitem", { name: "Speed: Auto · 1×" }).click();
    await frame.getByRole("menuitemradio", { name: "1.5×" }).click();
    const player = await open("carol/columns");
    expect(player.url()).not.toBe(first);
    await expect(volume).toHaveValue("0.3");
    await expect(captions).toHaveAttribute("aria-pressed", "false");
    await press(frame.getByRole("button", { name: "Settings" }), frame);
    await expect(frame.getByRole("menuitem", { name: "Speed: 1.5×" })).toBeVisible();
    // The next steps have no kept setting.
    await player.evaluate(() => {
      localStorage.clear();
    });
  });

  await step("a signed-in preview link stays on the app, has the top bar, and its grant works once", async () => {
    const link = preview("bob/columns", "two-columns");
    await page.goto(link);
    expect(page.url()).toBe(link);
    await plays(page);
    const bar = page.locator(".aula-top-bar");
    await expect(bar).toBeVisible();
    await expect(bar.getByRole("button", { name: "alice@example.com" })).toBeVisible();
    await expect(page.frameLocator("iframe").locator(".aula-top-bar")).toHaveCount(0);
    await expect(bar.getByRole("link", { name: "Home", exact: true })).toHaveAttribute("href", "/");
    // The way up has the project and the playlist, and the arrow goes to the playlist. The frame has no link to
    // another page.
    const up = page.getByRole("navigation", { name: "Up" });
    await expect(up).toHaveText("Project finance/Playlist Finance· 1 of 2");
    const ofPlaylist = await up.getByRole("link", { name: "Playlist Finance", exact: true }).getAttribute("href");
    await expect(up.getByRole("link", { name: "Up to the playlist Finance" })).toHaveAttribute(
      "href",
      ofPlaylist ?? "",
    );
    const inFrame = page.frameLocator("iframe");
    await expect(inFrame.locator(".up-link")).toHaveCount(0);
    const links = await inFrame.locator("a[href]").evaluateAll((all) => all.map((one) => one.getAttribute("href")));
    expect(links.filter((href) => href?.includes("two-columns-short"))).toEqual([]);
    // The frame's grant is in its URL once; the media origin redirects to the same URL without it.
    const frame = await page.locator("iframe").getAttribute("src");
    if (frame == null) throw new Error("the video page has no frame");
    expect(frame).toMatch(new RegExp(`^${MEDIA}/s/[a-z2-7]+/two-columns/\\?grant=`));
    const player = page.frames().find((one) => one.url().includes("/s/"));
    expect(player?.url()).toMatch(new RegExp(`^${MEDIA}/s/[a-z2-7]+/two-columns/$`));
    // Opening the frame URL with the same grant a second time is refused.
    const replay = await fetch(frame, { redirect: "manual" });
    expect(replay.status).toBe(403);
    // One click goes from the video to the page that has Publish, and one click from there to the
    // project, with no menu, also on a phone.
    const desktop = page.viewportSize();
    for (const width of [1280, 375]) {
      await page.setViewportSize({ width, height: 740 });
      await page.goto(link);
      await expect(bar).toContainText("Draft, not published");
      // One line, also on a phone.
      expect((await bar.boundingBox())?.height).toBeLessThanOrEqual(49);
      await bar.getByRole("link", { name: "Review and publish", exact: true }).click();
      await page.waitForURL(`${APP}/projects/finance/drafts/bob/columns`);
      await expect(page.getByRole("button", { name: "Publish", exact: true })).toBeVisible();
      await expect(bar.getByRole("link", { name: "Review and publish" })).toHaveCount(0);
      await bar.getByRole("link", { name: "Project finance", exact: true }).click();
      await page.waitForURL(`${APP}/projects/finance/drafts`);
      await expect(page.getByRole("heading", { level: 1, name: "finance", exact: true })).toBeVisible();
    }
    if (desktop != null) await page.setViewportSize(desktop);
  });

  await step("a time in Changes opens the video at its sentence, and the player loads one time", async () => {
    const player = page.frameLocator("iframe");
    const controls = player.locator("main");
    let players = 0;
    const count = (request: Request): void => {
      if (request.isNavigationRequest() && request.url().startsWith(`${MEDIA}/s/`) && request.redirectedFrom() == null)
        players += 1;
    };
    page.on("request", count);
    await page.goto(`${APP}/projects/finance/history/2`);
    const loaded = loads;
    const link = page
      .getByRole("region", { name: "Changes" })
      .locator('a[href$="/two-columns/?at=a-bank-in-two-columns.2"]');
    const video = (await link.getAttribute("href"))?.split("?")[0] ?? "";
    await link.click();
    await expect(page).toHaveURL(new RegExp(`${video}$`));
    await expect(controls).toHaveAttribute("data-build", "done", { timeout: 120_000 });
    await expect(controls).toHaveAttribute("data-playback", "paused");
    await player.locator("html").evaluate((html) => {
      html.dataset["mark"] = "the first load";
    });
    // The comment button has the sentence of the position.
    await press(player.getByRole("button", { name: "Comment", exact: true }), player);
    const dialog = page.getByRole("dialog", { name: "New comment" });
    await expect(dialog).toContainText("“So the gap between them is the equity.”");
    // The dialog shows some milliseconds before it takes the focus: a key goes to the player until then.
    await expect(dialog.getByRole("textbox", { name: "Comment" })).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    // The person seeks, plays and pauses, and changes a setting: the player and the URL stay.
    await player.getByRole("slider", { name: "Seek" }).fill("0");
    await expect(controls.locator(".time")).toContainText("0:00 /");
    await controls.locator(".play").click();
    await expect(controls).toHaveAttribute("data-playback", "playing");
    await controls.locator(".play").click();
    await expect(controls).toHaveAttribute("data-playback", "paused");
    await press(player.getByRole("button", { name: "Settings" }), player);
    await player.getByRole("menuitem", { name: /^Speed: / }).click();
    await player.getByRole("menuitemradio", { name: "1.5×" }).click();
    await expect(controls).toHaveAttribute("data-build", "done", { timeout: 120_000 });
    await expect(player.locator("html")).toHaveAttribute("data-mark", "the first load");
    await expect(page).toHaveURL(new RegExp(`${video}$`));
    expect([players, loads]).toEqual([1, loaded]);
    // Back, then forward: one load, and the video starts at its start.
    await page.goBack();
    await expect(link).toBeVisible();
    await page.goForward();
    await expect(controls).toHaveAttribute("data-build", "done", { timeout: 120_000 });
    await expect(controls.locator(".time")).toContainText("0:00 /");
    expect([players, loads]).toEqual([2, loaded]);
    page.off("request", count);
    // The next steps have no kept setting.
    await player.locator("html").evaluate(() => {
      localStorage.clear();
    });
  });

  await step("the bar of a published video opens its playlist, and Play and each video are visits", async () => {
    const desktop = page.viewportSize();
    const bar = page.getByRole("navigation", { name: "Up" });
    const content = page.getByRole("main");
    for (const width of [1920, 375]) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(published("two-columns"));
      const loaded = loads;
      await expect(bar).toContainText("1 of 2");
      await bar.getByRole("link", { name: "Playlist Finance", exact: true }).click();
      await page.waitForURL(new RegExp(`^${APP}/projects/finance/playlists/[^/]+$`));
      const playlist = page.url();
      await expect(content.getByRole("heading", { level: 1, name: "Finance", exact: true })).toBeVisible();
      await content.getByRole("link", { name: /Two Columns Short/ }).click();
      await page.waitForURL(published("two-columns-short"));
      await expect(bar).toContainText("2 of 2");
      expect(loads).toBe(loaded);
      await page.reload();
      await expect(page).toHaveURL(published("two-columns-short"));
      await expect(bar).toContainText("2 of 2");
      await page.goBack();
      await expect(page).toHaveURL(playlist);
      await content.getByRole("link", { name: "Play", exact: true }).click();
      await page.waitForURL(published("two-columns"));
    }
    if (desktop != null) await page.setViewportSize(desktop);
    // A project of one video has no playlist: the bar has only the project.
    await page.goto(`${APP}/r/onboarding/two-columns-short/`);
    await expect(page.locator("main iframe")).toBeVisible();
    await expect(bar).toHaveText("Project onboarding");
  });

  await step("a person comments on a sentence from the player, goes to it, and closes the comment", async () => {
    await page.goto(published("two-columns"));
    const comments = page.getByRole("region", { name: "Comments", exact: true });
    await expect(comments).toContainText("No open comment");
    const frame = await page.locator("iframe").getAttribute("src");
    /** The size of the player. Its place is another matter: a reload keeps the scroll position of the page. */
    const sizeOf = async (): Promise<readonly (number | null | undefined)[]> => {
      const box = await page.locator("iframe").boundingBox();
      return [box?.width, box?.height];
    };
    const size = await sizeOf();
    const player = page.frameLocator("iframe");
    const controls = player.locator("main");
    await expect(controls).toHaveAttribute("data-build", "done", { timeout: 120_000 });
    await controls.locator(".play").click();
    await expect(controls).toHaveAttribute("data-playback", "playing");
    // The video stops, and the dialog has the sentence of its position.
    await press(player.getByRole("button", { name: "Comment", exact: true }), player);
    const written = page.getByRole("dialog", { name: "New comment" });
    await expect(controls).toHaveAttribute("data-playback", "paused");
    await expect(written).toContainText("“A bank owns loans. On the other side, it owes deposits.”");
    await expect(written.getByRole("button", { name: "The sentence before" })).toBeDisabled();
    // The dialog leaves the video free, and its arrows move the video.
    await expect(controls.locator(".play")).toBeInViewport();
    const first = await controls.locator(".time").innerText();
    await written.getByRole("button", { name: "The next sentence" }).click();
    await expect(written).toContainText("“So the gap between them is the equity.”");
    await expect(controls.locator(".time")).not.toHaveText(first);
    const text = written.getByRole("textbox", { name: "Comment" });
    await text.fill(" ");
    await written.getByRole("button", { name: "Save" }).click();
    await expect(written).toContainText("Write the comment.");
    await text.fill("Say what equity is.");
    await written.getByRole("button", { name: "Save" }).click();
    await expect(written).toHaveCount(0);
    expect((await tool(bearer, "comments", { address: "finance" })).text).toContain("Say what equity is.");
    // The list has the text of the comment, and not the sentence.
    await expect(comments).toContainText("Say what equity is.");
    await expect(comments).not.toContainText("So the gap between them is the equity.");
    // The sentence of the list moves the video: the comment button then has it.
    const second = await controls.locator(".time").innerText();
    await press(player.getByRole("button", { name: "Comment", exact: true }), player);
    await written.getByRole("button", { name: "The sentence before" }).click();
    await expect(controls.locator(".time")).not.toHaveText(second);
    await page.keyboard.press("Escape");
    await expect(written).toHaveCount(0);
    const before = await controls.locator(".time").innerText();
    await comments.getByRole("button", { name: /^Go to / }).click();
    await expect(controls.locator(".time")).not.toHaveText(before);
    await expect(controls).toHaveAttribute("data-playback", "paused");
    await press(player.getByRole("button", { name: "Comment", exact: true }), player);
    await expect(written).toContainText("“So the gap between them is the equity.”");
    await expect(text).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(written).toHaveCount(0);
    await comments.getByRole("button", { name: "Close", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "Close this comment" });
    const why = dialog.getByRole("textbox", { name: "Why do you close it?" });
    const close = dialog.getByRole("button", { name: "Close comment" });
    await why.fill(" ");
    await close.click();
    await expect(dialog).toContainText("Write why you close the comment.");
    await why.fill("The next chapter says it.");
    await close.click();
    await expect(dialog).toHaveCount(0);
    await expect(comments).toContainText("No open comment");
    // The button shows the closed comment with its answer.
    await comments.getByRole("button", { name: "Show 1 closed", exact: true }).click();
    await expect(comments).toContainText("Say what equity is.");
    await expect(comments).toContainText("The next chapter says it.");
    await expect(comments.getByRole("button", { name: /^Go to / })).toHaveCount(1);
    await expect(comments.getByRole("button", { name: "Close", exact: true })).toHaveCount(0);
    await comments.getByRole("button", { name: "Hide closed", exact: true }).click();
    await expect(comments).not.toContainText("Say what equity is.");
    // The video does not load again.
    expect(await page.locator("iframe").getAttribute("src")).toBe(frame);

    // More comments than the window can show: the player keeps its size, and the page scrolls to the last one.
    await local.run(`INSERT INTO comments (id, project, video, chapter, number, sentence, "commit", text, created_by, platform, created_at)
       WITH RECURSIVE k(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM k WHERE i < 20)
       SELECT 'many-' || i, project, video, chapter, number, sentence, "commit", 'Comment ' || i, created_by, platform, created_at
       FROM comments, k WHERE text = 'Say what equity is.'`);
    await page.reload();
    // They are on one sentence, so the list has it one time.
    const rows = comments.getByRole("button", { name: "Close", exact: true });
    const go = comments.getByRole("button", { name: /^Go to / });
    await expect(go).toHaveCount(1);
    await expect(rows).toHaveCount(20);
    expect(await sizeOf()).toEqual(size);
    await expect(rows.last()).not.toBeInViewport();
    expect(
      await comments
        .getByRole("list")
        .first()
        .evaluate((list) => list.scrollHeight === list.clientHeight),
    ).toBe(true);
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await expect(rows.last()).toBeInViewport();
    // A sentence moves the page to the video, and the button below the video goes back to the same place.
    await go.evaluate((button) => button.scrollIntoView());
    const place = await page.evaluate(() => window.scrollY);
    await go.click();
    await expect.poll(async () => (await page.locator("iframe").boundingBox())?.y).toBe(0);
    const back = comments.getByRole("button", { name: "Back to the comment", exact: true });
    await expect(back).toBeFocused();
    await expect(back).toBeInViewport();
    await back.click();
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(place);
    await expect(go).toBeFocused();
    await expect(back).toHaveCount(0);
    await local.run("DELETE FROM comments WHERE id LIKE 'many-%'");
  });

  await step("the home page creates a project, and lists the published videos of each repository", async () => {
    await page.goto(`${APP}/`);
    await page.getByRole("button", { name: "New project", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "New project" });
    const name = dialog.getByRole("textbox", { name: "Name", exact: true });
    const address = dialog.getByRole("textbox", { name: "Address", exact: true });
    const create = dialog.getByRole("button", { name: "Create project" });
    // The address follows the name until the person edits it.
    await name.fill("Segurança: training");
    await expect(dialog.getByText(`${new URL(APP).host}/projects/seguranca-training`)).toBeVisible();
    await expect(address).toHaveCount(0);
    // An address that is used opens its field with the message.
    await name.fill("Finance");
    await create.click();
    await expect(address).toHaveAccessibleDescription("Another project has this address. Change it.");
    await expect(address).toBeFocused();
    await expect(address).toHaveValue("finance");
    await address.fill("");
    await create.click();
    await expect(address).toHaveAccessibleDescription("Type an address with 1 to 63 letters, digits and hyphens.");
    await address.fill("Safety");
    await name.fill("Safety training");
    await expect(address).toHaveValue("safety");
    await create.click();
    await page.waitForURL(`${APP}/projects/safety`);
    // The page of the new project: the focus is on its title, and it has the two steps to a video.
    const heading = page.getByRole("heading", { level: 1, name: "Safety training", exact: true });
    await expect(heading).toBeVisible();
    await expect(heading).toBeFocused();
    await page.context().grantPermissions(["clipboard-read", "clipboard-write"], { origin: APP });
    for (const [stepTitle, button, text] of [
      ["1. Connect Claude", "Copy the address", `${APP}/mcp`],
      ["1. Connect Claude", "Copy the command", `claude mcp add --transport http --scope user aula-cloud ${APP}/mcp`],
      [
        "2. Ask for a video",
        "Copy the prompt",
        "Make a video about strong passwords in the project “Safety training”.",
      ],
    ] as const) {
      const item = page.getByRole("listitem").filter({ has: page.getByRole("heading", { level: 2, name: stepTitle }) });
      await expect(item.getByText(text, { exact: true })).toBeVisible();
      await item.getByRole("button", { name: button }).click();
      await expect(item.getByText("Copied", { exact: true }).first()).toBeVisible();
      await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(text);
    }
    expect((await tool(bearer, "list", {})).text).toContain("Safety training (safety): no version yet");
    const noName = await actionAs(session, "/actions/project/create", "POST", { address: "nameless", name: " " });
    expect(await noName.text()).toContain("Type a name.");

    await page.goto(`${APP}/`);
    const finance = section("finance");
    await expect(finance.getByRole("link", { name: videoCard("Two Columns") })).toHaveAttribute(
      "href",
      published("two-columns"),
    );
    await expect(finance.getByRole("link", { name: videoCard("Two Columns Short") })).toHaveAttribute(
      "href",
      published("two-columns-short"),
    );
    const firstWeekLink = section("onboarding").getByRole("link", { name: videoCard("Your First Week") });
    await expect(firstWeekLink).toHaveAttribute("href", `${APP}/r/onboarding/two-columns-short/`);
    await expect(section("finance")).toContainText("2 videos");
    await expect(section("onboarding")).toContainText("1 video");
    await expect(section("Safety training")).toContainText("Nothing is published yet");
    await expect(section("Safety training").getByRole("link", { name: "0 open drafts", exact: true })).toBeVisible();

    // The home page also says how to connect an agent.
    await page.getByRole("button", { name: "Connect your agent" }).click();
    const connect = page.getByRole("dialog", { name: "Connect your agent" });
    await expect(connect.getByText(`${APP}/mcp`, { exact: true })).toBeVisible();
    await expect(connect.getByText("List my projects in aula-cloud.", { exact: true })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(connect).toBeHidden();

    // The menu of a playlist, with the keyboard: its prompt has the names, and the address of the
    // project in code mode. The focus comes back.
    const ofPlaylist = finance.getByRole("button", { name: "More about the playlist Finance" });
    await ofPlaylist.press("Enter");
    await expect(page.getByRole("menuitem")).toHaveText([
      "Rename",
      "Change the order of the videos",
      "Add a video",
      "Remove the playlist",
    ]);
    await page.getByRole("menuitem", { name: "Rename" }).press("Enter");
    const renamePlaylist = page.getByRole("dialog", { name: "Rename a playlist" });
    await renamePlaylist.getByRole("button", { name: "Copy the prompt" }).click();
    await expect(renamePlaylist.getByRole("button", { name: "Copied" })).toBeVisible();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(
      "In the aula-cloud project “finance” (address: finance), rename the playlist “Finance” to “New name”. Show me the draft.",
    );
    await page.keyboard.press("Escape");
    await expect(renamePlaylist).toBeHidden();
    await expect(ofPlaylist).toBeFocused();
    // The menu of a video does not open the video. A project of one video has no playlist.
    const onboardingSection = section("onboarding");
    await expect(onboardingSection.getByRole("button", { name: /^More about the playlist/ })).toHaveCount(0);
    await onboardingSection.getByRole("button", { name: "More about the video Your First Week" }).click();
    await expect(page.getByRole("menuitem")).toHaveText([
      "Rename",
      "Change something in the video",
      "Change the narrator",
      "Download video",
      "Remove the video",
    ]);
    // It downloads nothing: its dialog has a prompt, and what else the person can ask for.
    await page.getByRole("menuitem", { name: "Download video" }).click();
    const download = page.getByRole("dialog", { name: "Download video" });
    await expect(download).toContainText(
      "In the aula-cloud project “onboarding” (address: onboarding), export the video “Your First Week” as an MP4 file and give me the file.",
    );
    await expect(download.getByRole("listitem")).toHaveCount(4);
    await page.keyboard.press("Escape");
    await expect(download).toBeHidden();
    await onboardingSection.getByRole("button", { name: "More about the video Your First Week" }).click();
    await page.getByRole("menuitem", { name: "Remove the video" }).click();
    const removeVideo = page.getByRole("dialog", { name: "Remove a video" });
    await expect(removeVideo).toContainText(
      "In the aula-cloud project “onboarding” (address: onboarding), remove the video “Your First Week”. Show me the draft.",
    );
    expect(page.url()).toBe(`${APP}/`);
    await page.keyboard.press("Escape");
    await expect(removeVideo).toBeHidden();
    const thumb = finance.getByRole("link", { name: videoCard("Two Columns") }).locator("img");
    await expect(thumb).toBeVisible();
    expect(await thumb.evaluate((image: HTMLImageElement) => image.complete && image.naturalWidth > 0)).toBe(true);
    // The name of a picture is the hash of its bytes, so the browser keeps it. It needs a session.
    const still = (await thumb.getAttribute("src")) ?? "";
    const picture = await readStill(still, `aula-session=${session}`);
    expect(picture.status).toBe(200);
    expect(picture.headers.get("content-type")).toBe("image/png");
    expect(picture.headers.get("cache-control")).toBe("private, max-age=31536000, immutable");
    const stillHash = createHash("sha256")
      .update(new Uint8Array(await picture.arrayBuffer()))
      .digest("hex");
    expect(still).toBe(`/stills/finance/${stillHash}`);
    expect((await readStill(still.replace(stillHash, "0".repeat(64)), `aula-session=${session}`)).status).toBe(404);
    expect((await readStill(still, "")).status).toBe(302);

    // The tab Settings changes the name of the project. Its address stays.
    await section("Safety training").getByRole("link", { name: "Safety training", exact: true }).click();
    await page.getByRole("tab", { name: "Settings", exact: true }).click();
    await page.waitForURL(`${APP}/projects/safety/settings`);
    const general = page.getByRole("region", { name: "General" });
    const save = general.getByRole("button", { name: "Save" });
    await expect(save).toBeDisabled();
    await general.getByRole("textbox", { name: "Name" }).fill("Safety 2027");
    // An address of another project: the message is at the field, and nothing changes.
    const newAddress = general.getByRole("textbox", { name: "Address" });
    await expect(newAddress).toHaveValue("safety");
    await expect(general).toContainText(`${new URL(APP).host}/projects/safety`);
    await expect(general).toContainText("Old links and clones continue to work.");
    await newAddress.fill("finance");
    await save.click();
    await expect(newAddress).toHaveAccessibleDescription("Another project has this address. Change it.");
    await expect(newAddress).toBeFocused();
    await newAddress.fill("safety");
    await save.click();
    await expect(general.getByText("Saved.", { exact: true })).toBeVisible();
    await expect(save).toBeDisabled();
    await expect(page.getByRole("heading", { level: 1, name: "Safety 2027", exact: true })).toBeVisible();
    await page.goto(`${APP}/`);
    await expect(section("Safety training")).toHaveCount(0);
    await expect(section("Safety 2027").getByRole("link", { name: "Safety 2027", exact: true })).toHaveAttribute(
      "href",
      "/projects/safety",
    );
    expect((await tool(bearer, "list", {})).text).toContain("Safety 2027 (safety): no version yet");

    // A page that throws in its render stops the web app with the error screen of the player and
    // its bug report (#2266). Here the home page gets the component of another page: the check of
    // its props (`resolve` of aula-inertia) refuses them.
    await page.route(`${APP}/`, async (route) => {
      const answer = await route.fetch();
      const body = (await answer.text()).replace('"component":"Videos"', '"component":"Build"');
      await route.fulfill({ response: answer, body });
    });
    await page.goto(`${APP}/`);
    await page.unroute(`${APP}/`);
    const crash = page.getByRole("alert");
    await expect(crash).toContainText("The app stopped because of an error.");
    const message = (await crash.locator(".message").textContent()) ?? "";
    expect(message).toMatch(/^the page Build got props that are not of its type: /);
    await crash.getByRole("button", { name: "Copy a bug report" }).click();
    await expect(crash.getByRole("button", { name: "Copied" })).toBeVisible();
    const report = await page.evaluate(() => navigator.clipboard.readText());
    expect(report).toMatch(/^## aula bug report\n\n- aula-cloud: \d+\.\d+\.\d+\n/);
    expect(report).toContain(`- page: ${APP}/\n`);
    expect(report).toContain(`\`\`\`text\n${message}\n`);
  });

  await step("a visit whose page data misses a prop shows the error screen with the page and the prop", async () => {
    // The server sends the Drafts page without its `branches`: the parser of the page in `cloudApp`
    // refuses the props, and the web app stops with the error screen, not a crash deep in React.
    await page.goto(`${APP}/projects/finance`);
    await page.route(`${APP}/projects/finance/drafts`, async (route) => {
      const answer = await route.fetch();
      const data: unknown = await answer.json();
      const props = Object.entries(Object(Reflect.get(Object(data), "props")));
      const broken = Object.fromEntries(props.filter(([name]) => name !== "branches"));
      await route.fulfill({ response: answer, json: { ...Object(data), props: broken } });
    });
    await page.getByRole("tab", { name: /^Drafts, \d+ open$/ }).click();
    const crash = page.getByRole("alert");
    await expect(crash).toContainText("The app stopped because of an error.");
    await expect(crash.locator(".message")).toContainText("the page Branches got props that are not of its type");
    await expect(crash.locator(".message")).toContainText("(branches) expected array");
    await page.unroute(`${APP}/projects/finance/drafts`);
  });

  await step("an error answer to an Inertia visit is a page of the app, not plain text", async () => {
    // A page of the app that answers 404 to an Inertia visit gives the Error page, in the shell
    // with the top bar and the same status, not plain text that Inertia shows in a modal.
    await page.goto(`${APP}/projects/safety`);
    const archived = await actionAs(session, "/actions/project/archive", "POST", { address: "safety" });
    expect(archived.status).toBe(303);
    const loaded = loads;
    const answer = page.waitForResponse((response) => response.url() === `${APP}/projects/safety/drafts`);
    await page.getByRole("tab", { name: /^Drafts, \d+ open$/ }).click();
    expect((await answer).status()).toBe(404);
    await page.waitForURL(`${APP}/projects/safety/drafts`);
    const bar = page.locator(".aula-top-bar");
    await expect(bar).toBeVisible();
    await expect(bar.getByRole("link", { name: "Projects", exact: true })).toHaveAttribute("href", "/");
    await expect(bar.getByRole("button", { name: "alice@example.com" })).toBeVisible();
    await expect(page.getByRole("main").getByRole("heading", { name: "Error 404" })).toBeVisible();
    await expect(page.getByRole("main")).toContainText("there is no project safety");
    await expect(page.locator("dialog#inertia-error-dialog")).toHaveCount(0);
    expect(loads).toBe(loaded);
    // A request that is not an Inertia visit keeps the plain text answer.
    const plain = await fetch(`${APP}/projects/safety`, { headers: { Cookie: `aula-session=${session}` } });
    expect(plain.status).toBe(404);
    expect(plain.headers.get("content-type")).toBe("text/plain; charset=utf-8");
    expect(await plain.text()).toBe("there is no project safety");

    // An archived project has no rename, and a restored one keeps its name.
    const rename = { address: "safety", name: "Closed", newAddress: "closed", back: "/" };
    expect((await actionAs(session, "/actions/project/rename", "POST", rename)).status).toBe(404);
    await local.run("UPDATE projects SET archived_by = NULL, archived_at = NULL WHERE name = 'Safety 2027'");
    expect((await tool(bearer, "list", {})).text).toContain("Safety 2027 (safety): ");
    expect((await actionAs(session, "/actions/project/archive", "POST", { address: "safety" })).status).toBe(303);
  });

  await step("a push that names main is refused as a whole", async () => {
    const protectedMain = "(main is protected: push a draft, and a person publishes it in the web app)";
    const before = main();
    // A commit that main does not have, so that each push changes main. Each push is forced: git
    // sends it, and the app refuses it.
    gitOk(work, "switch", "-c", "dave/rates", base);
    await writeFile(join(work, "rates.txt"), "5%\n");
    gitOk(work, "add", ".");
    gitOk(work, "commit", "-m", "rates");
    const toMain = git(work, "push", "--force", "origin", "HEAD:main");
    expect(toMain.status).not.toBe(0);
    expect(toMain.output).toContain(`! [remote rejected] HEAD -> main ${protectedMain}`);
    const deleteMain = git(work, "push", "origin", ":main");
    expect(deleteMain.status).not.toBe(0);
    expect(deleteMain.output).toContain(`! [remote rejected] main ${protectedMain}`);
    const both = git(work, "push", "--force", "origin", "dave/rates", "HEAD:main");
    expect(both.status).not.toBe(0);
    expect(both.output).toContain("(push one draft at a time: git push origin <draft>)");
    expect(gitOk(work, "ls-remote", "origin", "refs/heads/dave/rates")).toBe("");
    expect(main()).toBe(before);
  });

  await step(
    "git only grows: a force push, a deletion, a tag and other history on a taken draft branch are refused",
    async () => {
      const noCli = commits["no-cli"] ?? "";
      // A force push: the draft's head is not in the history of the new commit.
      gitOk(work, "switch", "no-cli");
      gitOk(work, "commit", "--amend", "-m", "no-cli, rewritten");
      const forced = git(work, "push", "--force", "origin", "no-cli");
      expect(forced.status).not.toBe(0);
      expect(forced.output).toContain(`! [remote rejected] no-cli -> no-cli ${taken("no-cli")}`);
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
      const deleted = git(work, "push", "origin", ":no-cli");
      expect(deleted.status).not.toBe(0);
      expect(deleted.output).toContain("! [remote rejected] no-cli (a draft is never deleted: close it in the app)");
      const tag = git(work, "push", "origin", "HEAD:refs/tags/v1");
      expect(tag.status).not.toBe(0);
      expect(tag.output).toContain("(push a draft: a ref of refs/heads/)");
      expect(refOf(work, "refs/heads/no-cli")).toBe(noCli);
      expect(refOf(work, "refs/heads/portuguese")).toBe(commits["portuguese"] ?? "");
      expect(refOf(work, "refs/tags/v1")).toBe("");
      gitOk(work, "switch", "-c", "erin/one", base);
      await writeFile(join(work, "erin.txt"), "erin\n");
      gitOk(work, "add", ".");
      gitOk(work, "commit", "-m", "erin");
      gitOk(work, "switch", "-c", "erin/two", base);
      await writeFile(join(work, "erin-two.txt"), "erin two\n");
      gitOk(work, "add", ".");
      gitOk(work, "commit", "-m", "erin two");
      const two = git(work, "push", "origin", "erin/one", "erin/two");
      expect(two.status).not.toBe(0);
      expect(two.output).toContain("(push one draft at a time: git push origin <draft>)");
      expect(gitOk(work, "ls-remote", "origin", "refs/heads/erin/one")).toBe("");
      expect(gitOk(work, "ls-remote", "origin", "refs/heads/erin/two")).toBe("");
    },
  );

  await step("the page of a build shows a line of its log while the build runs", async () => {
    gitOk(work, "switch", "-c", "frank/log", base);
    const entry = await readFile(join(work, "index.ts"), "utf8");
    // It prints a line, then works for a time.
    const code =
      'console.log("<b>a line of the code</b>");\nfor (const end = Date.now() + 8000; Date.now() < end; );\n';
    await writeFile(join(work, "index.ts"), `${entry}\n${code}`);
    gitOk(work, "commit", "-am", "a slow entry");
    gitOk(work, "push", "origin", "frank/log");
    await page.goto(`${APP}/projects/finance/builds/${gitOk(work, "rev-parse", "HEAD")}/1`);
    const steps = page.getByRole("region", { name: "Steps" });
    await expect(steps.getByText("<b>a line of the code</b>", { exact: true })).toBeVisible({ timeout: 180_000 });
    await expect(steps.getByRole("button", { name: /^aula build running/ })).toBeVisible();
    await expect(page.getByRole("status")).toHaveText(/^Running/);
    // The build ends: the page has the last lines, and no step runs.
    await expect(page.getByRole("status")).toHaveText(/^Passed/, { timeout: 180_000 });
    await steps.getByRole("button", { name: /^aula mix passed/ }).click();
    await expect(steps).toContainText(/aula mix: \d+ files/);
    await page.goto(`${APP}/projects/finance/drafts/frank/log`);
    await page.getByRole("button", { name: /^More about/ }).click();
    await page.getByRole("menuitem", { name: "Close" }).click();
    await page.waitForURL(`${APP}/projects/finance/drafts`);
  });

  await step("a draft and a version in code mode show their commit, code changes, commits and builds", async () => {
    const bob = commits["bob/columns"] ?? "";
    await page.goto(`${APP}/projects/finance/drafts`);
    const row = page.getByRole("row").filter({ hasText: "bob/columns" });
    await expect(row).toContainText("bob/columns");
    await expect(row).toContainText("Not published");
    await expect(page.getByRole("row").filter({ hasText: "broken" })).toContainText("Failed");
    await row.click();
    await page.waitForURL(`${APP}/projects/finance/drafts/bob/columns`);
    await expect(page.getByRole("main").locator("p").getByText(bob.slice(0, 7))).toBeVisible();
    const diff = page.getByRole("region", { name: "Code changes" });
    await expect(diff).toContainText(COLUMNS);
    await expect(diff).toContainText("Two Columns by Bob");
    // The row of a build opens the page of the build.
    await page.getByRole("tab", { name: "Builds", exact: true }).click();
    // The last row is the first build.
    const draftBuilds = page.getByRole("region", { name: "Builds", exact: true });
    await draftBuilds.getByRole("link", { name: "bob/columns" }).last().click();
    await page.waitForURL(`${APP}/projects/finance/builds/${bob}/1`);
    await page.goBack();
    // A hash opens the page of the commit.
    await page.getByRole("tab", { name: /^Commits/ }).click();
    const draftCommits = page.getByRole("region", { name: "Commits", exact: true });
    await expect(draftCommits.getByRole("link", { name: "bob/columns", exact: true })).toHaveAttribute(
      "href",
      `/projects/finance/commit/${bob}`,
    );
    await expect(draftCommits.getByRole("link", { name: "All commits of the branch", exact: true })).toHaveAttribute(
      "href",
      "/projects/finance/commits/bob/columns",
    );
    await draftCommits.getByRole("link", { name: bob.slice(0, 7) }).click();
    await page.waitForURL(`${APP}/projects/finance/commit/${bob}`);
    // A version has the builds of its commit of main.
    await page.goto(`${APP}/projects/finance/history/1`);
    await page.getByRole("tab", { name: "Builds", exact: true }).click();
    await expect(
      page.getByRole("region", { name: "Builds", exact: true }).getByRole("link", { name: "version 1" }).first(),
    ).toBeVisible();
  });

  await step("the Code tab shows the files and the commits in a browser with an ad blocker", async () => {
    // EasyPrivacy has the rule `/log?ref=`, the URL of the library for the commits of a ref (#2477).
    const blocked: string[] = [];
    const tracker = /\/log\?ref=/;
    await page.route(tracker, async (route) => {
      blocked.push(route.request().url());
      await route.abort("blockedbyclient");
    });
    await page.goto(`${APP}/projects/finance`);
    await page.getByRole("tab", { name: "Code", exact: true }).click();
    await page.waitForURL((url) => url.pathname.startsWith("/projects/finance/tree"));
    await expect(page.getByRole("main").getByRole("link", { name: "aula.json", exact: true })).toBeVisible();
    await page.getByRole("tab", { name: "Commits", exact: true }).click();
    await expect(page.getByRole("main").getByRole("link", { name: "two columns", exact: true }).first()).toBeVisible();
    await page.unroute(tracker);
    expect(blocked).toEqual([]);
    // The route of the library is not a route of the app.
    const log = await page.request.get(`${APP}/api/artifacts/namespaces/default/repos/finance/log?ref=main`);
    expect(log.status()).toBe(404);
  });

  await step("an open comment on a draft stops Publish until a person closes it with a text", async () => {
    await page.goto(`${APP}/projects/finance/drafts/bob/columns`);
    const publish = page.getByRole("button", { name: "Publish", exact: true });
    await expect(publish).toBeEnabled();
    await page.getByRole("tab", { name: "Comments", exact: true }).click();
    await expect(page.getByText("No open comment", { exact: true })).toBeVisible();
    const started = page.getByRole("dialog", { name: "New comment" });
    await page.getByRole("button", { name: "New comment" }).click();
    await started.getByRole("textbox", { name: "Comment" }).fill("Is the title right?");
    await started.getByRole("button", { name: "Save" }).click();
    await expect(started).toHaveCount(0);
    const comments = page.getByRole("region", { name: "Comments", exact: true });
    await expect(comments).toContainText("Is the title right?");
    await expect(publish).toBeDisabled();
    await expect(page.getByRole("tab", { name: /^Comments\s*1$/ })).toBeVisible();
    // The text next to Publish opens the tab.
    await page.getByRole("tab", { name: "Changes", exact: true }).click();
    await page.getByRole("button", { name: "1 open comment", exact: true }).click();
    await comments.getByRole("button", { name: "Close", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "Close this comment" });
    await dialog.getByRole("textbox", { name: "Why do you close it?" }).fill("Yes, Bob asked for it.");
    await dialog.getByRole("button", { name: "Close comment" }).click();
    await expect(dialog).toHaveCount(0);
    // The list hides a closed comment. The button that shows it has the focus.
    const closed = comments.getByRole("button", { name: "Show 1 closed", exact: true });
    await expect(closed).toBeFocused();
    await expect(comments.getByText("Is the title right?")).toHaveCount(0);
    await closed.click();
    await expect(comments).toContainText("Yes, Bob asked for it.");
    await expect(comments.getByRole("button", { name: "Open again" })).toBeVisible();
    await expect(publish).toBeEnabled();
    // The comment button on the video of the draft writes on the draft too. The page stays on the video, and shows
    // the comment below it.
    const video = preview("bob/columns", "two-columns");
    await page.goto(video);
    const player = page.frameLocator("iframe");
    await expect(player.locator("main")).toHaveAttribute("data-build", "done", { timeout: 120_000 });
    await press(player.getByRole("button", { name: "Comment", exact: true }), player);
    const text = started.getByRole("textbox", { name: "Comment" });
    await expect(text).toBeFocused();
    // The dialog has the chapter of the sentence and no time: each reader can hear another voice.
    await expect(started).toContainText(
      /Video "Two Columns by Bob", chapter "A bank in two columns": "A bank owns loans\..*"/,
    );
    await page.keyboard.type("Say what a loan is.");
    // The dialog leaves the video free.
    await expect(player.locator(".play")).toBeInViewport();
    await player.locator(".play").click();
    await expect(player.locator("main")).toHaveAttribute("data-playback", "playing");
    await started.getByRole("button", { name: "Save" }).click();
    await expect(started).toHaveCount(0);
    await expect(page).toHaveURL(video);
    await expect(comments).toContainText(
      /Video "Two Columns by Bob", chapter "A bank in two columns": .*\n?Say what a loan is\./,
    );
    await expect(player.locator("main")).toHaveAttribute("data-build", "done");
    await page.goto(`${APP}/projects/finance/drafts/bob/columns`);
    await expect(publish).toBeDisabled();
    await page.getByRole("button", { name: "1 open comment", exact: true }).click();
    await expect(comments).toContainText("Say what a loan is.");
    await comments.getByRole("button", { name: "Close", exact: true }).click();
    await dialog.getByRole("textbox", { name: "Why do you close it?" }).fill("The next chapter says it.");
    await dialog.getByRole("button", { name: "Close comment" }).click();
    await expect(dialog).toHaveCount(0);
    await expect(publish).toBeEnabled();
  });

  await step(
    "Publish in the web app requires a new review after main moves, and the version page shows what it changed",
    async () => {
      const original = commits["bob/columns"] ?? "";
      const previous = main();
      await page.goto(`${APP}/projects/finance/drafts/bob/columns`);
      // The name of the draft is the subject of its first commit. Rename it in the menu beside
      // Publish, with its dialog.
      await page.getByRole("button", { name: "More about bob/columns" }).click();
      await page.getByRole("menuitem", { name: "Rename" }).click();
      const renameDialog = page.getByRole("dialog", { name: "Rename bob/columns" });
      const nameField = renameDialog.getByRole("textbox", { name: "Name" });
      await nameField.fill("Bob's title");
      await nameField.press("Enter");
      await expect(renameDialog).toBeHidden();
      await expect(page.getByRole("heading", { level: 1, name: "Bob's title" })).toBeVisible();
      expect((await listed("finance", "bob/columns")).split("\n")[0]).toContain("Bob's title (bob/columns)");
      await page.goto(`${APP}/projects/finance/drafts`);
      const renamedRow = page.getByRole("row").filter({ hasText: "bob/columns" });
      await expect(renamedRow).toContainText("Bob's title");
      await expect(renamedRow).toContainText("bob/columns");
      await page.goto(`${APP}/projects/finance/drafts/bob/columns`);
      await expect(page.getByLabel("Title of the version")).toHaveCount(0);
      // The reviewed base is version 1. Version 2 has since shipped.
      const moved = "main moved: merge main into the draft, then review the new diff";
      await page.getByRole("button", { name: "Publish", exact: true }).click();
      await expect(page.getByText(moved, { exact: false })).toBeVisible();
      expect(main()).toBe(previous);
      // Giving the new main as the base cannot bypass the check of the reviewed pair.
      expect(
        await publishAs(session, { address: "finance", branch: "bob/columns", commit: original, base: previous }),
      ).toContain(moved);
      // The first squash and the draft have separate roots. Keep Bob's title on conflict.
      gitOk(work, "switch", "bob/columns");
      gitOk(work, "merge", "--allow-unrelated-histories", "-X", "ours", "-m", "Merge main", previous);
      const bob = gitOk(work, "rev-parse", "HEAD");
      gitOk(work, "push", "origin", "bob/columns");
      await expect
        .poll(async () => await listed("finance", "bob/columns"), { timeout: 180_000, intervals: [2000] })
        .toContain(`base ${previous}`);
      await page.reload();
      await expect(page.getByRole("region", { name: "Code changes" })).toContainText("Two Columns by Bob");
      await page.getByRole("button", { name: "Publish", exact: true }).click();
      await expect(page.getByText("Published as version 3")).toBeVisible({ timeout: 240_000 });
      expect(page.url()).toBe(`${APP}/projects/finance/drafts/bob/columns`);
      await expect(page.getByRole("button", { name: "Publish", exact: true })).toHaveCount(0);
      // A published draft has no Close.
      await page.getByRole("button", { name: "More about Bob's title" }).click();
      await expect(page.getByRole("menuitem")).toHaveText(["Rename", "Info"]);
      await page.keyboard.press("Escape");
      await page.goto(`${APP}/projects/finance/history/3`);
      await expect(page.getByRole("heading", { level: 1, name: "Version 3", exact: true })).toBeVisible();
      // The changes of one video say their version, and one click opens the project.
      const up = page.locator(".aula-top-bar").getByRole("link", { name: "Project finance", exact: true });
      await page
        .getByRole("region", { name: "Changes", exact: true })
        .getByRole("link", { name: "Two Columns by Bob", exact: true })
        .click();
      await page.waitForURL(`${APP}/projects/finance/history/3/changes/two-columns`);
      await expect(page.getByRole("main").getByRole("link", { name: "version 3", exact: true })).toHaveAttribute(
        "href",
        "/projects/finance/history/3",
      );
      await up.click();
      await page.waitForURL(`${APP}/projects/finance`);
      await page.goto(`${APP}/projects/finance/history/3`);
      await expect(page.getByRole("region", { name: "Changes", exact: true })).toBeVisible();
      // The version page has the tabs of the draft page, and links to the draft by its name.
      await expect(page.getByRole("main").getByRole("link", { name: "Bob's title", exact: true })).toHaveAttribute(
        "href",
        "/projects/finance/drafts/bob/columns",
      );
      await page.getByRole("tab", { name: "Videos", exact: true }).click();
      await expect(
        page
          .getByRole("region", { name: "Videos", exact: true })
          .getByRole("link", { name: "Watch Two Columns by Bob", exact: true }),
      ).toBeVisible();
      const third = mainVersion(work);
      const copiedBuilds = await local.rows(
        `SELECT id, state, site, branch FROM builds WHERE project = '${financeId}' AND "commit" = '${third.commit}'`,
      );
      expect(copiedBuilds).toHaveLength(1);
      expect(copiedBuilds[0]).toMatchObject({
        id: `${financeId}@${third.commit}/1`,
        state: "passed",
        branch: "main",
      });
      const bobBuild = (
        await local.rows(
          `SELECT site FROM builds WHERE project = '${financeId}' AND "commit" = '${bob}' AND state = 'passed' ORDER BY n DESC LIMIT 1`,
        )
      )[0];
      expect(copiedBuilds[0]?.["site"]).toBe(bobBuild?.["site"]);
      expect(third.parents).toEqual([previous]);
      const lines = third.message.split("\n");
      expect(lines[0]).toBe("Bob's title");
      expect(lines).toContain("Draft: bob/columns");
      expect(lines).toContain(`Source: ${bob}`);
      expect(tree(work, third.commit)).toBe(tree(work, bob));
      expect(lines).toContain(`Base: ${previous}`);
      expect(lines.filter((line) => line.startsWith("Squashed: "))).toEqual([
        `Squashed: ${original} bob/columns`,
        `Squashed: ${bob} Merge main`,
      ]);
      expect(await title("two-columns", session)).toBe("Two Columns by Bob");
      // A publish runs no step, so list has no line of times.
      expect(await listed("finance", "main")).toBe(
        `  main @${third.commit}: ${published("two-columns")} ${published("two-columns-short")} (finance@${third.commit}/1)`,
      );
      expect(copiedBuilds[0]?.["site"]).toMatch(/^[a-z2-7]{52}$/);
      await page.goto(`${APP}/`);
      await expect(section("finance").getByRole("link", { name: videoCard("Two Columns by Bob") })).toHaveAttribute(
        "href",
        published("two-columns"),
      );

      // The History tab lists the three versions, newest first, and each opens its page.
      await page.goto(`${APP}/projects/finance/history`);
      const versions = page.getByRole("list", { name: "Versions" }).getByRole("listitem");
      await expect(versions).toHaveCount(3);
      await expect(versions.nth(0)).toContainText(/Version 3.*from the draft Bob's title/s);
      await expect(versions.nth(1)).toContainText(/Version 2.*from the draft a newer version/s);
      await expect(versions.nth(2)).toContainText(/Version 1.*from the draft two columns/s);
      await versions.nth(1).getByRole("link", { name: "Version 2", exact: true }).click();
      await page.waitForURL(`${APP}/projects/finance/history/2`);
      await expect(page.getByRole("heading", { name: "Version 2", exact: true })).toBeVisible();
      await up.click();
      await page.waitForURL(`${APP}/projects/finance/history`);

      // The published draft stays on the Drafts page.
      await page.goto(`${APP}/projects/finance/drafts`);
      await expect(
        page.getByRole("row").filter({ hasText: "bob/columns" }).getByText("Published", { exact: true }),
      ).toBeVisible();
      expect(refOf(work, "refs/archive/bob/columns/published-3")).toBe(bob);

      // The top bar of a published video has only the link to its project.
      await page.goto(published("two-columns"));
      expect(page.url()).toBe(published("two-columns"));
      await plays(page);
      // The watch page is the top bar and the player: the narrators are in the source.
      await expect(page.getByRole("button", { name: "Update narration for this commit" })).toHaveCount(0);
      await expect(page.getByText("Prebuilt voices")).toHaveCount(0);
      const bar = page.locator(".aula-top-bar");
      await expect(up).toHaveAttribute("href", "/projects/finance");
      await expect(bar).not.toContainText("Draft");
      // A video of a published draft says so, with the link of the draft.
      await page.goto(preview("bob/columns", "two-columns"));
      await expect(bar.getByRole("link", { name: "Draft, published", exact: true })).toHaveAttribute(
        "href",
        "/projects/finance/drafts/bob/columns",
      );
    },
  );

  await step("remote names a new repository, and refuses a name for one that exists", async () => {
    const named = { address: "handbook", name: "Team handbook" };
    const made = await tool(bearer, "remote", named);
    expect(made.refused, made.text).toBe(false);
    expect(made.text).toContain(`Git URL: ${APP}/git/handbook.git`);
    expect((await tool(bearer, "list", {})).text).toContain("Team handbook (handbook): no version yet");
    const again = await tool(bearer, "remote", { ...named, name: "Another name" });
    expect(again.refused).toBe(true);
    expect(again.text).toContain("the project handbook exists already: call remote with no name");
    await remoteGit(bearer, "handbook");
    expect((await tool(bearer, "list", {})).text).toContain("Team handbook (handbook): ");
  });

  await step("Publish refuses an old base", async () => {
    const merge = main();
    const refused = await publishAs(session, {
      address: "finance",
      branch: "carol/columns",
      commit: commits["carol/columns"] ?? "",
      base: gitOk(work, "rev-parse", `${merge}~2`),
    });
    expect(refused).toContain("main moved: merge main into the draft, then review the new diff");
    expect(main()).toBe(merge);
  });

  await step("Close ends a draft: list does not show it", async () => {
    expect(await listed("finance", "mute")).toContain("(mute) @");
    await page.goto(`${APP}/projects/finance/drafts/mute`);
    await page.getByRole("button", { name: "More about mute" }).click();
    await page.getByRole("menuitem", { name: "Close" }).click();
    await page.waitForURL(`${APP}/projects/finance/drafts`);
    await expect.poll(() => listed("finance", "mute")).toBe("");
  });

  await step("a person changes the address of a project, and the old links and clones work", async () => {
    await page.goto(`${APP}/projects/onboarding`);
    await page.getByRole("tab", { name: "Settings", exact: true }).click();
    await page.getByRole("textbox", { name: "Address" }).fill("first steps");
    await page.getByRole("button", { name: "Save" }).click();
    await page.waitForURL(`${APP}/projects/first-steps/settings`);
    await expect(page.getByRole("region", { name: "General" }).getByText("Saved.", { exact: true })).toBeVisible();
    await expect(page.getByRole("heading", { level: 1, name: "onboarding", exact: true })).toBeVisible();
    // Back skips the settings at the old address.
    await page.goBack();
    await expect(page.getByRole("tab", { name: "Videos", exact: true })).toHaveAttribute("aria-selected", "true");

    // A page and a video link of the old address open at the new one, with the path and the query.
    await page.goto(`${APP}/projects/onboarding/history/1`);
    await page.waitForURL(`${APP}/projects/first-steps/history/1`);
    await expect(page.getByRole("heading", { level: 1, name: "Version 1", exact: true })).toBeVisible();
    await page.goto(`${APP}/r/onboarding/two-columns-short/?at=a-bank-in-two-columns.2`);
    await page.waitForURL(`${APP}/r/first-steps/two-columns-short/`);
    await plays(page);

    // The clone has the old address: a pull and a push work, and the push starts a build. Its language
    // is not the one of the install, so the build ends at once.
    const { text } = await tool(bearer, "remote", { address: "onboarding" });
    expect(text).toContain(`Git URL: ${APP}/git/first-steps.git`);
    expect(gitOk(onboarding, "remote", "get-url", "origin")).toBe(`${APP}/git/onboarding.git`);
    gitOk(onboarding, "fetch", "origin");
    gitOk(onboarding, "switch", "-c", "old-address", "origin/main");
    gitOk(onboarding, "pull", "origin", "main");
    const config = await readFile(join(onboarding, "aula.json"), "utf8");
    await writeFile(join(onboarding, "aula.json"), config.replace('"en"', '"pt-BR"'));
    gitOk(onboarding, "commit", "-am", "old address");
    gitOk(onboarding, "push", "origin", "old-address");
    await expect
      .poll(() => listed("first-steps", "old-address"), { timeout: 60_000, intervals: [500] })
      .toContain("the repository is in pt-BR");

    // No other project gets the old address. Its project makes it the main one again.
    const refused = await actionAs(session, "/actions/project/create", "POST", { address: "onboarding", name: "New" });
    expect(await refused.text()).toContain("Another project has this address. Change it.");
    const back = { address: "first-steps", name: "onboarding", newAddress: "onboarding", back: "/" };
    expect((await actionAs(session, "/actions/project/rename", "POST", back)).status).toBe(303);
    await page.goto(`${APP}/projects/first-steps`);
    await page.waitForURL(`${APP}/projects/onboarding`);
  });

  await step("the web app archives a project", async () => {
    await page.goto(`${APP}/projects/onboarding/settings`);
    // Archive with the name hides the repository from the pages, refuses its links, pushes and
    // publishes, and refuses a new repository with its name.
    await page.getByRole("button", { name: "Archive project" }).click();
    const archiveDialog = page.getByRole("alertdialog");
    await archiveDialog.getByRole("textbox").fill("onboarding");
    // The danger button ends its gradient on aula's error red (#2218).
    await expectWhiteText(archiveDialog.getByRole("button", { name: "Archive project" }), "--aula-error");
    await archiveDialog.getByRole("button", { name: "Archive project" }).click();
    await page.waitForURL(`${APP}/`);
    await expect(section("onboarding")).toBeHidden();
    await expect(section("finance")).toBeVisible();
    expect((await tool(bearer, "list", {})).text).toContain("ARCHIVED, only to read: ");
    const archived = await local.rows(
      `SELECT email, archived_at FROM projects JOIN people ON people.id = archived_by WHERE projects.id = '${onboardingId}'`,
    );
    expect(archived).toHaveLength(1);
    expect(archived[0]?.["email"]).toBe("alice@example.com");
    expect(String(archived[0]?.["archived_at"])).not.toBe("");

    // Its pages and links give 404. The tool show of an admin reads it, and remote and Publish refuse it.
    const archivedPage = await fetch(`${APP}/projects/onboarding`, {
      headers: { Cookie: `aula-session=${session}` },
    });
    expect(archivedPage.status).toBe(404);
    expect(await archivedPage.text()).toBe("there is no project onboarding");
    for (const link of [
      `${APP}/r/onboarding/two-columns-short/`,
      `${APP}/r/onboarding/@${firstWeek}/two-columns-short/`,
    ]) {
      const answer = await fetch(link, { redirect: "manual", headers: { Cookie: `aula-session=${session}` } });
      expect(answer.status, link).toBe(404);
      expect(await answer.text(), link).toBe("the project onboarding is archived");
    }
    const shown = await tool(bearer, "show", { links: [`${APP}/r/onboarding/two-columns-short/`] });
    expect(shown.refused, shown.text).toBe(false);
    expect(shown.text).toContain(", archived, published): ");
    const refusedRemote = await tool(bearer, "remote", { address: "onboarding" });
    expect(refusedRemote.refused).toBe(true);
    expect(refusedRemote.text).toContain("the project onboarding is archived");
    const refusedPublish = await actionAs(session, "/actions/draft/publish", "POST", {
      address: "onboarding",
      branch: "first-week",
      commit: firstWeek,
      base: "none",
    });
    expect(refusedPublish.status).toBe(404);
    expect(await refusedPublish.text()).toContain("there is no project onboarding");

    // A push is refused, and a new repository of the name is refused too.
    gitOk(onboarding, "switch", "first-week");
    await writeFile(join(onboarding, "archived.txt"), "after archive\n");
    gitOk(onboarding, "add", ".");
    gitOk(onboarding, "commit", "-m", "after archive");
    const push = git(onboarding, "push", "origin", "first-week");
    expect(push.status).not.toBe(0);
    expect(push.output).toContain("the repository onboarding is archived");
    const duplicate = await actionAs(session, "/actions/project/create", "POST", {
      address: "onboarding",
      name: "Onboarding",
    });
    expect(duplicate.status).toBe(200);
    expect(await duplicate.text()).toContain("An archived project has this address. Change it.");
  });

  await step("an admin shows the archived projects, plays a video of one, and hides them again", async () => {
    await page.goto(`${APP}/`);
    const profile = page.getByRole("button", { name: "alice@example.com" });
    const show = page.getByRole("menuitemcheckbox", { name: "Show archived projects" });
    await profile.click();
    await show.click();
    await expect(section("onboarding").getByText("Archived", { exact: true })).toBeVisible();
    await expect(section("onboarding").getByRole("button", { name: /^More about / })).toHaveCount(0);
    await page.goto(`${APP}/r/onboarding/two-columns-short/`);
    await expect(page.getByRole("navigation", { name: "Up" }).getByText("Archived", { exact: true })).toBeVisible();
    await plays(page);
    await page.goto(`${APP}/`);
    await profile.click();
    await show.click();
    await expect(section("onboarding")).toBeHidden();
  });

  await step("the tab Activity lists the actions of all the projects, newest first, in pages", async () => {
    await page.goto(`${APP}/`);
    await page.getByRole("tab", { name: "Activity", exact: true }).click();
    await page.waitForURL(`${APP}/activity`);
    // One list for each day.
    const rows = page.getByRole("list", { name: /^Activity, / }).getByRole("listitem");
    await expect(rows).toHaveCount(10);
    await expect(rows.first()).toContainText("alice@example.com archived the project onboarding");
    // An archived project has no page to go to.
    await expect(rows.first().getByRole("link")).toHaveCount(0);
    const publishedRow = rows.filter({ hasText: "published the draft Bob's title in finance" });
    await expect(publishedRow).toHaveCount(1);
    await page.getByRole("button", { name: "Next page" }).click();
    await expect(page.getByText(/^11–\d+ of \d+$/)).toBeVisible();
    await expect(rows.filter({ hasText: "archived the project onboarding" })).toHaveCount(0);
    await expect(page).toHaveURL(`${APP}/activity`);
    await page.getByRole("button", { name: "Previous page" }).click();
    await publishedRow.getByRole("link").click();
    await page.waitForURL(`${APP}/projects/finance/drafts/**`);
    await expect(page.getByRole("heading", { level: 1, name: "Bob's title", exact: true })).toBeVisible();
  });

  await step("an admin makes a project public, and a person with no sign-in watches a video by its link", async () => {
    await page.goto(`${APP}/projects/finance`);
    const name = await page.getByRole("heading", { level: 1 }).innerText();
    /** Sets **Visibility** to `value`. */
    const setVisibility = async (value: "Private" | "Public, unlisted" | "Public, listed"): Promise<void> => {
      await page.goto(`${APP}/projects/finance/settings`);
      const select = page.getByRole("combobox", { name: "Visibility" });
      await select.click();
      await page.getByRole("option", { name: value, exact: true }).click();
      if (value !== "Private") {
        const [question, yes] =
          value === "Public, listed"
            ? [`List ${name} for everyone?`, "List for everyone"]
            : [`Make ${name} public?`, "Make public"];
        const asks = page.getByRole("alertdialog", { name: question });
        await asks.getByRole("button", { name: yes }).click();
        await expect(asks).toBeHidden();
      }
      await expect(select).toHaveText(value);
    };
    await setVisibility("Public, unlisted");
    await page.goto(`${APP}/projects/finance`);
    await expect(page.getByText("Public, unlisted", { exact: true })).toBeVisible();
    await page.goto(published("two-columns"));
    await page.getByRole("button", { name: "Share", exact: true }).click();
    const share = page.getByRole("dialog", { name: /^Share / });
    await expect(share).toContainText("Public: anyone with the link can watch");
    const link = /\/v\/[\w-]{22}/.exec(await share.innerText())?.[0] ?? "";
    expect(link).not.toBe("");

    const context = await browser.newContext();
    await using stranger = { page: await context.newPage(), [Symbol.asyncDispose]: () => context.close() };
    const failed: string[] = [];
    stranger.page.on("response", (answer) => {
      if (answer.status() >= 400) failed.push(`${String(answer.status())} ${answer.url()}`);
    });
    await stranger.page.goto(`${APP}${link}`);
    await expect(stranger.page.locator("iframe")).toBeVisible();
    await plays(stranger.page);
    await expect(stranger.page.getByRole("link", { name: "Sign in", exact: true })).toBeVisible();
    await expect(stranger.page.locator(`a[href*="/projects/"], a[href*="/r/"]`)).toHaveCount(0);
    await expect(
      stranger.page.frameLocator("iframe").getByRole("button", { name: "Comment", exact: true }),
    ).toHaveCount(0);
    expect(await stranger.page.content()).not.toContain("@example.com");
    expect(await context.cookies()).toEqual([]);
    expect(failed).toEqual([]);

    // The code of **Share** shows the player in a page of another site.
    const code = /<iframe .*<\/iframe>/s.exec(await share.innerText())?.[0] ?? "";
    expect(code).toContain(`src="${MEDIA}/embed/${link.slice("/v/".length)}"`);
    const another = createServer((_request, response) => {
      response.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      response.end(`<!doctype html><title>Another site</title>${code}`);
    });
    await using elsewhere = await listening(another);
    await stranger.page.goto(elsewhere.url);
    await plays(stranger.page);
    const embedded = stranger.page.frameLocator("iframe");
    await expect(embedded.getByRole("button", { name: "Comment", exact: true })).toHaveCount(0);
    expect(await embedded.locator("html").evaluate(() => window.origin)).toBe("null");
    await embedded.locator("main .fullscreen").click();
    await expect.poll(() => embedded.locator("html").evaluate(() => document.fullscreenElement != null)).toBe(true);
    await stranger.page.evaluate(() => document.exitFullscreen());
    // The player fills the frame, and its link to aula opens in a new window.
    const edges = await embedded.locator(".player").evaluate((player) => {
      const { left, top, right, bottom } = player.getBoundingClientRect();
      return [left, top, window.innerWidth - right, window.innerHeight - bottom];
    });
    expect(edges).toEqual([0, 0, 0, 0]);
    await context.route("https://lucasavila00.github.io/**", (route) => route.fulfill({ body: "aula" }));
    const opened = context.waitForEvent("page");
    await embedded.locator(".player").hover();
    await embedded.getByRole("link", { name: "aula" }).click();
    const website = await opened;
    await expect(website.locator("body")).toHaveText("aula");
    await website.close();
    expect(await context.cookies()).toEqual([]);
    expect(failed).toEqual([]);

    // The links with an address sign in.
    for (const closed of [
      `${APP}/projects/finance`,
      `${APP}/projects/finance/playlists/finance`,
      published("two-columns"),
      preview("maria/two-columns", "two-columns"),
    ]) {
      const answer = await fetch(closed, { redirect: "manual" });
      expect(answer.status, closed).toBe(302);
      expect(answer.headers.get("location"), closed).toMatch(/^\/login\?next=/);
    }

    // Private closes the link.
    const status = async (): Promise<number> => (await fetch(`${APP}${link}`)).status;
    await setVisibility("Private");
    expect(await status()).toBe(404);

    // Listed: the same link, from the page of the project and of its playlist.
    await setVisibility("Public, listed");
    await page.getByRole("button", { name: "Share", exact: true }).click();
    const shareProject = page.getByRole("dialog", { name: /^Share / });
    await expect(shareProject).toContainText("Public: anyone can find it");
    await expect(shareProject).toContainText(`${APP}/projects/finance`);
    await stranger.page.goto(`${APP}/`);
    const panel = stranger.page.getByRole("listitem", { name: `Project ${name}`, exact: true });
    await expect(stranger.page.getByRole("link", { name: "Sign in", exact: true })).toBeVisible();
    await panel.locator(`a[href="${link}"]`).first().click();
    await expect(stranger.page).toHaveURL(`${APP}${link}`);
    await plays(stranger.page);
    await stranger.page.goto(`${APP}/`);
    await panel.getByRole("link", { name, exact: true }).click();
    await expect(stranger.page).toHaveURL(`${APP}/projects/finance`);
    await expect(stranger.page.getByRole("heading", { level: 1, name })).toBeVisible();
    await expect(stranger.page).toHaveTitle(name);
    await expect(stranger.page.getByRole("button", { name: /^More about / })).toHaveCount(0);
    await expect(stranger.page.locator(`a[href="${link}"]`).first()).toBeVisible();
    await stranger.page.locator(`a[href="/projects/finance/playlists/finance"]`).first().click();
    await expect(stranger.page).toHaveURL(`${APP}/projects/finance/playlists/finance`);
    const still = stranger.page.locator('img[src^="/stills/finance/"]').first();
    await expect.poll(() => still.evaluate((image: HTMLImageElement) => image.naturalWidth)).toBeGreaterThan(0);
    await stranger.page.locator(`a[href="${link}"]`).first().click();
    await expect(stranger.page).toHaveURL(`${APP}${link}`);
    await plays(stranger.page);
    await expect(stranger.page.getByRole("link", { name: "Playlist Finance", exact: true })).toHaveAttribute(
      "href",
      "/projects/finance/playlists/finance",
    );
    await expect(stranger.page.getByRole("link", { name: "Sign in", exact: true })).toBeVisible();
    expect(await context.cookies()).toEqual([]);
    expect(failed).toEqual([]);

    await setVisibility("Private");
    const closed = await fetch(`${APP}/projects/finance`, { redirect: "manual" });
    expect(closed.headers.get("location")).toMatch(/^\/login\?next=/);
  });

  await step("an admin makes a person an admin, who archives a project, and takes the level back", async () => {
    // Bob signs in before he is an admin, and his browser stays open.
    const other = await browser.newContext();
    await using _closeOther = { [Symbol.asyncDispose]: () => other.close() };
    const bobSession = await webSession(other, "bob");
    const [alice, bob] = [await personId("alice@example.com"), await personId("bob@example.com")];
    const project = { address: "first-tries", name: "First tries" };
    expect((await actionAs(bobSession, "/actions/project/create", "POST", project)).status).toBe(303);
    const bobPage = await other.newPage();

    // With the level write, he sees the controls and why he cannot use them, and the server refuses him.
    await bobPage.goto(`${APP}/people`);
    await expect(bobPage.getByText("Only an admin can change a level.")).toBeVisible();
    await expect(levelOf(bobPage, "bob@example.com")).toHaveText("Write");
    await expect(levelOf(bobPage, "bob@example.com")).toBeDisabled();
    await expect(levelOf(bobPage, "alice@example.com")).toBeDisabled();
    await bobPage.goto(`${APP}/projects/first-tries/settings`);
    const archive = bobPage.getByRole("button", { name: "Archive project" });
    await expect(archive).toBeDisabled();
    await expect(archive).toHaveAccessibleDescription(/Only an admin changes this\.$/);
    await expect(bobPage.getByRole("combobox", { name: "Visibility" })).toBeDisabled();
    const setLevel = (as: string, person: string, level: string) =>
      actionAs(as, "/actions/people/level", "POST", { person, level });
    const refusedArchive = async () => {
      const answer = await actionAs(bobSession, "/actions/project/archive", "POST", { address: "finance" });
      expect(answer.status).toBe(403);
      expect(await answer.text()).toContain("Only an admin can archive a project.");
    };
    await refusedArchive();
    const refusedLevel = await setLevel(bobSession, bob, "admin");
    expect(refusedLevel.status).toBe(403);
    expect(await refusedLevel.text()).toContain("Only an admin can change the level of a person.");

    // Alice is the forced admin: nobody changes her level. She makes Bob an admin.
    await page.goto(`${APP}/`);
    await page.getByRole("tab", { name: "People", exact: true }).click();
    await page.waitForURL(`${APP}/people`);
    await expect(levelOf(page, "alice@example.com")).toHaveText("Admin");
    await expect(levelOf(page, "alice@example.com")).toBeDisabled();
    await expect(page.getByText("Set by the server")).toHaveCount(1);
    expect((await setLevel(session, alice, "write")).status).toBe(403);
    await levelOf(page, "bob@example.com").click();
    await page.getByRole("option", { name: "Admin", exact: true }).click();
    await expect(levelOf(page, "bob@example.com")).toHaveText("Admin");

    // The browser of Bob archives a project with no new sign-in.
    await bobPage.goto(`${APP}/projects/first-tries/settings`);
    await archive.click();
    const dialog = bobPage.getByRole("alertdialog");
    await dialog.getByRole("textbox").fill("First tries");
    await dialog.getByRole("button", { name: "Archive project" }).click();
    await bobPage.waitForURL(`${APP}/`);
    await expect(bobPage.getByRole("listitem", { name: "Project First tries", exact: true })).toHaveCount(0);

    await levelOf(page, "bob@example.com").click();
    await page.getByRole("option", { name: "Write", exact: true }).click();
    await expect(levelOf(page, "bob@example.com")).toHaveText("Write");
    await refusedArchive();
  });

  await step(
    "limits: a build over the limit is refused, a new commit under it builds, and a token over the limit gets HTTP 429",
    async () => {
      const email = "alice@example.com";
      const alice = await personId(email);
      const limit = HIGH_LIMITS.buildsPerPersonPerHour;
      // Fill the database up to buildsPerPersonPerHour with builds of alice in the last hour, in a project
      // with no address and no repository: a restart of the server with low limits stops the builds that run.
      const now = new Date().toISOString();
      await local.run("INSERT INTO projects (id, name) VALUES ('limits-fill', 'limits-fill')");
      await local.run(`INSERT INTO builds (id, project, branch, "commit", n, state, pushed_by, platform, created_at, queued_at)
       WITH RECURSIVE k(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM k WHERE i < ${String(limit)})
       SELECT 'limits-fill@' || i || '/1', 'limits-fill', 'main', 'fill' || i, 1, 'passed', '${alice}', 'mcp', '${now}', '${now}' FROM k`);
      const reached = `Build limit reached: ${String(limit)} builds in one hour (buildsPerPersonPerHour) for ${email}.`;
      // A new push over the limit is refused. From the commit of portuguese: under the limit, its
      // build runs and fails at once.
      gitOk(work, "switch", "-c", "limits/refused", commits["portuguese"] ?? "");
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
      expect(refused).toContain(reached);
      expect(refused).toMatch(/The build did not start\. Retry it after \d\d:\d\d UTC\./);
      expect(refused).not.toContain("/r/finance/@");
      expect(
        (
          await local.rows(
            `SELECT state FROM builds WHERE project = '${financeId}' AND "commit" = '${refusedCommit}' AND id = '${financeId}@${refusedCommit}/1'`,
          )
        )[0]?.["state"],
      ).toBe("refused");
      // The build page, the draft page and the commit page show the state and the message.
      expect(await writerHtml(session, `/projects/finance/builds/${refusedCommit}/1`)).toContain('"state":"refused"');
      await page.goto(`${APP}/projects/finance/drafts/limits/refused`);
      await expect(page.getByRole("link", { name: "The newest build was refused", exact: true })).toHaveAttribute(
        "href",
        `/projects/finance/builds/${refusedCommit}/1`,
      );
      const limitError = page.getByRole("region", { name: "Errors" }).getByRole("listitem");
      await expect(limitError).toContainText(reached);
      await page.goto(`${APP}/projects/finance/commit/${refusedCommit}`);
      await expect(page.getByRole("link", { name: "Refused", exact: true }).first()).toHaveAttribute(
        "href",
        `/projects/finance/builds/${refusedCommit}/1`,
      );
      await expect(page.getByRole("region", { name: "Builds" })).toContainText(reached);
      // A retry counts as a build of its person for buildsPerPersonPerHour: over the limit, it is
      // refused too.
      const refusedRetry = await tool(bearer, "retry", { build: `finance@${refusedCommit}/1` });
      expect(refusedRetry.refused, refusedRetry.text).toBe(true);
      expect(refusedRetry.text).toContain(reached);
      expect(
        (await local.rows(`SELECT state, pushed_by FROM builds WHERE id = '${financeId}@${refusedCommit}/2'`))[0],
      ).toEqual({
        state: "refused",
        pushed_by: alice,
      });

      // Under the limit again (as after the hour), an empty commit builds: its build runs (and fails
      // at the language of portuguese), and is not refused.
      await local.run("DELETE FROM builds WHERE project = 'limits-fill'");
      await local.run("DELETE FROM projects WHERE id = 'limits-fill'");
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
          { timeout: 90_000, intervals: [2000] },
        )
        .toContain(`@${afterHour}, pushed by alice@example.com: the build failed`);
      expect(await listed("finance", "limits/refused")).toContain("the repository is in pt-BR");

      // A write token of remote over tokensPerPersonPerHour gets an error with the time: fill the
      // starts of the last hour up to the limit, as the builds above.
      const tokens = HIGH_LIMITS.tokensPerPersonPerHour;
      await local.run(`INSERT INTO starts (kind, person, at)
       WITH RECURSIVE k(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM k WHERE i < ${String(tokens)})
       SELECT 'token', '${alice}', now() FROM k`);
      const tokenRefused = await tool(bearer, "remote", { address: "finance" });
      expect(tokenRefused.refused, tokenRefused.text).toBe(true);
      expect(tokenRefused.text).toContain(
        `Token limit reached: ${String(tokens)} write tokens in one hour (tokensPerPersonPerHour) for ${email}.`,
      );
      expect(tokenRefused.text).toMatch(/Try again after \d\d:\d\d\./);
    },
  );

  await step("Sign out ends the session at Keycloak too", async () => {
    // A deploy of a new version of aula-cloud changes the web app (#2244): a tab of the old
    // one does not render the props of the new server with its old code. Its next visit gets 409
    // and loads the page in full. The version of the pages is the version of aula.
    await page.goto(`${APP}/projects/finance`);
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    const old = (await pageDataOf(`${APP}/`, session)).version;
    const manifest: unknown = JSON.parse(await readFile(join(ROOT, "packages/aula/package.json"), "utf8"));
    expect(old).toBe(Reflect.get(Object(manifest), "version"));
    const deployed = old.replace(/\d+$/, (patch) => String(Number(patch) + 1));
    await installed.deploy(old, deployed);
    await expect.poll(async () => (await pageDataOf(`${APP}/`, session)).version, { timeout: 30_000 }).toBe(deployed);
    const loaded = loads;
    await page.locator(".aula-top-bar").getByRole("link", { name: "Home", exact: true }).click();
    await page.waitForURL(`${APP}/`);
    await expect.poll(() => loads).toBe(loaded + 1);
    const data: unknown = JSON.parse((await page.locator('script[data-page="app"]').textContent()) ?? "null");
    expect(Reflect.get(Object(data), "version")).toBe(deployed);
    expect(errors).toEqual([]);

    await page.getByRole("button", { name: "alice@example.com" }).click();
    await page.getByRole("menuitem", { name: "Sign out" }).click();
    // Keycloak ends its session with no page to confirm (the app sends client_id and
    // post_logout_redirect_uri) and comes back to the home page of a person with no
    // sign-in.
    await expect(page.getByRole("link", { name: "Sign in", exact: true })).toBeVisible({ timeout: 30_000 });
    expect(page.url()).toBe(`${APP}/`);
    await expect(page.getByText("alice@example.com")).toHaveCount(0);
  });

  await step("a person with no sign-in opens the home page, and Sign in ends on their home page", async () => {
    const context = await browser.newContext();
    await using _close = { [Symbol.asyncDispose]: () => context.close() };
    const stranger = await context.newPage();
    const answer = await stranger.goto(`${APP}/`);
    expect(answer?.status()).toBe(200);
    expect(answer?.headers()["x-robots-tag"]).toBe("noindex");
    await expect(stranger.getByRole("heading", { level: 1, name: "aula-cloud", exact: true })).toBeVisible();
    expect(await context.cookies()).toEqual([]);
    await stranger.getByRole("link", { name: "Sign in", exact: true }).click();
    await stranger.locator("#username").fill("alice");
    await stranger.locator("#password").fill("alice");
    await stranger.locator("#kc-login").click();
    await stranger.waitForURL(`${APP}/`);
    await expect(stranger.getByRole("heading", { level: 1, name: "Projects", exact: true })).toBeVisible();
  });

  await step(
    "each other page and link sends the browser to sign-in, and the media origin refuses a direct request",
    async () => {
      // With no session, the app sends the browser to /login with next.
      for (const link of [`${APP}/people`, published("two-columns"), preview("maria/two-columns", "two-columns")]) {
        const path = new URL(link).pathname;
        const answer = await fetch(link, { redirect: "manual" });
        expect(answer.status, link).toBe(302);
        expect(answer.headers.get("location"), link).toBe(`/login?next=${encodeURIComponent(path)}`);
      }
      // A path that cannot exist needs no sign-in.
      expect((await fetch(`${APP}/r/finance/`, { redirect: "manual" })).status).toBe(404);
      // The media origin checks the sign-in before it reads the site: no grant or cookie gets 403,
      // also for a site that does not exist.
      for (const path of [
        `/s/${site}/two-columns/`,
        `/s/${site}/two-columns/aula-bundle-0a1b2c3d.json`,
        "/s/nosuchlinkxx/",
      ]) {
        expect((await fetch(`${MEDIA}${path}`)).status, path).toBe(403);
      }
    },
  );

  await step("a member signs in at a video link, and the link plays", async () => {
    const link = published("two-columns");
    await page.goto(`${link}?at=a-bank-in-two-columns.2`);
    await page.waitForURL((url) => url.href.startsWith(`${ISSUER}/protocol/openid-connect/auth`));
    await page.locator("#username").fill("alice");
    await page.locator("#password").fill("alice");
    await page.locator("#kc-login").click();
    await page.waitForURL(link);
    await expect(page.locator(".aula-top-bar")).toBeVisible();
    const player = page.frameLocator("iframe");
    await expect(player.locator("main")).toHaveAttribute("data-build", "done", { timeout: 120_000 });
    await expect(player.getByRole("alert")).toBeHidden();
    expect(page.frames().at(-1)?.url()).toMatch(/\?chapterNumber=1&sentence=2$/);
  });
}
