import { execFile, spawnSync } from "node:child_process";
import { createHash, createHmac, randomBytes } from "node:crypto";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { cp, mkdtempDisposable, readFile, symlink, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import process from "node:process";
import { promisify } from "node:util";

import { CLIENT } from "../app-server.ts";
import {
  type Browser,
  expect,
  type Frame,
  type FrameLocator,
  type Locator,
  type Page,
  type Request,
} from "@playwright/test";
import { VIEWS } from "aula-engine";
import type { Start, VideoTimes } from "aula-contract";
import { faviconHref } from "aula-ui/mark";

import {
  APP,
  ORG,
  type Cloud,
  endIssuerSession,
  ISSUER,
  mcp,
  ROOT,
  VERSION,
  findHosted,
  signIn,
  webSession,
  test,
  appToken,
  TOKEN_SIGNING_SECRET,
  BAD_PROGRAM,
  git,
  gitOk,
  gitShellOk,
  remoteGit,
  tool,
  listening,
  streamsOf,
} from "../cloud-setup.ts";
import type { VideoProps } from "aula-cloud-client/contract";
import { voiceFiles } from "aula-engine/test";
import { wrongHashes } from "@beff/aula-cli/test/hashed-names";
import { copiedFixture, FIXTURES } from "@beff/aula-cli/test/copied-fixture";
import { AULA } from "@beff/aula-cli/test/program";
import { expectNarrator, press } from "../controls.ts";
import { HOSTED_ORIGIN } from "aula-engine/site";
import { plays } from "../host-page.ts";
import { ENGLISH_WEIGHTS } from "../hosts.ts";
import { rpc, showInHost } from "../mcp-host.ts";

// aula-cloud end to end, as a company runs it (../cloud-setup.ts): the Docker images of the servers, with the
// voices of the image kokoro-native-en and a local fake aula host that serves the hosted files of the asset cache.
// The server starts with no player and no hosted file: the first build gets each hosted file that its site
// names from the fake host one time, and the player of its aula from a fake npm registry one time, and the
// site plays from the files of the install.
// The app is the OAuth server of the MCP clients, and a real Keycloak (Docker, the
// realm of ../keycloak/) is its sign-in: a client registers, signs in, calls a tool, refreshes
// its token and calls again, and a refresh fails once the session at Keycloak ended.
// With no route to aula's host, the CLI of this checkout checks a project whose
// aula.json has the app as its `cloud`, and downloads its hosted files from the app. Then real
// `git` pushes a project of two videos of the fixtures (npm ci gets the packed aula and CLI
// from the fake npm registry) to branches with the clone command of `remote`, whose token is in an Authorization
// header and not in the URL. Each push is built: the test plays a link of a video of a draft
// of the tool `draft`, sees the errors of a broken commit and of a voice of another language, the card of `show` in a host of MCP Apps
// (../mcp-host.ts), and Publish of the web app (no MCP tool publishes): each
// publish adds one commit to main, a version whose message parses (ADR 31), with the version before
// it and the head of the draft as its parents. Git only grows: the guard refuses a force push,
// a deletion, a push of more than one ref, a push to a taken draft branch and a second draft with one commit. A second project of one video, "onboarding", is
// built and published too. The web app signs in at Keycloak, creates a project, lists the
// published videos of each project, plays a video in a frame, shows a draft (a commit's builds,
// its build, its code diff, the links of its video and of the video of main), retries a build, publishes a
// draft (the History tab lists the version), closes a draft and archives a project. The test
// keeps to the flow of the app: the tests of the crates check the parts (the access to a site, the
// diff of two snapshots, the limit messages), the Storybook the pages,
// and the player tests the playback. Only in Chromium: the other browsers play the same player in
// player-package.spec.ts.

/** The source of aula's mark: the favicon of the app. */
const MARK = readFileSync(new URL(import.meta.resolve("aula-ui/mark.svg")), "utf8");

/** The folder of the files of aula's CDN on aula's host. */
const CDN_FOLDER = "aula-cdn/";

/** The voice of the test projects, which the speech server speaks. */
const VOICE = { id: "kokoro/daniel", name: "Daniel" } as const;

/** The voice of aula, which speaks with no speech server. */
const GEORGE = { id: "aula/george", name: "George" } as const;

/** The name of a sound, of the times or of a scene of a video. */
const NAME = expect.stringMatching(/^[0-9a-f]{64}$/);

/** What the start of the player says of the video two-columns with the one prebuilt voice `voice`. */
const playerBy = (voice: string) => ({
  localId: "two-columns",
  title: "Two Columns",
  language: "en",
  narrator: voice,
  voices: [expect.objectContaining({ id: voice })],
  thumbnail: { scene: { name: NAME, bytes: expect.any(Number) }, pictures: expect.any(Array) },
  times: { [voice]: NAME },
});

/** The limits of the install of the long test: the test makes many builds and MCP calls. The step
 * of the limits fills the database up to them, with no restart of the server. */
const HIGH_LIMITS = {
  buildsPerPersonPerHour: 1000,
  // Together 14 GB: the server of the tests has 16 GB, and it must have all the memory of its builds.
  buildsAtOnce: 7,
  maxMemoryGigabytes: 2,
  gitTokensPerPersonPerHour: 1000,
  mcpToolCallsPerPersonPerHour: 1_000_000,
  speechCallsPerPersonPerHour: 3000,
  speechDollarsPerPersonPerHour: 4,
  speechDollarsPerPersonPerDay: 10,
  speechDollarsPerPersonPerWeek: 30,
  speechRequestsAtOnce: 16,
  downloadDays: 7,
  maxProjectMediaMegabytes: 500,
  maxFileMegabytes: 50,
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

/** A request of an action of the web app (`/acme/actions/…` of `cloudApp`), with the origin, the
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

/** The select of the role of a person, on the page **People**. */
const roleOf = (at: Page, email: string) => at.getByRole("combobox", { name: `Role of ${email}` });

/** The button of the page of a draft: it names the revision. */
const PUBLISH = /^Publish revision \d+$/;

/** The "…" buttons of the issues and of the comments. */
const MORE_ABOUT_ISSUE = /^More about the issue of /;
const MORE_ABOUT_COMMENT = /^More about the comment of /;

/** The button of the page of a draft, in two more languages. */
const PUBLISH_IN = { "pt-BR": /^Publicar revisão \d+$/, es: /^Publicar revisión \d+$/ } as const;

/** Publishes the draft of the page `draft` as a person with the web app in `language` does: they watch its video `video` of a project in
 * English, whose player and captions stay in English, press the button, and read `says`. Then the web app is in English again. */
async function publishesIn(
  language: keyof typeof PUBLISH_IN,
  { page, session, draft, video, says }: { page: Page; session: string; draft: string; video: string; says: string },
): Promise<void> {
  const reads = async (next: string) => {
    expect((await actionAs(session, "/-/settings/actions/language", "POST", { language: next })).status).toBe(303);
  };
  await reads(language);
  await page.goto(video);
  await expect(page.locator("html")).toHaveAttribute("lang", language);
  await plays(page);
  await expect(page.frameLocator("iframe").locator("main .caption-text")).toHaveText(/\b(a|bank|the)\b/iu, {
    timeout: 60_000,
  });
  await page.goto(draft);
  await page.getByRole("button", { name: PUBLISH_IN[language] }).click();
  await expect(page.getByText(says)).toBeVisible({ timeout: 240_000 });
  await reads("en");
  await page.reload();
}

/** Publishes a draft as the button **Publish** of its page does, with the session cookie `session`.
 * Gives why the page refused it, or null. */
async function publishAs(
  session: string,
  draft: { address: string; branch: string; commit: string },
): Promise<unknown> {
  const answer = await actionAs(session, "/acme/actions/draft/publish", "POST", {
    ...draft,
    back: `/acme/projects/${draft.address}/drafts/${draft.branch}`,
  });
  if (answer.status === 303) return null;
  expect(answer.status).toBe(200);
  return Reflect.get(Object(pageData(await answer.text()).props), "refused");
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

/** A file of the app, as the nested frame of the card reads it: from an opaque origin,
 * with no cookie. It must be 200 with CORS `*` and set no cookie. */
async function openFile(url: string): Promise<Response> {
  const answer = await fetch(url, { headers: { Origin: "null" } });
  expect(answer.status, url).toBe(200);
  expect(answer.headers.get("access-control-allow-origin"), url).toBe("*");
  expect(answer.headers.get("cross-origin-resource-policy"), url).toBe("cross-origin");
  expect(answer.headers.get("set-cookie"), url).toBeNull();
  return answer;
}

/** Whether `request` is for a sound of a video: the player asks for a part of it, and for no other file in parts. */
const isSound = (request: Request): boolean =>
  /\/two-columns\/[0-9a-f]{64}$/.test(request.url()) && request.headers()["range"] != null;

/** The start of the player in the page of a video, from its HTML. */
function startOf(html: string): Start {
  const json = /<script id="aula-start" type="application\/json">(.*?)<\/script>/s.exec(html)?.[1];
  if (json == null) throw new Error(`the page has no start of the player: ${html.slice(0, 200)}`);
  return JSON.parse(json);
}

/** Checks the pages of the views and each file of the video at `page`, read with `init`. The name of a file is the hash of its
 * content, and a browser keeps it (ADR 44). The server writes the pages: no cache keeps them. */
async function servedNames(page: string, init: RequestInit): Promise<void> {
  const caches = new Map<string, string | null | undefined>();
  const read = async (url: string): Promise<Buffer> => {
    const answer = await fetch(url, init);
    expect(answer.status, url).toBe(200);
    caches.set(url, answer.headers.get("cache-control"));
    return Buffer.from(await answer.arrayBuffer());
  };
  for (const view of VIEWS) {
    await read(`${page}${view.path}`);
    expect(caches.get(`${page}${view.path}`)).toBe("private, no-store");
  }
  const { files, player } = startOf((await read(page)).toString("utf8"));
  const names = Object.values(player.times);
  const { chapters }: VideoTimes = JSON.parse((await read(`${files}${names[0] ?? ""}`)).toString("utf8"));
  const scenes = [player.thumbnail, ...chapters.map(({ scene }) => scene)];
  for (const { scene, pictures } of scenes) names.push(scene.name, ...pictures.map(({ name }) => name));
  for (const { sound } of chapters) if (sound.kind === "saved") names.push(sound.file);
  expect(names.length).toBeGreaterThan(3);
  for (const name of names) {
    expect(
      createHash("sha256")
        .update(await read(`${files}${name}`))
        .digest("hex"),
    ).toBe(name);
    expect(caches.get(`${files}${name}`)).toBe("private, max-age=31536000, immutable");
  }
}

/** Makes the last yes of Keycloak one hour older for each sign-in: the server asks it again. */
const OLD_YES = "UPDATE sign_ins SET confirmed_at = confirmed_at - interval '1 hour'";

/** A token of `claims`, signed as the app signs one (crates/aula-cloud-bff/src/grants.rs). */
function signedToken(claims: object): string {
  const payload = Buffer.from(JSON.stringify(claims)).toString("base64url");
  return `${payload}.${createHmac("sha256", TOKEN_SIGNING_SECRET).update(payload).digest("base64url")}`;
}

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

/** The URL of the frame of the video at `link`, with the signed-in `session`, and the start of its player. */
async function videoPage(link: string, session: string): Promise<{ frame: string; start: Start }> {
  const frame = await frameUrlOf(link, session);
  const page = await fetch(frame, { headers: { Cookie: `aula-session=${session}` } });
  return { frame, start: startOf(await page.text()) };
}

/** The title of the video at `link` in its player, with the signed-in `session`. */
const title = async (link: string, session: string): Promise<string> =>
  (await videoPage(link, session)).start.player.title;

/** The files of the repository in git, in the work tree of a clone. */
const CHAPTER = "two-columns/a-bank-in-two-columns.ts";

/** Code of a video that posts a call of the tool retry, which would make a new build of the ended
 * run `run`, to `parent`, `parent.parent` and `top`. */
const intruder = (
  run: number,
) => `const intruder: Record<string, { postMessage?: (message: unknown, origin: string) => void; parent?: { postMessage?: (message: unknown, origin: string) => void } } | undefined> = Object(globalThis);
const retryCall = { jsonrpc: "2.0", id: 404, method: "tools/call", params: { name: "retry", arguments: { run: ${String(run)} } } };
for (const target of [intruder["parent"], intruder["parent"]?.parent, intruder["top"]]) target?.postMessage?.(retryCall, "*");
`;

/** A theme module whose rule `test-pace` gives `count` warnings for each chapter after the intro. */
const warningTheme = (count: number) => `const pace = {
  summary: "A test rule.",
  options: {},
  create: () => ({
    chapter: (chapter: { number: number }, report: (finding: { message: string; hint: string }) => void) => {
      if (chapter.number === 0) return;
      for (let part = 1; part <= ${String(count)}; part++)
        report({ message: \`part \${String(part)} is slow\`, hint: "say it in fewer words" });
    },
  }),
};
export default { narration: { narrator: "${VOICE.id}" }, rules: { "test-pace": pace } };
`;

/** The aula version of the URL of `watch`'s lite page (`/aula-npm/<version>/lite-<hash>.html`). */
const playerAulaOf = (player: string): string =>
  new RegExp(`^${APP}/aula-npm/(\\d+\\.\\d+\\.\\d+)/lite-[0-9a-f]{8}\\.html$`).exec(player)?.[1] ?? "";

/** Writes the package-lock.json of the package.json in `project`, from the npm registry `registry`. */
const writeLock = (project: string, registry: string) =>
  // Not `run`: the fake registry answers from this process.
  promisify(execFile)("npm", ["install", "--package-lock-only", "--no-audit", "--no-fund", "--registry", registry], {
    cwd: project,
    timeout: 180_000,
  });

/** The `linkId` of the video `video` in the project `name`. */
const linkIdOf = (name: string, video: string): string =>
  createHash("sha256").update(`${name}/${video}`).digest().subarray(0, 16).toString("base64url");

/** The link of the published video `video` of the project `name`. */
const publishedOf = (name: string, video: string): string => `${ORG}/v/${linkIdOf(name, video)}`;

/** The link of the published video `video` of the project "finance". */
const published = (video: string): string => publishedOf("finance", video);

/** The link of a video of the first revision of the draft `name` of the project "finance". */
const preview = (name: string, video: string): string => `${ORG}/projects/finance/revisions/1/videos/${video}/${name}`;

/** The text of the `aula.json` of the project `name`, with the title `heading` and the videos `videos` in one playlist. */
const projectJson = (name: string, heading: string, videos: readonly string[]): string => {
  const { playlists: fixtures }: { playlists: { videos: { localId: string }[] }[] } = JSON.parse(
    readFileSync(join(FIXTURES, "aula.json"), "utf8"),
  );
  const listed = fixtures
    .flatMap((playlist) => playlist.videos)
    .filter(({ localId }) => videos.includes(localId))
    .map((video) => ({ ...video, linkId: linkIdOf(name, video.localId) }));
  const playlists = [{ id: name, title: heading, description: "Two videos.", videos: listed }];
  return `${JSON.stringify({ language: "en", theme: "theme.ts", title: heading, playlists, cloud: APP }, null, 2)}\n`;
};

/** Writes the package.json and the package-lock.json of the project `name` in `project`: its aula and CLI are those of this
 * checkout, from the npm registry of `cloud` (their integrity in the lock file pins them). */
async function writePackage(project: string, cloud: Cloud, name: string): Promise<void> {
  const manifest = {
    name,
    private: true,
    type: "module",
    dependencies: {
      "@beff/aula": VERSION,
      "@beff/aula-cli": VERSION,
    },
  };
  await writeFile(join(project, "package.json"), JSON.stringify(manifest, null, 2) + "\n");
  await writeFile(join(project, ".gitignore"), "node_modules/\n");
  await writeLock(project, cloud.npm.url);
}

/** A project `name` in `folder` with the title `heading`, which lists `videos` (of the fixtures two-columns and
 * two-columns-short) and has the voice `VOICE`: what Claude pushes. Gives its folder. */
async function testProject(
  folder: string,
  cloud: Cloud,
  name: string,
  heading: string,
  videos: readonly string[],
): Promise<string> {
  const project = join(folder, `${name}-project`);
  for (const video of ["two-columns", "two-columns-short"]) {
    await copiedFixture(video, join(project, video), join(project, "shared/example-kit"));
  }
  await writeFile(join(project, "aula.json"), projectJson(name, heading, videos));
  await writeFile(
    join(project, "theme.ts"),
    `const theme = {narration:{narrator:"${VOICE.id}"}};\nexport default theme;\n`,
  );
  await writePackage(project, cloud, name);
  // A file of 2 MiB that does not compress: a push over 1 MiB.
  await writeFile(join(project, "recording.bin"), randomBytes(2 * 1024 * 1024));
  return project;
}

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
  const weights = ENGLISH_WEIGHTS;
  const weightsName = basename(weights.key);
  await step("the install starts with no hosted file", async () => {
    expect(local.hasObject(`cdn/${weights.key}`)).toBe(false);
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
  const { aula: aulaTgz, cli: cliTgz, programs } = await packages;
  await cloud.npm.publish(aulaTgz);
  const cliManifest = await cloud.npm.publish(cliTgz);
  for (const program of programs) await cloud.npm.publish(program);
  const source = await testProject(temp.path, cloud, "finance", "Finance", ["two-columns", "two-columns-short"]);
  const onboardingSource = await testProject(temp.path, cloud, "onboarding", "Onboarding", ["two-columns-short"]);
  const short = join(onboardingSource, "aula.json");
  await writeFile(short, (await readFile(short, "utf8")).replace("Two Columns Short", "Your First Week"));

  const keycloakServer = await cloud.issuer;
  // Keycloak's own start time, for the log of CI.
  console.log(/Keycloak .* started in [\d.]+s/.exec(keycloakServer.output)?.[0]);
  await devStart;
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
      ["retry", { run: 1 }],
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
    // Some clients show only the start of the instructions.
    const start = instructions.slice(0, 2000);
    for (const name of ["voices", "remote", "draft", "show"]) expect(start).toContain(`. ${name}`);
    for (const phrase of ["Only a person publishes", "Never give a write token", `"cloud": "${APP}"`]) {
      expect(start).toContain(phrase);
    }
    const tools: unknown = Reflect.get(await rpc(bearer, "tools/list", {}), "tools");
    const names: string[] = Array.isArray(tools) ? tools.map((one) => String(Reflect.get(Object(one), "name"))) : [];
    expect(names).not.toContain("upload");
    expect(names).not.toContain("publish");
    expect(names).toContain("voices");
    expect(names).not.toContain("narrators");
    for (const name of names) expect(name).not.toMatch(/approve|verdict/i);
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
  /** What the tool `draft` says of a draft: its commit, its build, then its links or its errors. */
  const draftOf = async (project: string, name: string): Promise<string> =>
    (await tool(bearer, "draft", { address: `acme/${project}`, branch: name })).text;
  const BUILDING = "\n  building: ";
  /** The second project, of one video, and the commit of its branch. */
  const onboarding = join(temp.path, "onboarding");
  let firstWeek = "";
  /** The ids of the two projects: only the database and the files have them. */
  let financeId = "";
  let onboardingId = "";
  const idOf = async (address: string): Promise<string> => {
    const rows = await local.rows(`SELECT project FROM project_addresses WHERE address = '${address}'`);
    return String(rows[0]?.["project"]);
  };
  /** The numbers of the runs of the build of a commit, in their order. */
  const runsOf = async (project: string, commit: string): Promise<readonly number[]> => {
    const rows = await local.rows(
      `SELECT runs.id FROM runs JOIN tasks ON tasks.id = task WHERE key = '${project}@${commit}' ORDER BY runs.id`,
    );
    return rows.map((row) => Number(row["id"]));
  };
  /** The number of the run `n` of the build of a commit. */
  const runOf = async (project: string, commit: string, n: number): Promise<number> =>
    Number((await runsOf(project, commit))[n - 1]);
  /** The path of the page of the run `n` of the build of a commit of `finance`. */
  const runPageOf = async (commit: string, n: number): Promise<string> =>
    `/acme/projects/finance/runs/${String(await runOf(financeId, commit, n))}`;
  /** What the tool `draft` says of the build of a commit: its number, and that of its run `n`. */
  const numbersOf = async (project: string, commit: string, n: number): Promise<string> => {
    const [task] = await local.rows(`SELECT id FROM tasks WHERE key = '${project}@${commit}'`);
    return `(build ${String(task?.["id"])}, run ${String(await runOf(project, commit, n))})`;
  };
  /** Pushes `count` commits of the new draft `name`, whose builds wait for the word plugh of the voices, and waits until all run.
   * Its disposal stops the runs and closes the draft. */
  const heldBuilds = async (name: string, count: number) => {
    await branch(name, base, () => edit(CHAPTER, "say`it owes deposits.`", "say`it owes plugh deposits.`"));
    for (let i = 1; i < count; i++) {
      gitOk(work, "commit", "--allow-empty", "-m", `${name} ${String(i)}`);
      gitOk(work, "push", "origin", name);
    }
    const commit = gitOk(work, "rev-parse", "HEAD");
    delete commits[name];
    const active = async () =>
      local.rows(
        `SELECT runs.id, state FROM runs JOIN tasks ON tasks.id = runs.task JOIN builds USING (task)
         JOIN revisions ON revisions.project = tasks.project AND revisions."commit" = builds."commit"
         WHERE revisions.branch = '${name}' AND state IN ('queued', 'running')`,
      );
    await expect
      .poll(async () => (await active()).filter(({ state }) => state === "running").length, { timeout: 10_000 })
      .toBe(count);
    /** Stops the runs, as the button Stop. */
    const stop = async () => {
      for (const { id } of await active()) {
        const back = `/acme/projects/finance/runs/${String(id)}`;
        expect((await actionAs(session, "/acme/actions/run/stop", "POST", { run: id, back })).status).toBe(303);
      }
    };
    return {
      stop,
      [Symbol.asyncDispose]: async () => {
        await stop();
        const draft = { address: "finance", branch: name, commit, back: "/acme/projects/finance/drafts" };
        expect((await actionAs(session, "/acme/actions/draft/close", "POST", draft)).status).toBe(303);
        await local.run("DELETE FROM activity WHERE action ->> 'kind' = 'runStopped'");
      },
    };
  };
  const personId = async (email: string): Promise<string> =>
    String((await local.rows(`SELECT id FROM people WHERE email = '${email}'`))[0]?.["id"]);

  await step(
    "with no project, the home page has the steps to connect an agent, and New project asks for a name",
    async () => {
      const first = await clientBrowser.newPage();
      await first.goto(ORG);
      await expect(first.getByRole("heading", { level: 1, name: "Projects", exact: true })).toBeVisible();
      await expect(first.getByText(`${APP}/mcp`, { exact: true })).toBeVisible();
      await first.getByRole("button", { name: "New project", exact: true }).click();
      const dialog = first.getByRole("dialog", { name: "New project" });
      const name = dialog.getByRole("textbox", { name: "Name", exact: true });
      await expect(name).toBeFocused();
      await expect(dialog.getByText(`${new URL(APP).host}/acme/projects/`)).toBeVisible();
      // The server refuses the empty name: its message is at the field, and no other message shows.
      await name.press("Enter");
      await expect(name).toHaveAccessibleDescription("Type a name.");
      await expect(name).toBeFocused();
      await expect(dialog.getByRole("textbox")).toHaveCount(1);
      await first.keyboard.press("Escape");
      await expect(dialog).toBeHidden();
      await first.getByRole("tab", { name: "Activity", exact: true }).click();
      await first.waitForURL(`${ORG}/activity`);
      await expect(first.getByText("You have no activity yet", { exact: true })).toBeVisible();
      await first.close();
    },
  );

  await step(
    "remote makes a project; a branch push goes through, also one over 1 MiB, and the tool draft shows it at once",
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
      // The project with recording.bin (2 MiB): over 1 MiB, git sends a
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
        expect.stringMatching(
          /^remote: build \d+, run \d+\. For the videos or the errors, call draft with acme\/finance and maria\/two-columns\.$/,
        ),
        "remote: Draft page, for the person to review when the build passed:",
        `remote:   ${ORG}/projects/finance/drafts/maria/two-columns`,
      ]);
      // The server puts the build in the queue when git accepts the push: the tool draft shows it before its
      // build ends.
      expect(await draftOf("finance", "maria/two-columns")).toMatch(
        /^two columns \(maria\/two-columns\) in acme\/finance: revision 1 @[0-9a-f]{40}, pushed by alice@example\.com\n {2}building: [a-zA-Z: ]+, (\d+ min )?\d+ s \(build \d+, run \d+\)\. Call draft again after 15 seconds\n {2}draft page: \S+$/,
      );
    },
  );

  await step(
    "an expired or wrong token, or two tokens, says how to fix it, and a push and fetch after the refresh work",
    async () => {
      const message = `fatal: remote error: the aula-cloud token of this clone expired or is not for this address. Call the tool remote of aula-cloud with the address "acme/finance", then run: git config http.${ORG}/git/.extraHeader "Authorization: Bearer <the new token>"`;
      const fresh = await remoteGit(bearer, "finance");
      // Change one character of the token itself: the server refuses it with 401, as an expired token.
      const query = fresh.token.indexOf("?");
      const end = query < 0 ? fresh.token.length : query;
      expect(end).toBeGreaterThan(0);
      const wrong = `${fresh.token.slice(0, end - 1)}${fresh.token.charAt(end - 1) === "0" ? "1" : "0"}${fresh.token.slice(end)}`;
      expect(wrong).not.toBe(fresh.token);
      gitOk(work, "config", `http.${ORG}/git/.extraHeader`, `Authorization: Bearer ${wrong}`);
      const pushed = git(work, "push", "origin", "HEAD:refs/heads/wrong-token");
      expect(pushed.status).not.toBe(0);
      expect(pushed.output).toContain(message);
      const fetched = git(work, "fetch", "origin");
      expect(fetched.status).not.toBe(0);
      expect(fetched.output).toContain(message);
      // The token of another project.
      const onboardingToken = (await remoteGit(bearer, "onboarding")).token;
      gitOk(work, "config", `http.${ORG}/git/.extraHeader`, `Authorization: Bearer ${onboardingToken}`);
      expect(git(work, "push", "origin", "HEAD:refs/heads/wrong-token").output).toContain(message);
      const remote = await remoteGit(bearer, "finance");
      gitOk(work, "config", `http.${ORG}/git/.extraHeader`, `Authorization: Bearer ${remote.token}`);
      gitOk(work, "push", "origin", "maria/two-columns");
      gitOk(work, "fetch", "origin");
      expect(gitOk(work, "ls-remote", "origin", "refs/heads/wrong-token")).toBe("");
      // A -c with a second token, in a clone that keeps one: git sends two Authorization headers.
      const twice = git(
        work,
        "-c",
        `http.${ORG}/git/.extraHeader=Authorization: Bearer ${fresh.token}`,
        "push",
        "origin",
        "HEAD:refs/heads/two-tokens",
      );
      expect(twice.status).not.toBe(0);
      expect(twice.output).toContain(
        `fatal: remote error: this request has two Authorization headers. A clone keeps one token: call the tool remote of aula-cloud with the address "acme/finance", then run: git config http.${ORG}/git/.extraHeader "Authorization: Bearer <the new token>" (it replaces the old one), and do not also pass -c`,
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
            const now = await draftOf("finance", "maria/two-columns");
            return now.includes(BUILDING) ? "" : now;
          },
          { timeout: 300_000, intervals: [2000] },
        )
        .toContain(preview("maria/two-columns", "two-columns"));
      // The build made new cues.
      expect(cloud.speechCalls.length).toBeGreaterThan(0);
      firstHosted = [...cloud.host.requests];
      expect(new Set(firstHosted).size, firstHosted.join("\n")).toBe(firstHosted.length);
      expect(firstHosted).toContain(`/${CDN_FOLDER}${weights.key}`);
      for (const path of firstHosted)
        expect(local.hasObject(`cdn/${path.slice(1 + CDN_FOLDER.length)}`), path).toBe(true);
      // The player of this aula is stored.
      expect(local.hasObject(`player/${VERSION}.json`)).toBe(true);
    },
  );

  await step("each push starts a build", async () => {
    // A second project, of one video: its build runs with those of finance. Its folder has the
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
    await branch("bob/columns", base, () => edit("aula.json", '"Two Columns"', '"Two Columns by Bob"'));
    // Carol's chapter also has code that asks every window above it to retry a build: the card of show
    // plays it, and the host gets no such call. Her video has music: its build mixes the stems,
    // which it gets from the app. The track and the seed of a video of the pages fixtures pick its stems, which the
    // asset cache has (build-sites.ts).
    const runOfBase = await runOf(financeId, base, 1);
    await branch("carol/columns", base, async () => {
      const music = '"music": { "seed": "a-second-music-video" }, "theme": "two-columns/theme.ts"';
      await edit(
        "aula.json",
        '"Two Columns",\n          "music": false',
        `"Two Columns by Carol",\n          ${music}`,
      );
      await writeFile(join(work, "two-columns/theme.ts"), 'export default { music: { track: "major-125" } };\n');
      await edit(CHAPTER, "export default AulaChapter(", `${intruder(runOfBase)}export default AulaChapter(`);
    });
    // The other video of the project has more than two pages of warnings on the page of the build.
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
    // The installed aula has another version: one with no program, one whose program has other bytes, or one
    // that is not a version.
    await cloud.npm.publish(programs[0] ?? "", BAD_PROGRAM, "other bytes");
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
    // A project that names no voice: its narrator is the voice of aula.
    await branch("george", base, () => writeFile(join(work, "theme.ts"), "export default {};\n"));
    await branch("two-voices", base, () =>
      edit("theme.ts", `"${VOICE.id}"`, `"${VOICE.id}",prebuiltVoices:["${VOICE.id}","${GEORGE.id}"]`),
    );
    await branch("other-language", base, () =>
      edit("theme.ts", `narrator:"${VOICE.id}"`, 'prebuiltVoices:["aula/george","aula/dora-pt"]'),
    );
    // The voices of the tests fail a text with the word xyzzy.
    await branch("mute", base, () => edit(CHAPTER, "say`it owes deposits.`", "say`it owes xyzzy deposits.`"));
    // A project with no aula, whose package.json has a script of npm.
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
      .poll(async () => (await pageDataOf(`${ORG}/runs`, session)).props, { timeout: 180_000, intervals: [1000] })
      .toMatchObject({
        queue: {
          running: expect.any(Number),
          runs: expect.arrayContaining([expect.objectContaining({ kind: "shown" })]),
        },
      });
  });
  await step(
    "each push is built: the tool draft gives its step while it runs, then its links or its errors",
    async () => {
      const names = [
        ...Object.keys(commits).map((name) => ["finance", name] as const),
        ["onboarding", "first-week"] as const,
      ];
      const building: string[] = [];
      await expect
        .poll(
          async () => {
            const lines = await Promise.all(names.map(([project, name]) => draftOf(project, name)));
            const now = lines.filter((line) => line.includes(BUILDING));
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
        expect(line.split("\n")[1]).toMatch(
          /^ {2}building: [a-zA-Z: ]+(, \d+\/\d+ cues)?, (\d+ min )?\d+ s \(build \d+, run \d+\)\. Call draft again after 15 seconds$/,
        );
      // After the build, the time of each step, from the push to the store of the site.
      const times =
        "queue (\\d+ min )?\\d+ s · git checkout (\\d+ min )?\\d+ s · npm ci (\\d+ min )?\\d+ s · aula program (\\d+ min )?\\d+ s · build (\\d+ min )?\\d+ s · store (\\d+ min )?\\d+ s \\(total (\\d+ min )?\\d+ s\\)";
      const passed = (numbers: string) =>
        expect.stringMatching(new RegExp(`^ {2}passed ${numbers.replace(/[()]/g, "\\$&")}: ${times}$`));
      for (const [name, draftName, heading] of [
        ["maria/two-columns", "two columns", "Two Columns"],
        ["bob/columns", "bob/columns", "Two Columns by Bob"],
        ["carol/columns", "carol/columns", "Two Columns by Carol"],
      ] as const) {
        const commit = commits[name] ?? "";
        expect((await draftOf("finance", name)).split("\n")).toEqual([
          `${draftName} (${name}) in acme/finance: revision 1 @${commit}, pushed by alice@example.com`,
          passed(await numbersOf(financeId, commit, 1)),
          "  the first version: 2 videos added.",
          `    added two-columns "${heading}": ${preview(name, "two-columns")}`,
          `    added two-columns-short "Two Columns Short": ${preview(name, "two-columns-short")}`,
          `  draft page: ${ORG}/projects/finance/drafts/${name}`,
        ]);
      }
      const week = await draftOf("onboarding", "first-week");
      expect(week.split("\n").slice(0, 2)).toEqual([
        `your first week (first-week) in acme/onboarding: revision 1 @${firstWeek}, pushed by alice@example.com`,
        passed(await numbersOf(onboardingId, firstWeek, 1)),
      ]);
      expect(week).toContain(`: ${ORG}/projects/onboarding/revisions/1/videos/two-columns-short/first-week\n`);
      const broken = await draftOf("finance", "broken");
      expect(broken).toMatch(/\n {2}failed \(build \d+, run \d+\) at build[:\n]/);
      expect(broken).toContain("a broken chapter");
      expect(broken).not.toContain("/videos/");
      const brokenRun = String(await runOf(financeId, commits["broken"] ?? "", 1));
      expect(broken).toContain(`
  21 warnings: call warnings with run ${brokenRun}, correct those that are right in the same push as the errors
  draft page: ${ORG}/projects/finance/drafts/broken`);
      // A build that passed with warnings has the number of the warnings, and then its links.
      const warned = await draftOf("finance", "warned");
      expect(warned).toContain(preview("warned", "two-columns-short"));
      const run = await runOf(financeId, commits["warned"] ?? "", 1);
      expect(warned).toContain(`)
  2 warnings: call warnings with run ${String(run)}, correct those that are right, and push again
  the first version: 2 videos added.`);
      const slow = {
        chapterNumber: 1,
        message: "part 1 is slow",
        fix: "say it in fewer words",
        rule: "test-pace",
        file: expect.stringMatching(/\.ts$/),
        line: expect.any(Number),
      };
      expect(JSON.parse((await tool(bearer, "warnings", { run })).text)).toEqual({
        run,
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
      expect(await draftOf("finance", "other-language")).toMatch(
        /theme\.narration\.prebuiltVoices: "aula\/dora-pt" speaks pt-BR, and the project is in en\s+fix: give a voice that speaks en: aula\/george/,
      );
      const mute = await draftOf("finance", "mute");
      expect(mute).toMatch(/\) at build[:\n]/);
      expect(mute).toMatch(
        /the speech server refuses the sentence "[^"]*it owes xyzzy deposits\.": a word that the test refuses/,
      );
      expect(mute).not.toContain("/videos/");
      // A build of the same cues again asks the speech server for none.
      const spoken = cloud.speechCalls;
      expect(spoken.some(({ text }) => text.includes("it owes deposits."))).toBe(true);
      expect([...new Set(spoken.map((call) => call.voice))]).toEqual([VOICE.id]);
      // A voice of another language than that of the project stops the build before the speech.
      const portuguese = await draftOf("finance", "portuguese");
      expect(portuguese).toMatch(/"kokoro\/daniel" speaks en-\w+, and the project is in pt-BR/);
      expect(portuguese).toMatch(/\) at build[:\n]/);
      const noVersion = await draftOf("finance", "no-version");
      const program = `${cloud.npm.url}/@beff/aula-cli-linux-x64`;
      expect(noVersion).toContain(`aula 99.0.0 has no program: ${program}/99.0.0 gave 404`);
      expect(noVersion).not.toContain("/videos/");
      const badProgram = await draftOf("finance", "bad-program");
      expect(badProgram).toContain(
        `aula ${BAD_PROGRAM} has no program: ${program}/-/aula-cli-linux-x64-${BAD_PROGRAM}.tgz does not have the integrity of @beff/aula-cli-linux-x64@${BAD_PROGRAM}`,
      );
      expect(badProgram).not.toContain("/videos/");
      expect(local.hasObject("player/99.0.0.json")).toBe(false);
      const badVersion = await draftOf("finance", "bad-version");
      expect(badVersion).toContain("the version of the installed @beff/aula-cli is not x.y.z");
      expect(badVersion).toMatch(/\) at npm ci[:\n]/);
      expect(cloud.npm.requests.filter((one) => one.includes(".."))).toEqual([]);
      // Each file of the player is that of the program.
      const player = join(temp.path, "player");
      expect(spawnSync(AULA, ["player", player], { encoding: "utf8" })).toMatchObject({ status: 0, stderr: "" });
      const { files }: { files: string[] } = JSON.parse(await readFile(join(player, "player.json"), "utf8"));
      for (const path of files) {
        const answer = await fetch(`${APP}/aula-npm/${VERSION}/${path}`);
        expect(answer.status, path).toBe(200);
        const same = Buffer.from(await answer.arrayBuffer()).equals(await readFile(join(player, path)));
        expect(same, path).toBe(true);
      }
      // The other builds got no hosted file of the first build from aula's host.
      for (const path of firstHosted) expect(asked(path), path).toBe(1);
    },
  );

  await step("the list of the runs has the passed and failed states, and a failed run names its step", async () => {
    const html = await writerHtml(session, "/acme/runs");
    expect(html).toContain('"state":"passed"');
    expect(html).toContain('"state":"failed"');
    expect(html).toContain('"step":"build"');
  });

  await step(
    "with no route to aula's host, a project whose cloud is the app checks with the hosted files of the app",
    async () => {
      // A project of two-columns whose aula.json names the app as its cloud, with the packages of the
      // fixtures, and an empty asset cache: the CLI must download the voice weights.
      const root = join(temp.path, "cloud-root");
      await copiedFixture("two-columns", join(root, "two-columns"), join(root, "shared/example-kit"));
      await symlink(join(FIXTURES, "node_modules"), join(root, "node_modules"));
      await writeFile(
        join(root, "package.json"),
        JSON.stringify({ name: "cloud-root", private: true, type: "module" }),
      );
      await writeFile(join(root, "aula.json"), projectJson("cloud-root", "Columns", ["two-columns"]));
      await writeFile(
        join(root, "theme.ts"),
        `const theme = {narration:{narrator:"${VOICE.id}"}};\nexport default theme;\n`,
      );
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
      expect(existsSync(join(cache, "cdn", weights.sha256, weightsName))).toBe(true);
      // `aula check` of the commit "warned" on a computer gives the warnings of its build.
      const warned = join(temp.path, "warned-root");
      gitOk(work, "worktree", "add", "--detach", warned, commits["warned"] ?? "");
      await symlink(join(FIXTURES, "node_modules"), join(warned, "node_modules"));
      const check = spawnSync(AULA, ["check", "--json"], { cwd: warned, env, encoding: "utf8", timeout: 300_000 });
      gitOk(work, "worktree", "remove", "--force", warned);
      const messages = [...check.stdout.matchAll(/"message": "([^"]*)"/g)].map(([, message]) => message);
      expect(messages, check.stdout + check.stderr).toEqual(["part 1 is slow", "part 1 is slow"]);
    },
  );

  await step("a project with no aula fails, and no script of npm runs", async () => {
    // crates/aula-cloud-git-build/tests/build.rs checks what the code of a video reaches.
    const noCli = await draftOf("finance", "no-cli");
    expect(noCli).toContain("the project has no @beff/aula-cli: add it to package.json");
    expect(noCli).not.toContain(NPM_SCRIPT);
  });

  await step("the web app signs in at Keycloak", async () => {
    const link = `${ORG}/projects/finance/tree/${commits["maria/two-columns"] ?? ""}`;
    await page.goto(link);
    await page.waitForURL((url) => url.href.startsWith(`${ISSUER}/protocol/openid-connect/auth`));
    await page.locator("#username").fill("alice");
    await page.locator("#password").fill("alice");
    await page.locator("#kc-login").click();
    await page.waitForURL(link);
    await page.goto(ORG);
    await expect(page.getByRole("button", { name: "alice@example.com" })).toBeVisible();
  });

  await step("the link of a video of a draft stays on the app and plays in its frame", async () => {
    const single = await frameUrlOf(
      `${ORG}/projects/onboarding/revisions/1/videos/two-columns-short/first-week`,
      session,
    );
    expect(new URL(single).pathname).toMatch(/^\/acme\/s\/[^/]+\/two-columns-short\/$/);
    const noVideo = await fetch(`${ORG}/projects/onboarding/revisions/1/videos/none/first-week`, {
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
    const soundRequest = page.waitForRequest((request) => isSound(request), { timeout: 120_000 });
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
    await page.goto(link);
    expect(page.url()).toBe(link);
    const bar = page.locator(".aula-top-bar");
    await expect(bar).toBeVisible();
    await expect(bar.getByRole("link", { name: "Project finance", exact: true })).toHaveAttribute(
      "href",
      "/acme/projects/finance",
    );
    await expect(bar.getByRole("link", { name: "Review and publish", exact: true })).toHaveAttribute(
      "href",
      "/acme/projects/finance/drafts/maria/two-columns",
    );
    const frame = await page.locator("iframe").getAttribute("src");
    if (frame == null) throw new Error("the video page has no frame");
    expect(frame).toMatch(new RegExp(`^${ORG}/s/[0-9a-f]+/two-columns/$`));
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
    expect(pageRequests.filter((url) => url.endsWith(`/${weightsName}`))).toEqual([]);
    // The video plays with no request to aula's host.
    expect(cloud.host.requests.length).toBe(hostRequests);
    // The built site serves a Range request of a file and a 404 for a missing path.
    const id = /\/s\/([0-9a-f]+)\//.exec(frame)?.[1] ?? "";
    expect(id).not.toBe("");
    site = id;
    const videoUrl = `${ORG}/s/${id}/two-columns/`;
    const headers = { Cookie: `aula-session=${session}` };
    // The page has the start of the player: no other request says what the video is.
    const start = startOf(await (await fetch(videoUrl, { headers })).text());
    expect(start).toEqual({ app: APP, files: videoUrl, player: playerBy(VOICE.id), language: "en" });
    const path = `${videoUrl}${start.player.times[VOICE.id] ?? ""}`;
    const ranged = await fetch(path, { headers: { ...headers, Range: "bytes=0-99" } });
    expect(ranged.status).toBe(206);
    const full = Buffer.from(await (await fetch(path, { headers })).arrayBuffer());
    expect(ranged.headers.get("content-range")).toBe(`bytes 0-99/${String(full.length)}`);
    expect(Buffer.from(await ranged.arrayBuffer()).equals(full.subarray(0, 100))).toBe(true);
    // A file is only at the URL of its video, and only the videos have a page.
    for (const none of [
      "",
      "index.html",
      "not-in-the-site",
      `two-columns/${"0".repeat(64)}`,
      path.slice(videoUrl.length),
      `two-columns-short/${path.slice(videoUrl.length)}`,
    ]) {
      expect((await fetch(`${ORG}/s/${id}/${none}`, { headers })).status, none).toBe(404);
    }
    // The names and the cache headers of the files (ADR 44).
    await servedNames(videoUrl, { headers });
    const etag = (await fetch(path, { headers })).headers.get("etag") ?? "";
    expect((await fetch(path, { headers: { ...headers, "If-None-Match": etag } })).status).toBe(304);
    expect((await fetch(path, { headers: { "If-None-Match": etag } })).status).toBe(403);
    expect((await fetch(videoUrl)).status).toBe(403);
    // One hour later, the page that is open plays, and the web app and the client are signed in.
    await local.run(OLD_YES);
    const opened = page.frames().find((one) => one.url() === videoUrl);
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
    await expect(player).toHaveAttribute("data-working", "false", { timeout: 120_000 });
    await expectNoNarratorRow(frame);
    await frame.locator("main .play").click();
    await expect(frame.locator("main .caption-text")).toHaveText(/\S/u, { timeout: 60_000 });
    await expect(frame.getByRole("alert")).toBeHidden();
    expect(cloud.speechCalls.length).toBe(calls);
  });

  await step("a video in the voice of aula plays its sounds in the full player and in a card", async () => {
    const link = preview("george", "two-columns");
    const { frame: videoUrl, start } = await videoPage(link, session);
    expect(start.player).toEqual(playerBy(GEORGE.id));
    await page.goto(link);
    const full = page.frameLocator("iframe");
    await expect(full.locator("main")).toHaveAttribute("data-working", "false", { timeout: 120_000 });
    // A voice that the browser kept from another video does not speak this one.
    const opened = (): Frame => {
      const player = page.frames().find((one) => one.url() === videoUrl);
      if (player == null) throw new Error("the page has no frame of the video");
      return player;
    };
    const emma = '{"narrator":"kokoro/emma"}';
    await opened().evaluate((value) => {
      localStorage.setItem("aula.narrator", value);
    }, emma);
    await page.reload();
    await expect(full.locator("main")).toHaveAttribute("data-working", "false", { timeout: 120_000 });
    await expectNoNarratorRow(full);
    // The voice stays kept for the videos that have it. The next steps have no kept setting.
    expect(await opened().evaluate(() => localStorage.getItem("aula.narrator"))).toBe(emma);
    await opened().evaluate(() => {
      localStorage.removeItem("aula.narrator");
    });
    await full.locator("main .play").click();
    await expect(full.locator("main .caption-text")).toHaveText(/\S/u, { timeout: 60_000 });
    await using chat = { page: await page.context().newPage(), [Symbol.asyncDispose]: () => chat.page.close() };
    const { view } = await showInHost(chat.page, bearer, [link]);
    const card = view.getByRole("article");
    const lite = card.frameLocator("iframe");
    await expect(lite.locator("main")).toHaveAttribute("data-working", "false", { timeout: 120_000 });
    await lite.locator("main .play").click();
    await expect(lite.locator("main .caption-text")).toHaveText(/\S/u, { timeout: 60_000 });
    await expectNoNarratorRow(lite);
  });

  await step("the dialog has only the prebuilt voices, each one time, and a pick asks for its sounds", async () => {
    const link = preview("two-voices", "two-columns");
    const sounds: string[] = [];
    const ask = (request: Request) => {
      if (isSound(request)) sounds.push(request.url());
    };
    await page.goto(link);
    const full = page.frameLocator("iframe");
    const player = full.locator("main");
    await expect(player).toHaveAttribute("data-working", "false", { timeout: 120_000 });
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
    await expectNarrator(page, GEORGE.name, full);
    await expect(player).toHaveAttribute("data-working", "false", { timeout: 120_000 });
    await player.locator(".play").click();
    await expect(player).toHaveAttribute("data-playback", "playing", { timeout: 120_000 });
    page.off("request", ask);
    // The next steps have no kept setting.
    await openVoices(full);
    await pick("");
    await expectNarrator(page, VOICE.name, full);
    // A change of the narrator does not load the player again.
    await expect(full.locator("html")).toHaveAttribute("data-mark", "the first load");
    // The time of an issue is that of the voice, and a click on it moves the player to that time (ADR 57).
    const data: { props: Pick<VideoProps, "localId" | "paragraphs"> } = JSON.parse(
      (await page.locator('script[data-page="app"]').textContent()) ?? "null",
    );
    const { paragraphs, localId } = data.props;
    const last = paragraphs.at(-1);
    if (last == null || paragraphs.length < 2) throw new Error("the video has no second paragraph");
    await local.run(`INSERT INTO issues (id, project, link_id, chapter, number, paragraph, "commit", text, created_by, platform, created_at)
       VALUES ('voices', '${financeId}', '${linkIdOf("finance", localId)}', '${last.chapter}', ${String(last.number)}, '${last.text.replaceAll("'", "''")}', '${base}', 'Voices', (SELECT id FROM people WHERE email = 'alice@example.com'), 'web', '2026-01-01T00:00:00Z')`);
    // The page of a draft has only the issues that the draft closes.
    await local.run(`INSERT INTO fixes (project, branch, issue) VALUES ('${financeId}', 'two-voices', 'voices')`);
    await page.reload();
    await expect(player).toHaveAttribute("data-working", "false", { timeout: 120_000 });
    const issues = page.getByRole("region", { name: "Issues that the draft closes", exact: true });
    await expect(issues).toContainText("Voices");
    const go = issues.getByRole("button", { name: /^Go to / });
    for (const voice of [VOICE, GEORGE]) {
      await openVoices(full);
      await pick(voice.id);
      await expectNarrator(page, voice.name, full);
      await expect(player).toHaveAttribute("data-working", "false", { timeout: 120_000 });
      await full.getByRole("slider", { name: "Seek" }).fill("0");
      await expect(player.locator(".time")).toContainText("0:00 /");
      await expect(go).toHaveAccessibleName(/^Go to \d+:\d\d$/);
      await go.click();
      const shown = secondsOf(await go.innerText());
      // Each clock shows whole seconds: the two can differ by one.
      await expect
        .poll(async () => Math.abs(secondsOf(await player.locator(".time").innerText()) - shown))
        .toBeLessThanOrEqual(1);
    }
    await openVoices(full);
    await pick("");
    await expectNarrator(page, VOICE.name, full);
    await local.run("DELETE FROM fixes WHERE issue = 'voices'");
    await local.run("DELETE FROM issues WHERE id = 'voices'");
    await using chat = { page: await page.context().newPage(), [Symbol.asyncDispose]: () => chat.page.close() };
    const { view } = await showInHost(chat.page, bearer, [link]);
    const card = view.getByRole("article");
    const lite = card.frameLocator("iframe");
    await expect(lite.locator("main")).toHaveAttribute("data-working", "false", { timeout: 120_000 });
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
      // The start of the player: the card has all that the page of the video has, with the files at a URL of its own.
      const start: Start = Reflect.get(Object(urls), "start");
      expect(start).toMatchObject({ app: APP, player: playerBy(VOICE.id) });
      const player = String(Reflect.get(Object(urls), "player"));
      const { files } = start;
      const token = new RegExp(`^${ORG}/card/([\\w-]+\\.[\\w-]+)/s/${site}/two-columns/$`).exec(files)?.[1] ?? "";
      expect(token, "the card URL has a token").not.toBe("");
      expect(playerAulaOf(player), player).toBe(VERSION);
      // A video of another commit with the same aula has the same player URL: a browser
      // keeps one engine.
      const sameAula = await rpc(bearer, "tools/call", {
        name: "watch",
        arguments: { link: preview("bob/columns", "two-columns") },
      });
      expect(String(Reflect.get(Object(sameAula["structuredContent"]), "player"))).toBe(player);
      // The player of the aula version, with no token: the same files, for every card.
      const html = await (await openFile(player)).text();
      const asset = /(?:src|href)="([^"]*assets\/[^"]+\.js)"/.exec(html)?.[1] ?? "";
      expect(asset, "the lite page loads a player file").not.toBe("");
      const shared = await openFile(new URL(asset, player).href);
      expect(shared.headers.get("cache-control")).toBe("public, max-age=31536000, immutable");
      await shared.body?.cancel();
      expect(sound).toMatch(/^[0-9a-f]{64}$/);
      expect((await (await openFile(`${files}${sound}`)).arrayBuffer()).byteLength).toBeGreaterThan(0);
      // The card has the files of the video, and no page.
      expect((await fetch(files)).status).toBe(404);
      expect((await fetch(`${APP}/aula-npm/${VERSION}/two-columns/index.html`)).status).toBe(404);
      // No other path serves the player or a CDN file: not /public/player/<version>/, and not /<key>.
      expect((await fetch(new URL(asset, `${APP}/public/player/${VERSION}/`))).status).toBe(404);
      expect((await fetch(`${APP}/${weights.key}`)).status).toBe(404);
      // A CDN file at /aula-cdn/<key>, for anyone; a key that is not in the manifest is 404.
      const kept = await fetch(`${APP}/aula-cdn/${weights.key}`);
      expect(kept.status).toBe(200);
      expect(kept.headers.get("access-control-allow-origin")).toBe("*");
      await kept.body?.cancel();
      const missing = `${APP}/aula-cdn/aula-voice/models/aula-voice/aula-voice-${"0".repeat(8)}.avw`;
      expect((await fetch(missing)).status, missing).toBe(404);
      // The install does not keep a CDN file with other bytes.
      const wrong = voiceFiles("es").weights.key;
      cloud.host.corrupt.add(`/${CDN_FOLDER}${wrong}`);
      const changedFile = await fetch(`${APP}/${CDN_FOLDER}${wrong}`);
      expect([changedFile.status, await changedFile.text()]).toEqual([
        502,
        `this app cannot get this CDN file: ${cloud.host.url}/${CDN_FOLDER}${wrong} does not have its SHA-256\n`,
      ]);
      expect(local.hasObject(`cdn/${wrong}`)).toBe(false);
      // The host has the right bytes again: the project in Spanish needs this file.
      cloud.host.corrupt.delete(`/${CDN_FOLDER}${wrong}`);
      // The token has no end of its own. A changed token and a token of another site get 403.
      const [payload = "", signature = ""] = token.split(".");
      const changed = `${payload}.${signature.startsWith("A") ? "B" : "A"}${signature.slice(1)}`;
      const claims: unknown = JSON.parse(Buffer.from(payload, "base64url").toString());
      const card = { site, sign_in: Reflect.get(Object(Reflect.get(Object(claims), "Card")), "sign_in") };
      const good = { Card: card };
      expect(claims).toEqual(good);
      const otherSite = signedToken({ Card: { ...card, site: "nosuchlinkxx" } });
      const otherSignIn = signedToken({ Card: { ...card, sign_in: 1_000_000 } });
      for (const bad of [changed, otherSite, otherSignIn]) {
        const answer = await fetch(`${ORG}/card/${bad}/s/${site}/two-columns/${sound}`, {
          headers: { Origin: "null" },
        });
        expect(answer.status).toBe(403);
      }
      // A token that the tests sign for this site works: the 403s above come from their claims.
      expect((await fetch(`${ORG}/card/${signedToken(good)}/s/${site}/two-columns/${sound}`)).status).toBe(200);
      // /s/<id>/ needs the cookie of the sign-in.
      expect((await fetch(`${ORG}/s/${site}/two-columns/${sound}`)).status).toBe(403);
      // watch refuses a link that is not a video of the app.
      const other = "https://example.com/v/3q2-7wAAECk0NTY3ODkxMg";
      const refused = await tool(bearer, "watch", { link: other });
      expect(refused.refused).toBe(true);
      expect(refused.text).toContain(`${other} is not a link of this app`);
    },
  );

  await step("the button of the card of an open draft opens the page of the video", async () => {
    const link = preview("maria/two-columns", "two-columns");
    await using chat = { page: await page.context().newPage(), [Symbol.asyncDispose]: () => chat.page.close() };
    const { view, log } = await showInHost(chat.page, bearer, [link]);
    const card = view.getByRole("article");
    await expect(card.getByText("Revision 1, the newest · Draft: two columns", { exact: true })).toBeVisible();
    // The row can cut its text: the tooltip has all of it, with the project.
    await expect(
      card.getByTitle("Two Columns · Revision 1, the newest · Draft: two columns · finance", { exact: true }),
    ).toBeVisible();
    await card.getByRole("link", { name: "Full player", exact: true }).click();
    await expect.poll(() => log.opened, { timeout: 30_000 }).toEqual([link]);
  });

  await step("a person comments on a draft from its card: the chat gets the message and the place", async () => {
    const link = preview("maria/two-columns", "two-columns");
    await using chat = { page: await page.context().newPage(), [Symbol.asyncDispose]: () => chat.page.close() };
    const { view, log } = await showInHost(chat.page, bearer, [link]);
    const card = view.getByRole("article");
    const frame = card.frameLocator("iframe");
    const player = frame.locator("main");
    await expect(player).toHaveAttribute("data-working", "false", { timeout: 120_000 });
    await player.locator(".play").click();
    await expect(player).toHaveAttribute("data-playback", "playing");
    await press(frame.getByRole("button", { name: "Comment on the draft", exact: true }), frame);
    await expect(player).toHaveAttribute("data-playback", "paused");
    // The text box is in the place of the row.
    const row = card.getByRole("link", { name: "Full player", exact: true });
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
    const start = `Write this comment on the draft "two columns" on "Two Columns", at ${time} with the voice ${VOICE.id} ("${sentence}"):`;
    expect(log.messages).toEqual([{ role: "user", text: `${start}\n\nSay what equity is.\n\n${link}` }]);
    expect(log.context).toHaveLength(1);
    expect(log.context[0]?.replace(/^\d\d:\d\d:\d\d /, "")).toBe(
      `paused "Two Columns" (draft "two columns") at ${time} with the voice ${VOICE.id}: "${sentence}" ${link}`,
    );
  });

  await step("Publish refuses a failed build, and publishes onboarding: one commit of main, a version", async () => {
    const back = "/acme/projects/finance/drafts/maria/two-columns";
    const draft = { address: "finance", branch: "maria/two-columns", commit: base, back };
    const shortId = await actionAs(session, "/acme/actions/draft/publish", "POST", { ...draft, commit: "c3d4" });
    expect(shortId.status).toBe(400);
    const noProject = { ...draft, address: "nosuchproject" };
    expect((await actionAs(session, "/acme/actions/draft/publish", "POST", noProject)).status).toBe(404);
    const signedOut = await actionAs(null, "/acme/actions/draft/publish", "POST", draft);
    expect(signedOut.headers.get("location")).toContain("/login?next=");
    expect(await publishAs(session, { ...draft, branch: "bob/columns" })).toEqual({
      action: "publish",
      why: { code: "moved" },
    });
    expect(main()).toBe("");
    // A project owns a link from the first build that passed, before a publish.
    expect(await local.rows("SELECT link_id FROM link_ids")).toContainEqual({
      link_id: linkIdOf("finance", "two-columns"),
    });

    expect(await publishAs(session, { ...draft, branch: "broken", commit: commits["broken"] ?? "" })).toEqual({
      action: "publish",
      why: { code: "failed" },
    });

    // A project with a draft and nothing published keeps the steps to its first video.
    await page.goto(`${ORG}/projects/onboarding`);
    await expect(page.getByRole("main")).toContainText("Nothing is published yet.");
    await expect(page.getByRole("heading", { level: 2, name: "1. Connect Claude", exact: true })).toBeVisible();
    await expect(page.getByRole("heading", { level: 2, name: "2. Ask for a video", exact: true })).toBeVisible();

    // The first version of onboarding: a commit whose one parent is the head of the draft, with the tree of that
    // head, and a message of the title and the trailers.
    //
    // The database refuses the rows of the version after git took it. The person gets the error page, and not the
    // error. Its link opens the draft, which is still open. Git refuses a second Publish, and the same call gives the
    // version its rows.
    await local.run(
      `CREATE FUNCTION broken() RETURNS TRIGGER LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'broken'; END $$;
       CREATE TRIGGER broken BEFORE INSERT ON versions FOR EACH ROW EXECUTE FUNCTION broken()`,
    );
    const draftPage = `${ORG}/projects/onboarding/drafts/first-week`;
    await page.goto(draftPage);
    await page.getByRole("button", { name: PUBLISH }).click();
    const failed = page.getByRole("main");
    await expect(failed.getByRole("heading", { level: 1, name: "Error 500", exact: true })).toBeVisible();
    await expect(failed).toContainText("aula-cloud failed. Its log has the error.");
    await expect(failed).not.toContainText("broken");
    await expect(page.locator("dialog#inertia-error-dialog")).toHaveCount(0);
    expect(page.url()).toBe(draftPage);
    await expect(failed.getByRole("link", { name: "Home", exact: true })).toHaveAttribute("href", "/");
    await failed.getByRole("link", { name: "Go back", exact: true }).click();
    await expect(page.getByRole("heading", { level: 1, name: "your first week", exact: true })).toBeVisible();
    await local.run("DROP FUNCTION broken CASCADE");
    await publishesIn("es", {
      page,
      session,
      draft: draftPage,
      video: `${ORG}/projects/onboarding/revisions/1/videos/two-columns-short/first-week`,
      // Git has the version already, so the server refuses this Publish with a sentence.
      says: "El borrador está publicado como la versión 1.",
    });
    await expect(page.getByRole("main")).toContainText(/Published as\s*version 1/);
    await expect(page.getByRole("button", { name: PUBLISH })).toHaveCount(0);
    const onboardingMain = mainVersion(onboarding);
    expect(onboardingMain.parents).toEqual([firstWeek]);
    expect(tree(onboarding, onboardingMain.commit)).toBe(tree(onboarding, firstWeek));
    await page.goto(`${ORG}/projects/onboarding/history/1`);
    // Each name says what it is, also when the project, the draft and the video have one name.
    await expect(page.getByRole("heading", { level: 1, name: "Version 1", exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "More about version 1", exact: true })).toBeVisible();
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
    // The publish makes no build: the version has the build of the head of its draft.
    const siteOfBuild = `SELECT site FROM builds WHERE "commit" = '${firstWeek}'`;
    expect(await local.rows(siteOfBuild)).toEqual([{ site: expect.stringMatching(/^[0-9a-f]{64}$/) }]);
    expect(await runsOf(onboardingId, onboardingMain.commit)).toEqual([]);

    // The first version of finance.
    expect(await publishAs(session, draft)).toBeNull();
    const first = mainVersion(work);
    expect(first.message.split("\n")[0]).toBe("two columns");
    expect(first.parents).toEqual([base]);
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
    await open.click();
    await expect.poll(() => log.opened, { timeout: 30_000 }).toEqual([link]);

    const publishedCard = cards.nth(1);
    await expect(publishedCard.getByRole("heading")).toHaveText("Two Columns");
    await expect(publishedCard.getByText("Published", { exact: true })).toBeVisible();
    const openPublished = publishedCard.getByRole("link", { name: "Full player", exact: true });
    await expect(openPublished).toHaveAttribute("href", publishedLink);
    await openPublished.click();
    await expect.poll(() => log.opened, { timeout: 30_000 }).toEqual([link, publishedLink]);

    await expect(view.getByRole("button", { name: PUBLISH })).toHaveCount(0);
    // Each card loads its player when it opens, from the app only, and tells the agent nothing before a video pauses.
    for (const card of [draft, publishedCard])
      await expect(card.frameLocator("iframe").locator("main")).toHaveAttribute("data-working", "false", {
        timeout: 120_000,
      });
    expect(log.calls.map((call) => call.params.name)).toEqual(["watch", "watch"]);
    expect(log.context).toEqual([]);
    expect(log.requests.filter((url) => !url.startsWith(`${APP}/`))).toEqual([]);
    expect(log.blocked).toEqual([]);

    // A published draft takes no comment.
    const player = draft.frameLocator("iframe");
    await expect(player.getByRole("button", { name: "Comment on the draft", exact: true })).toHaveCount(0);
  });

  await step("a card plays the video in the chat, from the app only; the code of the video calls no tool", async () => {
    const link = preview("carol/columns", "two-columns");
    const callsBeforePlay = cloud.speechCalls.length;
    const runsBefore = await runsOf(financeId, base);
    await using chat = { page: await page.context().newPage(), [Symbol.asyncDispose]: () => chat.page.close() };
    const { view, log } = await showInHost(chat.page, bearer, [link]);
    const card = view.getByRole("article");
    // The player is a nested `srcdoc` frame, with scripts only.
    const nested = card.locator("iframe");
    await expect(nested).toHaveAttribute("sandbox", "allow-scripts");
    await expect(nested).toHaveAttribute("srcdoc", /aula-start/);
    const frame = card.frameLocator("iframe");
    const player = frame.locator("main");
    await expect(player).toHaveAttribute("data-working", "false", { timeout: 120_000 });
    // The person starts the sound with the play button of the player.
    await frame.locator("main .play").click();
    await expect(frame.locator("main .caption-text")).toHaveText(/\S/u, { timeout: 60_000 });
    await expect(frame.getByRole("alert")).toBeHidden();
    expect(cloud.speechCalls).toHaveLength(callsBeforePlay);
    await expectNoNarratorRow(frame);
    // The button stays.
    await card.getByRole("link", { name: "Full player", exact: true }).click();
    await expect.poll(() => log.opened, { timeout: 30_000 }).toEqual([link]);
    // The host got the call of watch only: the code of the video posted a call of retry to each
    // window above it, and it made no build.
    expect(log.calls.map((call) => Reflect.get(Object(call.params), "name"))).toEqual(["watch"]);
    expect(await runsOf(financeId, base)).toEqual(runsBefore);
    // The card and its player made requests to the app only: the sounds of the
    // build, with no speech of a sentence and no stem of the music.
    expect(log.requests.filter((url) => !url.startsWith(`${APP}/`))).toEqual([]);
    expect(log.requests.some((url) => /\/two-columns\/[0-9a-f]{64}$/.test(url))).toBe(true);
    expect(log.requests.filter((url) => /\/aula-speech\/|\.wav$/.test(url))).toEqual([]);
    // No voice model file, and no chunk of the code that reads it.
    expect(
      log.requests.filter((url) => url.endsWith(`/${weightsName}`) || /\/assets\/live-voices-[\w-]+\.js$/.test(url)),
    ).toEqual([]);
    expect(log.blocked).toEqual([]);
  });

  await step("show refuses a link that is not a video of the app", async () => {
    const other = "https://example.com/v/3q2-7wAAECk0NTY3ODkxMg";
    const refused = await tool(bearer, "show", { links: [other] });
    expect(refused.refused).toBe(true);
    expect(refused.text).toContain(`${other} is not a link of this app`);
    const noKey = `${ORG}/v/no-such-key`;
    const missing = await tool(bearer, "show", { links: [noKey] });
    expect(missing.refused).toBe(true);
    expect(missing.text).toContain(`${noKey} is not a link of a video of this app`);
  });

  await step(
    "a card of a link says that its video is being prepared, and says when it could not be prepared",
    async () => {
      await using held = await heldBuilds("held/card", 1);
      const link = preview("held/card", "two-columns");
      await using chat = { page: await page.context().newPage(), [Symbol.asyncDispose]: () => chat.page.close() };
      const { view } = await showInHost(chat.page, bearer, [link]);
      const card = view.getByRole("article");
      await expect(card.getByText("The video is being prepared. It shows here when it is ready.")).toBeVisible();
      await expect(card.locator("iframe")).toHaveCount(0);
      await held.stop();
      await expect(card.getByText(/^The video could not be prepared\./)).toBeVisible({ timeout: 10_000 });
      await expect(card.locator("iframe")).toHaveCount(0);
      await expect(card.getByRole("link", { name: "Full player", exact: true })).toBeVisible();
    },
  );

  /** The panel of a project on the home page. */
  const section = (project: string) => page.getByRole("listitem", { name: `Project ${project}`, exact: true });

  /** The loads of a document in the tab: a move inside the web app is an Inertia visit, not a load. */
  let loads = 0;
  page.on("load", () => {
    loads += 1;
  });

  await step("a project shows its playlists", async () => {
    await page.goto(ORG);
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
    const built = readdirSync(join(CLIENT, "app"), { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile() && !entry.parentPath.endsWith(".vite"))
      .map((entry) => join(entry.parentPath, entry.name).slice(CLIENT.length));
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
    expect(wrongHashes(served)).toEqual([]);
    // Nobody keeps a page of the web app.
    const homePage = await fetch(ORG, { headers: { Cookie: `aula-session=${session}` } });
    expect(homePage.headers.get("cache-control")).toBe("private, no-store");
    await homePage.body?.cancel();
    // The browser does not keep the 404 of an unknown file, and it is not a page.
    const unknown = await fetch(`${APP}/app/app-00000000.js`);
    expect(unknown.status).toBe(404);
    expect(unknown.headers.get("cache-control")).toBe("private, no-store");
    expect(await unknown.text()).toBe("not found\n");
    const home = page.locator(".aula-top-bar").getByRole("link", { name: "Home", exact: true });
    await expect(home.locator("svg")).toHaveAttribute("viewBox", "0 0 32 32");
    const loaded = loads;
    await expect(page.getByRole("heading", { level: 1, name: "Projects", exact: true })).toBeVisible();
    await expect(page.getByRole("tablist", { name: "Home tabs" }).getByRole("tab")).toHaveText([
      "Projects",
      /^Drafts/,
      /^Issues/,
      "Activity",
      "Narration",
      "People",
      "Settings",
    ]);
    await section("finance")
      .getByRole("link", { name: /^finance/ })
      .click();
    await page.waitForURL(`${ORG}/projects/finance`);
    // The project of finance is one playlist of two videos, and its main is published.
    await expect(page.getByRole("heading", { level: 2, name: "Finance", exact: true })).toBeVisible();
    const playlist = page.getByRole("region", { name: "Finance", exact: true });
    await expect(playlist.getByRole("link", { name: /Two Columns(?! Short)/ })).toHaveAttribute(
      "href",
      published("two-columns"),
    );
    await expect(page.getByRole("main")).toContainText("1 playlist · 2 videos");
    // A playlist is a group of videos, with no page of its own.
    await expect(playlist.getByRole("heading", { name: "Finance", exact: true })).toBeVisible();
    await expect(playlist.getByRole("link", { name: "Finance", exact: true })).toHaveCount(0);
    await expect(page.getByRole("heading", { name: "1. Connect Claude", exact: true })).toHaveCount(0);
    expect(loads).toBe(loaded);
  });

  await step("a new person sees no run, no build and no code until they turn on code mode", async () => {
    const tabs = page.getByRole("tablist", { name: "Project tabs" });
    await expect(tabs.getByRole("tab", { name: /^(Code|Runs)\b/ })).toHaveCount(0);
    await expect(tabs.getByRole("tab", { name: /^Drafts, \d+ open$/ })).toBeVisible();
    await page.goto(`${ORG}/projects/finance/drafts/bob/columns`);
    await expect(page.getByRole("region", { name: "Code changes" })).toHaveCount(0);
    await expect(page.getByRole("main").getByText("Passed", { exact: true })).toHaveCount(0);
    // Changes is the first tab and the default: the diff against the base. Outside code mode the
    // page shows no commits.
    await expect(page.getByRole("tab", { name: "Changes", exact: true })).toHaveAttribute("aria-selected", "true");
    await expect(page.getByRole("region", { name: "Changes", exact: true })).toContainText("Two Columns by Bob");
    await expect(page.getByRole("tab", { name: /^(Commits|Runs)/ })).toHaveCount(0);
    await expect(page.getByRole("link", { name: "Open player", exact: true })).toHaveCount(0);
    // The Videos tab: each video of the newest passed build, with its thumbnail
    // (a click plays it) and its chapters, each of which plays the video.
    const bobLink = preview("bob/columns", "two-columns");
    await page.getByRole("tab", { name: "Videos", exact: true }).click();
    await expect(page).toHaveURL(`${ORG}/projects/finance/drafts/bob/columns?tab=videos`);
    const draftVideos = page.getByRole("region", { name: "Videos", exact: true });
    await expect(page.getByRole("region", { name: "Changes", exact: true })).toHaveCount(0);
    const bobVideo = draftVideos.getByRole("listitem").filter({ hasText: "Two Columns by Bob" }).first();
    const bobWatch = bobVideo.getByRole("link", { name: "Watch Two Columns by Bob", exact: true });
    await expect(bobWatch).toHaveAttribute("href", bobLink);
    await expect(bobWatch.locator("img")).toHaveAttribute(
      "src",
      /^\/acme\/s\/[0-9a-f]{64}\/two-columns\/[0-9a-f]{64}\.png$/,
    );
    const bobChapters = bobVideo.getByRole("button", { name: /^\d+ chapters?$/ });
    if ((await bobChapters.getAttribute("aria-expanded")) !== "true") await bobChapters.click();
    // A link of a chapter has its place, and the page of the video takes it out of the address bar.
    const bobChapter = bobVideo.getByRole("link", { name: /A bank in two columns/ });
    await expect(bobChapter).toHaveAttribute("href", `${bobLink}?at=a-bank-in-two-columns`);
    await bobChapter.click();
    await expect(page).toHaveURL(preview("bob/columns", "two-columns"));
    await expect.poll(() => page.frames().at(-1)?.url()).toMatch(/\/two-columns\/\?chapterNumber=1$/);
    const atChapter = page.frameLocator("iframe").locator("main");
    await expect(atChapter).toHaveAttribute("data-working", "false", { timeout: 120_000 });
    // The intro is before the chapter.
    await expect(atChapter.locator(".time")).not.toContainText("0:00 /");
    await expect(atChapter).toHaveAttribute("data-playback", "paused");
    await page.goto(`${ORG}/projects/finance/drafts/bob/columns`);
    const bob = commits["bob/columns"] ?? "";
    // A writer publishes or closes an open draft: no approval step.
    await expect(page.getByText("Not published", { exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: PUBLISH })).toBeEnabled();
    // The primary button has the fill for white text (ADR 37).
    const publish = page.getByRole("button", { name: PUBLISH });
    await expectWhiteText(publish, "--aula-accent-fill");
    await page.getByRole("button", { name: "More about bob/columns" }).click();
    await expect(page.getByRole("menuitem")).toHaveText(["Rename", "Close", "Info"]);
    // Info has the version of aula and the voices. The page does not show them.
    await page.getByRole("menuitem", { name: "Info" }).click();
    const info = page.getByRole("dialog", { name: "Info" });
    await expect(info).toContainText(`Made with aula ${VERSION}`);
    await expect(info).toContainText(VOICE.id);
    await page.keyboard.press("Escape");
    await expect(info).toBeHidden();
    await expect(page.getByRole("main")).not.toContainText(VERSION);
    await expect(page.getByRole("main")).not.toContainText(VOICE.id);
    await expect(page.getByRole("button", { name: "Approve" })).toHaveCount(0);
    // A failed draft has no error details outside code mode: its banner says that the videos are not there, with the
    // text for the agent, and Publish is disabled.
    await page.goto(`${ORG}/projects/finance/drafts/broken`);
    await expect(page.getByRole("region", { name: "Errors" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: PUBLISH })).toBeDisabled();
    const brokenCommit = commits["broken"] ?? "";
    const brokenRun = await runPageOf(brokenCommit, 1);
    const content = page.getByRole("main");
    await expect(content).toContainText("Revision 1 could not be prepared.");
    await expect(content.getByRole("button", { name: "Ask agent", exact: true })).toBeEnabled();
    await expect(content).not.toContainText(/\b(run|build|queue|push)/i);
    await expect(content.locator('a[href*="/runs/"]')).toHaveCount(0);
    // The page of the run is a page of code mode. A person who has its link sees all of it.
    await page.goto(`${APP}${brokenRun}`);
    const visits = loads;
    // The warnings are in a group for each rule and video. An open group shows one page of 10 at a time.
    const warnings = page.getByRole("region", { name: "Annotations" });
    const group = warnings.getByRole("button", { name: /^test-pace two-columns-short/ });
    const rows = warnings.getByRole("listitem").filter({ hasText: "Fix: say it in fewer words" });
    const previous = warnings.getByRole("button", { name: "Previous page" });
    const next = warnings.getByRole("button", { name: "Next page" });
    await expect(warnings).toContainText("1 error and 21 warnings");
    await expect(rows).toHaveCount(0);
    await group.click();
    await expect(warnings).toContainText("1–10 of 21");
    await expect(rows.last()).toContainText("part 10 is slow");
    await expect(previous).toBeDisabled();
    const answered = page.waitForResponse((response) => response.url().includes("cursor="));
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
    expect(loads).toBe(visits);
    // The open group and its page are in the URL: a reload shows them.
    await page.reload();
    await expect(warnings).toContainText("11–20 of 21");
    // A cursor that the list does not have goes away.
    const { searchParams } = new URL(page.url());
    const openGroup = `${APP}${brokenRun}?group=${String(searchParams.get("group"))}`;
    await page.goto(`${openGroup}&cursor=nothing`);
    await expect(warnings).toContainText("1–10 of 21");
    await expect(page).toHaveURL(openGroup);
    await expect(warnings).toContainText("a broken chapter");
    await expect(page.getByRole("button", { name: /^Retry build \d+$/ })).toBeEnabled();
    await expect(page.getByRole("button", { name: "Ask agent", exact: true })).toBeEnabled();
    await expect(page.getByRole("region", { name: "Steps" })).toBeVisible();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(/^Failed\s*Run \d+$/);
    await expect(content.getByRole("link", { name: brokenCommit.slice(0, 7), exact: true }).first()).toBeVisible();
    // The page of a draft shows its name, its author and its time: no branch and no commit.
    await page.goto(`${ORG}/projects/finance/drafts/maria/two-columns`);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("two columns");
    await expect(page.getByRole("region", { name: "Changes", exact: true })).toBeVisible();
    await expect(page.getByRole("main")).not.toContainText("maria/two-columns");
    await expect(page.getByRole("main")).not.toContainText(base.slice(0, 7));
    // The warnings are for the agent: a draft whose build passed with warnings is ready.
    await page.goto(`${ORG}/projects/finance/drafts/warned`);
    await expect(page.getByRole("button", { name: PUBLISH })).toBeEnabled();
    await expect(content).not.toContainText(/warning/);
    await page.goto(`${APP}${await runPageOf(commits["warned"] ?? "", 1)}`);
    await expect(page.getByRole("main")).toContainText(/Passed\s*2 warnings/);
    const groups = warnings.getByRole("button");
    await expect(groups).toHaveText(["test-pace two-columns1", "test-pace two-columns-short1"]);
    await groups.first().click();
    await expect(rows.last()).toHaveText(
      "two-columns › Chapter 1two-columns/a-bank-in-two-columns.ts:6part 1 is slowFix: say it in fewer words",
    );
    // The commit page of the failed draft has the state of its build, with the link of its newest run.
    await page.goto(`${ORG}/projects/finance/commits/broken/${brokenCommit}`);
    const failedState = page.getByRole("link", { name: "Failed", exact: true }).first();
    await expect(failedState).toHaveAttribute("href", brokenRun);
    await failedState.click();
    await page.waitForURL(`${APP}${brokenRun}`);
    await expect(warnings).toContainText("a broken chapter");
    // The Drafts page starts with the open drafts: each has its name and its state, and no id and no button.
    await page.goto(`${ORG}/projects/finance/drafts`);
    await expect(page.getByRole("columnheader")).toHaveText(["Draft", "Updated by"]);
    await expect(page.getByRole("table")).not.toContainText("maria/two-columns");
    await expect(page.getByRole("heading", { name: /Drafts of/ })).toHaveCount(0);
    await expect(page.getByRole("navigation", { name: "Draft states" })).toHaveCount(0);
    // The tab and the home page have the number of the drafts that are not published.
    const open = await page
      .getByRole("row")
      .filter({ has: page.getByRole("cell") })
      .count();
    await expect(page.getByRole("tab", { name: `Drafts, ${String(open)} open`, exact: true })).toBeVisible();
    await page.goto(ORG);
    await section("finance")
      .getByRole("link", { name: `${String(open)} open drafts`, exact: true })
      .click();
    await expect(page).toHaveURL(`${ORG}/projects/finance/drafts`);
    const bobRow = page.getByRole("row").filter({ hasText: "bob/columns" });
    await expect(bobRow).toContainText("bob/columns");
    await expect(bobRow.getByRole("link", { name: "Open player", exact: true })).toHaveCount(0);
    await expect(bobRow.getByRole("button")).toHaveCount(0);
    const brokenRow = page.getByRole("row").filter({ hasText: "broken" });
    await expect(brokenRow).toContainText(/Revision 1\s*Failed/);
    await bobRow.click();
    await page.waitForURL(`${ORG}/projects/finance/drafts/bob/columns`);
    await page.goto(`${ORG}/projects/finance/commits/bob/columns/${bob}`);
    // The top bar of a commit has the link to its project, with code mode off and on.
    const bar = page.locator(".aula-top-bar");
    const up = bar.getByRole("link", { name: "Project finance", exact: true });
    await expect(up).toHaveAttribute("href", "/acme/projects/finance");
    // The name of the draft is a link to the draft page.
    await expect(content.getByRole("link", { name: "bob/columns", exact: true }).last()).toHaveAttribute(
      "href",
      "/acme/projects/finance/drafts/bob/columns",
    );
    // The page of a commit is a page of code mode: it has the build and the code with code mode off too.
    await expect(page.getByRole("region", { name: "Changes of the code" })).toBeVisible();
    await expect(page.getByRole("region", { name: /^Build \d+$/ })).toBeVisible();
    await expect(page.getByRole("link", { name: "Open video", exact: true })).toHaveAttribute(
      "href",
      preview("bob/columns", "two-columns"),
    );

    await page.goto(`${ORG}/projects/finance/drafts/bob/columns`);
    // The profile menu shows who is signed in. The arrow keys move between
    // its items, and Escape closes it and gives the focus back to its button.
    const profile = page.getByRole("button", { name: "alice@example.com" });
    await profile.focus();
    await page.keyboard.press("Enter");
    const menu = page.getByRole("menu", { name: "Profile" });
    await expect(menu).toContainText("alice@example.com");
    // Alice is the install admin.
    const panel = menu.getByRole("menuitem", { name: "Install Admin Panel" });
    const settings = menu.getByRole("menuitem", { name: "Settings", exact: true });
    const about = menu.getByRole("menuitem", { name: "About" });
    const signOut = menu.getByRole("menuitem", { name: "Sign out" });
    await expect(settings).toBeFocused();
    for (const item of [panel, about, signOut]) {
      await page.keyboard.press("ArrowDown");
      await expect(item).toBeFocused();
    }
    for (const item of [about, panel, settings]) {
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
    await expect(dialog.getByText(`aula-cloud ${VERSION}`, { exact: true })).toBeVisible();
    const built = gitOk(ROOT, "rev-parse", "HEAD");
    await expect(dialog.getByRole("link", { name: built.slice(0, 7), exact: true })).toHaveAttribute(
      "href",
      `https://github.com/lucasavila00/aula/commit/${built}`,
    );
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    await expect(profile).toBeFocused();
    await profile.click();

    // Code mode is in Settings. Back shows the draft with its code diff, and the document did not load again.
    const loaded = loads;
    await settings.click();
    await page.waitForURL(`${APP}/-/settings`);
    const codeMode = page.getByRole("switch", { name: "Code mode" });
    await expect(codeMode).not.toBeChecked();
    await codeMode.click();
    await expect(codeMode).toBeChecked();
    await expect(codeMode).not.toHaveAttribute("aria-readonly", "true");
    await page.goBack();
    await page.waitForURL(`${ORG}/projects/finance/drafts/bob/columns`);
    await expect(page.getByRole("region", { name: "Code changes" })).toBeVisible();
    await expect(page.getByRole("tab", { name: "Runs Code mode", exact: true })).toBeVisible();

    // The pages of the project now have the tabs Runs and Code too. The links of the top bar
    // are Inertia visits.
    await up.click();
    await page.waitForURL(`${ORG}/projects/finance/drafts`);
    await expect(tabs.getByRole("tab", { name: "Code Code mode", exact: true })).toBeVisible();
    await expect(tabs.getByRole("tab")).toHaveText([
      "Videos",
      /^Drafts/,
      /^Issues/,
      "History",
      "Downloads",
      "Runs",
      "Code",
      "Settings",
    ]);
    await bar.getByRole("link", { name: "Projects", exact: true }).click();
    await page.waitForURL(ORG);
    const homeTabs = page.getByRole("tablist", { name: "Home tabs" });
    await expect(homeTabs.getByRole("tab", { name: "Projects", exact: true })).toHaveAttribute("aria-selected", "true");
    await expect(homeTabs.getByRole("tab")).toHaveText([
      "Projects",
      /^Drafts/,
      /^Issues/,
      "Activity",
      "Narration",
      "People",
      "Runs",
      "Settings",
    ]);
    expect(loads).toBe(loaded);
  });

  await step(
    "a push to a published draft is refused, and its commands make a new draft with only what is new",
    async () => {
      // The Drafts page lists every draft, in code mode with its branch. The published draft is there, and the
      // archive keeps its head.
      await page.goto(`${ORG}/projects/finance/drafts`);
      await expect(page.getByRole("columnheader")).toHaveText(["Draft", "Branch", "Updated by"]);
      await page.getByRole("tab", { name: /^Published/ }).click();
      await expect(page.getByRole("row").filter({ hasText: "maria/two-columns" })).toBeVisible();
      expect(refOf(work, "refs/heads/maria/two-columns")).toBe(base);
      expect(refOf(work, "refs/archive/maria/two-columns/published-1")).toBe(base);
      expect(await draftOf("finance", "maria/two-columns")).toContain("\n  published as version 1\n");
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
      const runIds = "SELECT id FROM runs ORDER BY id";
      const runsBefore = await local.rows(runIds);
      const refused = git(work, "push", "origin", "maria/two-columns");
      expect(refused.status).not.toBe(0);
      expect(refused.output).toContain(
        `(the draft maria/two-columns is published as version 1, so it takes no more commits. Put your new commits in a new draft:\n${commands}\n)`,
      );
      expect(refOf(work, "refs/heads/maria/two-columns")).toBe(base);
      expect(await local.rows(runIds)).toEqual(runsBefore);
      expect(await draftOf("finance", "maria/two-columns")).toContain("\n  published as version 1\n");
      gitShellOk(work, `set -e\n${commands}`);
      const newer = gitOk(work, "rev-parse", "HEAD");
      // The commit of a version is no draft.
      const version = git(work, "push", "origin", "origin/main:refs/heads/copy");
      expect(version.status).not.toBe(0);
      expect(version.output).toContain("(This commit is already published as version 1.\nMake a commit first, ");
      // The draft page shows its banner while the build runs, with Publish disabled, and reloads its
      // data until the build passes. The site of the draft lists its videos.
      await page.goto(`${ORG}/projects/finance/drafts/maria/two-columns-2`);
      const building = page.getByText(/^Revision 1 (is being prepared|waits for its turn)$/);
      await expect(building).toBeVisible();
      await expect(page.getByRole("button", { name: PUBLISH })).toBeDisabled();
      await expect(building).toHaveCount(0, { timeout: 180_000 });
      await expect(page.getByRole("button", { name: PUBLISH })).toBeEnabled();
      // Next shows the other video of the same revision, and the arrow goes to the draft.
      await page.goto(preview("maria/two-columns-2", "two-columns"));
      await page.getByRole("link", { name: "Next: Two Columns Short", exact: true }).click();
      await page.waitForURL(preview("maria/two-columns-2", "two-columns-short"));
      await expect(page.locator(".aula-top-bar")).toContainText("Draft, not published");
      await expect(page.getByRole("link", { name: /^Next: / })).toHaveCount(0);
      await page.getByRole("link", { name: /^Up to / }).click();
      await page.waitForURL(`${ORG}/projects/finance/drafts/maria/two-columns-2`);
      await expect
        .poll(
          async () => {
            const now = await draftOf("finance", "maria/two-columns-2");
            return now.includes(BUILDING) ? "" : now;
          },
          { timeout: 180_000, intervals: [2000] },
        )
        .toContain(`@${newer}, pushed by alice@example.com\n  passed `);
      const made = cloud.speechCalls.slice(calls);
      expect(made.length).toBeGreaterThan(0);
      expect(made.filter(({ text }) => !text.includes("the gap between them is the equity."))).toEqual([]);
      const previous = main();
      expect(await draftOf("finance", "maria/two-columns-2")).toContain(" from version 1");
      const newerDraft = { address: "finance", branch: "maria/two-columns-2", commit: newer };
      expect(await publishAs(session, newerDraft)).toBeNull();
      const secondVersion = mainVersion(work);
      expect(secondVersion.parents).toEqual([previous, newer]);
      expect(tree(work, secondVersion.commit)).toBe(tree(work, newer));
      const lines = secondVersion.message.split("\n");
      expect(lines[0]).toBe("a newer version");
      expect(lines).toContain(`Source: ${newer}`);
      expect(lines).toContain(`Base: ${previous}`);
      expect(lines.filter((line) => line.startsWith("Squashed: "))).toEqual([`Squashed: ${newer} a newer version`]);
      expect(refOf(work, "refs/archive/maria/two-columns-2/published-2")).toBe(newer);
      // A second publish of the draft is refused.
      expect(await publishAs(session, newerDraft)).toEqual({
        action: "publish",
        why: { code: "published", version: 2 },
      });
    },
  );

  await step("in code mode, a run, its commit and its draft lead to each other, each with one way up", async () => {
    const up = page.getByRole("navigation", { name: "Up" });
    const content = page.getByRole("main");
    const draft = "/acme/projects/finance/drafts/maria/two-columns";
    const runs = "/acme/projects/finance/runs";
    const run = await runPageOf(base, 1);
    await page.goto(`${APP}${runs}`);
    await expect(up).toHaveText("Projects");
    await content.locator(`a[href="${run}"]`).first().click();
    await page.waitForURL(`${APP}${run}`);
    await expect(up).toHaveText("Project finance/Runs");
    await expect(up.getByRole("link", { name: "Up to Runs" })).toHaveAttribute("href", runs);
    await content.getByRole("link", { name: base.slice(0, 7), exact: true }).click();
    await page.waitForURL(`${ORG}/projects/finance/commits/maria/two-columns/${base}`);
    await expect(up).toHaveText(/^Project finance\/(?!Runs|History)/);
    await expect(up.getByRole("link").last()).toHaveAttribute("href", draft);
    await content.getByRole("link", { name: "maria/two-columns", exact: true }).last().click();
    await page.waitForURL(`${APP}${draft}`);
    await expect(up).toHaveText("Project finance");
    await expect(up.getByRole("link")).toHaveAttribute("href", "/acme/projects/finance/drafts");
  });

  await step("the tab Runs lists the runs, and the History tab the versions with who published them", async () => {
    const broken = commits["broken"] ?? "";
    const [passedRun, failedRun] = [await runPageOf(base, 1), await runPageOf(broken, 1)];
    await page.goto(`${ORG}/runs`);
    await expect(page.getByRole("columnheader")).toHaveText(["State", "Run", "Project", "Branch", "Started"]);
    const rowOf = (run: string) => page.getByRole("row").filter({ has: page.locator(`a[href="${run}"]`) });
    const passedRow = rowOf(passedRun);
    await expect(passedRow).toContainText("Passed");
    await expect(passedRow).toContainText("finance");
    await expect(passedRow).toContainText("maria/two-columns");
    // The row is the link of its run.
    await expect(linkOf(passedRow, `Run ${passedRun.split("/").at(-1) ?? ""}`)).toHaveAttribute("href", passedRun);
    await expect(passedRow.getByRole("link", { name: /^Build \d+$/ })).toHaveAttribute(
      "href",
      `/acme/projects/finance/commits/maria/two-columns/${base}`,
    );
    await expect(linkOf(passedRow, "maria/two-columns")).toHaveAttribute(
      "href",
      "/acme/projects/finance/drafts/maria/two-columns",
    );
    await expect(passedRow).toContainText("'s agent");
    const failedRow = rowOf(failedRun);
    await expect(failedRow).toContainText("Failed");
    await expect(failedRow).toContainText(gitOk(work, "log", "-1", "--format=%s", broken).trim());

    // A run that waits is in the queue. When it ends, it goes to the list below, with no click.
    await expect(page.getByRole("region", { name: "Queue" })).toHaveCount(0);
    const failedId = String(await runOf(financeId, broken, 1));
    // Other builds have all the places: the server does not start the run that waits.
    const places = HIGH_LIMITS.buildsAtOnce;
    const held = await heldBuilds("held/queue", places);
    const [ended] = await local.rows(`SELECT report FROM runs WHERE id = ${failedId}`);
    await local.run(`UPDATE runs SET state = 'queued', ended_at = NULL, report = NULL WHERE id = ${failedId}`);
    await page.reload();
    const queue = page.getByRole("region", { name: "Queue" });
    await expect(queue).toContainText(`${String(places)} running`);
    const waits = queue.getByRole("row").filter({ has: page.locator(`a[href="${failedRun}"]`) });
    await expect(waits).toContainText("Queued, 1st");
    await expect(page.getByRole("region", { name: "Ended" }).locator(`a[href="${failedRun}"]`)).toHaveCount(0);
    await linkOf(waits, `Run ${failedId}`).click();
    await page.waitForURL(`${APP}${failedRun}`);
    await expect(page.getByRole("status")).toContainText("Queued, 1st");
    await page.getByRole("link", { name: "See the queue", exact: true }).click();
    await page.waitForURL(`${ORG}/runs`);
    await expect(waits).toHaveCount(1);
    await local.run(
      `UPDATE runs SET state = 'failed', ended_at = now(), report = '${String(ended?.["report"])}' WHERE id = ${failedId}`,
    );
    await held[Symbol.asyncDispose]();
    await expect(queue).toHaveCount(0);
    await expect(failedRow).toContainText("Failed");

    // The parts go from the list of the runs to the commit, to its run and to its draft.
    await failedRow.getByRole("link", { name: /^Build \d+$/ }).click();
    await page.waitForURL(`${ORG}/projects/finance/commits/broken/${broken}`);
    await expect(page).toHaveTitle(/ · finance · aula-cloud$/);
    await page.getByRole("main").getByRole("link", { name: "Failed", exact: true }).first().click();
    await page.waitForURL(`${APP}${failedRun}`);
    await expect(page).toHaveTitle(`Run ${failedId} · finance · aula-cloud`);
    await page.getByRole("main").getByRole("link", { name: "broken", exact: true }).last().click();
    await page.waitForURL(`${ORG}/projects/finance/drafts/broken`);
    await expect(page).toHaveTitle("broken · finance · aula-cloud");

    // In code mode, the page of a failed run shows its annotations and its steps, each with its time. The step
    // that failed is open at its error, and the others are closed.
    await page.goto(`${ORG}/runs`);
    await linkOf(failedRow, `Run ${failedId}`).click();
    await page.waitForURL(`${APP}${failedRun}`);
    await expect(page.getByText("Failed", { exact: true }).first()).toBeVisible();
    const error = page.getByRole("region", { name: "Annotations" }).getByRole("listitem").first();
    await expect(error).toContainText("a broken chapter");
    await expect(error.getByRole("link")).toHaveAttribute(
      "href",
      new RegExp(`^/acme/projects/finance/blob/${broken}/.+\\.ts$`),
    );
    const steps = page.getByRole("region", { name: "Steps" });
    await expect(steps).toContainText(/npm ci passed\s*(\d+m )?\d+s\s*aula program passed\s*(\d+m )?\d+s/);
    await expect(steps.getByRole("button", { name: /^build failed/ })).toHaveAttribute("aria-expanded", "true");
    await expect(steps.getByRole("listitem").filter({ hasText: "a broken chapter" }).last()).toBeVisible();
    await expect(steps).not.toContainText("installed 1/");
    await steps.getByRole("button", { name: /^npm ci passed/ }).click();
    await expect(steps).toContainText("installed 1/");
    await expect(steps.getByRole("link", { name: "Raw log" })).toHaveAttribute("href", `${failedRun}/log.txt`);
    // An error opens its line of the log.
    await error.getByRole("button", { name: /^Log line \d+$/ }).click();
    const line = steps.locator("li.bg-kumo-info-tint");
    await expect(line).toContainText("a broken chapter");
    await expect(line).toBeInViewport();

    await page.goto(`${APP}${passedRun}`);
    // At 375 px the top bar of the page of a run is one line, with only the nearest level: the tab Runs.
    const desktop = page.viewportSize();
    await page.setViewportSize({ width: 375, height: 740 });
    const bar = page.locator(".aula-top-bar");
    expect((await bar.boundingBox())?.height).toBeLessThanOrEqual(49);
    await expect(bar.getByRole("link", { name: "Project finance", exact: true })).toBeHidden();
    await bar.getByRole("link", { name: "Runs", exact: true }).click();
    await page.waitForURL(`${ORG}/projects/finance/runs`);
    await bar.getByRole("link", { name: "Projects", exact: true }).click();
    await page.waitForURL(ORG);
    await section("onboarding")
      .getByRole("link", { name: /^onboarding/ })
      .click();
    await page.waitForURL(`${ORG}/projects/onboarding`);
    if (desktop != null) await page.setViewportSize(desktop);

    // The History tab: each version, newest first, with its title and who published it.
    await page.getByRole("tab", { name: "History", exact: true }).click();
    await page.waitForURL(`${ORG}/projects/onboarding/history`);
    const versions = page.getByRole("list", { name: "Versions" }).getByRole("listitem");
    await expect(versions).toHaveCount(1);
    await expect(versions.first()).toContainText("Version 1");
    await expect(versions.first()).toContainText("alice@example.com published it");
    await expect(versions.first()).toContainText("from the draft your first week");
  });

  await step(
    "a build stopped in the middle is retried in the web app, passes, and the commit page lists both runs",
    async () => {
      const carol = commits["carol/columns"] ?? "";
      const before = await local.rows(
        `SELECT runs.id, state, site FROM builds JOIN tasks ON tasks.id = builds.task JOIN runs ON runs.task = tasks.id WHERE key = '${financeId}@${carol}' ORDER BY runs.id`,
      );
      const first = Number(before[0]?.["id"]);
      expect(before).toEqual([{ id: first, state: "passed", site: expect.any(String) }]);
      const frameBefore = await frameUrlOf(preview("carol/columns", "two-columns"), session);
      const siteBefore = /\/s\/([0-9a-f]+)\//.exec(frameBefore)?.[1] ?? "";
      expect(siteBefore).toBe(String(before[0]?.site));
      const requestsBefore = cloud.host.requests.length;
      const callsBefore = cloud.speechCalls.length;
      // The run 1 stopped in the middle: the server stopped during the check. Its state is
      // `stopped`, and the build has no site: the commit has no links until a run passes.
      const stoppedAt = new Date().toISOString();
      const stoppedError = "the run stopped before it ended: the server stopped, or it lost the run. Retry the run.";
      const stopped = { errors: [{ message: stoppedError }], warnings: [], steps: [] };
      const report = local.keep("reports", JSON.stringify(stopped));
      await local.run(
        `UPDATE runs SET state = 'stopped', error = '${stoppedError}', ended_at = '${stoppedAt}', report = '${report}' WHERE id = ${String(first)};
         UPDATE builds SET site = NULL WHERE "commit" = '${carol}'`,
      );
      const stoppedPage = await writerHtml(session, await runPageOf(carol, 1));
      expect(stoppedPage).toContain('"state":"stopped"');
      expect(stoppedPage).toContain(stoppedError);
      // Retry on the page of a run starts a new run of its build and shows its page while it runs.
      // The page then shows the end, with no reload by the person.
      await page.goto(`${APP}${await runPageOf(carol, 1)}`);
      const retryButton = page.getByRole("button", { name: /^Retry build \d+$/ });
      await expect(retryButton).toBeEnabled();
      await retryButton.click();
      await page.waitForURL((url) => /\/runs\/\d+$/.test(url.pathname) && !url.pathname.endsWith(`/${String(first)}`));
      expect(new URL(page.url()).pathname).toBe(await runPageOf(carol, 2));
      // The state is the only status: its spinner is hidden from screen readers.
      await expect(page.getByRole("status")).toHaveText(/^(Queued|Running)/);
      await expect(page.getByRole("button", { name: "Stop", exact: true })).toBeEnabled();
      await expect(retryButton).toHaveCount(0);
      await expect(page.getByText("Passed", { exact: true }).first()).toBeVisible({ timeout: 180_000 });
      await expect(retryButton).toHaveCount(0);
      const after = await local.rows(
        `SELECT runs.id, state, site FROM builds JOIN tasks ON tasks.id = builds.task JOIN runs ON runs.task = tasks.id WHERE key = '${financeId}@${carol}' ORDER BY runs.id`,
      );
      expect(after.map(({ state }) => state)).toEqual(["stopped", "passed"]);
      // The same code makes the same files, so the site has the same hash.
      expect(after[1]?.site).toBe(siteBefore);
      // The new run wrote only the files that the install did not have.
      expect(cloud.host.requests.length).toBe(requestsBefore);
      expect(cloud.speechCalls.length).toBe(callsBefore);
      const frameAfter = await frameUrlOf(preview("carol/columns", "two-columns"), session);
      expect(/\/s\/([0-9a-f]+)\//.exec(frameAfter)?.[1]).toBe(String(after[1]?.site));
      const now = await draftOf("finance", "carol/columns");
      expect(now).toContain(`@${carol}, pushed by alice@example.com\n  passed `);
      expect(now).toContain(`: ${preview("carol/columns", "two-columns")}\n`);
      // The commit page lists both runs, newest first. A commit whose newest run passed has no Retry.
      await page.goto(`${ORG}/projects/finance/commits/carol/columns/${carol}`);
      const build = page.getByRole("region", { name: /^Build \d+$/ });
      const last = await runOf(financeId, carol, 2);
      await expect(build.getByRole("row").filter({ hasText: /Passed|Stopped/ })).toHaveText([
        new RegExp(`Passed.*Run ${String(last)}`),
        new RegExp(`Stopped.*Run ${String(first)}`),
      ]);
      await expect(build.getByRole("row").last()).toContainText(stoppedError);
      await expect(build.getByRole("button", { name: /^Retry/ })).toHaveCount(0);
      // The state in the head opens the newest run, and a row opens its own run. The parent is a commit too.
      const content = page.getByRole("main");
      await content.getByRole("link", { name: "Passed", exact: true }).first().click();
      await page.waitForURL(`${APP}${await runPageOf(carol, 2)}`);
      await page.goBack();
      await build.getByRole("link", { name: `Run ${String(first)}`, exact: true }).click();
      await page.waitForURL(`${APP}${await runPageOf(carol, 1)}`);
      await content.getByRole("link", { name: carol.slice(0, 7), exact: true }).click();
      await page.waitForURL(`${ORG}/projects/finance/commits/carol/columns/${carol}`);
      const parent = gitOk(work, "rev-parse", `${carol}^`).trim();
      await content
        .getByRole("link", { name: parent.slice(0, 7), exact: true })
        .first()
        .click();
      await page.waitForURL(`${ORG}/projects/finance/commits/carol/columns/${parent}`);
    },
  );

  await step("a retry by the MCP tool or the web app is refused while a newer run builds the commit", async () => {
    const carol = commits["carol/columns"] ?? "";
    // A retry of a build whose newest run is not ended is refused, and its pages have no Retry. A request with no
    // session goes to the sign-in page. Only a build with no site takes a new run, so this one has none until the
    // end of the step. Other builds have all the places, so the new run waits.
    await using _held = await heldBuilds("held/retry", HIGH_LIMITS.buildsAtOnce);
    const [passed] = await local.rows(`SELECT site FROM builds WHERE "commit" = '${carol}'`);
    await local.run(`UPDATE builds SET site = NULL WHERE "commit" = '${carol}'`);
    const second = await runOf(financeId, carol, 2);
    const retried = await tool(bearer, "retry", { run: second });
    expect(retried.refused, retried.text).toBe(false);
    const third = await runOf(financeId, carol, 3);
    const refused = await tool(bearer, "retry", { run: second });
    expect(refused.refused, refused.text).toBe(true);
    expect(refused.text).toContain(`retry refused: run ${String(third)} makes build `);
    const webRefused = await actionAs(session, "/acme/actions/run/retry", "POST", { run: third });
    expect(webRefused.status).toBe(409);
    expect(await webRefused.text()).toContain("there is nothing to retry: load the page again to see what is ready");
    const signedOut = await actionAs(null, "/acme/actions/run/retry", "POST", { run: third });
    expect(signedOut.status).toBe(302);
    expect(signedOut.headers.get("location")).toContain("/login?next=");
    await page.goto(`${APP}${await runPageOf(carol, 2)}`);
    await expect(page.getByText("Passed", { exact: true }).first()).toBeVisible();
    await expect(page.getByRole("button", { name: /^Retry build \d+$/ })).toHaveCount(0);
    // The page of the commit has the run that is not ended.
    await page.goto(`${ORG}/projects/finance/commits/carol/columns/${carol}`);
    const build = page.getByRole("region", { name: /^Build \d+$/ });
    const retryOfCommit = build.getByRole("button", { name: /^Retry build \d+$/ });
    await expect(build).toContainText(`Run ${String(third)}`);
    await expect(retryOfCommit).toHaveCount(0);
    // A person stops the run, on its page.
    await page.goto(`${APP}${await runPageOf(carol, 3)}`);
    await page.getByRole("button", { name: "Stop", exact: true }).click();
    await expect(page.getByRole("main")).toContainText("alice@example.com stopped this run");
    await expect(page.getByRole("button", { name: /^Retry build \d+$/ })).toBeEnabled();
    await page.goto(`${ORG}/projects/finance/commits/carol/columns/${carol}`);
    await expect(retryOfCommit).toBeEnabled();
    await local.run(
      `DELETE FROM runs WHERE id = ${String(third)};
       UPDATE builds SET site = '${String(passed?.["site"])}' WHERE "commit" = '${carol}'`,
    );
  });

  await step("the volume, the captions and the speed of a viewer stay in another build of the video", async () => {
    const frame = page.frameLocator("iframe");
    const volume = frame.getByRole("slider", { name: "Volume" });
    const captions = frame.locator(".controls .captions");
    /** Opens the video of the draft `draft`, and gives the frame of its player. */
    const open = async (draft: string): Promise<Frame> => {
      await page.goto(preview(draft, "two-columns"));
      await expect(frame.locator("main")).toHaveAttribute("data-working", "false", { timeout: 120_000 });
      const player = page.frames().find((one) => one.url().startsWith(`${ORG}/s/`));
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

  await step(
    "the link of a video of a draft, with a sign-in, stays on the app, has the top bar, and the frame of its video",
    async () => {
      const link = preview("bob/columns", "two-columns");
      await page.goto(link);
      expect(page.url()).toBe(link);
      await plays(page);
      const bar = page.locator(".aula-top-bar");
      await expect(bar).toBeVisible();
      await expect(bar.getByRole("button", { name: "alice@example.com" })).toBeVisible();
      await expect(page.frameLocator("iframe").locator(".aula-top-bar")).toHaveCount(0);
      await expect(bar.getByRole("link", { name: "Home", exact: true })).toHaveAttribute("href", "/");
      // The way up has the project and the draft, and the arrow goes to the draft. The frame has no way up.
      const up = page.getByRole("navigation", { name: "Up" });
      await expect(up).toHaveText("Project finance/bob/columns");
      const draftPage = "/acme/projects/finance/drafts/bob/columns";
      const arrow = up.getByRole("link", { name: "Up to bob/columns", exact: true });
      await expect(arrow).toHaveAttribute("href", draftPage);
      await expect(up.getByRole("link", { name: "bob/columns", exact: true })).toHaveAttribute("href", draftPage);
      const inFrame = page.frameLocator("iframe");
      await expect(inFrame.locator(".up-link")).toHaveCount(0);
      // Its playlist has the videos of this revision. Each link is that of the page of the video in the web app.
      const videos = inFrame.locator(".playlist a");
      await expect(videos).toHaveCount(2);
      for (const [at, video] of ["two-columns", "two-columns-short"].entries())
        await expect(videos.nth(at)).toHaveAttribute("href", preview("bob/columns", video));
      const player = page.frames().find((one) => one.url().includes("/acme/s/"));
      expect(player?.url()).toMatch(new RegExp(`^${ORG}/s/[0-9a-f]+/two-columns/$`));
      // One click goes from the video to the page that has Publish, and one click from there to the
      // project, with no menu, also on a phone.
      const desktop = page.viewportSize();
      for (const width of [1280, 375]) {
        await page.setViewportSize({ width, height: 740 });
        await page.goto(link);
        await arrow.click();
        await page.waitForURL(`${APP}${draftPage}`);
        await page.goto(link);
        await expect(bar).toContainText("Draft, not published");
        // One line, also on a phone.
        expect((await bar.boundingBox())?.height).toBeLessThanOrEqual(49);
        await bar.getByRole("link", { name: "Review and publish", exact: true }).click();
        await page.waitForURL(`${ORG}/projects/finance/drafts/bob/columns`);
        await expect(page.getByRole("button", { name: PUBLISH })).toBeVisible();
        await expect(bar.getByRole("link", { name: "Review and publish" })).toHaveCount(0);
        await bar.getByRole("link", { name: "Project finance", exact: true }).click();
        await page.waitForURL(`${ORG}/projects/finance/drafts`);
        await expect(page.getByRole("heading", { level: 1, name: "finance", exact: true })).toBeVisible();
      }
      if (desktop != null) await page.setViewportSize(desktop);
    },
  );

  await step("a time in Changes opens the video at its paragraph, and the player loads one time", async () => {
    const player = page.frameLocator("iframe");
    const controls = player.locator("main");
    let players = 0;
    const count = (request: Request): void => {
      if (request.isNavigationRequest() && request.url().startsWith(`${ORG}/s/`) && request.redirectedFrom() == null)
        players += 1;
    };
    page.on("request", count);
    await page.goto(`${ORG}/projects/finance/history/2`);
    const loaded = loads;
    const link = page
      .getByRole("region", { name: "Changes" })
      .locator('a[href$="/videos/two-columns?at=a-bank-in-two-columns.2"]');
    const video = (await link.getAttribute("href"))?.split("?")[0] ?? "";
    await link.click();
    await expect(page).toHaveURL(new RegExp(`${video}$`));
    await expect(controls).toHaveAttribute("data-working", "false", { timeout: 120_000 });
    await expect(controls).toHaveAttribute("data-playback", "paused");
    await player.locator("html").evaluate((html) => {
      html.dataset["mark"] = "the first load";
    });
    // The button **New issue** has the paragraph of the position.
    await press(player.getByRole("button", { name: "New issue", exact: true }), player);
    const dialog = page.getByRole("dialog", { name: "New issue" });
    await expect(dialog).toContainText("“So the gap between them is the equity.”");
    // The dialog shows some milliseconds before it takes the focus: a key goes to the player until then.
    await expect(dialog.getByRole("textbox", { name: "What must change?" })).toBeFocused();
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
    await expect(controls).toHaveAttribute("data-working", "false", { timeout: 120_000 });
    await expect(player.locator("html")).toHaveAttribute("data-mark", "the first load");
    await expect(page).toHaveURL(new RegExp(`${video}$`));
    expect([players, loads]).toEqual([1, loaded]);
    // Back, then forward: one load, and the video starts at its start.
    await page.goBack();
    await expect(link).toBeVisible();
    await page.goForward();
    await expect(controls).toHaveAttribute("data-working", "false", { timeout: 120_000 });
    await expect(controls.locator(".time")).toContainText("0:00 /");
    expect([players, loads]).toEqual([2, loaded]);
    page.off("request", count);
    // Next shows the other video of the same version, and the arrow goes to the version.
    await page.getByRole("link", { name: "Next: Two Columns Short", exact: true }).click();
    await page.waitForURL(`${ORG}/projects/finance/history/2/videos/two-columns-short`);
    await page.getByRole("link", { name: "Up to Version 2", exact: true }).click();
    await page.waitForURL(`${ORG}/projects/finance/history/2`);
    await page.goto(video.startsWith("/") ? `${APP}${video}` : video);
    await expect(controls).toHaveAttribute("data-working", "false", { timeout: 120_000 });
    // The next steps have no kept setting.
    await player.locator("html").evaluate(() => {
      localStorage.clear();
    });
  });

  await step(
    "Next shows the next video of the playlist, and the bar of a published video opens its project",
    async () => {
      const desktop = page.viewportSize();
      const bar = page.getByRole("navigation", { name: "Up" });
      const next = page.getByRole("link", { name: /^Next: / });
      const content = page.getByRole("main");
      for (const width of [1920, 375]) {
        await page.setViewportSize({ width, height: 900 });
        await page.goto(published("two-columns"));
        const loaded = loads;
        await expect(bar).toHaveText("Project finance");
        await next.click();
        await page.waitForURL(published("two-columns-short"));
        // The last video of the playlist.
        await expect(next).toHaveCount(0);
        expect(loads).toBe(loaded);
        await page.reload();
        await expect(page).toHaveURL(published("two-columns-short"));
        await expect(next).toHaveCount(0);
        await bar.getByRole("link", { name: "Project finance", exact: true }).click();
        await page.waitForURL(`${ORG}/projects/finance`);
        await content.getByRole("link", { name: /Two Columns(?! Short)/ }).click();
        await page.waitForURL(published("two-columns"));
      }
      if (desktop != null) await page.setViewportSize(desktop);
    },
  );

  await step("a person writes an issue on a paragraph from the player, goes to it, and closes the issue", async () => {
    await page.goto(published("two-columns"));
    const issues = page.getByRole("region", { name: "Issues", exact: true });
    await expect(issues).toContainText("No open issue");
    const frame = await page.locator("iframe").getAttribute("src");
    /** The size of the player. Its place is another matter: a reload keeps the scroll position of the page. */
    const sizeOf = async (): Promise<readonly (number | null | undefined)[]> => {
      const box = await page.locator("iframe").boundingBox();
      return [box?.width, box?.height];
    };
    const size = await sizeOf();
    const player = page.frameLocator("iframe");
    const controls = player.locator("main");
    await expect(controls).toHaveAttribute("data-working", "false", { timeout: 120_000 });
    await controls.locator(".play").click();
    await expect(controls).toHaveAttribute("data-playback", "playing");
    // The video stops, and the dialog has the paragraph of its position.
    await press(player.getByRole("button", { name: "New issue", exact: true }), player);
    const written = page.getByRole("dialog", { name: "New issue" });
    await expect(controls).toHaveAttribute("data-playback", "paused");
    await expect(written).toContainText("“A bank owns loans. On the other side, it owes deposits.”");
    await expect(written.getByRole("button", { name: "The sentence before" })).toBeDisabled();
    // The dialog leaves the video free, and its arrows move the video.
    await expect(controls.locator(".play")).toBeInViewport();
    const first = await controls.locator(".time").innerText();
    await written.getByRole("button", { name: "The next sentence" }).click();
    await expect(written).toContainText("“So the gap between them is the equity.”");
    await expect(controls.locator(".time")).not.toHaveText(first);
    const text = written.getByRole("textbox", { name: "What must change?" });
    await text.fill(" ");
    await written.getByRole("button", { name: "Save" }).click();
    await expect(written).toContainText("Write a text.");
    await text.fill("Say what equity is.");
    await written.getByRole("button", { name: "Save" }).click();
    await expect(written).toHaveCount(0);
    expect((await tool(bearer, "issues", { address: "acme/finance" })).text).toContain("Say what equity is.");
    // The list has the text of the issue, and not the paragraph.
    await expect(issues).toContainText("Say what equity is.");
    await expect(issues).not.toContainText("So the gap between them is the equity.");
    // The paragraph of the list moves the video: the button **New issue** then has it.
    const second = await controls.locator(".time").innerText();
    await press(player.getByRole("button", { name: "New issue", exact: true }), player);
    await written.getByRole("button", { name: "The sentence before" }).click();
    await expect(controls.locator(".time")).not.toHaveText(second);
    await page.keyboard.press("Escape");
    await expect(written).toHaveCount(0);
    const before = await controls.locator(".time").innerText();
    await issues.getByRole("button", { name: /^Go to / }).click();
    await expect(controls.locator(".time")).not.toHaveText(before);
    await expect(controls).toHaveAttribute("data-playback", "paused");
    await press(player.getByRole("button", { name: "New issue", exact: true }), player);
    await expect(written).toContainText("“So the gap between them is the equity.”");
    await expect(text).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(written).toHaveCount(0);
    await issues.getByRole("button", { name: MORE_ABOUT_ISSUE }).click();
    await page.getByRole("menuitem", { name: "Close" }).click();
    const dialog = page.getByRole("dialog", { name: "Close this issue" });
    const why = dialog.getByRole("textbox", { name: "Why do you close it?" });
    const close = dialog.getByRole("button", { name: "Close issue" });
    await why.fill(" ");
    await close.click();
    await expect(dialog).toContainText("Write a text.");
    await why.fill("The next chapter says it.");
    await close.click();
    await expect(dialog).toHaveCount(0);
    await expect(issues).toContainText("No open issue");
    // The choice Closed shows the closed issue with its answer. The search finds it there.
    await issues.getByRole("tab", { name: /^Closed\s*1$/ }).click();
    await issues.getByRole("searchbox", { name: "Search issues" }).fill("next CHAPTER");
    await expect(issues.locator("mark")).toHaveText(["next", "chapter"]);
    await expect(issues).toContainText("Say what equity is.");
    await expect(issues).toContainText("The next chapter says it.");
    await expect(issues.getByRole("button", { name: /^Go to / })).toHaveCount(1);
    await expect(issues.getByRole("button", { name: MORE_ABOUT_ISSUE })).toHaveCount(0);
    await issues.getByRole("button", { name: "Clear the search" }).click();
    await issues.getByRole("tab", { name: /^Open/ }).click();
    await expect(issues).not.toContainText("Say what equity is.");
    // The video does not load again.
    expect(await page.locator("iframe").getAttribute("src")).toBe(frame);

    // More issues than the window can show: the player keeps its size, and the page scrolls to the last one.
    await local.run(`INSERT INTO issues (id, project, link_id, chapter, number, paragraph, "commit", text, created_by, platform, created_at)
       WITH RECURSIVE k(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM k WHERE i < 20)
       SELECT 'many-' || i, project, link_id, chapter, number, paragraph, "commit", 'Issue ' || i, created_by, platform, created_at
       FROM issues, k WHERE text = 'Say what equity is.'`);
    await page.reload();
    // They are on one paragraph, so the list has it one time.
    const rows = issues.getByRole("button", { name: MORE_ABOUT_ISSUE });
    const go = issues.getByRole("button", { name: /^Go to / });
    await expect(go).toHaveCount(1);
    await expect(rows).toHaveCount(20);
    expect(await sizeOf()).toEqual(size);
    await expect(rows.last()).not.toBeInViewport();
    expect(
      await issues
        .getByRole("list")
        .first()
        .evaluate((list) => list.scrollHeight === list.clientHeight),
    ).toBe(true);
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await expect(rows.last()).toBeInViewport();
    // A paragraph moves the page to the video, and the button below the video goes back to the same place.
    await go.evaluate((button) => button.scrollIntoView());
    const place = await page.evaluate(() => window.scrollY);
    await go.click();
    await expect.poll(async () => (await page.locator("iframe").boundingBox())?.y).toBe(0);
    const back = issues.getByRole("button", { name: "Back to the issue", exact: true });
    await expect(back).toBeFocused();
    await expect(back).toBeInViewport();
    await back.click();
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(place);
    await expect(go).toBeFocused();
    await expect(back).toHaveCount(0);
    await local.run("DELETE FROM issues WHERE id LIKE 'many-%'");
  });

  await step(
    "the tab Issues has the open and the closed issues, and a row opens the video at its sentence",
    async () => {
      await page.goto(`${ORG}/projects/finance`);
      await page.getByRole("tab", { name: "Issues", exact: true }).click();
      await expect(page.getByText("No open issue", { exact: true })).toBeVisible();
      await page.getByRole("tab", { name: "Closed 1" }).click();
      const issues = page.getByRole("region", { name: "Issues", exact: true });
      await expect(issues).toContainText("Say what equity is.");
      await expect(issues).toContainText("The next chapter says it.");
      await expect(page).toHaveURL(`${ORG}/projects/finance/issues?view=closed`);
      await local.run("UPDATE issues SET closed_at = NULL, closed_by = NULL, closed_text = NULL");
      await page.getByRole("tab", { name: "Open", exact: true }).click();
      await expect(page.getByRole("tab", { name: "Issues, 1 open" })).toBeVisible();
      // The home page has the same number, and its link opens the tab.
      await page.goto(ORG);
      await section("finance").getByRole("link", { name: "1 open issue", exact: true }).click();
      await expect(page).toHaveURL(`${ORG}/projects/finance/issues`);
      await issues.getByRole("link", { name: /^Play \d+:\d\d Two Columns/ }).click();
      await expect(page).toHaveURL(published("two-columns"));
      const player = page.frameLocator("iframe");
      await expect(player.locator("main")).toHaveAttribute("data-working", "false", { timeout: 120_000 });
      await press(player.getByRole("button", { name: "New issue", exact: true }), player);
      await expect(page.getByRole("dialog", { name: "New issue" })).toContainText(
        "“So the gap between them is the equity.”",
      );
      await local.run("DELETE FROM issues");
    },
  );

  await step("the home page creates a project, and lists the published videos of each project", async () => {
    await page.goto(ORG);
    await page.getByRole("button", { name: "New project", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "New project" });
    const name = dialog.getByRole("textbox", { name: "Name", exact: true });
    const address = dialog.getByRole("textbox", { name: "Address", exact: true });
    const create = dialog.getByRole("button", { name: "Create project" });
    // The address follows the name until the person edits it.
    await name.fill("Segurança: training");
    await expect(dialog.getByText(`${new URL(APP).host}/acme/projects/seguranca-training`)).toBeVisible();
    await expect(address).toHaveCount(0);
    // An address that is used opens its field with the message.
    await name.fill("Finance");
    await create.click();
    await expect(address).toHaveAccessibleDescription("Another project has this address. Change it.");
    await expect(address).toBeFocused();
    await expect(address).toHaveValue("finance");
    await address.fill("");
    await create.click();
    await expect(address).toHaveAccessibleDescription(
      "The address is not correct: an address has 1 to 63 lowercase letters, digits, - and _, and starts with a letter or a digit.",
    );
    await address.fill("Safety");
    await name.fill("Safety training");
    await expect(address).toHaveValue("safety");
    await create.click();
    await page.waitForURL(`${ORG}/projects/safety`);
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
    expect((await tool(bearer, "list", {})).text).toContain("Safety training (acme/safety): no version yet");
    const noName = await actionAs(session, "/acme/actions/project/create", "POST", { address: "nameless", name: " " });
    expect(pageData(await noName.text())).toMatchObject({ props: { errors: { name: { code: "empty" } } } });

    await page.goto(ORG);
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
    await expect(firstWeekLink).toHaveAttribute("href", publishedOf("onboarding", "two-columns-short"));
    await expect(section("finance")).toContainText("2 videos");
    await expect(section("onboarding")).toContainText("1 video");
    await expect(section("Safety training")).toContainText("Nothing is published yet");
    await expect(section("Safety training").getByRole("link", { name: "0 open drafts", exact: true })).toBeVisible();

    // The home page also says how to connect an agent.
    await page.getByRole("button", { name: "Connect your agent" }).click();
    const connect = page.getByRole("dialog", { name: "Connect your agent" });
    await expect(connect.getByText(`${APP}/mcp`, { exact: true })).toBeVisible();
    const prompt = connect.getByText("List my projects in aula-cloud.", { exact: true });
    await expect(prompt).toBeVisible();
    // Each way to connect has a tab. The keyboard opens the second one, and the dialog opens again with the first one.
    const ofClaude = connect.getByRole("tab", { name: "Claude", exact: true });
    const ofTeam = connect.getByRole("tab", { name: "Claude Team", exact: true });
    await expect(ofClaude).toHaveAttribute("aria-selected", "true");
    await ofClaude.focus();
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("Enter");
    await expect(ofTeam).toHaveAttribute("aria-selected", "true");
    const connectors = connect.getByRole("link", { name: /^Open your connectors/ });
    await expect(connectors).toHaveAttribute("href", "https://claude.ai/customize/connectors/yours");
    await expect(connectors).toHaveAttribute("target", "_blank");
    await expect(connect.getByText(`${APP}/mcp`)).toHaveCount(0);
    await expect(prompt).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(connect).toBeHidden();
    await page.getByRole("button", { name: "Connect your agent" }).click();
    await expect(ofClaude).toHaveAttribute("aria-selected", "true");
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
      "In the aula-cloud project “finance” (address: acme/finance), rename the playlist “Finance” to “New name”. Show me the draft.",
    );
    await page.keyboard.press("Escape");
    await expect(renamePlaylist).toBeHidden();
    await expect(ofPlaylist).toBeFocused();
    // The menu of a video does not open the video. The one video of a project is in a playlist too.
    const onboardingSection = section("onboarding");
    await expect(onboardingSection.getByRole("button", { name: "More about the playlist Onboarding" })).toBeVisible();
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
      "In the aula-cloud project “onboarding” (address: acme/onboarding), make the MP4 file of the video “Your First Week” of the playlist “Onboarding”. Choose where to make it:",
    );
    // The two ways, and the rule of the agent.
    await expect(download.getByRole("columnheader")).toHaveText(["", "On the agent's computer", "On aula-cloud"]);
    for (const fact of ["With 8 GB of memory or more", "make_narration_url", "can make 4K"])
      await expect(download).toContainText(fact);
    await expect(download.getByRole("listitem")).toHaveCount(5);
    await page.keyboard.press("Escape");
    await expect(download).toBeHidden();
    await onboardingSection.getByRole("button", { name: "More about the video Your First Week" }).click();
    await page.getByRole("menuitem", { name: "Remove the video" }).click();
    const removeVideo = page.getByRole("dialog", { name: "Remove a video" });
    await expect(removeVideo).toContainText(
      "In the aula-cloud project “onboarding” (address: acme/onboarding), remove the video “Your First Week” of the playlist “Onboarding”. Show me the draft.",
    );
    expect(page.url()).toBe(ORG);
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
    expect(still).toMatch(new RegExp(`^/acme/s/[0-9a-f]{64}/two-columns/${stillHash}[.]png$`));
    expect((await readStill(still.replace(stillHash, "0".repeat(64)), `aula-session=${session}`)).status).toBe(404);
    expect((await readStill(still, "")).status).toBe(403);

    // The tab Settings changes the name of the project. Its address stays.
    await section("Safety training").getByRole("link", { name: "Safety training", exact: true }).click();
    await page.getByRole("tab", { name: "Settings", exact: true }).click();
    await page.waitForURL(`${ORG}/projects/safety/settings`);
    const general = page.getByRole("region", { name: "General" });
    const save = general.getByRole("button", { name: "Save" });
    await expect(save).toBeDisabled();
    await general.getByRole("textbox", { name: "Name" }).fill("Safety 2027");
    // An address of another project: the message is at the field, and nothing changes.
    const newAddress = general.getByRole("textbox", { name: "Address" });
    await expect(newAddress).toHaveValue("safety");
    await expect(general).toContainText(`${new URL(APP).host}/acme/projects/safety`);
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
    await page.goto(ORG);
    await expect(section("Safety training")).toHaveCount(0);
    await expect(section("Safety 2027").getByRole("link", { name: "Safety 2027", exact: true })).toHaveAttribute(
      "href",
      "/acme/projects/safety",
    );
    expect((await tool(bearer, "list", {})).text).toContain("Safety 2027 (acme/safety): no version yet");

    // A page that throws in its render stops the web app with the error screen of the player and
    // its bug report (#2266). Here the home page gets the component of another page: the check of
    // its props (`resolve` of aula-inertia/react) refuses them.
    await page.route(ORG, async (route) => {
      const answer = await route.fetch();
      const body = (await answer.text()).replace('"component":"Videos"', '"component":"Run"');
      await route.fulfill({ response: answer, body });
    });
    await page.goto(ORG);
    await page.unroute(ORG);
    const crash = page.getByRole("alert");
    await expect(crash).toContainText("The app stopped because of an error.");
    const message = (await crash.locator(".message").textContent()) ?? "";
    expect(message).toMatch(/^the page Run got props that are not of its type: /);
    await crash.getByRole("button", { name: "Copy a bug report" }).click();
    await expect(crash.getByRole("button", { name: "Copied" })).toBeVisible();
    const report = await page.evaluate(() => navigator.clipboard.readText());
    expect(report).toMatch(/^## aula bug report\n\n- aula-cloud: \d+\.\d+\.\d+\n/);
    expect(report).toContain(`- page: ${ORG}\n`);
    expect(report).toContain(`\`\`\`text\n${message}\n`);
  });

  await step("an agent asks for the MP4 file of a video, and a person downloads it", async () => {
    const start = Date.now();
    const small = { link: publishedOf("onboarding", "two-columns-short"), height: 720, fps: 30 };
    const answer = await tool(bearer, "export", small);
    expect(answer.refused, answer.text).toBe(false);
    const [, id, run] = /^download (\d+) \(.*\), run (\d+)\. /.exec(answer.text) ?? [];
    await page.goto(`${ORG}/projects/onboarding/downloads?download=${String(id)}`);
    const row = page.getByRole("row", { name: /Your First Week/ });
    // The page loads its rows again while the work runs.
    await expect(row).toContainText(/Ready, [\d.]+ MB/, { timeout: 60_000 });
    console.log(`the MP4 file took ${String(Date.now() - start)} ms`);
    await expect(row).toContainText("v1");
    await expect(row).toContainText("Daniel, 720p, 30 fps");
    await expect(row).toContainText("alice@example.com's agent");
    const state = await tool(bearer, "run", { run: Number(run) });
    expect(state.text).toContain(`run ${String(run)} of download ${String(id)} (`);
    expect(state.text).toContain(": passed");
    const given = await tool(bearer, "download", { id: Number(id) });
    expect(given.refused, given.text).toBe(false);
    // The link of the agent needs no sign-in: this request has no cookie.
    const film = await fetch(given.text.split("\n").at(-1) ?? "");
    expect(film.status).toBe(200);
    expect(film.headers.get("content-disposition")).toBe('attachment; filename="two-columns-short.mp4"');
    const linked = join(temp.path, `${String(id)}.mp4`);
    await writeFile(linked, Buffer.from(await film.arrayBuffer()));
    expect(streamsOf(linked)).toEqual(["h264,video", "aac,audio", "mov_text,subtitle"]);
    // An equal request gives the same download, and starts no run.
    const again = await tool(bearer, "export", small);
    expect(again.text).toMatch(new RegExp(`^download ${String(id)} .*, run ${String(run)}\\. The file is ready\\. `));
    const downloads = page.waitForEvent("download");
    await row.getByRole("link", { name: "Download the file of Your First Week" }).click();
    const download = await downloads;
    expect(download.suggestedFilename()).toBe("two-columns-short.mp4");
    // The picture, the sound and the captions.
    expect(streamsOf(await download.path())).toEqual(["h264,video", "aac,audio", "mov_text,subtitle"]);
    // The page of the video has the same dialog as its menu. The prompt of a video of a draft has its commit.
    const prompt = page.getByRole("dialog", { name: "Download video" });
    await page.goto(`${ORG}/projects/onboarding`);
    await page.getByRole("link", { name: videoCard("Your First Week") }).click();
    await page.waitForURL(publishedOf("onboarding", "two-columns-short"));
    for (const commit of [null, firstWeek]) {
      if (commit != null) await page.goto(`${ORG}/projects/onboarding/revisions/1/videos/two-columns-short/first-week`);
      const url = page.url();
      await page.getByRole("button", { name: "Download video" }).click();
      const at = commit == null ? "" : ` at the commit ${commit}`;
      await expect(prompt).toContainText(
        `make the MP4 file of the video “Your First Week”${at}. Choose where to make it:`,
      );
      expect(page.url()).toBe(url);
    }
  });

  await step("a visit whose page data misses a prop shows the error screen with the page and the prop", async () => {
    // The server sends the Drafts page without its `branches`: the parser of the page in `cloudApp`
    // refuses the props, and the web app stops with the error screen, not a crash deep in React.
    await page.goto(`${ORG}/projects/finance`);
    await page.route(`${ORG}/projects/finance/drafts`, async (route) => {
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
    await page.unroute(`${ORG}/projects/finance/drafts`);
  });

  await step("an error answer to an Inertia visit is a page of the app, not plain text", async () => {
    // A page of the app that answers 404 to an Inertia visit gives the Error page, in the shell
    // with the top bar and the same status, not plain text that Inertia shows in a modal.
    await page.goto(`${ORG}/projects/safety`);
    const moved = "WHERE org = (SELECT org FROM org_addresses WHERE address = 'acme')";
    await local.run(`UPDATE project_addresses SET address = 'safety-moved' ${moved} AND address = 'safety'`);
    const loaded = loads;
    const answer = page.waitForResponse((response) => response.url() === `${ORG}/projects/safety/drafts`);
    await page.getByRole("tab", { name: /^Drafts, \d+ open$/ }).click();
    expect((await answer).status()).toBe(404);
    await page.waitForURL(`${ORG}/projects/safety/drafts`);
    const bar = page.locator(".aula-top-bar");
    await expect(bar).toBeVisible();
    await expect(bar.getByRole("link", { name: "Projects", exact: true })).toHaveAttribute("href", "/acme");
    await expect(bar.getByRole("button", { name: "alice@example.com" })).toBeVisible();
    await expect(page.getByRole("main").getByRole("heading", { name: "Error 404" })).toBeVisible();
    await expect(page.getByRole("main")).toContainText("There is no project safety.");
    await expect(page.locator("dialog#inertia-error-dialog")).toHaveCount(0);
    expect(loads).toBe(loaded);
    // A request that is not an Inertia visit keeps the plain text answer.
    const plain = await fetch(`${ORG}/projects/safety`, { headers: { Cookie: `aula-session=${session}` } });
    expect(plain.status).toBe(404);
    expect(plain.headers.get("content-type")).toBe("text/plain; charset=utf-8");
    expect(await plain.text()).toBe("there is no project safety");

    await local.run(`UPDATE project_addresses SET address = 'safety' ${moved} AND address = 'safety-moved'`);

    // An archived project has no rename, and a restored one keeps its name.
    const archive = async (): Promise<number> =>
      (await actionAs(session, "/acme/actions/project/archive", "POST", { address: "safety" })).status;
    expect(await archive()).toBe(303);
    const rename = { address: "safety", name: "Closed", newAddress: "closed", back: "/acme" };
    expect((await actionAs(session, "/acme/actions/project/rename", "POST", rename)).status).toBe(403);
    await local.run("UPDATE projects SET archived_by = NULL, archived_at = NULL WHERE name = 'Safety 2027'");
    expect((await tool(bearer, "list", {})).text).toContain("Safety 2027 (acme/safety): ");
    expect(await archive()).toBe(303);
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

  await step("the page of a run shows a line of its log while it runs", async () => {
    gitOk(work, "switch", "-c", "frank/log", base);
    const theme = await readFile(join(work, "theme.ts"), "utf8");
    // It prints a line, then works for a time.
    const code = 'console.log("<b>a line of the code</b>");\nfor (let left = 1e10; left > 0; left--);\n';
    await writeFile(join(work, "theme.ts"), `import "@beff/aula";\n${theme}\n${code}`);
    gitOk(work, "commit", "-am", "a slow theme");
    gitOk(work, "push", "origin", "frank/log");
    await page.goto(`${APP}${await runPageOf(gitOk(work, "rev-parse", "HEAD"), 1)}`);
    const steps = page.getByRole("region", { name: "Steps" });
    await expect(steps.getByText("<b>a line of the code</b>", { exact: true })).toBeVisible({ timeout: 180_000 });
    await expect(steps.getByRole("button", { name: /^build running/ })).toBeVisible();
    await expect(page.getByRole("status")).toHaveText(/^Running/);
    // The build ends: the page has the last lines, and no step runs.
    await expect(page.getByRole("status")).toHaveText(/^Passed/, { timeout: 180_000 });
    await steps.getByRole("button", { name: /^build passed/ }).click();
    await expect(steps).toContainText(/built \d+ videos?/);
    await page.goto(`${ORG}/projects/finance/drafts/frank/log`);
    await page.getByRole("button", { name: /^More about/ }).click();
    await page.getByRole("menuitem", { name: "Close" }).click();
    await page.waitForURL(`${ORG}/projects/finance/drafts`);
  });

  await step("a draft and a version in code mode show their commit, code changes, commits and builds", async () => {
    const bob = commits["bob/columns"] ?? "";
    await page.goto(`${ORG}/projects/finance/drafts`);
    const row = page.getByRole("row").filter({ hasText: "bob/columns" });
    await expect(row).toContainText("bob/columns");
    await expect(page.getByRole("row").filter({ hasText: "broken" })).toContainText("Failed");
    await row.click();
    await page.waitForURL(`${ORG}/projects/finance/drafts/bob/columns`);
    await expect(page.getByRole("main").locator("p").getByText(bob.slice(0, 7))).toBeVisible();
    const diff = page.getByRole("region", { name: "Code changes" });
    await expect(diff).toContainText("aula.json");
    await expect(diff).toContainText("Two Columns by Bob");
    // The row of a run opens the page of the run. The last row is the first run.
    await page.getByRole("tab", { name: "Runs Code mode", exact: true }).click();
    await page
      .getByRole("main")
      .getByRole("link", { name: /^Run \d+$/ })
      .last()
      .click();
    await page.waitForURL(`${APP}${await runPageOf(bob, 1)}`);
    await page.goBack();
    // The row of a commit opens its page.
    await page.getByRole("tab", { name: /^Commits/ }).click();
    const draftCommits = page.getByRole("region", { name: "Commits", exact: true });
    await expect(draftCommits.getByRole("link", { name: "bob/columns", exact: true })).toHaveAttribute(
      "href",
      `/acme/projects/finance/commits/bob/columns/${bob}`,
    );
    await expect(draftCommits.getByRole("link", { name: "All commits of the branch", exact: true })).toHaveAttribute(
      "href",
      "/acme/projects/finance/commits/bob/columns",
    );
    await draftCommits.getByRole("link", { name: "bob/columns", exact: true }).click();
    await page.waitForURL(`${ORG}/projects/finance/commits/bob/columns/${bob}`);
    // A version has the runs of the build of its draft.
    await page.goto(`${ORG}/projects/finance/history/1`);
    await page.getByRole("tab", { name: "Runs Code mode", exact: true }).click();
    await expect(
      page
        .getByRole("main")
        .locator(`a[href="${await runPageOf(base, 1)}"]`)
        .first(),
    ).toBeVisible();
  });

  await step("the Code tab shows the files, and its tab Commits opens the page of the commits", async () => {
    await page.goto(`${ORG}/projects/finance`);
    await page.getByRole("tab", { name: "Code Code mode", exact: true }).click();
    await page.waitForURL((url) => url.pathname.startsWith("/acme/projects/finance/tree"));
    await expect(page.getByRole("main").getByRole("link", { name: "aula.json", exact: true })).toBeVisible();
    await page.getByRole("tab", { name: "Commits", exact: true }).click();
    await page.waitForURL(`${ORG}/projects/finance/commits/main`);
    await expect(page.getByRole("main").getByRole("link", { name: "two columns", exact: true }).first()).toBeVisible();
  });

  await step(
    "Publish in the web app requires a new review after main moves, and the version page shows what it changed",
    async () => {
      const original = commits["bob/columns"] ?? "";
      const previous = main();
      await page.goto(`${ORG}/projects/finance/drafts/bob/columns`);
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
      expect((await draftOf("finance", "bob/columns")).split("\n")[0]).toContain("Bob's title (bob/columns)");
      await page.goto(`${ORG}/projects/finance/drafts`);
      const renamedRow = page.getByRole("row").filter({ hasText: "bob/columns" });
      await expect(renamedRow).toContainText("Bob's title");
      await expect(renamedRow).toContainText("bob/columns");
      await page.goto(`${ORG}/projects/finance/drafts/bob/columns`);
      await expect(page.getByLabel("Title of the version")).toHaveCount(0);
      // The draft has version 1 only. Version 2 is published.
      const moved =
        "Version 2 is not in this draft. Ask your agent to update the draft, then review its changes again.";
      await expect(page.getByText(moved)).toBeVisible();
      await expect(page.getByRole("button", { name: PUBLISH })).toBeDisabled();
      // Giving the new main as the base cannot bypass the check of the reviewed pair.
      expect(await publishAs(session, { address: "finance", branch: "bob/columns", commit: original })).toEqual({
        action: "publish",
        why: { code: "missing", version: 2 },
      });
      expect(main()).toBe(previous);
      gitOk(work, "switch", "bob/columns");
      gitOk(work, "merge", "-m", "Merge main", previous);
      const bob = gitOk(work, "rev-parse", "HEAD");
      // A page of the video stays open while the next revision comes.
      await using watching = {
        page: await page.context().newPage(),
        [Symbol.asyncDispose]: () => watching.page.close(),
      };
      await watching.page.goto(preview("bob/columns", "two-columns"));
      const status = watching.page.getByRole("status").filter({ hasText: "Revision" });
      await expect(status).toHaveText("Revision 1Newest");
      gitOk(work, "push", "origin", "bob/columns");
      await expect(watching.page.getByText("This is revision 1 of 2.")).toBeVisible({
        timeout: 30_000,
      });
      await expect
        .poll(async () => await draftOf("finance", "bob/columns"), { timeout: 180_000, intervals: [2000] })
        .toContain(" from version 2");
      const next = watching.page.getByRole("link", { name: "Watch revision 2", exact: true });
      await expect(next).toHaveAttribute(
        "href",
        `${new URL(ORG).pathname}/projects/finance/revisions/2/videos/two-columns/bob/columns`,
        {
          timeout: 30_000,
        },
      );
      await expect(watching.page).toHaveURL(preview("bob/columns", "two-columns"));
      await page.reload();
      await expect(page.getByRole("region", { name: "Code changes" })).toContainText("Two Columns by Bob");
      // The draft now has the newest version, so only an open comment stops Publish.
      await step("an open comment on a draft stops Publish until a person closes it with a text", async () => {
        await page.goto(`${ORG}/projects/finance/drafts/bob/columns`);
        const publish = page.getByRole("button", { name: PUBLISH });
        await expect(publish).toBeEnabled();
        await page.getByRole("tab", { name: "Comments", exact: true }).click();
        await expect(page.getByText("No open comment", { exact: true })).toBeVisible();
        const started = page.getByRole("dialog", { name: "Comment on the draft" });
        await page.getByRole("button", { name: "New comment" }).click();
        await started.getByRole("textbox", { name: "Comment" }).fill("Is the title right?");
        await started.getByRole("button", { name: "Save" }).click();
        await expect(started).toHaveCount(0);
        const comments = page.getByRole("region", { name: "Comments", exact: true });
        await expect(comments).toContainText("Is the title right?");
        await expect(publish).toBeDisabled();
        await expect(page.getByRole("tab", { name: "Comments, 1 open", exact: true })).toBeVisible();
        // The text next to Publish opens the tab.
        await page.getByRole("tab", { name: "Changes", exact: true }).click();
        await page.getByRole("link", { name: "1 open comment", exact: true }).click();
        await comments.getByRole("button", { name: MORE_ABOUT_COMMENT }).click();
        await page.getByRole("menuitem", { name: "Close" }).click();
        const dialog = page.getByRole("dialog", { name: "Close this comment" });
        await dialog.getByRole("textbox", { name: "Why do you close it?" }).fill("Yes, Bob asked for it.");
        await dialog.getByRole("button", { name: "Close comment" }).click();
        await expect(dialog).toHaveCount(0);
        // The comment is in the other option now. The option that the list shows has the focus.
        const closed = comments.getByRole("tab", { name: /^Closed\s*1$/ });
        await expect(comments.getByRole("tab", { name: /^Open/ })).toBeFocused();
        await expect(comments.getByText("Is the title right?")).toHaveCount(0);
        await closed.click();
        await expect(comments).toContainText("Yes, Bob asked for it.");
        await comments.getByRole("button", { name: MORE_ABOUT_COMMENT }).click();
        await expect(page.getByRole("menuitem")).toHaveText(["Open again"]);
        await page.keyboard.press("Escape");
        await expect(page.getByRole("menuitem")).toHaveCount(0);
        await expect(publish).toBeEnabled();
        // The comment button on the video of the draft writes on the draft too. The page stays on the video, and shows
        // the comment below it.
        const video = `${ORG}/projects/finance/revisions/2/videos/two-columns/bob/columns`;
        await page.goto(video);
        const player = page.frameLocator("iframe");
        await expect(player.locator("main")).toHaveAttribute("data-working", "false", { timeout: 120_000 });
        await press(player.getByRole("button", { name: "Comment on the draft", exact: true }), player);
        const text = started.getByRole("textbox", { name: "Comment" });
        await expect(text).toBeFocused();
        const sentence = started.getByRole("group", { name: "Sentence" });
        await expect(sentence).toContainText(/\d+:\d\d.*A bank in two columns.*“A bank owns loans\..*”/);
        await page.keyboard.type("Say what a loan is.");
        // The dialog leaves the video free.
        await expect(player.locator(".play")).toBeInViewport();
        await player.locator(".play").click();
        await expect(player.locator("main")).toHaveAttribute("data-playback", "playing");
        await started.getByRole("button", { name: "Save" }).click();
        await expect(started).toHaveCount(0);
        await expect(page).toHaveURL(video);
        // The text has only the words of the person. The row has the revision, the time and the sentence as data.
        const below = page.getByRole("region", { name: "Comments on the draft", exact: true });
        await expect(below.getByText("Say what a loan is.", { exact: true })).toBeVisible();
        await expect(below).toContainText("Revision 2");
        await expect(below.getByRole("button", { name: /^Go to \d+:\d\d$/ })).toBeVisible();
        await expect(player.locator("main")).toHaveAttribute("data-working", "false");
        await page.goto(`${ORG}/projects/finance/drafts/bob/columns`);
        await expect(publish).toBeDisabled();
        await page.getByRole("link", { name: "1 open comment", exact: true }).click();
        await expect(comments).toContainText("Say what a loan is.");
        await expect(comments).toContainText(
          /Revision 2.*Say what a loan is\..*\d+:\d\d\s*Two Columns by Bob.*A bank owns loans\./,
        );
        await comments.getByRole("button", { name: MORE_ABOUT_COMMENT }).click();
        await page.getByRole("menuitem", { name: "Close" }).click();
        await dialog.getByRole("textbox", { name: "Why do you close it?" }).fill("The next chapter says it.");
        await dialog.getByRole("button", { name: "Close comment" }).click();
        await expect(dialog).toHaveCount(0);
        await expect(publish).toBeEnabled();
      });
      await publishesIn("pt-BR", {
        page,
        session,
        draft: `${ORG}/projects/finance/drafts/bob/columns?tab=comments`,
        video: `${ORG}/projects/finance/revisions/2/videos/two-columns/bob/columns`,
        says: "Publicado como versão 3",
      });
      await expect(page.getByText("Published as version 3")).toBeVisible();
      expect(page.url()).toBe(`${ORG}/projects/finance/drafts/bob/columns?tab=comments`);
      await expect(page.getByRole("button", { name: PUBLISH })).toHaveCount(0);
      // A published draft has no Close.
      await page.getByRole("button", { name: "More about Bob's title" }).click();
      await expect(page.getByRole("menuitem")).toHaveText(["Rename", "Info"]);
      await page.keyboard.press("Escape");
      await page.goto(`${ORG}/projects/finance/history/3`);
      await expect(page.getByRole("heading", { level: 1, name: "Version 3", exact: true })).toBeVisible();
      // The changes of one video say their version, and one click opens the project.
      const up = page.locator(".aula-top-bar").getByRole("link", { name: "Project finance", exact: true });
      await page
        .getByRole("region", { name: "Changes", exact: true })
        .getByRole("link", { name: "Two Columns by Bob", exact: true })
        .click();
      await page.waitForURL(`${ORG}/projects/finance/history/3/changes/${linkIdOf("finance", "two-columns")}`);
      await expect(page.getByRole("main").getByRole("link", { name: "version 3", exact: true })).toHaveAttribute(
        "href",
        "/acme/projects/finance/history/3",
      );
      await up.click();
      await page.waitForURL(`${ORG}/projects/finance`);
      await page.goto(`${ORG}/projects/finance/history/3`);
      await expect(page.getByRole("region", { name: "Changes", exact: true })).toBeVisible();
      // The version page has the tabs of the draft page, and links to the draft by its name.
      await expect(page.getByRole("main").getByRole("link", { name: "Bob's title", exact: true })).toHaveAttribute(
        "href",
        "/acme/projects/finance/drafts/bob/columns",
      );
      await page.getByRole("tab", { name: "Videos", exact: true }).click();
      await expect(
        page
          .getByRole("region", { name: "Videos", exact: true })
          .getByRole("link", { name: "Watch Two Columns by Bob", exact: true }),
      ).toBeVisible();
      const third = mainVersion(work);
      expect(await runsOf(financeId, third.commit)).toEqual([]);
      expect(third.parents).toEqual([previous, bob]);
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
      expect(await title(published("two-columns"), session)).toBe("Two Columns by Bob");
      // A publish makes no build: the videos are those of the build of the draft.
      const { text: ofProject } = await tool(bearer, "project", { address: "acme/finance" });
      // The line after the commit is the state of that build.
      const [ofMain = "", build = ""] = ofProject.split("\n").slice(1);
      expect(ofMain).toBe(`  main @${third.commit}`);
      expect(build.split(": ")[0]).toBe(
        `  passed ${await numbersOf(financeId, bob, (await runsOf(financeId, bob)).length)}`,
      );
      expect(ofProject).toContain(`
  2 published videos:
    two-columns "Two Columns by Bob": ${published("two-columns")}
    two-columns-short "Two Columns Short": ${published("two-columns-short")}
`);
      await page.goto(ORG);
      await expect(section("finance").getByRole("link", { name: videoCard("Two Columns by Bob") })).toHaveAttribute(
        "href",
        published("two-columns"),
      );

      // The History tab lists the three versions, newest first, and each opens its page.
      await page.goto(`${ORG}/projects/finance/history`);
      const versions = page.getByRole("list", { name: "Versions" }).getByRole("listitem");
      await expect(versions).toHaveCount(3);
      await expect(versions.nth(0)).toContainText(/Version 3.*from the draft Bob's title/s);
      await expect(versions.nth(1)).toContainText(/Version 2.*from the draft a newer version/s);
      await expect(versions.nth(2)).toContainText(/Version 1.*from the draft two columns/s);
      await versions.nth(1).getByRole("link", { name: "Version 2", exact: true }).click();
      await page.waitForURL(`${ORG}/projects/finance/history/2`);
      await expect(page.getByRole("heading", { name: "Version 2", exact: true })).toBeVisible();
      await up.click();
      await page.waitForURL(`${ORG}/projects/finance/history`);

      // The published draft stays on the Drafts page.
      await page.goto(`${ORG}/projects/finance/drafts`);
      await page.getByRole("tab", { name: /^Published/ }).click();
      await expect(page.getByRole("row").filter({ hasText: "bob/columns" })).toBeVisible();
      expect(refOf(work, "refs/archive/bob/columns/published-3")).toBe(bob);

      // The top bar of a published video has only the link to its project.
      await page.goto(published("two-columns"));
      expect(page.url()).toBe(published("two-columns"));
      await plays(page);
      // The watch page is the top bar and the player: the narrators are in the source.
      await expect(page.getByRole("button", { name: "Update narration for this commit" })).toHaveCount(0);
      await expect(page.getByText("Prebuilt voices")).toHaveCount(0);
      const bar = page.locator(".aula-top-bar");
      await expect(up).toHaveAttribute("href", "/acme/projects/finance");
      await expect(bar).not.toContainText("Draft");
      // A video of a published draft says so, with the link of the draft.
      await page.goto(preview("bob/columns", "two-columns"));
      await expect(bar).toContainText("Draft, published");
      await expect(bar.getByRole("link", { name: "Up to Bob's title", exact: true })).toHaveAttribute(
        "href",
        "/acme/projects/finance/drafts/bob/columns",
      );
    },
  );

  await step("remote names a new project, and refuses a name for one that exists", async () => {
    const named = { address: "acme/handbook", name: "Team handbook" };
    const made = await tool(bearer, "remote", named);
    expect(made.refused, made.text).toBe(false);
    expect(made.text).toContain(`Git URL: ${ORG}/git/handbook.git`);
    expect((await tool(bearer, "list", {})).text).toContain("Team handbook (acme/handbook): no version yet");
    const again = await tool(bearer, "remote", { ...named, name: "Another name" });
    expect(again.refused).toBe(true);
    expect(again.text).toContain("the project acme/handbook exists already: call remote with no name");
    await remoteGit(bearer, "handbook");
    expect((await tool(bearer, "list", {})).text).toContain("Team handbook (acme/handbook): ");
  });

  await step("Publish refuses a draft without the newest version", async () => {
    const merge = main();
    const refused = await publishAs(session, {
      address: "finance",
      branch: "carol/columns",
      commit: commits["carol/columns"] ?? "",
    });
    expect(refused).toEqual({ action: "publish", why: { code: "missing", version: expect.any(Number) } });
    expect(main()).toBe(merge);
  });

  await step("a draft that replaces a video shows one added and one removed, and Watch plays each one", async () => {
    const replaced = "alice/replaced";
    await branch(replaced, main(), async () => {
      await edit("aula.json", linkIdOf("finance", "two-columns-short"), linkIdOf("finance", "the-gap"));
      await edit("aula.json", '"localId": "two-columns-short"', '"localId": "the-gap"');
      await edit("aula.json", '"Two Columns Short"', '"The Gap"');
    });
    const line = "1 video added, 1 removed, 1 unchanged.";
    await expect
      .poll(async () => await draftOf("finance", replaced), { timeout: 180_000, intervals: [2000] })
      .toContain(`  changes from version 3: ${line}\n`);
    const removed = `${ORG}/projects/finance/history/3/videos/two-columns-short`;
    expect(await draftOf("finance", replaced)).toContain(
      `    added the-gap "The Gap": ${preview(replaced, "the-gap")}\n    removed two-columns-short "Two Columns Short": ${removed}\n`,
    );
    for (const [group, name, video] of [
      ["Added", "The Gap", preview(replaced, "the-gap")],
      ["Removed", "Two Columns Short", removed],
    ] as const) {
      await page.goto(`${ORG}/projects/finance/drafts/${replaced}`);
      await expect(page.getByRole("region", { name: "Changes", exact: true })).toContainText(line);
      const rows = page.getByRole("region", { name: group, exact: true }).getByRole("listitem", { name });
      await expect(rows).toHaveCount(1);
      await rows.getByRole("link", { name: "Watch", exact: true }).click();
      await page.waitForURL(video);
      await plays(page);
    }
  });

  await step("Close ends a draft: a push opens it again", async () => {
    expect(await draftOf("finance", "mute")).toContain("(mute) in acme/finance: revision 1 @");
    await page.goto(`${ORG}/projects/finance/drafts/mute`);
    await page.getByRole("button", { name: "More about mute" }).click();
    await page.getByRole("menuitem", { name: "Close" }).click();
    await page.waitForURL(`${ORG}/projects/finance/drafts`);
    await expect.poll(() => draftOf("finance", "mute")).toContain("\n  closed by alice@example.com at ");
  });

  await step("a person changes the address of a project, and the old links and clones work", async () => {
    await page.goto(`${ORG}/projects/onboarding`);
    await page.getByRole("tab", { name: "Settings", exact: true }).click();
    await page.getByRole("textbox", { name: "Address" }).fill("first steps");
    await page.getByRole("button", { name: "Save" }).click();
    await page.waitForURL(`${ORG}/projects/first-steps/settings`);
    await expect(page.getByRole("region", { name: "General" }).getByText("Saved.", { exact: true })).toBeVisible();
    await expect(page.getByRole("heading", { level: 1, name: "onboarding", exact: true })).toBeVisible();
    // Back skips the settings at the old address.
    await page.goBack();
    await expect(page.getByRole("tab", { name: "Videos", exact: true })).toHaveAttribute("aria-selected", "true");

    // A page and a video link of the old address open at the new one, with the path and the query.
    await page.goto(`${ORG}/projects/onboarding/history/1`);
    await page.waitForURL(`${ORG}/projects/first-steps/history/1`);
    await expect(page.getByRole("heading", { level: 1, name: "Version 1", exact: true })).toBeVisible();
    const ofDraft = "revisions/1/videos/two-columns-short/first-week";
    await page.goto(`${ORG}/projects/onboarding/${ofDraft}?at=a-bank-in-two-columns.2`);
    await page.waitForURL(`${ORG}/projects/first-steps/${ofDraft}`);
    await plays(page);
    // The link of a published video does not have the address.
    await page.goto(publishedOf("onboarding", "two-columns-short"));
    await plays(page);

    // The clone has the old address: a pull and a push work, and the push starts a build. Its voice
    // does not speak the new language, so the build ends at once.
    const { text } = await tool(bearer, "remote", { address: "acme/onboarding" });
    expect(text).toContain(`Git URL: ${ORG}/git/first-steps.git`);
    expect(gitOk(onboarding, "remote", "get-url", "origin")).toBe(`${ORG}/git/onboarding.git`);
    gitOk(onboarding, "fetch", "origin");
    gitOk(onboarding, "switch", "-c", "old-address", "origin/main");
    gitOk(onboarding, "pull", "origin", "main");
    const config = await readFile(join(onboarding, "aula.json"), "utf8");
    await writeFile(join(onboarding, "aula.json"), config.replace('"en"', '"pt-BR"'));
    gitOk(onboarding, "commit", "-am", "old address");
    gitOk(onboarding, "push", "origin", "old-address");
    await expect
      .poll(() => draftOf("first-steps", "old-address"), { timeout: 60_000, intervals: [500] })
      .toContain("the project is in pt-BR");

    // No other project gets the old address. Its project makes it the main one again.
    const refused = await actionAs(session, "/acme/actions/project/create", "POST", {
      address: "onboarding",
      name: "New",
    });
    expect(pageData(await refused.text())).toMatchObject({ props: { errors: { address: { code: "taken" } } } });
    const back = { address: "first-steps", name: "onboarding", newAddress: "onboarding", back: "/acme" };
    expect((await actionAs(session, "/acme/actions/project/rename", "POST", back)).status).toBe(303);
    await page.goto(`${ORG}/projects/first-steps`);
    await page.waitForURL(`${ORG}/projects/onboarding`);
  });

  await step("the web app archives a project", async () => {
    await page.goto(`${ORG}/projects/onboarding/settings`);
    // Archive with the name hides the project from the pages, refuses its pushes, and refuses a new project with its name.
    await page.getByRole("button", { name: "Archive project" }).click();
    const archiveDialog = page.getByRole("alertdialog");
    await archiveDialog.getByRole("textbox").fill("onboarding");
    // The danger button has its own fill for white text (ADR 37).
    await expectWhiteText(archiveDialog.getByRole("button", { name: "Archive project" }), "--aula-error-fill");
    await archiveDialog.getByRole("button", { name: "Archive project" }).click();
    await page.waitForURL(ORG);
    await expect(section("onboarding")).toBeHidden();
    await expect(section("finance")).toBeVisible();
    expect((await tool(bearer, "list", {})).text).toContain("ARCHIVED: ");
    const archived = await local.rows(
      `SELECT email, archived_at FROM projects JOIN people ON people.id = archived_by WHERE projects.id = '${onboardingId}'`,
    );
    expect(archived).toHaveLength(1);
    expect(archived[0]?.["email"]).toBe("alice@example.com");
    expect(String(archived[0]?.["archived_at"])).not.toBe("");

    // Its pages and links open for an organization admin, and so do the tools show and remote.
    for (const link of [
      `${ORG}/projects/onboarding`,
      publishedOf("onboarding", "two-columns-short"),
      `${ORG}/projects/onboarding/revisions/1/videos/two-columns-short/first-week`,
    ]) {
      const answer = await fetch(link, { redirect: "manual", headers: { Cookie: `aula-session=${session}` } });
      expect(answer.status, link).toBe(200);
    }
    const shown = await tool(bearer, "show", { links: [publishedOf("onboarding", "two-columns-short")] });
    expect(shown.refused, shown.text).toBe(false);
    expect(shown.text).toContain(", archived, published): ");
    const remote = await tool(bearer, "remote", { address: "acme/onboarding" });
    expect(remote.refused, remote.text).toBe(false);

    // A fetch works, a push is refused, and a new repository of the name is refused too.
    gitOk(onboarding, "fetch", "origin");
    gitOk(onboarding, "switch", "first-week");
    await writeFile(join(onboarding, "archived.txt"), "after archive\n");
    gitOk(onboarding, "add", ".");
    gitOk(onboarding, "commit", "-m", "after archive");
    const push = git(onboarding, "push", "origin", "first-week");
    expect(push.status).not.toBe(0);
    expect(push.output).toContain("the project acme/onboarding is archived");
    const duplicate = await actionAs(session, "/acme/actions/project/create", "POST", {
      address: "onboarding",
      name: "Onboarding",
    });
    expect(duplicate.status).toBe(200);
    expect(pageData(await duplicate.text())).toMatchObject({
      props: { errors: { address: { code: "takenByArchived" } } },
    });
  });

  await step("an organization admin chooses the archived projects, and plays a video of one", async () => {
    await page.goto(ORG);
    const choice = page.getByRole("tablist", { name: "Which projects" });
    await choice.getByRole("tab", { name: /^Archived/ }).click();
    await expect(section("onboarding").getByText(/^Archived by /)).toBeVisible();
    await expect(section("finance")).toBeHidden();
    await page.goto(publishedOf("onboarding", "two-columns-short"));
    await expect(page.getByRole("navigation", { name: "Up" }).getByText("Archived", { exact: true })).toBeVisible();
    await plays(page);
    await page.goto(ORG);
    await expect(section("finance")).toBeVisible();
    await expect(section("onboarding")).toBeHidden();
  });

  await step(
    "the tab Activity lists the actions of the person in all the projects, newest first, in pages",
    async () => {
      await page.goto(ORG);
      await page.getByRole("tab", { name: "Activity", exact: true }).click();
      await page.waitForURL(`${ORG}/activity`);
      // One list for each day.
      const rows = page.getByRole("list", { name: /^Activity, / }).getByRole("listitem");
      await expect(rows).toHaveCount(10);
      await expect(rows.first()).toContainText("alice@example.com archived the project onboarding");
      await expect(rows.first().getByRole("link")).toHaveAttribute("href", "/acme/projects/onboarding");
      const publishedRow = rows.filter({ hasText: "published the draft Bob's title in finance" });
      await expect(publishedRow).toHaveCount(1);
      await page.getByRole("button", { name: "Next page" }).click();
      await expect(rows.filter({ hasText: "archived the project onboarding" })).toHaveCount(0);
      await expect(page).toHaveURL(new RegExp(`^${ORG}/activity\\?cursor=`));
      await page.getByRole("button", { name: "Previous page" }).click();
      await publishedRow.getByRole("link").click();
      await page.waitForURL(`${ORG}/projects/finance/drafts/**`);
      await expect(page.getByRole("heading", { level: 1, name: "Bob's title", exact: true })).toBeVisible();
    },
  );

  await step(
    "an organization admin makes a project public, and a person with no sign-in watches a video by its link",
    async () => {
      await page.goto(`${ORG}/projects/finance`);
      const name = await page.getByRole("heading", { level: 1 }).innerText();
      /** Sets **Visibility** to `value`. */
      const setVisibility = async (value: "Private" | "Unlisted" | "Public"): Promise<void> => {
        await page.goto(`${ORG}/projects/finance/settings`);
        const select = page.getByRole("combobox", { name: "Visibility" });
        await select.click();
        await page.getByRole("option", { name: value, exact: true }).click();
        if (value !== "Private") {
          const word = value.toLowerCase();
          const [question, yes] = [`Make ${name} ${word}?`, `Make ${word}`];
          const asks = page.getByRole("alertdialog", { name: question });
          await asks.getByRole("button", { name: yes }).click();
          await expect(asks).toBeHidden();
        }
        await expect(select).toHaveText(value);
      };
      await setVisibility("Unlisted");
      await page.goto(`${ORG}/projects/finance`);
      await expect(page.getByText("Unlisted", { exact: true })).toBeVisible();
      await page.goto(published("two-columns"));
      await page.getByRole("button", { name: "Share", exact: true }).click();
      const share = page.getByRole("dialog", { name: /^Share / });
      await expect(share).toContainText("Anyone with the link can watch.");
      const link = new URL(published("two-columns")).pathname;
      expect(link).toMatch(/^\/acme\/v\/[\w-]{22}$/);
      await expect(share).toContainText(`${APP}${link}`);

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
      await expect(stranger.page.locator(`a[href*="/acme/projects/"]`)).toHaveCount(0);
      await expect(
        stranger.page.frameLocator("iframe").getByRole("button", { name: "New issue", exact: true }),
      ).toHaveCount(0);
      expect(await stranger.page.content()).not.toContain("@example.com");
      expect(await context.cookies()).toEqual([]);
      expect(failed).toEqual([]);

      // The code of **Share** shows the player in a page of another site.
      const code = /<iframe .*<\/iframe>/s.exec(await share.innerText())?.[0] ?? "";
      expect(code).toContain(`src="${ORG}/embed/${link.slice("/acme/v/".length)}"`);
      const another = createServer((_request, response) => {
        response.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
        response.end(`<!doctype html><title>Another site</title>${code}`);
      });
      await using elsewhere = await listening(another);
      // The page of the player comes late: its box is dark. Then its scripts come late: the picture of the video shows.
      const html = Promise.withResolvers<undefined>();
      const scripts = Promise.withResolvers<undefined>();
      await context.route(`${ORG}/embed/**`, async (route) => {
        await html.promise;
        await route.continue();
      });
      await context.route(/\/aula-npm\/.*\.js$/, async (route) => {
        await scripts.promise;
        await route.continue();
      });
      await stranger.page.goto(elsewhere.url, { waitUntil: "commit" });
      const box = stranger.page.locator("iframe");
      await expect(box).toHaveCSS("background-color", "rgb(17, 17, 17)");
      const size = await box.boundingBox();
      html.resolve(undefined);
      const embedded = stranger.page.frameLocator("iframe");
      const picture = embedded.locator(".splash-still img");
      await expect(picture).toBeVisible();
      await expect.poll(() => picture.evaluate((image: HTMLImageElement) => image.naturalWidth)).toBeGreaterThan(0);
      expect(await box.boundingBox()).toEqual(size);
      scripts.resolve(undefined);
      await plays(stranger.page);
      await expect(picture).toHaveCount(0);
      await expect(embedded.getByRole("button", { name: "New issue", exact: true })).toHaveCount(0);
      expect(await embedded.locator("html").evaluate(() => window.origin)).toBe("null");
      await embedded.locator("main .fullscreen").click();
      await expect.poll(() => embedded.locator("html").evaluate(() => document.fullscreenElement != null)).toBe(true);
      await stranger.page.evaluate(() => document.exitFullscreen());
      // The player fills the frame, and its aula button opens the page of the full video in a new window. From there, the aula button goes
      // to the homepage of aula.
      const edges = await embedded.locator(".player").evaluate((player) => {
        const { left, top, right, bottom } = player.getBoundingClientRect();
        return [left, top, window.innerWidth - right, window.innerHeight - bottom];
      });
      expect(edges).toEqual([0, 0, 0, 0]);
      await context.route("https://lucasavila00.github.io/**", (route) => route.fulfill({ body: "aula" }));
      const opened = context.waitForEvent("page");
      await embedded.locator(".player").hover();
      await embedded.getByRole("link", { name: "Open the full video" }).click();
      const full = await opened;
      await expect(full).toHaveURL(`${APP}${link}`);
      await expect(full.locator("iframe")).toBeVisible();
      await plays(full);
      const homepage = context.waitForEvent("page");
      await full.frameLocator("iframe").locator(".player").hover();
      await full.frameLocator("iframe").getByRole("link", { name: "aula", exact: true }).click();
      const website = await homepage;
      await expect(website.locator("body")).toHaveText("aula");
      await website.close();
      await full.close();

      // The page of the other site chooses the chapter, in the URL of the frame and with a message.
      type Asked = { chapter: string } | { chapterNumber: number };
      const seek = embedded.getByRole("slider", { name: "Seek" });
      const position = () => seek.inputValue().then(Number);
      const opens = async (query: string, atLoad: Asked | null | undefined) => {
        await box.evaluate(
          (old: HTMLIFrameElement, [src, message]) => {
            const frame = document.createElement("iframe");
            frame.style.cssText = old.style.cssText;
            if (message != null)
              frame.addEventListener("load", () => {
                frame.contentWindow?.postMessage({ type: "aula-chapter", ...message }, "*");
              });
            frame.src = src;
            old.replaceWith(frame);
          },
          [`${ORG}/embed/${link.slice("/acme/v/".length)}${query}`, atLoad] as const,
        );
        await expect(embedded.locator("main")).toHaveAttribute("data-working", "false", { timeout: 120_000 });
        await expect(embedded.locator("main")).toHaveAttribute("data-playback", "paused");
      };
      const moves = (chosen: Asked) =>
        box.evaluate((frame: HTMLIFrameElement, message) => {
          frame.contentWindow?.postMessage({ type: "aula-chapter", ...message }, "*");
        }, chosen);
      await opens("?chapter=a-bank-in-two-columns", null);
      await expect.poll(position).toBeGreaterThan(0);
      const chapterStart = await position();
      await moves({ chapterNumber: 0 });
      await expect.poll(position).toBe(0);
      await moves({ chapter: "a-bank-in-two-columns" });
      await expect.poll(position).toBe(chapterStart);
      // The messages come in order: when the last one moved the video, the ones before it did nothing.
      await moves({ chapterNumber: 0 });
      await moves({ chapter: "no-such-chapter" });
      await moves({ chapterNumber: 2 });
      await expect.poll(position).toBe(0);
      await moves({ chapterNumber: 1 });
      await expect.poll(position).toBe(chapterStart);
      await expect(embedded.locator("main")).toHaveAttribute("data-playback", "paused");
      await opens("?chapterNumber=1", null);
      await expect.poll(position).toBe(chapterStart);
      // The `load` event is enough, and the message wins over the query.
      await opens("?chapterNumber=0", { chapter: "a-bank-in-two-columns" });
      await expect.poll(position).toBe(chapterStart);
      for (const query of ["?chapter=no-such-chapter", "?chapterNumber=2", "?chapterNumber=0"]) {
        await opens(query, null);
        expect(await position(), query).toBe(0);
      }
      expect(await context.cookies()).toEqual([]);
      expect(failed).toEqual([]);

      // The links with an address sign in.
      for (const closed of [`${ORG}/projects/finance`, preview("maria/two-columns", "two-columns")]) {
        const answer = await fetch(closed, { redirect: "manual" });
        expect(answer.status, closed).toBe(302);
        expect(answer.headers.get("location"), closed).toMatch(/^\/login\?next=/);
      }

      // Private closes the link: it signs in, as the link of a key that does not exist.
      await setVisibility("Private");
      for (const path of [link, "/acme/v/no-such-key"]) {
        const answer = await fetch(`${APP}${path}`, { redirect: "manual" });
        expect([answer.status, answer.headers.get("location")]).toEqual([
          302,
          `/login?next=${encodeURIComponent(path)}`,
        ]);
      }

      // Public: the same link, from the page of the project.
      await setVisibility("Public");
      await page.getByRole("button", { name: "Share", exact: true }).click();
      const shareProject = page.getByRole("dialog", { name: /^Share / });
      await expect(shareProject).toContainText("Anyone can find and watch the published videos.");
      await expect(shareProject).toContainText(`${ORG}/projects/finance`);
      await stranger.page.goto(ORG);
      const panel = stranger.page.getByRole("listitem", { name: `Project ${name}`, exact: true });
      await expect(stranger.page.getByRole("link", { name: "Sign in", exact: true })).toBeVisible();
      await panel.locator(`a[href="${link}"]`).first().click();
      await expect(stranger.page).toHaveURL(`${APP}${link}`);
      await plays(stranger.page);
      await stranger.page.goto(ORG);
      await panel.getByRole("link", { name, exact: true }).click();
      await expect(stranger.page).toHaveURL(`${ORG}/projects/finance`);
      await expect(stranger.page.getByRole("heading", { level: 1, name })).toBeVisible();
      await expect(stranger.page).toHaveTitle(name);
      await expect(stranger.page.getByRole("button", { name: /^More about / })).toHaveCount(0);
      await expect(stranger.page.locator(`a[href="${link}"]`).first()).toBeVisible();
      const still = stranger.page.locator(`img[src^="${link}/"]`).first();
      await expect.poll(() => still.evaluate((image: HTMLImageElement) => image.naturalWidth)).toBeGreaterThan(0);
      await stranger.page.locator(`a[href="${link}"]`).first().click();
      await expect(stranger.page).toHaveURL(`${APP}${link}`);
      await plays(stranger.page);
      await expect(stranger.page.getByRole("link", { name: `Project ${name}`, exact: true })).toHaveAttribute(
        "href",
        "/acme/projects/finance",
      );
      await expect(stranger.page.getByRole("link", { name: "Sign in", exact: true })).toBeVisible();
      expect(await context.cookies()).toEqual([]);
      expect(failed).toEqual([]);

      await setVisibility("Private");
      const closed = await fetch(`${ORG}/projects/finance`, { redirect: "manual" });
      expect(closed.headers.get("location")).toMatch(/^\/login\?next=/);
    },
  );

  await step(
    "an organization admin makes a person an organization admin, who archives a project, and takes the role back",
    async () => {
      // Bob signs in before he is an organization admin, and his browser stays open.
      const other = await browser.newContext();
      await using _closeOther = { [Symbol.asyncDispose]: () => other.close() };
      const bobSession = await webSession(other, "bob");
      const [alice, bob] = [await personId("alice@example.com"), await personId("bob@example.com")];
      const project = { address: "first-tries", name: "First tries" };
      expect((await actionAs(bobSession, "/acme/actions/project/create", "POST", project)).status).toBe(303);
      const bobPage = await other.newPage();

      // As a writer, he has no tab People, and the server refuses the page.
      const noPeople =
        "The role Admin is necessary to see the people and change a role. An organization admin can give it.";
      await bobPage.goto(ORG);
      const bobTabs = bobPage.getByRole("tablist", { name: "Home tabs" }).getByRole("tab");
      await expect(bobTabs).toHaveText(["Projects", /^Drafts/, /^Issues/, "Activity", "Narration", "Settings"]);
      expect((await bobPage.goto(`${ORG}/people`))?.status()).toBe(403);
      await expect(bobPage.getByText(noPeople)).toBeVisible();
      // On the settings of a project he sees only what he can change.
      await bobPage.goto(`${ORG}/projects/first-tries/settings`);
      const archive = bobPage.getByRole("button", { name: "Archive project" });
      await expect(bobPage.getByRole("textbox", { name: "Address" })).toBeVisible();
      await expect(archive).toHaveCount(0);
      await expect(bobPage.getByRole("combobox", { name: "Visibility" })).toHaveCount(0);
      const setRole = (as: string, person: string, role: string) =>
        actionAs(as, "/acme/actions/people/role", "POST", { person, role });
      const refusedArchive = async () => {
        const answer = await actionAs(bobSession, "/acme/actions/project/archive", "POST", { address: "finance" });
        expect(answer.status).toBe(403);
        expect(await answer.text()).toContain("The role Admin is necessary to archive a project.");
      };
      await refusedArchive();
      const refusedRole = await setRole(bobSession, bob, "admin");
      expect(refusedRole.status).toBe(403);
      expect(await refusedRole.text()).toContain(noPeople);

      // Alice is the owner: only a transfer changes her role. She makes Bob an organization admin.
      await page.goto(ORG);
      await page.getByRole("tab", { name: "People Organization admin", exact: true }).click();
      await page.waitForURL(`${ORG}/people`);
      await expect(page.getByRole("row").filter({ hasText: "alice@example.com" })).toContainText("Owner");
      await expect(roleOf(page, "alice@example.com")).toHaveCount(0);
      expect((await setRole(session, alice, "writer")).status).toBe(403);
      await roleOf(page, "bob@example.com").click();
      await page.getByRole("option", { name: "Admin", exact: true }).click();
      await expect(roleOf(page, "bob@example.com")).toHaveText("Admin");

      // The browser of Bob archives a project with no new sign-in.
      await bobPage.goto(`${ORG}/projects/first-tries/settings`);
      await archive.click();
      const dialog = bobPage.getByRole("alertdialog");
      await dialog.getByRole("textbox").fill("First tries");
      await dialog.getByRole("button", { name: "Archive project" }).click();
      await bobPage.waitForURL(ORG);
      await expect(bobPage.getByRole("listitem", { name: "Project First tries", exact: true })).toHaveCount(0);

      await roleOf(page, "bob@example.com").click();
      await page.getByRole("option", { name: "Writer", exact: true }).click();
      await expect(roleOf(page, "bob@example.com")).toHaveText("Writer");
      await refusedArchive();
    },
  );

  await step("a project in Portuguese and one in Spanish build and play, each with the voice of aula", async () => {
    // The project finance is in English, and its draft george plays with the voice of aula.
    const others = [
      { name: "language-pt-br", language: "pt-BR", voice: "aula/dora-pt" },
      { name: "language-es", language: "es", voice: "aula/jorge" },
    ] as const;
    const linkOfDraft = (name: string) => `${ORG}/projects/${name}/revisions/1/videos/${name}/first`;
    for (const { name } of others) {
      gitShellOk(temp.path, (await remoteGit(bearer, name)).command);
      const project = join(temp.path, name);
      await cp(join(FIXTURES, name, name), join(project, name), { recursive: true });
      // One chapter, and no theme of its own: the narrator is the voice of aula for the language.
      const config: { playlists: { videos: { chapters: string[] }[] }[] } = JSON.parse(
        await readFile(join(FIXTURES, name, "aula.json"), "utf8"),
      );
      for (const video of config.playlists.flatMap(({ videos }) => videos)) video.chapters.splice(1);
      await writeFile(join(project, "aula.json"), `${JSON.stringify(config, null, 2)}\n`);
      await writeFile(join(project, "theme.ts"), "export default {};\n");
      await writePackage(project, cloud, name);
      gitOk(project, "switch", "-c", "first");
      gitOk(project, "add", ".");
      gitOk(project, "commit", "-m", "first");
      gitOk(project, "push", "origin", "first");
    }
    for (const { name, language, voice } of others) {
      await expect
        .poll(async () => (await draftOf(name, "first")).includes(BUILDING), { timeout: 90_000, intervals: [1000] })
        .toBe(false);
      expect(await draftOf(name, "first")).toContain(linkOfDraft(name));
      const { start } = await videoPage(linkOfDraft(name), session);
      expect(start.player).toMatchObject({ language, narrator: voice, voices: [{ id: voice }] });
      await page.goto(linkOfDraft(name));
      await plays(page);
    }
  });

  await step(
    "limits: a push and a retry over the limit are refused, the same push under it builds, and a token over the limit is refused",
    async () => {
      const email = "alice@example.com";
      const alice = await personId(email);
      const limit = HIGH_LIMITS.buildsPerPersonPerHour;
      // Fill the database up to the limit with builds of alice in the last hour, in a project
      // with no address and no repository: a restart of the server with low limits stops the builds that run.
      await local.run("INSERT INTO projects (id, org, name) SELECT 'limits-fill', id, 'limits-fill' FROM orgs");
      await local.run(
        `WITH task AS (
           INSERT INTO tasks (project, kind, key)
           SELECT 'limits-fill', 'build', 'limits-fill@' || i FROM generate_series(1, ${String(limit)}) AS i
           RETURNING id, key
         ), build AS (
           INSERT INTO builds (task, "commit", subject) SELECT id, split_part(key, '@', 2), '' FROM task
         )
         INSERT INTO runs (task, asked_by, platform, state, report, created_at, queued_at, ended_at)
         SELECT id, '${alice}', 'mcp', 'failed', 'none', now(), now(), now() FROM task`,
      );
      const reachedAt = (shown: string) =>
        new RegExp(
          `Build limit reached: ${shown} builds in one hour for ${email}\\. Try again after \\d{4}-\\d\\d-\\d\\d \\d\\d:\\d\\d UTC\\. The page Settings of the Install Admin Panel has this limit: Builds per hour\\.`,
        );
      // For git and an agent. A page shows the number as the person writes it.
      const reached = reachedAt(String(limit));
      // A push over the limit changes nothing in git, and a fetch has no limit. From the commit of portuguese: under the
      // limit, its build runs and fails at once.
      gitOk(work, "switch", "-c", "limits/refused", commits["portuguese"] ?? "");
      await writeFile(join(work, "limits.txt"), "over the limit\n");
      gitOk(work, "add", "limits.txt");
      gitOk(work, "commit", "-m", "over the limit");
      const refusedPush = git(work, "push", "origin", "limits/refused");
      expect(refusedPush.status).not.toBe(0);
      expect(refusedPush.output).toMatch(new RegExp(`fatal: remote error: ${reached.source}`));
      gitOk(work, "fetch", "origin");
      expect(gitOk(work, "ls-remote", "origin", "refs/heads/limits/refused")).toBe("");
      // Retry counts too: no new run of the last build of portuguese, which failed.
      const failed = await runOf(financeId, commits["portuguese"] ?? "", 1);
      const runs = async () => (await local.rows("SELECT COUNT(*)::INT AS count FROM runs"))[0]?.["count"];
      const before = await runs();
      const overLimit = await tool(bearer, "retry", { run: failed });
      expect(overLimit.refused, overLimit.text).toBe(true);
      expect(overLimit.text).toMatch(reached);
      await page.goto(`${APP}${await runPageOf(commits["portuguese"] ?? "", 1)}`);
      await page.getByRole("button", { name: /^Retry build \d+$/ }).click();
      await expect(page.getByRole("alert")).toHaveText(reachedAt(limit.toLocaleString("en")));
      expect(await runs()).toBe(before);

      // Under the limit again (as after the hour), the same push passes: its build runs (and fails at the voice of
      // portuguese).
      await local.run("DELETE FROM tasks WHERE project = 'limits-fill'");
      await local.run("DELETE FROM projects WHERE id = 'limits-fill'");
      gitOk(work, "push", "origin", "limits/refused");
      const afterHour = gitOk(work, "rev-parse", "HEAD");
      commits["limits/refused"] = afterHour;
      await expect
        .poll(
          async () => {
            const now = await draftOf("finance", "limits/refused");
            return now.includes(BUILDING) ? "" : now;
          },
          { timeout: 90_000, intervals: [2000] },
        )
        .toContain(`@${afterHour}, pushed by alice@example.com\n  failed (`);
      expect(await draftOf("finance", "limits/refused")).toContain("the project is in pt-BR");

      // A write token of remote over the limit gets an error with the time: fill the
      // starts of the last hour up to the limit, as the builds above.
      const tokens = HIGH_LIMITS.gitTokensPerPersonPerHour;
      await local.run(`INSERT INTO starts (kind, person, at)
       WITH RECURSIVE k(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM k WHERE i < ${String(tokens)})
       SELECT 'token', '${alice}', now() FROM k`);
      const tokenRefused = await tool(bearer, "remote", { address: "acme/finance" });
      expect(tokenRefused.refused, tokenRefused.text).toBe(true);
      expect(tokenRefused.text).toContain(
        `Token limit reached: ${String(tokens)} write tokens in one hour for ${email}.`,
      );
      expect(tokenRefused.text).toMatch(/Try again after \d\d:\d\d\./);
    },
  );

  await step("Sign out ends the session at Keycloak too", async () => {
    // A deploy of a new version of aula-cloud changes the web app (#2244): a tab of the old
    // one does not render the props of the new server with its old code. Its next visit gets 409
    // and loads the page in full. The version of the pages is the version of aula.
    await page.goto(`${ORG}/projects/finance`);
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    const old = (await pageDataOf(ORG, session)).version;
    expect(old).toBe(VERSION);
    const deployed = old.replace(/\d+$/, (patch) => String(Number(patch) + 1));
    await installed.deploy(old, deployed);
    await expect.poll(async () => (await pageDataOf(ORG, session)).version, { timeout: 30_000 }).toBe(deployed);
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
    // post_logout_redirect_uri) and comes back to the first page of the app, which is of no organization.
    await expect(page.getByRole("link", { name: "Sign in", exact: true })).toBeVisible({ timeout: 30_000 });
    expect(page.url()).toBe(`${APP}/`);
    await expect(page.getByText("alice@example.com")).toHaveCount(0);
  });

  await step("a person with no sign-in opens the home page, and Sign in ends on their home page", async () => {
    const context = await browser.newContext();
    await using _close = { [Symbol.asyncDispose]: () => context.close() };
    const stranger = await context.newPage();
    const answer = await stranger.goto(ORG);
    expect(answer?.status()).toBe(200);
    expect(answer?.headers()["x-robots-tag"]).toBe("noindex");
    await expect(stranger.getByRole("heading", { level: 1, name: "aula-cloud", exact: true })).toBeVisible();
    expect(await context.cookies()).toEqual([]);
    await stranger.getByRole("link", { name: "Sign in", exact: true }).click();
    await stranger.locator("#username").fill("alice");
    await stranger.locator("#password").fill("alice");
    await stranger.locator("#kc-login").click();
    await stranger.waitForURL(ORG);
    await expect(stranger.getByRole("heading", { level: 1, name: "Projects", exact: true })).toBeVisible();
  });

  await step(
    "each other page and link sends the browser to sign-in, and a file of a site refuses a direct request",
    async () => {
      // With no session, the app sends the browser to /login with next.
      for (const link of [`${ORG}/people`, published("two-columns"), preview("maria/two-columns", "two-columns")]) {
        const path = new URL(link).pathname;
        const answer = await fetch(link, { redirect: "manual" });
        expect(answer.status, link).toBe(302);
        expect(answer.headers.get("location"), link).toBe(`/login?next=${encodeURIComponent(path)}`);
      }
      // A path that cannot exist needs no sign-in.
      expect((await fetch(`${APP}/none/none`, { redirect: "manual" })).status).toBe(404);
      // The server checks the sign-in before it reads the site: no cookie gets 403,
      // also for a site that does not exist.
      for (const path of [
        `/acme/s/${site}/two-columns/`,
        `/acme/s/${site}/two-columns/${"0".repeat(64)}`,
        "/acme/s/nosuchlinkxx/two-columns/",
      ]) {
        expect((await fetch(`${APP}${path}`)).status, path).toBe(403);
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
    await expect(player.locator("main")).toHaveAttribute("data-working", "false", { timeout: 120_000 });
    await expect(player.getByRole("alert")).toBeHidden();
    expect(page.frames().at(-1)?.url()).toMatch(/\?chapterNumber=1&paragraph=2$/);
  });
}
