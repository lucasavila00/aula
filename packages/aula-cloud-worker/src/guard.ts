// The guard of /git/<repository>.git: git's smart HTTP to the git repository of an aula repository
// in Artifacts, with the token of the user. A push starts with its reference update requests, one
// pkt-line for each ref that it changes ("<old> <new> <ref>"), then the pack. The git of a project
// only grows (ADR 31): the guard refuses the whole push when it updates more than one ref, names
// main or a ref that is not a draft (refs/heads/), deletes a draft, or moves a draft to a commit
// that does not have its head in its history (a force push, or a new draft on a name that is
// taken). To see the history of an update, it reads the commits of the pack (pack.ts), and the
// repository only for a commit that the pack does not have. It also refuses a new commit whose
// committer email is not the email of the person of its write token. Else it sends the push to
// Artifacts as it is. When Artifacts accepts a push, the guard writes each new head in the cache of
// git and asks the Pipeline of the first build pipeline of its commit to accept it, so that `list` shows the
// draft before the Workflow `Build` starts. The first push of a branch names the draft from the
// subject of its first new commit (drafts.ts).
// A request with two Authorization headers (a clone that keeps a token, and a `-c` with another)
// gets a git ERR answer that says how to keep one.

import type { Capabilities } from "@beff/diy";
import { type BindingsCapability, type FetchCapability, isoTime, type WallClockCapability } from "./capabilities.ts";
import { refMoved } from "./cache.ts";
import { nameDraft } from "./drafts.ts";
import { text } from "./env.ts";
import { archivedRepository, pipelineIdOf, type PipelineStart } from "./records.ts";
import { type PackCommit, packCommits } from "./pack.ts";
import { descends, MAIN, repository as openRepository, tokenEmail, validRepository } from "./repos.ts";
import { concat, FLUSH, pkt } from "./pkt.ts";

const PROTECTED = "main is protected: push a draft, then publish";
/** Why the guard refuses a push of more than one ref. */
const ONE_DRAFT = "push one draft at a time: git push origin <draft>";
/** The id of no commit: the old side of a new ref, the new side of a deletion. */
const ZERO = "0".repeat(40);
const BRANCH = "refs/heads/";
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
  readonly old: string;
  readonly next: string;
  readonly ref: string;
}

/** The headers of a request that go to Artifacts. The Authorization header carries the repo token
 * of git: `Bearer <the full token>` from the `http.extraHeader` config of `remote`. */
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

/** The message of a git reply to a request with two Authorization headers. */
function twoTokensMessage(repository: string, app: URL): string {
  return `this request has two Authorization headers. A clone keeps one token: call the tool remote of aula-cloud with the repository "${repository}", then run: git config http.${app.origin}/git/.extraHeader "Authorization: Bearer <the new token>" (it replaces the old one), and do not also pass -c`;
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

/** The start of a push: its commands, the features (capabilities) of the client, the bytes read,
 * and the offset after the flush of the commands. */
interface PushStart {
  readonly commands: readonly Command[];
  readonly features: readonly string[];
  readonly read: Uint8Array;
  readonly end: number;
}

/** Why the guard refuses a command before it reads the pack, or null. */
function refusedRef({ ref, next }: Command): string | null | undefined {
  if (ref === MAIN) return PROTECTED;
  if (!ref.startsWith(BRANCH)) return "push a draft: a ref of refs/heads/";
  if (next === ZERO) return "a draft is never deleted: close it in the app";
  return null;
}

/** Why the guard refuses a move of a draft that does not keep its head. */
const notAppend = (ref: string): string => {
  const draft = ref.slice(BRANCH.length);
  return `the draft ${draft} has commits that this push does not have: merge them (git pull --no-rebase) and push again, or push to a new name, for example ${draft}-2`;
};

/** The message of a refused push whose commit has another committer email than the token's. */
function wrongCommitter(commit: string, committer: string, email: string): string {
  return `commit ${commit.slice(0, 7)} has the committer ${committer}, but this token is for ${email}.\nRun: git config user.email ${email}, then amend the commit and push again.`;
}

/** A git receive-pack answer with an ERR pkt-line, in the side band when the client asked for
 * it: git prints the message as "fatal: remote error: <message>", lines included. */
function pushError(features: readonly string[], message: string): Response {
  const error = pkt(`ERR ${message}\n`);
  const sideBand = features.find((one) => one === "side-band-64k" || one === "side-band");
  let body = error;
  if (sideBand != null) {
    const size = sideBand === "side-band-64k" ? 65515 : 995;
    const parts: Uint8Array[] = [];
    for (let at = 0; at < error.length; at += size) {
      parts.push(pkt(concat([Uint8Array.of(1), error.subarray(at, at + size)])));
    }
    body = concat([...parts, FLUSH]);
  }
  return new Response(body, {
    headers: { "Content-Type": "application/x-git-receive-pack-result", "Cache-Control": "no-cache" },
  });
}

/** Why the commits of a push are refused, or null. A commit must have the token's email as its
 * committer. A thin pack can keep a new commit as a delta of a commit that it does not have: such
 * a commit cannot be read here, so every commit of a ref that the pack does not have must already
 * be in the repository; else the push is refused. */
async function refusedCommits(
  commands: readonly Command[],
  commits: ReadonlyMap<string, PackCommit>,
  email: string,
  inRepository: (commit: string) => Promise<boolean>,
): Promise<string | null | undefined> {
  for (const [commit, parsed] of commits) {
    if (parsed.committer !== email) return wrongCommitter(commit, parsed.committer, email);
  }
  const seen = new Set<string>();
  const stack = commands.flatMap(({ next }) => (next === ZERO ? [] : [next]));
  for (let commit = stack.pop(); commit != null; commit = stack.pop()) {
    if (seen.has(commit)) continue;
    seen.add(commit);
    const parsed = commits.get(commit);
    if (parsed != null) {
      stack.push(...parsed.parents);
      continue;
    }
    if (!(await inRepository(commit))) {
      return `commit ${commit.slice(0, 7)} of this push could not be read: push again as a normal git push`;
    }
  }
  return null;
}

/** The rest of a body after the bytes read. */
async function rest(read: Uint8Array, reader: ReadableStreamDefaultReader<Uint8Array>): Promise<Uint8Array> {
  const parts = [read];
  for (;;) {
    const { value, done } = await reader.read();
    if (done) return concat(parts);
    parts.push(value);
  }
}

/** The offset of the pack in a push: after the flush of the commands, and after the push options
 * when the client sends them. */
function packOffset(body: Uint8Array, { end, features }: PushStart): number {
  if (!features.includes("push-options")) return end;
  let at = end;
  while (at + 4 <= body.length) {
    const length = parseInt(decoder.decode(body.subarray(at, at + 4)), 16);
    at += length === 0 ? 4 : length;
    if (length === 0) return at;
  }
  return at;
}

/** The commits that keep `old` in the history of `next`, from the commits of the pack and, for a
 * commit that the pack does not have, from the repository. */
async function keepsHead(
  { old, next }: Command,
  commits: ReadonlyMap<string, PackCommit>,
  inRepository: (commit: string) => Promise<boolean>,
): Promise<boolean> {
  const outside = new Set<string>();
  const seen = new Set<string>();
  const stack = [next];
  while (stack.length > 0) {
    const commit = stack.pop() ?? "";
    if (seen.has(commit)) continue;
    seen.add(commit);
    const parents = commits.get(commit)?.parents;
    if (parents == null) outside.add(commit);
    else stack.push(...parents);
  }
  if (outside.has(old)) return true;
  for (const commit of outside) if (await inRepository(commit)) return true;
  return false;
}

/** The pkt-lines of `bytes`, with no flush: the payload of each. */
function pktLines(bytes: Uint8Array): Uint8Array[] {
  const lines: Uint8Array[] = [];
  let at = 0;
  while (at + 4 <= bytes.length) {
    const length = parseInt(decoder.decode(bytes.subarray(at, at + 4)), 16);
    if (length === 0) {
      at += 4;
      continue;
    }
    if (Number.isNaN(length) || length < 4 || at + length > bytes.length) break;
    lines.push(bytes.subarray(at + 4, at + length));
    at += length;
  }
  return lines;
}

/** The refs that the report of a receive-pack answer accepts ("ok <ref>"). With a side band, the
 * report is in band 1. */
export function acceptedRefs(answer: Uint8Array, features: readonly string[]): string[] {
  const sideBand = features.some((one) => one === "side-band-64k" || one === "side-band");
  const report = sideBand
    ? concat(
        pktLines(answer)
          .filter((line) => line[0] === 1)
          .map((line) => line.subarray(1)),
      )
    : answer;
  return pktLines(report)
    .map((line) => decoder.decode(line).replace(/\n$/, ""))
    .filter((line) => line.startsWith("ok "))
    .map((line) => line.slice(3));
}

/** The first new commit of a push: the oldest commit of the first-parent chain of `next` that the
 * pack has. A commit that the pack does not have is already in the repository. */
function firstNewCommit(next: string, commits: ReadonlyMap<string, PackCommit>): string {
  let current = next;
  for (;;) {
    const parsed = commits.get(current);
    const parent = parsed?.parents[0];
    if (parsed == null || parent == null || !commits.has(parent)) return current;
    current = parent;
  }
}

/** The name of a draft from the subject of its first push: the first new commit of the pack, or
 * the commit itself when the push has no new commit. Empty when it has no subject. */
async function pushedDraftName(
  repo: ArtifactsRepo,
  next: string,
  commits: ReadonlyMap<string, PackCommit>,
): Promise<string> {
  const first = firstNewCommit(next, commits);
  const packed = commits.get(first)?.subject.trim();
  if (packed != null && packed !== "") return packed;
  const read = await repo.readCommit(first);
  return read?.message.split("\n")[0]?.trim() ?? "";
}

/** Writes each draft that a push moved to a new commit, as Artifacts accepted it: its head in the
 * cache of git, the name of a new draft (from the subject of its first new commit), and asks the
 * Pipeline of the first `build` pipeline of its commit to accept it (`accepted`, with a deadline of 2
 * minutes). The Workflow `Build` of the push event then runs that pipeline. */
async function pushAccepted(
  capabilities: Capabilities<WallClockCapability | BindingsCapability>,
  repository: string,
  commands: readonly Command[],
  accepted: readonly string[],
  email: string,
  repo: ArtifactsRepo,
  commits: ReadonlyMap<string, PackCommit>,
): Promise<void> {
  const now = isoTime(capabilities.clock.wall());
  for (const { ref, old, next } of commands) {
    if (next === ZERO || !accepted.includes(ref)) continue;
    const branch = ref.slice(BRANCH.length);
    await refMoved(capabilities, repository, ref, next, now);
    if (old === ZERO) {
      const subject = await pushedDraftName(repo, next, commits);
      await nameDraft(capabilities, repository, branch, subject === "" ? branch : subject);
    }
    const input: PipelineStart = {
      kind: "build",
      repository,
      branch,
      commit: next,
      pushedBy: email,
    };
    await capabilities.bindings.PIPELINE.getByName(pipelineIdOf(input, 1)).accept(input, now);
  }
}

export async function guard(
  capabilities: Capabilities<FetchCapability | WallClockCapability | BindingsCapability>,
  request: Request,
  repository: string,
  path: string,
): Promise<Response> {
  if (!validRepository(repository) || !SERVICES.has(path)) return text(404, "not a git URL of aula-cloud");
  // Two headers come joined with ", "; a token has no comma.
  if (request.headers.get("authorization")?.includes(",") === true) {
    return gitError(request, path, twoTokensMessage(repository, new URL(request.url)));
  }
  if ((await archivedRepository(capabilities, repository)) != null) {
    return gitError(request, path, `the repository ${repository} is archived`);
  }
  using repo = await openRepository(capabilities, repository);
  if (repo == null) return text(404, `there is no repository ${repository}: call the tool remote`);
  const upstream = (await repo.info()).remote;
  const headers = artifactHeaders(request);
  let body: ReadableStream<Uint8Array> | Uint8Array | null | undefined = request.body;
  let push: { readonly start: PushStart; readonly email: string } | null | undefined = null;
  let commits: ReadonlyMap<string, PackCommit> = new Map();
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
    const refused = new Map<string, string>();
    if (start.commands.length > 1) {
      for (const command of start.commands) refused.set(command.ref, ONE_DRAFT);
      await reader.cancel();
      return refuse(start, refused);
    }
    for (const command of start.commands) {
      const reason = refusedRef(command);
      if (reason != null) refused.set(command.ref, reason);
    }
    if (refused.size > 0) {
      await reader.cancel();
      return refuse(start, refused);
    }
    const moves = start.commands.filter(({ old, next }) => old !== ZERO && old !== next);
    const adds = start.commands.filter(({ old, next }) => next !== ZERO && old !== next);
    const email = await tokenEmail(capabilities, headers.get("authorization"));
    if (email != null) push = { start, email };
    headers.delete("content-length");
    if (start.commands.length === 0 || (moves.length === 0 && (email == null || adds.length === 0))) {
      // The body goes on in chunks, as git sends a large push.
      body = replay(start.read, reader);
    } else {
      const whole = await rest(start.read, reader);
      commits = await packCommits(whole.subarray(packOffset(whole, start)));
      if (email != null && adds.length > 0) {
        const wrong = await refusedCommits(start.commands, commits, email, async (commit) => {
          return (await repo.readCommit(commit)) != null;
        });
        if (wrong != null) return pushError(start.features, wrong);
      }
      if (moves.length > 0) {
        for (const move of moves) {
          if (!(await keepsHead(move, commits, (commit) => descends(repo, move.old, commit)))) {
            refused.set(move.ref, notAppend(move.ref));
          }
        }
        if (refused.size > 0) return refuse(start, refused);
      }
      body = whole;
    }
  }
  const url = new URL(request.url);
  const answer = await capabilities.http(upstream + path + url.search, {
    method: request.method,
    headers,
    body,
    redirect: "manual",
  });
  if (push == null || answer.status !== 200) return gitResponse(answer, request, path, repository);
  // The report of a push is small: read it whole to see which refs Artifacts accepted.
  const report = new Uint8Array(await answer.arrayBuffer());
  const accepted = acceptedRefs(report, push.start.features);
  await pushAccepted(capabilities, repository, push.start.commands, accepted, push.email, repo, commits);
  // The bytes read are decoded and whole: their old encoding and length no longer hold.
  const sent = new Headers(answer.headers);
  sent.delete("content-encoding");
  sent.delete("content-length");
  return new Response(report, { status: answer.status, headers: sent });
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
    if (length === 0) return { commands, features, read, end: at + 4 };
    if (length < 5 || !(await fill(length))) return null;
    let line = decoder.decode(read.subarray(at + 4, at + length)).replace(/\n$/, "");
    at += length;
    const nul = line.indexOf("\0");
    if (nul >= 0) {
      features = line.slice(nul + 1).split(" ");
      line = line.slice(0, nul);
    }
    if (line.startsWith("shallow ") || line.startsWith("push-cert")) continue;
    const [old, next, ref] = line.split(" ");
    if (old == null || next == null || ref == null) return null;
    commands.push({ old, next, ref });
  }
}

/** The answer of receive-pack that refuses each command of a push, with the reason of each
 * refused ref, so that git shows "! [remote rejected] HEAD -> main (main is protected: push a
 * draft, then publish)". An HTTP error would show only "RPC failed". */
function refuse({ commands, features }: PushStart, refused: ReadonlyMap<string, string>): Response {
  const report = concat([
    pkt("unpack ok\n"),
    ...commands.map((command) =>
      pkt(`ng ${command.ref} ${refused.get(command.ref) ?? "another ref of this push is refused"}\n`),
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
