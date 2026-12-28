// The banner of a state, on the page of a draft, of a version, of a commit, of a run and of a video.
import { Banner, Loader } from "@cloudflare/kumo";
import { WarningCircleIcon } from "@phosphor-icons/react";
import type { ReactNode } from "react";

/** The color of the title and of the icon of a `StateBanner`. */
export const TONE_COLOR = {
  error: "text-kumo-danger",
  alert: "text-kumo-warning",
  default: "text-kumo-info",
} as const;

/** `building`: the server prepares the videos, and the icon is a spinner. On a phone, the action is below the text. */
export function StateBanner({
  tone,
  building,
  action,
  children,
}: {
  readonly tone: keyof typeof TONE_COLOR;
  readonly building?: boolean | null | undefined;
  readonly action?: ReactNode | null | undefined;
  readonly children: ReactNode;
}) {
  return (
    <Banner
      role="status"
      variant={tone}
      className="text-[14px] leading-5 text-kumo-default upto640:[&>div]:flex-col upto640:[&>div]:items-start"
      icon={
        building === true ? (
          <span aria-hidden="true" className={`mt-0.5 block shrink-0 ${TONE_COLOR[tone]}`}>
            <Loader size="sm" />
          </span>
        ) : (
          <WarningCircleIcon size={16} aria-hidden="true" className={`mt-0.5 shrink-0 ${TONE_COLOR[tone]}`} />
        )
      }
      description={<span className="wrap-anywhere">{children}</span>}
      action={action}
    />
  );
}

/** What a person reads when the videos of a revision or of a version are not ready. */
export const NOT_READY = {
  none: { tone: "default", title: "is not ready", why: null },
  queued: { tone: "default", title: "waits for its turn", why: null },
  running: { tone: "default", title: "is being prepared", why: null },
  failed: { tone: "error", title: "could not be prepared", why: null },
  stopped: { tone: "alert", title: "is not ready", why: "Its preparation stopped." },
  refused: { tone: "alert", title: "is not ready", why: "Too many changes came in one hour: retry later." },
} as const;
