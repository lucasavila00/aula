// What a version changes, as plain text: the videos and chapters (new, removed, changed,
// unchanged), and the script of each changed chapter, before and after. A reviewer who reads no
// code reads this section; it names videos and chapters by their titles and headings. Developer
// mode adds the ids and the hashes. The Worker gives the lines (changes.ts of aula-cloud-worker);
// this file only marks the changed words of a pair of lines.
import { Badge, Text } from "@cloudflare/kumo";
import { Link } from "@inertiajs/react";
import {
  changesLine,
  type ChapterChange,
  type Changes,
  type Check,
  type ScriptLine,
  type VideoChange,
} from "aula-cloud-core";
import type { ReactNode } from "react";

const STATE: { readonly [State in VideoChange["state"]]: string } = {
  new: "new",
  removed: "removed",
  changed: "changed",
  same: "unchanged",
};

const BADGE: { readonly [State in VideoChange["state"]]: "success" | "error" | "warning" | "neutral" } = {
  new: "success",
  removed: "error",
  changed: "warning",
  same: "neutral",
};

/** The label of an item: what the viewer hears, sees or plays. */
const LABEL: { readonly [Kind in ScriptLine["kind"]]: string } = {
  paragraph: "",
  say: "Says",
  show: "Shows",
  open: "Shows",
  embed: "Clip",
};

const MARK = { added: "+", removed: "-", same: " " } as const;
const short = (hash: string | null | undefined): string => (hash == null ? "—" : hash.slice(0, 7));

/** A second as m:ss. */
const clock = (seconds: number | null | undefined): string => {
  if (seconds == null) return "";
  const whole = Math.max(0, Math.floor(seconds));
  return `${String(Math.floor(whole / 60))}:${String(whole % 60).padStart(2, "0")}`;
};

/** The words of two texts, each marked when the other text does not have it (a longest common
 * subsequence of words). */
function markedWords(before: string, after: string): { before: ReactNode[]; after: ReactNode[] } {
  const a = before.split(/(\s+)/);
  const b = after.split(/(\s+)/);
  const table = Array.from({ length: a.length + 1 }, () => Array.from({ length: b.length + 1 }, () => 0));
  for (let i = a.length - 1; i >= 0; i -= 1) {
    for (let j = b.length - 1; j >= 0; j -= 1) {
      const row = table[i] ?? [];
      row[j] = a[i] === b[j] ? (table[i + 1]?.[j + 1] ?? 0) + 1 : Math.max(table[i + 1]?.[j] ?? 0, row[j + 1] ?? 0);
    }
  }
  const left: ReactNode[] = [];
  const right: ReactNode[] = [];
  let i = 0;
  let j = 0;
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i] === b[j]) {
      left.push(a[i]);
      right.push(b[j]);
      i += 1;
      j += 1;
    } else if (j < b.length && (i >= a.length || (table[i]?.[j + 1] ?? 0) >= (table[i + 1]?.[j] ?? 0))) {
      right.push(
        <mark key={`a${String(j)}`} className="rounded-sm bg-kumo-success/20 text-inherit">
          {b[j]}
        </mark>,
      );
      j += 1;
    } else {
      left.push(
        <mark key={`r${String(i)}`} className="rounded-sm bg-kumo-danger/20 text-inherit">
          {a[i]}
        </mark>,
      );
      i += 1;
    }
  }
  return { before: left, after: right };
}

/** One line of a script: its mark, its second, its label and its text. */
function Line({ line, text }: { line: ScriptLine; text?: ReactNode | null | undefined }) {
  const tone =
    line.change === "added"
      ? "text-kumo-success"
      : line.change === "removed"
        ? "text-kumo-danger"
        : "text-kumo-default";
  const label = LABEL[line.kind];
  const timing = (line.kind === "show" || line.kind === "open") && line.timing != null ? ` (${line.timing})` : "";
  return (
    <div
      className={`grid grid-cols-[1.25rem_3rem_3.5rem_minmax(0,1fr)] gap-x-2 font-mono text-[13px] leading-5 ${tone}`}
    >
      <span aria-hidden="true">{MARK[line.change]}</span>
      <span className="text-kumo-subtle">{clock(line.seconds)}</span>
      <span className="text-kumo-subtle">{label}</span>
      <span className={line.kind === "paragraph" ? "font-semibold" : ""}>
        <span className="sr-only">{line.change === "same" ? "" : `${line.change}: `}</span>
        {text ?? line.text}
        {timing}
      </span>
    </div>
  );
}

/** The lines of a chapter: a removed line and an added line of the same kind, one after the other,
 * show their changed words. */
function Lines({ lines }: { lines: readonly ScriptLine[] }) {
  const rows: ReactNode[] = [];
  for (let at = 0; at < lines.length; at += 1) {
    const line = lines[at];
    const next = lines[at + 1];
    if (line == null) continue;
    if (line.change === "removed" && next?.change === "added" && next.kind === line.kind) {
      const words = markedWords(line.text, next.text);
      rows.push(
        <Line key={at} line={line} text={words.before} />,
        <Line key={at + 1} line={next} text={words.after} />,
      );
      at += 1;
      continue;
    }
    rows.push(<Line key={at} line={line} />);
  }
  return <div className="flex flex-col gap-0.5 pl-4">{rows}</div>;
}

function Chapter({ chapter, developerMode }: { chapter: ChapterChange; developerMode: boolean }) {
  return (
    <li className="flex flex-col gap-1" aria-label={`Chapter ${chapter.heading}`}>
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-medium text-kumo-strong">{chapter.heading}</span>
        <span className="text-kumo-subtle">— {STATE[chapter.state]}</span>
        {developerMode && <code className="text-[12px] text-kumo-subtle">{chapter.id}</code>}
        {developerMode && chapter.state === "changed" && (
          <code className="text-[12px] text-kumo-subtle">
            {short(chapter.fingerprint.before)} → {short(chapter.fingerprint.after)}
          </code>
        )}
      </div>
      {chapter.state === "changed" && chapter.lines == null && (
        <p className="pl-4 text-kumo-subtle">The same words and moves. The picture or the timing changed.</p>
      )}
      {chapter.lines != null && chapter.state !== "same" && <Lines lines={chapter.lines} />}
    </li>
  );
}

function Video({ video, developerMode }: { video: VideoChange; developerMode: boolean }) {
  return (
    <section aria-label={`Changes of ${video.title}`} className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <Text variant="heading">{video.title}</Text>
        <Badge variant={BADGE[video.state]}>{STATE[video.state]}</Badge>
        {developerMode && <code className="text-[12px] text-kumo-subtle">{video.id}</code>}
        {video.link != null && (
          <Link className="ml-auto text-sm underline" href={video.link}>
            {video.state === "removed" ? "Watch the published version" : "Watch this version"}
          </Link>
        )}
      </div>
      {video.whole && (
        <p className="text-kumo-subtle">
          Each chapter changed. The usual cause is a change to shared code, to the theme or to the kit.
        </p>
      )}
      {video.head.changed && (
        <p className="text-kumo-subtle">
          The title, the description, the voice, the music, the title card or the thumbnail changed.
          {developerMode && (
            <code className="ml-2 text-[12px]">
              {short(video.head.before)} → {short(video.head.after)}
            </code>
          )}
        </p>
      )}
      <ul className="flex flex-col gap-3">
        {video.chapters.map((chapter) => (
          <Chapter key={chapter.id} chapter={chapter} developerMode={developerMode} />
        ))}
      </ul>
    </section>
  );
}

/** What a version changes from its base: `base` names the base (the published version when it is
 * absent; with developer mode on, its commit). A build that runs or failed has one line. */
export function VideoChanges({
  changes,
  check,
  developerMode,
  base,
}: {
  changes: Changes | null | undefined;
  check: Check;
  developerMode: boolean;
  base?: string | null | undefined;
}) {
  if (check.state !== "passed") {
    return (
      <section aria-label="Changes" className="flex flex-col gap-2">
        <Text variant="heading">Changes</Text>
        <p className="text-kumo-subtle">The changes show when the build passes.</p>
      </section>
    );
  }
  if (changes == null) return null;
  const name =
    developerMode && changes.base != null ? (
      <code>{short(changes.base)}</code>
    ) : (
      (base ?? (changes.base == null ? "nothing: every video is new" : "the published version"))
    );
  const moved = changes.videos.filter(({ state }) => state !== "same");
  const same = changes.videos.filter(({ state }) => state === "same");
  return (
    <section aria-label="Changes" className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <Text variant="heading">Changes from {name}</Text>
        <p>{changesLine(changes)}</p>
        {changes.aula != null && (
          <p className="text-kumo-subtle">
            Built with aula {changes.aula.to}, was {changes.aula.from}. Each chapter counts as changed.
          </p>
        )}
      </div>
      {moved.map((video) => (
        <Video key={video.id} video={video} developerMode={developerMode} />
      ))}
      {same.length > 0 && <p className="text-kumo-subtle">{same.map(({ title }) => title).join(", ")} — unchanged</p>}
    </section>
  );
}
