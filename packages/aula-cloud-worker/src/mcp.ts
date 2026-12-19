// The MCP server of a request: its instructions (how an agent uses the app), the tools list,
// remote, publish and show, and the view of show (show.ts). /mcp lets in only a request with
// a token of the app (oauth.ts). An agent learns the use of the app from these texts only.

import { type CallToolResult, fromJsonSchema, McpServer } from "@modelcontextprotocol/server";
import { cardLine, plural, type StoredDiff, videoLinks } from "aula-cloud-core";

import { behindListOfBuild } from "./behind.ts";
import { type Built, ERRORS_LENGTH, readBuild, readDiff, readRunning, type Running, stepLine } from "./build.ts";
import type { Env, Settings } from "./env.ts";
import { archivedRepository, type VerdictRecord, verdictOf } from "./records.ts";
import { cloneCommand, headerKey, list, remote, REPOSITORY_RULE, validRepository } from "./repos.ts";
import { CARD_TYPE, CARD_URI, cardHtml, MOST_CARDS, show } from "./show.ts";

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

const REPOSITORY = "The repository: its name, as list gives it, or a new name.";

/** The most characters of the errors of a failed build, as text: "20,000". */
const ERRORS = ERRORS_LENGTH.toLocaleString("en-US");

/** How an agent uses the app: the `instructions` of the `initialize` result. */
const instructions = ({ app, language }: Settings): string =>
  `aula-cloud keeps the videos of aula: the source of each repository in git, the build of each pushed commit, and the links that play the videos.

A video in a repository:
1. Call remote with the name of the repository. The answer has its plain git URL and a clone command that puts a write token of one hour in the Authorization header for the app's /git/ paths only.
2. Clone it with that command (git clone -c http.${app.origin}/git/.extraHeader="Authorization: Bearer <token>" ${app.origin}/git/<repository>.git), or add it to a folder that has the source (git remote add origin ${app.origin}/git/<repository>.git, then git config http.${app.origin}/git/.extraHeader "Authorization: Bearer <token>").
3. Work on a branch (git switch -c <name>), commit, and push the branch (git push origin <name>). The app builds each pushed commit of a branch.
   If git says that the token expired, call remote again and run the git config command that it gives.
4. Call list again until the commit shows links (the build passed) or errors (the build failed). While it shows "building", the build has not ended: list gives its step and the seconds since the push ("building: npm ci, 20 s"). A build usually takes about a minute: call list again after about 15 seconds.
5. If the build failed, fix the errors, commit, push, and go to step 4.
   When list says that a commit was made with an older aula, update @beff/aula-cli to the version of the app.
6. Call show with the links, so that the person sees the videos and their links. The card has no buttons and does not publish.
7. When the person wants the video published, call publish with the commit. A person must first approve the latest version on the branch page in the web app: publish is refused until the head commit is approved. The agent cannot approve a branch: no MCP tool writes a verdict. Only publish moves main: a push to main is refused.

What a repository must have for its build. The build runs npm ci, aula check and aula site at the top of the repository:
- aula.json at the top of the repository.
- package.json and package-lock.json at the top: npm ci installs from them.
- @beff/aula-cli in the dependencies of package.json: the build runs ./node_modules/.bin/aula.
- The language of this app, ${language}, as the "language" of aula.json. The app has the voice files of ${language} only: the build of another language fails.
- An aula version that this app has a player for. With another version, the build fails with "no player for aula <version>".

The build has no Internet. It can only read npm's registry (registry.npmjs.org) and get aula's hosted files. A dependency from a different host (a git URL, a different registry) and a script that downloads a file fail the build.

The tokens: remote gives a write token in its clone command (the git URL holds no token). Do not give a token to the person, and do not write it into a commit or a file of the repository.

The links. Give the person only links that list or publish gave:
- ${app.origin}/r/<repository>/@<commit>/<video>/ plays the build of one commit. It is not published.
- ${app.origin}/r/<repository>/<video>/ plays the build of main: the published video.`;

/** The lines of a branch in list: its commit, and its links or the errors of its build, then the
 * time of each step; or the step of the build that runs, and the seconds since the push. */
function branchLine(
  app: URL,
  repository: string,
  name: string,
  commit: string,
  built: Built | null | undefined,
  running: Running | null | undefined,
  verdict: VerdictRecord | null | undefined,
  diff: StoredDiff | null | undefined,
  older: string | null | undefined,
): string {
  const review =
    verdict == null
      ? "no review yet"
      : `${verdict.verdict === "approved" ? "approved" : "changes asked"} at ${verdict.commit}`;
  const head = `  ${name} @${commit} (${review})`;
  if (built == null) {
    if (running == null) return `${head}: building`;
    return `${head}: building: ${running.step}, ${String(Math.round((Date.now() - running.started) / 1000))} s`;
  }
  const changes =
    diff == null
      ? ""
      : `\n    changes ${plural(
          diff.videos.filter(({ state }) => state !== "same").length,
          "video",
          "videos",
        )}, ${plural(
          diff.videos.flatMap((video) => (video.chapters ?? []).filter(({ state }) => state !== "same")).length,
          "chapter",
          "chapters",
        )}`;
  const times = built.steps == null ? "" : `\n    ${stepLine(built.steps)}`;
  const aula = older == null || older === "" ? "" : `\n    ${older}`;
  if ("errors" in built) return `${head}: the build failed${changes}${times}\n${built.errors.replace(/^/gm, "    ")}`;
  return `${head}: ${videoLinks(app, repository, built.videos, name === "main" ? null : commit).join(" ")}${aula}${changes}${times}`;
}

export function mcpServer(env: Env, config: Settings, user: string): McpServer {
  const server = new McpServer({ name: "aula-cloud", version: "1.0.0" }, { instructions: instructions(config) });
  server.registerTool(
    "list",
    {
      description: `Lists the repositories (the folders with aula.json) that the app keeps in git, and the last commit of each branch, with the review state of its head: "approved", "changes asked" or "no review yet", with the commit of the verdict: the links of its videos when its build (npm ci, aula check, aula site) passed, its errors when it failed, then the time of each step of the build; or, while it runs, "building: <step>, <seconds since the push> s". A failed build shows the step that failed ("npm ci failed:", "aula check failed:" or "aula site failed:") and the last ${ERRORS} characters of the output of that step. When a passed build used an older aula than this app, the line of the commit says aula <version> (the app is on <version>). The links of main are the published links (/r/<repository>/<video>/); the links of each other branch are of its commit (/r/<repository>/@<commit>/<video>/).`,
    },
    async () => {
      const repositories = await list(env.ARTIFACTS, env.DB);
      if (repositories.length === 0)
        return answer("The app keeps no repository yet. Call remote with a new repository name to make one.", false);
      const lines: string[] = [];
      for (const { repository, branches } of repositories) {
        lines.push(branches.length === 0 ? `${repository}: no branch` : repository);
        for (const { name, commit } of branches) {
          const built = await readBuild(env.BUNDLES, repository, commit);
          const running = built == null ? await readRunning(env.BUNDLES, repository, commit) : null;
          const verdict = await verdictOf(env.DB, repository, name, commit);
          const diff = name === "main" ? null : await readDiff(env.BUNDLES, repository, commit);
          const older = await behindListOfBuild(env.BUNDLES, built);
          lines.push(branchLine(config.app, repository, name, commit, built, running, verdict, diff, older));
        }
      }
      return answer(lines.join("\n"), false);
    },
  );
  server.registerTool(
    "remote",
    {
      description:
        'Gives the plain git URL of a repository and a command that clones it with a write token of one hour in an Authorization header for the app\'s /git/ paths only. The first call makes the repository. Push branches: main is the saved version, and only publish moves it. A push that names main is refused as a whole: if it names main and other branches, no branch moves; push each branch alone. When the token expires in a clone, call remote again, then run git config http.<APP_URL>/git/.extraHeader "Authorization: Bearer <the new token>". The token is not in the URL: do not give it to the person, and do not write it into a commit or a file of the repository.',
      inputSchema: strings({ repository: REPOSITORY }),
    },
    async ({ repository }) => {
      if (!validRepository(repository)) return answer(REPOSITORY_RULE, true);
      if ((await archivedRepository(env.DB, repository)) != null) {
        return answer(`the repository ${repository} is archived`, true);
      }
      const git = await remote(env.ARTIFACTS, config.app, repository);
      return answer(
        [
          `Git URL: ${git.url}`,
          "Clone it with the write token in the Authorization header for the app's /git/ paths only (the token works for one hour):",
          cloneCommand(config.app, git),
          "Work on a branch (git switch -c <name>) and push it. A push to main is refused: call publish with the commit.",
          `When the token expires: call remote again, then run git config ${headerKey(config.app)} "Authorization: Bearer <the new token>".`,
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
        "Publishes a pushed commit whose build passed and that a person approved on the branch page in the web app (list gives its links and the review state of its branch): main of the repository moves to it. A person must first approve the latest head commit on the branch page; the agent cannot approve a branch, and no MCP tool writes a verdict. If main moved since the branch started, the app merges the commit into main, builds the merge and publishes it; a conflict or a failing build refuses, with the files or the errors. The answer has the published links.",
      inputSchema: strings({
        repository: REPOSITORY,
        commit: "The whole commit id (git rev-parse HEAD) of a pushed branch.",
      }),
    },
    async ({ repository, commit }) => {
      if (!validRepository(repository)) return answer(REPOSITORY_RULE, true);
      if ((await archivedRepository(env.DB, repository)) != null) {
        return answer(`publish refused: the repository ${repository} is archived`, true);
      }
      if (!/^[0-9a-f]{40}$/.test(commit)) {
        return answer(
          `publish refused: give the whole commit id (git rev-parse HEAD), not ${JSON.stringify(commit)}`,
          true,
        );
      }
      const result = await env.BUILDER.getByName(`publish:${repository}`).publish(repository, commit, user, "mcp");
      if ("refused" in result) return answer(`publish refused: ${result.refused}`, true);
      const videos = "videos" in result.built ? result.built.videos : [];
      return answer(
        [
          `main of ${repository} is ${result.main}${result.merged ? ` (${commit} merged with main)` : ""}`,
          ...videoLinks(config.app, repository, videos, null),
        ].join("\n"),
        false,
      );
    },
  );
  server.registerTool(
    "show",
    {
      description: `Shows a card of each video in the chat: its title, its project and draft (or published), and its link as Watch: <link> (a click opens the link in a new tab). The card shows the video and its link only: it has no buttons and does not publish. Call publish to publish a commit. Call show when you give the person videos, with 1 to ${String(MOST_CARDS)} links that list or publish gave.`,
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
      const shown = await show(env, config, links);
      if ("refused" in shown) return answer(`show refused:\n${shown.refused}`, true);
      return {
        content: [{ type: "text", text: shown.cards.map(cardLine).join("\n") }],
        structuredContent: { cards: shown.cards },
      };
    },
  );
  server.registerResource("videos", CARD_URI, { title: "The videos", mimeType: CARD_TYPE }, (uri) => ({
    contents: [{ uri: uri.href, mimeType: CARD_TYPE, text: cardHtml() }],
  }));
  return server;
}
