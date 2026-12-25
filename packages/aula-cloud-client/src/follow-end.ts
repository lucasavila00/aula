// The window that follows the end of a text that grows, as the log of GitHub does. No React.

/** The space below the end of the text, in pixels. */
const SPACE = 16;

/** Whether the window follows the end of one text. For `useSyncExternalStore`. */
export interface EndFollower {
  /** The `ref` of the text that grows. The next text goes on as this one was. */
  readonly text: (text: HTMLElement | null | undefined) => () => void;
  /** Whether the person scrolled, and the end of the text is not in the window. */
  readonly lost: () => boolean;
  readonly subscribe: (changed: () => void) => () => void;
  /** Goes to the end and follows again. */
  readonly follow: () => void;
}

/** How far the end is below the window. */
const below = (end: HTMLElement): number =>
  end.getBoundingClientRect().bottom + SPACE - end.ownerDocument.documentElement.clientHeight;

/** While the end of the text is in the window, each new line keeps it there. A person who scrolls up stops that, and
 * starts it again at the end. */
export function endFollower(): EndFollower {
  const changes = new Set<() => void>();
  let text: HTMLElement | null | undefined;
  let following = false;
  let scrolled = false;
  let lost = false;
  const update = (): void => {
    const now = text != null && scrolled && !following;
    if (now === lost) return;
    lost = now;
    for (const changed of changes) changed();
  };
  const toEnd = (): void => {
    if (text != null) text.ownerDocument.defaultView?.scrollBy(0, Math.max(0, below(text)));
  };
  return {
    text: (next) => {
      const view = next?.ownerDocument.defaultView;
      if (next == null || view == null) return () => {};
      text = next;
      let last = view.scrollY;
      const onScroll = (): void => {
        scrolled = true;
        if (below(next) <= 1) following = true;
        else if (view.scrollY < last) following = false;
        last = view.scrollY;
        update();
      };
      // It runs one time at the start too.
      const grows = new view.ResizeObserver(() => {
        if (following) toEnd();
        else following = below(next) <= 1;
        update();
      });
      grows.observe(next);
      view.addEventListener("scroll", onScroll, { passive: true });
      return () => {
        grows.disconnect();
        view.removeEventListener("scroll", onScroll);
        if (text === next) text = null;
        update();
      };
    },
    lost: () => lost,
    subscribe: (changed) => {
      changes.add(changed);
      return () => {
        changes.delete(changed);
      };
    },
    follow: () => {
      following = true;
      toEnd();
      update();
    },
  };
}
