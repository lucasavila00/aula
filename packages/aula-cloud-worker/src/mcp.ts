// The MCP server of a request: the tools upload, list, remote and publish. /mcp lets in only a
// request with a token of the issuer (index.ts).

import { type CallToolResult, fromJsonSchema, McpServer } from "@modelcontextprotocol/server";

import type { Env, Settings } from "./env.ts";
import { list, publish, remote, ROOT_RULE, validRoot } from "./repos.ts";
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
    { description: "Lists the roots (the folders with aula.json) that the app keeps in git, with their branches." },
    async () => {
      const roots = await list(env.ARTIFACTS);
      if (roots.length === 0)
        return answer("The app keeps no root yet. Call remote with a new root name to make one.", false);
      return answer(
        roots.map(({ root, branches }) => `${root}: ${branches.join(", ") || "no branch"}`).join("\n"),
        false,
      );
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
        "Moves main of a root to a pushed commit, as a fast-forward. If main moved since the branch started, it refuses: pull main, rebase the branch on it, push and publish again.",
      inputSchema: strings({ root: ROOT, commit: "The whole commit id (git rev-parse HEAD) of a pushed branch." }),
    },
    async ({ root, commit }) => {
      if (!validRoot(root)) return answer(ROOT_RULE, true);
      const result = await publish(env.ARTIFACTS, root, commit);
      if ("refused" in result) return answer(`publish refused: ${result.refused}`, true);
      return answer(`main of ${root} is ${result.main}`, false);
    },
  );
  return server;
}
