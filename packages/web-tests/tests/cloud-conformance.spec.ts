import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtempDisposable, readdir, readFile } from "node:fs/promises";
import * as http from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import process from "node:process";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";

import { expect } from "@playwright/test";

import {
  allowClient,
  APP,
  SPACE,
  installImages,
  ISSUER,
  listening,
  LOW_LIMITS,
  registerClient,
  signIn,
  test,
} from "../cloud-setup.ts";

// The official MCP tests (`@modelcontextprotocol/conformance`) against the Docker images of aula-cloud: its
// OAuth server (the command `authorization`) and its MCP server (the command `server`).

const PROGRAM = fileURLToPath(import.meta.resolve("@modelcontextprotocol/conformance/dist/index.js"));

/** The last version of the MCP specification with a handshake, and the first with none. */
const VERSIONS = ["2025-11-25", "2026-07-28"];

/** The port where the command `authorization` waits for the browser. */
const CALLBACK_PORT = "8790";

const LIMITS = { ...LOW_LIMITS, mcpToolCallsPerPersonPerHour: 1000 };

/** Why some checks do not apply to aula-cloud, and those checks (`<scenario>:<check>`). Every other check must
 * pass, and a check of this list that passes fails the test. */
const DO_NOT_APPLY: Readonly<Record<string, readonly string[]>> = {
  "Each check calls a tool, by its name, that only the example server of the package has: cloud.spec.ts checks the texts and the refusals of the tools of aula-cloud.":
    ["tools-call-simple-text:tools-call-simple-text", "tools-call-error:tools-call-error"],
  "The tools of aula-cloud give only text and data: no image, sound or resource.": [
    "tools-call-image:tools-call-image",
    "tools-call-audio:tools-call-audio",
    "tools-call-embedded-resource:tools-call-embedded-resource",
    "tools-call-mixed-content:tools-call-mixed-content",
  ],
  "Each tool of aula-cloud answers at once: none sends its progress.": [
    "tools-call-with-progress:tools-call-with-progress",
  ],
  "No tool of aula-cloud has a schema with `$defs`, or a parameter that the client also sends as a header.": [
    "json-schema-2020-12:json-schema-2020-12-tool-found",
    "http-custom-header-server-validation:sep-2243-server-no-xmcp-tool",
    "http-custom-header-server-validation:sep-2243-server-decode-base64",
    "http-custom-header-server-validation:sep-2243-server-validate-param-match",
    "http-custom-header-server-validation:sep-2243-server-reject-invalid-param-chars",
    "http-custom-header-server-validation:sep-2243-server-reject-param-mismatch",
  ],
  "aula-cloud never asks the client for input (a form, a text of its model, its folders), so it needs no capability of the client.":
    [
      "tools-call-sampling:tools-call-sampling",
      "tools-call-elicitation:tools-call-elicitation",
      "elicitation-sep1034-defaults:elicitation-sep1034-general",
      "elicitation-sep1330-enums:elicitation-sep1330-general",
      "server-stateless:sep-2575-server-rejects-undeclared-capability",
      "server-stateless:sep-2575-missing-capability-http-400",
      "server-stateless:sep-2575-http-server-no-independent-requests-on-stream",
      "input-required-result-basic-elicitation:sep-2322-elicitation-incomplete",
      "input-required-result-basic-sampling:sep-2322-sampling-incomplete",
      "input-required-result-basic-list-roots:sep-2322-list-roots-incomplete",
      "input-required-result-request-state:sep-2322-request-state-incomplete",
      "input-required-result-multiple-input-requests:sep-2322-multiple-inputs-incomplete",
      "input-required-result-multi-round:sep-2322-multi-round-r1",
      "input-required-result-missing-input-response:sep-2322-missing-response-rerequests",
      "input-required-result-non-tool-request:sep-2322-non-tool-incomplete",
      "input-required-result-result-type:sep-2322-result-type-included",
      "input-required-result-tampered-state:sep-2322-reject-tampered-state",
      "input-required-result-capability-check:sep-2322-respect-client-capabilities",
      "input-required-result-ignore-extra-params:sep-2322-ignore-unexpected-params",
    ],
  "aula-cloud sends no log messages to the client, and does not declare the capability `logging`.": [
    "logging-set-level:logging-set-level",
    "tools-call-with-logging:tools-call-with-logging",
    "server-stateless:sep-2575-server-no-log-without-loglevel",
  ],
  "aula-cloud completes no arguments, and does not declare the capability `completions`.": [
    "completion-complete:completion-complete",
  ],
  "aula-cloud has no prompts, and does not declare the capability `prompts`.": [
    "prompts-list:prompts-list",
    "prompts-get-simple:prompts-get-simple",
    "prompts-get-with-args:prompts-get-with-args",
    "prompts-get-embedded-resource:prompts-get-embedded-resource",
    "prompts-get-with-image:prompts-get-with-image",
    "caching:sep-2549-prompts-list-caching-hints",
  ],
  "The one resource of aula-cloud is the view of its cards, and each check reads a resource that only the example server of the package has.":
    [
      "resources-read-text:resources-read-text",
      "resources-read-binary:resources-read-binary",
      "resources-templates-read:resources-templates-read",
    ],
  "The tools and the resource change only with a new version of aula-cloud, so it declares no subscriptions and no list changes.":
    [
      "resources-subscribe:resources-subscribe",
      "resources-unsubscribe:resources-unsubscribe",
      "server-stateless:sep-2575-server-sends-subscription-ack",
      "server-stateless:sep-2575-server-tags-subscription-id",
      "server-stateless:sep-2575-server-honors-notification-filter",
      "server-stateless:sep-2575-server-sends-prompts-list-changed-on-subscription",
      "server-stateless:sep-2575-server-sends-tools-list-changed-on-subscription",
    ],
  "aula-cloud keeps no MCP session, which the specification permits, so a client has no stream to open again.": [
    "server-sse-multiple-streams:server-sse-multiple-streams-session",
    "server-sse-polling:server-sse-polling-session",
    "server-sse-polling:server-sse-priming-event",
    "server-sse-polling:server-sse-retry-field",
  ],
  "A client registers at /register: the metadata says that a client ID is not the URL of a document, which the specification recommends and does not require.":
    ["authorization-server-metadata-endpoint:authorization-server-metadata-cimd"],
  "DPoP is an optional extension, and the metadata of aula-cloud does not declare it.": [
    "dpop:sep-1932-as-metadata-alg-values",
    "dpop:sep-1932-as-no-none-alg",
    "dpop:sep-1932-as-token-binding",
  ],
};

interface Check {
  id: string;
  status: string;
  errorMessage?: string | null | undefined;
}

/** Runs `conformance` with `args`, and gives each line that it prints to `onLine`. Gives the checks that did
 * not pass (`<scenario>:<check>`) with their messages. */
async function conformance(args: readonly string[], onLine: (line: string) => void): Promise<Map<string, string>> {
  await using out = await mkdtempDisposable(join(tmpdir(), "aula-conformance-"));
  const child = spawn(process.execPath, [PROGRAM, ...args, "-o", out.path], {
    stdio: ["ignore", "pipe", "inherit"],
    timeout: 120_000,
  });
  createInterface(child.stdout).on("line", onLine);
  await once(child, "close");
  const failed = new Map<string, string>();
  for (const folder of await readdir(out.path)) {
    const scenario = folder.replace(/^(authorization-)?server-/u, "").replace(/-\d{4}-\d\d-\d\dT.*$/u, "");
    const checks: Check[] = JSON.parse(await readFile(join(out.path, folder, "checks.json"), "utf8"));
    for (const { id, status, errorMessage } of checks) {
      if (status !== "SUCCESS" && status !== "INFO") failed.set(`${scenario}:${id}`, errorMessage ?? status);
    }
  }
  return failed;
}

/** The app behind a server that adds `token` to each request: the command `server` cannot send one. It gives
 * its own host and origin the names of the app, and leaves the others as they are. */
function withToken(token: string) {
  return http.createServer((asked, answer) => {
    const headers = { ...asked.headers, authorization: `Bearer ${token}` };
    const own = `127.0.0.1:${String(asked.socket.localPort)}`;
    if (headers.host === own) headers.host = new URL(APP).host;
    if (headers.origin === `http://${own}`) headers.origin = APP;
    const passed = http.request(`${APP}${asked.url ?? ""}`, { method: asked.method, headers }, (from) => {
      answer.writeHead(from.statusCode ?? 502, from.headers);
      from.pipe(answer);
    });
    passed.on("error", () => answer.destroy());
    answer.on("close", () => passed.destroy());
    asked.pipe(passed);
  });
}

test("the official MCP tests pass against the OAuth server and the MCP server", async ({ context, cloud }) => {
  test.setTimeout(180_000);
  await using temp = await mkdtempDisposable(join(tmpdir(), "aula-cloud-conformance-"));
  const installed = await installImages(temp.path, ISSUER, LIMITS, null);
  await cloud.issuer;
  await using _stopped = await installed.start();

  // The command prints the URL of the sign-in, and waits for the browser at its callback.
  const name = "the conformance tests";
  const callback = `http://127.0.0.1:${CALLBACK_PORT}/callback`;
  const client = await registerClient(name, callback);
  const printed = Promise.withResolvers<string>();
  const oauth = ["authorization", "--url", SPACE, "--client-id", client, "--resource", `${SPACE}/mcp`];
  const [failed] = await Promise.all([
    conformance([...oauth, "--port", CALLBACK_PORT], (line) => {
      if (line.trim().startsWith(`${SPACE}/authorize?`)) printed.resolve(line.trim());
    }),
    printed.promise.then((url) => allowClient(context, url, name, callback)),
  ]);

  const { access } = await signIn(context);
  await using proxy = await listening(withToken(access));
  for (const version of VERSIONS) {
    const mcp = ["server", "--url", `${proxy.url}/acme/mcp`, "--suite", "all", "--spec-version", version];
    for (const [check, message] of await conformance(mcp, () => undefined)) failed.set(check, message);
  }

  const known = Object.values(DO_NOT_APPLY).flat();
  const problems = [...failed].filter(([check]) => !known.includes(check));
  expect(problems).toEqual([]);
  expect(known.filter((check) => !failed.has(check))).toEqual([]);
});
