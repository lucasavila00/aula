import type { ServerResponse } from "node:http";

import { expect, type Frame, type FrameLocator, type Locator, type Page, test } from "@playwright/test";
import type { NarrationLanguage, PlayerVideo } from "aula-contract";

import type {
  ActivityProps,
  ActivityView,
  InstallActivityProps,
  InstallOrgsProps,
  InstallPeopleProps,
  InstallSettingsProps,
  BranchesProps,
  BranchProps,
  Comment,
  CodeProps,
  CommitProps,
  CommitsProps,
  DownloadsProps,
  ErrorProps,
  HistoryProps,
  IssuesProps,
  IssueView,
  ListedHomeProps,
  ListedProjectProps,
  OrgDraftsProps,
  OrgIssuesProps,
  OrgsProps,
  NarrationProps,
  OrgSettingsProps,
  PeopleProps,
  PersonSettingsProps,
  Role,
  TextErrors,
  TopBarData,
  ProjectProps,
  Refusal,
  ProjectRunsProps,
  ProjectSettingsProps,
  RunLog,
  RunProps,
  RunsProps,
  ShownRevision,
  VersionProps,
  VideosProps,
  WelcomeProps,
  VideoProps,
  VideoParagraph,
} from "aula-cloud-client/contract";
import { clockOf } from "aula-ui/clock";
import { type App, appServer, FILE_MISSING, type Shown } from "../app-server.ts";
import { draftCard, openChat, publishedCard, watched } from "../card-chat.ts";
import { expectNarrator, holdClose, pickSetting, press, twiceSpeed } from "../controls.ts";
import {
  ALL_SOUNDS,
  listedVideo,
  mediaServer,
  NO_SOUND,
  PREBUILT,
  SECOND,
  VIDEO,
  videoStart,
} from "../hosted-media.ts";
import { FULL_PLAYER, playerChunk, PREBUILT_PLAYER, withNoHash } from "../site-names.ts";

// The web app and the card of aula-cloud when a file is missing (ADR 43). The server here is only
// the Inertia protocol, the files of the web app, with the pages of the
// Storybook. The videos are on a second server, with a built site and its real player.
// cloud.spec.ts tests the real server.

const CODE = "/acme/projects/demo-videos/code";
const FOLDER = "/acme/projects/demo-videos/tree/main/src";
const FILE = "/acme/projects/demo-videos/blob/main/src/pages.tsx";
const COMMITS = "/acme/projects/demo-videos/commits/main";
const AT_COMMIT = "/acme/projects/demo-videos/tree/8831a6c/src";
const VIDEO_PAGE = "/acme/v/3q2-7wAAECk0NTY3ODkxMg";
/** The pages of the Storybook. The name is not a literal of the import: TypeScript does not check the React files
 * of that package with the options of this one. */
const FIXTURES = import.meta.resolve("aula-storybook/cloud/fixtures");
const {
  branchChanges,
  branchesCodeModeOff,
  branchOutOfDate,
  branchOutOfDateBuilding,
  codeAtCommit,
  codeFileWriter,
  codeTreeWriter,
  commitsFrom,
  downloadsAllStates,
  downloadsPlain,
  errorConflict,
  errorNotFound,
  historyTypicalWriter,
  listedHome,
  listedProject,
  projectCodeModeOff,
  settingsPrivate,
  versionTypicalWriter,
  videosCodeModeOff,
  videosManyProjects,
  videoOfClosedDraft,
  videoOfOpenDraft,
  videoOfPublishedDraft,
  videoOfUnlisted,
  videoOfVersion,
  videoTypical,
  welcome,
}: {
  branchChanges: BranchProps;
  branchesCodeModeOff: BranchesProps;
  branchOutOfDate: BranchProps;
  branchOutOfDateBuilding: BranchProps;
  codeAtCommit: CodeProps;
  codeFileWriter: CodeProps;
  codeTreeWriter: CodeProps;
  commitsFrom: (start: number) => CommitsProps;
  downloadsAllStates: DownloadsProps;
  downloadsPlain: DownloadsProps;
  errorConflict: ErrorProps;
  errorNotFound: ErrorProps;
  historyTypicalWriter: HistoryProps;
  listedHome: ListedHomeProps;
  listedProject: ListedProjectProps;
  settingsPrivate: ProjectSettingsProps;
  projectCodeModeOff: ProjectProps;
  versionTypicalWriter: VersionProps;
  videosCodeModeOff: VideosProps;
  videosManyProjects: VideosProps;
  videoOfClosedDraft: VideoProps;
  videoOfOpenDraft: VideoProps;
  videoOfPublishedDraft: VideoProps;
  videoOfUnlisted: VideoProps;
  videoOfVersion: VideoProps;
  videoTypical: VideoProps;
  welcome: WelcomeProps;
} = await import(FIXTURES);
/** The page of each kind of change, by the name of its story. */
const { changesPages }: { changesPages: Record<string, { component: string; props: object }> } = await import(
  import.meta.resolve("aula-storybook/cloud/changes")
);
const {
  plain,
  plainDraft,
  plainVersion,
}: {
  plain: <P extends Pick<BranchProps, "bar">>(props: P) => P;
  plainDraft: (props: BranchProps) => BranchProps;
  plainVersion: (props: VersionProps) => VersionProps;
} = await import(import.meta.resolve("aula-storybook/cloud/plain"));
const happyPath = (file: string) => import(import.meta.resolve(`aula-storybook/happy-path/${file}`));
const {
  draft: happyDraft,
  draftInReview,
  history: happyHistory,
  projectIssues,
  projectIssuesClosed,
  published: publishedDraft,
  videoManyIssues,
  videoOfDraft,
}: Record<"draft" | "draftInReview" | "published", BranchProps> & {
  history: HistoryProps;
} & Record<"videoManyIssues" | "videoOfDraft", (frame: string) => VideoProps> &
  Record<"projectIssues" | "projectIssuesClosed", IssuesProps> = await happyPath("data");
const {
  activityFrom,
  noActivity,
}: {
  activityFrom: (view: ActivityView, start: number, q?: string | null | undefined) => ActivityProps;
  noActivity: ActivityProps;
} = await happyPath("activity");
const {
  narration,
  narrationOfMember,
  narrationPlain,
}: Record<"narration" | "narrationOfMember" | "narrationPlain", NarrationProps> = await happyPath("narration");
const { orgs }: { orgs: OrgsProps } = await happyPath("data");
const { people }: { people: PeopleProps } = await happyPath("people");
const { orgSettings, orgSettingsOfAdmin }: Record<"orgSettings" | "orgSettingsOfAdmin", OrgSettingsProps> =
  await happyPath("org-settings");
const { personSettings }: { personSettings: PersonSettingsProps } = await happyPath("person-settings");
const { barOf }: { barOf: (role: Role) => Pick<TopBarData, "rights"> } = await happyPath("roles");
const {
  homeOfBen,
  homeWithArchived,
  manyDrafts,
  orgDrafts,
  orgIssues,
}: Record<"homeOfBen" | "homeWithArchived", VideosProps> & {
  manyDrafts: BranchesProps;
  orgDrafts: OrgDraftsProps;
  orgIssues: OrgIssuesProps;
} = await happyPath("lists");

/** The page for an admin, when its project is archived. */
const archivedOf = <P extends { readonly bar: TopBarData }>(props: P): P => ({
  ...props,
  bar: { ...props.bar, ...barOf("admin"), archived: true },
});
/** The page of a video of an archived project. */
const videoArchived: VideoProps = { ...archivedOf(videoTypical), share: null, takes: null };

/** The page with an issue on the last paragraph of the second chapter. */
const WITH_ISSUE = videoTypical.paragraphs.findLast((one) => one.chapterNumber === 2);
const videoIssues: VideoProps = {
  ...videoTypical,
  issues: [
    {
      id: "a4c81f37-6b1d-4e8a-a3f7-2c90d5e41b86",
      linkId: videoTypical.localId,
      chapter: WITH_ISSUE?.chapter ?? "",
      paragraph: WITH_ISSUE?.text ?? "",
      text: "Say it slowly.",
      person: "ben@example.com",
      platform: "web",
      time: "2026-12-18T09:20:00.000Z",
      place: { chapter: WITH_ISSUE?.chapter ?? "", number: WITH_ISSUE?.number ?? 0, seconds: null },
    },
  ],
};

/** The time of that issue with the voice `voice`. */
const timeWith = (voice: string): string => clockOf(WITH_ISSUE?.starts[voice] ?? Number.NaN);

/** Counts the loads of the documents of `page` whose URL starts with `url()`. A redirect is one load. */
function countLoads(page: Page, url: () => string): () => number {
  let loads = 0;
  page.on("request", (request) => {
    if (request.isNavigationRequest() && request.redirectedFrom() == null && request.url().startsWith(url()))
      loads += 1;
  });
  return () => loads;
}

for (const deploys of [true, false]) {
  test(`a missing chunk and ${deploys ? "a new" : "the same"} version of the web app`, async ({ page }) => {
    const app: App = { version: "1.0.0", visits: [] };
    let gone = true;
    await using server = await appServer(
      app,
      { [CODE]: { component: "Code", props: () => codeFileWriter } },
      (path) => {
        if (!path.startsWith("/app/assets/") || !gone) return true;
        if (deploys) app.version = "1.0.1";
        return false;
      },
    );
    page.on("request", (request) => {
      if (request.isNavigationRequest() && app.version === "1.0.1") gone = false;
    });
    const loads = countLoads(page, () => server.url);
    await page.goto(new URL(CODE, server.url).href);
    if (deploys) {
      await expect.poll(loads).toBe(2);
      await expect(page.locator(".shiki").first()).toBeVisible();
      await expect(page.getByRole("alert")).toHaveCount(0);
    } else {
      await expect(page.getByRole("alert")).toContainText("/app/assets/");
      expect(loads()).toBe(1);
    }
    expect(app.visits).toEqual([CODE]);
  });

  test(`a missing file of the player in its frame and ${deploys ? "a new" : "the same"} version of the web app`, async ({
    page,
  }) => {
    const app: App = { version: "1.0.0", visits: [] };
    let appUrl = "";
    await using media = await mediaServer(
      () => appUrl,
      (path) => {
        const gone = path === `/${playerChunk("paint-worker")}`;
        if (gone && deploys) app.version = "1.0.1";
        return !gone;
      },
      NO_SOUND,
    );
    const props = (): VideoProps => inPlayer(media.url, videoTypical, "");
    await using server = await appServer(app, { [VIDEO_PAGE]: { component: "Video", props } }, () => true);
    appUrl = server.url;
    const loads = countLoads(page, () => server.url);
    const frames = countLoads(page, () => media.url);
    await page.goto(new URL(VIDEO_PAGE, server.url).href);
    // The web app gets the event, and asks its server.
    await expect.poll(() => app.visits).toEqual(deploys ? expect.arrayContaining([VIDEO_PAGE]) : [VIDEO_PAGE]);
    if (deploys) {
      await expect.poll(loads).toBe(2);
    }
    // The file is missing again after the load: the frame shows its error, and nothing loads again.
    await expect(page.frameLocator("iframe").getByRole("alert")).toContainText(
      `${playerChunk("paint-worker")} did not load`,
    );
    await expect.poll(() => app.visits.length).toBe(deploys ? 2 : 1);
    expect(loads()).toBe(deploys ? 2 : 1);
    expect(frames()).toBe(deploys ? 2 : 1);
    await expect(page.locator("main iframe")).toBeVisible();
  });
}

test("the old and the new text of a paragraph are side by side, and one below the other on a phone", async ({
  page,
}) => {
  const path = "/acme/projects/demo-videos/drafts/a";
  await using server = await appServer(
    { version: "1.0.0", visits: [] },
    { [path]: { component: "Branch", props: () => branchChanges } },
    () => true,
  );
  await page.goto(new URL(path, server.url).href);
  const chapter = page.getByRole("listitem", { name: "Chapter What interest is", exact: true });
  const before = chapter.getByRole("paragraph").filter({ hasText: /^Before: .*Interest/ });
  const now = chapter.getByRole("paragraph").filter({ hasText: /^Now: .*Interest/ });
  await expect(before.locator("mark")).toHaveText(["money."]);
  await expect(now.locator("mark")).toHaveText(["time."]);
  await expect(chapter.getByText("1 paragraph unchanged")).toHaveCount(2);
  const removed = chapter.getByRole("paragraph").filter({ hasText: "This is a reserve." });
  const added = chapter.getByRole("paragraph").filter({ hasText: "You pay it each year." });
  const places = async () => {
    const boxes = await Promise.all([before, now, removed, added].map((one) => one.boundingBox()));
    return boxes.map((box) => ({ left: Math.round(box?.x ?? 0), top: Math.round(box?.y ?? 0) }));
  };
  const [old, next, gone, more] = await places();
  expect(old?.top).toBe(next?.top);
  expect(old?.left).toBeLessThan(next?.left ?? 0);
  expect([gone?.left, more?.left]).toEqual([old?.left, next?.left]);
  await expect(before.getByText("−")).toBeVisible();
  await expect(now.getByText("+")).toBeVisible();

  await page.setViewportSize({ width: 390, height: 844 });
  const [oldPhone, nextPhone, ...rest] = await places();
  expect(oldPhone?.top).toBeLessThan(nextPhone?.top ?? 0);
  expect([nextPhone, ...rest].map((one) => one?.left)).toEqual([oldPhone?.left, oldPhone?.left, oldPhone?.left]);
  await expect(before.getByText("−")).toBeVisible();
  await expect(now.getByText("+")).toBeVisible();
});

test("a draft that does not have the newest version cannot be published, until its agent updates it", async ({
  page,
}) => {
  const path = "/acme/projects/demo-videos/drafts/a";
  let draft: BranchProps = branchOutOfDateBuilding;
  await using server = await appServer(
    { version: "1.0.0", visits: [] },
    { [path]: { component: "Branch", props: () => draft } },
    () => true,
  );
  await page.goto(new URL(path, server.url).href);
  const publish = page.getByRole("button", { name: /^Publish revision/ });
  const why = page.getByText("Version 4 is not in this draft. Ask your agent to update the draft");
  await expect(publish).toBeDisabled();
  // The app can still add the version after the build.
  await expect(why).toHaveCount(0);
  // The build passed, and then the agent pushed a merge of main.
  for (const [next, count] of [
    [branchOutOfDate, 1],
    [branchChanges, 0],
  ] as const) {
    draft = next;
    await page.reload();
    await expect(page.getByRole("region", { name: "Changes", exact: true })).toBeVisible();
    await expect(why).toHaveCount(count);
    await expect(publish).toBeEnabled({ enabled: count === 0 });
  }
});

/** The page `draft`, with the state `check` of its newest revision. */
const withCheck = (draft: BranchProps, check: BranchProps["newest"]["check"]): BranchProps => ({
  ...draft,
  newest: { ...draft.newest, check },
});

/** The code changes of the head `head` of a draft: one file with its name. */
const changesAt = (head: string): BranchProps["codeChanges"] => ({
  files: [
    {
      path: `${head}.md`,
      oldPath: null,
      status: "added",
      oldMode: null,
      newMode: "100644",
      diff: { kind: "text", additions: 1, deletions: 0, patch: "@@ -0,0 +1 @@\n+one\n", old: "", new: "one\n" },
    },
  ],
  omitted: 0,
});

test("a reload in the background that fails changes nothing on the page, and the next one shows the new data", async ({
  page,
}) => {
  const path = "/acme/projects/demo-videos/drafts/building";
  let check: BranchProps["newest"]["check"] = {
    state: "running",
    detail: { run: 455, place: null, warningCount: 0, step: null },
  };
  let [polls, commit] = [0, branchChanges.commit];
  await using server = await appServer(
    { version: "1.0.0", visits: [] },
    {
      [path]: {
        component: "Branch",
        props: () => {
          polls += 1;
          return { ...withCheck(branchChanges, check), commit, codeChanges: changesAt(commit) };
        },
        once: () => ({ prop: "codeChanges", key: `code:${commit}` }),
      },
    },
    () => true,
  );
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto(new URL(path, server.url).href);
  const building = page.getByText("Revision 2 is being prepared");
  await expect(building).toBeVisible();
  // The answers with the same head have no code changes, and the page keeps its own. A new head brings its changes.
  const diffOf = (head: string) => page.getByRole("main").getByText(`${head}.md`).first();
  const before = polls;
  await expect.poll(() => polls).toBeGreaterThan(before + 1);
  await expect(diffOf(commit)).toBeVisible();
  const old = commit;
  commit = "f".repeat(40);
  await expect(diffOf(commit)).toBeVisible();
  await expect(diffOf(old)).toHaveCount(0);
  // The page reloads its data while the build runs. First the server fails, and then the network.
  let failures = 0;
  await page.route(
    (url) => url.pathname === path,
    async (route) => {
      failures += 1;
      if (failures > 1) {
        await route.abort();
        return;
      }
      const { bar, head } = branchChanges;
      const props = { errors: {}, bar, head, status: 500, refusal: { code: "failed" }, back: path };
      await route.fulfill({
        status: 500,
        headers: { "Content-Type": "application/json", "X-Inertia": "true" },
        body: JSON.stringify({ component: "Error", props, url: path, version: "1.0.0" }),
      });
    },
    { times: 2 },
  );
  await expect.poll(() => failures).toBe(2);
  await expect(building).toBeVisible();
  check = branchChanges.newest.check;
  await expect(building).toHaveCount(0);
  await expect(page.getByRole("heading", { level: 1, name: branchChanges.name, exact: true })).toBeVisible();
  expect(errors).toEqual([]);
});

test("Rename of a draft starts in its field, and says there why it refuses an empty name", async ({ page }) => {
  const [draft, action] = ["/acme/projects/demo-videos/drafts/a", "/acme/actions/draft/rename"];
  const bodies: unknown[] = [];
  let name = branchChanges.name;
  const shown = (): BranchProps => ({ ...branchChanges, name });
  await using server = await appServer(
    { version: "1.0.0", visits: [] },
    {
      [draft]: { component: "Branch", props: shown },
      [action]: {
        component: "Branch",
        url: draft,
        props: (_, body) => {
          bodies.push(Reflect.get(Object(body), "name"));
          const next = String(bodies.at(-1));
          if (next === "") return { ...shown(), errors: { name: { code: "empty" } } };
          name = next;
          return shown();
        },
      },
    },
    () => true,
  );
  for (const width of [1280, 390]) {
    name = branchChanges.name;
    bodies.length = 0;
    await page.setViewportSize({ width, height: 800 });
    await page.goto(new URL(draft, server.url).href);
    await page.getByRole("button", { name: `More about ${name}` }).click();
    await page.getByRole("menuitem", { name: "Rename" }).click();
    const dialog = page.getByRole("dialog", { name: `Rename ${name}` });
    const field = dialog.getByRole("textbox", { name: "Name" });
    await expect(field).toBeFocused();
    await expect(field).toHaveValue(name);
    for (const empty of ["", "   "]) {
      await field.fill(empty);
      await expect(dialog).not.toContainText("Type a name.");
      await dialog.getByRole("button", { name: "Rename" }).click();
      await expect(dialog).toContainText("Type a name.");
      await expect(field).toBeFocused();
    }
    await field.fill(" Two bonds ");
    await page.keyboard.press("Enter");
    await expect(dialog).toHaveCount(0);
    await expect(page.getByRole("heading", { level: 1, name: "Two bonds" })).toBeVisible();
    expect(bodies).toEqual(["", "", "Two bonds"]);
  }
});

/** `props` for a person with this code mode. All pages of a person have the same one: after a change, Back asks the server for the
 * page again. */
const inMode = <P extends { readonly bar: TopBarData }>(codeMode: boolean, props: P): P => ({
  ...props,
  bar: { ...props.bar, codeMode },
});

test("the tabs of a draft and of a version are in the URL and ask for no page, and the tab Commits of the code is a page", async ({
  page,
}) => {
  const app: App = { version: "1.0.0", visits: [] };
  const [draft, version] = ["/acme/projects/demo-videos/drafts/a", "/acme/projects/demo-videos/history/1"];
  await using server = await appServer(
    app,
    {
      [draft]: { component: "Branch", props: () => branchChanges },
      [version]: { component: "Version", props: () => versionTypicalWriter },
      [CODE]: { component: "Code", props: () => codeFileWriter },
      [FILE]: { component: "Code", props: () => codeFileWriter },
      [FOLDER]: { component: "Code", props: () => codeTreeWriter },
      [AT_COMMIT]: { component: "Code", props: () => codeAtCommit },
      [COMMITS]: { component: "Commits", props: () => commitsFrom(0) },
    },
    () => true,
  );
  const tab = (name: string) => page.getByRole("tab", { name, exact: true });
  for (const path of [draft, version]) {
    await page.goto(new URL(path, server.url).href);
    await expect(tab("Changes")).toHaveAttribute("aria-selected", "true");
    await tab("Videos").click();
    await expect(page.getByRole("region", { name: "Videos", exact: true })).toBeVisible();
    await expect(page.getByRole("region", { name: "Changes", exact: true })).toHaveCount(0);
    await expect(page).toHaveURL(new URL(`${path}?tab=videos`, server.url).href);
    await tab("Changes").click();
    await expect(page.getByRole("region", { name: "Changes", exact: true })).toBeVisible();
    await expect(page).toHaveURL(new URL(path, server.url).href);
    // Back shows the tab before, and a load shows the tab of the URL.
    await page.goBack();
    await expect(tab("Videos")).toHaveAttribute("aria-selected", "true");
    await page.goBack();
    await expect(tab("Changes")).toHaveAttribute("aria-selected", "true");
    await page.goForward();
    await expect(tab("Videos")).toHaveAttribute("aria-selected", "true");
    await page.reload();
    await expect(page.getByRole("region", { name: "Videos", exact: true })).toBeVisible();
  }
  expect(app.visits).toEqual([]);
  // The code of a file, then the page of the commits of its branch, and the file again.
  await page.goto(new URL(CODE, server.url).href);
  await expect(page.locator(".shiki").first()).toBeVisible();
  await expect(tab("Commits")).toHaveAttribute("href", COMMITS);
  await tab("Commits").click();
  await expect(page.getByRole("table", { name: "Published versions" })).toBeVisible();
  await expect(page).toHaveURL(new URL(COMMITS, server.url).href);
  await page.goBack();
  await expect(page.locator(".shiki").first()).toBeVisible();
  await expect(tab("Files")).toHaveAttribute("aria-selected", "true");
  await expect(page).toHaveURL(new URL(CODE, server.url).href);
  expect(app.visits).toEqual([COMMITS]);
  // The folder of the file, then the file again: each is a visit, and the browser shows the data of the new page.
  const main = page.getByRole("main");
  await main.getByRole("link", { name: "src", exact: true }).click();
  await expect(main.getByRole("link", { name: "format.ts", exact: true })).toBeVisible();
  await main.getByRole("link", { name: "pages.tsx", exact: true }).click();
  await expect(page.locator(".shiki").first()).toBeVisible();
  expect(app.visits.slice(1)).toEqual([FOLDER, FILE]);
  // A commit is no branch: it has no page of commits.
  await page.goto(new URL(AT_COMMIT, server.url).href);
  await expect(tab("Files")).toBeVisible();
  await expect(tab("Commits")).toHaveCount(0);
});

test("Back shows a draft and a version with the tab that was open, and a video at the place where the person was", async ({
  page,
}) => {
  const app: App = { version: "1.0.0", visits: [] };
  const [draft, version] = ["/acme/projects/demo-videos/drafts/a", "/acme/projects/demo-videos/history/1"];
  const other = "/acme/projects/demo-videos/drafts/b";
  await using server = await appServer(
    app,
    {
      [draft]: { component: "Branch", props: () => branchChanges },
      [other]: { component: "Branch", props: () => branchChanges },
      [version]: { component: "Version", props: () => versionTypicalWriter },
      [VIDEO_PAGE]: {
        component: "Video",
        props: () => {
          const video = videoManyIssues("about:blank");
          const up = { project: "Demo videos", href: other, level: null };
          return inMode(true, { ...video, bar: { ...video.bar, up } });
        },
      },
    },
    () => true,
  );
  const tab = (name: string) => page.getByRole("tab", { name, exact: true });
  const videos = page.getByRole("region", { name: "Videos", exact: true });
  const place = () => page.evaluate(() => scrollY);
  const placeInHistory = () => page.evaluate(() => history.state.documentScrollPosition?.top);
  const comesBack = async (): Promise<void> => {
    await expect(page.locator("main iframe")).toBeVisible();
    await expect.poll(place).toBe(300);
  };
  for (const path of [draft, version]) {
    await page.goto(new URL(path, server.url).href);
    await tab("Videos").click();
    await videos.locator(`a[href^="${VIDEO_PAGE}"]`).first().click();
    await expect(page.locator("main iframe")).toBeVisible();
    expect(await place()).toBe(0);
    await page.evaluate(() => scrollTo(0, 300));
    // Inertia writes the place in the history a moment after the scroll.
    await expect.poll(placeInHistory).toBe(300);
    // An event and not a click: a click scrolls to the link first.
    await page.locator(`a[href="${other}"]`).first().dispatchEvent("click");
    // Another draft has its own tab, and opens at its top.
    await expect(tab("Changes")).toHaveAttribute("aria-selected", "true");
    expect(await place()).toBe(0);

    app.visits.length = 0;
    // The person scrolls at the moment of Back. Inertia writes that place 100 ms later, in the step of the video, and the
    // answer of the server comes after that.
    await page.route(
      new URL(VIDEO_PAGE, server.url).href,
      async (route) => {
        await expect.poll(placeInHistory).toBe(200);
        await route.continue();
      },
      { times: 1 },
    );
    await page.evaluate(() => {
      scrollTo(0, 200);
      history.back();
    });
    // The history has the place at once: a reload can come before Inertia writes it.
    const back = await page.waitForFunction(() => scrollY === 300 && { ...history.state.documentScrollPosition });
    expect(await back.jsonValue()).toEqual({ top: 300, left: 0 });
    await comesBack();
    // The video is from the server and not from the history.
    expect(app.visits).toEqual([VIDEO_PAGE]);
    await page.reload();
    await comesBack();
    await page.goto("about:blank");
    await page.goBack();
    await comesBack();

    await page.goBack();
    await expect(tab("Videos")).toHaveAttribute("aria-selected", "true");
    await expect(videos).toBeVisible();
    await expect(page).toHaveURL(new URL(`${path}?tab=videos`, server.url).href);
  }
});

test("the find of the browser opens each closed part of Changes and of Videos", async ({ page }) => {
  const [few, many] = ["/acme/projects/demo-videos/drafts/a", "/acme/projects/demo-videos/drafts/b"];
  await using server = await appServer(
    { version: "1.0.0", visits: [] },
    {
      [few]: { component: "Branch", props: () => branchChanges },
      [many]: { component: "Branch", props: () => changesPages["ManyChapters"]?.props ?? {} },
    },
    () => true,
  );
  const main = page.getByRole("main");
  for (const [path, tab, text, part] of [
    [few, "Changes", "This is the first video.", /First Video$/],
    [few, "Changes", "It has two sentences more.", "2 paragraphs unchanged"],
    [few, "Videos", "Find a video", /chapters$/],
    [few, "Changes", "Your first budget", "Unchanged 2"],
    // A closed chapter in a closed video: it has more than ten chapters that are not the same.
    [many, "Changes", "The tour ends here.", /A tour of a bank$/],
  ] as const) {
    await page.goto(new URL(path, server.url).href);
    await page.getByRole("tab", { name: tab, exact: true }).click();
    const words = main.getByText(text, { exact: true });
    const button = main.getByRole("button", { name: part });
    await expect(button).toHaveAttribute("aria-expanded", "false");
    await expect(words).toBeHidden();
    // Playwright cannot open the find bar. A link to a text sends the same event, `beforematch`, to the closed part.
    await page.evaluate((word) => {
      location.hash = `:~:text=${encodeURIComponent(word)}`;
    }, text);
    await expect(words).toBeVisible();
    await button.click();
    await expect(words).toBeHidden();
  }
});

test("each kind of change: what the page says, in order", { tag: "@chromium" }, async ({ page }) => {
  const paths = Object.entries(changesPages).map(([name, { component, props }]) => ({
    name,
    path: `/acme/projects/demo-videos/drafts/${name}`,
    shown: { component, props: () => props },
  }));
  await using server = await appServer(
    { version: "1.0.0", visits: [] },
    Object.fromEntries(paths.map(({ path, shown }) => [path, shown])),
    () => true,
  );
  for (const { name, path } of paths) {
    await page.goto(new URL(path, server.url).href);
    // The whole text, with each number: `toMatchAriaSnapshot` passes when the page has more lines than the file, and it
    // writes a number as a pattern. `soft`: the report has each page that differs, and not only the first one.
    const text = await page.getByRole("region", { name: "Changes", exact: true }).ariaSnapshot();
    expect.soft(`${text}\n`, name).toMatchSnapshot(`${name}.yml`);
  }
});

test("each title of a page and of its changes is a heading, with the level of its place", async ({ page }) => {
  const { OneVideoChanged, NotReady } = changesPages;
  const pages = {
    "/authorize": {
      component: "Authorize",
      props: { client: "Claude", redirectHost: "claude.ai", local: false, handle: "a", language: "en" },
    },
    "/acme/changes": {
      component: "Branch",
      props: { ...branchChanges, bar: { ...branchChanges.bar, codeMode: true } },
    },
    "/acme/not-ready": { component: "Branch", props: NotReady?.props ?? {} },
    "/acme/one-video": { component: "VideoDiff", props: OneVideoChanged?.props ?? {} },
  };
  await using server = await appServer(
    { version: "1.0.0", visits: [] },
    Object.fromEntries(
      Object.entries(pages).map(([path, { component, props }]) => [path, { component, props: () => props }]),
    ),
    () => true,
  );
  const main = page.getByRole("main");
  const titled = (level: number, name: string | RegExp) =>
    expect(main.getByRole("heading", { level, name })).toHaveCount(1);
  await page.goto(new URL("/authorize", server.url).href);
  await titled(1, "Allow Claude to use aula-cloud?");
  await page.goto(new URL("/acme/changes?tab=changes", server.url).href);
  await titled(2, /^Changes from version/);
  await titled(2, /^Code changes from version/);
  await titled(3, /^Changed$/);
  await page.goto(new URL("/acme/not-ready?tab=changes", server.url).href);
  await titled(2, /^Changes$/);
  await page.goto(new URL("/acme/one-video", server.url).href);
  await titled(2, /^Changes from/);
});

test("on a phone, the buttons of each page of an organization are below its title", async ({ page }) => {
  const pages = {
    "/acme": { component: "Videos", props: videosManyProjects, button: "New project" },
    "/acme/people": { component: "People", props: people, button: "Add person" },
    "/acme/narration": { component: "Narration", props: narration, button: "Ask your agent" },
  };
  await using server = await appServer(
    { version: "1.0.0", visits: [] },
    Object.fromEntries(
      Object.entries(pages).map(([path, { component, props }]) => [path, { component, props: () => props }]),
    ),
    () => true,
  );
  await page.setViewportSize({ width: 390, height: 800 });
  for (const [path, { button }] of Object.entries(pages)) {
    await page.goto(new URL(path, server.url).href);
    const title = await page.getByRole("heading", { level: 1 }).boundingBox();
    const below = await page.getByRole("main").getByRole("button", { name: button }).first().boundingBox();
    expect(below?.y ?? 0, path).toBeGreaterThanOrEqual((title?.y ?? 0) + (title?.height ?? Number.NaN));
  }
});

test("on a phone, the changes with long titles do not scroll sideways", async ({ page }) => {
  const path = "/acme/projects/demo-videos/drafts/a";
  await using server = await appServer(
    { version: "1.0.0", visits: [] },
    { [path]: { component: "Branch", props: () => changesPages["LongTitles"]?.props ?? {} } },
    () => true,
  );
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto(new URL(path, server.url).href);
  const changes = page.getByRole("region", { name: "Changes", exact: true });
  const closed = changes.getByRole("button", { expanded: false });
  while ((await closed.count()) > 0) await closed.first().click();
  // What goes over the right side of the section, also when its part cuts it.
  const wide = await changes.evaluate((region) =>
    [...region.querySelectorAll("*")]
      .filter((element) => element.getBoundingClientRect().right > region.getBoundingClientRect().right + 1)
      .map((element) => element.outerHTML.slice(0, 200)),
  );
  expect(wide).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(360);
});

/** The colours around the element with the focus, 1 px out of the middle of each side, in a screenshot of `page`. */
async function colorsAround(page: Page): Promise<number[][]> {
  const shot = (await page.screenshot({ scale: "css" })).toString("base64");
  return page.evaluate(async (base64) => {
    const image = document.createElement("img");
    image.src = `data:image/png;base64,${base64}`;
    await image.decode();
    const copy = document.createElement("canvas").getContext("2d");
    const box = document.activeElement?.getBoundingClientRect();
    if (copy == null || box == null) return [];
    copy.canvas.width = image.naturalWidth;
    copy.canvas.height = image.naturalHeight;
    copy.drawImage(image, 0, 0);
    const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
    return [
      [x, box.top - 1],
      [box.right + 1, y],
      [x, box.bottom + 1],
      [box.left - 1, y],
    ].map(([left = 0, top = 0]) => [...copy.getImageData(Math.floor(left), Math.floor(top), 1, 1).data.subarray(0, 3)]);
  }, shot);
}

test("the focus ring of each tab has its four sides, in light and dark, on a wide screen and on a phone", async ({
  page,
}) => {
  const app: App = { version: "1.0.0", visits: [] };
  const draft = "/acme/projects/demo-videos/drafts/a";
  await using server = await appServer(
    app,
    { [draft]: { component: "Branch", props: () => branchChanges } },
    () => true,
  );
  for (const width of [1280, 320]) {
    for (const colorScheme of ["light", "dark"] as const) {
      await page.setViewportSize({ width, height: 800 });
      await page.emulateMedia({ colorScheme });
      await page.goto(new URL(draft, server.url).href);
      const color = await page.evaluate(() =>
        getComputedStyle(document.documentElement).getPropertyValue("--aula-accent"),
      );
      const accent = [...Buffer.from(color.slice(1), "hex")];
      expect(accent).toHaveLength(3);
      // Each channel is less than 50 from the accent. A row that scrolls fades at its ends, and the ring is up to 2 px in
      // the 24 px of the fade: that changes a channel by 25 or less. A side that is cut has the colour of the page, whose
      // red and green are more than 125 from the accent.
      const ring = accent.map((channel) => expect.closeTo(channel, -2));
      const tabs = page.getByRole("tablist", { name: "Draft views" }).getByRole("tab");
      await tabs.first().focus();
      await page.keyboard.press("End");
      await expect(tabs.last()).toBeFocused();
      await page.keyboard.press("Home");
      for (const tab of await tabs.all()) {
        await expect(tab).toBeFocused();
        await expect.poll(() => colorsAround(page)).toEqual([ring, ring, ring, ring]);
        await page.keyboard.press("ArrowRight");
      }
    }
  }
});

test("on a phone, a page opens with its tab in full view, out of the fade at the end of the row", async ({ page }) => {
  await using server = await appServer(
    { version: "1.0.0", visits: [] },
    {
      "/acme/people": {
        component: "People",
        props: () => ({ ...people, bar: { ...people.bar, codeMode: true } }),
      },
    },
    () => true,
  );
  await page.setViewportSize({ width: 320, height: 800 });
  await page.goto(new URL("/acme/people", server.url).href);
  const tab = page.getByRole("tab", { selected: true });
  await expect(tab).toHaveAccessibleName("People Organization admin");
  // The space from each end of the row to the tab, in pixels.
  const space = () =>
    tab.evaluate((element) => {
      const [box, row] = [element, element.parentElement].map((one) => one?.getBoundingClientRect());
      return box == null || row == null ? 0 : Math.round(Math.min(box.left - row.left, row.right - box.right));
    });
  await expect.poll(space).toBeGreaterThanOrEqual(23);
});

/** The page of the video of a draft that shows `revision`. */
const atRevision = (revision: ShownRevision): VideoProps => {
  const { bar } = videoOfOpenDraft;
  return { ...videoOfOpenDraft, bar: { ...bar, draft: bar.draft && { ...bar.draft, revision } } };
};

test("the page of a video says that a newer revision of its draft came and is ready, and the video stays", async ({
  page,
}) => {
  const [path, next] = [
    "/acme/projects/demo-videos/revisions/1/videos/a/b",
    "/acme/projects/demo-videos/revisions/2/videos/a/b",
  ];
  let revision: ShownRevision = { number: 1, newest: 1, state: "passed", ready: null };
  await using server = await appServer(
    { version: "1.0.0", visits: [] },
    {
      [path]: { component: "Video", props: () => atRevision(revision) },
      [next]: {
        component: "Video",
        props: () => atRevision({ number: 2, newest: 2, state: "passed", ready: null }),
      },
    },
    () => true,
  );
  await page.clock.install();
  await page.goto(new URL(path, server.url).href);
  const status = page.getByRole("status").filter({ hasText: "Revision" });
  await expect(status).toHaveText("Revision 1Newest");
  const frame = page.locator("main iframe");
  await frame.evaluate((element) => element.setAttribute("data-same", ""));
  // A push comes, then its videos are ready. The page asks the server by itself.
  const old = page.getByText("This is revision 1 of 2.");
  const watch = page.getByRole("link", { name: "Watch revision 2", exact: true });
  revision = { number: 1, newest: 2, state: "running", ready: null };
  await page.clock.runFor(10_000);
  await expect(old).toBeVisible();
  await expect(page.getByText("Revision 2 is being prepared")).toBeVisible();
  await expect(watch).toHaveCount(0);
  revision = { number: 1, newest: 2, state: "passed", ready: { number: 2, link: next } };
  await page.clock.runFor(2000);
  await expect(page.getByText("Revision 2 is ready")).toBeVisible();
  await expect(frame).toHaveAttribute("data-same", "");
  await expect(page).toHaveURL(new URL(path, server.url).href);
  await watch.click();
  await expect(page).toHaveURL(new URL(next, server.url).href);
  await expect(status).toHaveText("Revision 2Newest");
});

test("the name of a draft is in the bar of its video, and on a phone in the line below the bar, in full", async ({
  page,
}) => {
  const name = "Shorter chapters for new teams";
  const { bar } = videoOfOpenDraft;
  const { up } = bar;
  if (up?.level == null) throw new Error("the bar has no draft");
  const level = { ...up.level, of: { kind: "draft", name } };
  let revision: ShownRevision | null | undefined = bar.draft?.revision;
  const props = () => ({
    ...videoOfOpenDraft,
    bar: { ...bar, up: { ...up, level }, draft: { ...bar.draft, revision } },
  });
  await using server = await appServer(
    { version: "1.0.0", visits: [] },
    { [VIDEO_PAGE]: { component: "Video", props } },
    () => true,
  );
  const inBar = page.locator(".aula-top-bar").getByRole("link", { name, exact: true });
  const links = page.getByRole("link", { name, exact: true });
  const arrow = page.getByRole("link", { name: `Up to ${name}`, exact: true });
  await page.goto(new URL(VIDEO_PAGE, server.url).href);
  await expect(inBar).toBeVisible();
  await expect(links).toHaveCount(1);
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(inBar).toBeHidden();
  await expect(links).toHaveCount(1);
  await expect(links).toHaveAttribute("href", level.href);
  await expect(arrow).toHaveAttribute("href", level.href);
  for (const button of ["Download video", "Review"])
    await expect(page.getByRole(button === "Review" ? "link" : "button", { name: button })).toBeVisible();
  // The full name: no part is cut.
  expect(await links.evaluate((link) => link.scrollWidth <= link.clientWidth)).toBe(true);
  await expect(page.getByText("Revision 2", { exact: true })).toBeVisible();
  // The banner of an older revision takes the full width, below the name.
  revision = { number: 1, newest: 2, state: "passed", ready: { number: 2, link: level.href } };
  await page.reload();
  const banner = page.getByRole("status").filter({ hasText: "This is revision 1 of 2." });
  await expect(banner).toBeVisible();
  expect((await banner.boundingBox())?.width).toBe(390 - 32);
  await expect(links).toHaveCount(1);
});

test("with one way to connect an agent, the steps have no tab", async ({ page }) => {
  const props: VideosProps = { ...videosCodeModeOff, projects: [], agentSetups: ["claudeTeam"] };
  await using server = await appServer(
    { version: "1.0.0", visits: [] },
    { "/acme": { component: "Videos", props: () => props } },
    () => true,
  );
  await page.goto(new URL("/acme", server.url).href);
  const steps = page.getByRole("main").getByRole("list").filter({ hasText: "1. Connect Claude" });
  await expect(steps.getByRole("link", { name: /^Open your connectors/ })).toBeVisible();
  await expect(steps).toContainText("2. Ask your agent");
  await expect(page.getByRole("tab", { name: "Claude" })).toHaveCount(0);
});

test("the home page has two playlists of a project, and the numbers of its open drafts and open issues", async ({
  page,
}) => {
  await using server = await appServer(
    { version: "1.0.0", visits: [] },
    {
      "/acme": { component: "Videos", props: () => videosManyProjects },
      "/acme/projects/finance": { component: "Project", props: () => projectCodeModeOff },
      "/acme/projects/finance/drafts": { component: "Branches", props: () => branchesCodeModeOff },
      "/acme/projects/finance/issues": { component: "Issues", props: () => plain(projectIssues) },
    },
    () => true,
  );
  const at = (path: string): string => new URL(path, server.url).href;
  await page.goto(at("/acme"));
  const section = (name: string) => page.getByRole("listitem", { name: `Project ${name}`, exact: true });
  const finance = section("Finance course");
  await expect(finance.getByRole("heading", { level: 3 })).toHaveText(["Money and banks", "Bonds"]);
  // A project with two playlists has no button, and no project has the number of its playlists and videos.
  await expect(section("Security").getByRole("heading", { level: 3 })).toHaveText(["Accounts", "Mail"]);
  await expect(page.getByRole("link", { name: /^Show all/ })).toHaveCount(1);
  await expect(page.getByRole("main")).not.toContainText(/playlists? ·/);
  await expect(section("Team onboarding").getByRole("link", { name: "0 open issues", exact: true })).toBeVisible();
  for (const [name, path] of [
    ["Show all 5 playlists", "/acme/projects/finance"],
    ["1 open draft", "/acme/projects/finance/drafts"],
    ["4 open issues", "/acme/projects/finance/issues"],
  ] as const) {
    await finance.getByRole("link", { name, exact: true }).click();
    await expect(page).toHaveURL(at(path));
    await page.goBack();
  }
});

test("each member sees on a project if it is private, unlisted or public, and nobody else does", async ({ page }) => {
  const WORDS = {
    private: ["Private", "Only members of the organization can watch."],
    "public-unlisted": ["Unlisted", "Anyone with the link can watch."],
    "public-listed": ["Public", "Anyone can find and watch the published videos."],
  } as const;
  const ofAny = /^(Private|Unlisted|Public)$/;
  const archived = { person: "ana@example.com", time: "2026-12-18T14:05:00.000Z" };
  const projects = videosCodeModeOff.projects;
  const [last] = projects.slice(-1);
  if (last == null) throw new Error("the home page has no project");
  const home = { ...videosCodeModeOff, projects: [...projects, { ...last, name: "Old course", archived }] };
  const { bar, project } = projectCodeModeOff;
  let shown = projectCodeModeOff;
  let video = videoTypical;
  await using server = await appServer(
    { version: "1.0.0", visits: [] },
    {
      "/acme": { component: "Videos", props: () => home },
      "/acme/projects/demo-videos": { component: "Project", props: () => shown },
      [VIDEO_PAGE]: { component: "Video", props: () => video },
      "/listed": { component: "ListedHome", props: () => listedHome },
      "/listed/projects/demo-videos": { component: "ListedProject", props: () => listedProject },
    },
    () => true,
  );
  const open = async (path: string): Promise<void> => {
    await page.goto(new URL(path, server.url).href);
  };
  const labels = page.getByText(ofAny).filter({ visible: true });

  // The list of the projects.
  await open("/acme");
  const section = (name: string) => page.getByRole("listitem", { name: `Project ${name}`, exact: true });
  for (const { name, visibility } of projects) {
    const label = section(name).getByText(WORDS[visibility][0], { exact: true });
    await expect(label).toBeVisible();
    await expect(label.locator("svg")).toHaveCount(1);
  }
  await page.getByRole("tab", { name: /^Archived/ }).click();
  await expect(section("Old course")).toContainText("Archived by");
  await expect(labels).toHaveCount(0);

  // Each tab of a project has it beside its title, and it is no link.
  const beside = page.getByRole("heading", { level: 1 }).locator("..");
  for (const role of ["owner", "writer", "reader"] as const)
    for (const visibility of ["private", "public-unlisted", "public-listed"] as const) {
      const [word] = WORDS[visibility];
      shown = { ...projectCodeModeOff, bar: { ...bar, ...barOf(role) }, project: { ...project, visibility } };
      await open("/acme/projects/demo-videos");
      await expect(beside.getByText(word, { exact: true })).toBeVisible();
      await expect(labels).toHaveCount(1);
      await expect(page.locator("a").getByText(ofAny)).toHaveCount(0);
    }
  shown = { ...projectCodeModeOff, bar: { ...bar, archived: true }, project: { ...project, archived } };
  await open("/acme/projects/demo-videos");
  await expect(beside.getByText("Archived", { exact: true })).toBeVisible();
  await expect(labels).toHaveCount(0);

  // The page of a published video: one label at each width, all of it in the window. Share says it too.
  for (const [width, height] of [
    [1280, 800],
    [390, 844],
  ] as const) {
    await page.setViewportSize({ width, height });
    for (const [props, [word, means]] of [
      [videoTypical, WORDS.private],
      [videoOfUnlisted, WORDS["public-unlisted"]],
    ] as const) {
      video = props;
      await open(VIDEO_PAGE);
      await expect(labels).toHaveText([word]);
      const box = await labels.boundingBox();
      expect(box).not.toBeNull();
      expect(box?.x).toBeGreaterThanOrEqual(0);
      expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(width);
      expect(box?.y).toBeGreaterThanOrEqual(0);
      expect((box?.y ?? 0) + (box?.height ?? 0)).toBeLessThanOrEqual(height);
      await page.getByRole("button", { name: "Share" }).click();
      const dialog = page.getByRole("dialog");
      await expect(dialog.getByText(word, { exact: true })).toBeVisible();
      await expect(dialog).toContainText(means);
    }
  }
  video = videoOfOpenDraft;
  await open(VIDEO_PAGE);
  await expect(page.getByRole("button", { name: "Download video" })).toBeVisible();
  await expect(labels).toHaveCount(0);

  // A person who is not a member.
  for (const path of ["/listed", "/listed/projects/demo-videos"]) {
    await open(path);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(labels).toHaveCount(0);
  }
});

test("the home page has a tab for the open drafts and for the open issues of all the projects", async ({ page }) => {
  const [DRAFTS, ISSUES] = ["/acme/drafts", "/acme/issues"];
  const ofOnboarding = orgIssues.issues.items.filter(({ projectName }) => projectName === "Team onboarding");
  const found: OrgIssuesProps = {
    ...orgIssues,
    issues: { ...orgIssues.issues, items: ofOnboarding, total: ofOnboarding.length },
  };
  const app: App = { version: "1.0.0", visits: [] };
  const draft = "/acme/projects/product-launch/drafts/diego-one-minute-1218";
  await using server = await appServer(
    app,
    {
      "/acme": { component: "Videos", props: () => homeWithArchived },
      [DRAFTS]: { component: "OrgDrafts", props: () => orgDrafts },
      [draft]: { component: "Branch", props: () => draftInReview },
      [ISSUES]: { component: "OrgIssues", props: (query) => (query.get("q") === "onboarding" ? found : orgIssues) },
    },
    () => true,
  );
  const at = (path: string): string => new URL(path, server.url).href;
  await page.goto(at("/acme"));
  await page.getByRole("tab", { name: "Drafts, 3 open" }).click();
  await expect(page).toHaveURL(at(DRAFTS));
  const drafts = page.getByRole("row").filter({ has: page.getByRole("cell") });
  await expect(drafts).toHaveCount(3);
  // The list has only what is open: no choice.
  await expect(page.getByRole("tablist", { name: "Which drafts" })).toHaveCount(0);
  await page.getByRole("searchbox", { name: "Search drafts" }).fill("product");
  await expect(drafts).toHaveCount(2);
  await expect(drafts.first().locator("mark").filter({ visible: true })).toHaveText("Product");
  await expect(page).toHaveURL(at(`${DRAFTS}?q=product`));
  await page.getByRole("link", { name: "The launch in one minute" }).click();
  await expect(page).toHaveURL(at(draft));
  await page.goBack();
  await expect(drafts).toHaveCount(2);

  await page.getByRole("tab", { name: "Issues, 11 open" }).click();
  await expect(page).toHaveURL(at(ISSUES));
  // The rows. A row can have a list of its own: the drafts that close it.
  const issues = page.getByRole("region", { name: "Issues", exact: true }).locator(":scope > ul > li");
  await expect(issues).toHaveCount(11);
  await expect(page.getByRole("tablist", { name: "Which issues" })).toHaveCount(0);
  await page.getByRole("searchbox", { name: "Search issues" }).fill("onboarding");
  await expect(issues).toHaveCount(2);
  await expect(issues.first().locator("mark")).toHaveText("onboarding");
  expect(app.visits.at(-1)).toBe(`${ISSUES}?q=onboarding`);
  await expect(issues.first().getByRole("link", { name: "Play 0:41 Your First Day", exact: true })).toHaveAttribute(
    "href",
    /^\/acme\/v\/.+\?at=your-accounts\.1$/,
  );
  // A close names the project of the row.
  const closed = page.waitForRequest((request) => request.url().endsWith("/acme/actions/issue/close"));
  await issues
    .first()
    .getByRole("button", { name: /^More about the issue of / })
    .click();
  await page.getByRole("menuitem", { name: "Close" }).click();
  await page.getByRole("dialog").getByRole("textbox").fill("The next video says it.");
  await page.getByRole("dialog").getByRole("button", { name: "Close issue" }).click();
  expect((await closed).postDataJSON()).toMatchObject({ address: "team-onboarding", back: `${ISSUES}?q=onboarding` });
});

test("a person uses an issue with the keyboard, and a search shows the part of a sentence that is cut", async ({
  page,
}) => {
  const ISSUES = "/acme/projects/finance/issues";
  const issue = projectIssues.issues.items.find(({ at }) => at.kind === "sentence");
  if (issue == null) throw new Error("no issue on a sentence");
  const sentence = `${"The money goes from one bank to the next one. ".repeat(12)}The last bank keeps the reserves.`;
  const items = [{ ...issue, paragraph: sentence }];
  await using server = await appServer(
    { version: "1.0.0", visits: [] },
    {
      [ISSUES]: {
        component: "Issues",
        props: () => ({ ...projectIssues, issues: { ...projectIssues.issues, items } }),
      },
    },
    () => true,
  );
  await page.goto(new URL(ISSUES, server.url).href);
  const row = page.getByRole("region", { name: "Issues", exact: true }).locator(":scope > ul > li");
  await expect(row).toHaveCount(1);
  await expect(row).toContainText(/bank to the next one\. The …\s+Show all$/, { useInnerText: true });
  await expect(row).not.toContainText("reserves");
  // The order of the focus is the order of the row.
  const all = row.getByRole("button", { name: "Show all" });
  await row.getByRole("button", { name: `More about the issue of ${issue.person}` }).focus();
  await page.keyboard.press("Tab");
  await expect(row.getByRole("link", { name: /^Play \d+:\d\d / })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(all).toBeFocused();
  await expect(all).toHaveAttribute("aria-expanded", "false");
  await page.keyboard.press("Enter");
  await expect(row).toContainText("reserves");
  const less = row.getByRole("button", { name: "Show less" });
  await expect(less).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(row).not.toContainText("reserves");

  const field = page.getByRole("searchbox", { name: "Search issues" });
  await field.fill("reserves");
  await expect(row.locator("mark")).toHaveText("reserves");
  await expect(row.getByRole("button", { name: /^Show/ })).toHaveCount(0);

  // Each width cuts at its own place: a computer has this word already, and a phone does not.
  await page.setViewportSize({ width: 390, height: 800 });
  const early = `${"The money goes from one bank to the next one. ".repeat(4)}Nobody counts it. ${sentence}`;
  items[0] = { ...issue, paragraph: early };
  await page.goto(new URL(ISSUES, server.url).href);
  await expect(row).toHaveText(/The money goes …\s+Show all$/, { useInnerText: true });
  await field.fill("counts");
  await expect(row).toHaveText(/The last bank keeps the reserves\.$/, { useInnerText: true });
  await page.setViewportSize({ width: 1280, height: 800 });
  await expect(row).toHaveText(/Nobody counts it\. .*…\s+Show all$/, { useInnerText: true });
});

test("a published video that has other words for an issue shows the old sentence, and does not say that it is removed", async ({
  page,
}) => {
  const ISSUES = "/acme/projects/finance/issues";
  const issue = projectIssues.issues.items.find(({ at }) => at.kind === "sentence");
  if (issue == null) throw new Error("no issue on a sentence");
  const items: IssuesProps["issues"]["items"] = [{ ...issue, at: { kind: "noSentence" } }];
  const old: IssuesProps["issues"] = { ...projectIssues.issues, items };
  await using server = await appServer(
    { version: "1.0.0", visits: [] },
    { [ISSUES]: { component: "Issues", props: () => ({ ...projectIssues, issues: old }) } },
    () => true,
  );
  await page.goto(new URL(ISSUES, server.url).href);
  const row = page.getByRole("region", { name: "Issues", exact: true }).locator(":scope > ul > li");
  await expect(row).toContainText("Old sentence");
  await expect(row).toContainText(issue.paragraph);
  await expect(row).not.toContainText("Removed");
  await expect(row).not.toContainText("Before: ");
  await expect(row.getByRole("link", { name: /^Play/ })).toHaveCount(0);
});

test("a cut sentence shows each change, and the old and the new text show the same part", async ({ page }) => {
  const [issue] = happyDraft.issues;
  if (issue?.says == null) throw new Error("no issue with a sentence");
  const { chapter, number, seconds } =
    issue.says.kind === "gone" ? { chapter: "a", number: 1, seconds: 1 } : issue.says;
  const link = "/acme/v/x";
  const DRAFT = "/acme/projects/finance/drafts/a";
  const far = "the money goes from one bank to the next one, and ".repeat(8);
  const before = [
    { text: "Red", changed: true },
    { text: ` banks: ${far}`, changed: false },
    { text: "nobody", changed: true },
    { text: ` knows it: ${far}the end.`, changed: false },
  ];
  const after = [
    { text: "Blue", changed: true },
    { text: ` banks: ${far}`, changed: false },
    { text: "everybody", changed: true },
    { text: ` knows it: ${far}the end.`, changed: false },
    { text: " Then it stops.", changed: true },
  ];
  const says = { kind: "changed", before, after, chapter, number, seconds, link } as const;
  await using server = await appServer(
    { version: "1.0.0", visits: [] },
    { [DRAFT]: { component: "Branch", props: () => ({ ...plain(happyDraft), issues: [{ ...issue, says }] }) } },
    () => true,
  );
  await page.goto(new URL(DRAFT, server.url).href);
  await page.getByRole("tab", { name: /^Issues/ }).click();
  const sides = page.getByRole("region", { name: "Issues", exact: true }).getByRole("paragraph");
  const [old, now] = [sides.filter({ hasText: "Before: " }), sides.filter({ hasText: "Now: " })];
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 800 });
    await expect(old.locator("mark")).toHaveText(["Red", "nobody"]);
    await expect(now.locator("mark")).toHaveText(["Blue", "everybody", " Then it stops."]);
    const same = [/ banks: the money .+ … .+ /, / knows it: the money .+ … .+ the end\.$/];
    for (const side of [old, now]) await expect(side.locator("span > span", { hasText: " … " })).toHaveText(same);
    const [first, second] = await Promise.all(
      [old, now].map((side) => side.locator("span > span", { hasText: " … " }).allTextContents()),
    );
    expect(first).toEqual(second);
  }
});

test("the search of the home page filters while a person types, and Back from a video shows the same search", async ({
  page,
}) => {
  const app: App = { version: "1.0.0", visits: [] };
  await using server = await appServer(
    app,
    {
      "/acme": { component: "Videos", props: () => videosManyProjects },
      [VIDEO_PAGE]: { component: "Video", props: () => plain(videoTypical) },
    },
    () => true,
  );
  const at = (path: string): string => new URL(path, server.url).href;
  await page.goto(at("/acme"));
  const projects = page.getByRole("listitem", { name: /^Project / });
  const playlists = page.getByRole("heading", { level: 3 });
  const steps = await page.evaluate(() => history.length);
  // With the keyboard only.
  const field = page.getByRole("searchbox", { name: "Search projects and videos" });
  await page.getByRole("tab", { name: "People" }).focus();
  await page.keyboard.press("Tab");
  await expect(field).toBeFocused();
  await page.keyboard.type("crisis finence");
  await expect(projects).toHaveCount(1);
  await expect(playlists).toHaveText(["Risk"]);
  const video = projects.getByRole("link", { name: /Bonds in a Crisis/ });
  await expect(video).toContainText("2. Bonds in a Crisis");
  await expect(projects.locator("mark")).toHaveText(["Finance", "Crisis"]);
  await expect(page).toHaveURL(at("/acme?q=crisis+finence"));
  // No request, and no new step in the history.
  expect(app.visits).toEqual([]);
  expect(await page.evaluate(() => history.length)).toBe(steps);

  await video.press("Enter");
  await expect(page).toHaveURL(at(VIDEO_PAGE));
  await page.goBack();
  await expect(field).toHaveValue("crisis finence");
  await expect(playlists).toHaveText(["Risk"]);
  await page.reload();
  await expect(field).toHaveValue("crisis finence");

  // The button in the field clears, and so does the one of the page with no match.
  await field.press("Tab");
  await page.keyboard.press("Enter");
  await expect(field).toBeFocused();
  await expect(field).toHaveValue("");
  await expect(page).toHaveURL(at("/acme"));
  await expect(projects).toHaveCount(videosManyProjects.projects.length);
  await field.fill("insurance");
  await expect(page.getByRole("status")).toContainText("Nothing matches “insurance”");
  await expect(projects).toHaveCount(0);
  await page.getByRole("status").getByRole("button", { name: "Clear the search" }).click();
  await expect(field).toBeFocused();
  await expect(projects).toHaveCount(videosManyProjects.projects.length);
});

test("an organization admin chooses the archived projects, and the search counts its matches in the two choices", async ({
  page,
}) => {
  const app: App = { version: "1.0.0", visits: [] };
  let props = homeWithArchived;
  await using server = await appServer(
    app,
    {
      "/acme": { component: "Videos", props: () => props },
      [VIDEO_PAGE]: { component: "Video", props: () => plain(videoTypical) },
    },
    () => true,
  );
  const home = new URL("/acme", server.url).href;
  await page.goto(home);
  const projects = page.getByRole("listitem", { name: /^Project / });
  const names = projects.getByRole("heading", { level: 2 });
  const choice = page.getByRole("tablist", { name: "Which projects" });
  const field = page.getByRole("searchbox", { name: "Search projects and videos" });
  const options = choice.getByRole("tab");
  const active = homeWithArchived.projects.filter(({ archived }) => archived == null).map(({ name }) => name);
  await expect(names).toHaveText(active);
  await expect(options).toHaveText([`Active${String(active.length)}`, "Archived2"]);

  // The choice does not change by itself, also when only an archived project matches.
  await field.fill("banking");
  await expect(options).toHaveText(["Active0", "Archived1"]);
  await expect(page.getByRole("status")).toContainText("Nothing matches “banking”");
  await options.last().click();
  await expect(names).toHaveText(["Banking basics 2025"]);
  await expect(names.locator("mark")).toHaveText(["Banking"]);

  // Back shows the same choice, and a new visit starts with the active projects.
  await page.goto(new URL(VIDEO_PAGE, server.url).href);
  await page.goBack();
  await expect(names).toHaveText(["Banking basics 2025"]);
  await page.goto(home);
  await expect(names).toHaveText(active);

  // With no archived project there is nothing to choose.
  props = homeOfBen;
  await options.last().click();
  await page.reload();
  await expect(names).toHaveText(active);
  await expect(choice).toHaveCount(0);
});

test("Drafts, History and the comments of a draft find an item by its words in any order, and mark them", async ({
  page,
}) => {
  const drafts = "/acme/projects/explainer-videos/drafts";
  const history = "/acme/projects/explainer-videos/history";
  await using server = await appServer(
    { version: "1.0.0", visits: [] },
    {
      [drafts]: { component: "Branches", props: () => manyDrafts },
      [history]: { component: "History", props: () => happyHistory },
      "/acme/review": { component: "Branch", props: () => draftInReview },
      "/acme/published": { component: "Branch", props: () => publishedDraft },
      [VIDEO_PAGE]: { component: "Video", props: () => plain(videoTypical) },
    },
    () => true,
  );
  const at = (path: string): string => new URL(path, server.url).href;
  const marks = page.locator("mark");
  const options = (which: string) => page.getByRole("tablist", { name: which }).getByRole("tab");

  // The text and the choice are in the URL, so a reload and Back keep them.
  await page.goto(at(drafts));
  const field = page.getByRole("searchbox", { name: "Search drafts" });
  const rows = page
    .getByRole("table")
    .getByRole("row")
    .filter({ has: page.getByRole("cell") });
  await expect(options("Which drafts")).toHaveText(["Open3", "Published5", "Closed1"]);
  await expect(rows).toHaveCount(3);
  await field.fill("EQUITY ben");
  await expect(options("Which drafts")).toHaveText(["Open0", "Published1", "Closed0"]);
  await expect(page.getByRole("status")).toContainText("Nothing matches “EQUITY ben”");
  await options("Which drafts").nth(1).click();
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText("Add the equity video");
  await expect(marks.first()).toHaveText("equity");
  await expect(page).toHaveURL(`${at(drafts)}?q=EQUITY+ben&view=published`);
  await page.reload();
  await expect(field).toHaveValue("EQUITY ben");
  await expect(rows).toHaveCount(1);
  await page.goto(at(VIDEO_PAGE));
  await page.goBack();
  await expect(rows).toHaveCount(1);
  await page.goto(`${at(drafts)}?q=clara`);
  await expect(options("Which drafts").first()).toHaveAttribute("aria-selected", "true");
  await expect(rows).toHaveCount(1);
  await page.goto(`${at(drafts)}?q=nothing-has-this`);
  await page.getByRole("button", { name: "Clear the search" }).last().click();
  await expect(field).toBeFocused();
  await expect(rows).toHaveCount(3);
  await expect(page).toHaveURL(at(drafts));

  await page.goto(`${at(history)}?q=equity`);
  const versions = page.getByRole("list", { name: "Versions" }).getByRole("listitem");
  await expect(versions).toHaveCount(1);
  await expect(versions.locator("mark")).toHaveText(["equity"]);

  // The comments have their own names (ADR 48).
  await page.goto(at("/acme/review"));
  await page.getByRole("tab", { name: /^Comments/ }).click();
  const comments = page.getByRole("region", { name: "Comments", exact: true });
  const search = comments.getByRole("searchbox", { name: "Search comments" });
  await options("Which comments").last().click();
  await expect(options("Which comments").last()).toHaveAttribute("aria-selected", "true");
  await search.fill("ana");
  await expect(comments.locator("mark").first()).toHaveText(/^ana$/i);
  await expect(page).toHaveURL(at("/acme/review?tab=comments&commentsView=closed&commentsQ=ana"));
  await search.fill("nothing has this");
  await expect(comments.getByRole("status")).toContainText("Nothing matches “nothing has this”");
  await page.goto(at(VIDEO_PAGE));
  await page.goBack();
  await expect(search).toHaveValue("nothing has this");
  await expect(options("Which comments").last()).toHaveAttribute("aria-selected", "true");

  // Each comment on a published draft is closed: one list has all of them.
  await page.goto(at("/acme/published?tab=comments"));
  await expect(comments.getByRole("list").first().locator("> li")).toHaveCount(publishedDraft.comments.length);
  await expect(options("Which comments")).toHaveCount(0);
});

const RUN_PAGE = "/acme/projects/demo-videos/runs/456";
test("with code mode off, no regular page has a word or a link of code mode", async ({ page }) => {
  const pages: Record<string, [component: string, props: object]> = {
    home: ["Videos", videosCodeModeOff],
    project: ["Project", projectCodeModeOff],
    drafts: ["Branches", branchesCodeModeOff],
    history: ["History", plain(historyTypicalWriter)],
    downloads: ["Downloads", downloadsPlain],
    issues: ["Issues", plain(projectIssues)],
    "issues-closed": ["Issues", plain(projectIssuesClosed)],
    settings: ["ProjectSettings", plain(settingsPrivate)],
    activity: ["Activity", plain(activityFrom("mine", 0))],
    "activity-all": ["Activity", plain(activityFrom("all", 0))],
    "activity-all-older": ["Activity", plain(activityFrom("all", 10))],
    "org-drafts": ["OrgDrafts", plain(orgDrafts)],
    "org-issues": ["OrgIssues", plain(orgIssues)],
    narration: ["Narration", narrationPlain],
    people: ["People", plain(people)],
    video: ["Video", plain(videoIssues)],
    "video-draft": ["Video", plain(videoOfOpenDraft)],
    "video-old-revision": ["Video", plain(atRevision({ number: 1, newest: 2, state: "failed", ready: null }))],
  };
  const detail = { run: 455, place: 3, warningCount: 2, step: "npm ci" };
  for (const state of ["queued", "running", "passed", "failed", "stopped"] as const) {
    const check = { state, detail };
    const retry = state === "stopped" ? 455 : null;
    const draft = { ...withCheck(branchChanges, check), retry };
    pages[`draft-${state}`] = ["Branch", plainDraft(draft)];
    pages[`draft-closed-${state}`] = ["Branch", plainDraft({ ...draft, state: "closed" })];
    pages[`version-${state}`] = ["Version", plainVersion({ ...versionTypicalWriter, check, retry })];
  }
  pages["draft-none"] = ["Branch", plainDraft(withCheck(branchChanges, null))];
  const paths = Object.entries(pages).map(
    ([name, [component, props]]) => [`/acme/${name}`, { component, props: () => props }] as const,
  );
  await using server = await appServer({ version: "1.0.0", visits: [] }, Object.fromEntries(paths), () => true);
  const main = page.getByRole("main");
  for (const [path] of paths) {
    await page.goto(new URL(path, server.url).href);
    const [texts, hrefs]: [string[], string[]] = [[], []];
    const look = async () => {
      await settled(page);
      texts.push(await main.innerText());
      const valuesOf = (name: string) =>
        main.locator(`[${name}]`).evaluateAll((all, key) => all.map((one) => one.getAttribute(key) ?? ""), name);
      texts.push(...(await valuesOf("title")), ...(await valuesOf("aria-label")));
      hrefs.push(...(await valuesOf("href")));
    };
    await expect(main).toBeVisible();
    await look();
    // The tabs of a draft and of a version are parts of the same page.
    const parts = main.getByRole("tablist", { name: /views$/ }).getByRole("tab");
    for (const part of await parts.all()) {
      await part.click();
      await look();
    }
    // Without the texts of the videos and of the drafts of the fixtures.
    const buttons = main.getByRole("button", { name: /^(Retry|Ask agent)$/ });
    // The server builds no closed draft, and it starts by itself a build that is not there.
    if (path.startsWith("/acme/draft-closed-") || path === "/acme/draft-none") await expect(buttons).toHaveCount(0);
    if (path === "/acme/draft-none") await expect(main).toContainText("Revision 2 waits for its turn.");
    if (/draft-(failed|stopped|refused)$/.test(path)) await expect(buttons).toHaveCount(1);
    const text = texts
      .join("\n")
      .replaceAll(/Review a branch before publishing|From a pushed branch to|Wait for the first build/g, "");
    expect
      .soft(text, path)
      .not.toMatch(/\b(runs?|builds?|queued?|push(ed)?|commits?|branch|hash|warnings?|npm|steps?)\b/i);
    expect.soft(text, path).not.toMatch(/\b(?=[a-f]*\d)[\da-f]{7}\b/);
    // aula-cloud has no page of a playlist, also not in code mode.
    expect.soft(hrefs.join("\n"), path).not.toMatch(/\/(runs|code|tree|blob|commits?|playlists)(\/|$)/m);
  }
});

/** The page of a run that makes a build. */
const RUNNING: RunProps = {
  bar: codeFileWriter.bar,
  head: { title: "Demo videos · aula-cloud", description: null },
  run: {
    org: "acme",
    run: 456,
    address: "demo-videos",
    projectName: "Demo videos",
    makes: { kind: "build", subject: "Add the docs page" },
    id: 122,
    href: "/acme/projects/demo-videos/commits/feature/add-docs/3f1c9a7e5b2d4860c8e1f7a39b5d2c4e6f80a1b3",
    branch: "feature/add-docs",
    state: "running",
    place: null,
    percent: null,
    step: "check",
    why: null,
    createdAt: "2026-12-22T16:59:00.000Z",
    warningCount: 0,
    person: "ana@acme.test",
    platform: "mcp",
    milliseconds: 60_000,
    errors: [],
    stoppedBy: null,
    log: `${RUN_PAGE}/log`,
    rawLog: `${RUN_PAGE}/log.txt`,
  },
  commit: "3f1c9a7e5b2d4860c8e1f7a39b5d2c4e6f80a1b3",
  warnings: {
    groups: [],
    page: null,
  },
  retryable: false,
};
const FILE_PAGE = "/acme/projects/demo-videos/runs/457";
/** A run of a download, which waits behind one other. */
const FILE_RUN: RunProps["run"] = {
  ...RUNNING.run,
  run: 457,
  makes: {
    kind: "download",
    title: "Bond prices",
    version: "v3",
    options: { voice: "George", height: 1080, fps: 60, captions: "track" },
  },
  id: 123,
  href: "/acme/projects/demo-videos/downloads?download=123",
  state: "queued",
  place: 2,
  step: null,
  log: `${FILE_PAGE}/log`,
  rawLog: `${FILE_PAGE}/log.txt`,
};

const { bar, head } = branchChanges;
const lists = {
  bar,
  head,
  queue: { running: 0, runs: [] },
  runs: { items: [], previousCursor: null, nextCursor: null },
};
const allRuns: RunsProps = { ...lists, org: "acme", orgName: "Acme", openItems: { drafts: 0, issues: 0 } };
const projectRuns: ProjectRunsProps = { ...lists, project: projectCodeModeOff.project };
const downloadRun: RunProps = { ...RUNNING, run: FILE_RUN };
const commitPage: CommitProps = {
  bar,
  head,
  org: "acme",
  address: "demo-videos",
  name: "Add the docs page",
  branch: "feature/add-docs",
  commit: {
    parent: null,
    video: null,
    build: null,
    hash: RUNNING.commit,
    subject: "Add the docs page",
    body: "",
    author: "ana@acme.test",
    time: "2026-12-22T16:59:00.000Z",
    check: null,
  },
  newest: null,
  changes: null,
  base: { kind: "first" },
  codeChanges: { files: [], omitted: 0 },
  info: null,
};

/** The log of a run with no line. */
const noLog = (_: string, response: ServerResponse): void => {
  const log: RunLog = { lines: [], next: 0, until: 0 };
  response.end(JSON.stringify(log));
};

test("a page that not each person sees has a tag, in its tab and beside its title, and no other page has one", async ({
  page,
}) => {
  const home = ["People Organization admin", "Runs Code mode"];
  const project = ["Runs Code mode", "Code Code mode"];
  const views = [/^Commits, \d+, Code mode$/, "Runs Code mode"];
  type Tagged = [
    component: string,
    props: Pick<BranchProps, "bar">,
    tabs: readonly (string | RegExp)[],
    title?: string | null | undefined,
  ];
  // An organization admin with code mode on: the tabs with a tag, and the tag beside the title.
  const pages: Record<string, Tagged> = {
    home: ["Videos", videosCodeModeOff, home],
    activity: ["Activity", activityFrom("mine", 0), home],
    "org-drafts": ["OrgDrafts", orgDrafts, home],
    "org-issues": ["OrgIssues", orgIssues, home],
    narration: ["Narration", narration, home],
    people: ["People", people, home, "Organization admin"],
    "org-settings": ["OrgSettings", orgSettings, home],
    runs: ["Runs", allRuns, home, "Code mode"],
    project: ["Project", projectCodeModeOff, project],
    drafts: ["Branches", branchesCodeModeOff, project],
    issues: ["Issues", projectIssues, project],
    history: ["History", historyTypicalWriter, project],
    downloads: ["Downloads", downloadsPlain, project],
    settings: ["ProjectSettings", settingsPrivate, project],
    "project-runs": ["ProjectRuns", projectRuns, project],
    code: ["Code", codeTreeWriter, project],
    file: ["Code", codeFileWriter, project],
    run: ["Run", downloadRun, [], "Code mode"],
    commits: ["Commits", commitsFrom(0), [], "Code mode"],
    commit: ["Commit", commitPage, [], "Code mode"],
    draft: ["Branch", branchChanges, views],
    version: ["Version", versionTypicalWriter, views],
    video: ["Video", plain(videoIssues), []],
  };
  const codePages = Object.entries(pages).flatMap(([name, [, , , title]]) =>
    title === "Code mode" || ["project-runs", "code", "file"].includes(name) ? [name] : [],
  );
  let as: Partial<BranchProps["bar"]> = {};
  const shown = Object.entries(pages).map(
    ([name, [component, props]]) =>
      [`/acme/${name}`, { component, props: () => ({ ...props, bar: { ...props.bar, ...as } }) }] as const,
  );
  await using server = await appServer({ version: "1.0.0", visits: [] }, Object.fromEntries(shown), () => true, noLog);
  await page.setViewportSize({ width: 1280, height: 800 });
  const main = page.getByRole("main");
  const tag = /^(Organization admin|Code mode)$/;
  const tabs = main.getByRole("tab").filter({ has: page.getByRole("img", { name: tag }) });
  const haveNames = async (names: readonly (string | RegExp)[], of: string): Promise<void> => {
    await expect(tabs, of).toHaveCount(names.length);
    for (const [at, name] of names.entries()) await expect(tabs.nth(at), of).toHaveAccessibleName(name);
  };
  const titles = main.getByRole("heading", { level: 1 }).locator("..").getByText(tag);
  const open = async (name: string): Promise<void> => {
    await page.goto(new URL(`/acme/${name}`, server.url).href);
    await expect(main).toBeVisible();
  };

  as = { codeMode: true, ...barOf("admin") };
  for (const [name, [, , ofTabs, title]] of Object.entries(pages)) {
    await open(name);
    await haveNames(ofTabs, name);
    // All the tabs have a place on a desktop: the row does not scroll.
    for (const row of await main.getByRole("tablist").all())
      expect(await row.evaluate((list) => list.scrollWidth - list.clientWidth), name).toBeLessThanOrEqual(0);
    await expect(titles, name).toHaveText(title == null ? [] : [title]);
    // No other place has one. (The list of the people has the word Admin for their access.)
    const count = title === "Code mode" ? 1 : 0;
    await expect(main.getByText("Code mode", { exact: true }), name).toHaveCount(count);
  }
  const regular = Object.keys(pages).filter((name) => !codePages.includes(name));
  for (const role of ["admin", "writer", "reader"] as const) {
    as = { codeMode: false, ...barOf(role) };
    for (const name of regular) {
      if (role !== "admin" && name === "people") continue;
      await open(name);
      const [, , ofTabs, title] = pages[name] ?? [];
      const ofHome = ofTabs === home;
      const shows = role === "admin" && ofHome ? ["People Organization admin"] : [];
      await haveNames(shows, `${name}, ${role}`);
      await expect(titles, `${name}, ${role}`).toHaveText(title == null ? [] : [title]);
      if (role !== "admin") await expect(main.getByRole("tab", { name: /^People/ }), name).toHaveCount(0);
    }
  }
});

/** The page of a text file that is too large to show, with its links. */
const LARGE_FILE = "/acme/projects/demo-videos/blob/main/src/large.tsx";
const RAW_FILE = "/acme/projects/demo-videos/raw/8831a6c/src/pages.tsx";
const codeLargeFile: CodeProps = {
  ...codeFileWriter,
  file: {
    kind: "text",
    text: "export const one = 1;\n",
    size: 2_000_000,
    fileSize: { amount: 2, decimals: 1, unit: "MB" },
    url: RAW_FILE,
  },
};

/** What a person can press that is no link. */
const CONTROLS = [
  "button",
  "summary",
  "[type=checkbox]",
  "[type=radio]",
  ...["button", "tab", "menuitem", "menuitemradio", "menuitemcheckbox", "option", "combobox", "switch"].map(
    (role) => `[role=${role}]`,
  ),
].join();

/** The page of a video with no player. A message to the player needs the origin of its frame. */
const withNoPlayer = (props: VideoProps): VideoProps => ({ ...props, frame: "/no-player" });

/** A control of a page, with its key. The controls of two rows of a list have the same key. */
interface Control {
  name: string;
  key: string;
  inBar: boolean;
}

/** A page that just loaded, and the presses to do on it: the last one after those that make it show. */
interface Visit {
  path: string;
  presses: Control[];
}

/** The controls of the page that a person can press, with their elements: with an open dialog or menu, only those in it. */
const controlsOf = (page: Page) =>
  page.evaluateHandle((selector) => {
    const open = [...document.querySelectorAll("[role=dialog], [role=alertdialog], [role=menu], [role=listbox]")]
      .filter((one) => one.checkVisibility({ visibilityProperty: true }))
      .at(-1);
    return [...document.querySelectorAll(selector)].flatMap((element) => {
      const off = element.matches(":disabled, [aria-disabled=true]");
      if (off || element.closest("a[href], [inert], [aria-hidden=true]") != null) return [];
      if (open?.contains(element) === false || !element.checkVisibility({ visibilityProperty: true })) return [];
      const name = (element.getAttribute("aria-label") ?? element.textContent).trim();
      const start = name.split(/\s+/).slice(0, 2).join(" ");
      const key = `${element.tagName} ${element.role ?? ""} ${element.className} ${start}`;
      return [{ element, control: { name, key, inBar: element.closest(".aula-top-bar") != null } }];
    });
  }, CONTROLS);

/** Waits until the page ended its own changes: for three frames nothing changes or scrolls, no menu or dialog opens or
 * closes, and no part waits for its data. */
const settled = (page: Page): Promise<void> =>
  page.evaluate(
    () =>
      new Promise<void>((done, fail) => {
        const popups = ["dialog", "alertdialog", "menu", "listbox"].map((role) => `[role=${role}][data-closed]`);
        const changing = ["[data-starting-style]", "[data-ending-style]", "[aria-busy=true]", "[data-status=loading]"];
        const parts = [...popups, ...changing].join();
        let still = 0;
        const changed = (): void => {
          still = 0;
        };
        const observer = new MutationObserver(changed);
        observer.observe(document, { subtree: true, childList: true, attributes: true, characterData: true });
        document.addEventListener("scroll", changed, { capture: true });
        let start = 0;
        const frame = (now: number): void => {
          if (start === 0) start = now;
          // A closed panel that the find of the browser can open keeps `data-starting-style`, and changes no more.
          const part = [...document.querySelectorAll(parts)].find(
            (one) => one.closest("[hidden]") == null && one.checkVisibility(),
          );
          still = part == null ? still + 1 : 0;
          if (still <= 3 && now - start < 5000) {
            requestAnimationFrame(frame);
            return;
          }
          observer.disconnect();
          document.removeEventListener("scroll", changed, { capture: true });
          if (still > 3) done();
          else
            fail(new Error(`the page changes for more than 5 s: ${part?.outerHTML.slice(0, 200) ?? "no known part"}`));
        };
        requestAnimationFrame(frame);
      }),
  );

const PROJECT = "/acme/projects/demo-videos";
/** A page of almost each component of the web app. */
const OPENED: Record<string, [component: string, props: object]> = {
  "/": ["Orgs", orgs],
  "/listed": ["ListedHome", listedHome],
  "/listed/projects/demo-videos": ["ListedProject", listedProject],
  "/acme/error": ["Error", errorConflict],
  "/acme": ["Videos", homeWithArchived],
  "/acme/activity": ["Activity", activityFrom("all", 10)],
  "/acme/drafts": ["OrgDrafts", orgDrafts],
  "/acme/issues": ["OrgIssues", orgIssues],
  "/acme/narration": ["Narration", narration],
  "/acme/people": ["People", people],
  "/acme/runs": ["Runs", allRuns],
  [PROJECT]: ["Project", projectCodeModeOff],
  [`${PROJECT}/drafts`]: ["Branches", manyDrafts],
  [`${PROJECT}/issues`]: ["Issues", projectIssues],
  [`${PROJECT}/history`]: ["History", happyHistory],
  [`${PROJECT}/downloads`]: ["Downloads", downloadsPlain],
  [`${PROJECT}/settings`]: ["ProjectSettings", settingsPrivate],
  [`${PROJECT}/runs`]: ["ProjectRuns", projectRuns],
  [RUN_PAGE]: ["Run", RUNNING],
  [CODE]: ["Code", codeTreeWriter],
  [FILE]: ["Code", codeFileWriter],
  [LARGE_FILE]: ["Code", codeLargeFile],
  [COMMITS]: ["Commits", commitsFrom(0)],
  [`${PROJECT}/commits/feature/add-docs/${RUNNING.commit}`]: ["Commit", commitPage],
  [`${PROJECT}/drafts/a`]: ["Branch", draftInReview],
  [`${PROJECT}/drafts/b`]: ["Branch", branchChanges],
  [`${PROJECT}/history/1`]: ["Version", versionTypicalWriter],
  [VIDEO_PAGE]: ["Video", withNoPlayer(videoIssues)],
  [`${PROJECT}/revisions/2/videos/${VIDEO}/a`]: ["Video", withNoPlayer(videoOfOpenDraft)],
  "/-/settings": ["PersonSettings", personSettings],
};

test("only a link opens a page or a tab: no press on a button, a tab, a menu item or a row does", async ({
  context,
}) => {
  // It loads a page for each press, about 140 times.
  test.setTimeout(120_000);
  const shown = Object.entries(OPENED).map(
    ([path, [component, props]]) => [path, { component, props: () => props }] as const,
  );
  await using server = await appServer({ version: "1.0.0", visits: [] }, Object.fromEntries(shown), () => true, noLog);
  // The button that copies a text.
  await context.grantPermissions(["clipboard-write"]);
  const wrong: string[] = [];
  /** A tab of the browser. The function loads a page, does the presses, and gives the controls that show then. */
  const openTab = async () => {
    const page = await context.newPage();
    let [path, pressed] = ["", ""];
    page.on("request", (request) => {
      if (request.method() !== "GET" || request.frame() !== page.mainFrame()) return;
      if (!request.isNavigationRequest() && request.headers()["x-inertia"] == null) return;
      const asked = new URL(request.url()).pathname;
      if (asked !== path) wrong.push(`${path}: ${pressed} asks for ${asked}`);
    });
    page.on("popup", () => wrong.push(`${path}: ${pressed} opens a tab`));
    return async (visit: Visit): Promise<Control[]> => {
      const { presses } = visit;
      // The page before this one loads itself again no more (`ReloadPage`), and this one is no reload: a reload keeps its tab.
      await page.goto("about:blank");
      [path, pressed] = [visit.path, presses.map(({ name }) => name).join(", then ")];
      await page.goto(new URL(path, server.url).href);
      await expect(page.getByRole("banner"), path).toBeVisible();
      await settled(page);
      for (const { key, name } of presses) {
        // The element, and not its place in the page: a menu that goes away moves the places of all after it.
        const controls = await controlsOf(page);
        const found = await controls.evaluateHandle(
          (all, of) => all.find(({ control }) => control.key === of)?.element,
          key,
        );
        const element = found.asElement();
        if (element == null) throw new Error(`${path}: ${pressed}: the page has no ${name}`);
        await element.click({ timeout: 5000 });
        await settled(page);
      }
      const controls = await (await controlsOf(page)).evaluate((all) => all.map((one) => one.control));
      if (presses.length > 0) return controls;
      // A row with a listener for the click, at a place of it that is no link.
      pressed = "a row";
      await page.locator("tr, li").evaluateAll((rows) => {
        for (const row of rows) row.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
      });
      await settled(page);
      return controls;
    };
  };
  const tabs = await Promise.all(Array.from({ length: 6 }, openTab));
  const known = new Set<string>();
  let round: Visit[] = Object.keys(OPENED).map((path) => ({ path, presses: [] }));
  while (round.length > 0) {
    const shows = new Map<Visit, Control[]>();
    const queue = [...round];
    await Promise.all(
      tabs.map(async (controlsAfter) => {
        for (let visit = queue.shift(); visit != null; visit = queue.shift())
          shows.set(visit, await controlsAfter(visit));
      }),
    );
    // In the order of the pages, not in that of the tabs: each run then presses the same controls on the same pages.
    round = round.flatMap((visit) =>
      (shows.get(visit) ?? []).flatMap((control) => {
        const { path, presses } = visit;
        // A control that shows after a press can be one that another page has: they are the same component.
        const id = presses.length > 0 || control.inBar ? control.key : `${OPENED[path]?.[0] ?? ""} ${control.key}`;
        if (known.has(id)) return [];
        known.add(id).add(control.key);
        return [{ path, presses: [...presses, control] }];
      }),
    );
  }
  expect(wrong).toEqual([]);
  expect(known.size).toBeGreaterThan(100);
  // The chart of the page Narration loads after the page (`lazy`): the first visit waits for it.
  expect([...known].filter((id) => id.startsWith("Narration ") && id.endsWith("clara@acme.test$26.75"))).toHaveLength(
    1,
  );
});

interface Measured {
  text: string;
  /** The contrast of the text on the fill that shows under it (WCAG 2.2). */
  ratio: number;
}

/** The contrast of each text of the buttons and the badges with a fill that show. A button that is off is not there: WCAG
 * asks nothing of it. */
const contrastsOf = (page: Page): Promise<Measured[]> =>
  page.evaluate(() => {
    const canvas = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
    if (canvas == null) throw new Error("no canvas");
    /** The luminance of the colours, each one painted over the one before it. */
    const luminance = (colours: string[]): number => {
      canvas.clearRect(0, 0, 1, 1);
      for (const colour of colours) {
        canvas.fillStyle = colour;
        canvas.fillRect(0, 0, 1, 1);
      }
      const [r = 0, g = 0, b = 0] = [...canvas.getImageData(0, 0, 1, 1).data].map((channel) => {
        const v = channel / 255;
        return v <= 0.040_45 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    /** The colours of the fill of `element`: the ends of the gradient of Kumo's two buttons with white text, or its background. */
    const fillsOf = (element: Element): string[] => {
      const gradient = element.querySelector(':scope > [aria-hidden="true"].bg-linear-to-b');
      if (gradient == null) return [getComputedStyle(element).backgroundColor];
      const style = getComputedStyle(gradient);
      return [style.getPropertyValue("--tw-gradient-from"), style.getPropertyValue("--tw-gradient-to")];
    };
    const isClear = (colour: string): boolean => {
      canvas.clearRect(0, 0, 1, 1);
      canvas.fillStyle = colour;
      canvas.fillRect(0, 0, 1, 1);
      return canvas.getImageData(0, 0, 1, 1).data[3] === 0;
    };
    const found: { text: string; ratio: number }[] = [];
    for (const element of document.querySelectorAll('[data-kumo-component$="Button"], [data-kumo-component="Badge"]')) {
      if (!element.checkVisibility({ visibilityProperty: true, opacityProperty: true })) continue;
      if (element.matches(":disabled, [aria-disabled=true]")) continue;
      const fills = fillsOf(element);
      if (fills.every(isClear)) continue;
      const under: string[] = [];
      for (let at = element.parentElement; at != null; at = at.parentElement)
        under.unshift(getComputedStyle(at).backgroundColor);
      const texts = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
      for (let node = texts.nextNode(); node != null; node = texts.nextNode()) {
        const text = node.textContent?.trim() ?? "";
        if (text === "" || node.parentElement == null) continue;
        const { color } = getComputedStyle(node.parentElement);
        const ratios = fills.map((fill) => {
          const [one, two] = [luminance([...under, fill, color]), luminance([...under, fill])];
          return (Math.max(one, two) + 0.05) / (Math.min(one, two) + 0.05);
        });
        found.push({ text, ratio: Math.round(Math.min(...ratios) * 100) / 100 });
      }
    }
    return found;
  });

test(
  "the text of each button and badge with a fill has a contrast of 4.5:1 or more, in light and dark",
  {
    tag: "@chromium",
  },
  async ({ page }) => {
    // About 45 pages and dialogs, each one in the two modes.
    test.setTimeout(90_000);
    const panel = { bar: orgs.bar, head: orgs.head };
    const [ana, ben] = ["ana@example.com", "ben@example.com"].map((email) => ({ id: email, email }));
    const row = { name: "Acme", address: "acme", owner: ana, members: 2, projects: 3, href: "/acme" };
    const onePage = { items: [row], total: 1, start: 0, size: 10, previousCursor: null, nextCursor: null };
    const [ORGS, SETTINGS] = ["/-/install-admin-panel/organizations", "/acme/settings"];
    const pages: typeof OPENED = {
      ...OPENED,
      "/login": ["Welcome", welcome],
      "/authorize": [
        "Authorize",
        { client: "Claude", redirectHost: "claude.ai", local: false, handle: "a", language: "en" },
      ],
      [ORGS]: ["InstallOrgs", { ...panel, orgs: onePage, people: [ana, ben] }],
      [SETTINGS]: ["OrgSettings", orgSettings],
      "/acme/leave": ["OrgSettings", orgSettingsOfAdmin],
      "/acme/listed": ["Project", { ...projectCodeModeOff, visibility: "public-listed" }],
      "/acme/out-of-date": ["Branch", branchOutOfDate],
      "/acme/published": ["Branch", publishedDraft],
      "/acme/archived": ["Branch", archivedOf(draftInReview)],
      "/acme/changes": [changesPages["AllKinds"]?.component ?? "", changesPages["AllKinds"]?.props ?? {}],
    };
    await using server = await appServer(
      { version: "1.0.0", visits: [] },
      Object.fromEntries(
        Object.entries(pages).map(([path, [component, props]]) => [path, { component, props: () => props }]),
      ),
      () => true,
      noLog,
    );
    const low: string[] = [];
    const seen = new Set<string>();
    const open = async (path: string): Promise<void> => {
      await page.goto(new URL(path, server.url).href);
      // The colour of a button moves to its new one: here it changes at once.
      await page.addStyleTag({ content: "*, ::before, ::after { transition: none !important }" });
      await settled(page);
    };
    const measure = async (where: string, needs?: string | null | undefined): Promise<void> => {
      for (const colorScheme of ["light", "dark"] as const) {
        await page.emulateMedia({ colorScheme });
        await expect(page.locator("html")).toHaveAttribute("data-mode", colorScheme);
        const found = await contrastsOf(page);
        if (needs != null)
          expect(
            found.map(({ text }) => text),
            where,
          ).toContain(needs);
        for (const { text, ratio } of found) {
          seen.add(text);
          if (ratio < 4.5) low.push(`${where}, ${colorScheme}: ${text} ${String(ratio)}`);
        }
      }
    };
    for (const path of Object.keys(pages)) {
      await open(path);
      await measure(path);
    }

    // Each dialog with a red button, and one with a blue one: at rest, and with the mouse on the button.
    const button = (name: string | RegExp) => page.getByRole("button", { name, exact: true });
    const dialogs: [path: string, action: string, ask: () => Promise<void>][] = [
      [
        "/acme/people",
        "Remove",
        async () => {
          await button(/^More about /)
            .first()
            .click();
          await page.getByRole("menuitem", { name: /^Remove/ }).click();
        },
      ],
      ["/acme/leave", "Leave", () => button("Leave").click()],
      [
        SETTINGS,
        "Transfer",
        async () => {
          await page.getByRole("combobox", { name: "New owner" }).click();
          await page.getByRole("option").first().click();
          await button("Transfer").click();
        },
      ],
      [
        ORGS,
        "Change owner",
        async () => {
          await page.getByRole("combobox", { name: "Owner of Acme" }).click();
          await page.getByRole("option", { name: "ben@example.com" }).click();
        },
      ],
      [
        `${PROJECT}/settings`,
        "Archive project",
        async () => {
          await button("Archive project").click();
          await page.getByRole("alertdialog").getByRole("textbox").fill(settingsPrivate.project.name);
        },
      ],
      [
        "/acme",
        "Create project",
        async () => {
          await button("New project").click();
          await page.getByRole("dialog").getByRole("textbox").first().fill("Films");
        },
      ],
    ];
    for (const [path, action, ask] of dialogs) {
      await open(path);
      await ask();
      await measure(`${path}, ${action}`, action);
      await page
        .locator('[role="dialog"], [role="alertdialog"]')
        .getByRole("button", { name: action, exact: true })
        .hover();
      await measure(`${path}, ${action} under the mouse`, action);
    }
    expect(low).toEqual([]);
    // Each kind of badge of the web app: with a line, info, secondary, success, error and warning.
    expect([...seen]).toEqual(expect.arrayContaining(["Private", "Unlisted", "Agent", "Added", "Removed", "Changed"]));
  },
);

test("an archived project has no New comment, no Answer and no Settings, and the rest works", async ({ page }) => {
  await using server = await appServer(
    { version: "1.0.0", visits: [] },
    {
      "/acme/project": { component: "Project", props: () => archivedOf(projectCodeModeOff) },
      "/acme/draft": { component: "Branch", props: () => archivedOf(draftInReview) },
      "/acme/video": { component: "Video", props: () => videoArchived },
      "/acme/run": { component: "Run", props: () => archivedOf({ ...RUNNING, run: FILE_RUN }) },
    },
    () => true,
    noLog,
  );
  const main = page.getByRole("main");
  const open = async (path: string): Promise<void> => {
    await page.goto(new URL(`/acme/${path}`, server.url).href);
  };
  await open("project");
  await expect(main.getByRole("tab", { name: "Downloads" })).toBeVisible();
  await expect(main.getByRole("tab", { name: "Settings" })).toHaveCount(0);

  await open("draft?tab=comments");
  await expect(main.getByRole("button", { name: /^Publish revision / })).toBeVisible();
  await expect(main.getByRole("button", { name: "New comment" })).toHaveCount(0);
  await main
    .getByRole("button", { name: /^More about the comment of / })
    .first()
    .click();
  await expect(page.getByRole("menuitem", { name: "Close" })).toBeVisible();
  await expect(page.getByRole("menuitem", { name: "Answer" })).toHaveCount(0);

  await open("video");
  await expect(page.getByRole("button", { name: "Download video" })).toBeVisible();
  await expect(page.getByText("To write one")).toHaveCount(0);

  await open("run");
  await expect(main.getByRole("button", { name: "Stop", exact: true })).toBeVisible();
});

test("a reader sees no button that only a writer can use", async ({ page }) => {
  // It loads 18 pages.
  test.setTimeout(60_000);
  let role: Role = "writer";
  const as = <Props extends { bar: TopBarData }>(props: Props): Props => ({
    ...props,
    bar: { ...props.bar, ...barOf(role) },
  });
  await using server = await appServer(
    { version: "1.0.0", visits: [] },
    {
      "/acme": { component: "Videos", props: () => as(videosCodeModeOff) },
      "/acme/project": { component: "Project", props: () => as(projectCodeModeOff) },
      "/acme/draft": { component: "Branch", props: () => as(happyDraft) },
      "/acme/in-review": { component: "Branch", props: () => as(draftInReview) },
      "/acme/issues": { component: "Issues", props: () => as(projectIssues) },
      "/acme/active": { component: "Run", props: () => as({ ...RUNNING, run: FILE_RUN }) },
      "/acme/stopped": {
        component: "Run",
        props: () =>
          as({
            ...RUNNING,
            run: { ...FILE_RUN, state: "stopped", place: null, stoppedBy: "ana@acme.test" },
            retryable: true,
          }),
      },
      "/acme/video": { component: "Video", props: () => as(withNoPlayer(videoIssues)) },
    },
    () => true,
    noLog,
  );
  const main = page.getByRole("main");
  const menu = async (button: RegExp): Promise<string[]> => {
    await main.getByRole("button", { name: button }).first().click();
    const items = page.getByRole("menuitem");
    await expect(items.first()).toBeVisible();
    const names = await items.allInnerTexts();
    await page.keyboard.press("Escape");
    return names;
  };
  for (const one of ["writer", "reader"] as const) {
    role = one;
    const count = one === "writer" ? 1 : 0;
    await page.goto(new URL("/acme", server.url).href);
    await expect(main.getByRole("tab", { name: "Projects" })).toBeVisible();
    await expect(main.getByRole("button", { name: "New project" })).toHaveCount(count);
    await page.goto(new URL("/acme/project", server.url).href);
    await expect(main.getByRole("tab", { name: "Downloads" })).toBeVisible();
    await expect(main.getByRole("tab", { name: "Settings" })).toHaveCount(count);
    await page.goto(new URL("/acme/draft", server.url).href);
    await expect(main.getByRole("tab", { name: "Revisions" })).toBeVisible();
    await expect(main.getByRole("button", { name: /^Publish/ })).toHaveCount(count);
    const ofDraft = await menu(/^More/);
    for (const name of ["Rename", "Close"]) expect(ofDraft.includes(name), `${name}: ${one}`).toBe(one === "writer");
    for (const [path, title, button] of [
      ["active", "Run 457", "Stop"],
      ["stopped", "Run 457", "Retry download 123"],
    ] as const) {
      await page.goto(new URL(`/acme/${path}`, server.url).href);
      await expect(main.getByRole("heading", { name: title }).first()).toBeVisible();
      await expect(main.getByRole("button", { name: button, exact: true }), path).toHaveCount(count);
    }
    // The bar has the button of the video, and the issues are below it.
    await page.goto(new URL("/acme/video", server.url).href);
    await expect(page.getByRole("region", { name: "Issues" }).getByText("Say it slowly.")).toBeVisible();
    for (const name of ["Download video", /^More about the issue of /])
      await expect(page.getByRole("button", { name }), String(name)).toHaveCount(count);
    // The menus of the playlists and of the videos ask an agent for a change, and that of an issue closes it.
    for (const [path, menus] of [
      ["project", /^More about the (playlist|video) /],
      ["issues", /^More about the issue of /],
    ] as const) {
      await page.goto(new URL(`/acme/${path}`, server.url).href);
      await expect(main.getByRole("tab", { name: "Downloads" })).toBeVisible();
      const found = await main.getByRole("button", { name: menus }).count();
      expect(found > 0, `${path}: ${one}`).toBe(one === "writer");
    }
    // Each role writes a comment and an answer.
    await page.goto(new URL("/acme/in-review?tab=comments", server.url).href);
    await expect(main.getByRole("button", { name: "New comment" })).toBeVisible();
    const comment = main.getByRole("listitem").filter({ has: page.getByRole("button", { name: /^More/ }) });
    await comment.first().getByRole("button", { name: /^More/ }).click();
    await expect(page.getByRole("menuitem", { name: "Answer" })).toBeVisible();
    await expect(page.getByRole("menuitem", { name: "Close" })).toHaveCount(count);
  }
});

test("the open menu of the code changes shows above the header of the file below it", async ({ page }) => {
  const path = "/acme/projects/demo-videos/drafts/b";
  const shown = { [path]: { component: "Branch", props: () => branchChanges } };
  await using server = await appServer({ version: "1.0.0", visits: [] }, shown, () => true);
  await page.goto(new URL(path, server.url).href);
  await page.getByRole("button", { name: "Diff options" }).click();
  await expect(page.getByRole("menu")).toBeVisible();
  await settled(page);
  const covered = await page.getByRole("menuitemradio").evaluateAll((items) =>
    items.flatMap((item) => {
      const { x, y, width, height } = item.getBoundingClientRect();
      return item.contains(document.elementFromPoint(x + width / 2, y + height / 2)) ? [] : [item.textContent];
    }),
  );
  expect(covered).toEqual([]);
});

test("a middle click on each kind of link opens its page in a new tab, and Download saves the file", async ({
  page,
  context,
}) => {
  const app: App = { version: "1.0.0", visits: [] };
  const [error, project] = ["/acme/error", "/acme/projects/demo-videos"];
  const draft = `${project}/drafts/a`;
  await using server = await appServer(
    app,
    {
      "/": { component: "Orgs", props: () => orgs },
      "/acme": { component: "Videos", props: () => videosManyProjects },
      [project]: { component: "Project", props: () => projectCodeModeOff },
      [error]: { component: "Error", props: () => ({ ...errorNotFound, back: "/acme" }) },
      [LARGE_FILE]: { component: "Code", props: () => codeLargeFile },
      [FOLDER]: { component: "Code", props: () => codeTreeWriter },
      [VIDEO_PAGE]: { component: "Video", props: () => withNoPlayer(videoTypical) },
      [draft]: { component: "Branch", props: () => draftInReview },
    },
    () => true,
  );
  // The headers of a file of a repository, as the server sends them (pages/code.rs of aula-cloud-bff).
  await context.route(`**${RAW_FILE}`, (route) =>
    route.fulfill({
      body: "export const one = 1;\n",
      contentType: "text/plain;charset=utf-8",
      headers: { "X-Content-Type-Options": "nosniff", "Content-Security-Policy": "default-src 'none'; sandbox" },
    }),
  );
  const at = (path: string): string => new URL(path, server.url).href;
  const main = page.getByRole("main");
  const links: [kind: string, from: string, link: Locator, to: string][] = [
    ["InertiaLink", project, page.getByRole("navigation", { name: "Up" }).getByRole("link").first(), "/acme"],
    ["PageButton", error, main.getByRole("link", { name: "Go back" }), "/acme"],
    ["PageButton of the bar", project, page.getByRole("banner").getByRole("link", { name: "Home" }), "/"],
    ["tab of a draft", draft, main.getByRole("tab", { name: "Videos" }), `${draft}?tab=videos`],
    ["open comments of a draft", draft, main.getByRole("link", { name: /open comments?$/ }), `${draft}?tab=comments`],
    ["card of a video", project, main.locator("a[data-id]").first(), VIDEO_PAGE],
    ["link of the code browser", LARGE_FILE, main.getByRole("link", { name: "src", exact: true }), FOLDER],
    ["View raw", LARGE_FILE, main.getByRole("link", { name: "View raw" }), RAW_FILE],
  ];
  for (const [kind, from, link, to] of links) {
    await page.goto(at(from));
    app.visits.length = 0;
    const tab = context.waitForEvent("page", { timeout: 5000 });
    await link.click({ button: "middle", timeout: 5000 });
    const opened = await tab;
    await expect(opened, kind).toHaveURL(at(to));
    await expect(opened.locator(to === RAW_FILE ? "pre" : "main"), kind).toBeVisible();
    await opened.close();
    await expect(page, kind).toHaveURL(at(from));
    expect(app.visits, kind).toEqual([]);
  }
  // The page of the file is open. Its two links with the name Download: below "View raw", and in the menu of the file.
  for (const inMenu of [false, true]) {
    if (inMenu) await page.getByRole("button", { name: "File actions" }).click();
    const link = inMenu
      ? page.getByRole("menuitem", { name: "Download" })
      : main.getByRole("link", { name: "Download", exact: true }).last();
    await expect(link).toHaveAttribute("href", RAW_FILE);
    const saved = page.waitForEvent("download", { timeout: 5000 });
    await link.click();
    expect((await saved).suggestedFilename()).toBe("pages.tsx");
    await expect(page.getByRole("menu")).toHaveCount(0);
  }
  await expect(page).toHaveURL(at(LARGE_FILE));
});

test("each place of the row of a draft opens it", async ({ page, context }) => {
  const drafts = "/acme/projects/demo-videos/drafts";
  const first = branchesCodeModeOff.branches[0]?.branch ?? "";
  await using server = await appServer(
    { version: "1.0.0", visits: [] },
    {
      [drafts]: { component: "Branches", props: () => branchesCodeModeOff },
      [`${drafts}/${first}`]: { component: "Branch", props: () => branchChanges },
    },
    () => true,
  );
  const at = (path: string): string => new URL(path, server.url).href;
  await page.goto(at(drafts));
  const row = page
    .getByRole("main")
    .getByRole("row")
    .filter({ has: page.locator("[data-row-link]") })
    .first();
  const { width = 0, height = 0 } = (await row.boundingBox()) ?? {};
  const end = { x: width - 8, y: height / 2 };
  const tab = context.waitForEvent("page", { timeout: 5000 });
  await row.click({ position: end, button: "middle" });
  const opened = await tab;
  await expect(opened).toHaveURL(at(`${drafts}/${first}`));
  await opened.close();
  await row.click({ position: end });
  await expect(page).toHaveURL(at(`${drafts}/${first}`));
});

test("the page of the organizations opens an organization, a project and a video", async ({ page }) => {
  const app: App = { version: "1.0.0", visits: [] };
  const project = "/acme/projects/explainer-videos";
  const [acme, school] = orgs.orgs;
  const video = acme?.projects[0]?.videos[0];
  if (acme == null || school == null || video == null) throw new Error("the story has no video");
  await using server = await appServer(
    app,
    {
      "/": { component: "Orgs", props: () => orgs },
      "/acme": { component: "Videos", props: () => videosManyProjects },
      [`/${school.address}`]: { component: "Videos", props: () => videosManyProjects },
      [project]: { component: "Project", props: () => projectCodeModeOff },
      [video.link]: { component: "Video", props: () => withNoPlayer(videoTypical) },
    },
    () => true,
  );
  const at = (path: string): string => new URL(path, server.url).href;
  const section = (name: string) => page.getByRole("region", { name, exact: true });
  await page.goto(at("/"));
  // An organization that shows all its projects has no button for the others.
  await expect(section("Acme").getByRole("link", { name: /^All / })).toHaveCount(0);
  await expect(section("Product launch").getByText("Nothing is published yet.")).toBeVisible();
  const links: [link: Locator, to: string][] = [
    [section("Acme").getByRole("link", { name: "Acme", exact: true }), "/acme"],
    [section("Northwind School").getByRole("link", { name: "All 7 projects" }), `/${school.address}`],
    [section("Acme").getByRole("link", { name: acme.projects[0]?.name ?? "", exact: true }), project],
    [section("Acme").getByRole("link", { name: new RegExp(`^${video.title}`) }), video.link],
  ];
  for (const [link, to] of links) {
    await page.goto(at("/"));
    app.visits.length = 0;
    await link.click();
    await expect(page).toHaveURL(at(to));
    // A visit of the app, and not a new document.
    expect(app.visits, to).toHaveLength(1);
  }
});

test("in the Install Admin Panel, only the name of an organization of the person is a link", async ({ page }) => {
  const row = { address: "acme", owner: { id: "ana", email: "ana@example.com" }, members: 2, projects: 3 };
  const items = [
    { ...row, name: "Acme", href: "/acme" },
    { ...row, name: "Design team", address: "design", href: null },
  ];
  const onePage = { items, total: 2, start: 0, size: 10, previousCursor: null, nextCursor: null };
  const panel = "/-/install-admin-panel/organizations";
  await using server = await appServer(
    { version: "1.0.0", visits: [] },
    {
      [panel]: {
        component: "InstallOrgs",
        props: () => ({ bar: orgs.bar, head: orgs.head, orgs: onePage, people: [] }),
      },
      "/acme": { component: "Videos", props: () => videosManyProjects },
    },
    () => true,
  );
  const at = (path: string): string => new URL(path, server.url).href;
  await page.goto(at(panel));
  const rowOf = (name: string) => page.getByRole("row").filter({ hasText: name });
  await expect(rowOf("Design team").getByRole("link")).toHaveCount(0);
  // The row itself opens nothing.
  await rowOf("Acme").getByText("3", { exact: true }).click();
  await expect(page).toHaveURL(at(panel));
  await rowOf("Acme").getByRole("link", { name: "Acme", exact: true }).click();
  await expect(page).toHaveURL(at("/acme"));
});

test("the bar gives the full name of a project and of a draft that it cuts", async ({ page }) => {
  const project = "International division onboarding and compliance training videos for new employees";
  const draft = "Add the docs page, its screenshots and the narration of each chapter in three languages";
  const commits = commitsFrom(0);
  const withUp = (up: TopBarData["up"]) => ({
    component: "Commits",
    props: () => ({ ...commits, bar: { ...commits.bar, up } }),
  });
  await using server = await appServer(
    { version: "1.0.0", visits: [] },
    {
      "/acme/one": withUp({ project, href: "/acme", level: null }),
      "/acme/two": withUp({
        project,
        href: "/acme",
        level: { of: { kind: "draft", name: draft }, href: "/acme/draft" },
      }),
    },
    () => true,
  );
  await page.setViewportSize({ width: 800, height: 700 });
  for (const [path, names] of [
    ["/acme/one", [project]],
    ["/acme/two", [project, draft]],
  ] as const) {
    await page.goto(new URL(path, server.url).href);
    for (const name of names) {
      const cut = page.getByRole("banner").getByTitle(name, { exact: true });
      await expect(cut).toBeVisible();
      expect(await cut.evaluate((element) => element.scrollWidth > element.clientWidth), name).toBe(true);
    }
  }
});

test("the tab Runs has the runs of builds and of downloads", async ({ page }) => {
  const path = "/acme/runs";
  const runs: RunsProps = {
    bar: codeFileWriter.bar,
    head: { title: "aula-cloud", description: null },
    org: "acme",
    orgName: "Acme",
    openItems: { drafts: 0, issues: 0 },
    queue: {
      running: 1,
      runs: [
        ...[RUNNING.run, FILE_RUN].map((run) => ({ kind: "shown", run }) as const),
        { kind: "hidden", state: "queued", place: 3, milliseconds: 1000 },
      ],
    },
    runs: { items: [], previousCursor: null, nextCursor: null },
  };
  await using server = await appServer(
    { version: "1.0.0", visits: [] },
    { [path]: { component: "Runs", props: () => runs } },
    () => true,
  );
  await page.goto(new URL(path, server.url).href);
  const rows = page.getByRole("region", { name: "Queue" }).getByRole("row");
  await expect(rows.filter({ hasText: "Build 122 · Add the docs page" })).toContainText("Run 456");
  await expect(rows.filter({ hasText: "Download 123 · Bond prices" })).toContainText("Queued, 2nd");

  // The page has the whole queue, so the browser searches it. A run that the person cannot see matches nothing.
  const hidden = page.getByText("A run of a project that you cannot see");
  await expect(hidden).toBeVisible();
  const field = page.getByRole("searchbox", { name: "Search runs" });
  await field.fill("BOND 123");
  await expect(rows.filter({ has: page.getByRole("cell") })).toHaveCount(1);
  await expect(rows.locator("mark").first()).toHaveText("123");
  await expect(page.getByRole("status")).toContainText("Nothing matches “BOND 123”");
  await expect(hidden).toHaveCount(0);
  await field.fill("nothing-has-this");
  await expect(rows).toHaveCount(0);
  await expect(page.getByRole("status")).toContainText("Nothing matches “nothing-has-this”");
});

/** A list of a page of the web app. Its state is in the query of the page (ADR 48). */
interface ListPage {
  /** The path, and the query that is not of the list. */
  path: string;
  component: string;
  props: (query: URLSearchParams) => { readonly bar: TopBarData };
  /** The name of its search, and the name in the query. Absent: it has no search. */
  search?: { field: string; q: string } | null | undefined;
  /** Chooses another value and then the default one, and what the first is in the query. */
  filter?:
    | { choose: (page: Page) => Promise<void>; reset: (page: Page) => Promise<void>; query: object }
    | null
    | undefined;
  /** The list has a second page. */
  paged: boolean;
}

/** A page of a list from the server: its one item has the words `text`, which say what the query asks for. */
const pageFor = <T>(query: URLSearchParams, itemOf: (text: string) => T) => {
  const second = query.get("cursor") === "2";
  return {
    items: [itemOf(`the item of ${query.toString()}`)],
    total: 2,
    start: second ? 1 : 0,
    size: 1,
    previousCursor: second ? "first" : null,
    nextCursor: second ? null : "2",
  };
};
/** The first item of a fixture. */
const firstOf = <T>(items: readonly T[]): T => {
  const [first] = items;
  if (first == null) throw new Error("the fixture has no item");
  return first;
};
/** Presses the option `other` of the filter `which`, then its first one. */
const optionsOf = (which: string, other: RegExp, query: object) => {
  const tabs = (page: Page) => page.getByRole("tablist", { name: which }).getByRole("tab");
  return {
    choose: (page: Page) => tabs(page).filter({ hasText: other }).click(),
    reset: (page: Page) => tabs(page).first().click(),
    query,
  };
};
const chooseUse = (name: string) => async (page: Page) => {
  await page.getByRole("combobox", { name: "Whose use" }).click();
  await page.getByRole("option", { name }).click();
};
const pressGroup = (page: Page) => page.getByRole("button", { name: /^rule-b/ }).click();
const searchOf = (field: string) => ({ field, q: "q" });
const issuesFor = (query: URLSearchParams) => {
  const { items } = (query.get("view") === "closed" ? projectIssuesClosed : projectIssues).issues;
  return pageFor(query, (text) => ({ ...firstOf(items), text }));
};
/** The closed issues below a video. */
const closedFor = (query: URLSearchParams): VideoProps["closed"] => {
  const page = pageFor(query, (text) => ({
    ...firstOf(videoIssues.issues),
    text,
    answer: { kind: "person", person: "ana@acme.test", text: "The next chapter says it." } as const,
    closed: "2026-12-19T09:20:00.000Z",
  }));
  return { count: 2, page: query.get("view") === "closed" ? page : null };
};
const runsFor = (query: URLSearchParams) =>
  pageFor(query, (subject) => ({ ...RUNNING.run, state: "passed", makes: { kind: "build", subject } }));
const ISSUE_LIST = { search: searchOf("Search issues"), paged: true } as const;
const RUN_LIST = { search: searchOf("Search runs"), paged: true } as const;
const CLOSED_ISSUES = optionsOf("Which issues", /^Closed/, { view: "closed" });
const OTHER_PERSON = firstOf(narration.people?.others ?? []);
const LISTS: readonly ListPage[] = [
  {
    path: "/acme/home",
    component: "Videos",
    props: () => homeWithArchived,
    search: searchOf("Search projects and videos"),
    filter: optionsOf("Which projects", /^Archived/, { view: "archived" }),
    paged: false,
  },
  {
    path: `${PROJECT}/drafts`,
    component: "Branches",
    props: () => manyDrafts,
    search: searchOf("Search drafts"),
    filter: optionsOf("Which drafts", /^Published/, { view: "published" }),
    paged: false,
  },
  {
    path: "/acme/drafts",
    component: "OrgDrafts",
    props: () => orgDrafts,
    search: searchOf("Search drafts"),
    paged: false,
  },
  {
    path: `${PROJECT}/history`,
    component: "History",
    props: () => happyHistory,
    search: searchOf("Search versions"),
    paged: false,
  },
  {
    path: `${PROJECT}/drafts/a?tab=comments`,
    component: "Branch",
    props: () => draftInReview,
    search: { field: "Search comments", q: "commentsQ" },
    filter: optionsOf("Which comments", /^Closed/, { commentsView: "closed" }),
    paged: false,
  },
  {
    path: "/acme/listed",
    component: "ListedHome",
    props: (query) => ({
      ...listedHome,
      projects: pageFor(query, (name) => ({ ...firstOf(listedHome.projects.items), name })),
    }),
    paged: true,
  },
  {
    path: "/acme/issues",
    component: "OrgIssues",
    props: (query) => ({ ...orgIssues, issues: issuesFor(query) }),
    ...ISSUE_LIST,
  },
  {
    path: `${PROJECT}/issues`,
    component: "Issues",
    props: (query) => ({ ...projectIssues, issues: issuesFor(query) }),
    ...ISSUE_LIST,
    filter: CLOSED_ISSUES,
  },
  {
    path: VIDEO_PAGE,
    component: "Video",
    props: (query) => ({ ...withNoPlayer(videoIssues), closed: closedFor(query) }),
    ...ISSUE_LIST,
    filter: CLOSED_ISSUES,
  },
  {
    path: "/acme/activity",
    component: "Activity",
    props: (query) => ({
      ...noActivity,
      activity: pageFor(query, (text) => ({
        ...firstOf(activityFrom("mine", 0).activity.items),
        action: { kind: "projectCreated", project: "a-project", name: text },
      })),
    }),
    search: searchOf("Search activity"),
    filter: optionsOf("Whose activity", /^All/, { view: "all" }),
    paged: true,
  },
  {
    path: "/acme/narration",
    component: "Narration",
    props: (query) => ({
      ...narration,
      voices: [],
      calls: pageFor(query, (text) => ({ ...firstOf(narration.calls.items), text })),
    }),
    search: searchOf("Search sentences"),
    filter: { choose: chooseUse(OTHER_PERSON.email), reset: chooseUse("Everyone"), query: { person: OTHER_PERSON.id } },
    paged: true,
  },
  {
    path: "/acme/people",
    component: "People",
    props: (query) => ({
      ...people,
      people: pageFor(query, (email) => ({ ...firstOf(people.people.items), email })),
    }),
    search: searchOf("Search people"),
    paged: true,
  },
  { path: "/acme/runs", component: "Runs", props: (query) => ({ ...allRuns, runs: runsFor(query) }), ...RUN_LIST },
  {
    path: `${PROJECT}/runs`,
    component: "ProjectRuns",
    props: (query) => ({ ...projectRuns, runs: runsFor(query) }),
    ...RUN_LIST,
  },
  {
    path: RUN_PAGE,
    component: "Run",
    props: (query) => ({
      ...RUNNING,
      run: { ...RUNNING.run, state: "passed" },
      warnings: {
        groups: ["rule-a", "rule-b"].map((rule) => ({ video: "one", rule, count: 2 })),
        page:
          query.get("group") == null ? null : pageFor(query, (message) => ({ message, video: "one", rule: "rule-b" })),
      },
    }),
    filter: { choose: pressGroup, reset: pressGroup, query: { group: "1" } },
    paged: true,
  },
  {
    path: `${PROJECT}/downloads`,
    component: "Downloads",
    props: (query) => ({
      ...downloadsPlain,
      downloads: pageFor(query, (title) => ({
        ...downloadsPlain.downloads.items.find(({ state }) => state.kind === "ready"),
        title,
      })),
    }),
    search: searchOf("Search downloads"),
    paged: true,
  },
  {
    path: COMMITS,
    component: "Commits",
    props: (query) => ({
      ...commitsFrom(0),
      commits: pageFor(query, (subject) => ({ ...firstOf(commitsFrom(0).commits.items), subject })),
    }),
    paged: true,
  },
];

for (const { path, component, props, search, filter, paged } of LISTS)
  test(`${component}: a reload and Back show the same items of the list, and its default state is not in the URL`, async ({
    page,
  }) => {
    const { pathname, searchParams } = new URL(path, "http://app.test");
    const base = Object.fromEntries(searchParams);
    await using server = await appServer(
      { version: "1.0.0", visits: [] },
      {
        "/": { component: "Orgs", props: () => inMode(true, orgs) },
        [pathname]: {
          component,
          props: (query) => {
            if (query.get("cursor") === "first") query.delete("cursor");
            return inMode(true, props(query));
          },
          // The first page has no cursor: the server sends the browser to that URL.
          url: (query) => {
            const text = query.toString();
            return pathname + (text === "" ? "" : `?${text}`);
          },
        },
      },
      () => true,
      noLog,
    );
    const app = page.locator("#app");
    const field = page.getByRole("searchbox", { name: search?.field ?? "" });
    const query = () => Object.fromEntries(new URL(page.url()).searchParams);
    /** What the page shows, after its changes. */
    const shown = async (wanted: object): Promise<{ query: object; text: string }> => {
      await expect.poll(query).toEqual(wanted);
      await settled(page);
      return { query: wanted, text: await app.innerText() };
    };
    const shows = async (wanted: { query: object; text: string } | null | undefined): Promise<void> => {
      if (wanted == null) throw new Error("no step");
      await expect.poll(query).toEqual(wanted.query);
      await expect.poll(() => app.innerText()).toBe(wanted.text);
      if (search != null) await expect(field).toHaveValue(String(Reflect.get(wanted.query, search.q) ?? ""));
    };
    await page.goto(new URL(path, server.url).href);
    const first = await shown(base);
    const steps = [first];
    if (search != null) {
      await field.pressSequentially("an");
      // A key press adds no step.
      steps[0] = await shown({ ...base, [search.q]: "an" });
    }
    if (filter != null) {
      await filter.choose(page);
      steps.push(await shown({ ...steps[0]?.query, ...filter.query }));
    }
    if (paged) {
      await page.getByRole("button", { name: "Next page" }).click();
      steps.push(await shown({ ...steps.at(-1)?.query, cursor: "2" }));
    }
    expect(new Set(steps.map(({ text }) => text)).size).toBe(steps.length);

    await page.reload();
    await shows(steps.at(-1));
    await page.getByRole("banner").getByRole("link", { name: "Home" }).click();
    await expect(page).toHaveURL(new URL("/", server.url).href);
    await page.goBack();
    await shows(steps.at(-1));
    for (const step of steps.slice(0, -1).toReversed()) {
      await page.goBack();
      await shows(step);
    }
    for (const step of steps.slice(1)) {
      await page.goForward();
      await shows(step);
    }

    // A change of the search or of the filter starts at the first page.
    if (search != null) {
      await field.fill("");
      await shown({ ...base, ...filter?.query });
    } else if (filter == null) await page.getByRole("button", { name: "Previous page" }).click();
    await filter?.reset(page);
    await shown(base);
    await shows(first);
  });

test("the server searches the people: the list is that of the last text, and each page and a reload keep it", async ({
  page,
}) => {
  const PEOPLE = "/acme/people";
  const FOUND = `${PEOPLE}?q=person-1`;
  const all = Array.from({ length: 24 }, (_, at) => `person-${String(at + 1)}@acme.test`);
  const [row] = people.people.items;
  if (row == null) throw new Error("no person");
  const listOf = (q: string, start: number): PeopleProps => {
    const found = all.filter((email) => email.includes(q));
    return {
      ...people,
      people: {
        items: found.slice(start, start + 10).map((email) => ({ ...row, id: email, email })),
        total: found.length,
        start,
        size: 10,
        previousCursor: start === 0 ? null : "0",
        nextCursor: start + 10 < found.length ? "10" : null,
      },
    };
  };
  await using server = await appServer(
    { version: "1.0.0", visits: [] },
    {
      [PEOPLE]: {
        component: "People",
        props: (query) => listOf(query.get("q") ?? "", Number(query.get("cursor") ?? 0)),
      },
    },
    () => true,
  );
  // The answer to the first letter comes after the answer to the whole text.
  const late = Promise.withResolvers<null>();
  await page.route(`**${PEOPLE}?q=p`, async (route) => {
    await late.promise;
    await route.continue();
  });
  await page.goto(new URL(PEOPLE, server.url).href);
  const field = page.getByRole("searchbox", { name: "Search people" });
  const rows = page.getByRole("row").filter({ has: page.getByRole("cell") });
  await expect(rows).toHaveCount(10);
  await field.pressSequentially("person-1");
  await expect(page.getByText("1–10 of 11")).toBeVisible();
  late.resolve(null);
  await expect(page).toHaveURL(new URL(FOUND, server.url).href);
  await expect(page.locator("mark").first()).toHaveText("person");
  await page.getByRole("button", { name: "Next page" }).click();
  await expect(rows).toHaveCount(1);
  await expect(field).toHaveValue("person-1");
  await expect(page).toHaveURL(new URL(`${FOUND}&cursor=10`, server.url).href);
  await page.reload();
  await expect(field).toHaveValue("person-1");
  await expect(page.getByText("11–11 of 11")).toBeVisible();

  await field.fill("nobody");
  await expect(page.getByRole("status")).toContainText("Nothing matches “nobody”");
  await page.getByRole("button", { name: "Clear the search" }).last().click();
  await expect(field).toBeFocused();
  await expect(page.getByText("1–10 of 24")).toBeVisible();
  await expect(page).toHaveURL(new URL(PEOPLE, server.url).href);
});

/** The server suggests those of `known` that have the text. This gives the texts that the page asked for. */
const suggestsEmails = async (page: Page, known: readonly string[]): Promise<string[]> => {
  const asked: string[] = [];
  await page.route("**/acme/people/known-emails?*", async (route) => {
    const text = new URL(route.request().url()).searchParams.get("q") ?? "";
    asked.push(text);
    await route.fulfill({ json: { emails: known.filter((email) => email.includes(text)) } });
  });
  return asked;
};

test("the field of a new member suggests the emails that the server knows, and takes another one", async ({ page }) => {
  const PEOPLE = "/acme/people";
  const [ZOE, ZARA, FREE] = ["zoe@acme.test", "zara@other.test", "zoe@new.test"];
  const bodies: unknown[] = [];
  await using server = await appServer(
    { version: "1.0.0", visits: [] },
    {
      [PEOPLE]: { component: "People", props: () => people },
      "/acme/actions/people/add": {
        component: "People",
        url: PEOPLE,
        props: (_, body) => {
          bodies.push(body);
          return people;
        },
      },
    },
    () => true,
  );
  const asked = await suggestsEmails(page, [ZARA, ZOE]);
  await page.goto(new URL(PEOPLE, server.url).href);
  const dialog = page.getByRole("dialog", { name: "Add a person" });
  const email = dialog.getByRole("combobox", { name: "Email" });
  const options = page.getByRole("option");
  /** Opens the dialog. The keys go to the field only when it has the focus, a moment after the dialog is there. */
  const opens = async (): Promise<void> => {
    await page.getByRole("button", { name: "Add person", exact: true }).click();
    await expect(email).toBeFocused();
  };

  // A click on an email writes it in the field.
  await opens();
  await expect(options).toHaveCount(0);
  await page.keyboard.type("z");
  await expect(options).toHaveText([ZARA, ZOE]);
  await options.filter({ hasText: ZOE }).click();
  await expect(email).toHaveValue(ZOE);
  await expect(options).toHaveCount(0);
  await dialog.getByRole("button", { name: "Add" }).click();
  await expect(dialog).toHaveCount(0);

  // The keys do the same. Escape closes only the list.
  await opens();
  await page.keyboard.type("za");
  await expect(options).toHaveText([ZARA]);
  await page.keyboard.press("Escape");
  await expect(options).toHaveCount(0);
  await expect(dialog).toBeVisible();
  await page.keyboard.type("r");
  await expect(options).toHaveText([ZARA]);
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(email).toHaveValue(ZARA);
  await page.keyboard.press("Enter");
  await expect(dialog).toHaveCount(0);

  // An email that is not in the list.
  await opens();
  await page.keyboard.type("zoe");
  await expect(options).toHaveText([ZOE]);
  await page.keyboard.type("@new.test");
  await expect(options).toHaveCount(0);
  await page.keyboard.press("Enter");
  await expect(dialog).toHaveCount(0);
  expect(bodies).toEqual([ZOE, ZARA, FREE].map((one) => ({ email: one, role: "reader", q: null })));
  expect(asked).toContain(FREE);
});

test("an organization admin adds a person and removes a member, and a member leaves", async ({ page }) => {
  const [PEOPLE, SETTINGS, NEW, WRONG] = ["/acme/people", "/acme/settings", "zoe@acme.test", "eva@acme.test"];
  const NO_ACCOUNT = "Nobody with this email has signed in. Ask them to sign in first, then add them.";
  const [owner, ben] = people.people.items;
  if (owner == null || ben == null) throw new Error("no person");
  let rows: PeopleProps["people"]["items"] = [owner, ben];
  const listed = (): PeopleProps => ({ ...people, people: { ...people.people, items: rows, total: rows.length } });
  const bodies: unknown[] = [];
  const action = (change: (body: object) => object) => ({
    component: "People",
    url: PEOPLE,
    props: (_: URLSearchParams, body: unknown) => {
      bodies.push(body);
      const errors = change(Object(body));
      return { ...listed(), errors };
    },
  });
  await using server = await appServer(
    { version: "1.0.0", visits: [] },
    {
      [PEOPLE]: { component: "People", props: listed },
      [SETTINGS]: {
        component: "OrgSettings",
        props: () => ({
          ...orgSettings,
          bar: { ...orgSettings.bar, ...barOf("reader") },
          members: null,
          autoJoin: null,
        }),
      },
      "/acme/actions/people/add": action((body) => {
        const email = String(Reflect.get(body, "email"));
        if (email === WRONG) return { email: { code: "noAccount" } satisfies Refusal };
        rows = [owner, ben, { ...ben, id: "zoe", email, role: "reader" }];
        return {};
      }),
      "/acme/actions/people/remove": action(() => {
        rows = [owner];
        return {};
      }),
      "/acme/actions/org/leave": action(() => ({})),
    },
    () => true,
  );
  await suggestsEmails(page, []);
  for (const width of [1280, 390]) {
    rows = [owner, ben];
    bodies.length = 0;
    await page.setViewportSize({ width, height: 800 });
    await page.goto(new URL(PEOPLE, server.url).href);
    const emails = page.getByRole("row").filter({ has: page.getByRole("cell") });
    await expect(emails).toHaveCount(2);
    // Nobody removes the owner.
    await expect(page.getByRole("button", { name: `More about ${owner.email}` })).toHaveCount(0);

    await page.getByRole("button", { name: "Add person" }).click();
    const dialog = page.getByRole("dialog", { name: "Add a person" });
    const email = dialog.getByRole("combobox", { name: "Email" });
    await expect(email).toBeFocused();
    await page.keyboard.type(WRONG);
    await page.keyboard.press("Enter");
    await expect(dialog).toContainText(NO_ACCOUNT);
    await expect(email).toBeFocused();
    await email.fill(NEW);
    await dialog.getByRole("button", { name: "Add" }).click();
    await expect(dialog).toHaveCount(0);
    await expect(page.getByRole("combobox", { name: `Role of ${NEW}` })).toHaveText("Reader");

    await page.getByRole("button", { name: `More about ${ben.email}` }).click();
    await page.getByRole("menuitem", { name: "Remove" }).click();
    const asks = page.getByRole("alertdialog", { name: `Remove ${ben.email}?` });
    await asks.getByRole("button", { name: "Remove" }).click();
    await expect(asks).toHaveCount(0);
    await expect(emails).toHaveCount(1);

    await page.goto(new URL(SETTINGS, server.url).href);
    await page.getByRole("button", { name: "Leave" }).click();
    await page.getByRole("alertdialog", { name: "Leave Acme?" }).getByRole("button", { name: "Leave" }).click();
    await expect(page).toHaveURL(new URL(PEOPLE, server.url).href);
    expect(bodies).toEqual([
      { email: WRONG, role: "reader", q: null },
      { email: NEW, role: "reader", q: null },
      { person: ben.id, back: PEOPLE },
      {},
    ]);
  }
});

/** Keeps each request to `action` until the test calls the function that this gives. */
const holdAction = async (page: Page, action: string): Promise<() => void> => {
  const { promise, resolve } = Promise.withResolvers<void>();
  await page.route(`**${action}`, async (route) => {
    await promise;
    await route.continue();
  });
  return resolve;
};

test("the select of a role shows the choice while it saves", async ({ page }) => {
  const PEOPLE = "/acme/people";
  const CHANGE = "/acme/actions/people/role";
  const [owner, ben] = people.people.items;
  if (owner == null || ben == null) throw new Error("no person");
  let rows: PeopleProps["people"]["items"] = [];
  const listed = (): PeopleProps => ({ ...people, people: { ...people.people, items: rows, total: rows.length } });
  await using server = await appServer(
    { version: "1.0.0", visits: [] },
    {
      [PEOPLE]: { component: "People", props: listed },
      [CHANGE]: {
        component: "People",
        url: PEOPLE,
        props: () => {
          rows = [owner, { ...ben, role: "admin" }];
          return listed();
        },
      },
    },
    () => true,
  );
  let posts = 0;
  page.on("request", (request) => {
    if (request.method() === "POST") posts += 1;
  });
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 800 });
    rows = [owner, ben];
    posts = 0;
    const answer = await holdAction(page, CHANGE);
    await page.goto(new URL(PEOPLE, server.url).href);
    const role = page.getByRole("combobox", { name: `Role of ${ben.email}` });
    await expect(role).toHaveText("Writer");
    await role.click();
    await page.getByRole("option", { name: "Admin" }).click();
    await expect(role).toHaveAttribute("aria-readonly", "true");
    await expect(role).toHaveText("Admin");
    await expect(role).toBeFocused();
    // A second choice is not possible, with the mouse or with the keyboard.
    await role.click();
    await page.keyboard.press("Enter");
    await page.keyboard.type("Reader");
    await expect(page.getByRole("listbox")).toHaveCount(0);
    await expect(role).toHaveText("Admin");
    answer();
    await expect(role).not.toHaveAttribute("aria-readonly", "true");
    await expect(role).toHaveText("Admin");
    await expect(role).toBeFocused();
    expect(posts).toBe(1);
    await page.unroute(`**${CHANGE}`);
  }
});

/** The page Narration with the use of `person`, and the sentences that have `q`. */
const narrationOf = (person: string | null | undefined, q: string): NarrationProps => {
  const items = narration.calls.items.filter(
    (call) => (person == null || call.person === person) && call.text.includes(q),
  );
  return { ...narration, calls: { items, previousCursor: null, nextCursor: "after:1" } };
};

test("the person and the search of the page Narration are in the address together, and each page of the list keeps them", async ({
  page,
}) => {
  const [NARRATION, BEN] = ["/acme/narration", "ben@acme.test"];
  await using server = await appServer(
    { version: "1.0.0", visits: [] },
    {
      [NARRATION]: { component: "Narration", props: (query) => narrationOf(query.get("person"), query.get("q") ?? "") },
    },
    () => true,
  );
  await page.goto(new URL(NARRATION, server.url).href);
  const rows = page.getByRole("row").filter({ has: page.getByRole("cell") });
  await expect(rows).toHaveCount(10);
  await expect(page.locator("canvas")).toBeVisible();
  await page.getByRole("combobox", { name: "Whose use" }).click();
  await page.getByRole("option", { name: BEN }).click();
  await expect(rows).toHaveCount(1);
  await page.getByRole("searchbox", { name: "Search sentences" }).fill("Equity");
  const query = () => Object.fromEntries(new URL(page.url()).searchParams);
  await expect.poll(query).toEqual({ person: BEN, q: "Equity" });
  await page.getByRole("button", { name: "Next page" }).click();
  await expect.poll(query).toEqual({ person: BEN, q: "Equity", cursor: "after:1" });
  await page.reload();
  await expect(page.getByRole("combobox", { name: "Whose use" })).toContainText(BEN);
  await page.getByRole("combobox", { name: "Whose use" }).click();
  await page.getByRole("option", { name: "Everyone" }).click();
  await expect.poll(query).toEqual({ q: "Equity" });
});

test("a member asks the agent on the page Narration: each item gives its text to copy", async ({ page }) => {
  const path = "/acme/narration";
  await using server = await appServer(
    { version: "1.0.0", visits: [] },
    { [path]: { component: "Narration", props: () => narrationOfMember } },
    () => true,
  );
  await page.goto(new URL(path, server.url).href);
  const texts: readonly (readonly [string, string, readonly string[]])[] = [
    [
      "Hear all the voices",
      "Hear all the voices",
      ["tool voices", "organization acme", "make_narration_url", "speak <out> --text"],
    ],
    [
      "Choose a voice for a video",
      "Choose a voice for a video",
      ["“My video”", "aula speak <out> --video <id> <chapter>:<line>"],
    ],
    ["Hear the narration of a video", "Hear the narration of a video", ["“My video”", "reference/narration.md"]],
    ["Choose the music", "Choose the music of a video", ["“My video”", "aula music <out> --seed"]],
  ];
  const button = page.getByRole("button", { name: "Ask your agent" });
  for (const [item, title, parts] of texts) {
    await button.click();
    await expect(page.getByRole("menuitem")).toHaveText(texts.map(([name]) => name));
    await page.getByRole("menuitem", { name: item }).click();
    const dialog = page.getByRole("dialog", { name: title });
    for (const part of parts) await expect(dialog).toContainText(part);
    await expect(dialog.getByRole("button", { name: "Copy the prompt" })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
  }
});

/** The issues of a project that have `q`. */
const issuesWith = (view: IssueView, q: string): IssuesProps => {
  const of = ({ issues }: IssuesProps) => issues.items.filter(({ text }) => text.includes(q));
  const [open, closed] = [of(projectIssues), of(projectIssuesClosed)];
  const items = view === "open" ? open : closed;
  const issues = { ...projectIssues.issues, items, total: items.length };
  return { ...projectIssues, open: open.length, closed: closed.length, issues };
};

test("the search of the issues of a project keeps the choice, and reads the two options", async ({ page }) => {
  const ISSUES = "/acme/projects/finance/issues";
  const app: App = { version: "1.0.0", visits: [] };
  await using server = await appServer(
    app,
    {
      [ISSUES]: {
        component: "Issues",
        props: (query) => issuesWith(query.get("view") === "closed" ? "closed" : "open", query.get("q") ?? ""),
      },
    },
    () => true,
  );
  await page.goto(new URL(ISSUES, server.url).href);
  const field = page.getByRole("searchbox", { name: "Search issues" });
  const options = page.getByRole("tablist", { name: "Which issues" }).getByRole("tab");
  await options.filter({ hasText: "Closed" }).click();
  await field.fill("name");
  await expect(options).toHaveText(["Open3", "Closed1"]);
  await expect(options.filter({ hasText: "Closed" })).toHaveAttribute("aria-selected", "true");
  // The answer of a closed issue is in a list too.
  const rows = page.getByRole("region", { name: "Issues", exact: true }).getByRole("list").first().locator("> li");
  await expect(rows).toHaveCount(1);
  await expect(rows.locator("mark").first()).toHaveText("name");
  await options.filter({ hasText: "Open" }).click();
  await expect(rows).toHaveCount(3);
  expect(app.visits).toEqual([`${ISSUES}?view=closed`, `${ISSUES}?view=closed&q=name`, `${ISSUES}?q=name`]);
  await expect(page).toHaveURL(new URL(`${ISSUES}?q=name`, server.url).href);
  await page.reload();
  await expect(field).toHaveValue("name");
  await expect(options).toHaveText(["Open3", "Closed1"]);
});

/** What the query of a list asks for: the choice and the text. */
const askOf = (query: URLSearchParams): readonly [view: string | null | undefined, q: string] => [
  query.get("view"),
  query.get("q") ?? "",
];

test("a list whose choice the server answers keeps the newest choice and the newest text of a person who does not wait", async ({
  page,
}) => {
  const [ISSUES, ACTIVITY] = ["/acme/projects/finance/issues", "/acme/activity"];
  const NONE = { items: [], total: 0, start: 0, size: 50, previousCursor: null, nextCursor: null };
  const project = (query: URLSearchParams): IssuesProps => {
    const [view, q] = askOf(query);
    const { issues } = view === "closed" ? projectIssuesClosed : projectIssues;
    const items = issues.items.filter(({ text }) => text.includes(q));
    return { ...projectIssues, issues: { ...issues, items, total: items.length } };
  };
  const below = (query: URLSearchParams): VideoProps => {
    const [view] = askOf(query);
    return { ...plain(videoIssues), closed: { count: 0, page: view === "closed" ? NONE : null } };
  };
  const pages: Record<string, Shown> = {
    [ISSUES]: { component: "Issues", props: project },
    [VIDEO_PAGE]: { component: "Video", props: below },
    [ACTIVITY]: {
      component: "Activity",
      props: (query) => activityFrom(query.get("view") === "all" ? "all" : "mine", 0, query.get("q")),
    },
    "/acme/actions/issue/close": {
      component: "Issues",
      props: () => ({ ...projectIssues, open: projectIssues.open - 1 }),
      url: ISSUES,
    },
  };
  await using server = await appServer({ version: "1.0.0", visits: [] }, pages, () => true);
  const choice = page.getByRole("tablist", { name: /^Wh(ich issues|ose activity)$/ });
  const field = page.getByRole("searchbox", { name: /^Search (issues|activity)$/ });
  const open = choice.getByRole("tab", { name: /^Open/ });
  const closed = choice.getByRole("tab", { name: /^Closed/ });
  const all = choice.getByRole("tab", { name: "All" });
  // `after`: the choice that the person clicks.
  for (const { path, after, view } of [
    { path: ISSUES, after: closed, view: "closed" },
    { path: VIDEO_PAGE, after: closed, view: "closed" },
    { path: ACTIVITY, after: all, view: "all" },
  ]) {
    for (const first of ["the choice", "the text"] as const) {
      await page.goto(new URL(path, server.url).href);
      const held = Promise.withResolvers<null>();
      const asked: ReturnType<typeof askOf>[] = [];
      const visits = `**${path}?*`;
      await page.route(visits, async (route) => {
        const turn = asked.push(askOf(new URL(route.request().url()).searchParams));
        if (turn === 1) await held.promise;
        await route.continue();
      });
      if (first === "the choice") await after.click();
      else await field.fill("name");
      await expect.poll(() => asked.length).toBe(1);
      // The first answer is not there.
      if (first === "the choice") await field.fill("name");
      else await after.click();
      await expect.poll(() => asked.at(-1), `${path}: ${first} first`).toEqual([view, "name"]);
      held.resolve(null);
      await expect.poll(() => askOf(new URL(page.url()).searchParams)).toEqual([view, "name"]);
      await expect(after).toHaveAttribute("aria-selected", "true");
      await expect(field).toHaveValue("name");
      await page.unroute(visits);
      // The click adds a step to the history, also when the text took the place of its visit.
      await page.goBack();
      await expect(after).toHaveAttribute("aria-selected", "false");
    }
  }

  // A close changes the number of the open issues too.
  await page.goto(new URL(ISSUES, server.url).href);
  await expect(open).toContainText(String(projectIssues.open));
  await page
    .getByRole("button", { name: /^More about the issue of / })
    .first()
    .click();
  await page.getByRole("menuitem", { name: "Close" }).click();
  const dialog = page.getByRole("dialog", { name: "Close this issue" });
  await dialog.getByRole("textbox").fill("The next chapter says it.");
  await dialog.getByRole("button", { name: "Close issue" }).click();
  await expect(open).toContainText(String(projectIssues.open - 1));
});

test("a person stops a run on its page, and Retry shows its error until the next try, which opens the new run", async ({
  page,
}) => {
  const newPath = "/acme/projects/demo-videos/runs/458";
  const limit: TextErrors = {
    text: {
      code: "buildLimit",
      most: 30,
      email: "ana@acme.test",
      again: "2026-12-21T18:04:00.000Z",
      setting: "buildsPerPersonPerHour",
    },
  };
  const [stop, retry] = ["/acme/actions/run/stop", "/acme/actions/run/retry"];
  const waits: RunProps = { ...RUNNING, run: FILE_RUN };
  const stopped: RunProps = {
    ...waits,
    run: { ...FILE_RUN, state: "stopped", place: null, stoppedBy: "ana@acme.test" },
    retryable: true,
  };
  const pages: Record<string, Shown> = {
    [FILE_PAGE]: { component: "Run", props: () => waits },
    [stop]: { component: "Run", props: () => stopped, url: FILE_PAGE },
    [retry]: { component: "Run", props: () => ({ ...stopped, errors: limit }), url: FILE_PAGE },
  };
  await using server = await appServer(
    { version: "1.0.0", visits: [] },
    pages,
    () => true,
    (_, response) => {
      const log: RunLog = { lines: [], next: 0, until: 0 };
      response.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify(log));
    },
  );
  await page.goto(new URL(FILE_PAGE, server.url).href);
  const bodyOf = async (action: string, name: string): Promise<unknown> => {
    const asked = page.waitForRequest((request) => request.url().endsWith(action));
    await page.getByRole("button", { name }).click();
    return (await asked).postDataJSON();
  };
  expect(await bodyOf(stop, "Stop")).toEqual({ run: 457, back: FILE_PAGE });
  await expect(page.getByText("ana@acme.test stopped this run")).toBeVisible();
  expect(await bodyOf(retry, "Retry download 123")).toEqual({ run: 457, back: null });
  await expect(page.getByRole("alert")).toHaveText(
    "Build limit reached: 30 builds in one hour for ana@acme.test. Try again after 2026-12-21 18:04 UTC. The page Settings of the Install Admin Panel has this limit: Builds per hour.",
  );
  pages[retry] = { component: "Run", props: () => ({ ...waits, run: { ...FILE_RUN, run: 458 } }), url: newPath };
  const answer = await holdAction(page, retry);
  await bodyOf(retry, "Retry download 123");
  await expect(page.getByRole("alert")).toHaveCount(0);
  answer();
  await expect(page.getByRole("heading", { level: 1, name: "Run 458" })).toBeVisible();
  await expect(page).toHaveURL(new URL(newPath, server.url).href);
});

/** The answers that a server makes before it compares the version of the tab, on the page of a run. */
const FIRST_ANSWERS: Record<string, { answer: (retry: string, home: string) => Record<string, Shown>; posts: number }> =
  {
    "the error page of a link": {
      answer: (_, home) => ({ [home]: { component: "Error", props: () => errorNotFound, status: 404 } }),
      posts: 0,
    },
    "the error page of an action": {
      answer: (retry) => ({ [retry]: { component: "Error", props: () => errorConflict, url: FILE_PAGE, status: 409 } }),
      posts: 1,
    },
    // The new version has other props for the page.
    "the page of a form with an error": {
      answer: (retry) => ({
        [retry]: { component: "Run", props: () => ({ errors: { run: "no" } }), url: FILE_PAGE, status: 200 },
      }),
      posts: 1,
    },
    "the error page of a reload in the background": {
      answer: () => ({ [FILE_PAGE]: { component: "Error", props: () => errorNotFound, status: 404 } }),
      posts: 0,
    },
  };

for (const [name, { answer, posts }] of Object.entries(FIRST_ANSWERS)) {
  test(`after a deploy, an open tab loads in full when its first answer is ${name}`, async ({ page }) => {
    const [retry, home] = ["/acme/actions/run/retry", "/"];
    const app: App = { version: "1.0.0", visits: [] };
    const changed = answer(retry, home);
    const inBackground = changed[FILE_PAGE] != null;
    const run: RunProps = { ...RUNNING, run: FILE_RUN };
    const ended: RunProps = { ...run, run: { ...FILE_RUN, state: "stopped", place: null }, retryable: true };
    const pages: Record<string, Shown> = {
      [FILE_PAGE]: { component: "Run", props: () => (inBackground ? run : ended) },
    };
    await using server = await appServer(
      app,
      pages,
      () => true,
      (_, response) => {
        const log: RunLog = { lines: [], next: 0, until: 0 };
        response.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify(log));
      },
    );
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    let sent = 0;
    page.on("request", (request) => {
      if (request.method() === "POST") sent += 1;
    });
    const loads = countLoads(page, () => server.url);
    await page.goto(new URL(FILE_PAGE, server.url).href);
    await expect(page.getByRole("heading", { level: 1, name: "Run 457" })).toBeVisible();
    app.version = "1.0.1";
    Object.assign(pages, changed);
    if (posts > 0) await page.getByRole("button", { name: "Retry download 123" }).click();
    else if (!inBackground)
      await page.locator(".aula-top-bar").getByRole("link", { name: "Home", exact: true }).click();
    await expect.poll(loads).toBe(2);
    await expect.poll(() => page.locator('script[data-page="app"]').textContent()).toContain('"version":"1.0.1"');
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(posts > 0 ? "Stopped Run 457" : "Error 404");
    await expect(page).toHaveURL(new URL(posts > 0 || inBackground ? FILE_PAGE : home, server.url).href);
    // The tab has the new version now: nothing loads in full again.
    expect([loads(), sent, errors]).toEqual([2, posts, []]);
  });
}

/** A line of the log of a run. Null: the step starts. */
const line = (at: number, text: string | null | undefined) => ({ at, step: "check", text, level: null });

test("the log of a run: a request that fails changes nothing, and an error of the ended run opens its line", async ({
  page,
}) => {
  /** The parts of the log, by the place where they start. The run ends when the page has the second one. */
  const parts: Record<string, RunLog["lines"]> = {
    0: [line(0, null), line(0, "one")],
    1: [{ ...line(1000, "two"), level: "warning" }],
    2: [{ ...line(2000, "three"), level: "error" }],
  };
  let ended = false;
  const asked: string[] = [];
  await using server = await appServer(
    { version: "1.0.0", visits: [] },
    {
      [RUN_PAGE]: {
        component: "Run",
        props: () =>
          ended ? { ...RUNNING, run: { ...RUNNING.run, state: "failed", errors: [{ message: "three" }] } } : RUNNING,
      },
    },
    () => true,
    (after, response) => {
      const first = !asked.includes(after);
      asked.push(after);
      if (first && after === "1") {
        response.writeHead(503).end("aula-cloud is down");
        return;
      }
      if (first && after === "2") {
        response.destroy();
        return;
      }
      ended ||= after === "1";
      const lines = parts[after] ?? [];
      const log: RunLog = {
        lines,
        next: Number(after) + (lines.length > 0 ? 1 : 0),
        until: 2000,
      };
      response.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify(log));
    },
  );
  await page.goto(new URL(RUN_PAGE, server.url).href);
  const steps = page.getByRole("region", { name: "Steps" });
  const shows = (text: string) => expect(steps.getByText(text, { exact: true })).toBeVisible({ timeout: 15_000 });
  await shows("one");
  // The step that failed is open.
  await expect(steps.getByRole("button", { name: "check failed" })).toBeVisible({ timeout: 15_000 });
  for (const text of ["one", "two", "three"]) await shows(text);
  await expect(steps.getByRole("listitem").filter({ hasText: /^\d+two$/ })).toHaveClass(/bg-kumo-warning-tint/);
  await expect(steps.getByRole("listitem").filter({ hasText: /^\d+three$/ })).toHaveClass(/bg-kumo-danger-tint/);
  await page.getByRole("region", { name: "Annotations" }).getByRole("button", { name: "Log line 3" }).click();
  await expect(steps.getByRole("listitem").filter({ hasText: /^\d+three$/ })).toHaveClass(/bg-kumo-info-tint/);
  expect(asked.slice(0, 5)).toEqual(["0", "1", "1", "2", "2"]);
  await expect(page.getByRole("alert")).toHaveCount(0);
});

test("Next and Previous show the other commits of a branch, and the first page has no cursor", async ({ page }) => {
  const app: App = { version: "1.0.0", visits: [] };
  await using server = await appServer(
    app,
    {
      [COMMITS]: {
        component: "Commits",
        props: (query) => commitsFrom(Number(query.get("cursor") ?? 0)),
        // The server sends the browser to the page with no cursor.
        url: (query) => (query.get("cursor") === "10" ? `${COMMITS}?cursor=10` : COMMITS),
      },
    },
    () => true,
  );
  await page.goto(new URL(COMMITS, server.url).href);
  const rows = page.getByRole("table", { name: "Published versions" }).getByRole("row");
  await expect(rows).toHaveCount(10);
  for (const [button, query, count, range] of [
    ["Next page", "?cursor=10", 2, "11–12 of 12"],
    ["Previous page", "", 10, "1–10 of 12"],
  ] as const) {
    await page.getByRole("button", { name: button }).click();
    await expect(rows).toHaveCount(count);
    await expect(page.getByText(range, { exact: true })).toBeVisible();
    await expect(page).toHaveURL(new URL(`${COMMITS}${query}`, server.url).href);
  }
  expect(app.visits).toEqual([`${COMMITS}?cursor=10`, `${COMMITS}?cursor=0`]);
});

test.describe("in the time zone of Tokyo, 9 hours after UTC", () => {
  test.use({ timezoneId: "Asia/Tokyo" });

  test("Activity has the days and the hours of the person", async ({ page }) => {
    const times = ["22T16:52", "22T15:00", "22T14:59", "21T15:00", "21T14:59", "20T09:06"];
    const props = (): ActivityProps => ({
      bar: versionTypicalWriter.bar,
      head: { title: "aula-cloud", description: null },
      org: "acme",
      orgName: "Acme",
      openItems: { drafts: 0, issues: 0 },
      activity: {
        items: times.map((time) => ({
          person: "ana@acme.test",
          platform: "web",
          action: { kind: "projectCreated", project: "finance", name: "Finance" },
          href: null,
          outcome: null,
          fileSize: null,
          times: 1,
          time: `2026-12-${time}:00.000Z`,
        })),
        previousCursor: null,
        nextCursor: null,
      },
    });
    const app: App = { version: "1.0.0", visits: [] };
    await using server = await appServer(app, { "/acme/activity": { component: "Activity", props } }, () => true);
    // It is 2:00 on 23 December in Tokyo.
    await page.clock.setFixedTime("2026-12-22T17:00:00Z");
    await page.goto(new URL("/acme/activity", server.url).href);
    await expect(page.getByRole("heading", { level: 2 })).toHaveText(["Today", "Yesterday", "21 Dec", "20 Dec"]);
    const hours = (day: string) => page.getByRole("list", { name: `Activity, ${day}`, exact: true }).getByRole("time");
    await expect(hours("Today")).toHaveText(["01:52", "00:00"]);
    await expect(hours("Yesterday")).toHaveText(["23:59", "00:00"]);
    await expect(hours("21 Dec")).toHaveText(["23:59"]);
    await expect(hours("20 Dec")).toHaveText(["18:06"]);
  });

  test("one push has the same day and hour on the page of its draft and on the page of its commit", async ({
    page,
  }) => {
    const [DRAFT, COMMIT] = [
      "/acme/projects/demo-videos/drafts/a",
      `/acme/projects/demo-videos/commits/feature/add-docs/${RUNNING.commit}`,
    ];
    // It is 22 December in UTC, and 0:30 on 23 December in Tokyo.
    const time = "2026-12-22T15:30:00.000Z";
    const draft: BranchProps = { ...branchChanges, newest: { ...branchChanges.newest, time } };
    const commit: CommitProps = { ...commitPage, commit: { ...commitPage.commit, time } };
    await using server = await appServer(
      { version: "1.0.0", visits: [] },
      {
        [DRAFT]: { component: "Branch", props: () => draft },
        [COMMIT]: { component: "Commit", props: () => commit },
      },
      () => true,
    );
    await page.clock.setFixedTime("2026-12-22T17:00:00Z");
    for (const path of [DRAFT, COMMIT]) {
      await page.goto(new URL(path, server.url).href);
      await expect(page.locator(`time[datetime="${time}"]`)).toHaveText("Today, 00:30");
    }
  });
});

test("Activity opens with the actions of the person, and All has those of the other people", async ({ page }) => {
  const app: App = { version: "1.0.0", visits: [] };
  const ACTIVITY = "/acme/activity";
  await using server = await appServer(
    app,
    {
      [ACTIVITY]: {
        component: "Activity",
        props: (query) => activityFrom(query.get("view") === "all" ? "all" : "mine", Number(query.get("cursor") ?? 0)),
      },
      "/acme/people": { component: "People", props: () => people },
    },
    () => true,
  );
  await page.goto(new URL(ACTIVITY, server.url).href);
  const choice = page.getByRole("tablist", { name: "Whose activity" });
  const [mine, all] = [choice.getByRole("tab", { name: "Mine" }), choice.getByRole("tab", { name: "All" })];
  const rows = page.getByRole("list", { name: /^Activity, / }).getByRole("listitem");
  const others = rows.filter({ hasNotText: "ana@acme.test" });
  await expect(mine).toHaveAttribute("aria-selected", "true");
  await expect(rows).toHaveCount(10);
  await expect(others).toHaveCount(0);
  await page.getByRole("button", { name: "Next page" }).click();
  // The link is only on the name of what the action is about. An archived project has no page for a person who is not an admin.
  await expect(rows.last()).toContainText("archived the project First tries");
  await expect(rows.last().getByRole("link")).toHaveCount(0);
  await expect(rows.filter({ hasText: "renamed the project Onboarding to" }).getByRole("link")).toHaveText(
    "Team onboarding",
  );
  await expect(mine).toHaveAttribute("aria-selected", "true");
  await all.click();
  await expect(all).toHaveAttribute("aria-selected", "true");
  await expect(rows.filter({ hasText: "ben@acme.test" }).first()).toBeVisible();
  await page.getByRole("button", { name: "Next page" }).click();
  await expect(page.getByRole("button", { name: "Previous page" })).toBeEnabled();
  await expect(all).toHaveAttribute("aria-selected", "true");
  // Another choice starts at its first page.
  expect(app.visits).toEqual(["?cursor=10", "?view=all", "?view=all&cursor=10"].map((query) => ACTIVITY + query));
  // The tab opens the page with Mine.
  await page.getByRole("tab", { name: "People" }).click();
  await page.getByRole("tab", { name: "Activity" }).click();
  await expect(mine).toHaveAttribute("aria-selected", "true");
  await expect(others).toHaveCount(0);
});

test("the search of Drafts also finds the actions of the draft in Activity", async ({ page }) => {
  const [DRAFTS, ACTIVITY] = ["/acme/drafts-of-project", "/acme/activity"];
  await using server = await appServer(
    { version: "1.0.0", visits: [] },
    {
      [DRAFTS]: { component: "Branches", props: () => manyDrafts },
      [ACTIVITY]: {
        component: "Activity",
        props: (query) => activityFrom(query.get("view") === "all" ? "all" : "mine", 0, query.get("q")),
      },
    },
    () => true,
  );
  const [DRAFT, marks] = ["Explain the money above the insured line", page.locator("mark")];
  await page.goto(new URL(DRAFTS, server.url).href);
  await page.getByRole("searchbox", { name: "Search drafts" }).fill("insured line");
  await expect(page.getByRole("link", { name: DRAFT })).toBeVisible();
  await expect(marks).toHaveText(["insured", "line"]);

  await page.goto(new URL(ACTIVITY, server.url).href);
  const field = page.getByRole("searchbox", { name: "Search activity" });
  const rows = page.getByRole("list", { name: /^Activity, / }).getByRole("listitem");
  await page.getByRole("tab", { name: "All", exact: true }).click();
  await field.fill("insured line");
  await expect(rows).toHaveCount(10);
  await expect(rows.filter({ hasText: DRAFT })).toHaveCount(10);
  await expect(rows.first().locator("mark")).toHaveText(["insured", "line"]);
  await expect(page.getByRole("tab", { name: "All", exact: true })).toHaveAttribute("aria-selected", "true");
});

test("with no action, Activity says so for each choice, and the choice stays", async ({ page }) => {
  const ACTIVITY = "/acme/activity";
  await using server = await appServer(
    { version: "1.0.0", visits: [] },
    {
      [ACTIVITY]: { component: "Activity", props: () => noActivity },
    },
    () => true,
  );
  await page.goto(new URL(ACTIVITY, server.url).href);
  await expect(page.getByText("You have no activity yet", { exact: true })).toBeVisible();
  await page.getByRole("tab", { name: "All" }).click();
  await expect(page.getByText("No activity yet", { exact: true })).toBeVisible();
  await expect(page.getByRole("tab", { name: "Mine" })).toBeVisible();
});

/** Each `data-mode` that the document of `target` has had. */
const modes = (target: Page | Frame): Promise<unknown> => target.evaluate(() => Reflect.get(window, "modes"));

test("the player in its frame has the mode of the web app: from the first paint, at each change, and after a reload", async ({
  page,
}) => {
  const app: App = { version: "1.0.0", visits: [] };
  let appUrl = "";
  await using media = await mediaServer(
    () => appUrl,
    () => true,
    NO_SOUND,
  );
  const props = (): VideoProps => inPlayer(media.url, videoTypical, "");
  const SETTINGS = "/-/settings";
  await using server = await appServer(
    app,
    {
      [VIDEO_PAGE]: { component: "Video", props },
      [SETTINGS]: { component: "PersonSettings", props: () => personSettings },
    },
    () => true,
  );
  appUrl = server.url;
  await page.addInitScript(() => {
    const seen: string[] = [];
    Object.assign(window, { modes: seen });
    new MutationObserver(() => {
      const mode = document.documentElement.dataset["mode"];
      if (mode != null && mode !== seen.at(-1)) seen.push(mode);
    }).observe(document, { attributes: true, subtree: true, attributeFilter: ["data-mode"] });
  });
  const root = page.locator("html");
  const player = page.frameLocator("iframe");
  const both = async (mode: string): Promise<void> => {
    await expect(root).toHaveAttribute("data-mode", mode);
    await expect(player.locator("html")).toHaveAttribute("data-mode", mode);
  };
  // This host has no audio of the video: the player starts, and shows that.
  const ready = () => expect(player.getByRole("alert")).toBeVisible();
  const frame = () => page.frames().find((one) => one.url().startsWith(media.url)) ?? page.mainFrame();

  await page.emulateMedia({ colorScheme: "dark" });
  await page.goto(new URL(VIDEO_PAGE, server.url).href);
  await ready();
  await both("dark");
  expect(await modes(frame())).toEqual(["dark"]);

  // Settings is in another tab of the browser: the page and its player change at once, and load nothing again.
  const settings = await page.context().newPage();
  await settings.emulateMedia({ colorScheme: "dark" });
  await settings.goto(new URL(SETTINGS, server.url).href);
  const select = settings.getByRole("combobox", { name: "Appearance" });
  const choose = async (name: string, mode: string): Promise<void> => {
    await select.click();
    await settings.getByRole("option", { name }).click();
    await expect(select).toHaveText(name);
    await expect(settings.locator("html")).toHaveAttribute("data-mode", mode);
  };
  await expect(select).toHaveText("Automatic");
  await choose("Light", "light");
  await both("light");
  expect(await modes(frame())).toEqual(["dark", "light"]);
  await page.reload();
  await ready();
  await both("light");
  // The computer is dark, and no part was dark for a moment.
  expect([await modes(page), await modes(frame())]).toEqual([["light"], ["light"]]);

  // Automatic follows the computer.
  await choose("Automatic", "dark");
  await both("dark");
  await page.emulateMedia({ colorScheme: "light" });
  await both("light");

  // The code of a video cannot change the mode: a message counts only from the page of the app.
  await frame().evaluate(() => {
    window.postMessage({ type: "aula-mode", mode: "dark" }, "*");
  });
  expect(await modes(frame())).toEqual(["light", "dark", "light"]);
  await page.emulateMedia({ colorScheme: "dark" });
  await both("dark");
  expect(await modes(frame())).toEqual(["light", "dark", "light", "dark"]);
});

test("a person selects Português in Settings: the player of an English video has its controls in Portuguese, and the text stays English", async ({
  page,
}) => {
  const [SETTINGS, CHANGE] = ["/-/settings", "/-/settings/actions/language"];
  let language: PersonSettingsProps["language"] = "en";
  let appUrl = "";
  await using media = await mediaServer(
    () => appUrl,
    () => true,
    ALL_SOUNDS,
    (start) => ({ ...start, language }),
  );
  const settings = (): PersonSettingsProps => ({ ...personSettings, language });
  const video = { component: "Video", props: videoProps(media.url, videoTypical) };
  await using server = await appServer(
    { version: "1.0.0", visits: [] },
    {
      [VIDEO_PAGE]: video,
      [SETTINGS]: { component: "PersonSettings", props: settings },
      [CHANGE]: {
        component: "PersonSettings",
        url: SETTINGS,
        props: (_, body) => {
          expect(body).toEqual({ language: "pt-BR" });
          language = "pt-BR";
          return settings();
        },
      },
    },
    () => true,
  );
  appUrl = server.url;
  const player = page.frameLocator("iframe");
  const main = player.locator("main");
  const root = player.locator("html");
  const openVideo = async (): Promise<void> => {
    await page.goto(new URL(VIDEO_PAGE, server.url).href);
    await expect(main).toHaveAttribute("data-working", "false", { timeout: 60_000 });
  };
  await openVideo();
  await expect(root).toHaveAttribute("lang", "en");
  await expect(main.locator(".play")).toHaveAccessibleName("Play");

  await page.getByRole("button", { name: videoTypical.bar.user ?? "" }).click();
  await page.getByRole("menuitem", { name: "Settings", exact: true }).click();
  await page.waitForURL(`**${SETTINGS}`);
  const select = page.getByRole("combobox", { name: "Language" });
  await expect(select).toHaveText("English");
  await select.click();
  await expect(page.getByRole("option")).toHaveText(["English", "Português", "Español"]);
  await page.getByRole("option", { name: "Português" }).click();
  await expect(select).toHaveText("Português");
  await expect(select).not.toHaveAttribute("aria-readonly", "true");

  await openVideo();
  await expect(root).toHaveAttribute("lang", "pt-BR");
  await expect(main.locator(".play")).toHaveAccessibleName("Reproduzir");
  await expect(main.locator(".settings-button")).toHaveAccessibleName("Configurações");
  await press(main.locator(".play"), player);
  const caption = main.locator(".caption-text");
  await expect(caption).toHaveText(/\S/u, { timeout: 60_000 });
  await expect(caption).toHaveAttribute("lang", "en");
});

test("a person changes code mode in Settings: Back and Forward show each page with the new mode", async ({ page }) => {
  const [SETTINGS, CHANGE] = ["/-/settings", "/-/settings/actions/code-mode"];
  let codeMode = false;
  const settings = (): PersonSettingsProps => inMode(codeMode, { ...personSettings, codeMode });
  const app: App = { version: "1.0.0", visits: [] };
  await using server = await appServer(
    app,
    {
      "/acme": { component: "Videos", props: () => inMode(codeMode, videosCodeModeOff) },
      [PROJECT]: { component: "Project", props: () => inMode(codeMode, projectCodeModeOff) },
      [SETTINGS]: { component: "PersonSettings", props: settings },
      [CHANGE]: {
        component: "PersonSettings",
        url: SETTINGS,
        props: (_, body) => {
          expect(body).toEqual({ codeMode: !codeMode });
          codeMode = !codeMode;
          return settings();
        },
      },
    },
    () => true,
  );
  const ofCode = page.getByRole("tab", { name: "Code Code mode", exact: true });
  const runs = page.getByRole("tab", { name: "Runs Code mode", exact: true });
  const toggle = page.getByRole("switch", { name: "Code mode" });
  await page.goto(new URL("/acme", server.url).href);
  await expect(runs).toHaveCount(0);
  await page.getByRole("link", { name: projectCodeModeOff.project.name }).first().click();
  await page.waitForURL(`**${PROJECT}`);
  await expect(page.getByRole("tab", { name: "Videos" })).toBeVisible();
  await expect(ofCode).toHaveCount(0);
  await page.getByRole("button", { name: projectCodeModeOff.bar.user ?? "" }).click();
  const menu = page.getByRole("menu", { name: "Profile" });
  await expect(menu.getByRole("menuitem")).toHaveText(["Settings", "About", "Sign out"]);
  await expect(menu.getByRole("menuitemradio").or(menu.getByRole("menuitemcheckbox"))).toHaveCount(0);
  await menu.getByRole("menuitem", { name: "Settings" }).click();

  const answer = await holdAction(page, CHANGE);
  await expect(toggle).not.toBeChecked();
  await toggle.focus();
  await page.keyboard.press("Space");
  // It shows the choice while it saves, and keeps the focus.
  await expect(toggle).toBeChecked();
  await expect(toggle).toHaveAttribute("aria-readonly", "true");
  answer();
  await expect(toggle).not.toHaveAttribute("aria-readonly", "true");
  await expect(toggle).toBeChecked();
  await expect(toggle).toBeFocused();
  await page.unroute(`**${CHANGE}`);

  await page.goBack();
  await page.waitForURL(`**${PROJECT}`);
  await expect(ofCode).toBeVisible();
  await page.goBack();
  await expect(runs).toBeVisible();
  await page.waitForURL("**/acme");
  // The pages now have the mode: the way to Settings again asks for nothing.
  const visits = app.visits.length;
  await page.goForward();
  await expect(ofCode).toBeVisible();
  await page.goForward();
  await expect(toggle).toBeChecked();
  expect(app.visits.length).toBe(visits);

  await toggle.click();
  await expect(toggle).not.toBeChecked();
  await expect(toggle).not.toHaveAttribute("aria-readonly", "true");
  await page.goBack();
  await page.waitForURL(`**${PROJECT}`);
  await expect(page.getByRole("tab", { name: "Videos" })).toBeVisible();
  await expect(ofCode).toHaveCount(0);
});

test("a person changes the language in Settings: the bar, the menu and each page are in it, also after Back", async ({
  page,
}) => {
  const [SETTINGS, CHANGE] = ["/-/settings", "/-/settings/actions/language"];
  const PANEL = "/-/install-admin-panel";
  const none = { items: [], total: 0, start: 0, size: 10, previousCursor: null, nextCursor: null };
  const USER = "ana@example.com";
  let language: NarrationLanguage = "en";
  const inLanguage = <P extends { readonly bar: TopBarData }>(props: P): P => ({
    ...props,
    bar: { ...props.bar, language, user: USER, installAdmin: true },
  });
  const settings = (): PersonSettingsProps => inLanguage({ ...personSettings, language });
  const app: App = { version: "1.0.0", visits: [] };
  await using server = await appServer(
    app,
    {
      "/acme": { component: "Videos", props: () => inLanguage(videosCodeModeOff) },
      "/acme/actions/project/create": {
        component: "Videos",
        url: "/acme",
        props: () => ({ ...inLanguage(videosCodeModeOff), errors: { address: { code: "taken" } } }),
      },
      [PANEL]: {
        component: "InstallOrgs",
        props: () => ({ ...inLanguage({ bar: orgs.bar, head: orgs.head }), orgs: none, people: [] }),
      },
      [SETTINGS]: { component: "PersonSettings", props: settings },
      [CHANGE]: {
        component: "PersonSettings",
        url: SETTINGS,
        props: (_, body) => {
          const next = Object(body).language;
          expect(["pt-BR", "es"]).toContain(next);
          language = next;
          return settings();
        },
      },
    },
    () => true,
  );
  const html = page.locator("html");
  const person = page.getByRole("button", { name: USER });
  await page.goto(new URL("/acme", server.url).href);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Projects");
  await person.click();
  await page.getByRole("menuitem", { name: "Settings" }).click();
  await page.getByRole("combobox", { name: "Language" }).click();
  await page.getByRole("option", { name: "Português" }).click();

  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Configurações");
  await expect(html).toHaveAttribute("lang", "pt-BR");
  await expect(page).toHaveTitle(/^Configurações · /);
  await expect(page.getByRole("combobox")).toHaveText(["Português", "Automático"]);
  await person.click();
  const menu = page.getByRole("menu", { name: "Perfil" });
  await expect(menu.getByRole("menuitem")).toHaveText(["Configurações", "Painel da instalação", "Sobre", "Sair"]);
  await page.keyboard.press("Escape");

  await page.goBack();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Projetos");
  await expect(page.getByRole("tab", { name: /^Rascunhos/ })).toBeVisible();
  await page.getByRole("searchbox").fill("nada disso");
  await expect(page.getByRole("status")).toContainText("Nada corresponde a “nada disso”");
  await page.getByRole("button", { name: "Limpar a busca" }).first().click();
  await page.getByRole("button", { name: "Novo projeto" }).click();
  const dialog = page.getByRole("dialog", { name: "Novo projeto" });
  await expect(dialog.getByRole("textbox", { name: "Nome" })).toBeVisible();
  await expect(dialog.getByRole("button")).toHaveText(["Cancelar", "Criar projeto"]);
  await dialog.getByRole("textbox", { name: "Nome" }).fill("Finanças");
  await dialog.getByRole("button", { name: "Criar projeto" }).click();
  await expect(dialog.getByRole("textbox", { name: "Endereço" })).toHaveAccessibleDescription(
    /Outro projeto já tem este endereço\. Escolha outro\.$/,
  );
  await page.keyboard.press("Escape");

  await person.click();
  await menu.getByRole("menuitem", { name: "Configurações" }).click();
  await page.getByRole("combobox", { name: "Idioma" }).click();
  await page.getByRole("option", { name: "Español" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Configuración");
  await expect(html).toHaveAttribute("lang", "es");

  await person.click();
  await page.getByRole("menuitem", { name: "Panel de la instalación" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Panel de la instalación");
  await expect(html).toHaveAttribute("lang", "es");
  await page.goBack();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Configuración");
  await expect(html).toHaveAttribute("lang", "es");
});

test("the home page of a person with no sign-in is in the language of the browser", async ({ page }) => {
  const app: App = { version: "1.0.0", visits: [] };
  let language: NarrationLanguage = "pt-BR";
  await using server = await appServer(
    app,
    { "/": { component: "Welcome", props: () => ({ signIn: "/login", language }) } },
    () => true,
  );
  await page.goto(server.url);
  await expect(page.getByRole("link", { name: "Entrar" })).toBeVisible();
  await expect(page.locator("html")).toHaveAttribute("lang", "pt-BR");
  language = "es";
  await page.reload();
  await expect(page.getByText("Videos narrados para tu equipo.")).toBeVisible();
});

/** What a person reads in each language: an error page with its title, the consent page, the steps to connect an agent, and a
 * prompt. */
const TEXTS_OF_A_PERSON = {
  "pt-BR": {
    error: [
      "Erro 403",
      "Para arquivar um projeto, é preciso ter o papel Admin. Um admin da organização pode dar esse papel.",
    ],
    consent: ["Permitir que Claude use o aula-cloud?", "Seu acesso vai para claude.ai.", "Permitir", "Negar"],
    steps: [
      "1. Conecte o Claude",
      "Execute este comando. Depois digite /mcp, selecione aula-cloud, Authenticate e Permitir.",
    ],
    menu: [
      "Mais sobre a playlist",
      "Renomear",
      "Copiar o prompt",
      "No projeto “Demo videos” do aula-cloud, renomeie a playlist",
    ],
  },
  es: {
    error: [
      "Error 403",
      "Para archivar un proyecto, se necesita el rol Admin. Un admin de la organización puede darlo.",
    ],
    consent: ["¿Permitir que Claude use aula-cloud?", "Tu acceso va a claude.ai.", "Permitir", "Denegar"],
    steps: [
      "1. Conecta Claude",
      "Ejecuta este comando. Después escribe /mcp, selecciona aula-cloud, Authenticate y Permitir.",
    ],
    menu: [
      "Más sobre la lista",
      "Renombrar",
      "Copiar el prompt",
      "En el proyecto “Demo videos” de aula-cloud, renombra la lista",
    ],
  },
} as const;

for (const language of ["pt-BR", "es"] as const)
  test(`a refusal, the consent page and the prompts are in the language of the person: ${language}`, async ({
    page,
  }) => {
    const { error, consent, steps, menu } = TEXTS_OF_A_PERSON[language];
    const inLanguage = <P extends { readonly bar: TopBarData }>(props: P): P => ({
      ...props,
      bar: { ...props.bar, language },
    });
    await using server = await appServer(
      { version: "1.0.0", visits: [] },
      {
        "/refused": {
          component: "Error",
          props: () => ({
            ...inLanguage(errorNotFound),
            status: 403,
            refusal: { code: "noRight", right: "archiveProject", role: "admin" },
          }),
          status: 403,
        },
        "/authorize": {
          component: "Authorize",
          props: () => ({ client: "Claude", redirectHost: "claude.ai", local: false, handle: "a", language }),
        },
        "/empty": { component: "Project", props: () => ({ ...inLanguage(projectCodeModeOff), playlists: [] }) },
        "/project": { component: "Project", props: () => inLanguage(projectCodeModeOff) },
      },
      () => true,
    );
    const main = page.getByRole("main");
    await page.goto(new URL("/refused", server.url).href);
    await expect(page).toHaveTitle(`${error[0]} · aula-cloud`);
    await expect(main.getByRole("heading", { level: 1 })).toHaveText(error[0]);
    await expect(main).toContainText(error[1]);

    await page.goto(new URL("/authorize", server.url).href);
    await expect(page.locator("html")).toHaveAttribute("lang", language);
    await expect(main.getByRole("heading", { level: 1 })).toHaveText(consent[0]);
    await expect(main).toContainText(consent[1]);
    await expect(main.getByRole("button")).toHaveText([consent[2], consent[3]]);

    await page.goto(new URL("/empty", server.url).href);
    await expect(main.getByRole("heading", { level: 2, name: steps[0] })).toBeVisible();
    await expect(main).toContainText(steps[1]);

    await page.goto(new URL("/project", server.url).href);
    await main.getByRole("button", { name: menu[0] }).first().click();
    await page.getByRole("menuitem", { name: menu[1] }).click();
    await expect(page.getByRole("dialog")).toContainText(menu[3]);
    await expect(page.getByRole("dialog").getByRole("button", { name: menu[2] })).toBeVisible();
  });

/** Texts of the pages of an organization and of the Install Admin Panel. */
const ORG_TEXTS = {
  "pt-BR": {
    people: ["Papel", /^Papel de ben@acme\.test/, ["Leitor", "Editor", "Admin"], "Remover ben@acme.test?"],
    settings: ["Todos que entram no app participam", "Transferir a organização"],
    narration: ["Seu plano", "Custo de cada dia", "Execução 418", "Em cache"],
    activity: [
      "fechou uma issue no vídeo Equity in One Line em Explainer videos: “The next video says it.”",
      "O agente de clara@acme.test mudou o rascunho Show the date of each event em Explainer videos · 6 vezes",
    ],
    panel: ["Painel da instalação", ["Configurações", "Organizações", "Pessoas", "Atividade"]],
    form: ["Fala por dia", "Salvar", "Digite um valor de 0.01 a 1000000, com ponto decimal."],
    owner: ["Proprietário de Design team", "Mudar o proprietário de Design team?", "ben@acme.test passa a ser"],
    lastSignIn: "Último acesso",
    did: [
      "ben@acme.test mudou a configuração “Fala por dia” de $10 para $12.5",
      "ben@acme.test tornou clara@acme.test admin da instalação",
    ],
  },
  es: {
    people: ["Rol", /^Rol de ben@acme\.test/, ["Lector", "Editor", "Admin"], "¿Quitar a ben@acme.test?"],
    settings: ["Todos los que inician sesión entran", "Transferir la organización"],
    narration: ["Tu plan", "Costo de cada día", "Ejecución 418", "En caché"],
    activity: [
      "cerró una incidencia en el video Equity in One Line en Explainer videos: “The next video says it.”",
      "El agente de clara@acme.test cambió el borrador Show the date of each event en Explainer videos · 6 veces",
    ],
    panel: ["Panel de la instalación", ["Configuración", "Organizaciones", "Personas", "Actividad"]],
    form: ["Voz por día", "Guardar", "Escribe un monto de 0.01 a 1000000, con punto decimal."],
    owner: ["Propietario de Design team", "¿Cambiar el propietario de Design team?", "ben@acme.test pasa a ser"],
    lastSignIn: "Último acceso",
    did: [
      "ben@acme.test cambió la configuración “Voz por día” de $10 a $12.5",
      "ben@acme.test hizo a clara@acme.test admin de la instalación",
    ],
  },
} as const;

for (const language of ["pt-BR", "es"] as const)
  test(`the pages of an organization and the Install Admin Panel are in the language of the person: ${language}`, async ({
    page,
  }) => {
    const texts = ORG_TEXTS[language];
    const inLanguage = <P extends { readonly bar: TopBarData }>(props: P): P => ({
      ...props,
      bar: { ...props.bar, language },
    });
    const PANEL = "/-/install-admin-panel";
    const time = "2026-12-22T14:20:00.000Z";
    const one = { total: 1, start: 0, size: 10, previousCursor: null, nextCursor: null };
    const panel = inLanguage({ bar: orgs.bar, head: orgs.head });
    const settings: InstallSettingsProps = {
      ...panel,
      settings: {
        buildsPerPersonPerHour: "30",
        gitTokensPerPersonPerHour: "30",
        mcpToolCallsPerPersonPerHour: "600",
        speechCallsPerPersonPerHour: "3000",
        speechDollarsPerPersonPerHour: "4",
        speechDollarsPerPersonPerDay: "10",
        speechDollarsPerPersonPerWeek: "30",
        maxFileMegabytes: "50",
        maxProjectMediaMegabytes: "500",
        canCreateOrgs: false,
        canAutoJoin: true,
        agentSetups: ["claude"],
      },
    };
    const installOrgs: InstallOrgsProps = {
      ...panel,
      orgs: {
        ...one,
        items: [{ name: "Design team", address: "design", owner: null, members: 2, projects: 3, href: null }],
      },
      people: [{ id: "ben", email: "ben@acme.test" }],
    };
    const installPeople: InstallPeopleProps = {
      ...panel,
      people: { ...one, items: [{ id: "ben", email: "ben@acme.test", orgs: [], lastSignIn: time }] },
    };
    const installActivity: InstallActivityProps = {
      ...panel,
      activity: {
        items: [
          {
            person: "ben@acme.test",
            time,
            action: {
              kind: "settingChanged",
              setting: "speechDollarsPerPersonPerDay",
              was: { kind: "dollars", value: 10 },
              became: { kind: "dollars", value: 12.5 },
            },
            wasSize: null,
            becameSize: null,
          },
          {
            person: "ben@acme.test",
            time,
            action: { kind: "adminAdded", email: "clara@acme.test" },
            wasSize: null,
            becameSize: null,
          },
        ],
        previousCursor: null,
        nextCursor: null,
      },
    };
    await using server = await appServer(
      { version: "1.0.0", visits: [] },
      {
        "/acme/people": { component: "People", props: () => inLanguage(people) },
        "/acme/settings": { component: "OrgSettings", props: () => inLanguage(orgSettings) },
        "/acme/narration": { component: "Narration", props: () => inLanguage(narration) },
        "/acme/activity": { component: "Activity", props: () => inLanguage(activityFrom("all", 0)) },
        [PANEL]: { component: "InstallSettings", props: () => settings },
        [`${PANEL}/actions/settings/save`]: {
          component: "InstallSettings",
          url: PANEL,
          props: () => ({ ...settings, errors: { speechDollarsPerPersonPerDay: "dollars" } }),
        },
        [`${PANEL}/organizations`]: { component: "InstallOrgs", props: () => installOrgs },
        [`${PANEL}/people`]: { component: "InstallPeople", props: () => installPeople },
        [`${PANEL}/activity`]: { component: "InstallActivity", props: () => installActivity },
      },
      () => true,
    );
    const main = page.getByRole("main");
    const dialog = page.getByRole("alertdialog");
    const open = (path: string) => page.goto(new URL(path, server.url).href);

    const [role, roleOfBen, roles, remove] = texts.people;
    await open("/acme/people");
    await expect(main.getByRole("columnheader", { name: role })).toBeVisible();
    await main.getByRole("combobox", { name: roleOfBen }).click();
    await expect(page.getByRole("option")).toHaveText([...roles]);
    await page.keyboard.press("Escape");
    await main.getByRole("button", { name: /^(Mais|Más) sobre ben@/ }).click();
    await page.getByRole("menuitem").click();
    await expect(dialog.getByRole("heading")).toHaveText(remove);

    await open("/acme/settings");
    for (const title of texts.settings) await expect(main.getByText(title, { exact: true }).first()).toBeVisible();

    const [plan, costs, run, cached] = texts.narration;
    await open("/acme/narration");
    await expect(main.getByRole("heading", { name: plan })).toBeVisible();
    await expect(main.getByRole("heading", { name: costs })).toBeVisible();
    await expect(main.getByRole("link", { name: run }).first()).toBeVisible();
    await expect(main.getByText(cached, { exact: true }).filter({ visible: true }).first()).toBeVisible();

    await open("/acme/activity");
    for (const did of texts.activity) await expect(main.getByRole("listitem").filter({ hasText: did })).toHaveCount(1);

    const [title, tabs] = texts.panel;
    const [field, save, wrong] = texts.form;
    await open(PANEL);
    await expect(main.getByRole("heading", { level: 1 })).toHaveText(title);
    await expect(main.getByRole("tab")).toHaveText([...tabs]);
    await main.getByRole("textbox", { name: field }).fill("ten");
    await main.getByRole("button", { name: save }).click();
    await expect(main.getByRole("textbox", { name: field })).toHaveAccessibleDescription(wrong);

    const [ownerOf, change, becomes] = texts.owner;
    await open(`${PANEL}/organizations`);
    await main.getByRole("combobox", { name: ownerOf }).click();
    await page.getByRole("option", { name: "ben@acme.test" }).click();
    await expect(dialog.filter({ hasText: change })).toContainText(becomes);

    await open(`${PANEL}/people`);
    await expect(main.getByRole("columnheader", { name: texts.lastSignIn })).toBeVisible();

    await open(`${PANEL}/activity`);
    for (const did of texts.did) await expect(main.getByRole("listitem").filter({ hasText: did })).toHaveCount(1);
  });

/** Texts of the runs, the downloads and the code. */
const RUN_TEXTS = {
  "pt-BR": {
    queue: ["Fila", "1 em execução", "Mais sobre a execução 457", ["Mover para o início", "Parar"]],
    hidden: "Uma execução de um projeto que você não pode ver",
    search: "Buscar execuções",
    title: "Execuções · aula-cloud",
    run: ["Execução 456", "Etapas", "Log completo", "Em execução"],
    makes: "Build 122 · Add the docs page",
    file: "Download 123 · Bond prices, v3, George, 1080p, 60 fps",
    downloads: [
      "Pronto, 84 MB",
      "Baixar o arquivo de Bond prices",
      "Emma, 720p, 30 fps, legendas na imagem",
      "Expirado",
    ],
    code: "Buscar um arquivo pelo nome",
    commit: ["Commit 3f1c9a7", "Mudanças no código", "Este commit não muda nenhum arquivo."],
    changed: /arquivos? alterados?/,
  },
  es: {
    queue: ["Cola", "1 en curso", "Más sobre la ejecución 457", ["Mover al principio", "Detener"]],
    hidden: "Una ejecución de un proyecto que no puedes ver",
    search: "Buscar ejecuciones",
    title: "Ejecuciones · aula-cloud",
    run: ["Ejecución 456", "Pasos", "Log completo", "En curso"],
    makes: "Build 122 · Add the docs page",
    file: "Descarga 123 · Bond prices, v3, George, 1080p, 60 fps",
    downloads: [
      "Listo, 84 MB",
      "Descargar el archivo de Bond prices",
      "Emma, 720p, 30 fps, subtítulos en la imagen",
      "Vencido",
    ],
    code: "Buscar un archivo por su nombre",
    commit: ["Commit 3f1c9a7", "Cambios en el código", "Este commit no cambia ningún archivo."],
    changed: /archivos? cambiados?/,
  },
} as const;

for (const language of ["pt-BR", "es"] as const)
  test(`the runs, the downloads and the code are in the language of the person: ${language}`, async ({ page }) => {
    const texts = RUN_TEXTS[language];
    const inLanguage = <P extends { readonly bar: TopBarData }>(props: P): P => ({
      ...props,
      bar: { ...props.bar, language, codeMode: true },
    });
    const queue: RunsProps["queue"] = {
      running: 1,
      runs: [
        ...[RUNNING.run, FILE_RUN].map((run) => ({ kind: "shown", run }) as const),
        { kind: "hidden", state: "queued", place: 3, milliseconds: 60_000 },
      ],
    };
    const inOrg = { bar: codeFileWriter.bar, head: { title: "aula-cloud", description: null } };
    await using server = await appServer(
      { version: "1.0.0", visits: [] },
      {
        "/acme/runs": { component: "Runs", props: () => inLanguage({ ...allRuns, ...inOrg, queue }) },
        [RUN_PAGE]: { component: "Run", props: () => inLanguage(RUNNING) },
        "/downloads": { component: "Downloads", props: () => inLanguage(downloadsAllStates) },
        "/code": { component: "Code", props: () => inLanguage(codeTreeWriter) },
        "/commit": { component: "Commit", props: () => inLanguage(commitPage) },
        "/draft": {
          component: "Branch",
          props: () => inLanguage({ ...branchChanges, codeChanges: changesAt("aaaaaaa") }),
        },
      },
      () => true,
      (_, response) => {
        const log: RunLog = { lines: [line(0, null), line(0, "$ aula check")], next: 1, until: 1000 };
        response.end(JSON.stringify(log));
      },
    );
    const main = page.getByRole("main");
    const open = (path: string) => page.goto(new URL(path, server.url).href);

    const [name, running, more, actions] = texts.queue;
    await open("/acme/runs");
    await expect(page).toHaveTitle(texts.title);
    await expect(main.getByRole("searchbox", { name: texts.search })).toBeVisible();
    const waiting = main.getByRole("region", { name });
    for (const text of [running, texts.makes, texts.file, texts.hidden]) await expect(waiting).toContainText(text);
    await waiting.getByRole("button", { name: more }).click();
    await expect(page.getByRole("menuitem")).toHaveText([...actions]);

    const [run, steps, rawLog, state] = texts.run;
    await open(RUN_PAGE);
    await expect(page).toHaveTitle(`${run} · Demo videos · aula-cloud`);
    await expect(main.getByRole("heading", { level: 1 })).toContainText(run);
    await expect(main.getByRole("status").first()).toContainText(state);
    await expect(main.getByRole("heading", { name: steps })).toBeVisible();
    await expect(main.getByRole("link", { name: rawLog })).toBeVisible();

    await open("/downloads");
    const [ready, download, options, expired] = texts.downloads;
    for (const text of [ready, options, expired]) await expect(main).toContainText(text);
    await expect(main.getByRole("link", { name: download })).toBeVisible();

    await open("/code");
    await main.getByRole("button", { name: texts.code, exact: true }).click();
    await expect(main.getByPlaceholder(texts.code)).toBeVisible();

    await open("/commit");
    const [commit, changes, noFile] = texts.commit;
    await expect(main).toContainText(commit);
    await expect(main.getByRole("region", { name: changes })).toContainText(noFile);

    await open("/draft");
    await expect(main.getByText(texts.changed).first()).toBeVisible();
  });

/** Texts of the project, its settings and its drafts. */
const PROJECT_TEXTS = {
  "pt-BR": {
    tabs: ["Vídeos", "Rascunhos", "Issues", "Histórico", "Downloads", "Configurações"],
    archive: ["Arquivar projeto", "Arquivar Demo videos?", "Nome do projeto", "Cancelar"],
    drafts: ["Quais rascunhos", "Rascunho", "Atualizado por"],
    publish: /^Publicar revisão \d+$/,
    line: "1 vídeo adicionado, 1 removido, 1 alterado, 2 sem mudanças.",
    groups: ["Adicionados", "Removidos", "Alterados", "Sem mudanças"],
    notReady: "não está pronta. A preparação foi interrompida.",
    consent: "Seu acesso vai para claude.ai.",
  },
  es: {
    tabs: ["Videos", "Borradores", "Incidencias", "Historial", "Descargas", "Configuración"],
    archive: ["Archivar proyecto", "¿Archivar Demo videos?", "Nombre del proyecto", "Cancelar"],
    drafts: ["Qué borradores", "Borrador", "Actualizado por"],
    publish: /^Publicar revisión \d+$/,
    line: "1 video agregado, 1 quitado, 1 cambiado, 2 sin cambios.",
    groups: ["Agregados", "Quitados", "Cambiados", "Sin cambios"],
    notReady: "no está lista. Su preparación se detuvo.",
    consent: "Tu acceso va a claude.ai.",
  },
} as const;

for (const language of ["pt-BR", "es"] as const)
  test(`the project, its settings and its drafts are in the language of the person: ${language}`, async ({ page }) => {
    const texts = PROJECT_TEXTS[language];
    const inLanguage = <P extends { readonly bar: TopBarData }>(props: P): P => ({
      ...props,
      bar: { ...props.bar, language, codeMode: false },
    });
    const plainPage = plainDraft(branchChanges);
    const { check } = plainPage.newest;
    if (check == null) throw new Error("the draft has no build");
    const stopped: BranchProps = {
      ...plainPage,
      newest: { ...plainPage.newest, check: { ...check, state: "stopped" } },
    };
    const allKinds = { ...plainPage, ...changesPages["AllKinds"]?.props, bar: plainPage.bar };
    await using server = await appServer(
      { version: "1.0.0", visits: [] },
      {
        "/settings": { component: "ProjectSettings", props: () => inLanguage(settingsPrivate) },
        "/drafts": { component: "Branches", props: () => inLanguage(branchesCodeModeOff) },
        "/draft": { component: "Branch", props: () => inLanguage(allKinds) },
        "/stopped": { component: "Branch", props: () => inLanguage(stopped) },
        "/authorize": {
          component: "Authorize",
          props: () => ({ client: null, redirectHost: "claude.ai", local: false, handle: "a", language }),
        },
      },
      () => true,
    );
    const main = page.getByRole("main");
    const open = (path: string) => page.goto(new URL(path, server.url).href);
    await open("/settings");
    const tabs = main.getByRole("tab");
    await expect(tabs).toHaveCount(texts.tabs.length);
    for (const [at, tab] of texts.tabs.entries()) await expect(tabs.nth(at)).toContainText(tab);
    const [archive, question, name, cancel] = texts.archive;
    await main.getByRole("button", { name: archive }).click();
    const dialog = page.getByRole("alertdialog", { name: question });
    await expect(dialog.getByRole("textbox", { name })).toBeVisible();
    await expect(dialog.getByRole("button", { name: archive })).toBeDisabled();
    await dialog.getByRole("button", { name: cancel }).click();

    await open("/drafts");
    const [which, draft, updatedBy] = texts.drafts;
    await expect(main.getByRole("tablist", { name: which })).toBeVisible();
    await expect(main.getByRole("columnheader")).toHaveText([draft, updatedBy]);

    await open("/draft");
    await expect(main.getByRole("button", { name: texts.publish })).toBeVisible();
    await expect(main.getByText(texts.line, { exact: true })).toBeVisible();
    for (const group of texts.groups) await expect(main.getByRole("region", { name: group })).toBeVisible();

    await open("/stopped");
    await expect(main.getByRole("status").filter({ hasText: texts.notReady })).toBeVisible();

    await open("/authorize");
    await expect(main.locator("h1 + *")).toHaveText(texts.consent);
  });

/** Texts of the page of a video, of the issues, of the comments and of the versions. */
const VIDEO_TEXTS = {
  "pt-BR": {
    issues: ["Issues", "Quais issues", "Em aberto", "Fechadas"],
    more: /^Mais sobre a issue de /,
    ask: ["Pedir ao agente", "Fechar"],
    close: ["Fechar esta issue", "Por que você a está fechando?", "Fechar issue"],
    chapter: /^Capítulo 1 · /,
    share: "Compartilhar",
    comments: ["Comentários no rascunho", "3 comentários em aberto em outras partes do rascunho"],
    draftIssues: "Issues que o rascunho fecha",
    newComment: ["Novo comentário", "Comentar no rascunho", "Comentário", "Salvar"],
    versions: "1 vídeo alterado, 9 sem mudanças.",
    first: "A primeira versão.",
    published: /^Publicada por .* · do rascunho /,
    up: "Versão 2",
  },
  es: {
    issues: ["Incidencias", "Qué incidencias", "Abiertas", "Cerradas"],
    more: /^Más sobre la incidencia de /,
    ask: ["Pedir al agente", "Cerrar"],
    close: ["Cerrar esta incidencia", "¿Por qué la cierras?", "Cerrar incidencia"],
    chapter: /^Capítulo 1 · /,
    share: "Compartir",
    comments: ["Comentarios en el borrador", "3 comentarios abiertos en otras partes del borrador"],
    draftIssues: "Incidencias que cierra el borrador",
    newComment: ["Nuevo comentario", "Comentar en el borrador", "Comentario", "Guardar"],
    versions: "1 video cambiado, 9 sin cambios.",
    first: "La primera versión.",
    published: /^Publicada por .* · del borrador /,
    up: "Versión 2",
  },
} as const;

for (const language of ["pt-BR", "es"] as const)
  test(`a video, its issues, its comments and the versions are in the language of the person: ${language}`, async ({
    page,
  }) => {
    const texts = VIDEO_TEXTS[language];
    const inLanguage = <P extends { readonly bar: TopBarData }>(props: P): P => ({
      ...props,
      bar: { ...props.bar, language, codeMode: false },
    });
    await using server = await appServer(
      { version: "1.0.0", visits: [] },
      {
        "/issues": { component: "Issues", props: () => inLanguage(projectIssues) },
        "/video": { component: "Video", props: () => inLanguage(withNoPlayer(videoManyIssues(""))) },
        "/draft-video": {
          component: "Video",
          props: () => inLanguage(withNoPlayer({ ...videoOfDraft(""), otherOpenComments: 3 })),
        },
        "/of-version": { component: "Video", props: () => inLanguage(withNoPlayer(videoOfVersion)) },
        "/draft": { component: "Branch", props: () => inLanguage(draftInReview) },
        "/history": { component: "History", props: () => inLanguage(happyHistory) },
      },
      () => true,
    );
    const open = (path: string) => page.goto(new URL(path, server.url).href);
    const [issues, which, opened, closed] = texts.issues;
    await open("/issues");
    const list = page.getByRole("region", { name: issues, exact: true });
    const choice = list.getByRole("tablist", { name: which });
    await expect(choice.getByRole("tab").first()).toContainText(opened);
    await expect(choice.getByRole("tab").last()).toContainText(closed);
    await list.getByRole("button", { name: texts.more }).first().click();
    await expect(page.getByRole("menuitem")).toHaveText([...texts.ask]);
    await page.getByRole("menuitem", { name: texts.ask[1] }).click();
    const [title, why, action] = texts.close;
    const dialog = page.getByRole("dialog", { name: title });
    await expect(dialog.getByRole("textbox", { name: why })).toBeVisible();
    await expect(dialog.getByRole("button", { name: action })).toBeVisible();

    await open("/video");
    await expect(page.getByRole("banner").getByRole("button", { name: texts.share })).toBeVisible();
    await expect(page.getByRole("heading", { name: texts.chapter })).toBeVisible();

    await open("/draft-video");
    const [comments, others] = texts.comments;
    const below = page.getByRole("region", { name: comments, exact: true });
    await expect(below.getByRole("link", { name: others, exact: true })).toBeVisible();
    await expect(page.getByRole("region", { name: texts.draftIssues, exact: true })).toBeVisible();

    await open("/draft?tab=comments");
    const [button, newComment, label, save] = texts.newComment;
    // On a phone the buttons of the draft take two lines: they do not cover the line above them.
    const { width, height } = page.viewportSize()!;
    await page.setViewportSize({ width: 390, height: 844 });
    const closes = await page
      .getByRole("link", { name: /^(A publicação fecha|La publicación cierra) 2 / })
      .boundingBox();
    const publish = await page.getByRole("button", { name: /^Publicar revis/ }).boundingBox();
    expect(closes!.y + closes!.height).toBeLessThanOrEqual(publish!.y);
    const more = await page
      .getByRole("button", { name: /^(Mais|Más) sobre / })
      .first()
      .boundingBox();
    expect(Math.abs(more!.y + more!.height / 2 - publish!.y - publish!.height / 2)).toBeLessThan(2);
    await page.setViewportSize({ width, height });
    await page.getByRole("button", { name: button }).click();
    const writing = page.getByRole("dialog", { name: newComment });
    await expect(writing.getByRole("textbox", { name: label })).toBeVisible();
    await expect(writing.getByRole("button", { name: save })).toBeVisible();

    await open("/history");
    const versions = page.getByRole("main").getByRole("listitem");
    await expect(versions.first()).toContainText(texts.versions);
    await expect(versions.first().getByText(texts.published)).toBeVisible();
    await expect(versions.last()).toContainText(texts.first);

    await open("/of-version");
    await expect(page.getByRole("banner").getByTitle(texts.up, { exact: true })).toBeVisible();
  });

/** `props` with the player of the media server at `media`, which has the two videos of their playlist. `place` is the query of
 * the frame. */
function inPlayer(media: string, props: VideoProps, place: string): VideoProps {
  const { playlist } = props;
  const [current, next] = playlist?.videos ?? [];
  if (playlist == null || current == null || next == null) throw new Error("the page has no playlist of two videos");
  const [first, second] = [
    { ...listedVideo(media, VIDEO, current.link), title: current.title },
    { ...listedVideo(media, SECOND, next.link), title: next.title },
  ];
  return {
    ...props,
    frame: `${media}${VIDEO}/${place}`,
    playlist: { ...playlist, videos: [first, second], after: { type: "video", number: 2, next: second } },
  };
}

/** The props of a page of a video, whose player is at `media`: the place of the link as the server
 * gives it to the frame. */
function videoProps(media: string, props: VideoProps): (query: URLSearchParams) => VideoProps {
  return (query) => {
    const number = query.get("at")?.split(".")[1];
    const place = number == null ? "" : `?chapterNumber=1&paragraph=${number}`;
    return inPlayer(media, props, place);
  };
}

test("a link to a paragraph of a video: each visit loads the player one time, and the address bar has no place", async ({
  page,
}) => {
  const app: App = { version: "1.0.0", visits: [] };
  let appUrl = "";
  await using media = await mediaServer(
    () => appUrl,
    () => true,
    ALL_SOUNDS,
  );
  const changes = "/acme/projects/demo-videos/drafts/a";
  let paragraphs = 0;
  const branch: BranchProps = JSON.parse(
    JSON.stringify(branchChanges).replaceAll(
      /"http:\/\/app\.test\/[^"]+\?at=[^"]+"/g,
      () => `"${VIDEO_PAGE}?at=a-quiet-arrival.${String(++paragraphs)}"`,
    ),
  );
  await using server = await appServer(
    app,
    {
      [changes]: { component: "Branch", props: () => branch },
      [VIDEO_PAGE]: { component: "Video", props: videoProps(media.url, inMode(branch.bar.codeMode, videoTypical)) },
    },
    () => true,
  );
  appUrl = server.url;
  const documents = countLoads(page, () => server.url);
  const players = countLoads(page, () => media.url);
  const player = page.frameLocator("main iframe");
  const links = page.locator('main a[href*="?at="]').filter({ hasText: /^\d+:\d\d$/, visible: true });
  /** The player is there, and the URL of its document has the query `place`. */
  const shows = async (place: string): Promise<void> => {
    await expect(player.locator("main")).toHaveAttribute("data-working", "false");
    await expect(page).toHaveURL(new URL(VIDEO_PAGE, server.url).href);
    expect(await player.locator("html").evaluate((html) => new URL(html.ownerDocument.URL).search)).toBe(place);
  };
  const click = async (index: number): Promise<string> => {
    const number = (await links.nth(index).getAttribute("href"))?.split(".").at(-1) ?? "";
    await links.nth(index).click();
    await shows(`?chapterNumber=1&paragraph=${number}`);
    return `${VIDEO_PAGE}?at=a-quiet-arrival.${number}`;
  };
  await page.goto(new URL(changes, server.url).href);
  const first = await click(0);
  expect([documents(), players(), app.visits]).toEqual([1, 1, [first]]);
  await page.goBack();
  const second = await click(1);
  expect(second).not.toBe(first);
  expect([documents(), players(), app.visits]).toEqual([1, 2, [first, second]]);
  // Back and forward: the video starts at its start.
  await page.goBack();
  await expect(links.first()).toBeVisible();
  await page.goForward();
  await shows("");
  expect([documents(), players(), app.visits]).toEqual([1, 3, [first, second, VIDEO_PAGE]]);
  await page.reload();
  await shows("");
  expect([documents(), players()]).toEqual([2, 4]);
  // A link in a new tab is a load of the page, and so is the way back to it from another site.
  await page.goto(new URL(`${VIDEO_PAGE}?at=a-quiet-arrival.1`, server.url).href);
  await shows("?chapterNumber=1&paragraph=1");
  expect([documents(), players()]).toEqual([3, 5]);
  await page.goto("about:blank");
  await page.goBack();
  await shows("");
  expect([documents(), players()]).toEqual([4, 6]);
  expect(app.visits).toHaveLength(3);
});

test("with a prebuilt voice, each setting of the player uses the sounds that the page has", async ({ page }) => {
  let asked = 0;
  await using media = await mediaServer(
    () => "http://localhost",
    () => true,
    {
      head: 0,
      rest: () => {
        asked += 1;
        return Promise.resolve();
      },
    },
  );
  await page.goto(`${media.url}${VIDEO}/`);
  const main = page.locator("main");
  const done = () => expect(main).toHaveAttribute("data-working", "false", { timeout: 60_000 });
  await done();
  // One request for each 10 seconds of the first minute, and one more where a chapter ends.
  const before = asked;
  expect(before).toBeGreaterThan(0);
  expect(before).toBeLessThan(12);

  await twiceSpeed(page);
  await pickSetting(page, [/^Captions/], "Large");
  await pickSetting(page, ["Advanced", /^Caption colours/], "Yellow on dark");
  await pickSetting(page, ["Advanced", /^Highlight spoken word/], "Off");
  await done();
  await press(page.getByRole("button", { name: "Play" }).first());
  await expect(main).toHaveAttribute("data-playback", "playing");
  await expect(page.getByRole("alert")).toBeHidden();
  expect(asked).toBe(before);
});

test("a jump to an issue before the narration is there stays at its paragraph when the narration comes", async ({
  page,
}) => {
  const app: App = { version: "1.0.0", visits: [] };
  let appUrl = "";
  // The sounds wait. The player has its times.
  const sounds = Promise.withResolvers<undefined>();
  await using media = await mediaServer(
    () => appUrl,
    () => true,
    { head: 0, rest: () => sounds.promise },
  );
  // The paragraphs of the second chapter of the video. The issue is on the last one.
  const chapter = "a-steady-pace";
  const last = { chapter, number: 4 };
  const props: VideoProps = {
    ...videoTypical,
    paragraphs: [
      {
        chapter: "intro",
        chapterNumber: 0,
        title: videoTypical.title,
        number: 1,
        starts: { [PREBUILT]: 1 },
        text: "The hook of the video.",
      },
      ...Array.from({ length: last.number }, (_, index) => ({
        chapter,
        chapterNumber: 2,
        title: "A steady pace",
        number: index + 1,
        starts: { [PREBUILT]: 60 },
        text: `Sentence ${String(index + 1)} of the chapter.`,
      })),
    ],
    issues: [
      {
        id: "a4c81f37-6b1d-4e8a-a3f7-2c90d5e41b86",
        linkId: VIDEO,
        chapter,
        paragraph: "Sentence 4 of the chapter.",
        text: "Say it slowly.",
        person: "ben@example.com",
        platform: "web",
        time: "2026-12-18T09:20:00.000Z",
        place: { ...last, seconds: null },
      },
    ],
  };
  await using server = await appServer(
    app,
    { [VIDEO_PAGE]: { component: "Video", props: videoProps(media.url, props) } },
    () => true,
  );
  appUrl = server.url;
  await page.goto(new URL(VIDEO_PAGE, server.url).href);
  const player = page.frameLocator("main iframe");
  const main = player.locator("main");
  const seek = player.getByRole("slider", { name: "Seek" });
  const position = () => seek.inputValue().then(Number);
  const length = () => seek.getAttribute("max").then(Number);
  // The intro and the three chapters, on the times of the video.
  await expect(player.locator(".chapters li")).toHaveCount(4);
  // The time is that of the voice that the player sent.
  await page.getByRole("button", { name: "Go to 1:00" }).click();
  await expect.poll(position).toBeGreaterThan(0);
  const before = { position: await position(), length: await length() };
  sounds.resolve(undefined);
  await expect(main).toHaveAttribute("data-working", "false", { timeout: 60_000 });
  await expect(main).toHaveAttribute("data-playback", "paused");
  // The video has its exact length before its sound loads.
  expect({ position: await position(), length: await length() }).toEqual(before);
  await press(player.getByRole("button", { name: "New issue", exact: true }), player);
  const dialog = page.getByRole("dialog", { name: "New issue" });
  await expect(dialog).toContainText("Sentence 4 of the chapter.");
  await expect(dialog).toContainText("Chapter 2 · A steady pace");
  // The first sentence of the video is that of its hook.
  for (let sentence = 0; sentence < last.number; sentence += 1)
    await dialog.getByRole("button", { name: "The sentence before" }).click();
  await expect(dialog).toContainText("The hook of the video.");
  await expect(dialog).toContainText(`Intro · ${videoTypical.title}`);
});

test("the menu of an issue and of a comment has each action in words, with the keyboard only", async ({ page }) => {
  const app: App = { version: "1.0.0", visits: [] };
  await using server = await appServer(
    app,
    {
      "/acme/open": { component: "Branch", props: () => draftInReview },
      "/acme/closed": { component: "Branch", props: () => happyDraft },
      "/acme/issues": { component: "Issues", props: () => projectIssues },
    },
    () => true,
  );
  const items = page.getByRole("menuitem");
  /** Presses each item of the menu of `more`: the dialog opens, and Escape gives the focus back to the button. */
  const eachItem = async (more: Locator, dialogs: Record<string, string>): Promise<void> => {
    const names = Object.keys(dialogs);
    await more.focus();
    for (const [at, title] of Object.values(dialogs).entries()) {
      await expect(more).toBeFocused();
      await page.keyboard.press("Enter");
      await expect(items).toHaveText(names);
      await expect(items.first()).toBeFocused();
      for (let step = 1; step <= at; step++) {
        await page.keyboard.press("ArrowDown");
        await expect(items.nth(step)).toBeFocused();
      }
      await page.keyboard.press("Enter");
      const dialog = page.getByRole("dialog", { name: title });
      await expect(dialog).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(dialog).toHaveCount(0);
    }
    await expect(more).toBeFocused();
  };
  const open = async (path: string, tab?: RegExp | null | undefined): Promise<void> => {
    await page.goto(new URL(path, server.url).href);
    if (tab == null) return;
    await page.getByRole("tab", { name: tab }).focus();
    await page.keyboard.press("Enter");
  };

  await open("/acme/open", /^Comments/);
  const comments = page.getByRole("button", { name: /^More about the comment of / });
  await eachItem(comments.first(), {
    Answer: "Answer this comment",
    "Ask agent": "Ask your agent about this comment",
    Close: "Close this comment",
  });
  await open("/acme/closed", /^Comments/);
  await expect(comments).toHaveCount(0);
  await page.getByRole("tab", { name: /^Closed/ }).focus();
  await page.keyboard.press("Enter");
  await eachItem(comments.first(), { "Open again": "Open this comment again" });

  await open("/acme/issues");
  const issues = page.getByRole("button", { name: /^More about the issue of / });
  await eachItem(issues.first(), { "Ask agent": "Ask your agent about this issue", Close: "Close this issue" });
  // The agent can do nothing for an issue whose video is deleted.
  await eachItem(page.getByRole("listitem").filter({ hasText: "Video deleted" }).getByRole("button"), {
    Close: "Close this issue",
  });
});

test("the player has the write button for the published video and an open draft, and not for a published or closed draft", async ({
  page,
}) => {
  let appUrl = "";
  await using media = await mediaServer(
    () => appUrl,
    () => true,
    ALL_SOUNDS,
  );
  const cases = [
    { path: VIDEO_PAGE, props: videoTypical, name: "New issue" },
    { path: "/open", props: videoOfOpenDraft, name: "Comment on the draft" },
    { path: "/published", props: videoOfPublishedDraft, name: null },
    { path: "/closed", props: videoOfClosedDraft, name: null },
  ];
  await using server = await appServer(
    { version: "1.0.0", visits: [] },
    Object.fromEntries(
      cases.map(({ path, props }) => [path, { component: "Video", props: videoProps(media.url, props) }]),
    ),
    () => true,
  );
  appUrl = server.url;
  const player = page.frameLocator("main iframe");
  for (const { path, name } of cases) {
    await page.goto(new URL(path, server.url).href);
    await expect(player.locator("main")).toHaveAttribute("data-working", "false", { timeout: 60_000 });
    const button = player.locator("button.write");
    await expect(button).toBeVisible({ visible: name != null });
    if (name != null) await expect(button).toHaveAccessibleName(name);
  }
});

/** The answer to a post: the page, with an error for an empty text. */
const answer = (props: (query: URLSearchParams) => VideoProps) => (query: URLSearchParams, body: unknown) => {
  const sent = String(Reflect.get(Object(body), "text"));
  return { ...props(query), ...(sent.trim() === "" ? { errors: { text: { code: "noText" } } } : {}) };
};

test("no action on the page of a video loads the player again", async ({ page }) => {
  const app: App = { version: "1.0.0", visits: [] };
  let appUrl = "";
  await using media = await mediaServer(
    () => appUrl,
    () => true,
    NO_SOUND,
  );
  const draft = `/acme/projects/demo-videos/revisions/2/videos/${VIDEO}/feature/add-docs`;
  const published = videoProps(media.url, videoTypical);
  const withIssue = videoProps(media.url, videoIssues);
  const none = { items: [], total: 0, start: 0, size: 50, previousCursor: null, nextCursor: null };
  const ofDraft = videoProps(media.url, videoOfOpenDraft);
  await using server = await appServer(
    app,
    {
      [VIDEO_PAGE]: {
        component: "Video",
        props: (query) => ({
          ...published(query),
          // The issue is open: no closed issue matches.
          closed: { count: 0, page: query.get("view") === "closed" ? none : null },
        }),
      },
      [draft]: { component: "Video", props: ofDraft },
      "/acme/actions/issue/write": { component: "Video", props: answer(withIssue), url: VIDEO_PAGE },
      "/acme/actions/issue/close": { component: "Video", props: answer(published), url: VIDEO_PAGE },
      "/acme/actions/comment/write": { component: "Video", props: answer(ofDraft), url: draft },
    },
    () => true,
  );
  appUrl = server.url;
  const documents = countLoads(page, () => server.url);
  const players = countLoads(page, () => media.url);
  const player = page.frameLocator("main iframe");
  const root = player.locator("html");
  /** Opens the page at `path`, and marks the document of its player. */
  const open = async (path: string): Promise<void> => {
    await page.goto(new URL(path, server.url).href);
    await expect(player.getByRole("alert")).toBeVisible();
    await root.evaluate((html) => {
      html.dataset["mark"] = "the first load";
      window.addEventListener("message", ({ data }) => {
        html.dataset["last"] = JSON.stringify(data);
      });
    });
  };
  /** The document of the player is the marked one, and each of the `loads` pages loaded one time. */
  const same = async (loads: number): Promise<void> => {
    await expect(root).toHaveAttribute("data-mark", "the first load");
    expect([documents(), players()]).toEqual([loads, loads]);
  };
  const says = (message: object) =>
    root.evaluate((_, sent) => {
      parent.postMessage(sent, "*");
    }, message);
  const at = { chapterNumber: videoTypical.paragraphs[0]?.chapterNumber, number: videoTypical.paragraphs[0]?.number };
  /** Presses the write button of the player, and writes in the dialog `name` with the button `action`: first no
   * text. */
  const write = async (name: string, field: string, action: string): Promise<void> => {
    await says({ type: "aula-write", at });
    const dialog = page.getByRole("dialog", { name });
    await dialog.getByRole("textbox", { name: field }).fill("");
    await dialog.getByRole("button", { name: action }).click();
    await expect(dialog).toContainText("Write a text.");
    await dialog.getByRole("textbox", { name: field }).fill("Say it slowly.");
    await dialog.getByRole("button", { name: action }).click();
    await expect(dialog).toHaveCount(0);
  };

  await open(`${VIDEO_PAGE}?at=a-quiet-arrival.1`);
  await write("New issue", "What must change?", "Save");
  await same(1);
  const issues = page.getByRole("region", { name: "Issues", exact: true });
  await expect(issues.getByRole("heading", { name: `Chapter 2 · ${WITH_ISSUE?.title ?? ""}` })).toBeVisible();
  // Only code mode shows the id of an issue.
  await expect(issues).not.toContainText("#");
  await issues.getByRole("searchbox", { name: "Search issues" }).fill("slowly");
  await expect(issues.locator("mark")).toHaveText(["slowly"]);
  await expect(page).toHaveURL(/\?q=slowly$/);
  const options = issues.getByRole("tab");
  await expect(options).toHaveText(["Open1", "Closed0"]);
  await options.last().click();
  await expect(issues.getByRole("status")).toContainText("Nothing matches “slowly”");
  await options.first().click();
  await expect(issues.locator("mark")).toHaveText(["slowly"]);
  await same(1);
  await issues
    .getByRole("button", { name: /^Go to / })
    .first()
    .click();
  await expect(root).toHaveAttribute("data-last", /"aula-go"/);
  await same(1);
  // The times are those of the voice that the player told the page.
  const timed = issues.getByRole("button", { name: /^Go to / }).first();
  expect(timeWith("aula/george")).not.toBe(timeWith("acme/zoey"));
  await expect(timed).toHaveAccessibleName(`Go to ${timeWith(PREBUILT)}`);
  // The dialog of a new issue is beside the list, and its time changes too.
  const place = { chapterNumber: WITH_ISSUE?.chapterNumber, number: WITH_ISSUE?.number };
  await says({ type: "aula-write", at: place });
  const writing = page.getByRole("dialog", { name: "New issue" }).getByRole("group", { name: "Sentence" });
  for (const [narrator, text] of [
    ["acme/zoey", timeWith("acme/zoey")],
    ["acme/maeve", "Chapter 2"],
    ["aula/george", timeWith("aula/george")],
  ] as const) {
    await says({ type: "aula-narrator", narrator });
    await expect(timed).toHaveAccessibleName(`Go to ${text}`);
    await expect(writing.getByText(text, { exact: true })).toBeVisible();
  }
  await page.keyboard.press("Escape");
  await expect(writing).toHaveCount(0);
  await same(1);
  await issues
    .getByRole("button", { name: /^More about the issue of / })
    .first()
    .click();
  await page.getByRole("menuitem", { name: "Close" }).click();
  const closing = page.getByRole("dialog", { name: "Close this issue" });
  await closing.getByRole("textbox").fill(" ");
  await closing.getByRole("button", { name: "Close issue" }).click();
  await expect(closing).toContainText("Write a text.");
  await closing.getByRole("textbox").fill("The next chapter says it.");
  await closing.getByRole("button", { name: "Close issue" }).click();
  await expect(closing).toHaveCount(0);
  await expect(issues).toContainText("No open issue");
  await same(1);

  await page.getByRole("button", { name: videoTypical.bar.user ?? "" }).click();
  await page.getByRole("menuitem", { name: "About" }).click();
  await expect(page.getByRole("dialog", { name: "About" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog", { name: "About" })).toHaveCount(0);
  await same(1);

  // The question about a new version, when there is none.
  const visits = app.visits.length;
  await says(FILE_MISSING);
  await expect.poll(() => app.visits.length).toBe(visits + 1);
  await same(1);
  await expect(page).toHaveURL(new URL(VIDEO_PAGE, server.url).href);

  await open(draft);
  await write("Comment on the draft", "Comment", "Save");
  // A comment on the next sentence: the action has the place and the revision of the page, and only the words of the person.
  await says({ type: "aula-write", at });
  const comment = page.getByRole("dialog", { name: "Comment on the draft" });
  await comment.getByRole("button", { name: "The next sentence" }).click();
  await comment.getByRole("textbox", { name: "Comment" }).fill("Say it slowly.");
  const sent = page.waitForRequest("**/actions/comment/write");
  await comment.getByRole("button", { name: "Save" }).click();
  const { commit, localId, paragraphs } = videoOfOpenDraft;
  const next = { localId, chapter: paragraphs[1]?.chapter, number: paragraphs[1]?.number };
  expect((await sent).postDataJSON()).toMatchObject({ commit, place: next, text: "Say it slowly." });
  await expect(comment).toHaveCount(0);
  await same(2);
});

test("a comment from the player is below its chapter, and its time is that of the voice and moves the video", async ({
  page,
}) => {
  let appUrl = "";
  await using media = await mediaServer(
    () => appUrl,
    () => true,
    NO_SOUND,
  );
  if (WITH_ISSUE == null) throw new Error("the video has no second chapter");
  const { chapter, chapterNumber, number, text: paragraph, title } = WITH_ISSUE;
  const place = { localId: videoOfOpenDraft.localId, chapter, number };
  const path = "/acme/projects/demo-videos/revisions/2/videos/one/a";
  const written: Comment = {
    ...firstOf(draftInReview.comments),
    id: "c_1",
    open: true,
    text: "Say it slowly.",
    answers: [],
    place: {
      linkId: videoOfOpenDraft.linkId,
      title: videoOfOpenDraft.title,
      chapter,
      number,
      paragraph,
      // The time of another voice: the page shows the one of the voice that plays.
      says: { revision: 2, kind: "same", chapter, number, seconds: 1, link: path },
    },
  };
  const draftIssues: VideoProps["draftIssues"] = [
    {
      ...firstOf(videoOfDraft("").draftIssues),
      paragraph,
      says: { kind: "same", chapter, number, seconds: 1, link: path },
    },
  ];
  let comments: Comment[] = [];
  const props = (query: URLSearchParams): VideoProps =>
    videoProps(media.url, { ...videoOfOpenDraft, comments, otherOpenComments: 3, draftIssues })(query);
  await using server = await appServer(
    { version: "1.0.0", visits: [] },
    {
      [path]: { component: "Video", props },
      "/acme/actions/comment/write": {
        component: "Video",
        props: (query) => {
          comments = [written];
          return props(query);
        },
        url: path,
      },
    },
    () => true,
  );
  appUrl = server.url;
  await page.goto(new URL(path, server.url).href);
  const player = page.frameLocator("main iframe");
  await expect(player.getByRole("alert")).toBeVisible();
  const root = player.locator("html");
  await root.evaluate((html) => {
    window.addEventListener("message", ({ data }) => {
      html.dataset["last"] = JSON.stringify(data);
    });
  });
  const says = (message: object) =>
    root.evaluate((_, sent) => {
      parent.postMessage(sent, "*");
    }, message);
  const list = page.getByRole("region", { name: "Comments on the draft", exact: true });
  await expect(list.getByRole("status")).toContainText("No open comment");
  await expect(
    list.getByRole("link", { name: "3 open comments on other parts of the draft", exact: true }),
  ).toHaveAttribute("href", /^\/acme\/projects\/[^?]+\?tab=comments$/);

  await says({ type: "aula-write", at: { chapterNumber, number } });
  const dialog = page.getByRole("dialog", { name: "Comment on the draft" });
  await dialog.getByRole("textbox").fill(written.text);
  const sent = page.waitForRequest("**/actions/comment/write");
  await dialog.getByRole("button", { name: "Save" }).click();
  expect((await sent).postDataJSON()).toMatchObject({ place, text: written.text });
  await expect(list.getByRole("heading", { name: `Chapter ${String(chapterNumber)} · ${title}` })).toBeVisible();
  const row = list.getByRole("listitem").filter({ hasText: written.text }).first();
  // The time at the left says the place: the row has no sentence.
  await expect(row).not.toContainText(paragraph);

  const go = list.getByRole("button", { name: /^Go to / });
  const hears = async (): Promise<void> => {
    expect(timeWith("aula/george")).not.toBe(timeWith("acme/zoey"));
    for (const narrator of ["acme/zoey", "aula/george"]) {
      await says({ type: "aula-narrator", narrator });
      await expect(go).toHaveAccessibleName(`Go to ${timeWith(narrator)}`);
    }
    await root.evaluate((html) => delete html.dataset["last"]);
    await go.click();
    await expect(root).toHaveAttribute(
      "data-last",
      new RegExp(`"aula-go".*"chapterNumber":${String(chapterNumber)},"number":${String(number)}`),
    );
  };
  // In a low window, a time also moves the page to the video. A button below the video goes back to the row.
  const size = page.viewportSize();
  await page.setViewportSize({ width: 1280, height: 400 });
  const issues = page.getByRole("region", { name: "Issues that the draft closes", exact: true });
  for (const [time, name] of [
    [go, "Back to the comment"],
    [issues.getByRole("button", { name: /^Go to / }), "Back to the issue"],
  ] as const) {
    await time.evaluate((button) => button.scrollIntoView());
    const top = await page.evaluate(() => window.scrollY);
    await time.click();
    await expect.poll(async () => (await page.locator("main iframe").boundingBox())?.y).toBe(0);
    const back = page.getByRole("button", { name, exact: true });
    await expect(back).toBeFocused();
    await expect(back).toBeInViewport();
    await back.click();
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(top);
    await expect(time).toBeFocused();
    await expect(time).toBeInViewport();
    await expect(back).toHaveCount(0);
  }
  if (size != null) await page.setViewportSize(size);

  await hears();

  // The closed ones are one list, where a row has its sentence.
  comments = [{ ...written, open: false }];
  await page.reload();
  await expect(player.getByRole("alert")).toBeVisible();
  await root.evaluate((html) => {
    window.addEventListener("message", ({ data }) => {
      html.dataset["last"] = JSON.stringify(data);
    });
  });
  await tabOf(list, /^Closed/).click();
  await expect(list).toContainText(paragraph);
  await expect(list.getByRole("heading", { name: /^Chapter / })).toHaveCount(0);
  await hears();
});

/** A dialog with a text box, on a page of the web app. */
interface TextDialog {
  component: "Branch" | "Issues" | "Video";
  path: string;
  /** The props of the page of `path`, or of another one: another video. */
  props: (media: string, other: boolean) => (query: URLSearchParams) => object;
  title: string;
  /** The button that sends. */
  button: string;
  /** The path of the action. */
  action: string;
  /** Opens the dialog of one item: `at` is its place in the list. */
  open: (page: Page, at: number) => Promise<void>;
  /** The other thing to write about is on a page of its own. Else it is the second item of the list. */
  otherPage?: boolean | null | undefined;
}

const commentOf = (id: string, open: boolean) => ({ ...firstOf(draftInReview.comments), id, open });
/** A draft with two open comments and two closed ones. */
const fourComments: BranchProps = {
  ...draftInReview,
  // An error of the build is no error of a form.
  buildErrors: [{ message: "The build failed." }],
  comments: [commentOf("c_1", true), commentOf("c_2", true), commentOf("c_3", false), commentOf("c_4", false)],
};
/** Presses the item `item` of the menu "…" of an issue or of a comment. */
const fromMenu = (item: string) => async (page: Page, at: number) => {
  await page
    .getByRole("button", { name: /^More about the (issue|comment) of / })
    .nth(at)
    .click();
  await page.getByRole("menuitem", { name: item, exact: true }).click();
};
/** Presses the speech balloon of the player: the player sends the message. */
const fromPlayer = async (page: Page): Promise<void> => {
  const player = page.frameLocator("main iframe");
  await expect(player.getByRole("alert")).toBeVisible();
  const [paragraph] = videoTypical.paragraphs;
  await player.locator("html").evaluate(
    (_, at) => {
      parent.postMessage({ type: "aula-write", at }, "*");
    },
    { chapterNumber: paragraph?.chapterNumber, number: paragraph?.number },
  );
};
const ofVideo =
  (props: VideoProps): TextDialog["props"] =>
  (media, other) =>
    videoProps(media, other ? { ...props, linkId: "YW5vdGhlci12aWRlby1pZA" } : props);
const TEXT_DRAFT = "/acme/projects/demo-videos/drafts/a?tab=comments";
const ON_COMMENT = {
  component: "Branch",
  path: TEXT_DRAFT,
  props: () => () => fourComments,
  action: "/acme/actions/comment/answer",
} as const;
const TEXT_DIALOGS: Record<string, TextDialog> = {
  "a new issue": {
    component: "Video",
    path: VIDEO_PAGE,
    props: ofVideo(videoTypical),
    title: "New issue",
    button: "Save",
    action: "/acme/actions/issue/write",
    open: fromPlayer,
    otherPage: true,
  },
  "the close of an issue": {
    component: "Issues",
    path: "/acme/projects/demo-videos/issues",
    props: () => () => projectIssues,
    title: "Close this issue",
    button: "Close issue",
    action: "/acme/actions/issue/close",
    open: fromMenu("Close"),
  },
  "a comment on a draft": {
    component: "Branch",
    path: TEXT_DRAFT,
    props: (_, other) => () => (other ? { ...fourComments, branch: "another" } : fourComments),
    title: "Comment on the draft",
    button: "Save",
    action: "/acme/actions/comment/write",
    open: async (page) => {
      const tab = page.getByRole("tab", { name: /^Comments/ });
      await expect(tab).toBeVisible();
      if ((await tab.getAttribute("aria-selected")) !== "true") await tab.click();
      await page.getByRole("button", { name: "New comment" }).click();
    },
    otherPage: true,
  },
  "a comment on a video of a draft": {
    component: "Video",
    path: "/acme/projects/demo-videos/revisions/2/videos/one/a",
    props: ofVideo(videoOfOpenDraft),
    title: "Comment on the draft",
    button: "Save",
    action: "/acme/actions/comment/write",
    open: fromPlayer,
    otherPage: true,
  },
  "an answer": { ...ON_COMMENT, title: "Answer this comment", button: "Answer", open: fromMenu("Answer") },
  "the close of a comment": {
    ...ON_COMMENT,
    title: "Close this comment",
    button: "Close comment",
    action: "/acme/actions/comment/change",
    open: fromMenu("Close"),
  },
  "a comment that opens again": {
    ...ON_COMMENT,
    path: `${TEXT_DRAFT}&commentsView=closed`,
    title: "Open this comment again",
    button: "Open again",
    action: "/acme/actions/comment/change",
    open: fromMenu("Open again"),
  },
};
/** The keys of the texts that the browser keeps. */
const textKeys = (page: Page): Promise<string[]> =>
  page.evaluate(() => Object.keys(localStorage).filter((key) => key.startsWith("aula-cloud.text/")));

for (const [name, dialogOf] of Object.entries(TEXT_DIALOGS))
  test(`the text of ${name} stays after a reload and after a refusal, and goes away when the server took it`, async ({
    page,
  }) => {
    const { component, path, props, title, button, action, open, otherPage } = dialogOf;
    let appUrl = "";
    await using media = await mediaServer(
      () => appUrl,
      () => true,
      NO_SOUND,
    );
    let refuses = true;
    const shown = props(media.url, false);
    await using server = await appServer(
      { version: "1.0.0", visits: [] },
      {
        [new URL(path, "http://app.test").pathname]: { component, props: shown },
        "/another": { component, props: props(media.url, true) },
        [action]: {
          component,
          props: (query) => ({ ...shown(query), ...(refuses ? { errors: { text: { code: "draftPublished" } } } : {}) }),
          url: path,
        },
      },
      () => true,
    );
    appUrl = server.url;
    const dialog = page.getByRole("dialog", { name: title });
    const box = dialog.getByRole("textbox");
    const has = async (text: string, at?: number | null | undefined): Promise<void> => {
      await open(page, at ?? 0);
      await expect(box).toHaveValue(text);
    };
    const escape = async (): Promise<void> => {
      await page.keyboard.press("Escape");
      await expect(dialog).toHaveCount(0);
    };
    const [one, two] = ["Say it slowly.", "Say it slowly, please."];
    await page.goto(new URL(path, server.url).href);
    await has("");
    await box.fill(one);
    await escape();
    await has(one);
    await page.reload();
    await settled(page);
    await expect(dialog).toHaveCount(0);
    // Another video, issue or comment has a text of its own.
    if (otherPage === true) await page.goto(new URL("/another", server.url).href);
    await has("", otherPage === true ? 0 : 1);
    await escape();
    if (otherPage === true) await page.goto(new URL(path, server.url).href);

    // The send of a text that the person did not change.
    await has(one);
    await dialog.getByRole("button", { name: button }).click();
    await expect(dialog).toContainText("The draft is published. Nobody writes on it.");
    await expect(box).toHaveValue(one);
    await escape();
    await has(one);
    await box.fill(two);
    refuses = false;
    await dialog.getByRole("button", { name: button }).click();
    await expect(dialog).toHaveCount(0);
    expect(await textKeys(page)).toEqual([]);
    await has("");
    // An empty box has no entry.
    await box.fill(one);
    expect(await textKeys(page)).toHaveLength(1);
    await box.fill("");
    expect(await textKeys(page)).toEqual([]);
  });

test("a text that the server did not take stays: the network fails, an error page, or the refusal of a new version", async ({
  page,
}) => {
  const { path, component, title, button, action, open } =
    TEXT_DIALOGS["an answer"] ?? firstOf(Object.values(TEXT_DIALOGS));
  const app: App = { version: "1.0.0", visits: [] };
  const draft: Shown = { component, props: () => fourComments };
  const pages: Record<string, Shown> = { [new URL(path, "http://app.test").pathname]: draft };
  await using server = await appServer(app, pages, () => true);
  const documents = countLoads(page, () => server.url);
  const dialog = page.getByRole("dialog", { name: title });
  const box = dialog.getByRole("textbox");
  const send = () => dialog.getByRole("button", { name: button }).click();
  await page.goto(new URL(path, server.url).href);
  await open(page, 0);
  await box.fill("Say it slowly.");

  await page.route(`**${action}`, (route) => route.abort());
  await send();
  await expect.poll(() => textKeys(page)).toHaveLength(1);
  await page.unroute(`**${action}`);

  await page.goto(new URL(path, server.url).href);
  await open(page, 0);
  await expect(box).toHaveValue("Say it slowly.");
  pages[action] = { component: "Error", props: () => errorNotFound, url: path, status: 404 };
  await send();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Error 404");
  expect(await textKeys(page)).toHaveLength(1);

  // The sign-in ended: the page of the sign-in loads.
  pages["/login"] = { component: "Welcome", props: () => welcome };
  pages[action] = { ...draft, sends: { status: 409, url: "/login?next=%2Facme" } };
  await page.goto(new URL(path, server.url).href);
  await open(page, 0);
  await expect(box).toHaveValue("Say it slowly.");
  await send();
  await expect(page).toHaveURL(new URL("/login?next=%2Facme", server.url).href);
  expect(await textKeys(page)).toHaveLength(1);

  // The first answer that the tab gets after a deploy: the page loads in full. The page of a refusal is the answer of
  // the action. After an action that the server ran, the browser asks for the page, and gets a 409 with its URL.
  const refusal = { ...fourComments, errors: { text: { code: "draftPublished" } } };
  for (const [version, result, text] of [
    ["1.0.1", { component, props: () => refusal, url: path, status: 200 }, "Say it slowly."],
    ["1.0.2", { ...draft, sends: { status: 303, url: path } }, ""],
  ] as const) {
    await page.goto(new URL(path, server.url).href);
    await open(page, 0);
    await expect(box).toHaveValue("Say it slowly.");
    const loads = documents();
    app.version = version;
    app.visits.splice(0);
    pages[action] = result;
    await send();
    await expect.poll(documents).toBe(loads + 1);
    expect(app.visits).toEqual(text === "" ? [action, path] : [action]);
    await expect(dialog).toHaveCount(0);
    await open(page, 0);
    await expect(box).toHaveValue(text);
  }
});

for (const name of ["a new issue", "a comment on a video of a draft"])
  test(`the text of ${name} stays when the video has a new localId`, async ({ page }) => {
    const { path, component, props, title, open } = TEXT_DIALOGS[name] ?? firstOf(Object.values(TEXT_DIALOGS));
    let appUrl = "";
    await using media = await mediaServer(
      () => appUrl,
      () => true,
      NO_SOUND,
    );
    const shown = props(media.url, false);
    await using server = await appServer(
      { version: "1.0.0", visits: [] },
      {
        [path]: { component, props: shown },
        "/new-id": { component, props: (query) => ({ ...shown(query), localId: "new-id" }) },
      },
      () => true,
    );
    appUrl = server.url;
    const box = page.getByRole("dialog", { name: title }).getByRole("textbox");
    await page.goto(new URL(path, server.url).href);
    await open(page, 0);
    await box.fill("Say it slowly.");
    await page.goto(new URL("/new-id", server.url).href);
    await open(page, 0);
    await expect(box).toHaveValue("Say it slowly.");
  });

test("the text of an open dialog stays when the page loads again with a new address of the project", async ({
  page,
}) => {
  const { path, component, title, button, action, open } =
    TEXT_DIALOGS["an answer"] ?? firstOf(Object.values(TEXT_DIALOGS));
  let address = fourComments.address;
  const props = () => ({ ...fourComments, address, head: { title: address, description: null } });
  await using server = await appServer(
    { version: "1.0.0", visits: [] },
    {
      [new URL(path, "http://app.test").pathname]: { component, props },
      [action]: { component, props, sends: { status: 303, url: path } },
    },
    () => true,
  );
  const dialog = page.getByRole("dialog", { name: title });
  const box = dialog.getByRole("textbox");
  await page.clock.install();
  await page.goto(new URL(path, server.url).href);
  await open(page, 0);
  await box.fill("Say it");
  const [old] = await textKeys(page);
  address = "new-address";
  await page.clock.runFor(10_000);
  await expect(page).toHaveTitle(address);
  await expect(box).toHaveValue("Say it");
  await box.press("End");
  await box.pressSequentially(" slowly.");
  await expect(box).toHaveValue("Say it slowly.");
  expect(await textKeys(page)).toEqual([old]);
  const sent = page.waitForRequest(`**${action}`);
  await dialog.getByRole("button", { name: button }).click();
  expect((await sent).postDataJSON()).toMatchObject({ address, text: "Say it slowly." });
  await expect(dialog).toHaveCount(0);
  expect(await textKeys(page)).toEqual([]);
});

test("a comment on a draft is about the revision of the page where its dialog opened, also after a new revision", async ({
  page,
}) => {
  const { path, component, title, button, action, open } =
    TEXT_DIALOGS["a comment on a draft"] ?? firstOf(Object.values(TEXT_DIALOGS));
  const comment = { ...firstOf(fourComments.comments), id: "c_1", open: true };
  const says = { revision: 4, kind: "gone" };
  let draft: object = { ...fourComments, comments: [], commentCommit: "a".repeat(40) };
  await using server = await appServer(
    { version: "1.0.0", visits: [] },
    {
      [new URL(path, "http://app.test").pathname]: { component, props: () => draft },
      [action]: { component, props: () => draft, sends: { status: 303, url: path } },
    },
    () => true,
  );
  const dialog = page.getByRole("dialog", { name: title });
  await page.clock.install();
  await page.goto(new URL(path, server.url).href);
  await open(page, 0);
  await dialog.getByRole("textbox").fill("Too fast.");
  draft = { ...draft, commentCommit: "b".repeat(40), head: { title: "A new revision", description: null } };
  await page.clock.runFor(10_000);
  await expect(page).toHaveTitle("A new revision");
  // The answer of the save has only the comments: revision 4 came, and the other data of the page is old.
  draft = { ...draft, comments: [{ ...comment, place: { ...comment.place, says } }] };
  const sent = page.waitForRequest(`**${action}`);
  await dialog.getByRole("button", { name: button }).click();
  expect((await sent).postDataJSON()).toMatchObject({ commit: "a".repeat(40), text: "Too fast." });
  await expect(dialog).toHaveCount(0);
  const comments = page.getByRole("region", { name: "Comments", exact: true });
  await expect(comments).toContainText("RemovedRevision 4");
  await page.getByRole("button", { name: /^More about the comment of / }).click();
  await page.getByRole("menuitem", { name: "Ask agent" }).click();
  await expect(page.getByRole("dialog")).toContainText(", which revision 4 does not say any more.");
});

test("Sign out while a text is on its way removes the text", async ({ page }) => {
  const { path, component, props, title, button, action, open } =
    TEXT_DIALOGS["a new issue"] ?? firstOf(Object.values(TEXT_DIALOGS));
  let appUrl = "";
  await using media = await mediaServer(
    () => appUrl,
    () => true,
    NO_SOUND,
  );
  await using server = await appServer(
    { version: "1.0.0", visits: [] },
    {
      [path]: { component, props: props(media.url, false) },
      "/actions/sign-out": { component: "People", props: () => people, url: "/acme/people" },
    },
    () => true,
  );
  appUrl = server.url;
  // The server gives no answer.
  await page.route(`**${action}`, () => {});
  const dialog = page.getByRole("dialog", { name: title });
  await page.goto(new URL(path, server.url).href);
  await open(page, 0);
  await dialog.getByRole("textbox").fill("Say it slowly.");
  const sent = page.waitForRequest(`**${action}`);
  await dialog.getByRole("button", { name: button }).click();
  await sent;
  await page.getByRole("button", { name: videoTypical.bar.user ?? "" }).click();
  const cancelled = page.waitForEvent("requestfailed", (request) => request.url().endsWith(action));
  await page.getByRole("menuitem", { name: "Sign out" }).click();
  await cancelled;
  await expect(page).toHaveURL(new URL("/acme/people", server.url).href);
  expect(await textKeys(page)).toEqual([]);
});

test("a text is only of the person who wrote it, Sign out removes it, and an old one goes away", async ({ page }) => {
  const { path, component, title, open } = TEXT_DIALOGS["an answer"] ?? firstOf(Object.values(TEXT_DIALOGS));
  let user = "ana@example.com";
  const { pathname } = new URL(path, "http://app.test");
  await using server = await appServer(
    { version: "1.0.0", visits: [] },
    {
      [pathname]: { component, props: () => ({ ...fourComments, bar: { ...fourComments.bar, user } }) },
      "/actions/sign-out": { component: "People", props: () => people, url: "/acme/people" },
    },
    () => true,
  );
  const box = page.getByRole("dialog", { name: title }).getByRole("textbox");
  const as = async (person: string, text: string): Promise<void> => {
    user = person;
    await page.goto(new URL(path, server.url).href);
    await open(page, 0);
    await expect(box).toHaveValue(text);
  };
  await as("ana@example.com", "");
  await box.fill("Say it slowly.");
  const { org, address, branch } = fourComments;
  const comments = fourComments.comments.filter((comment) => comment.open).map(({ id }) => id);
  const key = (person: string, comment: string | null | undefined): string =>
    `aula-cloud.text/${[person, org, address, "answer", branch, comment ?? ""].map(encodeURIComponent).join("/")}`;
  // The newest comment is the first of the list.
  const newest = comments.at(-1);
  expect(await textKeys(page)).toEqual([key("ana@example.com", newest)]);
  await as("ben@example.com", "");
  await box.fill("Say it fast.");
  await page.keyboard.press("Escape");
  await as("ana@example.com", "Say it slowly.");
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "ana@example.com" }).click();
  await page.getByRole("menuitem", { name: "Sign out" }).click();
  await expect(page).toHaveURL(new URL("/acme/people", server.url).href);
  expect(await textKeys(page)).toEqual([key("ben@example.com", newest)]);
  await as("ana@example.com", "");
  await as("ben@example.com", "Say it fast.");

  // The start of the app removes an entry of 31 days, and one that is not valid. Another key stays.
  const now = await page.evaluate(() => window.performance.timeOrigin);
  const text = "Say it slowly.";
  const entries = {
    [key("ben@example.com", "c_7")]: JSON.stringify({ text, changedAt: now - 31 * 86_400_000 }),
    [key("ben@example.com", "c_8")]: JSON.stringify({ text }),
    [key("ben@example.com", "c_9")]: "{",
    "aula-cloud.other": "{",
  };
  await page.evaluate((kept) => {
    for (const [name, value] of Object.entries(kept)) localStorage.setItem(name, value);
  }, entries);
  expect(await textKeys(page)).toHaveLength(4);
  await page.reload();
  await expect.poll(() => textKeys(page)).toEqual([key("ben@example.com", newest)]);
  expect(await page.evaluate(() => localStorage.getItem("aula-cloud.other"))).toBe("{");
});

const tabOf = (list: Locator, name: RegExp) => list.getByRole("tab", { name });

test("the pages of a draft have only the issues that it closes, and each has a way to its sentence", async ({
  page,
}) => {
  let appUrl = "";
  await using media = await mediaServer(
    () => appUrl,
    () => true,
    NO_SOUND,
  );
  const DRAFT = "/acme/projects/finance/drafts/a";
  const [closes, closesNone] = ["/closes", "/none"];
  const app: App = { version: "1.0.0", visits: [] };
  const ofDraft = plain(videoOfDraft(""));
  await using server = await appServer(
    app,
    {
      [DRAFT]: { component: "Branch", props: () => plain(happyDraft) },
      [closes]: { component: "Video", props: videoProps(media.url, ofDraft) },
      [closesNone]: { component: "Video", props: videoProps(media.url, { ...ofDraft, draftIssues: [] }) },
    },
    () => true,
  );
  appUrl = server.url;
  const at = (path: string): string => new URL(path, server.url).href;

  await page.goto(at(DRAFT));
  await page.getByRole("link", { name: "Publishing closes 2 issues.", exact: true }).click();
  await expect(page.getByRole("tab", { name: "Issues, 2" })).toHaveAttribute("aria-selected", "true");
  const tab = page.getByRole("region", { name: "Issues", exact: true });
  const rows = tab.getByRole("listitem");
  await expect(rows).toHaveCount(2);
  await expect(tab.getByRole("button", { name: /^More about/ })).toHaveCount(0);
  await expect(rows.last()).toContainText("Before: −Published");
  await expect(rows.last()).toContainText("Now: +Draft");
  await expect(rows.last().locator("mark").filter({ visible: true })).toHaveText([
    "the limit stays the same.",
    "no bank's limit rises.",
  ]);
  for (const [index, { says }] of happyDraft.issues.entries()) {
    if (says == null || says.kind === "gone") throw new Error("the draft does not have the sentence");
    const link = rows.nth(index).getByRole("link", { name: clockOf(says.seconds ?? Number.NaN) });
    await expect(link).toHaveAttribute("href", says.link);
  }

  await page.goto(at(closes));
  const player = page.frameLocator("main iframe").locator("html");
  await expect(page.frameLocator("main iframe").getByRole("alert")).toBeVisible();
  await player.evaluate((html) => {
    window.addEventListener("message", ({ data }) => {
      html.dataset["last"] = JSON.stringify(data);
    });
  });
  const below = page.getByRole("region", { name: "Issues that the draft closes", exact: true });
  const times = below.getByRole("button", { name: /^Go to / });
  await expect(below.getByRole("searchbox")).toHaveCount(0);
  await expect(below.getByRole("tab")).toHaveCount(0);
  // The times are in the order of the video.
  await expect(times).toHaveCount(2);
  await times.last().click();
  await expect(player).toHaveAttribute("data-last", /"aula-go".*"number":4/);

  await page.goto(at(closesNone));
  await expect(page.getByRole("region", { name: "Comments on the draft", exact: true })).toBeVisible();
  await expect(below).toHaveCount(0);
});

test("the list below a video changes with no load of the video, also with Back", async ({ page }) => {
  const app: App = { version: "1.0.0", visits: [] };
  let appUrl = "";
  await using media = await mediaServer(
    () => appUrl,
    () => true,
    NO_SOUND,
  );
  const draft = `/acme/projects/demo-videos/revisions/2/videos/${VIDEO}/feature/add-docs`;
  /** The number of the closed issues. */
  let count = 2;
  const published = videoProps(media.url, videoIssues);
  await using server = await appServer(
    app,
    {
      [VIDEO_PAGE]: {
        component: "Video",
        props: (query) => ({ ...published(query), closed: { ...closedFor(query), count } }),
      },
      [draft]: {
        component: "Video",
        props: videoProps(media.url, { ...videoOfOpenDraft, comments: draftInReview.comments }),
      },
      "/": { component: "Orgs", props: () => orgs },
    },
    () => true,
  );
  appUrl = server.url;
  const players = countLoads(page, () => media.url);
  const player = page.frameLocator("main iframe");
  const issues = page.getByRole("region", { name: "Issues", exact: true });
  const comments = page.getByRole("region", { name: "Comments on the draft", exact: true });
  let loads = 0;
  /** A video that loaded: marks its document. */
  const loaded = async (): Promise<void> => {
    await expect(player.getByRole("alert")).toBeVisible();
    loads += 1;
    await player.locator("html").evaluate((html) => {
      html.dataset["mark"] = "loaded";
    });
  };
  /** The page has the query, and the video did not load again. */
  const has = async (query: object): Promise<void> => {
    await expect.poll(() => Object.fromEntries(new URL(page.url()).searchParams)).toEqual(query);
    await settled(page);
    await expect(player.locator("html")).toHaveAttribute("data-mark", "loaded");
    expect(players()).toBe(loads);
  };
  await page.goto(new URL(`${VIDEO_PAGE}?at=a-quiet-arrival.1&q=a`, server.url).href);
  await loaded();
  // Only the place of the link goes away.
  await has({ q: "a" });
  await tabOf(issues, /^Closed/).click();
  await has({ q: "a", view: "closed" });
  await issues.getByRole("button", { name: "Next page" }).click();
  await has({ q: "a", view: "closed", cursor: "2" });
  await expect(issues).toContainText("cursor=2");
  // A step of Back shows its list. The closed issues are those of the server now, not those of the history.
  count = 3;
  await page.goBack();
  await has({ q: "a", view: "closed" });
  await expect(issues).toContainText("view=closed");
  await expect(issues).not.toContainText("cursor=2");
  await expect(tabOf(issues, /^Closed/)).toHaveText("Closed3");
  await page.goBack();
  await has({ q: "a" });
  await expect(tabOf(issues, /^Open/)).toHaveAttribute("aria-selected", "true");
  await page.goForward();
  await has({ q: "a", view: "closed" });
  await expect(tabOf(issues, /^Closed/)).toHaveAttribute("aria-selected", "true");

  // Back from another page is a visit, and the video loads one time. The steps before it keep that video.
  await page.getByRole("banner").getByRole("link", { name: "Home" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Your organizations" })).toBeVisible();
  await page.goBack();
  await loaded();
  await has({ q: "a", view: "closed" });
  await page.goBack();
  await has({ q: "a" });

  // The comments on a draft have names of their own, and the browser has them all.
  await page.goto(new URL(`${draft}?at=a-quiet-arrival.1&commentsQ=a`, server.url).href);
  await loaded();
  await has({ commentsQ: "a" });
  await tabOf(comments, /^Closed/).click();
  await comments.getByRole("searchbox", { name: "Search comments" }).fill("ana");
  await has({ commentsQ: "ana", commentsView: "closed" });
  await page.goBack();
  await has({ commentsQ: "a" });
  await expect(tabOf(comments, /^Open/)).toHaveAttribute("aria-selected", "true");
});

test("after an update of the server, Back and Forward show the page of the address bar", async ({ page }) => {
  const app: App = { version: "1.0.0", visits: [] };
  const HOME = "/";
  await using server = await appServer(
    app,
    {
      [VIDEO_PAGE]: { component: "Video", props: () => withNoPlayer(videoIssues) },
      [HOME]: { component: "Orgs", props: () => orgs },
    },
    () => true,
  );
  const list = page.getByRole("heading", { level: 1, name: "Your organizations" });
  const issues = page.getByRole("region", { name: "Issues", exact: true });
  await page.goto(new URL(VIDEO_PAGE, server.url).href);
  await page.getByRole("banner").getByRole("link", { name: "Home" }).click();
  await expect(list).toBeVisible();
  await page.goBack();
  await expect(issues).toBeVisible();
  app.version = "1.0.1";
  await page.reload();
  await expect(issues).toBeVisible();
  for (let turn = 0; turn < 2; turn++) {
    await page.goForward();
    await expect(list).toBeVisible();
    await expect(page).toHaveURL(new URL(HOME, server.url).href);
    await page.goBack();
    await expect(issues).toBeVisible();
    await expect(page).toHaveURL(new URL(VIDEO_PAGE, server.url).href);
  }
});

test("a reload in the background does not put the first page of the runs or the downloads under the URL of the second one", async ({
  page,
}) => {
  const [RUNS, DOWNLOADS] = ["/acme/runs", "/acme/projects/demo-videos/downloads"];
  const download = firstOf(downloadsPlain.downloads.items);
  // The second page has nothing that waits: it asks for no reload, which would correct its rows.
  const pages: Record<string, Shown> = {
    [RUNS]: {
      component: "Runs",
      props: (query) => ({
        ...allRuns,
        runs: runsFor(query),
        queue: { running: 1, runs: query.has("cursor") ? [] : [{ kind: "shown", run: RUNNING.run }] },
      }),
    },
    [DOWNLOADS]: {
      component: "Downloads",
      props: (query) => {
        const waits = { kind: "run", state: "queued", place: 1 };
        const state = query.has("cursor") ? { kind: "expired" } : waits;
        return { ...downloadsPlain, downloads: pageFor(query, (title) => ({ ...download, title, state })) };
      },
    },
  };
  await using server = await appServer({ version: "1.0.0", visits: [] }, pages, () => true, noLog);
  const main = page.getByRole("main");
  for (const path of Object.keys(pages)) {
    const first = new URL(path, server.url).href;
    await page.goto(first);
    const held = Promise.withResolvers<null>();
    await page.route(first, async (route) => {
      await held.promise;
      await route.continue();
    });
    const cancelled = page.waitForEvent("requestfailed", (request) => request.url() === first);
    await page.waitForRequest(first);
    await page.getByRole("button", { name: "Next page" }).click();
    await expect(main).toContainText("the item of cursor=2");
    await cancelled;
    held.resolve(null);
    await expect(page).toHaveURL(`${first}?cursor=2`);
    await expect(main).toContainText("the item of cursor=2");
    await page.unroute(first);
  }
});

test("the web app ignores the message of a player from another window and from another origin", async ({ page }) => {
  const app: App = { version: "1.0.0", visits: [] };
  let appUrl = "";
  await using media = await mediaServer(
    () => appUrl,
    () => true,
    ALL_SOUNDS,
  );
  const props = (): VideoProps => inPlayer(media.url, videoTypical, "");
  await using server = await appServer(app, { [VIDEO_PAGE]: { component: "Video", props } }, () => true);
  appUrl = server.url;
  await page.addInitScript(() => {
    window.addEventListener("message", (event) => {
      if (event.data === "sent") document.documentElement.dataset["sent"] = event.origin;
    });
  });
  await page.goto(new URL(VIDEO_PAGE, server.url).href);
  await expect(page.locator("main iframe")).toBeVisible();
  const root = page.locator("html");
  // Another window, on the origin of the web app.
  await page.evaluate(() => {
    const other = document.createElement("iframe");
    other.src = "/other";
    document.body.append(other);
  });
  await expect(root).toHaveAttribute("data-sent", new URL(server.url).origin);
  // The window of the player, on another origin than the videos.
  await page.evaluate(() => {
    delete document.documentElement.dataset["sent"];
    const frame = document.querySelector<HTMLIFrameElement>("main iframe");
    if (frame?.contentWindow != null) frame.contentWindow.location.href = "/other";
  });
  await expect(root).toHaveAttribute("data-sent", new URL(server.url).origin);
  expect(app.visits).toEqual([]);
});

for (const again of [false, true]) {
  test(`the card: a missing file makes the player again, ${again ? "and a second one shows the error" : "one time"}`, async ({
    page,
  }) => {
    let asked = 0;
    await using media = await mediaServer(
      () => "http://127.0.0.1/",
      (path) => path !== `/${playerChunk("paint-worker")}` || (++asked > 1 && !again),
      ALL_SOUNDS,
    );
    const { card, watches } = await openChat(page, media.url, () => watched(media.url));
    await expect.poll(watches).toBe(2);
    await expect.poll(() => asked).toBe(2);
    if (again) {
      await expect(card.getByText("A file of the video did not load. Open the full player.")).toBeVisible();
      await expect(card.locator("iframe")).toHaveCount(0);
    } else {
      await expect(card.locator("iframe")).toHaveCount(1);
      await expect(card.getByText("A file of the video did not load.")).toHaveCount(0);
    }
    await expect(card.getByRole("link", { name: "Full player" })).toBeVisible();
    expect(watches()).toBe(2);
  });
}

test("the card: while the chat asks the person, it says so; a refused call shows why, and the link", async ({
  page,
}) => {
  const { promise, reject } = Promise.withResolvers<never>();
  const { card } = await openChat(page, "http://127.0.0.1/", () => promise);
  await expect(
    card.getByText("If the chat asks you, allow the card to load it, or open the full player."),
  ).toBeVisible();
  reject(new Error("The person refused the tool"));
  await expect(card.getByText("The card did not get the video. Open the full player.")).toBeVisible();
  await expect(card.getByText("The person refused the tool")).toBeVisible();
  await expect(card.getByRole("link", { name: "Full player" })).toBeVisible();
});

test("the card: while the build runs, it asks only when the person can see the page, and it stops after a refusal", async ({
  page,
}) => {
  test.setTimeout(60_000);
  await page.clock.install();
  let refuses = false;
  const { card, watches } = await openChat(page, "http://127.0.0.1/", async () => {
    if (refuses) throw new Error("The person refused the tool");
    return { state: "loading" };
  });
  const hide = (hidden: boolean) =>
    card.locator("html").evaluate((html, value) => {
      Object.defineProperty(html.ownerDocument, "hidden", { value, configurable: true });
      if (!value) html.ownerDocument.dispatchEvent(new Event("visibilitychange"));
    }, hidden);
  await expect(card.getByText("The video is being prepared. It shows here when it is ready.")).toBeVisible();
  await expect.poll(watches).toBe(1);
  await hide(true);
  await page.clock.runFor(20_000);
  expect(watches()).toBe(1);
  await hide(false);
  await expect.poll(watches).toBe(2);
  refuses = true;
  // The answer comes to the card before its next timer starts.
  await expect
    .poll(async () => {
      await page.clock.runFor(5000);
      return card.getByText("The person refused the tool").isVisible();
    })
    .toBe(true);
  const asked = watches();
  await page.clock.runFor(20_000);
  expect(watches()).toBe(asked);
});

test("the card: a video plays its saved scenes and sounds, and its player asks for no other file", async ({ page }) => {
  const asked: string[] = [];
  let sounds = 0;
  await using media = await mediaServer(
    () => "http://127.0.0.1/",
    (path) => {
      asked.push(path);
      return true;
    },
    {
      head: 0,
      rest: () => {
        sounds += 1;
        return Promise.resolve();
      },
    },
  );
  const { card } = await openChat(page, media.url, () => watched(media.url));
  const player = card.frameLocator("iframe");
  const main = player.locator("main");
  await expect(main).toHaveAttribute("data-working", "false", { timeout: 60_000 });
  await press(main.locator(".play"), player);
  await expect(main.locator(".caption-text")).toHaveText(/\S/u, { timeout: 60_000 });
  expect(sounds).toBeGreaterThan(0);
  const files = ["aula-npm/assets/controls.js", "aula-npm/assets/lite.js", "aula-npm/lite.html"];
  // React comes after the first picture. The card has the start of the player: it reads no data and no list.
  await expect.poll(() => withNoHash(asked)).toEqual([...PREBUILT_PLAYER, ...files].toSorted());
});

/** Opens Info of `player`. */
async function openInfo(player: FrameLocator): Promise<Locator> {
  await press(player.locator("main .settings-button"), player);
  for (const item of ["advanced", "info"]) await player.locator(`#settings-menu [data-item=${item}]`).click();
  const info = player.getByRole("dialog", { name: "Info" });
  await expect(info).toBeVisible();
  return info;
}

/** Opens Info of `player` and gives its text, then closes it. */
async function infoOf(player: FrameLocator): Promise<string> {
  const info = await openInfo(player);
  const text = (await info.getByRole("term").or(info.getByRole("definition")).allTextContents()).join(" ");
  await info.getByRole("button", { name: "Close" }).click();
  await expect(info).toBeHidden();
  return text;
}

/** `player` with a second voice, which has the sounds of the first one. */
const withMaeve = (player: PlayerVideo): PlayerVideo => ({
  ...player,
  voices: [
    ...player.voices,
    {
      id: "acme/maeve",
      name: "Maeve",
      locale: "en-US",
      gender: "female",
      description: "A clear voice.",
      version: "2",
      provider: "acme-server",
    },
  ],
  times: { ...player.times, "acme/maeve": player.times[PREBUILT] ?? "" },
});

test("Info has the facts of the selected voice in a card and on the page of a video, before and after the first play and a change of the narrator", async ({
  page,
}) => {
  let appUrl = "http://127.0.0.1/";
  await using media = await mediaServer(
    () => appUrl,
    () => true,
    ALL_SOUNDS,
    (start) => ({ ...start, player: withMaeve(start.player) }),
  );
  const start = videoStart(media.url, VIDEO);
  const { card } = await openChat(page, media.url, () => ({
    ...watched(media.url),
    start: { ...start, player: withMaeve(start.player) },
  }));
  const lite = card.frameLocator("iframe");
  await expect(lite.locator("main")).toHaveAttribute("data-working", "false", { timeout: 60_000 });
  const facts = await infoOf(lite);
  const george = "Narrator George Voice aula/george Voice version 0.0.26-george Provider aula Language en-GB";
  const ofPage = facts.replace(george, "");
  expect(facts).toBe(`${george}${ofPage}`);
  expect(ofPage).toMatch(/^ aula \d+\.\d+\.\d+ Commit [\da-f]{9}$/);
  await using server = await appServer(
    { version: "1.0.0", visits: [] },
    { [VIDEO_PAGE]: { component: "Video", props: videoProps(media.url, videoTypical) } },
    () => true,
  );
  appUrl = server.url;
  await page.goto(new URL(VIDEO_PAGE, server.url).href);
  const player = page.frameLocator("iframe");
  const main = player.locator("main");
  await expect(main).toHaveAttribute("data-working", "false", { timeout: 60_000 });
  expect(await infoOf(player)).toBe(facts);
  await press(main.locator(".play"), player);
  await expect(main).toHaveAttribute("data-playback", "playing", { timeout: 60_000 });
  expect(await infoOf(player)).toBe(facts);
  await press(main.locator(".settings-button"), player);
  await player.locator("#settings-menu [data-item=narrator]").click();
  await player.locator('[data-voice="acme/maeve"]').click();
  await expectNarrator(page, "Maeve", player);
  const maeve = "Narrator Maeve Voice acme/maeve Voice version 2 Provider acme-server Language en-US";
  expect(await infoOf(player)).toBe(`${maeve}${ofPage}`);
  await test.step("a dialog of the page that opens while Info closes keeps the focus, and Escape closes it", async () => {
    const info = player.locator(".build-facts");
    await expect(info).toHaveCount(0);
    const dialog = await openInfo(player);
    // The dialog gives the focus back at the end of its transition: Download opens before that.
    const endClose = await holdClose(player.locator("[role=dialog]").filter({ has: player.locator(".build-facts") }));
    await dialog.getByRole("button", { name: "Close" }).click();
    await page.getByRole("button", { name: "Download video" }).click();
    const download = page.getByRole("dialog", { name: "Download video" });
    await expect(download).toBeVisible();
    await expect(info).toHaveCount(1);
    await endClose();
    await expect(info).toHaveCount(0);
    await page.keyboard.press("Escape");
    await expect(download).toBeHidden();
  });
});

test("the button Download of a video opens the dialog of its menu, and the prompt has the commit only when the video is not the published one", async ({
  page,
}) => {
  const pages = { [VIDEO_PAGE]: videoTypical, "/draft": videoOfOpenDraft };
  await using server = await appServer(
    { version: "1.0.0", visits: [] },
    Object.fromEntries(
      Object.entries(pages).map(([path, props]) => [path, { component: "Video", props: () => props }]),
    ),
    () => true,
  );
  const button = page.getByRole("button", { name: "Download video" });
  for (const [path, { title, commit }] of Object.entries({ [VIDEO_PAGE]: videoTypical, "/draft": videoOfOpenDraft })) {
    const { href } = new URL(path, server.url);
    await page.goto(href);
    await expect(button).toHaveText("Download");
    await button.click();
    const dialog = page.getByRole("dialog", { name: "Download video" });
    const at = path === "/draft" ? ` at the commit ${commit}` : "";
    await expect(dialog).toContainText(`make the MP4 file of the video “${title}”${at}. Choose where to make it:`);
    await expect(dialog.getByRole("row")).toHaveCount(4);
    expect(page.url()).toBe(href);
  }
});

test("the full player plays the saved scenes and sounds, and asks for no other file", async ({ page }) => {
  const asked: string[] = [];
  let appUrl = "";
  await using media = await mediaServer(
    () => appUrl,
    (path) => {
      asked.push(path);
      return true;
    },
    ALL_SOUNDS,
  );
  await using server = await appServer(
    { version: "1.0.0", visits: [] },
    { [VIDEO_PAGE]: { component: "Video", props: videoProps(media.url, videoTypical) } },
    () => true,
  );
  appUrl = server.url;
  await page.goto(new URL(VIDEO_PAGE, server.url).href);
  const player = page.frameLocator("iframe");
  const main = player.locator("main");
  await expect(main).toHaveAttribute("data-working", "false", { timeout: 60_000 });
  await press(main.locator(".play"), player);
  await expect(main).toHaveAttribute("data-playback", "playing", { timeout: 60_000 });
  await expect(player.getByRole("alert")).toBeHidden();
  // React comes after the first picture.
  await expect.poll(() => withNoHash(asked)).toEqual([...PREBUILT_PLAYER, ...FULL_PLAYER, `${VIDEO}/`].toSorted());
});

test("the card: another window cannot ask for the player, and a player cannot speak for the host", async ({ page }) => {
  await using media = await mediaServer(
    () => "http://127.0.0.1/",
    () => true,
    ALL_SOUNDS,
  );
  const { card, watches } = await openChat(page, media.url, () => watched(media.url));
  await expect(card.locator("iframe")).toHaveCount(1);
  await card.locator("html").evaluate((html, message) => {
    window.addEventListener("message", (event) => {
      if (event.data === "sent") html.dataset["sent"] = "true";
    });
    const other = document.createElement("iframe");
    other.id = "other";
    other.srcdoc = `<script>parent.postMessage(${JSON.stringify(message)}, "*"); parent.postMessage("sent", "*")</script>`;
    document.body.append(other);
  }, FILE_MISSING);
  await expect(card.locator("html")).toHaveAttribute("data-sent", "true");
  expect(watches()).toBe(1);
  await card.locator("html").evaluate((html) => {
    delete html.dataset["sent"];
  });
  await card
    .frameLocator("article iframe")
    .locator("html")
    .evaluate(() => {
      const params = { isError: true, content: [{ type: "text", text: "not the host" }] };
      parent.postMessage({ jsonrpc: "2.0", method: "ui/notifications/tool-result", params }, "*");
      parent.postMessage("sent", "*");
    });
  await expect(card.locator("html")).toHaveAttribute("data-sent", "true");
  await expect(card.getByText("not the host")).toHaveCount(0);
  await expect(card.locator("article iframe")).toHaveCount(1);
});

/** The paragraph of the video in the card. */
const LATE: VideoParagraph = {
  chapter: "one",
  chapterNumber: 1,
  title: "One",
  number: 1,
  starts: { "aula/george": 3 },
  text: "It is late.",
};

test("the card: the picture of the video shows before the scripts of the player, and goes when the player draws", async ({
  page,
}) => {
  const scripts = Promise.withResolvers<undefined>();
  await page.route(/\/assets\/.*\.js$/, async (route) => {
    await scripts.promise;
    await route.continue();
  });
  await using media = await mediaServer(
    () => "http://127.0.0.1/",
    () => true,
    ALL_SOUNDS,
  );
  const { card } = await openChat(page, media.url, () => watched(media.url));
  const player = card.frameLocator("article iframe");
  const still = player.locator(".splash-still img");
  await expect(still).toBeVisible();
  await expect.poll(() => still.evaluate((image: HTMLImageElement) => image.naturalWidth)).toBeGreaterThan(0);
  await expect(player.locator("main")).toHaveCount(0);
  scripts.resolve(undefined);
  await expect(player.locator("#splash")).toHaveCount(0, { timeout: 60_000 });
  await expect(player.locator(".stage > canvas.frame")).toBeVisible();
});

test("the card: with no picture, the player starts as with one", async ({ page }) => {
  await using media = await mediaServer(
    () => "http://127.0.0.1/",
    (path) => !path.endsWith(".png"),
    ALL_SOUNDS,
  );
  const { card } = await openChat(page, media.url, () => watched(media.url));
  const player = card.frameLocator("article iframe");
  await expect(player.locator("#splash")).toHaveCount(0, { timeout: 60_000 });
  await expect(player.locator(".center-play")).toBeVisible();
});

for (const [what, shown] of Object.entries({ "a published video": publishedCard, "an open draft": draftCard }))
  test(`the card of ${what}: its one button and the aula button of the player open the page of the video`, async ({
    page,
  }) => {
    await using media = await mediaServer(
      () => "http://127.0.0.1/",
      () => true,
      ALL_SOUNDS,
    );
    const { card, log } = await openChat(page, media.url, () => watched(media.url), null, shown);
    await card.getByRole("article").getByRole("link").click();
    await expect.poll(() => log.opened).toEqual([shown.link]);
    await expect(card.getByRole("article").getByRole("link")).toHaveText("Full player");
    const player = card.frameLocator("article iframe");
    await expect(player.locator("main")).toHaveAttribute("data-working", "false", { timeout: 60_000 });
    await player.locator(".player").hover();
    await player.getByRole("button", { name: "Open the full video" }).click();
    await expect.poll(() => log.opened).toEqual([shown.link, shown.link]);
  });

test("the card: Cancel works while the chat does not answer, and a late answer does nothing to a new text", async ({
  page,
}) => {
  await using media = await mediaServer(
    () => "http://127.0.0.1/",
    () => true,
    ALL_SOUNDS,
  );
  const late = () => ({ ...watched(media.url), paragraphs: [LATE] });
  const { card, takeMessage, setTheme } = await openChat(page, media.url, late, true);
  const text = card.getByRole("textbox", { name: "What must change?" });
  const writes = async () => {
    await card
      .frameLocator("article iframe")
      .locator("html")
      .evaluate(() => {
        parent.postMessage({ type: "aula-narrator", narrator: "aula/george" }, "*");
        parent.postMessage({ type: "aula-write", at: { chapterNumber: 1, number: 1 } }, "*");
      });
    await expect(card.getByRole("button", { name: "0:03, show the sentence" })).toBeVisible();
  };
  await writes();
  await text.fill("The first text.");
  await card.getByRole("button", { name: "Send to the chat" }).click();
  await expect(card.getByRole("button", { name: "Send to the chat" })).toBeDisabled();
  await card.getByRole("button", { name: "Cancel" }).click();
  await expect(card.getByRole("link", { name: "Full player" })).toBeVisible();
  await expect(text).toHaveCount(0);

  await writes();
  await text.fill("The second text.");
  await takeMessage();
  // The card has the answer when its scheme is light.
  await setTheme("light");
  await expect(card.locator("main")).toHaveCSS("color-scheme", "light");
  await expect(text).toHaveValue("The second text.");
  await expect(card.getByRole("button", { name: "Send to the chat" })).toBeEnabled();
});

test("the card: the text box is as high as the row, shows the sentence on a press, and says that the chat has the text", async ({
  page,
}) => {
  await using media = await mediaServer(
    () => "http://127.0.0.1/",
    () => true,
    ALL_SOUNDS,
  );
  const late = () => ({ ...watched(media.url), paragraphs: [LATE] });
  const { card, takeMessage } = await openChat(page, media.url, late, true);
  await expect(card.locator("article iframe")).toHaveCount(1);
  const height = () => card.getByRole("article").evaluate((article) => article.getBoundingClientRect().height);
  const closed = await height();
  await card
    .frameLocator("article iframe")
    .locator("html")
    .evaluate(() => {
      parent.postMessage({ type: "aula-narrator", narrator: "aula/george" }, "*");
      parent.postMessage({ type: "aula-write", at: { chapterNumber: 1, number: 1 } }, "*");
    });
  const text = card.getByRole("textbox", { name: "What must change?" });
  await expect(text).toBeFocused();
  expect(await height()).toBe(closed);
  await expect(card.getByText("“It is late.”")).toBeHidden();
  await card.getByRole("button", { name: "0:03, show the sentence" }).click();
  await expect(card.getByText("“It is late.”")).toBeVisible();

  await text.fill("Say it sooner.");
  await card.getByRole("button", { name: "Send to the chat" }).click();
  await expect(text).toHaveJSProperty("readOnly", true);
  await takeMessage();
  await expect(card.getByRole("status")).toHaveText("Sent to the chat");
  await expect(card.locator("article iframe")).toBeFocused();
  expect(await height()).toBe(closed);
  // The title comes back.
  await expect(card.getByRole("heading")).toBeVisible();
  await expect(card.getByText("Sent to the chat")).toHaveCount(0);
});

test("the card: an answer of watch that it cannot read shows an error and the link", async ({ page }) => {
  await using media = await mediaServer(
    () => "http://127.0.0.1/",
    () => true,
    NO_SOUND,
  );
  const { card, watches } = await openChat(page, media.url, () => ({ state: "ready", video: "a new shape" }));
  await expect(card.getByText("This card cannot read the answer of aula-cloud. Open the full player.")).toBeVisible();
  await expect(card.getByRole("link", { name: "Full player" })).toBeVisible();
  expect(watches()).toBe(1);
});
