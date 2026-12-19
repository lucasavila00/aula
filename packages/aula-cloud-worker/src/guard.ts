// The guard of /git/<repository>.git: git's smart HTTP to the git repository of an aula repository
// in Artifacts, with the token of the user. A push starts with its reference update requests, one
// pkt-line for each branch that it changes ("<old> <new> refs/heads/<branch>"). The guard reads
// only these lines, and refuses the whole push when one names main. Else it streams the push to
// Artifacts as it is.

import { type Env, text } from "./env.ts";
import { archivedRepository } from "./records.ts";
import { MAIN, repository as openRepository, validRepository } from "./repos.ts";
import { concat, FLUSH, pkt } from "./pkt.ts";

const PROTECTED = "main is protected: push a branch, then publish";
/** The headers that go to Artifacts. */
const FORWARD = [
  "authorization",
  "content-type",
  "content-length",
  "content-encoding",
  "accept",
  "git-protocol",
  "user-agent",
];
const SERVICES = new Set(["/info/refs", "/git-upload-pack", "/git-receive-pack"]);
const decoder = new TextDecoder();

interface Command {
  readonly ref: string;
}

/** The headers of a request that go to Artifacts. The Authorization header carries the repo token
 * of git: `Bearer <the full token>` from the `http.extraHeader` config of `remote`, or Basic from
 * a git URL with a token in it. */
export function artifactHeaders(request: Request): Headers {
  const headers = new Headers();
  for (const name of FORWARD) {
    const value = request.headers.get(name);
    if (value != null) headers.set(name, value);
  }
  return headers;
}

/** The message of a git reply when Artifacts refuses the token of git. */
function expiredMessage(repository: string, app: URL): string {
  return `the aula-cloud token of this clone expired. Call the tool remote of aula-cloud with the repository "${repository}", then run: git config http.${app.origin}/git/.extraHeader "Authorization: Bearer <the new token>"`;
}

/** A git service answer with an ERR pkt-line: git prints it as "fatal: remote error: <message>"
 * for a clone, fetch or push. */
function gitError(request: Request, path: string, message: string): Response {
  const url = new URL(request.url);
  const service =
    path === "/git-receive-pack" || url.searchParams.get("service") === "git-receive-pack"
      ? "receive-pack"
      : "upload-pack";
  const kind = path === "/info/refs" ? "advertisement" : "result";
  return new Response(pkt(`ERR ${message}\n`), {
    headers: {
      "Content-Type": `application/x-git-${service}-${kind}`,
      "Cache-Control": "no-cache",
    },
  });
}

/** The status, body and headers that git sees. When Artifacts answers 401 (an expired or wrong
 * token), the guard answers as a git service with an ERR pkt-line: git prints it as
 * "fatal: remote error: <message>" for a clone, fetch or push. Other answers pass through. */
export async function gitResponse(
  answer: Response,
  request: Request,
  path: string,
  repository: string,
): Promise<Response> {
  if (answer.status !== 401) return new Response(answer.body, { status: answer.status, headers: answer.headers });
  await answer.body?.cancel();
  return gitError(request, path, expiredMessage(repository, new URL(request.url)));
}

/** The start of a push: its commands, the features (capabilities) of the client, and the bytes read. */
interface PushStart {
  readonly commands: readonly Command[];
  readonly features: readonly string[];
  readonly read: Uint8Array;
}

export async function guard(request: Request, env: Env, repository: string, path: string): Promise<Response> {
  if (!validRepository(repository) || !SERVICES.has(path)) return text(404, "not a git URL of aula-cloud");
  if ((await archivedRepository(env.DB, repository)) != null) {
    return gitError(request, path, `the repository ${repository} is archived`);
  }
  let upstream: string;
  {
    using repo = await openRepository(env.ARTIFACTS, repository);
    if (repo == null) return text(404, `there is no repository ${repository}: call the tool remote`);
    upstream = (await repo.info()).remote;
  }
  const headers = artifactHeaders(request);
  let body = request.body;
  if (request.method === "POST" && path === "/git-receive-pack" && body != null) {
    if (headers.get("content-encoding") === "gzip") {
      body = body.pipeThrough(new DecompressionStream("gzip"));
      headers.delete("content-encoding");
      headers.delete("content-length");
    }
    const reader = body.getReader();
    const start = await pushStart(reader);
    if (start == null) {
      await reader.cancel();
      return text(400, "this is not a git push");
    }
    if (start.commands.some((command) => command.ref === MAIN)) {
      await reader.cancel();
      return refuse(start);
    }
    // The body goes on in chunks, as git sends a large push.
    headers.delete("content-length");
    body = replay(start.read, reader);
  }
  const url = new URL(request.url);
  const answer = await fetch(upstream + path + url.search, {
    method: request.method,
    headers,
    body,
    redirect: "manual",
  });
  return gitResponse(answer, request, path, repository);
}

/** The bytes that the guard read, then the rest as it comes. */
function replay(read: Uint8Array, reader: ReadableStreamDefaultReader<Uint8Array>): ReadableStream<Uint8Array> {
  return new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(read);
    },
    async pull(controller) {
      const { value, done } = await reader.read();
      if (done) controller.close();
      else controller.enqueue(value);
    },
    cancel(reason) {
      return reader.cancel(reason);
    },
  });
}

/** Reads the pkt-lines of a push up to its flush (0000), or null when the body is not a push. A
 * body of only 0000 (git's probe before a large push) has no command. */
async function pushStart(reader: ReadableStreamDefaultReader<Uint8Array>): Promise<PushStart | null | undefined> {
  let read = new Uint8Array(0);
  let at = 0;
  const commands: Command[] = [];
  let features: string[] = [];
  const fill = async (n: number): Promise<boolean> => {
    while (read.length - at < n) {
      const { value, done } = await reader.read();
      if (done) return false;
      read = concat([read, value]);
    }
    return true;
  };
  for (;;) {
    if (!(await fill(4))) return null;
    const hex = decoder.decode(read.subarray(at, at + 4));
    if (!/^[0-9a-f]{4}$/.test(hex)) return null;
    const length = parseInt(hex, 16);
    if (length === 0) return { commands, features, read };
    if (length < 5 || !(await fill(length))) return null;
    let line = decoder.decode(read.subarray(at + 4, at + length)).replace(/\n$/, "");
    at += length;
    const nul = line.indexOf("\0");
    if (nul >= 0) {
      features = line.slice(nul + 1).split(" ");
      line = line.slice(0, nul);
    }
    if (line.startsWith("shallow ") || line.startsWith("push-cert")) continue;
    const ref = line.split(" ")[2];
    if (ref == null) return null;
    commands.push({ ref });
  }
}

/** The answer of receive-pack that refuses each command, so that git shows
 * "! [remote rejected] HEAD -> main (main is protected: push a branch, then publish)". An HTTP
 * error would show only "RPC failed". */
function refuse({ commands, features }: PushStart): Response {
  const report = concat([
    pkt("unpack ok\n"),
    ...commands.map((command) =>
      pkt(`ng ${command.ref} ${command.ref === MAIN ? PROTECTED : "the push names main: push this branch alone"}\n`),
    ),
    FLUSH,
  ]);
  let body = report;
  const sideBand = features.find((one) => one === "side-band-64k" || one === "side-band");
  if (sideBand != null) {
    const size = sideBand === "side-band-64k" ? 65515 : 995;
    const parts: Uint8Array[] = [];
    for (let at = 0; at < report.length; at += size) {
      parts.push(pkt(concat([Uint8Array.of(1), report.subarray(at, at + size)])));
    }
    body = concat([...parts, FLUSH]);
  }
  return new Response(body, {
    headers: { "Content-Type": "application/x-git-receive-pack-result", "Cache-Control": "no-cache" },
  });
}
