// The Inertia protocol of an app on the server: a first load gets HTML, a visit gets JSON, an
// action answers a reply. Each function takes the capability bag of the entry as its first
// parameter. The request is a parameter.

import { printErrors, type TypeOf } from "@beff/client";
import type { Capabilities, Capability } from "@beff/diy";
import { parseJson } from "aula-engine/errors";

import {
  type App,
  type Decl,
  href,
  type Link,
  type PageDecl,
  type ParamsOf,
  type PropsOf,
  readParams,
  readSearch,
  type SearchOf,
} from "./index.ts";

const REPLY = Symbol("reply");

/** A reply of a handler or of `guard`. */
export type Reply =
  | { readonly [REPLY]: "redirect"; readonly href: string }
  | { readonly [REPLY]: "away"; readonly url: string; readonly headers?: HeadersInit | null | undefined }
  | { readonly [REPLY]: "failure"; readonly status: number; readonly message: string }
  | {
      readonly [REPLY]: "pageAt";
      readonly href: string;
      readonly component: string;
      readonly props: unknown;
    };

type Awaitable<T> = T | Promise<T>;

/** 303 to a page of the app. */
export function redirect(path: string): Reply {
  return { [REPLY]: "redirect", href: path };
}

/** A URL outside the pages. A visit gets 409 and `X-Inertia-Location`. Any other request gets 302. */
export function away(url: string, headers?: HeadersInit | null | undefined): Reply {
  return { [REPLY]: "away", url, headers };
}

/** The error page for a visit, plain text for any other request. */
export function failure(status: number, message: string): Reply {
  return { [REPLY]: "failure", status, message };
}

/** Only for an action: it shows a page at the URL of `link`. */
export function pageAt<D extends Decl>(app: App<D>, link: Link<D>, props: unknown): Reply {
  const page = app.decl.pages[link.to];
  if (page == null) throw new Error(`the app has no page ${link.to}`);
  return { [REPLY]: "pageAt", href: href(app, link), component: page.component, props };
}

function isReply(value: unknown): value is Reply {
  return typeof value === "object" && value != null && REPLY in value;
}

function isVisit(request: Request): boolean {
  return request.headers.get("X-Inertia") === "true";
}

type ComponentOfPage<Page> = Page extends { readonly component: infer Name } ? Name : never;

type PageProps<D extends Decl, Path extends keyof D["pages"] & string> =
  ComponentOfPage<D["pages"][Path]> extends infer Name
    ? Name extends keyof D["components"] & string
      ? PropsOf<D, Name>
      : never
    : never;

type PageInput<D extends Decl, Path extends keyof D["pages"] & string> = {
  readonly params: ParamsOf<D["pages"][Path], Path>;
  readonly search: [SearchOf<D["pages"][Path]>] extends [never] ? undefined : SearchOf<D["pages"][Path]>;
};

type PageHandler<
  Allowed extends Capability<string, unknown>,
  D extends Decl,
  Path extends keyof D["pages"] & string,
> = (
  capabilities: Capabilities<Allowed>,
  request: Request,
  input: PageInput<D, Path>,
) => Awaitable<PageProps<D, Path> | Reply>;

type ActionHandler<
  Allowed extends Capability<string, unknown>,
  D extends Decl,
  Path extends keyof D["actions"] & string,
> = (capabilities: Capabilities<Allowed>, request: Request, body: TypeOf<D["actions"][Path]>) => Awaitable<Reply>;

type ErrorPage<D extends Decl> = {
  [Name in keyof D["components"] & string]: { readonly component: Name; readonly props: PropsOf<D, Name> };
}[keyof D["components"] & string];

/** The options of `createServer`. */
export interface ServerOptions<Allowed extends Capability<string, unknown>, D extends Decl> {
  readonly version: string;
  readonly document: (pageJson: string) => string;
  readonly origin: (capabilities: Capabilities<Allowed>) => string;
  readonly guard: (capabilities: Capabilities<Allowed>, request: Request) => Awaitable<Reply | null | undefined>;
  readonly error: (
    capabilities: Capabilities<Allowed>,
    request: Request,
    status: number,
    message: string,
  ) => Awaitable<ErrorPage<D>>;
  readonly pages: { readonly [Path in keyof D["pages"] & string]: PageHandler<Allowed, D, Path> };
  readonly actions: { readonly [Path in keyof D["actions"] & string]: ActionHandler<Allowed, D, Path> };
}

/** The server of one app. */
export interface Server<Allowed extends Capability<string, unknown>, D extends Decl> {
  fetch(capabilities: Capabilities<Allowed>, request: Request): Promise<Response | null | undefined>;
  error(capabilities: Capabilities<Allowed>, request: Request, status: number, message: string): Promise<Response>;
  /** The answer of `reply` (of `guard`, for example) to a request outside the table. */
  reply(capabilities: Capabilities<Allowed>, request: Request, reply: Reply): Promise<Response>;
  page<Name extends keyof D["components"] & string>(
    request: Request,
    component: Name,
    props: PropsOf<D, Name>,
  ): Response;
}

interface PageJson {
  readonly component: string;
  readonly props: Record<string, unknown>;
  readonly url: string;
  readonly version: string;
  readonly flash: Record<string, never>;
  readonly rescuedProps: readonly unknown[];
}

function pageJson(component: string, props: unknown, url: string, version: string): PageJson {
  const data = typeof props === "object" && props != null ? props : {};
  return {
    component,
    props: { errors: {}, ...data },
    url,
    version,
    flash: {},
    rescuedProps: [],
  };
}

function jsonResponse(data: PageJson, status: number): Response {
  return Response.json(data, { status, headers: { "X-Inertia": "true", Vary: "X-Inertia" } });
}

function htmlResponse(document: (pageJson: string) => string, data: PageJson, status: number): Response {
  return new Response(document(JSON.stringify(data)), {
    status,
    headers: { "Content-Type": "text/html; charset=utf-8", Vary: "X-Inertia" },
  });
}

/** The page for a partial reload: only the props that the visit asks for. Inertia keeps the others. */
function partial(request: Request, data: PageJson): PageJson {
  const asked = request.headers.get("X-Inertia-Partial-Data")?.split(",");
  if (asked == null || request.headers.get("X-Inertia-Partial-Component") !== data.component) return data;
  const props = Object.entries(data.props).filter(([name]) => name === "errors" || asked.includes(name));
  return { ...data, props: Object.fromEntries(props) };
}

function showPage(
  request: Request,
  version: string,
  document: (pageJson: string) => string,
  component: string,
  props: unknown,
  url: string,
  status: number,
): Response {
  const data = pageJson(component, props, url, version);
  if (isVisit(request)) return jsonResponse(partial(request, data), status);
  return htmlResponse(document, data, status);
}

function staleVisit(request: Request): Response {
  return new Response(null, { status: 409, headers: { "X-Inertia-Location": request.url } });
}

async function readJson(
  request: Request,
): Promise<{ readonly ok: true; readonly value: unknown } | { readonly ok: false; readonly message: string }> {
  const text = await request.text();
  if (text === "") return { ok: true, value: {} };
  const parsed = parseJson(text);
  if (parsed._tag === "Left") return { ok: false, message: parsed.left.message };
  return { ok: true, value: parsed.right };
}

function badRequest(message: string): Response {
  return new Response(message, { status: 400, headers: { "Content-Type": "text/plain; charset=utf-8" } });
}

function isActionPath<D extends Decl>(app: App<D>, pathname: string): pathname is keyof D["actions"] & string {
  return pathname in app.decl.actions;
}

function isPagePath<D extends Decl>(app: App<D>, path: string): path is keyof D["pages"] & string {
  return path in app.decl.pages;
}

/** The server of `app`. `Allowed` is the union of the capabilities of the handlers. */
export function createServer<Allowed extends Capability<string, unknown>>() {
  return <const D extends Decl>(app: App<D>, options: ServerOptions<Allowed, D>): Server<Allowed, D> => {
    const pageOf = (
      pathname: string,
    ):
      | { readonly path: string; readonly page: PageDecl; readonly params: Record<string, unknown> }
      | null
      | undefined => {
      for (const [path, page] of Object.entries(app.decl.pages)) {
        const params = readParams(path, page, pathname);
        if (params != null) return { path, page, params };
      }
      return null;
    };

    const answer = async (capabilities: Capabilities<Allowed>, request: Request, reply: Reply): Promise<Response> => {
      if (reply[REPLY] === "redirect") {
        return new Response(null, { status: 303, headers: { Location: reply.href } });
      }
      if (reply[REPLY] === "away") {
        const headers = new Headers(reply.headers == null ? undefined : reply.headers);
        if (isVisit(request)) {
          headers.set("X-Inertia-Location", reply.url);
          return new Response(null, { status: 409, headers });
        }
        headers.set("Location", reply.url);
        return new Response(null, { status: 302, headers });
      }
      if (reply[REPLY] === "failure") {
        if (!isVisit(request)) {
          return new Response(reply.message, {
            status: reply.status,
            headers: { "Content-Type": "text/plain; charset=utf-8" },
          });
        }
        const error = await options.error(capabilities, request, reply.status, reply.message);
        const url = new URL(request.url);
        return showPage(
          request,
          options.version,
          options.document,
          error.component,
          error.props,
          url.pathname + url.search,
          reply.status,
        );
      }
      return showPage(request, options.version, options.document, reply.component, reply.props, reply.href, 200);
    };

    const error = async (
      capabilities: Capabilities<Allowed>,
      request: Request,
      status: number,
      message: string,
    ): Promise<Response> => answer(capabilities, request, failure(status, message));

    const page = <Name extends keyof D["components"] & string>(
      request: Request,
      component: Name,
      props: PropsOf<D, Name>,
    ): Response => {
      const url = new URL(request.url);
      return showPage(request, options.version, options.document, component, props, url.pathname + url.search, 200);
    };

    const fetch = async (
      capabilities: Capabilities<Allowed>,
      request: Request,
    ): Promise<Response | null | undefined> => {
      const url = new URL(request.url);
      const action = isActionPath(app, url.pathname) ? url.pathname : null;
      const matched = action == null ? pageOf(url.pathname) : null;
      if (action == null && matched == null) return null;

      const guarded = await options.guard(capabilities, request);
      if (guarded != null) return answer(capabilities, request, guarded);

      if (action != null) {
        if (request.method !== "POST") return new Response(null, { status: 405 });
        if (request.headers.get("Origin") !== options.origin(capabilities)) {
          return new Response(null, { status: 403 });
        }
        const body = await readJson(request);
        if (!body.ok) return badRequest(body.message);
        const parser = app.decl.actions[action];
        const handler = options.actions[action];
        if (parser == null || handler == null) throw new Error(`the server has no handler of ${action}`);
        const parsed = parser.safeParse(body.value);
        if (!parsed.success) return badRequest(printErrors(parsed.errors));
        // The parser of this action accepted the body. TypeScript reads `safeParse` from the
        // constraint `BeffParser<unknown>`, not from the parser of `action`.
        // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the parser of this action checked the body
        const reply = await handler(capabilities, request, parsed.data as TypeOf<D["actions"][typeof action]>);
        return answer(capabilities, request, reply);
      }

      if (matched == null) return null;
      if (request.method !== "GET" && request.method !== "HEAD") return new Response(null, { status: 405 });
      if (isVisit(request) && request.headers.get("X-Inertia-Version") !== options.version) {
        return staleVisit(request);
      }
      const searchParser = matched.page.search;
      let search: unknown = undefined;
      if (searchParser != null) {
        const parsed = searchParser.safeParse(readSearch(url, searchParser));
        if (!parsed.success) return badRequest(printErrors(parsed.errors));
        search = parsed.data;
      }
      const pagePath: string = matched.path;
      if (!isPagePath(app, matched.path)) throw new Error(`the app has no page ${pagePath}`);
      const handler = options.pages[matched.path];
      if (handler == null) throw new Error(`the server has no handler of ${matched.path}`);
      // `readParams` and the `search` parser of this page gave its values. TypeScript cannot tie
      // the path of a run-time match to its member of the handler map.
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the parsers of this page checked its values
      const input = { params: matched.params, search } as Parameters<typeof handler>[2];
      const result = await handler(capabilities, request, input);
      if (isReply(result)) return answer(capabilities, request, result);
      return showPage(
        request,
        options.version,
        options.document,
        matched.page.component,
        result,
        url.pathname + url.search,
        200,
      );
    };

    return { fetch, error, page, reply: answer };
  };
}
