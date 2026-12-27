// The React helpers of an Inertia app. A component gets the DIY bag as its `capabilities` prop.
// There is no React context, no effect and no manual memo (ADR 35). Inertia's router is I/O.

import { printErrors } from "@beff/client";
import type { Capabilities, Capability } from "@beff/diy";
import type { RequestPayload, Router as InertiaRouter, VisitHelperOptions, VisitOptions } from "@inertiajs/core";
import { type MouseEvent, type ReactNode, useState } from "react";

import { type App, type BodyOf, type Decl, href, type Link as LinkOf, type PropsOf } from "./index.ts";

/** The options of a visit, as Inertia's router takes them. */
export type RouterOptions = VisitOptions;

/** The options of a post, as Inertia's router takes them. */
export type PostOptions = VisitHelperOptions;

/** A link that a server gave as text. */
interface ServerLink {
  readonly href: string;
  readonly to?: null | undefined;
  readonly params?: null | undefined;
  readonly search?: null | undefined;
}

/** What `Link` and `navigate` take: a link that the web app makes, or one of the server, which stays as it is. */
type Target<D extends Decl> = (LinkOf<D> & { readonly href?: null | undefined }) | ServerLink;

/** The visits and the actions of the app `D`. */
export interface Inertia<D extends Decl> {
  href(link: LinkOf<D>): string;
  visit(url: string, options?: RouterOptions | null | undefined): void;
  /** Posts the body of an action. The promise ends when the visit ends (Inertia's `onFinish`). */
  post<Path extends keyof D["actions"] & string>(
    action: Path,
    body: BodyOf<D, Path>,
    options?: PostOptions | null | undefined,
  ): Promise<void>;
}

/** The Inertia capability of the app `D`. */
export type InertiaCapability<D extends Decl> = Capability<"inertia", Inertia<D>>;

/** The part of Inertia's router that the capability uses. */
export type Router = Pick<InertiaRouter, "visit" | "post">;

/** The fields of a body, as the payload of Inertia's router. */
function payloadOf(body: unknown): RequestPayload {
  return typeof body === "object" && body != null ? Object.fromEntries(Object.entries(body)) : {};
}

/** The capability, over Inertia's router. Only the entry calls it. `router.post` returns nothing:
 * the promise of `post` ends in its `onFinish`, after the caller's own `onFinish`. */
export function inertia<D extends Decl>(app: App<D>, router: Router): Inertia<D> {
  return {
    href: (link) => href(app, link),
    visit: (url, options) => {
      router.visit(url, options ?? {});
    },
    post: (action, body, options) =>
      new Promise<void>((finished) => {
        router.post(action, payloadOf(body), {
          ...options,
          onFinish: (visit) => {
            options?.onFinish?.(visit);
            finished();
          },
        });
      }),
  };
}

type LinkProps<D extends Decl> = {
  readonly capabilities: Capabilities<InertiaCapability<D>>;
  readonly children?: ReactNode | null | undefined;
  readonly onClick?: ((event: MouseEvent<HTMLAnchorElement>) => void) | null | undefined;
} & Target<D> &
  Omit<React.AnchorHTMLAttributes<HTMLAnchorElement>, "href" | "onClick" | "children">;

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

function urlOf<D extends Decl>(capabilities: Capabilities<InertiaCapability<D>>, target: Target<D>): string {
  return target.href == null ? capabilities.inertia.href(target) : target.href;
}

/** An `<a>` with the URL of the link. A plain click visits the page. The props are the link. */
export function Link<D extends Decl>(props: LinkProps<D>) {
  const { capabilities, children, onClick, href: _href, to: _to, params: _params, search: _search, ...anchor } = props;
  const url = urlOf(capabilities, props);
  return (
    <a
      {...anchor}
      href={url}
      onClick={(event) => {
        onClick?.(event);
        if (!plainClick(event) || anchor.target === "_blank") return;
        event.preventDefault();
        capabilities.inertia.visit(url);
      }}
    >
      {children}
    </a>
  );
}

/** Posts the body of an action. `pending` is true until the visit ends. */
export function useAction<D extends Decl, Path extends keyof D["actions"] & string>(
  capabilities: Capabilities<InertiaCapability<D>>,
  path: Path,
): {
  readonly submit: (body: BodyOf<D, Path>, options?: PostOptions | null | undefined) => Promise<void>;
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
  target: Target<D>,
  options?: RouterOptions | null | undefined,
): void {
  capabilities.inertia.visit(urlOf(capabilities, target), options);
}

/** A page gets the bag of its web app: the Inertia capability, and the other capabilities `Other`. */
type PageComponent<
  D extends Decl,
  Other extends Capability<string, unknown>,
  Name extends keyof D["components"] & string,
> = (props: PropsOf<D, Name> & { readonly capabilities: Capabilities<InertiaCapability<D> | Other> }) => ReactNode;

type Components<D extends Decl, Other extends Capability<string, unknown>> = {
  readonly [Name in keyof D["components"] & string]: PageComponent<D, Other, Name>;
};

/** The page `name` of `components`, behind the check of its props. */
function checked<D extends Decl, Other extends Capability<string, unknown>>(
  capabilities: Capabilities<InertiaCapability<D> | Other>,
  app: App<D>,
  components: Components<D, Other>,
  name: keyof D["components"] & string,
): (props: Record<string, unknown>) => ReactNode {
  const parser = app.decl.components[name];
  if (parser == null) throw new Error(`the app has no page component ${name}`);
  const Page: PageComponent<D, Other, typeof name> | null | undefined = components[name];
  if (Page == null) throw new Error(`the web app has no page ${name}`);
  return function CheckedPage(props: Record<string, unknown>): ReactNode {
    const parsed = parser.safeParse(props);
    if (!parsed.success) {
      throw new Error(`the page ${name} got props that are not of its type: ${printErrors(parsed.errors)}`);
    }
    // The parser of the component `name` accepted the props. TypeScript reads `safeParse` from
    // the constraint `BeffParser<unknown>`, not from the parser of `name`.
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the parser of this component checked the data
    const data = parsed.data as PropsOf<D, typeof name> & object;
    return <Page {...data} capabilities={capabilities} />;
  };
}

/** The `resolve` of `createInertiaApp`. It checks the props of each page. */
export function resolve<D extends Decl, Other extends Capability<string, unknown>>(
  capabilities: Capabilities<InertiaCapability<D> | Other>,
  app: App<D>,
  components: Components<D, Other>,
): (name: string) => (props: Record<string, unknown>) => ReactNode {
  const wrapped = new Map<string, (props: Record<string, unknown>) => ReactNode>();
  for (const name of Object.keys(app.decl.components)) {
    wrapped.set(name, checked(capabilities, app, components, name));
  }
  return (name) => {
    const Page = wrapped.get(name);
    if (Page == null) throw new Error(`the web app has no page ${name}`);
    return Page;
  };
}
