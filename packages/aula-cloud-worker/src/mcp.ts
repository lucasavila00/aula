import type { BuildView } from "./pipeline-types.ts";
// The MCP server of a request: its instructions (how an agent uses the app), the tools list,
// remote, publish, retry and show, the view of show and its tool watch (show.ts). /mcp lets in only
// a request with a token of the app (oauth.ts). An agent learns the use of the app from these texts
// only.

import type { Capabilities } from "@beff/diy";
import { type CallToolResult, fromJsonSchema, McpServer } from "@modelcontextprotocol/server";
import { cardLine, type Changes, plural, videoLinks } from "aula-cloud-core";
import { memoryStorage, type RunStorageCapability } from "aula-engine/run-storage";

import { behindListOfSite } from "./behind.ts";
import { voices } from "./narration.ts";
import { ERRORS_LENGTH, readPipeline, retryPipeline, stepLine } from "./build.ts";
import { draftState, getRefsMemoized, getVersionsMemoized } from "./cache.ts";
import { type BindingsCapability, createRequest, type WallClockCapability, parseTime } from "./capabilities.ts";
import { changesFor } from "./changes-for.ts";
import { draftNamesOf } from "./drafts.ts";
import { settings, type Settings } from "./env.ts";
import { cleanName, displayNameOf } from "./names.ts";
import {
  archivedRepositories,
  archivedRepository,
  currentOf,
  getPipelinesMemoized,
  pipelineIsActive,
  type PipelineRecord,
} from "./records.ts";
import {
  cloneCommand,
  headerKey,
  remote,
  repository as openRepository,
  REPOSITORY_RULE,
  repositoryIds,
  validRepository,
} from "./repos.ts";
import { nameRepository, repositoryNames } from "./repository-names.ts";
import { readSite } from "./site.ts";
import { CARD_TYPE, CARD_URI, cardHtml, MOST_CARDS, show, watch } from "./show.ts";

/** The answer of a tool: its text, an error when refused. */
const answer = (message: string, refused: boolean): CallToolResult => ({
  content: [{ type: "text", text: message }],
  isError: refused,
});

/** The input of a tool: an object with these string properties, each required. */
function strings<K extends string>(properties: Record<K, string>) {
  return fromJsonSchema<Record<K, string>>({
    type: "object",
    properties: Object.fromEntries(
      Object.entries<string>(properties).map(([name, description]) => [name, { type: "string", description }]),
    ),
    required: Object.keys(properties),
  });
}

const REPOSITORY = "The repository: its id, as list gives it in parentheses.";

/** The most characters of the errors of a failed build, as text: "20,000". */
const ERRORS = ERRORS_LENGTH.toLocaleString("en-US");

/** How an agent uses the app: the `instructions` of the `initialize` result. */
const instructions = ({ app, language }: Settings): string =>
  `aula-cloud keeps the videos of aula: the source of each repository in git, the builds of each pushed commit, and the links that play the videos. A commit has a list of builds; its links are of the newest that passed.

Call voices before choosing a narrator. The app builds only a repository whose aula.json sets cloud. Select a cloud voice as the initial narrator and include it in preNarrators. Pre-narrate only cloud voices. To change the narrators of a video, edit theme.narration and push.

A video in a repository:
1. Call remote with the id of the repository. The first call makes the repository: give the name that people read too ("Finance course" for the id finance). The id is in the git URL, the links and git, and never changes; the name is only what people read, and a person can rename the repository in the web app. The answer has its plain git URL and a clone command that puts a write token of one hour in the Authorization header for the app's /git/ paths only.
2. Clone it with that command (git clone -c http.${app.origin}/git/.extraHeader="Authorization: Bearer <token>" -c user.name="<the person's name>" -c user.email=<the person's email> ${app.origin}/git/<repository>.git), or add it to a folder that has the source (git remote add origin ${app.origin}/git/<repository>.git, then git config http.${app.origin}/git/.extraHeader "Authorization: Bearer <token>", git config user.name "<the person's name>" and git config user.email <the person's email>). The clone command sets the git name and email of the signed-in person.
3. Work on a draft: a branch (git switch -c <branch>). Commit, and push it (git push origin <branch>). Push one draft at a time. Each commit must have the email of the signed-in person as its committer: a push with another committer email is refused before it changes the repository, and the refusal gives the git config command to fix it. The author is not checked: it may be another person or the agent. The app builds each pushed commit of a draft.
   A draft is a branch with a name: the branch is its id, and the name is what people read. The first push of a branch names the draft from the subject of its first new commit, so make the first commit message short and descriptive. A person can rename the draft on its page in the web app. A draft branch stays taken forever: git here is append-only, and no ref is deleted. Choose the branch id with the person's name, what it changes and the date (month and day): lucas-video-01-edit-1219. Two people who pick the same branch id collide: the second push is refused, and that person pushes to a new branch id.
   Never rebase or force push: a force push is refused. To take new commits of main, merge main into the draft (git pull origin main, or git merge origin/main) and push.
   If git says that the token expired, call remote again and run the git config command that it gives.
   One token per clone: in a clone that already has a token, set a new token with git config (it replaces the old one), not with git -c (a request with two tokens is refused).
4. Call list again until the commit shows links (the build passed) or errors (the build failed). list shows each repository as "<name> (<id>)": the tools, the links and git take the id. It shows each draft as "<name> (<branch>) @<commit>", where the branch is the id of git. While it shows "building", the build has not ended: list gives its step and the seconds since the push ("building: npm ci, 20 s"). A build usually takes about a minute: call list again after about 15 seconds. Each other pipeline of the commit is one line, for example "build 1 failed: <first error line> (<pipeline id>)".
   To retry a pipeline that stopped or failed because of the install, not one whose video has errors, call retry with its pipeline id. There are no automatic retries.
5. If the build failed, fix the errors, commit, push, and go to step 4.
   When list says that a commit was made with an older aula, update @beff/aula-cli to the version of the app. A project with an aula older than the first release of contract 1 is refused with one line that names that release.
6. Call show with the links, so that the person watches the videos in the chat. The card does not publish.
7. When the person wants the video published, call publish with the draft and its commit and base from the reviewed changes in list. Publish adds one commit to main: a new version, where the title of the version is the draft's name, with the draft, the commit, who published it and the commits that it squashed. Only publish moves main: a push to main is refused. The person can also rename, publish or close the draft on its page in the web app.

What a repository must have for its build. The build runs two commands at the top of the repository, npm ci and then aula build:
- aula.json at the top of the repository.
- package.json and package-lock.json at the top: npm ci installs from them.
- @beff/aula-cli in the dependencies of package.json: the build runs ./node_modules/.bin/aula.
- The language of this app, ${language}, as the "language" of aula.json. The app has the voice files of ${language} only: the build of another language fails.

The build has no Internet. It can only read npm's registry (registry.npmjs.org) and get aula's hosted files. A dependency from a different host (a git URL, a different registry) and a script that downloads a file fail the build.

The tokens: remote gives a write token in its clone command (the git URL holds no token). Do not give a token to the person, and do not write it into a commit or a file of the repository.

The links. Give the person only links that list or publish gave:
- ${app.origin}/r/<repository>/@<commit>/<video>/ plays the build of one commit. It is not published.
- ${app.origin}/r/<repository>/<video>/ plays the build of main: the published video.`;

/** What a pipeline that is not ended does now: "not started" (`accepted`), "in the queue" (`queued`),
 * or its step (`running`). */
const doing = (row: PipelineRecord): string =>
  row.state === "accepted"
    ? "not started"
    : row.state === "queued"
      ? "in the queue"
      : row.step == null
        ? "starting"
        : row.step;

/** The state of a pipeline that is not ended: "building: <what it does>, <seconds since the push> s".
 * `now` is the time of the call (ms). */
function buildingText(row: PipelineRecord, now: number): string {
  const step = doing(row);
  const started = parseTime(row.created_at);
  const seconds = Number.isNaN(started) ? 0 : Math.round((now - started) / 1000);
  return `building: ${step}, ${String(seconds)} s`;
}

/** One line of a pipeline of a commit that is not the one shown on the line of the commit: its kind,
 * number and state, the first line of its error, and its pipeline id. `now` is the time of the call
 * (ms). */
function pipelineLine(row: PipelineRecord, now: number): string {
  if (row.state === "failed" || row.state === "stopped" || row.state === "refused") {
    const error = row.error == null || row.error === "" ? "" : `: ${row.error}`;
    return `\n    ${row.kind} ${String(row.n)} ${row.state}${error} (${row.id})`;
  }
  if (pipelineIsActive(row)) {
    return `\n    ${row.kind} ${String(row.n)} ${buildingText(row, now)} (${row.id})`;
  }
  return `\n    ${row.kind} ${String(row.n)} ${row.state} (${row.id})`;
}

/** The lines of a draft (or of main) in list: its name and branch (or main), its commit, the
 * links of its newest passed build (or its errors, or the step of the pipeline that runs and the seconds
 * since the push), the time of each step, and one line for each other pipeline of the commit. `now` is
 * the time of the call (ms). */
function branchLine(
  app: URL,
  repository: string,
  branch: string,
  draftName: string,
  commit: string,
  rows: readonly PipelineRecord[],
  current: PipelineRecord | null | undefined,
  display: PipelineRecord | null | undefined,
  built: BuildView | null | undefined,
  changes: Changes | null | undefined,
  older: string | null | undefined,
  now: number,
): string {
  const head = branch === "main" ? `  main @${commit}` : `  ${draftName} (${branch}) @${commit}`;
  if (display == null) return `${head}: not built`;
  const otherPipelines = rows
    .filter((row) => row.id !== display.id)
    .map((row) => pipelineLine(row, now))
    .join("");
  if (current != null) {
    if (built == null) return `${head}: building${otherPipelines}`;
    const moved =
      changes == null || branch === "main"
        ? ""
        : `\n    changes ${plural(
            changes.videos.filter(({ state }) => state !== "same").length,
            "video",
            "videos",
          )}, ${plural(
            changes.videos.flatMap((video) => video.chapters.filter(({ state }) => state !== "same")).length,
            "chapter",
            "chapters",
          )} · base ${changes.base ?? "none"}`;
    const times = built.steps == null ? "" : `\n    ${stepLine(built.steps)}`;
    const aula = older == null || older === "" ? "" : `\n    ${older}`;
    if ("errors" in built) {
      return `${head}: the build ${built.state} (${display.id})${moved}${times}\n${built.errors.replace(/^/gm, "    ")}${otherPipelines}`;
    }
    return `${head}: ${videoLinks(app, repository, built.videos, branch === "main" ? null : commit).join(" ")} (${display.id})${aula}${moved}${times}${otherPipelines}`;
  }
  if (pipelineIsActive(display)) return `${head}: ${buildingText(display, now)}${otherPipelines}`;
  const times = built != null && built.steps != null ? `\n    ${stepLine(built.steps)}` : "";
  const state =
    display.state === "refused"
      ? "the build was refused"
      : display.state === "stopped"
        ? `the build stopped: retry the pipeline ${display.id}`
        : "the build failed";
  if (built != null && "errors" in built) {
    return `${head}: ${state} (${display.id})${display.step == null ? "" : " at " + display.step}${times}\n${built.errors.replace(/^/gm, "    ")}${otherPipelines}`;
  }
  return `${head}: ${state} (${display.id})${display.step == null ? "" : " at " + display.step}${times}\n${(display.error ?? "").replace(/^/gm, "    ")}${otherPipelines}`;
}

/** The answer of the tool list. */
async function listRepositories(
  capabilities: Capabilities<WallClockCapability | BindingsCapability | RunStorageCapability>,
): Promise<CallToolResult> {
  const { app } = settings(capabilities.bindings);
  const archived = new Set(await archivedRepositories(capabilities));
  const ids = (await repositoryIds(capabilities)).filter((id) => !archived.has(id));
  if (ids.length === 0)
    return answer("The app keeps no repository yet. Call remote with a new repository id to make one.", false);
  const lines: string[] = [];
  const now = capabilities.clock.wall();
  const names = await repositoryNames(capabilities);
  for (const repository of ids) {
    const refs = await getRefsMemoized(capabilities, repository);
    const heads = refs?.heads ?? [];
    const versions = await getVersionsMemoized(capabilities, repository);
    const latest = versions[0];
    lines.push(
      `${displayNameOf(names, repository)} (${repository}): ${latest == null ? "no version yet" : `version ${String(latest.number)}, "${latest.title}"`}`,
    );
    const ended =
      refs == null ? [] : heads.filter((head) => head.name !== "main" && draftState(head, refs, versions) !== "open");
    const draftNames = await draftNamesOf(capabilities, repository);
    for (const { name, commit } of heads) {
      if (ended.some((head) => head.name === name)) continue;
      const rows = await getPipelinesMemoized(capabilities, repository, commit);
      const current = currentOf(rows);
      const display = current ?? rows.find((row) => row.kind === "build") ?? rows[0];
      const built = display == null ? null : await readPipeline(capabilities, display.id);
      const passed = current == null || built == null || "errors" in built ? null : built;
      const changes =
        name === "main" || passed == null ? null : await changesFor(capabilities, repository, commit, () => null);
      const older = passed == null ? null : behindListOfSite(await readSite(capabilities, passed.site));
      const draftName = name === "main" ? name : displayNameOf(draftNames, name);
      lines.push(
        branchLine(app, repository, name, draftName, commit, rows, current, display, built, changes, older, now),
      );
    }
    if (ended.length > 0) lines.push(`  ${plural(ended.length, "draft", "drafts")} published or closed`);
  }
  return answer(lines.join("\n"), false);
}

export function mcpServer(
  capabilities: Capabilities<WallClockCapability | BindingsCapability>,
  user: string,
  personName: string,
): McpServer {
  const config = settings(capabilities.bindings);
  const server = new McpServer({ name: "aula-cloud", version: "1.0.0" }, { instructions: instructions(config) });
  server.registerTool(
    "voices",
    { description: "List the narrator ids, providers, names, descriptions and languages available on this install." },
    async () => answer(JSON.stringify(await voices(capabilities.bindings)), false),
  );
  server.registerTool(
    "list",
    {
      description: `Lists the repositories (the folders with aula.json) that the app keeps in git: each as "<name> (<id>)" (the name is what people read; the tools, the links and git take the id) with its latest version (its number and title), main, and the last commit of each open draft: the links of its videos when its newest build that passed (npm ci, aula build) passed, its errors when it failed, then the time of each step of the build; or, while it has not ended, "building: <step>, <seconds since the push> s" (the step is "not started" until the push event starts the build, and "in the queue" while it waits for a free slot). The changes line gives the base commit for publish, or none before the first version. A draft is shown as "<name> (<branch>) @<commit>": the name is what people read (the subject of its first commit, or the name a person gave it), and the branch is the id in git. A build that did not start in 2 minutes, or that ran for more than 60 minutes, or whose run stopped shows "the build stopped: retry the pipeline <pipeline id>": call retry with that pipeline id. A commit with no build shows "not built". A commit has a list of builds; its links are of the newest that passed. The line of the commit gives the pipeline id of the pipeline that it shows, in parentheses: <project>@<commit>/<kind>/<n>. Each other pipeline of the commit is one line with its pipeline id, for example "build 1 failed: <first error line> (finance@<commit>/build/1)". A failed build shows the step that failed ("npm ci failed:" or "aula build failed:") and the last ${ERRORS} characters of the output of that step. A build with a check error shows the errors from the metadata file of aula build. A project pinned to an aula older than the first release with aula build fails with one line that names that release. A build refused by a limit shows "the build was refused" and the message with the time to push a new commit. When a passed build used an older aula than this app, the line of the commit says aula <version> (the app is on <version>). The links of main are the published links (/r/<repository>/<video>/); the links of each draft are of its commit (/r/<repository>/@<commit>/<video>/). A published or closed draft is not listed; a push of new commits opens it again.`,
    },
    async () => {
      // The answer continues after the handler of /mcp returns, so each call is an entry (ADR 19).
      await using runStorage = memoryStorage();
      return await listRepositories(createRequest(capabilities.bindings, runStorage));
    },
  );
  server.registerTool(
    "remote",
    {
      description:
        'Gives the plain git URL of a repository and a command that clones it with a write token of one hour in an Authorization header for the app\'s /git/ paths only. The clone command also sets git user.name and user.email to the signed-in person. The first call makes the repository, with the name of the argument name, or its id as its name. A person can rename it in the web app; the id never changes. Push drafts (branches): a draft is a branch with a name; the first push names it from the subject of its first new commit, and a person can rename it on its page in the web app. main is the published history, and only publish moves it; Publish uses the name of the draft as the title of the version. Each pushed commit must have the email of the signed-in person as its committer: a push with another committer email is refused before it changes the repository, with the command to amend it. The author is not checked. Push one draft at a time: a push of more than one ref is refused as a whole. A push that names main is refused. Git is append-only: a force push, a push that deletes a ref, and a push of other history to a taken draft branch are refused. When the token expires in a clone, call remote again, then run git config http.<APP_URL>/git/.extraHeader "Authorization: Bearer <the new token>". One token per clone: in a clone that already has a token, use git config, not git -c (a request with two tokens is refused). The token is not in the URL: do not give it to the person, and do not write it into a commit or a file of the repository.',
      inputSchema: fromJsonSchema<{ repository: string; name?: string | null | undefined }>({
        type: "object",
        properties: {
          repository: { type: "string", description: "The repository: its id, as list gives it, or a new id." },
          name: {
            type: "string",
            description:
              "The name that people read, for a new repository only, for example Finance course. With no name, the name is the id.",
          },
        },
        required: ["repository"],
      }),
    },
    async ({ repository, name }) => {
      if (!validRepository(repository)) return answer(REPOSITORY_RULE, true);
      if ((await archivedRepository(capabilities, repository)) != null) {
        return answer(`the repository ${repository} is archived`, true);
      }
      if (name != null) {
        if (cleanName(name) === "") return answer("a repository needs a name: give one, or leave out name", true);
        using existing = await openRepository(capabilities, repository);
        if (existing != null) {
          return answer(
            `the repository ${repository} exists already: call remote with no name. A person renames it in the web app, with Rename in the menu of the project`,
            true,
          );
        }
      }
      const git = await remote(capabilities, repository, {
        name: personName === "" ? user : personName,
        email: user,
      });
      if (name != null) await nameRepository(capabilities, repository, name);
      return answer(
        [
          `Git URL: ${git.url}`,
          "Clone it with the write token in the Authorization header for the app's /git/ paths only (the token works for one hour):",
          cloneCommand(config.app, git),
          "The clone command sets git user.name and user.email to the signed-in person. Each commit must have this email as its committer: a push with another committer email is refused before it changes the repository, and the refusal gives the command to amend it. The author may be another person or the agent.",
          "Work on a draft (git switch -c <person>-<what>-<MMDD>, for example lucas-video-01-edit-1219) and push it. Push one draft at a time. A push to main is refused: call publish with the draft and its commit and base from the reviewed changes in list. Merge main into a draft, never rebase: a force push is refused.",
          `When the token expires: call remote again, then run git config ${headerKey(config.app)} "Authorization: Bearer <the new token>".`,
          "One token per clone: in a clone that already has a token, use git config (it replaces the token), not git -c (git then sends two tokens, and the app refuses the request).",
          `In aula.json of the repository, set "cloud": "${config.app.origin}": aula then downloads its files from this app.`,
        ].join("\n"),
        false,
      );
    },
  );
  server.registerTool(
    "publish",
    {
      description:
        "Publishes the head commit of a draft whose build passed (list gives its links): main of the repository gets one new commit, a new version, whose title is the draft's name, with the draft, the commit, who published it (the person of this connector, who so accepts the draft) and the commits that it squashed. The draft keeps its commits and its links. Give the commit and base of the reviewed changes from list. If main moved, merge main into the draft, push and review the new diff before publishing. A later publish of the same draft adds only what is new since its last publish. The answer has the version and the published links.",
      inputSchema: fromJsonSchema<{
        repository: string;
        draft: string;
        commit: string;
        base: string;
      }>({
        type: "object",
        properties: {
          repository: { type: "string", description: REPOSITORY },
          base: {
            type: "string",
            description: "The base commit of the changes in list, or none for the first version.",
          },
          draft: { type: "string", description: "The draft: its branch id, as list gives it in parentheses." },
          commit: {
            type: "string",
            description: "The whole commit id of the head of the draft (git rev-parse HEAD), as list gives it.",
          },
        },
        required: ["repository", "draft", "commit", "base"],
      }),
    },
    async ({ repository, draft, commit, base }) => {
      if (!validRepository(repository)) return answer(REPOSITORY_RULE, true);
      if ((await archivedRepository(capabilities, repository)) != null) {
        return answer(`publish refused: the repository ${repository} is archived`, true);
      }
      if (!/^[0-9a-f]{40}$/.test(commit)) {
        return answer(
          `publish refused: give the whole commit id (git rev-parse HEAD), not ${JSON.stringify(commit)}`,
          true,
        );
      }
      const result = await capabilities.bindings.PUBLISHER.getByName(`publish:${repository}`).publish(
        repository,
        draft,
        commit,
        base,
        user,
      );
      if ("refused" in result) return answer(`publish refused: ${result.refused}`, true);
      const videos = "videos" in result.built ? result.built.videos : [];
      const { version } = result;
      return answer(
        [
          `version ${String(version.number)} of ${repository}: "${version.title}", main is ${version.commit} (the squash of ${plural(version.squashed.length, "commit", "commits")} of ${draft})`,
          ...videoLinks(config.app, repository, videos, null),
        ].join("\n"),
        false,
      );
    },
  );
  server.registerTool(
    "retry",
    {
      description:
        "Retry makes a new pipeline with the same kind and input. It starts at the first step that did not pass, or at site if all passed. Give from to select a step. Allowed when the newest pipeline of that input is ended: a failed, stopped, refused or passed pipeline can be retried. There are no automatic retries. A new pipeline writes only the R2 objects that R2 does not have, and counts as a start of its kind for the hourly limits of the signed-in person. The links of the commit change only when the new pipeline passes. Give the pipeline id that list and the pipeline page give: <project>@<commit>/<kind>/<n>. The answer gives the new pipeline's id and state, its links when it passed, or its errors; retry a pipeline that stopped or failed because of the install, not one whose video has errors.",
      inputSchema: fromJsonSchema<{ pipeline: string; from?: "site" | "narration" | null | undefined }>({
        type: "object",
        properties: {
          pipeline: { type: "string", description: "The pipeline id from list." },
          from: {
            type: "string",
            enum: ["site", "narration"],
            description: "Start here. Earlier steps must have passed and are copied.",
          },
        },
        required: ["pipeline"],
        additionalProperties: false,
      }),
    },
    async ({ pipeline, from }) => {
      const result = await retryPipeline(capabilities, pipeline.trim(), user, from);
      if ("refused" in result) return answer(`retry refused: ${result.refused}`, true);
      const row = result.pipeline;
      const built = await readPipeline(capabilities, row.id);
      if (row.state === "passed") {
        const videos = built != null && !("errors" in built) ? built.videos : [];
        return answer(
          [
            `${row.kind} ${String(row.n)} of ${row.repository}@${row.commit} passed (${row.id})`,
            ...videoLinks(config.app, row.repository, videos, row.commit),
          ].join("\n"),
          false,
        );
      }
      const errors = built != null && "errors" in built ? built.errors : (row.error ?? "");
      const why = row.state === "refused" ? "was refused" : row.state === "stopped" ? "stopped" : "failed";
      return answer(
        `retry failed: ${row.kind} ${String(row.n)} of ${row.repository}@${row.commit} ${why} (${row.id})${errors === "" ? "" : `\n${errors}`}`,
        true,
      );
    },
  );
  server.registerTool(
    "show",
    {
      description: `Shows a card of each video in the chat: its title, its project and draft (or published), the video, which plays in the card on a click on Play, and its link as Open in the app: <link> (a click opens the link in a new tab). While the build of a link runs, the card shows Loading…; when it failed, it shows Error; when it passed, Play plays the video. The card does not publish. Call publish to publish a commit. Call show when you give the person videos, with 1 to ${String(MOST_CARDS)} links that list or publish gave.`,
      inputSchema: fromJsonSchema<{ links: string[] }>({
        type: "object",
        properties: {
          links: {
            type: "array",
            items: { type: "string" },
            minItems: 1,
            maxItems: MOST_CARDS,
            description: "The links of the videos, as list or publish gave them.",
          },
        },
        required: ["links"],
      }),
      _meta: { ui: { resourceUri: CARD_URI } },
    },
    async ({ links }) => {
      const shown = await show(capabilities, links);
      if ("refused" in shown) return answer(`show refused:\n${shown.refused}`, true);
      return {
        content: [{ type: "text", text: shown.cards.map(cardLine).join("\n") }],
        structuredContent: { cards: shown.cards },
      };
    },
  );
  // Only the card of show calls watch (`visibility: ["app"]`): the model never sees its token.
  server.registerTool(
    "watch",
    {
      description:
        "Gives the URL of the files of the video of a link, with a token of one hour, and the URL of its player; or says that the build of the link is loading or failed. Only the card of show calls it, on a click on Play.",
      inputSchema: strings({ link: "The link of the video, as the card shows it." }),
      _meta: { ui: { resourceUri: CARD_URI, visibility: ["app"] } },
    },
    async ({ link }) => {
      const watched = await watch(capabilities, link);
      if ("refused" in watched) return answer(`watch refused:\n${watched.refused}`, true);
      return {
        content: [
          {
            type: "text",
            text:
              watched.state === "ready"
                ? `${watched.start.site}${watched.start.page}\n${watched.player}`
                : watched.state,
          },
        ],
        structuredContent: watched,
      };
    },
  );
  server.registerResource("videos", CARD_URI, { title: "The videos", mimeType: CARD_TYPE }, (uri) => ({
    contents: [
      {
        uri: uri.href,
        mimeType: CARD_TYPE,
        text: cardHtml(),
        // The card fetches the player page of the media origin, and its nested frame of the player
        // (a `blob:` document) loads and fetches the files of the media origin. No frameDomains:
        // the frame is a `blob:` URL.
        _meta: { ui: { csp: { resourceDomains: [config.media.origin], connectDomains: [config.media.origin] } } },
      },
    ],
  }));
  return server;
}
