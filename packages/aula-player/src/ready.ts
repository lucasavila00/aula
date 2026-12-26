// The ready rule of the player (#1033): the parts of the video that play at once. The seek bar shows them, and the player
// starts on them. One rule, so the bar never says "ready" where the player waits.

/** A part of the video, from video second `start` to `end`. */
export interface Span {
  start: number;
  end: number;
}

/** The ready parts of the video with the chapters `chapters`: each part plays at once after a seek into it. A part is
 * ready when the scene of its chapter is loaded (`loaded`, by index) and its sound is made (`pieces`, in order). */
export function readyParts(
  chapters: readonly { start: { seconds: number }; end: { seconds: number } }[],
  loaded: readonly unknown[],
  pieces: readonly { part: Span }[],
): Span[] {
  const scenes = joined(
    chapters.flatMap(({ start, end }, i) => (loaded[i] == null ? [] : { start: start.seconds, end: end.seconds })),
  );
  const sounds = joined(pieces.map(({ part }) => part));
  return scenes.flatMap((one) =>
    sounds
      .map(({ start, end }) => ({ start: Math.max(start, one.start), end: Math.min(end, one.end) }))
      .filter(({ start, end }) => start < end),
  );
}

/** `parts`, in order, with each part that starts at the end of the one before it joined to it. */
function joined(parts: readonly Span[]): Span[] {
  const spans: Span[] = [];
  for (const part of parts) {
    const last = spans.at(-1);
    if (last?.end === part.start) last.end = part.end;
    else spans.push({ ...part });
  }
  return spans;
}

/** Where the ready part from video second `from` ends: the end of the ready part that has it, or
 * `from` when it is not in a ready part. */
export function readyEnd(parts: readonly Span[], from: number): number {
  for (const { start, end } of parts) if (start <= from && from < end) return end;
  return from;
}
