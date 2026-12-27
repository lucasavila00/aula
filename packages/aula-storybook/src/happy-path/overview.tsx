// All the stories of a happy path on one page, in order, each with its name. Each step is the story
// itself in a frame, so it has its own window (its width, its menus, its URL) and is not a copy.
import { storyNameFromExport, toId } from "storybook/internal/csf";

import type { SettingValues } from "../../../aula-player/src/settings.ts";

/** The mode of the page: light or dark. */
export type Mode = SettingValues["mode"];

/** The URL of the page of the story `name` (its export) of `title`, in `mode`. */
export const storyUrl = (title: string, name: string, mode: Mode): string =>
  `iframe.html?id=${toId(title, storyNameFromExport(name))}&viewMode=story&globals=mode:${mode}`;

/** Makes `frame` as high as its page, and at least as high as the window. */
function fit(frame: HTMLIFrameElement): void {
  const root = frame.contentDocument?.getElementById("storybook-root");
  if (root == null) return;
  new ResizeObserver(() => {
    frame.style.height = `max(100dvh, ${String(Math.ceil(root.getBoundingClientRect().height))}px)`;
  }).observe(root);
}

export function StorySteps({
  title,
  steps,
  mode,
}: {
  readonly title: string;
  /** The stories of the folder by the names of their exports, in order. */
  readonly steps: Readonly<Record<string, { readonly name: string }>>;
  readonly mode: Mode;
}) {
  return (
    <ol className="m-0 flex list-none flex-col gap-8 p-0">
      {Object.entries(steps).map(([step, { name }], at) => (
        <li key={step}>
          <h2 className="m-0 p-4 text-lg font-semibold">
            {at + 1}. {name}
          </h2>
          <iframe
            key={mode}
            title={name}
            src={storyUrl(title, step, mode)}
            onLoad={(event) => fit(event.currentTarget)}
            className="block h-dvh w-full border-0"
          />
        </li>
      ))}
    </ol>
  );
}

/** The mode of the toolbar, from the globals of a story. */
export const modeOf = (globals: Readonly<Record<string, unknown>>): Mode =>
  globals["mode"] === "dark" ? "dark" : "light";
