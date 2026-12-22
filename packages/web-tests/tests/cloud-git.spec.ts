import { mkdtempDisposable, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { expect } from "@playwright/test";

import {
  APP,
  git,
  gitOk,
  gitShellOk,
  installImage,
  ISSUER,
  LOW_LIMITS,
  remoteGit,
  signIn,
  test,
  tool,
  webSession,
} from "../cloud-setup.ts";

// The git remote of the Docker image of aula-cloud (crates/aula-cloud-server), with the tools of MCP, and
// the actions of the web app that need no build: what cloud.spec.ts checks on the Worker after the steps
// that this server can do. When LAST_STEP is after the
// pushes of cloud.spec.ts, that spec checks it on the two servers: delete this file.

/** The line of `list` with the page of a draft. */
const draftPage = (branch: string) => `    draft page: ${APP}/projects/finance/drafts/${branch}`;

test("a person makes a repository with the tool remote, and pushes drafts to it", async ({ context, cloud }) => {
  test.setTimeout(120_000);
  await using temp = await mkdtempDisposable(join(tmpdir(), "aula-cloud-git-"));
  const limits = { ...LOW_LIMITS, tokensPerPersonPerHour: 20, toolCallsPerPersonPerHour: 1000 };
  await using installed = await installImage(temp.path, ISSUER, limits, null);
  await cloud.issuer;
  const work = join(temp.path, "finance");
  const header = `http.${APP}/git/.extraHeader`;
  let bearer = "";
  const list = async () => (await tool(bearer, "list", {})).text;
  /** `list` with no state of the builds. */
  const drafts = async () =>
    (await list())
      .split("\n")
      .filter((line) => !line.startsWith("    ") || line.startsWith("    draft page"))
      .map((line) => line.replace(/( @[0-9a-f]{40}): .*/, "$1"))
      .join("\n");
  const commit = async (file: string, message: string) => {
    await writeFile(join(work, file), message);
    gitOk(work, "add", ".");
    gitOk(work, "commit", "-m", message);
    return gitOk(work, "rev-parse", "HEAD");
  };
  let first = "";
  let second = "";
  {
    await using _stopped = await installed.start();
    bearer = (await signIn(context)).access;
    expect(await list()).toContain("no repository yet");
    expect((await tool(bearer, "remote", { repository: "../finance" })).refused).toBe(true);
    expect((await tool(bearer, "remote", { repository: "finance", name: " " })).refused).toBe(true);
    const named = await tool(bearer, "remote", { repository: "finance", name: "Finance course" });
    expect(named.refused, named.text).toBe(false);
    expect(await list()).toBe("Finance course (finance): no version yet");
    expect((await tool(bearer, "remote", { repository: "finance", name: "Another" })).text).toContain("exists already");

    const remote = await remoteGit(bearer, "finance");
    expect(remote.command).toContain('-c user.name="Alice Example" -c user.email="alice@example.com"');
    gitShellOk(temp.path, remote.command);
    gitOk(work, "switch", "-c", "maria/two-columns");
    await commit("a.txt", "two columns\nof text\n\nThe body.");
    first = await commit("b.txt", "a second commit");
    gitOk(work, "push", "origin", "maria/two-columns");
    expect(await drafts()).toBe(
      [
        "Finance course (finance): no version yet",
        `  two columns (maria/two-columns) @${first}`,
        draftPage("maria/two-columns"),
      ].join("\n"),
    );
    // Each push starts a build. This repository has no video, and a person has one build in an hour.
    const failed = `@${first}: the build failed (finance@${first}/1)`;
    await expect.poll(list, { timeout: 30_000 }).toContain(failed);
    // A draft from another draft has the name of its own first commit.
    gitOk(work, "switch", "-c", "second");
    second = await commit("c.txt", "a second draft");
    gitOk(work, "push", "origin", "second");
    const refused = `@${second}: the build was refused (finance@${second}/1)`;
    await expect.poll(list, { timeout: 30_000 }).toContain(refused);
    expect(await list()).toContain("Build limit reached: 1 build in one hour");

    for (const [refs, reason] of [
      [["HEAD:refs/heads/main"], "main is protected"],
      [["HEAD:refs/heads/one", "HEAD:refs/heads/two"], "push one draft at a time"],
      [["--force", "HEAD~2:refs/heads/second"], "the draft second has commits that this push does not have"],
      [["--delete", "second"], "a draft is never deleted"],
    ] as const) {
      const pushed = git(work, "push", "origin", ...refs);
      expect(pushed.status).not.toBe(0);
      expect(pushed.output).toContain(reason);
    }

    // The token of another repository, and a token that is wrong.
    const other = await remoteGit(bearer, "other");
    for (const token of [other.token, "wrong"]) {
      gitOk(work, "config", header, `Authorization: Bearer ${token}`);
      const pushed = git(work, "push", "origin", "HEAD:refs/heads/wrong-token");
      expect(pushed.output).toContain("fatal: remote error: the aula-cloud token of this clone expired.");
    }
    gitOk(work, "config", header, `Authorization: Bearer ${remote.token}`);
    expect(git(work, "-c", `${header}=Authorization: Bearer wrong`, "fetch", "origin").output).toContain(
      "this request has two Authorization headers",
    );
    gitOk(work, "fetch", "origin");

    // The web app: a new project, and Close of a draft.
    await webSession(context);
    const page = await context.newPage();
    await page.goto(`${APP}/`);
    await page.getByRole("button", { name: "New project", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "New project" });
    const name = dialog.getByRole("textbox", { name: "Name", exact: true });
    await name.fill("Finance");
    await dialog.getByRole("button", { name: "Create project" }).click();
    const address = dialog.getByRole("textbox", { name: "Address", exact: true });
    await expect(address).toHaveAccessibleDescription("Another project has this address. Change it.");
    await address.fill("safety");
    await name.fill("Safety training");
    await dialog.getByRole("button", { name: "Create project" }).click();
    await page.waitForURL(`${APP}/projects/safety`);
    await expect(page.getByRole("heading", { level: 1, name: "Safety training", exact: true })).toBeVisible();
    await page.goto(`${APP}/projects/finance/drafts/second`);
    await page.getByRole("button", { name: "Close", exact: true }).click();
    await page.waitForURL(`${APP}/projects/finance/drafts`);
    await expect.poll(list).toContain("  1 draft published or closed");
  }

  // A stop and a start of the server keep the repositories and the tokens.
  await using _stopped = await installed.start();
  gitOk(work, "fetch", "origin");
  expect(await drafts()).toBe(
    [
      "Finance course (finance): no version yet",
      `  two columns (maria/two-columns) @${first}`,
      draftPage("maria/two-columns"),
      "  1 draft published or closed",
      "other (other): no version yet",
      "Safety training (safety): no version yet",
    ].join("\n"),
  );
});
