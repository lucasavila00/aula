import { expect, type Locator } from "@playwright/test";

import type { BranchesProps, CommitsProps, HistoryProps, RunRow, RunsProps } from "aula-cloud-client/contract";
import { type App, appServer } from "../app-server.ts";
import { test } from "../test.ts";

// The rows that open a page in the web app of aula-cloud. A browser decides what the link of a row covers, and what a middle
// click does, so the runs and the versions are in each one. The other rows have the same component.

/** The name is not a literal of the import: TypeScript does not check the React files of the Storybook with the options of this package. */
const storybook = (file: string) => import(import.meta.resolve(`aula-storybook/${file}`));
const {
  branchesTypicalWriter,
  commitsFrom,
  historyCodeMode,
}: {
  branchesTypicalWriter: BranchesProps;
  commitsFrom: (start: number) => CommitsProps;
  historyCodeMode: HistoryProps;
} = await storybook("cloud/fixtures");

const PROJECT = "/acme/projects/demo-videos";
const RUN: RunRow = {
  org: "acme",
  run: 456,
  address: "demo-videos",
  projectName: "Demo videos",
  makes: { kind: "build", subject: "Add the docs page" },
  id: 122,
  href: `${PROJECT}/commits/feature/add-docs/3f1c9a7e5b2d4860c8e1f7a39b5d2c4e6f80a1b3`,
  branch: "feature/add-docs",
  state: "queued",
  place: 1,
  percent: null,
  step: null,
  why: null,
  createdAt: "2026-12-22T16:59:00.000Z",
  warningCount: 0,
  person: "ana@acme.test",
  platform: "mcp",
  milliseconds: 60_000,
};
const runs: RunsProps = {
  bar: historyCodeMode.bar,
  head: historyCodeMode.head,
  org: "acme",
  orgName: "Acme",
  openItems: { drafts: 0, issues: 0 },
  queue: { running: 0, runs: [{ kind: "shown", run: RUN }] },
  runs: { items: [], previousCursor: null, nextCursor: null },
};
const draft = branchesTypicalWriter.branches[0];
const commit = commitsFrom(0).commits.items[0];
const version = historyCodeMode.versions[0];
if (draft == null || commit == null || version == null) throw new Error("no row");

/** Each list: its page, the page that its first row opens, and another link of the row. */
const LISTS: Record<string, { component: string; props: object; opens: string; other?: string | null | undefined }> = {
  Drafts: {
    component: "Branches",
    props: branchesTypicalWriter,
    opens: `/acme/projects/${draft.address}/drafts/${draft.branch}`,
  },
  Commits: { component: "Commits", props: commitsFrom(0), opens: `${PROJECT}/commits/main/${commit.hash}` },
  Runs: { component: "Runs", props: runs, opens: `${PROJECT}/runs/456`, other: `${PROJECT}/drafts/feature/add-docs` },
  History: {
    component: "History",
    props: historyCodeMode,
    opens: `${PROJECT}/history/${String(version.number)}`,
    other: `${PROJECT}/commits/main/${version.commit}`,
  },
};

/** An empty place of `row`: its corner at the bottom left, inside its space. */
const emptyPlace = async (row: Locator) => ({ x: 4, y: ((await row.boundingBox())?.height ?? 0) - 4 });

for (const [name, { component, props, opens, other }] of Object.entries(LISTS)) {
  // A row of a table and an item of a list, each with a second link. The others have the same component.
  const tag = name === "Runs" || name === "History" ? [] : "@chromium";
  test(`a row of ${name} is a link at each of its places`, { tag }, async ({ page, context }) => {
    const app: App = { version: "1.0.0", visits: [] };
    const target = { component: "History", props: () => historyCodeMode };
    await using server = await appServer(
      app,
      {
        "/acme/list": { component, props: () => props },
        [new URL(opens, "http://x").pathname]: target,
        ...(other == null ? {} : { [other]: target }),
      },
      () => true,
    );
    const at = (path: string): string => new URL(path, server.url).href;
    await page.goto(at("/acme/list"));
    const row = page
      .getByRole("main")
      .locator("tr, li")
      .filter({ has: page.locator(`a[href="${opens}"]`) })
      .first();
    // The keyboard stops one time at the link of the row.
    const link = row.locator(`a[href="${opens}"]`);
    await expect(link).toHaveCount(1);

    // The focus ring is around the row: it is on the part of the link that covers the row.
    await link.focus();
    const [box, ring] = [
      await row.boundingBox(),
      await link.evaluate((element) => {
        const { width, height, position } = getComputedStyle(element, "::after");
        return { width: Number.parseFloat(width), height: Number.parseFloat(height), position };
      }),
    ];
    expect(ring.position).toBe("absolute");
    // The border of an item of a list is outside its link.
    expect(Math.abs(ring.width - (box?.width ?? 0))).toBeLessThan(2);
    expect(Math.abs(ring.height - (box?.height ?? 0))).toBeLessThan(2);

    const tab = context.waitForEvent("page");
    await row.click({ button: "middle", position: await emptyPlace(row) });
    const opened = await tab;
    await expect(opened).toHaveURL(at(opens));
    await opened.close();
    await expect(page).toHaveURL(at("/acme/list"));
    // The list of Runs loads itself again every 2 seconds while a run waits, so its own visits can be here too.
    expect(app.visits).not.toContain(opens);

    if (other != null) {
      await row.locator(`a[href="${other}"]`).filter({ visible: true }).click();
      await expect(page).toHaveURL(at(other));
      await page.goBack();
    }
    if (name === "Runs") {
      await row.getByRole("button", { name: /^More about/ }).click();
      await expect(page.getByRole("menu")).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(page.getByRole("menu")).toHaveCount(0);
      await expect(page).toHaveURL(at("/acme/list"));
    }
    // An Inertia visit: the document does not load again.
    await row.click({ position: await emptyPlace(row) });
    await expect(page).toHaveURL(at(opens));
    expect(app.visits).toContain(opens);
  });
}
