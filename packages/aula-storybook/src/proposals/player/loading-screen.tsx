// The loading screen: the frame of the dialog, the bar, and one row for each thing that loads. The
// rows, the texts and the share of the bar are those of the player's own model of its splash. It has
// only plain HTML and classes, because it shows before any script of the page.
import { progress, type Row, rows, type SplashState, status } from "../../../../aula-player/src/splash/model.ts";
import { STRINGS, WORDS } from "./data.ts";
import { Frame } from "./frame.tsx";

type Mode = Row["mode"] | "failed";

const RING = "box-border block size-4 rounded-full border-2";

/** The mark of a row: a circle that waits, a ring that turns, a check, or a cross. */
function Mark({ mode }: { readonly mode: Mode }) {
  if (mode === "waiting") return <span aria-hidden="true" className={`${RING} border-kumo-interact`} />;
  if (mode === "loading") {
    return (
      <span
        aria-hidden="true"
        className={`${RING} animate-ring border-kumo-interact border-t-kumo-brand border-r-kumo-brand motion-reduce:animate-none`}
      />
    );
  }
  return (
    <svg
      viewBox="0 0 16 16"
      aria-hidden="true"
      className={`size-4 fill-none stroke-current stroke-2 ${mode === "failed" ? "text-kumo-danger" : "text-accent"}`}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={mode === "failed" ? "M3.5 3.5l9 9M12.5 3.5l-9 9" : "M2.5 8.5l3.5 3.5 7.5-8"} />
    </svg>
  );
}

function Stages({ stages }: { readonly stages: readonly { label: string; mode: Mode; detail: string }[] }) {
  return (
    <ul className="m-0 grid list-none grid-cols-[auto_auto_minmax(0,1fr)] items-center gap-x-3 gap-y-3 p-0">
      {stages.map(({ label, mode, detail }) => (
        <li key={label} className="contents">
          <Mark mode={mode} />
          <span className={mode === "waiting" ? "text-kumo-subtle" : "font-medium"}>{label}</span>
          <span className={`tabular-nums ${mode === "failed" ? "text-kumo-danger" : "text-kumo-subtle"}`}>
            {detail}
          </span>
        </li>
      ))}
    </ul>
  );
}

export function LoadingScreen({ state }: { readonly state: SplashState }) {
  return (
    <Frame role="status" title={status(state, STRINGS)}>
      <div className="mb-5 h-2 overflow-hidden rounded-full bg-kumo-fill">
        <div
          className="h-full rounded-full bg-kumo-brand transition-[width] duration-300 motion-reduce:transition-none"
          style={{ width: `${String(Math.max(2, progress(state) * 100))}%` }}
        />
      </div>
      <Stages stages={rows(state, STRINGS)} />
    </Frame>
  );
}

/** A file of the page did not load: the row of the app has the cross, and the button loads the page
 * again. The button is plain HTML with the look of Kumo's primary button. */
export function LoadingFailed({ state }: { readonly state: SplashState }) {
  return (
    <Frame
      role="alert"
      title={WORDS.didNotLoad}
      actions={
        <button
          type="button"
          className="ml-auto h-9 cursor-pointer rounded-lg border-0 bg-kumo-brand px-3 text-[14px] font-medium text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-kumo-brand"
        >
          {STRINGS.crash.reload}
        </button>
      }
    >
      <Stages
        stages={rows(state, STRINGS).map((row) =>
          row.name === "app" ? { ...row, mode: "failed", detail: WORDS.rowDidNotLoad } : row,
        )}
      />
    </Frame>
  );
}
