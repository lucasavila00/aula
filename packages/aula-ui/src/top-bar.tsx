// The top bar of the aula-cloud web app, as the bar of the Claude artifact viewer: at the left a
// home icon, the icon of the type of the page, the name of the page and one options button; at
// the right the avatar. It draws only the data that it gets.
//
// The options button opens the path of the page (each level a link), the actions of the page and
// the other projects. At 640 px or more it is Kumo's `DropdownMenu` below the button; below 640 px
// it is Kumo's `LayerDialog`, a bottom sheet with rows of 48 px. The bar has both buttons, and CSS
// shows the one of the width. The avatar opens the profile menu: who is signed in, the Code
// mode switch and, when the host has it, sign out.

import { DropdownMenu, LayerDialog, Switch } from "@cloudflare/kumo";
import { type KeyboardEvent, type MouseEvent, type ReactNode, useState } from "react";

import type { TopBarData, TopBarKind, TopBarLevel } from "./parsers.ts";

/** An action of the page in the menu: its label, what it does, and whether it is destructive or
 * not possible now. */
export interface TopBarAction {
  readonly label: string;
  readonly onSelect: () => void;
  readonly danger?: boolean | null | undefined;
  readonly disabled?: boolean | null | undefined;
}

/** What the bar shows, and what it does on a link, a rename, a sign-out or a code mode change. */
export interface TopBarProps {
  readonly data: TopBarData;
  /** The actions of the page, in the order of the menu. */
  readonly actions?: readonly TopBarAction[] | null | undefined;
  /** When the page can rename its name: a click on the name gives a text field. */
  readonly onRename?: ((name: string) => void) | null | undefined;
  /** Follows a link of the bar in the app (an Inertia visit). With no handler, a link loads the page. */
  readonly onNavigate?: ((href: string) => void) | null | undefined;
  readonly onSignOut?: (() => void) | null | undefined;
  readonly onCodeModeChange?: ((codeMode: boolean) => void) | null | undefined;
  /** When true, the bar fills the window. The side padding is the margin of the player. */
  readonly full?: boolean | null | undefined;
}

/** The word of each type of page, in the menu and as the name of its icon. */
const KIND_LABEL: { readonly [Kind in TopBarKind]: string } = {
  projects: "Projects",
  project: "Project",
  draft: "Draft",
  commit: "Commit",
  build: "Build",
  version: "Version",
  video: "Video",
};

/** The lines of each icon, on a 24 px box. */
const ICON_PATHS: { readonly [Name in TopBarKind | "home"]: readonly string[] } = {
  home: ["M4 10.5 12 4l8 6.5V19a1 1 0 0 1-1 1h-4.5v-5.5h-5V20H5a1 1 0 0 1-1-1z"],
  projects: ["M4 4h7v7H4z", "M13 4h7v7h-7z", "M4 13h7v7H4z", "M13 13h7v7h-7z"],
  project: ["M3.5 6.5a1 1 0 0 1 1-1h5l2 2.5h8a1 1 0 0 1 1 1V18a1 1 0 0 1-1 1h-15a1 1 0 0 1-1-1z"],
  draft: ["M15.5 4.5l4 4L9 19H5v-4z", "M13 7l4 4"],
  commit: ["M12 3v5.25", "M12 15.75V21", "M15.75 12a3.75 3.75 0 1 1-7.5 0 3.75 3.75 0 0 1 7.5 0"],
  build: ["M12 3 20 7.5v9L12 21l-8-4.5v-9z", "M4 7.5 12 12l8-4.5", "M12 12v9"],
  version: [
    "M3.5 4.5a1 1 0 0 1 1-1h7.1a1 1 0 0 1 .7.3l8.4 8.4a1 1 0 0 1 0 1.4l-7.1 7.1a1 1 0 0 1-1.4 0L3.8 12.3a1 1 0 0 1-.3-.7z",
    "M8.5 8.5h.01",
  ],
  video: ["M4.5 4.5h15a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1h-15a1 1 0 0 1-1-1v-13a1 1 0 0 1 1-1z", "M10 9v6l5-3z"],
};

export function Icon({ name, className }: { name: TopBarKind | "home"; className: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      aria-hidden="true"
      className={`flex-none ${className}`}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {ICON_PATHS[name].map((path) => (
        <path key={path} d={path} />
      ))}
    </svg>
  );
}

function Dots() {
  return (
    <svg viewBox="0 0 16 16" aria-hidden="true" className="size-4 flex-none fill-current">
      <circle cx="3.5" cy="8" r="1.25" />
      <circle cx="8" cy="8" r="1.25" />
      <circle cx="12.5" cy="8" r="1.25" />
    </svg>
  );
}

function Chevron() {
  return (
    <svg viewBox="0 0 16 16" aria-hidden="true" className="ml-auto size-4 flex-none text-kumo-subtle">
      <path d="m6 3.5 4.5 4.5L6 12.5" fill="none" stroke="currentColor" strokeWidth="1.5" />
    </svg>
  );
}

const FOCUS =
  "[:where(&)_:focus-visible]:outline-2 [:where(&)_:focus-visible]:outline-solid [:where(&)_:focus-visible]:outline-offset-2 [:where(&)_:focus-visible]:outline-kumo-brand";
/** A square button of the bar: the home icon and the options button. */
const ICON_BUTTON =
  "inline-flex size-8 flex-none cursor-pointer items-center justify-center rounded-md border-0 bg-transparent p-0 text-kumo-default no-underline hover:bg-kumo-tint data-popup-open:bg-kumo-tint";
/** A row of the menu: the classes that are added to Kumo's row. */
const MENU_ROW = "min-h-9 gap-3 px-3 text-[14px] leading-5";
/** A row of the sheet: 48 px, the full width of the sheet. */
const SHEET_ROW =
  "flex min-h-12 w-full cursor-pointer items-center gap-3 border-0 bg-transparent p-0 text-left text-[16px] leading-6 no-underline [font:inherit] disabled:cursor-default disabled:opacity-50";
/** The text of the "Switch project" label, in the menu and in the sheet. */
const GROUP_LABEL = "text-[12px] leading-4 font-medium text-kumo-subtle";

/** Follows a link in the app, unless a modifier key asks the browser for a new tab or window. */
function follow(event: MouseEvent, href: string, onNavigate: TopBarProps["onNavigate"]): void {
  if (onNavigate == null || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) {
    return;
  }
  event.preventDefault();
  onNavigate(href);
}

/** The name of the page: text, or a button that gives a text field when the page can rename it.
 * Enter saves the field, and Escape or a click out of it cancels. */
function Name({ name, onRename }: { name: string; onRename: TopBarProps["onRename"] }) {
  const [editing, setEditing] = useState(false);
  const text = "min-w-0 truncate text-[14px] leading-5 font-semibold text-kumo-strong";
  if (onRename == null) {
    return (
      <span className={text} aria-current="page">
        {name}
      </span>
    );
  }
  if (!editing) {
    return (
      <button
        type="button"
        className={`${text} -mx-1 cursor-text rounded-md border-0 bg-transparent px-1 py-0.5 [font:inherit] hover:bg-kumo-tint`}
        aria-current="page"
        aria-label={`Rename ${name}`}
        onClick={() => setEditing(true)}
      >
        {name}
      </button>
    );
  }
  const keys = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Enter") {
      const next = event.currentTarget.value.trim();
      setEditing(false);
      if (next !== "" && next !== name) onRename(next);
    } else if (event.key === "Escape") {
      setEditing(false);
    }
  };
  return (
    <input
      aria-label="Name"
      defaultValue={name}
      // The field shows on a click of the name: the person types the new name at once.
      ref={(field) => field?.focus()}
      onKeyDown={keys}
      onBlur={() => setEditing(false)}
      size={Math.max(4, name.length + 1)}
      className="h-8 max-w-80 min-w-0 rounded-md border border-kumo-brand bg-kumo-base px-2 text-[14px] leading-5 font-semibold text-kumo-strong focus-visible:outline-none"
    />
  );
}

/** The content of the menu: the path rows, the actions and the other projects. */
interface MenuContent {
  readonly path: readonly TopBarLevel[];
  readonly actions: readonly TopBarAction[];
  readonly data: TopBarData;
  readonly onNavigate: TopBarProps["onNavigate"];
}

/** The menu at 640 px or more: Kumo's DropdownMenu below the options button. */
function OptionsMenu({ path, actions, data, onNavigate }: MenuContent) {
  const last = path.length - 1;
  return (
    <DropdownMenu>
      {/* `render`: with one element as its child, Kumo's trigger renders that element. */}
      <DropdownMenu.Trigger
        render={<button type="button" className={`${ICON_BUTTON} max-[640px]:hidden`} aria-label="Options" />}
      >
        <Dots />
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Positioner align="start" sideOffset={6}>
          <DropdownMenu.Popup aria-label="Options" className="w-[320px] max-w-[calc(100vw-2rem)] font-app">
            {path.length > 0 && (
              <DropdownMenu.Group>
                {path.map((level, at) => (
                  <DropdownMenu.LinkItem
                    key={level.href}
                    href={level.href}
                    onClick={(event) => follow(event, level.href, onNavigate)}
                    aria-current={at === last ? "page" : undefined}
                    className={MENU_ROW}
                  >
                    <Icon name={level.kind} className="size-4 text-kumo-subtle" />
                    <span className={`min-w-0 truncate ${at === last ? "font-semibold" : "font-medium"}`}>
                      {level.name}
                    </span>
                    <span className="ml-auto flex-none pl-4 font-normal text-kumo-subtle">
                      {KIND_LABEL[level.kind]}
                    </span>
                  </DropdownMenu.LinkItem>
                ))}
              </DropdownMenu.Group>
            )}
            {actions.length > 0 && (
              <>
                {path.length > 0 && <DropdownMenu.Separator className="-mx-1.5 my-1.5" />}
                <DropdownMenu.Group>
                  {actions.map((action) => (
                    <DropdownMenu.Item
                      key={action.label}
                      variant={action.danger === true ? "danger" : "default"}
                      disabled={action.disabled === true}
                      onClick={action.onSelect}
                      className={MENU_ROW}
                    >
                      {action.label}
                    </DropdownMenu.Item>
                  ))}
                </DropdownMenu.Group>
              </>
            )}
            {(path.length > 0 || actions.length > 0) && <DropdownMenu.Separator className="-mx-1.5 my-1.5" />}
            <DropdownMenu.Group>
              <DropdownMenu.Label className={`px-3 pt-2 pb-1 ${GROUP_LABEL}`}>Switch project</DropdownMenu.Label>
              {data.projects.map((project) => (
                <DropdownMenu.LinkItem
                  key={project.href}
                  href={project.href}
                  onClick={(event) => follow(event, project.href, onNavigate)}
                  className={MENU_ROW}
                >
                  <span className="min-w-0 truncate">{project.name}</span>
                </DropdownMenu.LinkItem>
              ))}
              <DropdownMenu.LinkItem
                href={data.home}
                onClick={(event) => follow(event, data.home, onNavigate)}
                className={`${MENU_ROW} text-kumo-subtle!`}
              >
                All projects
                <Chevron />
              </DropdownMenu.LinkItem>
            </DropdownMenu.Group>
          </DropdownMenu.Popup>
        </DropdownMenu.Positioner>
      </DropdownMenu.Portal>
    </DropdownMenu>
  );
}

/** The menu below 640 px: Kumo's LayerDialog, a bottom sheet with the same rows, 48 px each. Kumo
 * requires a title: it names the sheet for a screen reader, and the class of the portal hides its
 * row, as the design has the grab handle and then the rows. A swipe down, a tap out of the sheet
 * or Escape closes it. */
function OptionsSheet({
  path,
  actions,
  data,
  onNavigate,
  portal,
}: MenuContent & { readonly portal: HTMLDivElement | null | undefined }) {
  const [open, setOpen] = useState(false);
  const last = path.length - 1;
  const go = (event: MouseEvent, href: string) => {
    setOpen(false);
    follow(event, href, onNavigate);
  };
  return (
    <LayerDialog open={open} onOpenChange={setOpen}>
      <LayerDialog.Trigger className={`${ICON_BUTTON} min-[640px]:hidden`} aria-label="Options">
        <Dots />
      </LayerDialog.Trigger>
      <LayerDialog.Content {...(portal == null ? {} : { container: portal })}>
        <LayerDialog.Title>Options</LayerDialog.Title>
        <LayerDialog.Body>
          <nav aria-label="Options" className="flex flex-col pt-1 font-app">
            {path.map((level, at) => (
              <a
                key={level.href}
                href={level.href}
                onClick={(event) => go(event, level.href)}
                aria-current={at === last ? "page" : undefined}
                className={`${SHEET_ROW} text-kumo-default`}
              >
                <Icon name={level.kind} className="size-[18px] text-kumo-subtle" />
                <span className={`min-w-0 truncate ${at === last ? "font-semibold" : "font-medium"}`}>
                  {level.name}
                </span>
                <span className="ml-auto flex-none pl-4 text-kumo-subtle">{KIND_LABEL[level.kind]}</span>
              </a>
            ))}
            {actions.length > 0 && (
              <>
                {path.length > 0 && <LayerDialog.Separator className="my-2" />}
                {actions.map((action) => (
                  <button
                    key={action.label}
                    type="button"
                    disabled={action.disabled === true}
                    onClick={() => {
                      setOpen(false);
                      action.onSelect();
                    }}
                    className={`${SHEET_ROW} ${action.danger === true ? "text-kumo-danger" : "text-kumo-default"}`}
                  >
                    {action.label}
                  </button>
                ))}
              </>
            )}
            {(path.length > 0 || actions.length > 0) && <LayerDialog.Separator className="my-2" />}
            <p className={`m-0 pt-3 pb-1 text-[13px]! ${GROUP_LABEL}`}>Switch project</p>
            {data.projects.map((project) => (
              <a
                key={project.href}
                href={project.href}
                onClick={(event) => go(event, project.href)}
                className={`${SHEET_ROW} text-kumo-default`}
              >
                <span className="min-w-0 truncate">{project.name}</span>
              </a>
            ))}
            <a href={data.home} onClick={(event) => go(event, data.home)} className={`${SHEET_ROW} text-kumo-subtle`}>
              All projects
              <Chevron />
            </a>
          </nav>
        </LayerDialog.Body>
      </LayerDialog.Content>
    </LayerDialog>
  );
}

/** The portal of the sheet, out of the bar: above the page. Its classes give the sheet the look of
 * the design: no title row (the grab handle, then the rows), a white sheet with round top corners
 * and no frame. */
const SHEET_PORTAL = [
  "relative z-50",
  "[&_div:has(>div>h2)]:hidden",
  "[&_[role=dialog]>div]:rounded-t-2xl [&_[role=dialog]>div]:bg-kumo-base [&_[role=dialog]>div]:p-0 [&_[role=dialog]>div]:pb-2 [&_[role=dialog]>div]:ring-0",
  "[&_[role=dialog]>div>div>div]:ring-0",
].join(" ");

/** The avatar and its profile menu, or the link to sign in. */
function Profile({ data, onSignOut, onCodeModeChange }: TopBarProps) {
  if (data.user == null) {
    return data.signIn != null ? (
      <a
        className="inline-flex h-8 items-center rounded-md px-3 text-kumo-default no-underline hover:bg-kumo-tint"
        href={data.signIn}
      >
        Sign in
      </a>
    ) : null;
  }
  return (
    <DropdownMenu>
      <DropdownMenu.Trigger
        className="inline-flex size-7 flex-none cursor-pointer items-center justify-center rounded-full border-0 bg-kumo-brand p-0 text-[12px] leading-none font-semibold text-white uppercase"
        aria-label={data.user}
      >
        {data.user.slice(0, 1)}
      </DropdownMenu.Trigger>
      {/* Portal, Positioner and Popup, not Content: the name of the menu goes on the popup. */}
      <DropdownMenu.Portal>
        <DropdownMenu.Positioner align="end" sideOffset={6}>
          <DropdownMenu.Popup aria-label="Profile" className="min-w-[220px] font-app">
            <DropdownMenu.Group>
              <DropdownMenu.Label className="flex flex-col gap-0.5">
                <span className="wrap-anywhere text-kumo-strong">{data.user}</span>
                {data.email != null && data.email !== "" && data.email !== data.user && (
                  <span className="wrap-anywhere font-normal text-kumo-subtle">{data.email}</span>
                )}
              </DropdownMenu.Label>
            </DropdownMenu.Group>
            <DropdownMenu.Separator />
            {/* A menu item that holds Kumo's Switch. The switch has no handler and no tab stop: a
                click on it goes up to the item, and the item (click, Space or Enter) changes the
                mode once. On, the switch has aula's accent, not Kumo's blue. */}
            <DropdownMenu.Item
              aria-label="Code mode"
              closeOnClick={false}
              className="justify-between gap-4"
              onClick={() => onCodeModeChange?.(!data.codeMode)}
            >
              Code mode
              <Switch
                size="sm"
                checked={data.codeMode}
                tabIndex={-1}
                aria-label="Code mode"
                className="aria-checked:bg-kumo-brand aria-checked:ring-kumo-brand"
              />
            </DropdownMenu.Item>
            {onSignOut == null ? null : (
              <>
                <DropdownMenu.Separator />
                <DropdownMenu.Item onClick={onSignOut}>Sign out</DropdownMenu.Item>
              </>
            )}
          </DropdownMenu.Popup>
        </DropdownMenu.Positioner>
      </DropdownMenu.Portal>
    </DropdownMenu>
  );
}

export function TopBar(props: TopBarProps): ReactNode {
  const { data, actions, onRename, onNavigate, full } = props;
  const page = data.path.at(-1);
  if (page == null) throw new Error("the top bar has no page: its path is empty");
  // The home pages have no path in the menu: they are the list of the projects.
  const path = page.kind === "projects" ? [] : data.path;
  const content: MenuContent = { path, actions: actions ?? [], data, onNavigate };
  const [portal, setPortal] = useState<HTMLDivElement | null | undefined>(null);
  // Below 600 px the player has no side margin. From 600 px it has 24 px. From 1100 px the
  // player starts 12 px from the left, and the playlist ends at the right edge of the window.
  const inner = full
    ? "flex h-12 w-full items-center gap-3 px-0 medium:px-aula-6 wide:pr-0 wide:pl-aula-3"
    : "mx-auto flex h-12 w-full max-w-[1360px] items-center gap-3 px-10 upto640:px-4";
  return (
    <>
      <header
        className={`aula-top-bar w-full border-b border-kumo-line bg-kumo-base font-app text-[14px] leading-5 font-medium text-kumo-default ${FOCUS}`}
      >
        <div className={inner}>
          <nav className={`${full ? "" : "-ml-2 "}flex min-w-0 flex-1 items-center gap-2`} aria-label="Page">
            <a
              className={`${ICON_BUTTON} mr-1`}
              href={data.home}
              aria-label="Projects"
              onClick={(event) => follow(event, data.home, onNavigate)}
            >
              <Icon name="home" className="size-[18px]" />
            </a>
            <span role="img" aria-label={KIND_LABEL[page.kind]} className="inline-flex flex-none text-kumo-default">
              <Icon name={page.kind} className="size-4" />
            </span>
            <Name key={page.name} name={page.name} onRename={onRename} />
            <OptionsMenu {...content} />
            <OptionsSheet {...content} portal={portal} />
          </nav>
          <div className="ml-auto flex flex-none items-center">
            <Profile {...props} />
          </div>
        </div>
      </header>
      <div ref={setPortal} className={SHEET_PORTAL} />
    </>
  );
}

export { Parsers, type TopBarData, type TopBarKind, type TopBarLevel, type TopBarProject } from "./parsers.ts";
