// The React helpers of an Inertia app. A component gets the DIY bag as its `capabilities` prop.
// There is no React context, no effect and no manual memo. Inertia's router is I/O.

import { printErrors } from "@beff/client";
import type { Capabilities, Capability } from "@beff/diy";
import {
  type RequestPayload,
  type Router,
  shouldIntercept,
  type VisitHelperOptions,
  type VisitOptions,
} from "@inertiajs/core";
import { type MouseEvent, type ReactNode, useState } from "react";

import {
  actionPath,
  type App,
  type BodyOf,
  type Decl,
  href,
  type PageLink,
  type ParamsOfAction,
  type PropsOf,
} from "./index.ts";

declare module "@inertiajs/core" {
  interface InertiaConfig {
    /** An error of a form has the type that its action declares: a code with its values, or a text. */
    errorValueType: unknown;
  }
}

/** A link that a server gave as text. */
interface ServerLink {
  readonly href: string;
  readonly to?: null | undefined;
  readonly params?: null | undefined;
  readonly search?: null | undefined;
}

/** What `InertiaLink`, `visitLink` and `navigate` take: a link that the web app makes, or one of the server, which stays as it is. */
export type Target<D extends Decl> = (PageLink<D> & { readonly href?: null | undefined }) | ServerLink;

/** The visits and the actions of the app `D`. */
export interface Inertia<D extends Decl> {
  href(link: PageLink<D>): string;
  visit(url: string, options?: VisitOptions | null | undefined): void;
  /** Visits another query of the page on the screen: `names` are the names of the query that the visit is about. The page and
   * its address bar can change before the answer comes. So the answer keeps each other name as it is then, and cancels a
   * reload in the background, which is of the old query. */
  visitQuery(url: string, names: readonly string[], options: VisitOptions): void;
  /** Puts the link in the address bar: no request, no new step in the history, and the page keeps its state. `onFinish` runs
   * when the page has the new URL. */
  replace(link: Target<D>, onFinish?: (() => void) | null | undefined): void;
  /** The same with a new step in the history. */
  push(link: Target<D>, onFinish?: (() => void) | null | undefined): void;
  /** Posts the body of an action. The promise ends when the visit ends (Inertia's `onFinish`). */
  post<Path extends keyof D["actions"] & string>(
    action: Path,
    params: ParamsOfAction<D, Path>,
    body: BodyOf<D, Path>,
    options?: VisitHelperOptions | null | undefined,
  ): Promise<void>;
}

/** The Inertia capability of the app `D`. */
export type InertiaCapability<D extends Decl> = Capability<"inertia", Inertia<D>>;

/** The part of Inertia's router that the capability uses. */
export type InertiaRouter = Pick<Router, "visit" | "post" | "replace" | "push" | "cancelAll">;

/** The fields of a body, as the payload of Inertia's router. */
function payloadOf(body: unknown): RequestPayload {
  return typeof body === "object" && body != null ? Object.fromEntries(Object.entries(body)) : {};
}

/** The path and the query of `here`, with the values that `names` have in the URL `answer`. */
function queryFrom(answer: string, names: readonly string[], here: string): string {
  const url = new URL(here);
  const { pathname, searchParams } = new URL(answer, here);
  // The answer can be another page, for example that of the sign-in.
  if (pathname !== url.pathname) return answer;
  for (const name of names) {
    const value = searchParams.get(name);
    if (value == null) url.searchParams.delete(name);
    else url.searchParams.set(name, value);
  }
  return url.pathname + url.search;
}

/** The capability, over Inertia's router. `here` gives the URL in the address bar. Only the entry calls it. `router.post` returns nothing:
 * the promise of `post` ends in its `onFinish`, after the caller's own `onFinish`. */
export function inertia<D extends Decl>(app: App<D>, router: InertiaRouter, here: () => string): Inertia<D> {
  const inPage = (link: Target<D>, onFinish: (() => void) | null | undefined) => ({
    url: link.href ?? href(app, link),
    preserveState: true,
    preserveScroll: true,
    ...(onFinish == null ? {} : { onFinish }),
  });
  return {
    href: (link) => href(app, link),
    visit: (url, options) => {
      router.visit(url, options ?? {});
    },
    visitQuery: (url, names, options) => {
      router.visit(url, {
        ...options,
        onBeforeUpdate: (page) => {
          router.cancelAll({ sync: false, prefetch: false });
          page.url = queryFrom(page.url, names, here());
        },
      });
    },
    replace: (link, onFinish) => {
      router.replace(inPage(link, onFinish));
    },
    push: (link, onFinish) => {
      router.push(inPage(link, onFinish));
    },
    post: (action, params, body, options) =>
      new Promise<void>((finished) => {
        router.post(actionPath(app, action, params), payloadOf(body), {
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
  /** The link is another state of the page on the screen, which has the data already: a plain click makes no request. */
  readonly inPage?: boolean | null | undefined;
} & Target<D> &
  Omit<React.AnchorHTMLAttributes<HTMLAnchorElement>, "href" | "onClick" | "children">;

function urlOf<D extends Decl>(capabilities: Capabilities<InertiaCapability<D>>, target: Target<D>): string {
  return target.href == null ? capabilities.inertia.href(target) : target.href;
}

/** The click handler of a link that gives a click to `follow`. Inertia says which clicks are for the browser: a new tab, a new
 * window, or a link with a `target`. */
const followed =
  (follow: () => void) =>
  (event: MouseEvent<HTMLAnchorElement>): void => {
    if (!shouldIntercept(event)) return;
    event.preventDefault();
    follow();
  };

/** The address and the click of a link, for a component that draws its own `<a>`. A plain click visits the page. */
export function visitLink<D extends Decl>(capabilities: Capabilities<InertiaCapability<D>>, target: Target<D>) {
  const url = urlOf(capabilities, target);
  return { href: url, onClick: followed(() => capabilities.inertia.visit(url)) };
}

/** The same for a link to another state of the page on the screen, which has the data already: a plain click makes no
 * request. Then it runs `after`. */
export function pushLink<D extends Decl>(
  capabilities: Capabilities<InertiaCapability<D>>,
  target: Target<D>,
  after?: (() => void) | null | undefined,
) {
  const url = urlOf(capabilities, target);
  return {
    href: url,
    onClick: followed(() => {
      capabilities.inertia.push({ href: url });
      after?.();
    }),
  };
}

/** An `<a>` with the URL of the link. A plain click visits the page. The props are the link. */
export function InertiaLink<D extends Decl>(props: LinkProps<D>) {
  const { capabilities, children, onClick, inPage, ...target } = props;
  const { href: _href, to: _to, params: _params, search: _search, ...anchor } = target;
  const link = inPage === true ? pushLink(capabilities, props) : visitLink(capabilities, props);
  return (
    <a
      {...anchor}
      href={link.href}
      onClick={(event) => {
        onClick?.(event);
        link.onClick(event);
      }}
    >
      {children}
    </a>
  );
}

/** Posts the body of the action at `path` with the parameters `params`. `pending` is true until the visit ends. */
export function useAction<D extends Decl, Path extends keyof D["actions"] & string>(
  capabilities: Capabilities<InertiaCapability<D>>,
  path: Path,
  params: ParamsOfAction<D, Path>,
): {
  readonly submit: (body: BodyOf<D, Path>, options?: VisitHelperOptions | null | undefined) => Promise<void>;
  readonly pending: boolean;
} {
  const [pending, setPending] = useState(false);
  return {
    pending,
    submit: async (body, options) => {
      setPending(true);
      await capabilities.inertia.post(path, params, body, options);
      setPending(false);
    },
  };
}

/** A visit from code. */
export function navigate<D extends Decl>(
  capabilities: Capabilities<InertiaCapability<D>>,
  target: Target<D>,
  options?: VisitOptions | null | undefined,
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
