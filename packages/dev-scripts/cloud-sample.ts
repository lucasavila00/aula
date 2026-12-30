// `node packages/dev-scripts/cloud-sample.ts`: puts two sample videos in the aula-cloud of compose.yaml,
// and prints their links. Run it in a clone of this repository, after the steps 1 and 2 of docs/cloud/compose.md. It needs Node 24.4 or later and git,
// and no `pnpm install`.
//
// The sample is fixtures/first-video two times, with a voice of the speech server and with the voice of aula, in one draft
// of the project `aula-sample`. A second run makes no second sample: it prints the links of the one that is
// there.
//
// It uses only what each person who signs in has: the OAuth sign-in, the MCP server and git. It signs in as
// alice, the public test user of compose.yaml. It never prints the write token of git, and no file has it.
import { execFileSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { cpSync, mkdtempDisposableSync, readFileSync, writeFileSync } from "node:fs";
import { get } from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import process from "node:process";
import { setTimeout } from "node:timers/promises";
import { fileURLToPath } from "node:url";

const APP = "http://localhost:8787";
/** The organization that docs/cloud/compose.md makes. */
const ORG = `${APP}/acme`;
const PROJECT = "aula-sample";
const BRANCH = "sample";
/** The videos of the sample. The `localId` is also the folder. */
const VIDEOS = [
  {
    localId: "first-video-emma",
    linkId: "Zmlyc3QtdmlkZW8tZW1tYQ",
    title: "First video: Emma of the speech server",
    voice: "kokoro/emma",
  },
  {
    localId: "first-video-george",
    linkId: "Zmlyc3QtdmlkLWdlb3JnZQ",
    title: "First video: George of aula",
    voice: "aula/george",
  },
];
const ALICE = { username: "alice", password: "alice", email: "alice@example.com" };
/** The page that would get the code of the sign-in. Nothing listens there: the script reads the redirect. */
const REDIRECT = "http://127.0.0.1/callback";
const ROOT = fileURLToPath(new URL("../..", import.meta.url));

/** Waits for the app. It starts after the sign-in and the speech server (compose.yaml). */
async function appIsReady(): Promise<void> {
  const answers = () =>
    new Promise<boolean>((resolve) => {
      get(APP, (answer) => {
        answer.resume();
        resolve(true);
      }).on("error", () => resolve(false));
    });
  if (await answers()) return;
  console.log(`Waiting for ${APP}. The first start downloads the images and the voices.`);
  while (!(await answers())) await setTimeout(2000);
}

/** The JSON of an answer that must be a success. */
async function jsonOf(answer: Response): Promise<object> {
  const text = await answer.text();
  if (!answer.ok) throw new Error(`${answer.url}: HTTP ${String(answer.status)}\n${text}`);
  // The MCP server can answer with an event stream of one message.
  return Object(JSON.parse(/^data: (\{.*)$/m.exec(text)?.[1] ?? text));
}

/** The part of a page of the sign-in that `pattern` captures. */
async function partOf(answer: Response, pattern: RegExp): Promise<string> {
  const part = pattern.exec(await answer.text())?.[1];
  if (part == null) throw new Error(`${answer.url}: HTTP ${String(answer.status)}, and not the page of the sign-in`);
  return part;
}

/** A browser with cookies: follows each redirect, and stops at `REDIRECT`. */
function browser() {
  const cookies = new Map<string, Map<string, string>>();
  return async function visit(url: string, form?: Record<string, string> | null | undefined): Promise<Response> {
    const { host } = new URL(url);
    const jar = cookies.get(host) ?? new Map<string, string>();
    cookies.set(host, jar);
    const answer = await fetch(url, {
      redirect: "manual",
      headers: { Cookie: [...jar].map(([name, value]) => `${name}=${value}`).join("; "), Origin: new URL(url).origin },
      ...(form == null ? {} : { method: "POST", body: new URLSearchParams(form) }),
    });
    for (const cookie of answer.headers.getSetCookie()) {
      const [, name = "", value = ""] = /^([^=]+)=([^;]*)/.exec(cookie) ?? [];
      jar.set(name, value);
    }
    const next = answer.headers.get("location");
    if (next == null || next.startsWith(REDIRECT)) return answer;
    return visit(new URL(next, url).href);
  };
}

/** Signs in as an MCP client does, and gives the access token. */
async function signIn(): Promise<string> {
  const registered = await fetch(`${APP}/register`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      client_name: "the sample script",
      redirect_uris: [REDIRECT],
      token_endpoint_auth_method: "none",
    }),
  });
  const client = String(Reflect.get(await jsonOf(registered), "client_id"));
  const verifier = randomBytes(32).toString("base64url");
  const query = new URLSearchParams({
    response_type: "code",
    client_id: client,
    redirect_uri: REDIRECT,
    code_challenge: createHash("sha256").update(verifier).digest("base64url"),
    code_challenge_method: "S256",
    resource: `${APP}/mcp`,
  });
  const visit = browser();
  const consent = await visit(`${APP}/authorize?${query.toString()}`);
  const handle = await partOf(consent, /"handle":"([^"]+)"/);
  const login = await visit(`${APP}/authorize`, { handle, decision: "allow" });
  const action = await partOf(login, /<form[^>]* action="([^"]+)"/);
  const { username, password } = ALICE;
  const allowed = await visit(action.replaceAll("&amp;", "&"), { username, password });
  const code = new URL(allowed.headers.get("location") ?? REDIRECT).searchParams.get("code");
  if (code == null) throw new Error("the sign-in gave no code");
  const token = await fetch(`${APP}/token`, {
    method: "POST",
    body: new URLSearchParams({
      grant_type: "authorization_code",
      code,
      redirect_uri: REDIRECT,
      client_id: client,
      code_verifier: verifier,
    }),
  });
  return String(Reflect.get(await jsonOf(token), "access_token"));
}

/** The text of a tool of the MCP server. */
async function tool(access: string, name: string, args: object): Promise<string> {
  const answer = await fetch(`${APP}/mcp`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
      Authorization: `Bearer ${access}`,
    },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }),
  });
  const json = await jsonOf(answer);
  const result: unknown = Reflect.get(json, "result");
  const content: unknown = Reflect.get(Object(result), "content");
  const text: unknown = Array.isArray(content) ? Reflect.get(Object(content[0]), "text") : null;
  if (typeof text !== "string" || Reflect.get(Object(result), "isError") === true) {
    throw new Error(`the tool ${name} failed: ${typeof text === "string" ? text : JSON.stringify(json)}`);
  }
  return text;
}

/** What the tool `draft` says of the sample. */
const sampleOf = (access: string): Promise<string> =>
  tool(access, "draft", { address: `acme/${PROJECT}`, branch: BRANCH });

const jsonFile = (value: object): string => `${JSON.stringify(value, null, 2)}\n`;

/** Makes the files of the sample in `folder`. */
function writeSample(folder: string): void {
  const { version }: { version: string } = JSON.parse(
    readFileSync(path.join(ROOT, "packages/aula/package.json"), "utf8"),
  );
  const write = (file: string, text: string) => writeFileSync(path.join(folder, file), text);
  const fixture = path.join(ROOT, "fixtures/first-video");
  const { playlists: fixtures }: { playlists: { videos: { localId: string; chapters: string[] }[] }[] } = JSON.parse(
    readFileSync(path.join(ROOT, "fixtures/aula.json"), "utf8"),
  );
  const first = fixtures.flatMap(({ videos }) => videos).find(({ localId }) => localId === "first-video");
  if (first == null) throw new Error("fixtures/aula.json has no first-video");
  for (const { localId, voice } of VIDEOS) {
    cpSync(fixture, path.join(folder, localId), { recursive: true });
    const narration = { narrator: voice, prebuiltVoices: [voice] };
    write(`${localId}/theme.ts`, `export default ${JSON.stringify({ narration })};\n`);
  }
  write("theme.ts", 'export { method as default } from "@beff/aula-method";\n');
  const videos = VIDEOS.map(({ localId, title, linkId }) => ({
    localId,
    linkId,
    title,
    music: false,
    theme: `${localId}/theme.ts`,
    thumbnail: `${localId}/thumbnail.ts`,
    chapters: first.chapters.map((chapter) => chapter.replace("first-video", localId)),
  }));
  const playlists = [{ id: "sample", title: "Sample", videos }];
  write("aula.json", jsonFile({ language: "en", theme: "theme.ts", title: "Sample", playlists, cloud: APP }));
  const dependencies = { "@beff/aula": version, "@beff/aula-cli": version, "@beff/aula-method": version };
  write("package.json", jsonFile({ private: true, type: "module", dependencies }));
  write(".gitignore", "node_modules/\n");
  // A build runs `npm ci`, which needs the lock file.
  execFileSync("npm", ["install", "--package-lock-only", "--loglevel=error"], {
    cwd: folder,
    stdio: ["ignore", "ignore", "inherit"],
  });
}

/** Pushes the sample as a draft. Git gets the token from its environment: no file or command line has it. */
function pushSample(remote: string): void {
  const token = /Authorization: Bearer ([^"\s]+)"/.exec(remote)?.[1];
  if (token == null) throw new Error("the tool remote gave no write token");
  using temp = mkdtempDisposableSync(path.join(tmpdir(), "aula-sample-"));
  writeSample(temp.path);
  const env = {
    ...process.env,
    GIT_CONFIG_GLOBAL: "/dev/null",
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_CONFIG_COUNT: "3",
    GIT_CONFIG_KEY_0: `http.${ORG}/git/.extraHeader`,
    GIT_CONFIG_VALUE_0: `Authorization: Bearer ${token}`,
    GIT_CONFIG_KEY_1: "user.name",
    GIT_CONFIG_VALUE_1: ALICE.username,
    GIT_CONFIG_KEY_2: "user.email",
    GIT_CONFIG_VALUE_2: ALICE.email,
  };
  const git = (...args: string[]) => execFileSync("git", args, { cwd: temp.path, env, stdio: "inherit" });
  git("init", "--quiet", "--initial-branch", BRANCH);
  git("add", ".");
  git("commit", "--quiet", "--message", "Sample videos");
  git("push", "--quiet", `${ORG}/git/${PROJECT}.git`, BRANCH);
}

await appIsReady();
const access = await signIn();
const line = new RegExp(`^.* \\(acme/${PROJECT}\\): .*$`, "m").exec(await tool(access, "list", {}))?.[0];
// A project with no version and no draft: an earlier run stopped before its push.
if (line == null || line.includes("no version yet · 0 videos · 0 open drafts")) {
  console.log("Making the sample.");
  pushSample(await tool(access, "remote", { address: `acme/${PROJECT}`, ...(line == null ? { name: "Sample" } : {}) }));
}
let sample = await sampleOf(access);
while (/^ {2}(?:building|not built)/m.test(sample)) {
  console.log(/building: .*/.exec(sample)?.[0] ?? "building");
  await setTimeout(5000);
  sample = await sampleOf(access);
}
const links = VIDEOS.flatMap(({ localId, voice }) => {
  const link = new RegExp(`^ {4}\\S+ ${localId} .*: (http\\S+)$`, "m").exec(sample)?.[1];
  return link == null ? [] : [`${voice}: ${link}`];
});
if (links.length < VIDEOS.length) {
  console.error(`The sample does not have its videos:\n${sample}`);
  process.exit(1);
}
console.log(`\nSign in as ${ALICE.username}, with the password ${ALICE.password}.\n${links.join("\n")}`);
const draft = /draft page: (\S+)/.exec(sample)?.[1];
if (draft != null) console.log(`The draft: ${draft}`);
