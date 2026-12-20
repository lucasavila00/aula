import { mkdtempDisposable, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { expect } from "@playwright/test";

import {
  actionAs,
  aiCallsIn,
  CHAPTER,
  CLOUD_TEST_TIMEOUT,
  CONTRACT_ROWS,
  d1Execute,
  d1Rows,
  expectWhiteText,
  frameUrlOf,
  gitOk,
  mainVersion,
  mcpClient,
  openApp,
  published,
  r2Json,
  refOf,
  repositories,
  section,
  seed,
  signedToken,
  signInPage,
  storedPlayersIn,
  tool,
  tree,
  writerHtml,
} from "../cloud-flow.ts";
import { APP, MEDIA, r2Has, test, wrangler, wranglerDev } from "../cloud-setup.ts";
import { press } from "../controls.ts";
import { plays } from "../host-page.ts";
import { rpc, showInHost } from "../mcp-host.ts";

// aula-cloud end to end, the second of three tests (../cloud-flow.ts): the web app plays the
// builds and publishes them. It starts from the builds that tests/cloud.spec.ts makes, pushed in
// the same way: the first commit of the repository "finance" and the drafts of Bob, Carol (whose
// video asks the host to publish) and a broken chapter, and the repository "onboarding" with a
// draft of each row of the build contract. The web app signs in at Keycloak and plays a preview
// link in a frame with the cloud voice; the tool `watch` gives the card URL and the player lite
// plays it from another origin; the card of `show` in a host of MCP Apps (../mcp-host.ts) plays
// a video and refuses one with no cue; `publish` makes the first version of each repository and a
// second one of a new push; the web app shows the builds, retries a stopped build, and the tool
// retries a passed one.

const playerIdOf = (player: string): string =>
  new RegExp(`^${MEDIA}/public/player/([0-9a-f]{64})/lite\\.html$`).exec(player)?.[1] ?? "";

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

test("aula-cloud: the web app plays the builds, the cards of show play them, and publish makes versions", async ({
  browser,
  page,
  cloud,
}) => {
  test.setTimeout(CLOUD_TEST_TIMEOUT);
  await using temp = await mkdtempDisposable(join(tmpdir(), "aula-cloud-e2e-"));
  const { app, weights, source, onboardingSource } = await openApp(page, cloud, temp.path);
  const hostedSha256 = weights.sha256;
  await using dev = await wranglerDev(app, "wrangler-dev.log", cloud.host.url);
  const storedPlayers = () => storedPlayersIn(dev.log());
  const aiCalls = () => aiCallsIn(dev.log());
  // An MCP client of its own browser context: the web app signs in later in `page`.
  const clientBrowser = await browser.newContext();
  await using closeClientBrowser = { [Symbol.asyncDispose]: () => clientBrowser.close() };
  const { bearer, session } = await mcpClient(clientBrowser);
  const repos = repositories(temp.path, bearer);
  const { work, main, commits, edit, listed, preview, onboarding } = repos;
  let site = "";
  let cue = "";
  const { base, firstWeek, rowCommits } = await test.step("the app has the builds of the first test", () =>
    seed(repos, {
      bearer,
      temp: temp.path,
      source,
      onboardingSource,
      drafts: ["bob/columns", "carol/columns", "broken"],
      rows: CONTRACT_ROWS,
    }));

  // After the builds: the first Container start makes Docker change the machine's network, and
  // Chromium fails requests in flight with ERR_NETWORK_CHANGED, which stops the page load. The
  // cloud project preloads a filter of Chromium's network-change detector (playwright.config.ts);
  // signing in after the builds also keeps the browser idle while the Containers stop.
  await test.step("the web app signs in at Keycloak", async () => {
    await signInPage(page);
  });

  await test.step("the preview link of a commit stays on the app and plays in its frame", async () => {
    const link = preview("maria/two-columns", "two-columns");
    const target = await fetch(link, {
      redirect: "manual",
      headers: { Cookie: `aula-session=${session}` },
    });
    expect(target.status).toBe(200);
    const answer = await page.goto(link);
    expect(page.url()).toBe(link);
    expect(answer?.headers()["cross-origin-opener-policy"]).toBe("same-origin");
    expect(answer?.headers()["cross-origin-embedder-policy"]).toBe("require-corp");
    const bar = page.locator(".aula-top-bar");
    await expect(bar).toBeVisible();
    await expect(bar.getByRole("link", { name: "finance", exact: true })).toHaveAttribute("href", "/projects/finance");
    await expect(bar.locator('[aria-current="page"]')).toHaveText("Two Columns");
    const frame = await page.locator("iframe").getAttribute("src");
    if (frame == null) throw new Error("the video page has no frame");
    expect(frame).toMatch(new RegExp(`^${MEDIA}/s/[a-z2-7]+/two-columns/\\?grant=`));
    const hostRequests = cloud.host.requests.length;
    await plays(page);
    // The video plays with no request to aula's host.
    expect(cloud.host.requests.length).toBe(hostRequests);
    // The built site serves a Range request of a file of its tar and a 404 for a missing path.
    const id = /\/s\/([a-z2-7]+)\//.exec(frame)?.[1] ?? "";
    expect(id).not.toBe("");
    site = id;
    const path = `${MEDIA}/s/${id}/two-columns/aula-bundle.json`;
    const mediaCookie = (await page.context().cookies(path)).find((one) => one.name === "aula-media")?.value ?? "";
    expect(mediaCookie).not.toBe("");
    const headers = { Cookie: `aula-media=${mediaCookie}` };
    const ranged = await fetch(path, { headers: { ...headers, Range: "bytes=0-99" } });
    expect(ranged.status).toBe(206);
    const full = Buffer.from(await (await fetch(path, { headers })).arrayBuffer());
    expect(ranged.headers.get("content-range")).toBe(`bytes 0-99/${String(full.length)}`);
    expect(Buffer.from(await ranged.arrayBuffer()).equals(full.subarray(0, 100))).toBe(true);
    expect((await fetch(`${MEDIA}/s/${id}/not-in-the-site`, { headers })).status).toBe(404);
    // The build made every cue that its player asks for: a cue of no build is a 404.
    expect((await fetch(`${MEDIA}/s/${id}/aula-cue/${"0".repeat(64)}`, { headers })).status).toBe(404);
    const voice = await fetch(`${MEDIA}/s/${id}/aula-cloud-voice.json`, { headers });
    expect(voice.status).toBe(200);
    expect(await voice.json()).toEqual({
      voice: "cloud/voice:@cf/deepgram/aura-2-en:pandora",
      build: expect.any(String),
      cues: expect.arrayContaining([expect.stringMatching(/^[0-9a-f]{64}$/)]),
    });
  });

  await test.step("Cloud speaks the video from the cues of its build, to its end with captions, and calls no model", async () => {
    const calls = aiCalls().length;
    await page.goto(preview("maria/two-columns", "two-columns"));
    const frame = page.frameLocator("iframe");
    const player = frame.locator("main");
    await expect(player).toHaveAttribute("data-build", "done", { timeout: 120_000 });
    // The page of the site is the player full: it has the Narrator row.
    await press(frame.getByRole("button", { name: "Settings" }), frame);
    await expect(frame.getByRole("menuitem", { name: /^Narrator/ })).toBeVisible();
    await frame.getByRole("menuitem", { name: /^Narrator/ }).click();
    const dialog = frame.getByRole("dialog", { name: "Narrator" });
    const cueRequest = page.waitForRequest(/\/aula-cue\/[0-9a-f]{64}$/, { timeout: 120_000 });
    await dialog.getByRole("button", { name: /^Cloud/ }).click();
    await expect(dialog).toBeHidden();
    await expect(frame.locator(".build-tag .playing-voice")).toHaveText("voice cloud/voice", { timeout: 120_000 });
    cue = (await cueRequest).url().split("/").pop() ?? "";
    await expect(player).toHaveAttribute("data-build", "done", { timeout: 120_000 });
    await frame.locator("main .play").click();
    await expect(frame.locator("main .caption-text")).toHaveText(/\S/u, { timeout: 60_000 });
    await expect(player).toHaveAttribute("data-playback", "ended", { timeout: 120_000 });
    await expect(frame.getByRole("alert")).toBeHidden();
    expect(aiCalls().length).toBe(calls);
  });

  await test.step("the player of each row of the build contract plays its video with the cloud voice", async () => {
    for (const row of CONTRACT_ROWS) {
      const commit = rowCommits[row] ?? "";
      await page.goto(`${APP}/r/onboarding/@${commit}/two-columns-short/`);
      const frame = page.frameLocator("iframe");
      const player = frame.locator("main");
      await expect(player).toHaveAttribute("data-build", "done", { timeout: 120_000 });
      await press(frame.getByRole("button", { name: "Settings" }), frame);
      await frame.getByRole("menuitem", { name: /^Narrator/ }).click();
      const dialog = frame.getByRole("dialog", { name: "Narrator" });
      await dialog.getByRole("button", { name: /^Cloud/ }).click();
      await expect(dialog).toBeHidden();
      await expect(frame.locator(".build-tag .playing-voice")).toHaveText("voice cloud/voice", { timeout: 120_000 });
      await expect(player).toHaveAttribute("data-build", "done", { timeout: 120_000 });
      await frame.locator("main .play").click();
      // The first caption is enough: the row checks the contract, not the whole video.
      await expect(frame.locator("main .caption-text"), row).toHaveText(/\S/u, { timeout: 60_000 });
      await expect(frame.getByRole("alert")).toBeHidden();
    }
  });

  await test.step("watch gives the card URL of a video and its player: a page with no cookie reads them, another token gets 403", async () => {
    const result = await rpc(bearer, "tools/call", {
      name: "watch",
      arguments: { link: preview("maria/two-columns", "two-columns") },
    });
    expect(result["isError"], JSON.stringify(result)).not.toBe(true);
    const urls: unknown = result["structuredContent"];
    const card = String(Reflect.get(Object(urls), "site"));
    const player = String(Reflect.get(Object(urls), "player"));
    const token = new RegExp(`^${MEDIA}/card/([\\w-]+\\.[\\w-]+)/s/${site}/two-columns/$`).exec(card)?.[1] ?? "";
    expect(token, "the card URL has a token").not.toBe("");
    const aula = playerIdOf(player);
    expect(aula, player).not.toBe("");
    // A video of another commit with the same player bytes has the same player URL: a browser
    // keeps one engine.
    const sameBytes = await rpc(bearer, "tools/call", {
      name: "watch",
      arguments: { link: preview("bob/columns", "two-columns") },
    });
    expect(String(Reflect.get(Object(sameBytes["structuredContent"]), "player"))).toBe(player);
    const html = await (await openFile(card)).text();
    // The page of a video sets its base at the site root (`../` from `<video>/`): the player
    // files it names relative to that base are served at /card/<token>/s/<id>/assets/.
    const baseHref = /<base href="([^"]*)" \/>/.exec(html)?.[1];
    expect(baseHref, "the page of the video names the site root as its base").toBe("../");
    const asset = /(?:src|href)="([^"]*assets\/[^"]+\.js)"/.exec(html)?.[1] ?? "";
    expect(asset, "the page of the video loads a player file").not.toBe("");
    const assetUrl = new URL(asset, new URL(baseHref ?? "", card)).href;
    expect(assetUrl.startsWith(`${MEDIA}/card/${token}/s/${site}/assets/`), assetUrl).toBe(true);
    const assetBytes = Buffer.from(await (await openFile(assetUrl)).arrayBuffer());
    const bundle: unknown = await (await openFile(`${card}aula-bundle.json`)).json();
    expect(Reflect.get(Object(bundle), "title")).toBe("Two Columns");
    expect(await (await openFile(`${MEDIA}/card/${token}/s/${site}/aula-cloud-voice.json`)).json()).toEqual({
      voice: "cloud/voice:@cf/deepgram/aura-2-en:pandora",
      build: expect.any(String),
      cues: expect.arrayContaining([expect.stringMatching(/^[0-9a-f]{64}$/)]),
    });
    expect(cue).toMatch(/^[0-9a-f]{64}$/);
    expect(
      (await (await openFile(`${MEDIA}/card/${token}/s/${site}/aula-cue/${cue}`)).arrayBuffer()).byteLength,
    ).toBeGreaterThan(0);
    // The player files of the aula version, with no token: the same bytes, for every card.
    const playerFile = `${MEDIA}/public/player/${aula}/${assetUrl.slice(`${MEDIA}/card/${token}/s/${site}/`.length)}`;
    const shared = await openFile(playerFile);
    expect(shared.headers.get("cache-control")).toBe("public, max-age=31536000, immutable");
    expect(Buffer.from(await shared.arrayBuffer()).equals(assetBytes)).toBe(true);
    expect((await fetch(`${MEDIA}/public/player/${aula}/two-columns/index.html`)).status).toBe(404);
    // A changed token, an expired token and a token of another site get 403.
    const [payload = "", signature = ""] = token.split(".");
    const changed = `${payload}.${signature.startsWith("A") ? "B" : "A"}${signature.slice(1)}`;
    const now = Math.floor(Date.now() / 1000);
    const expired = signedToken({ kind: "media-card", site, exp: now - 60 });
    const otherSite = signedToken({ kind: "media-card", site: "nosuchlinkxx", exp: now + 3600 });
    const grantKind = signedToken({ kind: "media-session", site, exp: now + 3600 });
    for (const bad of [changed, expired, otherSite, grantKind]) {
      const answer = await fetch(`${MEDIA}/card/${bad}/s/${site}/two-columns/aula-bundle.json`, {
        headers: { Origin: "null" },
      });
      expect(answer.status).toBe(403);
    }
    // A token that the tests sign for this site works: the 403s above come from their claims.
    expect(
      (
        await fetch(
          `${MEDIA}/card/${signedToken({ kind: "media-card", site, exp: now + 3600 })}/s/${site}/two-columns/aula-bundle.json`,
        )
      ).status,
    ).toBe(200);
    // /s/<id>/ still needs the grant or the cookie.
    expect((await fetch(`${MEDIA}/s/${site}/two-columns/aula-bundle.json`)).status).toBe(403);
    expect((await fetch(`${MEDIA}/s/${site}/assets/${assetUrl.split("/assets/")[1] ?? ""}`)).status).toBe(403);
    // watch refuses a link that is not a video of the app.
    const other = "https://example.com/r/finance/two-columns/";
    const refused = await tool(bearer, "watch", { link: other });
    expect(refused.refused).toBe(true);
    expect(refused.text).toContain(`${other} is not a link of this app`);
  });

  await test.step("lite.html (the player lite) builds the video of watch in a blob: frame of a page of another origin, with no isolation; an expired token shows the error screen", async () => {
    const result = await rpc(bearer, "tools/call", {
      name: "watch",
      arguments: { link: preview("maria/two-columns", "two-columns") },
    });
    const card = String(Reflect.get(Object(result["structuredContent"]), "site"));
    const player = String(Reflect.get(Object(result["structuredContent"]), "player"));
    expect(player).toMatch(new RegExp(`^${MEDIA}/public/player/[0-9a-f]{64}/lite\\.html$`));
    const token = new RegExp(`^${MEDIA}/card/([\\w-]+\\.[\\w-]+)/s/`).exec(card)?.[1] ?? "";
    expect(token, "the card URL has a token").not.toBe("");
    // A page of a third origin, with no isolation headers, makes the frame as the card of show
    // does: a `blob:` document of lite.html with each URL absolute (no `<base>`) and the meta of
    // the video, in a sandbox of scripts only. Serve the host from a real loopback HTTP server: a
    // document whose response Playwright fulfills has no loopback address space, so Chrome's
    // Local Network Access check refuses its fetch of the media origin, also at loopback.
    const hostPage = (link: string): string => `<!DOCTYPE html>
<html><body><script type="module">
const player = ${JSON.stringify(player)};
const parsed = new DOMParser().parseFromString(await (await fetch(player)).text(), "text/html");
for (const node of parsed.querySelectorAll("[src], [href]")) {
  for (const name of ["src", "href"]) {
    const value = node.getAttribute(name);
    if (value != null) node.setAttribute(name, new URL(value, player).href);
  }
}
const meta = parsed.createElement("meta");
meta.name = "aula-site";
meta.content = ${JSON.stringify(link)};
parsed.head.prepend(meta);
const frame = document.createElement("iframe");
frame.setAttribute("sandbox", "allow-scripts");
frame.style.cssText = "width: 960px; height: 600px; border: 0";
const html = "<!doctype html>\\n" + parsed.documentElement.outerHTML;
frame.src = URL.createObjectURL(new Blob([html], { type: "text/html" }));
document.body.append(frame);
</script></body></html>`;
    const hostServer = createServer((request, response) => {
      const url = new URL(request.url ?? "/", "http://127.0.0.1");
      const expired = signedToken({ kind: "media-card", site, exp: Math.floor(Date.now() / 1000) - 60 });
      const link = url.pathname === "/expired" ? card.replace(token, expired) : card;
      response.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      response.end(hostPage(link));
    });
    await new Promise<void>((resolve) => {
      hostServer.listen(0, "127.0.0.1", resolve);
    });
    await using closeHost = {
      [Symbol.asyncDispose]: async () => {
        hostServer.closeAllConnections();
        await new Promise<void>((resolve) => {
          hostServer.close(() => {
            resolve();
          });
        });
      },
    };
    const address = hostServer.address();
    if (address == null || typeof address === "string") throw new Error("the card host has no port");
    const host = `http://127.0.0.1:${String(address.port)}`;
    await using context = await browser.newContext();
    const requests: string[] = [];
    context.on("request", (request) => {
      requests.push(request.url());
    });
    const viewer = await context.newPage();
    await viewer.goto(`${host}/`);
    const frame = viewer.frameLocator("iframe");
    const shown = frame.locator("main");
    await expect(shown).toHaveAttribute("data-build", "done", { timeout: 120_000 });
    // The player lite has only cloud/voice: no Narrator row in the settings menu (the player full
    // of the same build has it: the step "Cloud speaks the video").
    await press(frame.getByRole("button", { name: "Settings" }), frame);
    await expect(frame.getByRole("menuitem", { name: /^Narrator/ })).toBeHidden();
    await viewer.keyboard.press("Escape");
    await expect(frame.getByRole("alert")).toBeHidden();
    // The page registered no service worker, and made no request outside the media origin. The
    // card of show plays it to its end (the step "Play of a card plays the video in the card").
    expect(context.serviceWorkers()).toEqual([]);
    const outside = requests.filter(
      (url) =>
        !url.startsWith(`${MEDIA}/`) &&
        !url.startsWith(`${host}/`) &&
        !url.startsWith("blob:") &&
        !url.startsWith("data:"),
    );
    expect(outside).toEqual([]);
    // The player lite asked for no voice model file and no chunk of the code that reads it.
    expect(requests.filter((url) => url.includes(hostedSha256) || /\/assets\/weights-[\w-]+\.js$/.test(url))).toEqual(
      [],
    );
    // A card whose token expired shows the error screen, in the frame.
    await viewer.goto(`${host}/expired`);
    await expect(viewer.frameLocator("iframe").getByRole("alert")).toContainText(
      "this card link is not valid or has expired",
      {
        timeout: 60_000,
      },
    );
  });

  await test.step("publish refuses a failed build, and publishes onboarding: one squash commit, a version", async () => {
    const refusedShort = await tool(bearer, "publish", {
      repository: "finance",
      draft: "maria/two-columns",
      commit: "c3d4",
    });
    expect(refusedShort.refused).toBe(true);
    const noRepository = { repository: "nosuchrepository", draft: "maria/two-columns", commit: base };
    expect((await tool(bearer, "publish", noRepository)).refused).toBe(true);
    const notHead = await tool(bearer, "publish", { repository: "finance", draft: "bob/columns", commit: base });
    expect(notHead.refused).toBe(true);
    expect(notHead.text).toContain(`the draft bob/columns is at ${commits["bob/columns"] ?? ""}, not ${base}`);
    expect(main()).toBe("");
    expect(
      (
        await fetch(published("two-columns"), {
          redirect: "manual",
          headers: { Cookie: `aula-session=${session}` },
        })
      ).status,
    ).toBe(404);

    const broken = await tool(bearer, "publish", {
      repository: "finance",
      draft: "broken",
      commit: commits["broken"] ?? "",
    });
    expect(broken.refused).toBe(true);
    expect(broken.text).toContain("failed its build");

    // The first version of onboarding: a commit with no parent, the tree of the draft, and a
    // message of the title and the trailers.
    const onboardingFirst = await tool(bearer, "publish", {
      repository: "onboarding",
      draft: "first-week",
      commit: firstWeek,
    });
    expect(onboardingFirst.refused, onboardingFirst.text).toBe(false);
    const onboardingMain = mainVersion(onboarding);
    expect(onboardingFirst.text).toBe(
      [
        `version 1 of onboarding: "your first week", main is ${onboardingMain.commit} (the squash of 1 commit of first-week)`,
        `${APP}/r/onboarding/two-columns-short/`,
      ].join("\n"),
    );
    expect(onboardingMain.parents).toEqual([]);
    expect(tree(onboarding, onboardingMain.commit)).toBe(tree(onboarding, firstWeek));
    expect(onboardingMain.message.split("\n")).toEqual([
      "your first week",
      "",
      "Draft: first-week",
      `Source: ${firstWeek}`,
      "Published-by: alice@example.com",
      expect.stringMatching(/^Aula: \d+\.\d+\.\d+/),
      `Squashed: ${firstWeek} your first week`,
    ]);
    // The draft keeps its ref, and the archive keeps the published head.
    expect(refOf(onboarding, "refs/heads/first-week")).toBe(firstWeek);
    expect(refOf(onboarding, "refs/archive/first-week/published-1")).toBe(firstWeek);
    // The squash commit has a build job copied from the draft's current job: same site, no Container.
    const sourceJob = d1Rows(
      app,
      `SELECT id, site FROM jobs WHERE project = 'onboarding' AND "commit" = '${firstWeek}'`,
    )[0];
    expect(sourceJob?.["id"]).toBe(`onboarding@${firstWeek}/build/1`);
    const copied = d1Rows(
      app,
      `SELECT id, state, site, branch FROM jobs WHERE project = 'onboarding' AND "commit" = '${onboardingMain.commit}'`,
    );
    expect(copied).toEqual([
      {
        id: `onboarding@${onboardingMain.commit}/build/1`,
        state: "passed",
        site: sourceJob?.["site"],
        branch: "main",
      },
    ]);
    expect(r2Has(app, `jobs/onboarding@${onboardingMain.commit}/build/1.json`)).toBe(true);
    expect(r2Has(app, `jobs/onboarding@${onboardingMain.commit}/build/1.snapshot.json`)).toBe(true);
    expect(r2Has(app, `jobs/onboarding@${onboardingMain.commit}/build/1.diff.json`)).toBe(false);

    // The first version of finance.
    const financeFirst = await tool(bearer, "publish", {
      repository: "finance",
      draft: "maria/two-columns",
      commit: base,
    });
    const first = mainVersion(work);
    expect(financeFirst).toEqual({
      text: [
        `version 1 of finance: "two columns", main is ${first.commit} (the squash of 1 commit of maria/two-columns)`,
        published("two-columns"),
        published("two-columns-short"),
      ].join("\n"),
      refused: false,
    });
    expect(first.parents).toEqual([]);
    expect(tree(work, first.commit)).toBe(tree(work, base));
  });

  await test.step("show gives one card for each video: its title, project, draft or published, and its link", async () => {
    const link = preview("maria/two-columns", "two-columns");
    const publishedLink = published("two-columns");
    await using chat = { page: await page.context().newPage(), [Symbol.asyncDispose]: () => chat.page.close() };
    const { view, log } = await showInHost(chat.page, bearer, [link, publishedLink]);
    const cards = view.getByRole("article");
    await expect(cards).toHaveCount(2);
    const draft = cards.nth(0);
    await expect(draft.getByRole("heading")).toHaveText("Two Columns");
    await expect(draft).toContainText("finance · draft maria/two-columns");
    const open = draft.getByRole("link", { name: `Open in the app: ${link}` });
    await expect(open).toHaveAttribute("href", link);
    await expect(draft.getByRole("button", { name: "Play" })).toBeVisible();
    await open.click();
    await expect.poll(() => log.opened, { timeout: 30_000 }).toEqual([link]);
    await using tab = { page: await page.context().newPage(), [Symbol.asyncDispose]: () => tab.page.close() };
    await tab.page.goto(link);
    await plays(tab.page);

    const publishedCard = cards.nth(1);
    await expect(publishedCard.getByRole("heading")).toHaveText("Two Columns");
    await expect(publishedCard).toContainText("finance · published");
    const openPublished = publishedCard.getByRole("link", { name: `Open in the app: ${publishedLink}` });
    await expect(openPublished).toHaveAttribute("href", publishedLink);
    await expect(publishedCard.getByRole("button", { name: "Play" })).toBeVisible();
    await openPublished.click();
    await expect.poll(() => log.opened, { timeout: 30_000 }).toEqual([link, publishedLink]);
    await tab.page.goto(publishedLink);
    await plays(tab.page);

    await expect(view.getByRole("button", { name: "Publish" })).toHaveCount(0);
    // With no click on Play, the card calls no tool and loads nothing.
    expect(log.calls).toEqual([]);
    expect(log.context).toEqual([]);
    expect(log.requests).toEqual([]);
    expect(log.blocked).toEqual([]);
  });

  await test.step("Play of a card plays the video in the card, from the media origin only; the code of the video calls no tool", async () => {
    const link = preview("carol/columns", "two-columns");
    const mainBefore = main();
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
    await expect(player).toHaveAttribute("data-playback", "ended", { timeout: 120_000 });
    await expect(frame.getByRole("alert")).toBeHidden();
    // The card plays the player lite: no Narrator row.
    await press(frame.getByRole("button", { name: "Settings" }), frame);
    await expect(frame.getByRole("menuitem", { name: /^Narrator/ })).toBeHidden();
    // The link stays.
    await card.getByRole("link", { name: `Open in the app: ${link}` }).click();
    await expect.poll(() => log.opened, { timeout: 30_000 }).toEqual([link]);
    // The host got the call of watch only: the code of the video posted a call of publish to each
    // window above it, and main did not move.
    expect(log.calls.map((call) => Reflect.get(Object(call.params), "name"))).toEqual(["watch"]);
    expect(main()).toBe(mainBefore);
    // The card and its player made requests to the media origin only, with the cues of the build.
    expect(log.requests.filter((url) => !url.startsWith(`${MEDIA}/`))).toEqual([]);
    expect(log.requests.some((url) => /\/aula-cue\/[0-9a-f]{64}$/.test(url))).toBe(true);
    // No voice model file, and no chunk of the code that reads it.
    expect(
      log.requests.filter((url) => url.includes(hostedSha256) || /\/assets\/weights-[\w-]+\.js$/.test(url)),
    ).toEqual([]);
    expect(log.blocked).toEqual([]);
  });

  await test.step("Play of a card whose build made no cue of cloud/voice shows the refusal of watch, and the link stays", async () => {
    // A copy of the build of Carol's commit at another commit, whose site has no cue of
    // cloud/voice: every build of the app narrates, so the test writes it in R2.
    const carol = commits["carol/columns"] ?? "";
    const built = Object(r2Json(app, `jobs/finance@${carol}/build/1.json`));
    const carolSite = String(Reflect.get(built, "site"));
    const quiet = "nocuesxxxxxx";
    const record = Object(r2Json(app, `sites/${carolSite}.json`));
    Reflect.deleteProperty(record, "cloud");
    const commit = "c".repeat(40);
    const put = async (key: string, value: object) => {
      const file = join(temp.path, "r2-object.json");
      await writeFile(file, JSON.stringify(value));
      wrangler(app, ["r2", "object", "put", `aula-cloud-bundles/${key}`, "--file", file, "--local"]);
    };
    await put(`sites/${quiet}.json`, record);
    await put(`jobs/finance@${commit}/build/1.json`, { ...built, site: quiet });
    const at = new Date().toISOString();
    d1Execute(
      app,
      `INSERT INTO jobs (id, kind, project, branch, "commit", video, n, state, step, site, error, pushed_by, started_at, ended_at) VALUES ('finance@${commit}/build/1', 'build', 'finance', 'carol/columns', '${commit}', NULL, 1, 'passed', NULL, '${quiet}', NULL, NULL, '${at}', '${at}')`,
    );
    const link = `${APP}/r/finance/@${commit}/two-columns/`;
    await using chat = { page: await page.context().newPage(), [Symbol.asyncDispose]: () => chat.page.close() };
    const { view, log } = await showInHost(chat.page, bearer, [link]);
    const card = view.getByRole("article");
    await card.getByRole("button", { name: "Play" }).click();
    await expect(card.locator(".refused")).toHaveText(
      `watch refused:\n${link} does not play in the chat: its build made no cue of cloud/voice. Open it in the app.`,
    );
    await expect(card.locator("iframe")).toHaveCount(0);
    await card.getByRole("link", { name: `Open in the app: ${link}` }).click();
    await expect.poll(() => log.opened, { timeout: 30_000 }).toEqual([link]);
  });

  await test.step("show refuses a link that is not a video of the app", async () => {
    const other = "https://example.com/r/finance/two-columns/";
    const refused = await tool(bearer, "show", { links: [other] });
    expect(refused.refused).toBe(true);
    expect(refused.text).toContain(`${other} is not a link of this app`);
    const missing = await tool(bearer, "show", { links: [published("no-such-video")] });
    expect(missing.refused).toBe(true);
    expect(missing.text).toContain(`${published("no-such-video")} is no video`);
  });

  await test.step("a project shows its series", async () => {
    await page.goto(`${APP}/`);
    await expect(page.getByText("alice@example.com")).toBeVisible();
    const homeTabs = page.getByRole("navigation", { name: "Home tabs" });
    await expect(homeTabs.getByRole("link", { name: "Projects", exact: true })).toHaveAttribute("aria-current", "page");
    await expect(homeTabs.getByRole("link", { name: "Builds", exact: true })).toHaveCount(0);
    await expect(homeTabs.getByRole("link", { name: "Deployments", exact: true })).toHaveCount(0);
    await section(page, "finance")
      .getByRole("link", { name: /^finance/ })
      .click();
    await page.waitForURL(`${APP}/projects/finance`);
    // The repository of finance is a series of two videos, and its main is published.
    const series = page.getByRole("region", { name: "Finance", exact: true });
    await expect(series.getByRole("heading", { name: "Finance" })).toBeVisible();
    await expect(series.getByRole("link", { name: /Two Columns(?! Short)/ })).toHaveAttribute(
      "href",
      published("two-columns"),
    );
    await expect(series).toContainText("2 videos");
    // The reads of the git views need a session: a request with no session gets 401.
    expect((await fetch(`${APP}/api/artifacts/namespaces/default/repos`)).status).toBe(401);
  });

  await test.step("a new person sees no Code tab, Builds tab or code diff until they turn on developer mode", async () => {
    const tabs = page.getByRole("navigation", { name: "Project tabs" });
    await expect(tabs.getByRole("link", { name: "Code", exact: true })).toHaveCount(0);
    await expect(tabs.getByRole("link", { name: "Builds", exact: true })).toHaveCount(0);
    await expect(tabs.getByRole("link", { name: "Drafts", exact: true })).toBeVisible();
    await page.goto(`${APP}/projects/finance/drafts/bob/columns`);
    await expect(page.getByRole("region", { name: "Code diff" })).toHaveCount(0);
    await expect(page.getByText("check passed")).toHaveCount(0);
    const bob = commits["bob/columns"] ?? "";
    // A writer publishes or closes an open draft: no approval step.
    await expect(page.getByText("Open", { exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Publish" })).toBeEnabled();
    // Kumo's primary button ends its gradient on aula's accent, and its white text is 4.5:1 or
    // more on the top and the bottom of the gradient, at rest and on hover (ADR 37).
    const publish = page.getByRole("button", { name: "Publish" });
    await expectWhiteText(publish, "--aula-accent");
    await expect(page.getByRole("button", { name: "Close" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Approve" })).toHaveCount(0);
    await page.goto(`${APP}/projects/finance/commit/${bob}`);
    await expect(page.getByRole("region", { name: "Code diff" })).toHaveCount(0);

    // The profile menu shows who is signed in, with developer mode off. The arrow keys move between
    // its items, and Escape closes it and gives the focus back to its button.
    const profile = page.getByRole("button", { name: "alice@example.com" });
    await profile.focus();
    await page.keyboard.press("Enter");
    const menu = page.getByRole("menu", { name: "Profile" });
    await expect(menu).toContainText("alice@example.com");
    // Developer mode is a menu item that holds a switch.
    const developer = menu.getByRole("menuitem", { name: "Developer mode" });
    await expect(developer.getByRole("switch", { name: "Developer mode" })).toHaveAttribute("aria-checked", "false");
    const signOut = menu.getByRole("menuitem", { name: "Sign out" });
    await expect(developer).toBeFocused();
    await page.keyboard.press("ArrowDown");
    await expect(signOut).toBeFocused();
    await page.keyboard.press("ArrowUp");
    await expect(developer).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(menu).toBeHidden();
    await expect(profile).toBeFocused();
    await profile.click();

    // Turning it on saves the preference and loads the page again: the code diff is there.
    const reloaded = page.waitForEvent("load");
    await developer.getByRole("switch").click();
    await reloaded;
    await expect(page.getByRole("region", { name: "Code diff" })).toBeVisible();

    // The project page now has the Code tab and the Builds tab too.
    await page.goto(`${APP}/projects/finance`);
    await expect(tabs.getByRole("link", { name: "Code", exact: true })).toBeVisible();
    await expect(tabs.getByRole("link", { name: "Builds", exact: true })).toBeVisible();
    await page.goto(`${APP}/`);
    await expect(
      page.getByRole("navigation", { name: "Home tabs" }).getByRole("link", { name: "Builds", exact: true }),
    ).toBeVisible();
  });

  await test.step("a published draft keeps its ref; a new push opens it again, and the next publish squashes only what is new", async () => {
    // The published draft is under Published, and the archive keeps its head.
    await page.goto(`${APP}/projects/finance/drafts?state=published`);
    await expect(page.getByRole("row").filter({ hasText: "maria/two-columns" })).toContainText("Published");
    expect(refOf(work, "refs/heads/maria/two-columns")).toBe(base);
    expect(refOf(work, "refs/archive/maria/two-columns/published-1")).toBe(base);
    expect(await listed("finance", "maria/two-columns")).toBe("");
    // A plain push of a new commit goes through the guard, and opens the draft again. It changes
    // one cue: its build calls the model for that cue only.
    gitOk(work, "switch", "maria/two-columns");
    const calls = aiCalls().length;
    await edit(CHAPTER, "say`the gap between them is equity.`", "say`the gap between them is the equity.`");
    await writeFile(join(work, "review.txt"), "a newer version\n");
    gitOk(work, "add", "review.txt", CHAPTER);
    gitOk(work, "commit", "-m", "a newer version");
    gitOk(work, "push", "origin", "maria/two-columns");
    const newer = gitOk(work, "rev-parse", "HEAD");
    await expect
      .poll(
        async () => {
          const line = (await listed("finance", "maria/two-columns")).split("\n")[0] ?? "";
          return line.includes(": building") ? "" : line;
        },
        { timeout: 180_000, intervals: [2000] },
      )
      .toContain(`@${newer}: `);
    const made = aiCalls().slice(calls);
    expect(made.length).toBeGreaterThan(0);
    expect(made.filter(({ text }) => !text.includes("the gap between them is the equity."))).toEqual([]);
    const previous = main();
    const second = await tool(bearer, "publish", { repository: "finance", draft: "maria/two-columns", commit: newer });
    expect(second.refused, second.text).toBe(false);
    const secondVersion = mainVersion(work);
    expect(second.text.split("\n")[0]).toBe(
      `version 2 of finance: "a newer version", main is ${secondVersion.commit} (the squash of 1 commit of maria/two-columns)`,
    );
    expect(secondVersion.parents).toEqual([previous]);
    expect(tree(work, secondVersion.commit)).toBe(tree(work, newer));
    const lines = secondVersion.message.split("\n");
    expect(lines).toContain(`Source: ${newer}`);
    expect(lines.filter((line) => line.startsWith("Squashed: "))).toEqual([`Squashed: ${newer} a newer version`]);
    expect(refOf(work, "refs/archive/maria/two-columns/published-2")).toBe(newer);
    // Nothing new: a publish of the same commit again is refused.
    const again = await tool(bearer, "publish", { repository: "finance", draft: "maria/two-columns", commit: newer });
    expect(again.refused).toBe(true);
    expect(again.text).toContain("has nothing new to publish");
  });

  await test.step("builds list the builds, and the History tab lists the versions with who published them", async () => {
    const broken = commits["broken"] ?? "";
    await page.goto(`${APP}/builds`);
    const passedRow = page
      .getByRole("row")
      .filter({ hasText: base.slice(0, 7) })
      .filter({ hasText: "finance" });
    await expect(passedRow).toContainText("check passed");
    await expect(passedRow.getByRole("link", { name: "finance", exact: true })).toHaveAttribute(
      "href",
      "/projects/finance",
    );
    await expect(passedRow.getByRole("link", { name: "maria/two-columns", exact: true })).toHaveAttribute(
      "href",
      "/projects/finance/drafts/maria/two-columns",
    );
    await expect(passedRow.getByRole("link", { name: base.slice(0, 7) })).toHaveAttribute(
      "href",
      `/repositories/finance/jobs/${base}/build/1`,
    );
    // A build of main is a version: it links to the version, in its repository's row (onboarding
    // has a version 1 too).
    const versionRow = page
      .getByRole("row")
      .filter({ has: page.getByRole("link", { name: "finance", exact: true }) })
      .filter({ has: page.getByRole("link", { name: "version 1", exact: true }) });
    await expect(versionRow.getByRole("link", { name: "version 1", exact: true })).toHaveAttribute(
      "href",
      "/projects/finance/history/1",
    );
    const failedRow = page.getByRole("row").filter({ hasText: broken.slice(0, 7) });
    await expect(failedRow).toContainText("check failed");
    await expect(failedRow).toContainText("aula build");

    // The page of a failing build shows its step and its errors from R2.
    await failedRow.getByRole("link", { name: broken.slice(0, 7) }).click();
    await page.waitForURL(`${APP}/repositories/finance/jobs/${broken}/build/1`);
    await expect(page.getByText("failed", { exact: true }).first()).toBeVisible();
    await expect(page.locator("dl").getByText("aula build", { exact: true })).toBeVisible();
    await expect(page.locator("pre")).toContainText("a broken chapter");
    await expect(page.locator("dl").getByRole("link", { name: "finance", exact: true })).toHaveAttribute(
      "href",
      "/projects/finance",
    );

    // A passed build links to its videos.
    await page.goto(`${APP}/repositories/finance/jobs/${base}/build/1`);
    await expect(page.getByRole("link", { name: "Two Columns", exact: true })).toHaveAttribute(
      "href",
      preview("maria/two-columns", "two-columns"),
    );

    // The History tab: each version, newest first, with its title and who published it.
    await page.goto(`${APP}/projects/onboarding`);
    await page.getByRole("navigation", { name: "Project tabs" }).getByRole("link", { name: "History" }).click();
    await page.waitForURL(`${APP}/projects/onboarding/history`);
    const versions = page.getByRole("list", { name: "Versions" }).getByRole("listitem");
    await expect(versions).toHaveCount(1);
    await expect(versions.first()).toContainText("Version 1 · your first week");
    await expect(versions.first()).toContainText("alice@example.com published it");
  });

  await test.step("a build stopped in the middle is retried in the web app, passes, and the commit page lists both jobs", async () => {
    const carol = commits["carol/columns"] ?? "";
    const before = d1Rows(
      app,
      `SELECT id, state, site FROM jobs WHERE project = 'finance' AND "commit" = '${carol}' ORDER BY n`,
    );
    expect(before).toEqual([{ id: `finance@${carol}/build/1`, state: "passed", site: expect.any(String) }]);
    const frameBefore = await frameUrlOf(preview("carol/columns", "two-columns"), session);
    const siteBefore = /\/s\/([a-z2-7]+)\//.exec(frameBefore)?.[1] ?? "";
    expect(siteBefore).toBe(String(before[0]?.site));
    const requestsBefore = cloud.host.requests.length;
    const playersBefore = storedPlayers().length;
    const callsBefore = aiCalls().length;
    // The build 1 stopped in the middle: its Container went away during aula build. Its state is
    // `stopped`, with no site; the commit has no links until a job passes.
    const stoppedAt = new Date().toISOString();
    d1Execute(
      app,
      `UPDATE jobs SET state = 'stopped', step = 'aula build', site = NULL, error = 'the build failed: the Container stopped', ended_at = '${stoppedAt}' WHERE id = 'finance@${carol}/build/1'`,
    );
    const stoppedPage = await writerHtml(session, `/repositories/finance/jobs/${carol}/build/1`);
    expect(stoppedPage).toContain('"state":"stopped"');
    expect(stoppedPage).toContain("the build failed: the Container stopped");
    // Retry on the job page starts a new job of the same input and shows its page.
    await page.goto(`${APP}/repositories/finance/jobs/${carol}/build/1`);
    const retryButton = page.getByRole("button", { name: "Retry", exact: true });
    await expect(retryButton).toBeEnabled();
    await retryButton.click();
    await page.waitForURL(`${APP}/repositories/finance/jobs/${carol}/build/2`, { timeout: 180_000 });
    await expect(page.getByText("passed", { exact: true }).first()).toBeVisible();
    const after = d1Rows(
      app,
      `SELECT id, n, state, site FROM jobs WHERE project = 'finance' AND "commit" = '${carol}' ORDER BY n`,
    );
    expect(after.map(({ id, n, state }) => ({ id, n, state }))).toEqual([
      { id: `finance@${carol}/build/1`, n: 1, state: "stopped" },
      { id: `finance@${carol}/build/2`, n: 2, state: "passed" },
    ]);
    expect(after[0]?.["site"]).toBeNull();
    expect(after[1]?.site).not.toBe(siteBefore);
    expect(r2Has(app, `jobs/finance@${carol}/build/2.json`)).toBe(true);
    expect(r2Has(app, `jobs/finance@${carol}/build/2.snapshot.json`)).toBe(true);
    expect(r2Has(app, `jobs/finance@${carol}/build/2.diff.json`)).toBe(false);
    // The new job wrote only the objects that R2 did not have.
    expect(cloud.host.requests.length).toBe(requestsBefore);
    expect(storedPlayers().length).toBe(playersBefore);
    expect(aiCalls().length).toBe(callsBefore);
    const frameAfter = await frameUrlOf(preview("carol/columns", "two-columns"), session);
    expect(/\/s\/([a-z2-7]+)\//.exec(frameAfter)?.[1]).toBe(String(after[1]?.site));
    const listLine = await listed("finance", "carol/columns");
    expect(listLine).toContain(`@${carol}: ${preview("carol/columns", "two-columns")}`);
    expect(listLine).toContain(`build 1 stopped: the build failed: the Container stopped (finance@${carol}/build/1)`);
    // The commit page lists both jobs, newest first, and passed jobs can be retried.
    await page.goto(`${APP}/projects/finance/commit/${carol}`);
    const jobs = page.getByRole("region", { name: "Jobs" });
    await expect(jobs).toContainText(`finance@${carol}/build/1`);
    await expect(jobs).toContainText(`finance@${carol}/build/2`);
    await expect(jobs).toContainText("stopped");
    await expect(jobs).toContainText("passed");
    await expect(jobs.getByRole("button", { name: "Retry", exact: true })).toBeEnabled();
  });

  await test.step("a retry of a passed build by the MCP tool adds a third job, and the links follow the newest that passed", async () => {
    const carol = commits["carol/columns"] ?? "";
    const second = d1Rows(
      app,
      `SELECT site FROM jobs WHERE project = 'finance' AND "commit" = '${carol}' AND n = 2`,
    )[0]?.["site"];
    const requestsBefore = cloud.host.requests.length;
    const playersBefore = storedPlayers().length;
    const callsBefore = aiCalls().length;
    const retried = await tool(bearer, "retry", { job: `finance@${carol}/build/2` });
    expect(retried.refused, retried.text).toBe(false);
    expect(retried.text).toContain(`build 3 of finance@${carol} passed (finance@${carol}/build/3)`);
    expect(retried.text).toContain(preview("carol/columns", "two-columns"));
    const after = d1Rows(
      app,
      `SELECT id, n, state, site FROM jobs WHERE project = 'finance' AND "commit" = '${carol}' ORDER BY n`,
    );
    expect(after.map(({ id, n, state }) => ({ id, n, state }))).toEqual([
      { id: `finance@${carol}/build/1`, n: 1, state: "stopped" },
      { id: `finance@${carol}/build/2`, n: 2, state: "passed" },
      { id: `finance@${carol}/build/3`, n: 3, state: "passed" },
    ]);
    expect(after[2]?.site).not.toBe(second);
    expect(r2Has(app, `jobs/finance@${carol}/build/3.json`)).toBe(true);
    expect(r2Has(app, `jobs/finance@${carol}/build/3.snapshot.json`)).toBe(true);
    expect(r2Has(app, `jobs/finance@${carol}/build/3.diff.json`)).toBe(false);
    expect(cloud.host.requests.length).toBe(requestsBefore);
    expect(storedPlayers().length).toBe(playersBefore);
    expect(aiCalls().length).toBe(callsBefore);
    const frameAfter = await frameUrlOf(preview("carol/columns", "two-columns"), session);
    expect(/\/s\/([a-z2-7]+)\//.exec(frameAfter)?.[1]).toBe(String(after[2]?.site));
    const listLine = await listed("finance", "carol/columns");
    expect(listLine).toContain(`@${carol}: ${preview("carol/columns", "two-columns")}`);
    expect(listLine.split("\n")[0]).toContain(`(finance@${carol}/build/3)`);
    expect(listLine).toContain("build 1 stopped");
    expect(listLine).toContain(`build 2 passed (finance@${carol}/build/2)`);
    const commitHtml = await writerHtml(session, `/projects/finance/commit/${carol}`);
    expect(commitHtml).toContain(`finance@${carol}/build/1`);
    expect(commitHtml).toContain(`finance@${carol}/build/2`);
    expect(commitHtml).toContain(`finance@${carol}/build/3`);

    // A retry of an input whose newest job is waiting or running is refused, and the buttons are
    // disabled. A request with no session goes to the sign-in page.
    const at = new Date().toISOString();
    d1Execute(
      app,
      `INSERT INTO jobs (id, kind, project, branch, "commit", video, n, state, step, site, error, pushed_by, started_at, ended_at) VALUES ('finance@${carol}/build/4', 'build', 'finance', 'carol/columns', '${carol}', NULL, 4, 'waiting', NULL, NULL, NULL, NULL, '${at}', NULL)`,
    );
    for (const state of ["waiting", "running"]) {
      d1Execute(app, `UPDATE jobs SET state = '${state}' WHERE id = 'finance@${carol}/build/4'`);
      const refused = await tool(bearer, "retry", { job: `finance@${carol}/build/3` });
      expect(refused.refused, refused.text).toBe(true);
      expect(refused.text).toContain("waiting or running");
    }
    const webRefused = await actionAs(session, `/repositories/finance/jobs/${carol}/build/3/retry`, "POST", {
      redirect: "job",
    });
    expect(webRefused.status).toBe(409);
    expect(await webRefused.text()).toContain("waiting or running");
    const signedOut = await actionAs(null, `/repositories/finance/jobs/${carol}/build/3/retry`, "POST", {
      redirect: "job",
    });
    expect(signedOut.status).toBe(302);
    expect(signedOut.headers.get("location")).toContain("/login?next=");
    await page.goto(`${APP}/projects/finance/commit/${carol}`);
    await expect(
      page.getByRole("region", { name: "Jobs" }).getByRole("button", { name: "Retry", exact: true }),
    ).toBeDisabled();
    await page.goto(`${APP}/repositories/finance/jobs/${carol}/build/3`);
    await expect(page.getByRole("button", { name: "Retry", exact: true })).toBeDisabled();
    d1Execute(app, `DELETE FROM jobs WHERE id = 'finance@${carol}/build/4'`);
  });

  await test.step("a signed-in preview link stays on the app, has the top bar, and its grant works once", async () => {
    const bob = commits["bob/columns"] ?? "";
    const link = preview("bob/columns", "two-columns");
    await page.goto(link);
    expect(page.url()).toBe(link);
    await plays(page);
    const bar = page.locator(".aula-top-bar");
    await expect(bar).toBeVisible();
    await expect(bar.getByText("alice@example.com")).toBeVisible();
    await expect(page.frameLocator("iframe").locator(".aula-top-bar")).toHaveCount(0);
    await expect(bar.getByRole("link", { name: "aula-cloud", exact: true })).toHaveAttribute("href", "/");
    await expect(bar.getByRole("link", { name: "finance", exact: true })).toHaveAttribute("href", "/projects/finance");
    await expect(bar.getByRole("link", { name: "bob/columns", exact: true })).toHaveAttribute(
      "href",
      "/projects/finance/drafts/bob/columns",
    );
    await expect(bar.getByRole("link", { name: bob.slice(0, 7), exact: true })).toHaveAttribute(
      "href",
      `/repositories/finance/jobs/${bob}/build/1`,
    );
    await expect(bar.locator('[aria-current="page"]')).toHaveText("Two Columns by Bob");
    // The frame's grant is in its URL once; the media origin redirects to the same URL without it.
    const frame = await page.locator("iframe").getAttribute("src");
    if (frame == null) throw new Error("the video page has no frame");
    expect(frame).toMatch(new RegExp(`^${MEDIA}/s/[a-z2-7]+/two-columns/\\?grant=`));
    const player = page.frames().find((one) => one.url().includes("/s/"));
    expect(player?.url()).toMatch(new RegExp(`^${MEDIA}/s/[a-z2-7]+/two-columns/$`));
    // Opening the frame URL with the same grant a second time is refused.
    const replay = await fetch(frame, { redirect: "manual" });
    expect(replay.status).toBe(403);
    await bar.getByRole("link", { name: "finance", exact: true }).click();
    await page.waitForURL(`${APP}/projects/finance`);
  });
});
