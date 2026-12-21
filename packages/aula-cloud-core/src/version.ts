// A published version of a repository: one commit of `main` (ADR 31). Only Publish writes main,
// and each of its commits has a message of one fixed shape: a title, an empty line, then git
// trailers. `versionMessage` writes it and `parseVersion` reads it; nothing else reads or writes
// the message. A commit of main that `parseVersion` refuses is a defect of the app.

/** One commit of the draft that a version squashed: its id and its subject. */
export type Squashed = {
  readonly commit: string;
  readonly subject: string;
};

/** A published version: the number of the commit of main (1 is the first), its title, the draft
 * and the draft commit that was built and reviewed (`source`), who published it, the aula version
 * of its build, the draft commits that it squashed (oldest first), the time of the commit (ISO
 * 8601), and the commit of main. */
export type Version = {
  readonly number: number;
  readonly title: string;
  readonly draft: string;
  readonly source: string;
  readonly base: string | null | undefined;
  readonly publishedBy: string;
  readonly aula: string;
  readonly squashed: readonly Squashed[];
  readonly date: string;
  readonly commit: string;
};

/** What the message of a version holds: the version without what git gives (the commit, its
 * time and its number). */
export type VersionMessage = Omit<Version, "number" | "date" | "commit">;

/** A commit of main as git gives it: its id, its message and its committer time (ISO 8601). */
export type MainCommit = {
  readonly hash: string;
  readonly message: string;
  readonly date: string;
};

const COMMIT = /^[0-9a-f]{40}$/;
/** The trailers that each version has once, in this order. */
const ONCE = ["Draft", "Source", "Base", "Published-by", "Aula"] as const;
const SQUASHED = "Squashed";

/** One line of a trailer value: line ends become spaces. */
const oneLine = (text: string): string => text.replace(/\s*[\r\n]+\s*/g, " ").trim();

/** The message of the commit of main of a version. */
export function versionMessage(version: VersionMessage): string {
  const lines = [
    oneLine(version.title),
    "",
    `Draft: ${oneLine(version.draft)}`,
    `Source: ${version.source}`,
    `Base: ${version.base ?? "none"}`,
    `Published-by: ${oneLine(version.publishedBy)}`,
    `Aula: ${oneLine(version.aula)}`,
    ...version.squashed.map(({ commit, subject }) => `${SQUASHED}: ${[commit, oneLine(subject)].join(" ").trim()}`),
  ];
  return `${lines.join("\n")}\n`;
}

/** The version of a commit of main, the `number`-th from the first; or why its message is not the
 * message of a version. */
export function parseVersion(commit: MainCommit, number: number): Version | { readonly refused: string } {
  const no = (why: string) => ({ refused: `the commit ${commit.hash} of main is not a version: ${why}` });
  const lines = commit.message.replace(/\n+$/, "").split("\n");
  const [title, empty, ...trailers] = lines;
  if (title == null || oneLine(title) !== title || title === "") return no("it has no title line");
  if (empty !== "") return no("its title is not followed by an empty line");
  const once = new Map<string, string>();
  const squashed: Squashed[] = [];
  for (const line of trailers) {
    const match = /^([A-Za-z-]+): (.*)$/.exec(line);
    const key = match?.[1];
    const value = match?.[2];
    if (key == null || value == null || value === "") return no(`the line ${JSON.stringify(line)} is not a trailer`);
    if (key === SQUASHED) {
      const space = value.indexOf(" ");
      const id = space < 0 ? value : value.slice(0, space);
      if (!COMMIT.test(id)) return no(`${SQUASHED} has no commit id: ${JSON.stringify(value)}`);
      squashed.push({ commit: id, subject: space < 0 ? "" : value.slice(space + 1) });
      continue;
    }
    if (!(ONCE as readonly string[]).includes(key)) return no(`the trailer ${key} is unknown`);
    if (squashed.length > 0 || once.has(key)) return no(`the trailer ${key} is out of place`);
    once.set(key, value);
  }
  const [draft, source, base, publishedBy, aula] = ONCE.map((key) => once.get(key));
  if (draft == null || source == null || base == null || publishedBy == null || aula == null) {
    return no(`it needs the trailers ${ONCE.join(", ")}`);
  }
  if ([...once.keys()].join() !== ONCE.join()) return no(`its trailers are not in the order ${ONCE.join(", ")}`);
  if (!COMMIT.test(source)) return no("Source is not a commit id");
  if (number === 1 ? base !== "none" : !COMMIT.test(base))
    return no("Base must be none for the first version and a commit id for later versions");
  if (squashed.length === 0) return no(`it has no ${SQUASHED} trailer`);
  return {
    number,
    title,
    draft,
    source,
    base: base === "none" ? null : base,
    publishedBy,
    aula,
    squashed,
    date: commit.date,
    commit: commit.hash,
  };
}

/** The versions of a repository from the first-parent history of main, newest first (as `git log
 * --first-parent main` gives it): the newest is the number of commits. A commit that is not a
 * version throws: only the app writes main. */
export function versionsOf(log: readonly MainCommit[]): Version[] {
  return log.map((commit, at) => {
    const parsed = parseVersion(commit, log.length - at);
    if ("refused" in parsed) throw new Error(parsed.refused);
    return parsed;
  });
}
