// The React helpers of an Inertia app. A component gets the DIY bag as its `capabilities` prop.
// There is no React context, no effect and no manual memo (ADR 35). Inertia's router is I/O.

import { printErrors } from "@beff/client";
import type { Capabilities, Capability } from "@beff/diy";
import { type MouseEvent, type ReactNode, useState } from "react";

import { type App, type BodyOf, type Decl, href, type Link as LinkOf, type PropsOf } from "./index.ts";

/** The options of a visit or a post, as Inertia's router takes them. */
export type RouterOptions = Readonly<Record<string, unknown>>;

/** The visits and the actions of the app `D`. */
export interface Inertia<D extends Decl> {
  href(link: LinkOf<D>): string;
  visit(link: LinkOf<D>, options?: RouterOptions | null | undefined): void;
  post<Path extends keyof D["actions"] & string>(
    action: Path,
    body: BodyOf<D, Path>,
    options?: RouterOptions | null | undefined,
  ): Promise<void>;
}

/** The Inertia capability of the app `D`. */
export type InertiaCapability<D extends Decl> = Capability<"inertia", Inertia<D>>;

/** The part of Inertia's router that the capability uses. */
export interface Router {
  visit(url: string, options?: RouterOptions | null | undefined): void;
  post(url: string, data?: object | null | undefined, options?: RouterOptions | null | undefined): unknown;
}

/** The capability, over Inertia's router. Only the entry calls it. */
export function inertia<D extends Decl>(app: App<D>, router: Router): Inertia<D> {
  return {
    href: (link) => href(app, link),
    visit: (link, options) => {
      router.visit(href(app, link), options);
    },
    post: async (action, body, options) => {
      await router.post(action, typeof body === "object" && body != null ? body : {}, options);
    },
  };
}

type LinkProps<D extends Decl> = {
  readonly capabilities: Capabilities<InertiaCapability<D>>;
  readonly children?: ReactNode | null | undefined;
  readonly className?: string | null | undefined;
  readonly onClick?: ((event: MouseEvent<HTMLAnchorElement>) => void) | null | undefined;
} & LinkOf<D> &
  Omit<React.AnchorHTMLAttributes<HTMLAnchorElement>, "href" | "onClick">;

function plainClick(event: MouseEvent<HTMLAnchorElement>): boolean {
  return (
    event.button === 0 &&
    !event.metaKey &&
    !event.ctrlKey &&
    !event.shiftKey &&
    !event.altKey &&
    !event.defaultPrevented
  );
}

function isLink<D extends Decl>(value: object): value is LinkOf<D> {
  return "to" in value && typeof value.to === "string";
}

function linkOf<D extends Decl>(props: LinkProps<D>): LinkOf<D> {
  const params = "params" in props ? props.params : undefined;
  const search = "search" in props ? props.search : undefined;
  const link = {
    to: props.to,
    ...(params == null ? {} : { params }),
    ...(search == null ? {} : { search }),
  };
  if (!isLink<D>(link)) throw new Error(`the link of ${props.to} is not a link of the app`);
  return link;
}

const LINK_OWN = new Set(["capabilities", "children", "onClick", "params", "search", "to"]);

function anchorOf(props: object): Record<string, unknown> {
  const anchor: Record<string, unknown> = {};
  for (const [name, value] of Object.entries(props)) {
    if (!LINK_OWN.has(name)) anchor[name] = value;
  }
  return anchor;
}

/** An `<a>` with the `href` of the link. A plain click visits the page. */
export function Link<D extends Decl>(props: LinkProps<D>) {
  const link = linkOf(props);
  const path = props.capabilities.inertia.href(link);
  const anchor = anchorOf(props);
  const target = typeof anchor["target"] === "string" ? anchor["target"] : undefined;
  return (
    <a
      {...anchor}
      href={path}
      onClick={(event) => {
        props.onClick?.(event);
        if (!plainClick(event) || target === "_blank") return;
        event.preventDefault();
        props.capabilities.inertia.visit(link);
      }}
    >
      {props.children}
    </a>
  );
}

/** Posts the body of an action. `pending` is true until the answer came. */
export function useAction<D extends Decl, Path extends keyof D["actions"] & string>(
  capabilities: Capabilities<InertiaCapability<D>>,
  path: Path,
): {
  readonly submit: (body: BodyOf<D, Path>, options?: RouterOptions | null | undefined) => Promise<void>;
  readonly pending: boolean;
} {
  const [pending, setPending] = useState(false);
  return {
    pending,
    submit: async (body, options) => {
      setPending(true);
      await capabilities.inertia.post(path, body, options);
      setPending(false);
    },
  };
}

/** A visit from code. */
export function navigate<D extends Decl>(
  capabilities: Capabilities<InertiaCapability<D>>,
  link: LinkOf<D>,
  options?: RouterOptions | null | undefined,
): void {
  capabilities.inertia.visit(link, options);
}

type PageComponent<D extends Decl, Name extends keyof D["components"] & string> = (
  props: PropsOf<D, Name> & { readonly capabilities: Capabilities<InertiaCapability<D>> },
) => ReactNode;

function isPropsOf<D extends Decl, Name extends keyof D["components"] & string>(
  value: unknown,
): value is PropsOf<D, Name> & Record<string, unknown> {
  return typeof value === "object" && value != null;
}

function isComponentName<D extends Decl>(
  components: { readonly [Name in keyof D["components"] & string]: PageComponent<D, Name> },
  name: string,
): name is keyof D["components"] & string {
  return name in components;
}

/** The `resolve` of `createInertiaApp`. It checks the props of each page. */
export function resolve<D extends Decl>(
  capabilities: Capabilities<InertiaCapability<D>>,
  app: App<D>,
  components: { readonly [Name in keyof D["components"] & string]: PageComponent<D, Name> },
): (name: string) => (props: Record<string, unknown>) => ReactNode {
  const wrapped = new Map<string, (props: Record<string, unknown>) => ReactNode>();
  for (const name of Object.keys(app.decl.components)) {
    const parser = app.decl.components[name];
    const Page = isComponentName(components, name) ? components[name] : undefined;
    if (parser == null || Page == null) throw new Error(`the web app has no page ${name}`);
    wrapped.set(name, (props) => {
      const parsed = parser.safeParse(props);
      if (!parsed.success) {
        throw new Error(`the page ${name} got props that are not of its type: ${printErrors(parsed.errors)}`);
      }
      const data = parsed.data;
      if (!isPropsOf<D, typeof name>(data)) {
        throw new Error(`the page ${name} got props that are not of its type: expected an object`);
      }
      // diy-ignore-next-line -- ADR 35 and #2306: the page gets the bag as its capabilities prop
      return Page({ ...data, capabilities });
    });
  }
  return (name) => {
    const Page = wrapped.get(name);
    if (Page == null) throw new Error(`the web app has no page ${name}`);
    return Page;
  };
}
