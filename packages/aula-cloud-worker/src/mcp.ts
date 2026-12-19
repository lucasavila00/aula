// The MCP server of a request: the tools upload, list, remote, publish and show, and the view of
// show (show.ts). /mcp lets in only a request with a token of the issuer (index.ts).

import { type CallToolResult, fromJsonSchema, McpServer } from "@modelcontextprotocol/server";

import { type Built, readBuild, videoLinks } from "./build.ts";
import type { Env, Settings } from "./env.ts";
import { list, remote, ROOT_RULE, validRoot } from "./repos.ts";
import { CARD_TYPE, CARD_URI, cardHtml, cardLine, MOST_CARDS, show } from "./show.ts";
import { uploadUrl } from "./upload.ts";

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

const ROOT = "The root: the name of its repository, as list gives it, or a new name.";

/** The line of a branch in list: its commit, and its links or the errors of its build. */
function branchLine(app: URL, root: string, name: string, commit: string, built: Built | null | undefined): string {
  const head = `  ${name} @${commit}`;
  if (built == null) return `${head}: building`;
  if ("errors" in built) return `${head}: the build failed\n${built.errors.replace(/^/gm, "    ")}`;
  return `${head}: ${videoLinks(app, root, built.videos, name === "main" ? null : commit).join(" ")}`;
}

export function mcpServer(env: Env, config: Settings): McpServer {
  const server = new McpServer({ name: "aula-cloud", version: "1.0.0" });
  server.registerTool(
    "upload",
    {
      description:
        "Gives a URL that takes one video site of aula and answers with its link. Build the site first (npx aula site out/), then send the folder as a tar with the command of the answer.",
    },
    async () => {
      const url = await uploadUrl(config);
      return answer(
        [
          `Upload URL (it works one time, for one hour): ${url}`,
          "Send the folder that aula site wrote; its player files (assets/) can stay out:",
          `tar -C out -c --exclude=./assets . | curl --fail-with-body --data-binary @- ${url}`,
          "The answer is the link of the video.",
        ].join("\n"),
        false,
      );
    },
  );
  server.registerTool(
    "list",
    {
      description:
        "Lists the roots (the folders with aula.json) that the app keeps in git, and the last commit of each branch: the links of its videos when its build (npm ci, aula check, aula site) passed, its errors when it failed, or building. The links of main are the published links.",
    },
    async () => {
      const roots = await list(env.ARTIFACTS);
      if (roots.length === 0)
        return answer("The app keeps no root yet. Call remote with a new root name to make one.", false);
      const lines: string[] = [];
      for (const { root, branches } of roots) {
        lines.push(branches.length === 0 ? `${root}: no branch` : root);
        for (const { name, commit } of branches) {
          lines.push(branchLine(config.app, root, name, commit, await readBuild(env.BUNDLES, root, commit)));
        }
      }
      return answer(lines.join("\n"), false);
    },
  );
  server.registerTool(
    "remote",
    {
      description:
        "Gives the git URL of a root, with a write token of one hour; call it again for a new token. The first call makes the repository. Push branches: main is the saved version, and only publish moves it.",
      inputSchema: strings({ root: ROOT }),
    },
    async ({ root }) => {
      if (!validRoot(root)) return answer(ROOT_RULE, true);
      const url = await remote(env.ARTIFACTS, config.app, root);
      return answer(
        [
          `Git URL (its token works for one hour): ${url}`,
          `git clone ${url}`,
          "Work on a branch (git switch -c <name>) and push it. A push to main is refused: call publish with the commit.",
        ].join("\n"),
        false,
      );
    },
  );
  server.registerTool(
    "publish",
    {
      description:
        "Publishes a pushed commit whose build passed (list gives its links): main of the root moves to it. If main moved since the branch started, the app merges the commit into main, builds the merge and publishes it; a conflict or a failing build refuses, with the files or the errors. The answer has the published links.",
      inputSchema: strings({ root: ROOT, commit: "The whole commit id (git rev-parse HEAD) of a pushed branch." }),
    },
    async ({ root, commit }) => {
      if (!validRoot(root)) return answer(ROOT_RULE, true);
      if (!/^[0-9a-f]{40}$/.test(commit)) {
        return answer(
          `publish refused: give the whole commit id (git rev-parse HEAD), not ${JSON.stringify(commit)}`,
          true,
        );
      }
      const result = await env.BUILDER.getByName(`publish:${root}`).publish(root, commit);
      if ("refused" in result) return answer(`publish refused: ${result.refused}`, true);
      const videos = "videos" in result.built ? result.built.videos : [];
      return answer(
        [
          `main of ${root} is ${result.main}${result.merged ? ` (${commit} merged with main)` : ""}`,
          ...videoLinks(config.app, root, videos, null),
        ].join("\n"),
        false,
      );
    },
  );
  server.registerTool(
    "show",
    {
      description: `Shows a card of each video in the chat: its name, its root, branch and commit, and whether it is published, with Open the video (the link plays in a new tab) and Publish (for the link of a commit). Call it when you give the person videos, with 1 to ${String(MOST_CARDS)} links that list, upload or publish gave.`,
      inputSchema: fromJsonSchema<{ links: string[] }>({
        type: "object",
        properties: {
          links: {
            type: "array",
            items: { type: "string" },
            minItems: 1,
            maxItems: MOST_CARDS,
            description: "The links of the videos, as list, upload or publish gave them.",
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
