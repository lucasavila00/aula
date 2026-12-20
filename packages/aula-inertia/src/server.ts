// The Inertia protocol of an app on the server: a first load gets HTML, a visit gets JSON, an
// action answers a reply. Each function takes the capability bag of the entry as its first
// parameter. The request is a parameter.

import { printErrors, type BeffParser, type TypeOf } from "@beff/client";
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
  ) => ErrorPage<D>;
  readonly pages: { readonly [Path in keyof D["pages"] & string]: PageHandler<Allowed, D, Path> };
  readonly actions: { readonly [Path in keyof D["actions"] & string]: ActionHandler<Allowed, D, Path> };
}

/** The server of one app. */
export interface Server<Allowed extends Capability<string, unknown>, D extends Decl> {
  fetch(capabilities: Capabilities<Allowed>, request: Request): Promise<Response | null | undefined>;
  error(capabilities: Capabilities<Allowed>, request: Request, status: number, message: string): Promise<Response>;
  page(request: Request, component: keyof D["components"] & string, props: unknown): Response;
}

interface PageJson {
  readonly component: string;
  readonly props: unknown;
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
  if (isVisit(request)) return jsonResponse(data, status);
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

function parseError(parser: BeffParser<unknown>, value: unknown): string | null | undefined {
  const parsed = parser.safeParse(value);
  return parsed.success ? null : printErrors(parsed.errors);
}

function isActionPath<D extends Decl>(app: App<D>, pathname: string): pathname is keyof D["actions"] & string {
  return pathname in app.decl.actions;
}

function isPagePath<D extends Decl>(app: App<D>, path: string): path is keyof D["pages"] & string {
  return path in app.decl.pages;
}

function actionOf<D extends Decl>(
  app: App<D>,
  pathname: string,
):
  | {
      readonly path: keyof D["actions"] & string;
      readonly parser: BeffParser<unknown>;
    }
  | null
  | undefined {
  if (!isActionPath(app, pathname)) return null;
  const parser = app.decl.actions[pathname];
  if (parser == null) return null;
  return { path: pathname, parser };
}

function isBody<D extends Decl, Path extends keyof D["actions"] & string>(
  value: unknown,
  parser: D["actions"][Path] | BeffParser<unknown>,
): value is TypeOf<D["actions"][Path]> {
  return parser.validate(value);
}

function isParamsOf<D extends Decl, Path extends keyof D["pages"] & string>(
  value: unknown,
): value is ParamsOf<D["pages"][Path], Path> {
  return typeof value === "object" && value != null;
}

function isSearchOf<D extends Decl, Path extends keyof D["pages"] & string>(
  _value: unknown,
): _value is PageInput<D, Path>["search"] {
  return true;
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
        const error = options.error(capabilities, request, reply.status, reply.message);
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

    const page = (request: Request, component: keyof D["components"] & string, props: unknown): Response => {
      const url = new URL(request.url);
      return showPage(request, options.version, options.document, component, props, url.pathname + url.search, 200);
    };

    const fetch = async (
      capabilities: Capabilities<Allowed>,
      request: Request,
    ): Promise<Response | null | undefined> => {
      const url = new URL(request.url);
      const action = actionOf(app, url.pathname);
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
        if (!body.ok) {
          return new Response(body.message, {
            status: 400,
            headers: { "Content-Type": "text/plain; charset=utf-8" },
          });
        }
        const parser = app.decl.actions[action.path];
        if (parser == null) throw new Error(`the app has no action ${action.path}`);
        const refused = parseError(parser, body.value);
        if (refused != null) {
          return new Response(refused, { status: 400, headers: { "Content-Type": "text/plain; charset=utf-8" } });
        }
        const parsed = parser.safeParse(body.value);
        if (!parsed.success) {
          return new Response(printErrors(parsed.errors), {
            status: 400,
            headers: { "Content-Type": "text/plain; charset=utf-8" },
          });
        }
        const handler = options.actions[action.path];
        if (handler == null) throw new Error(`the server has no handler of ${action.path}`);
        if (!isBody<D, typeof action.path>(parsed.data, parser)) {
          return new Response("the body is not of the type of the action", {
            status: 400,
            headers: { "Content-Type": "text/plain; charset=utf-8" },
          });
        }
        const reply = await handler(capabilities, request, parsed.data);
        return answer(capabilities, request, reply);
      }

      if (matched == null) return null;
      if (request.method !== "GET" && request.method !== "HEAD") return new Response(null, { status: 405 });
      if (isVisit(request) && request.headers.get("X-Inertia-Version") !== options.version) {
        return staleVisit(request);
      }
      let search: unknown = undefined;
      if (matched.page.search != null) {
        const query = readSearch(url, matched.page.search);
        const refused = parseError(matched.page.search, query);
        if (refused != null) {
          return new Response(refused, { status: 400, headers: { "Content-Type": "text/plain; charset=utf-8" } });
        }
        const parsed = matched.page.search.safeParse(query);
        if (!parsed.success) {
          return new Response(printErrors(parsed.errors), {
            status: 400,
            headers: { "Content-Type": "text/plain; charset=utf-8" },
          });
        }
        search = parsed.data;
      }
      const pagePath: string = matched.path;
      if (!isPagePath(app, matched.path)) throw new Error(`the server has no handler of ${pagePath}`);
      const handler = options.pages[matched.path];
      if (handler == null) throw new Error(`the server has no handler of ${pagePath}`);
      if (!isParamsOf<D, typeof matched.path>(matched.params)) {
        throw new Error(`the page ${pagePath} has values that are not of its type`);
      }
      if (!isSearchOf<D, typeof matched.path>(search)) {
        throw new Error(`the page ${pagePath} has a query that is not of its type`);
      }
      const result = await handler(capabilities, request, {
        params: matched.params,
        search,
      });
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

    return { fetch, error, page };
  };
}
