// The squash commit of a publish (ADR 31): one commit on main, with the previous main as its only
// parent, the tree of the draft (or of its merge with main), the message of `versionMessage`, the
// publisher as its author and aula-cloud as its committer. The Worker writes its bytes; a
// Container that merges only gives the tree, and must store these same bytes.

import type { Squashed, Version } from "aula-cloud-core";

import { concat } from "./pkt.ts";
import type { HistoryCommit } from "./repos.ts";

const hex = (bytes: Uint8Array): string => Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");

/** The id of a git object: the SHA-1 of its header and its bytes. */
export async function objectId(type: string, bytes: Uint8Array): Promise<string> {
  const header = new TextEncoder().encode(`${type} ${String(bytes.length)}\0`);
  return hex(new Uint8Array(await crypto.subtle.digest("SHA-1", concat([header, bytes]))));
}

/** A name or an email for a git identity: no `<`, `>` or line end. */
const identity = (text: string): string => text.replace(/[<>\r\n]/g, "").trim();

/** The bytes of the squash commit. `user` is the email or the subject of the publisher: an email
 * is the author's email; a subject gets `@<app host>`. */
export function squashBytes(options: {
  readonly tree: string;
  readonly main: string | null | undefined;
  readonly user: string;
  readonly app: URL;
  readonly seconds: number;
  readonly message: string;
}): Uint8Array {
  const name = identity(options.user);
  const email = name.includes("@") ? name : `${name}@${options.app.hostname}`;
  const when = `${String(options.seconds)} +0000`;
  const lines = [
    `tree ${options.tree}`,
    ...(options.main == null ? [] : [`parent ${options.main}`]),
    `author ${name} <${email}> ${when}`,
    `committer aula-cloud <aula-cloud@${options.app.hostname}> ${when}`,
    "",
    options.message,
  ];
  return new TextEncoder().encode(lines.join("\n"));
}

/** A pack of one whole object (not a delta). */
export async function onePack(type: "commit", bytes: Uint8Array): Promise<Uint8Array> {
  const header = Uint8Array.of(0x50, 0x41, 0x43, 0x4b, 0, 0, 0, 2, 0, 0, 0, 1);
  // The type and the size: 3 bits of type and 4 bits of size, then 7 bits of size a byte.
  const typeCode = { commit: 1 }[type];
  const entry: number[] = [];
  let size = bytes.length;
  let byte = (typeCode << 4) | (size & 0x0f);
  size >>= 4;
  while (size > 0) {
    entry.push(byte | 0x80);
    byte = size & 0x7f;
    size >>= 7;
  }
  entry.push(byte);
  const deflated = new Uint8Array(
    await new Response(new Blob([bytes]).stream().pipeThrough(new CompressionStream("deflate"))).arrayBuffer(),
  );
  const body = concat([header, Uint8Array.from(entry), deflated]);
  return concat([body, new Uint8Array(await crypto.subtle.digest("SHA-1", body))]);
}

/** Where a publish starts from: the newest version whose commit of main or whose source is in the
 * history of the draft commit. The merge base of the publish is that commit (git's own merge base
 * would make a draft conflict with its own earlier squash); null when no version is. */
export function publishBase(
  versions: readonly Version[],
  history: ReadonlyMap<string, HistoryCommit>,
): { readonly version: Version; readonly commit: string } | null | undefined {
  for (const version of versions) {
    if (history.has(version.commit)) return { version, commit: version.commit };
    if (history.has(version.source)) return { version, commit: version.source };
  }
  return null;
}

/** The commits that a publish squashes: those of the history of the draft commit that the base
 * does not have and that are no version, oldest first. */
export function squashedOf(
  history: ReadonlyMap<string, HistoryCommit>,
  base: string | null | undefined,
  versions: readonly Version[],
): Squashed[] {
  const old = new Set<string>(versions.map(({ commit }) => commit));
  const next = base == null ? [] : [base];
  for (let oid = next.pop(); oid != null; oid = next.pop()) {
    if (old.has(oid) && oid !== base) continue;
    old.add(oid);
    next.push(...(history.get(oid)?.parents ?? []));
  }
  return [...history.entries()]
    .filter(([oid]) => !old.has(oid))
    .toSorted(([, a], [, b]) => a.time - b.time)
    .map(([commit, { subject }]) => ({ commit, subject }));
}
