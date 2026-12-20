import { mkdtempDisposable, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { expect } from "@playwright/test";

import {
  actionAs,
  COLUMNS,
  CLOUD_TEST_TIMEOUT,
  d1Rows,
  expectWhiteText,
  frameUrlOf,
  git,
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
  SHORT,
  signInPage,
  tool,
  tree,
} from "../cloud-flow.ts";
import { APP, ISSUER, MEDIA, r2Has, test, wranglerDev } from "../cloud-setup.ts";
import { plays } from "../host-page.ts";

// aula-cloud end to end, the third of three tests (../cloud-flow.ts): the drafts in the web app,
// their merges into main, and the sign-out. It starts from the builds that tests/cloud.spec.ts
// makes, pushed in the same way (the first commit of the repository "finance", the drafts of Bob,
// Carol and Alice and a broken chapter, and the repository "onboarding"), and from the first
// version of each repository that tests/cloud-app.spec.ts publishes with the tool `publish`. Alice
// has developer mode on. The web app shows the tabs of a repository and the front page, the guard
// refuses a push to main, a draft shows its check, its code diff, its commits and its video beside
// the video of main; Publish in the web app and the tool merge a draft into main, two drafts that
// changed the same line conflict, the changes of a draft are diffed on demand from two snapshots,
// the web app closes a draft and archives a repository, and the sign-out ends the session.

/** The Inertia props of the page at `path`, with the session cookie `session`. */
async function inertiaProps(session: string, path: string): Promise<Record<string, unknown>> {
  const answer = await fetch(`${APP}${path}`, {
    headers: { "X-Inertia": "true", Cookie: `aula-session=${session}` },
  });
  expect(answer.status, path).toBe(200);
  const data: unknown = await answer.json();
  const props: unknown = Reflect.get(Object(data), "props");
  if (props == null || typeof props !== "object") throw new Error(`the page ${path} has no props`);
  return Object.fromEntries(Object.entries(props));
}

/** The title of a published video, from its bundle, with the signed-in `session`. */
async function title(video: string, session: string): Promise<string> {
  const frame = await frameUrlOf(published(video), session);
  const moved = await fetch(frame, { redirect: "manual" });
  expect(moved.status).toBe(302);
  const media = /^aula-media=([^;]+)/.exec(moved.headers.get("set-cookie") ?? "")?.[1] ?? "";
  expect(media).not.toBe("");
  const bundle = await fetch(new URL("aula-bundle.json", frame), {
    headers: { Cookie: `aula-media=${media}` },
  });
  return String(Reflect.get(Object(await bundle.json()), "title"));
}

test("aula-cloud: the web app shows the drafts, merges them into main, and signs out", async ({
  browser,
  page,
  cloud,
}) => {
  test.setTimeout(CLOUD_TEST_TIMEOUT);
  await using temp = await mkdtempDisposable(join(tmpdir(), "aula-cloud-e2e-"));
  const { app, source, onboardingSource } = await openApp(page, cloud, temp.path);
  await using dev = await wranglerDev(app, "wrangler-dev.log", cloud.host.url);
  const clientBrowser = await browser.newContext();
  await using closeClientBrowser = { [Symbol.asyncDispose]: () => clientBrowser.close() };
  const { bearer, session } = await mcpClient(clientBrowser);
  const repos = repositories(temp.path, bearer);
  const { work, main, commits, edit, listed, preview, onboarding } = repos;
  const { base, firstWeek } = await test.step("the app has the builds of the first test", () =>
    seed(repos, {
      bearer,
      temp: temp.path,
      source,
      onboardingSource,
      drafts: ["bob/columns", "carol/columns", "alice/short", "broken"],
      rows: [],
    }));
  /** The site of the preview link of the first commit. */
  let site = "";
  await test.step("the first version of each repository, and the web app signed in with developer mode", async () => {
    for (const [repository, draft, commit] of [
      ["finance", "maria/two-columns", base],
      ["onboarding", "first-week", firstWeek],
    ] as const) {
      const done = await tool(bearer, "publish", { repository, draft, commit });
      expect(done.refused, done.text).toBe(false);
    }
    expect((await actionAs(session, "/api/preferences", "POST", { developerMode: true })).status).toBe(200);
    site = /\/s\/([a-z2-7]+)\//.exec(await frameUrlOf(preview("maria/two-columns", "two-columns"), session))?.[1] ?? "";
    expect(site).not.toBe("");
    await signInPage(page);
    await page.goto(`${APP}/projects/finance`);
  });

  await test.step("a repository has Videos, Code and Branches tabs: its video plays, its files open and a branch is listed", async () => {
    const tabs = page.getByRole("navigation", { name: "Project tabs" });
    await expect(tabs.getByRole("link", { name: "Videos", exact: true })).toHaveAttribute("aria-current", "page");
    await expect(tabs.getByRole("link", { name: "Code", exact: true })).toBeVisible();
    await expect(tabs.getByRole("link", { name: "Drafts", exact: true })).toBeVisible();
    await expect(tabs.getByRole("link", { name: "Builds", exact: true })).toHaveAttribute(
      "href",
      "/projects/finance/builds",
    );
    await expect(tabs.getByRole("link", { name: "Deployments", exact: true })).toHaveCount(0);

    // A video of the Videos tab plays at its published link.
    const series = page.getByRole("region", { name: "Finance", exact: true });
    const video = series.getByRole("link", { name: /^Two Columns(?! Short)/ });
    const opened = page.waitForRequest(`${APP}/r/finance/two-columns/`);
    await video.click();
    await opened;
    await page.waitForURL(published("two-columns"));
    await plays(page);

    // The Code tab shows the files of main, and a file opens at its blob URL.
    await page.goto(`${APP}/projects/finance`);
    await tabs.getByRole("link", { name: "Code", exact: true }).click();
    await page.waitForURL(`${APP}/projects/finance/tree`);
    await expect(page.getByRole("tab", { name: /Compare/ })).toHaveCount(0);
    const file = page.getByRole("treeitem", { name: "aula.json", exact: true });
    await expect(file).toBeVisible();
    await file.click();
    await page.waitForURL(`${APP}/projects/finance/blob/main/aula.json`);
    await expect(page.getByRole("region", { name: "Contents of aula.json" })).toContainText('"entry": "./index.ts"');
    await page.reload();
    await expect(page).toHaveURL(`${APP}/projects/finance/blob/main/aula.json`);
    await expect(page.getByRole("region", { name: "Contents of aula.json" })).toContainText('"entry": "./index.ts"');

    // The Branches tab lists the branches of the test, with their check.
    await tabs.getByRole("link", { name: "Drafts", exact: true }).click();
    await page.waitForURL(`${APP}/projects/finance/drafts`);
    await expect(page.getByRole("row").filter({ hasText: "bob/columns" })).toBeVisible();
  });

  await test.step("the front page lists the published videos of each repository, and one plays", async () => {
    await page.goto(`${APP}/`);
    await page.getByRole("button", { name: "Create", exact: true }).click();
    await page.getByLabel("New project").fill("safety");
    await page.getByRole("button", { name: "Create project" }).click();
    await page.waitForURL(`${APP}/projects/safety`);
    const empty = page.getByText(
      "Nothing is published yet. A draft becomes the published version when you publish it.",
    );
    await expect(empty).toBeVisible();
    await expect(empty.getByRole("link", { name: "Drafts", exact: true })).toHaveAttribute(
      "href",
      "/projects/safety/drafts",
    );
    expect((await tool(bearer, "list", {})).text).toContain("safety: no version yet");

    await page.goto(`${APP}/`);
    const finance = section(page, "finance");
    await expect(finance.getByRole("link", { name: "Two Columns", exact: true })).toHaveAttribute(
      "href",
      published("two-columns"),
    );
    await expect(finance.getByRole("link", { name: "Two Columns Short", exact: true })).toHaveAttribute(
      "href",
      published("two-columns-short"),
    );
    const firstWeekLink = section(page, "onboarding").getByRole("link", { name: "Your First Week", exact: true });
    await expect(firstWeekLink).toHaveAttribute("href", `${APP}/r/onboarding/two-columns-short/`);
    await expect(section(page, "finance")).toContainText("2 videos");
    await expect(section(page, "onboarding")).toContainText("1 video");
    await expect(section(page, "safety")).toContainText("No videos yet");
    // The front page as a person sees it, on a desktop and on a phone.
    for (const [width, height] of [
      [1280, 800],
      [390, 844],
    ] as const) {
      await page.setViewportSize({ width, height });
      await test.info().attach(`front page ${String(width)}`, {
        body: await page.screenshot({ fullPage: true }),
        contentType: "image/png",
      });
    }
    await page.setViewportSize({ width: 1280, height: 720 });
    // The click opens the published link, which sends the browser to the site of main.
    const opened = page.waitForRequest(`${APP}/r/onboarding/two-columns-short/`);
    await firstWeekLink.click();
    await opened;
    await page.waitForURL(`${APP}/r/onboarding/two-columns-short/`);
    await plays(page);
  });

  await test.step("a push that names main is refused as a whole", async () => {
    const protectedMain = "(main is protected: push a draft, then publish)";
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
    expect(both.output).toContain(`! [remote rejected] HEAD -> main ${protectedMain}`);
    expect(both.output).toContain("! [remote rejected] dave/rates -> dave/rates (another ref of this push is refused)");
    expect(gitOk(work, "ls-remote", "origin", "refs/heads/dave/rates")).toBe("");
    expect(main()).toBe(before);
  });

  await test.step("a branch shows its check, its code diff, and its video beside the video of main", async () => {
    const bob = commits["bob/columns"] ?? "";
    await page.goto(`${APP}/projects/finance/drafts`);
    const row = page.getByRole("row").filter({ hasText: "bob/columns" });
    await expect(row).toContainText("Alice");
    await expect(row).toContainText(bob.slice(0, 7));
    await expect(row).toContainText("check passed");
    await expect(page.getByRole("row").filter({ hasText: "broken" })).toContainText("check failed");
    await row.getByRole("link", { name: "bob/columns" }).click();
    await page.waitForURL(`${APP}/projects/finance/drafts/bob/columns`);
    await expect(page.getByText(bob.slice(0, 7))).toBeVisible();
    await expect(page.getByText("check passed")).toBeVisible();
    const diff = page.getByRole("region", { name: "Code diff" });
    await expect(diff).toContainText(COLUMNS);
    await expect(diff).toContainText("Two Columns by Bob");
    const mainFrame = await page.locator('iframe[title="two-columns on main"]').getAttribute("src");
    const branchFrame = await page.locator('iframe[title="two-columns on bob/columns"]').getAttribute("src");
    expect(mainFrame).toMatch(new RegExp(`^${MEDIA}/s/[a-z2-7]+/two-columns/\\?grant=`));
    expect(branchFrame).toMatch(new RegExp(`^${MEDIA}/s/[a-z2-7]+/two-columns/\\?grant=`));
    const framed = page.frameLocator('iframe[title="two-columns on bob/columns"]');
    await expect(framed.locator(".aula-top-bar")).toHaveCount(0);
    await plays(framed);
  });

  await test.step("a branch history shows two commits with their builds, and a commit shows its diff and videos", async () => {
    const bob = commits["bob/columns"] ?? "";
    await page.goto(`${APP}/projects/finance/drafts/bob/columns`);
    await page.getByRole("link", { name: "Commits", exact: true }).click();
    await page.waitForURL(`${APP}/projects/finance/commits/bob/columns`);
    const rows = page.getByRole("list", { name: "History" }).getByRole("listitem");
    await expect(rows).toHaveCount(2);
    const latest = rows.filter({ hasText: "bob/columns" });
    await expect(latest).toContainText("Alice");
    await expect(latest).toContainText(bob.slice(0, 7));
    await expect(latest).toContainText("check passed");
    const parent = rows.filter({ hasText: "two columns" });
    await expect(parent).toContainText(base.slice(0, 7));
    await expect(parent).toContainText("check passed");
    await latest.getByRole("link").click();
    await page.waitForURL(`${APP}/projects/finance/commit/${bob}`);
    await expect(page.getByRole("heading", { name: "bob/columns", exact: true })).toBeVisible();
    await expect(page.getByText("check passed")).toBeVisible();
    const diff = page.getByRole("region", { name: "Code diff" });
    await expect(diff).toContainText(COLUMNS);
    await expect(diff).toContainText("Two Columns by Bob");
    await expect(page.getByRole("link", { name: "Two Columns by Bob", exact: true })).toHaveAttribute(
      "href",
      preview("bob/columns", "two-columns"),
    );
    await page.goto(`${APP}/projects/finance/drafts/bob/columns`);
  });

  await test.step("Publish in the web app merges the draft into main, and the version page shows what it changed", async () => {
    const bob = commits["bob/columns"] ?? "";
    const previous = main();
    // main moved since bob started: the app merges the draft into main, and builds the merge.
    await page.getByLabel("Title of the version").fill("Bob's title");
    await page.getByRole("button", { name: "Publish" }).click();
    await page.waitForURL(`${APP}/projects/finance/history/2`, { timeout: 240_000 });
    await expect(page.getByRole("heading", { name: /Version 2/ })).toBeVisible();
    await expect(page.getByRole("region", { name: "Changes", exact: true })).toBeVisible();
    const second = mainVersion(work);
    const mergedJobs = d1Rows(
      app,
      `SELECT id, state, site, branch FROM jobs WHERE project = 'finance' AND "commit" = '${second.commit}'`,
    );
    expect(mergedJobs).toHaveLength(1);
    expect(mergedJobs[0]).toMatchObject({
      id: `finance@${second.commit}/build/1`,
      state: "passed",
      branch: "main",
    });
    const bobJob = d1Rows(
      app,
      `SELECT site FROM jobs WHERE project = 'finance' AND "commit" = '${bob}' AND state = 'passed' ORDER BY n DESC LIMIT 1`,
    )[0];
    expect(mergedJobs[0]?.["site"]).not.toBe(bobJob?.["site"]);
    expect(r2Has(app, `jobs/finance@${second.commit}/build/1.snapshot.json`)).toBe(true);
    expect(second.parents).toEqual([previous]);
    const lines = second.message.split("\n");
    expect(lines[0]).toBe("Bob's title");
    expect(lines).toContain("Draft: bob/columns");
    expect(lines).toContain(`Source: ${bob}`);
    expect(lines.filter((line) => line.startsWith("Squashed: "))).toEqual([`Squashed: ${bob} bob/columns`]);
    expect(await title("two-columns", session)).toBe("Two Columns by Bob");
    await page.goto(`${APP}/`);
    await expect(
      section(page, "finance").getByRole("link", { name: "Two Columns by Bob", exact: true }),
    ).toHaveAttribute("href", published("two-columns"));

    // The History tab lists the two versions, newest first, and each opens its page.
    await page.goto(`${APP}/projects/finance/history`);
    const versions = page.getByRole("list", { name: "Versions" }).getByRole("listitem");
    await expect(versions).toHaveCount(2);
    await expect(versions.nth(0)).toContainText("Version 2 · Bob's title");
    await expect(versions.nth(1)).toContainText("Version 1 · two columns");
    await versions.nth(1).getByRole("link").click();
    await page.waitForURL(`${APP}/projects/finance/history/1`);

    // The published draft is under Published.
    await page.goto(`${APP}/projects/finance/drafts?state=published`);
    await expect(page.getByRole("row").filter({ hasText: "bob/columns" })).toBeVisible();
    expect(refOf(work, "refs/archive/bob/columns/published-2")).toBe(bob);

    // The top bar of a published video links to its version.
    await page.goto(published("two-columns"));
    expect(page.url()).toBe(published("two-columns"));
    await plays(page);
    const bar = page.locator(".aula-top-bar");
    await expect(bar.getByRole("link", { name: "finance", exact: true })).toHaveAttribute("href", "/projects/finance");
    await expect(bar.getByRole("link", { name: "version 2", exact: true })).toHaveAttribute(
      "href",
      "/projects/finance/history/2",
    );
    await expect(bar.locator('[aria-current="page"]')).toHaveText("Two Columns by Bob");
  });

  await test.step("a draft that changed another video publishes: the app merges it into main, one parent", async () => {
    const alice = commits["alice/short"] ?? "";
    const previous = main();
    const merged = await tool(bearer, "publish", { repository: "finance", draft: "alice/short", commit: alice });
    expect(merged.refused, merged.text).toBe(false);
    const third = mainVersion(work);
    expect(merged.text).toBe(
      [
        `version 3 of finance: "alice/short", main is ${third.commit} (the squash of 1 commit of alice/short, merged with main)`,
        published("two-columns"),
        published("two-columns-short"),
      ].join("\n"),
    );
    expect(third.parents).toEqual([previous]);
    expect(await title("two-columns", session)).toBe("Two Columns by Bob");
    expect(await title("two-columns-short", session)).toBe("Two Columns Short by Alice");
    const [mainLine, mainSteps] = (await listed("finance", "main")).split("\n");
    expect(mainLine).toBe(
      `  main @${third.commit}: ${published("two-columns")} ${published("two-columns-short")} (finance@${third.commit}/build/1)`,
    );
    // The build of the merge has a step more: the merge.
    expect(mainSteps).toMatch(/^ {4}wait \d+ s · Container start \d+ s · git checkout \d+ s · merge \d+ s · npm ci /);
    // The site of the merge is named by the job of the merge, not by the job of the draft (ADR 33).
    const mergeSite = Reflect.get(Object(r2Json(app, `jobs/finance@${third.commit}/build/1.json`)), "site");
    expect(mergeSite).toMatch(/^[a-z2-7]{52}$/);
    expect(mergeSite).not.toBe(Reflect.get(Object(r2Json(app, `jobs/finance@${alice}/build/1.json`)), "site"));
  });

  await test.step("two branches that changed the same line conflict", async () => {
    const merge = main();
    const carol = await tool(bearer, "publish", {
      repository: "finance",
      draft: "carol/columns",
      commit: commits["carol/columns"] ?? "",
    });
    expect(carol.refused).toBe(true);
    expect(carol.text).toContain(`conflicts with main (${merge}) in ${COLUMNS}`);
    expect(main()).toBe(merge);
  });

  await test.step("a branch build keeps its snapshot; its changes are diffed on demand from two snapshots", async () => {
    const previousMain = main();
    // A first branch from main changes one say of one video.
    gitOk(work, "fetch", "origin", "main");
    gitOk(work, "switch", "-c", "diff/first", previousMain);
    await edit(SHORT, "say`Two Columns Short by Alice`", "say`Two Columns Short by Diff One`");
    gitOk(work, "add", ".");
    gitOk(work, "commit", "-m", "diff one");
    gitOk(work, "push", "origin", "diff/first");
    const first = gitOk(work, "rev-parse", "HEAD");
    commits["diff/first"] = first;
    await expect
      .poll(
        async () => {
          const line = (await listed("finance", "diff/first")).split("\n")[0] ?? "";
          return line.includes(": building") ? "" : line;
        },
        { timeout: 180_000, intervals: [2000] },
      )
      .toContain(`@${first} `);
    const snapshot = r2Json(app, `jobs/finance@${first}/build/1.snapshot.json`);
    expect(Reflect.get(Object(snapshot), "aula")).toEqual(expect.any(String));
    // The snapshot of the base job is there too; no diff is stored: the app diffs the two snapshots on demand.
    expect(r2Has(app, `jobs/finance@${previousMain}/build/1.snapshot.json`)).toBe(true);
    expect(r2Has(app, `jobs/finance@${first}/build/1.diff.json`)).toBe(false);
    const firstProps = await inertiaProps(session, "/projects/finance/drafts/diff/first");
    const firstChanges = Object(firstProps["changes"]);
    expect(firstChanges["base"]).toBe(previousMain);
    const videos = firstChanges["videos"];
    expect(Array.isArray(videos)).toBe(true);
    const list = Array.isArray(videos) ? videos.map((video) => Object(video)) : [];
    const shortVideo = list.find((video) => Reflect.get(video, "id") === "two-columns-short");
    const columns = list.find((video) => Reflect.get(video, "id") === "two-columns");
    expect(Reflect.get(Object(shortVideo), "state")).toBe("changed");
    expect(Reflect.get(Object(columns), "state")).toBe("same");
    const chapters = Reflect.get(Object(shortVideo), "chapters");
    const changed = Array.isArray(chapters)
      ? chapters.filter((chapter) => Reflect.get(Object(chapter), "state") === "changed")
      : [];
    expect(changed).toHaveLength(1);
    const lines = Reflect.get(Object(changed[0]), "lines");
    const texts = Array.isArray(lines)
      ? lines.map(
          (line) => `${String(Reflect.get(Object(line), "change"))}:${String(Reflect.get(Object(line), "text"))}`,
        )
      : [];
    expect(texts).toEqual(["removed:Two Columns Short by Alice.", "added:Two Columns Short by Diff One."]);
    const [firstLine, firstChangesLine] = (await listed("finance", "diff/first")).split("\n");
    expect(firstLine).toContain(`@${first} `);
    expect(firstChangesLine).toBe("    changes 1 video, 1 chapter");

    // Publish it, then a second branch from the new main changes another say: its diff has only
    // its own change.
    const publishedFirst = await tool(bearer, "publish", { repository: "finance", draft: "diff/first", commit: first });
    expect(publishedFirst.refused, publishedFirst.text).toBe(false);
    const fourth = mainVersion(work);
    expect(fourth.parents).toEqual([previousMain]);
    expect(tree(work, fourth.commit)).toBe(tree(work, first));
    gitOk(work, "switch", "-c", "diff/second", first);
    await edit(COLUMNS, "say`Two Columns by Bob`", "say`Two Columns by Diff Two`");
    gitOk(work, "add", ".");
    gitOk(work, "commit", "-m", "diff two");
    gitOk(work, "push", "origin", "diff/second");
    const second = gitOk(work, "rev-parse", "HEAD");
    commits["diff/second"] = second;
    await expect
      .poll(
        async () => {
          const line = (await listed("finance", "diff/second")).split("\n")[0] ?? "";
          return line.includes(": building") ? "" : line;
        },
        { timeout: 180_000, intervals: [2000] },
      )
      .toContain(`@${second} `);
    expect(r2Has(app, `jobs/finance@${second}/build/1.diff.json`)).toBe(false);
    const secondProps = await inertiaProps(session, "/projects/finance/drafts/diff/second");
    const secondChanges = Object(secondProps["changes"]);
    expect(secondChanges["base"]).toBe(first);
    const secondVideos = secondChanges["videos"];
    const secondList = Array.isArray(secondVideos) ? secondVideos.map((video) => Object(video)) : [];
    expect(Reflect.get(Object(secondList.find((video) => Reflect.get(video, "id") === "two-columns")), "state")).toBe(
      "changed",
    );
    expect(
      Reflect.get(Object(secondList.find((video) => Reflect.get(video, "id") === "two-columns-short")), "state"),
    ).toBe("same");
    const [secondLine, secondChangesLine] = (await listed("finance", "diff/second")).split("\n");
    expect(secondLine).toContain(`@${second} `);
    expect(secondChangesLine).toBe("    changes 1 video, 1 chapter");
  });

  await test.step("the web app closes a draft, a new push opens it again, and the web app archives a repository", async () => {
    const broken = commits["broken"] ?? "";
    await page.goto(`${APP}/projects/finance/drafts`);
    await page.getByRole("button", { name: "Close broken" }).click();
    await expect(page.getByRole("link", { name: "broken", exact: true })).toBeHidden();
    // Close moves no draft: the archive keeps its head as closed.
    expect(refOf(work, "refs/heads/broken")).toBe(broken);
    const closed = gitOk(work, "ls-remote", "origin", "refs/archive/broken/*");
    expect(closed).toMatch(new RegExp(`^${broken}\trefs/archive/broken/closed-\\d+$`));
    await page.goto(`${APP}/projects/finance/drafts?state=closed`);
    await expect(page.getByRole("row").filter({ hasText: "broken" })).toContainText("Closed");
    expect(await listed("finance", "broken")).toBe("");
    // A push of a new commit opens it again.
    gitOk(work, "switch", "broken");
    await writeFile(join(work, "reopen.txt"), "again\n");
    gitOk(work, "add", "reopen.txt");
    gitOk(work, "commit", "-m", "open again");
    gitOk(work, "push", "origin", "broken");
    const reopened = gitOk(work, "rev-parse", "HEAD");
    await expect
      .poll(async () => (await listed("finance", "broken")).split("\n")[0] ?? "", { timeout: 60_000 })
      .toContain(`@${reopened}`);
    await page.goto(`${APP}/projects/finance/drafts`);
    await expect(page.getByRole("row").filter({ hasText: "broken" })).toContainText("Open");

    await page.goto(`${APP}/`);
    // Archive then Cancel keeps the repository.
    await page.getByRole("button", { name: "More about onboarding" }).click();
    await page.getByRole("menuitem", { name: "Archive" }).click();
    const dialog = page.getByRole("alertdialog");
    await expect(dialog.getByRole("heading", { name: "Archive onboarding?" })).toBeVisible();
    await expect(dialog).toContainText(
      "Its videos stop playing, and nobody can push to it. Type the name of the project to confirm.",
    );
    const archiveButton = dialog.getByRole("button", { name: "Archive project" });
    await expect(archiveButton).toBeDisabled();
    await dialog.getByRole("textbox").fill("onboardin");
    await expect(archiveButton).toBeDisabled();
    await dialog.getByRole("textbox").fill("onboarding");
    await expect(archiveButton).toBeEnabled();
    // The danger button ends its gradient on aula's error red (#2218).
    await expectWhiteText(archiveButton, "--aula-error");
    await dialog.getByRole("button", { name: "Cancel" }).click();
    await expect(dialog).toBeHidden();
    await expect(section(page, "onboarding")).toBeVisible();
    expect((await tool(bearer, "list", {})).text).toContain("onboarding");

    // Archive with the name hides the repository from the pages and the MCP tools, refuses its
    // links, pushes and publishes, and refuses a new repository with its name.
    await page.getByRole("button", { name: "More about onboarding" }).click();
    await page.getByRole("menuitem", { name: "Archive" }).click();
    const archiveDialog = page.getByRole("alertdialog");
    await archiveDialog.getByRole("textbox").fill("onboarding");
    await archiveDialog.getByRole("button", { name: "Archive project" }).click();
    await page.waitForURL(`${APP}/`);
    await expect(section(page, "onboarding")).toBeHidden();
    await expect(section(page, "finance")).toBeVisible();
    expect((await tool(bearer, "list", {})).text).not.toContain("onboarding");
    const archived = d1Rows(
      app,
      "SELECT repository, archived_by, archived FROM archived_repositories WHERE repository = 'onboarding'",
    );
    expect(archived).toHaveLength(1);
    expect(archived[0]?.["archived_by"]).toBe("alice@example.com");
    expect(String(archived[0]?.["archived"])).not.toBe("");

    // Its pages and links give 404, and the MCP tools show, remote and publish refuse it.
    const archivedPage = await fetch(`${APP}/projects/onboarding`, {
      headers: { Cookie: `aula-session=${session}` },
    });
    expect(archivedPage.status).toBe(404);
    for (const link of [
      `${APP}/r/onboarding/two-columns-short/`,
      `${APP}/r/onboarding/@${firstWeek}/two-columns-short/`,
    ]) {
      const answer = await fetch(link, { redirect: "manual" });
      expect(answer.status, link).toBe(404);
    }
    const shown = await tool(bearer, "show", { links: [`${APP}/r/onboarding/two-columns-short/`] });
    expect(shown.refused).toBe(true);
    expect(shown.text).toContain("the repository onboarding is archived");
    const refusedRemote = await tool(bearer, "remote", { repository: "onboarding" });
    expect(refusedRemote.refused).toBe(true);
    expect(refusedRemote.text).toContain("the repository onboarding is archived");
    const refusedPublish = await tool(bearer, "publish", {
      repository: "onboarding",
      draft: "first-week",
      commit: firstWeek,
    });
    expect(refusedPublish.refused).toBe(true);
    expect(refusedPublish.text).toContain("the repository onboarding is archived");

    // A push is refused with the same message, and a new repository of the name is refused too.
    gitOk(onboarding, "switch", "first-week");
    await writeFile(join(onboarding, "archived.txt"), "after archive\n");
    gitOk(onboarding, "add", ".");
    gitOk(onboarding, "commit", "-m", "after archive");
    const push = git(onboarding, "push", "origin", "first-week");
    expect(push.status).not.toBe(0);
    expect(push.output).toContain("the repository onboarding is archived");
    const duplicate = await actionAs(session, "/projects", "POST", { name: "onboarding" });
    expect(duplicate.status).toBe(200);
    expect(await duplicate.text()).toContain("the repository onboarding is archived");
    expect((await tool(bearer, "list", {})).text).not.toContain("onboarding");
  });

  await test.step("Sign out ends the session at Keycloak too", async () => {
    await page.getByRole("button", { name: "alice@example.com" }).click();
    await page.getByRole("menuitem", { name: "Sign out" }).click();
    // Keycloak asks to confirm a sign-out that has no ID token, then comes back to the app, which
    // has no session: it sends the browser to the sign-in page of the issuer.
    await page.locator("#kc-logout").click();
    await page.waitForURL((url) => url.href.startsWith(`${ISSUER}/protocol/openid-connect/auth`));
    await expect(page.getByText("alice@example.com")).toHaveCount(0);
  });

  await test.step("every page and link sends the browser to sign-in, and the media origin refuses a direct request", async () => {
    // Every page and link needs a session: with no session the app sends the browser to /login with
    // next.
    const root = await fetch(`${APP}/`, { redirect: "manual" });
    expect(root.status).toBe(302);
    expect(root.headers.get("location")).toBe(`/login?next=${encodeURIComponent("/")}`);
    for (const link of [published("two-columns"), preview("maria/two-columns", "two-columns")]) {
      const path = new URL(link).pathname;
      const answer = await fetch(link, { redirect: "manual" });
      expect(answer.status, link).toBe(302);
      expect(answer.headers.get("location"), link).toBe(`/login?next=${encodeURIComponent(path)}`);
    }
    // The link of a series with no video asks for sign-in first, and keeps the link for next.
    const series = await fetch(`${APP}/r/finance/`, { redirect: "manual" });
    expect(series.status).toBe(302);
    expect(series.headers.get("location")).toBe(`/login?next=${encodeURIComponent("/r/finance/")}`);
    // The media origin checks the sign-in before it reads the site: no grant or cookie gets 403,
    // also for a site that does not exist.
    for (const path of [`/s/${site}/two-columns/`, `/s/${site}/two-columns/aula-bundle.json`, "/s/nosuchlinkxx/"]) {
      expect((await fetch(`${MEDIA}${path}`)).status, path).toBe(403);
    }
  });

  await test.step("a member signs in at a video link, and each link plays", async () => {
    await page.goto(published("two-columns"));
    await page.waitForURL((url) => url.href.startsWith(`${ISSUER}/protocol/openid-connect/auth`));
    await page.locator("#username").fill("alice");
    await page.locator("#password").fill("alice");
    await page.locator("#kc-login").click();
    await page.waitForURL(published("two-columns"));
    expect(page.url()).toBe(published("two-columns"));
    await expect(page.locator(".aula-top-bar")).toBeVisible();
    await plays(page);
    await page.goto(preview("maria/two-columns", "two-columns"));
    expect(page.url()).toBe(preview("maria/two-columns", "two-columns"));
    await plays(page);
    // The branch page frames the media origin from the app origin: the grant's cookie works in
    // that cross-site iframe too.
    await page.goto(`${APP}/projects/finance/drafts/bob/columns`);
    await plays(page.frameLocator('iframe[title="two-columns on bob/columns"]'));
  });
});
