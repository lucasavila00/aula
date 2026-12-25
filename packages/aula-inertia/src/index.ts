// The declaration of an Inertia app: each page, each action, and the parsers of their values.
// `href` writes a link from that declaration. This entry has no React.

import type { BeffParser, JSONSchema7, TypeOf } from "@beff/client";

export type { BeffParser };

/** The parsers of the page components of an app. */
export type Components = Readonly<Record<string, BeffParser<unknown>>>;

/** One page of an app: the component that it shows, and the parsers of its query and its path. */
interface PageDecl {
  readonly component: string;
  readonly search?: BeffParser<unknown> | null | undefined;
  readonly params?: BeffParser<unknown> | null | undefined;
}

/** The declaration that `defineApp` takes. */
export interface Decl {
  readonly components: Components;
  readonly pages: Readonly<Record<string, PageDecl>>;
  readonly actions: Readonly<Record<string, BeffParser<unknown>>>;
}

type BeforeRest<P extends string> = P extends `${infer Before}{...${string}}` ? Before : P;

/** The names of the path parameters of `P`. */
type ParamNames<P extends string> = P extends `${string}{...${infer Name}}`
  ? Name | ParamNames<BeforeRest<P>>
  : P extends `${string}{${infer Name}}${infer Rest}`
    ? Name | ParamNames<Rest>
    : never;

type DefaultParams<P extends string> = [ParamNames<P>] extends [never]
  ? object
  : { readonly [K in ParamNames<P>]: string };

/** The path parameters of one page. */
type ParamsOf<Page, Path extends string> = Page extends { readonly params: BeffParser<infer T> }
  ? T
  : DefaultParams<Path>;

/** The query of one page, or `never` when the page declares none. */
type SearchOf<Page> = Page extends { readonly search: BeffParser<infer T> } ? T : never;

type HasParams<Path extends string> = [ParamNames<Path>] extends [never] ? false : true;
type HasSearch<Page> = [SearchOf<Page>] extends [never] ? false : true;

type LinkOfPage<D extends Decl, Path extends keyof D["pages"] & string> = {
  readonly to: Path;
} & (HasParams<Path> extends true
  ? { readonly params: ParamsOf<D["pages"][Path], Path> }
  : { readonly params?: null | undefined }) &
  (HasSearch<D["pages"][Path]> extends true
    ? { readonly search?: SearchOf<D["pages"][Path]> | null | undefined }
    : { readonly search?: null | undefined });

/** A link of the app `D`: a page path, its parameters and its query. */
export type Link<D extends Decl> = { [Path in keyof D["pages"] & string]: LinkOfPage<D, Path> }[keyof D["pages"] &
  string];

/** The body of one action. */
export type BodyOf<D extends Decl, Path extends keyof D["actions"] & string> = TypeOf<D["actions"][Path]>;

/** The props of one page component. */
export type PropsOf<D extends Decl, Name extends keyof D["components"] & string> = TypeOf<D["components"][Name]>;

type SameKeys<A, B> = [Exclude<keyof A, keyof B> | Exclude<keyof B, keyof A>] extends [never] ? true : false;

type ValidPage<D extends Decl, Path extends string, Page> = Page extends { readonly component: infer Name }
  ? Name extends keyof D["components"]
    ? Page extends { readonly params: BeffParser<infer T> }
      ? SameKeys<T, DefaultParams<Path>> extends true
        ? Page
        : never
      : Page
    : never
  : never;

type ValidDecl<D extends Decl> = {
  readonly components: D["components"];
  readonly pages: { readonly [Path in keyof D["pages"] & string]: ValidPage<D, Path, D["pages"][Path]> };
  readonly actions: D["actions"];
};

/** An app: its declaration, `href` of a link, and `linkAt` of a URL. */
export interface App<D extends Decl = Decl> {
  readonly decl: D;
  href(link: Link<D>): string;
  linkAt(url: string): Link<D> | null | undefined;
}

type Part =
  | { readonly kind: "text"; readonly text: string }
  | { readonly kind: "param"; readonly before: string; readonly name: string; readonly after: string }
  | { readonly kind: "rest"; readonly name: string };

const DECIMAL = /^-?(?:0|[1-9]\d*)(?:\.\d+)?$/;

/** Whether a path of `pattern` ends with `/`. */
function isFolder(pattern: string): boolean {
  return pattern.length > 1 && pattern.endsWith("/");
}

/** The parts of a path pattern. A rest parameter is only at the end. */
function partsOf(pattern: string): readonly Part[] | null | undefined {
  const raw = pattern.slice(pattern.startsWith("/") ? 1 : 0, isFolder(pattern) ? -1 : undefined);
  if (raw === "") return [];
  const segments = raw.split("/");
  const parts: Part[] = [];
  for (const [index, segment] of segments.entries()) {
    const [, before, dots, name, after] = /^([^{}]*)\{(\.\.\.)?([^{}.]+)\}([^{}]*)$/.exec(segment) ?? [];
    if (before == null || name == null || after == null) {
      if (segment.includes("{") || segment.includes("}")) return null;
      parts.push({ kind: "text", text: segment });
    } else if (dots == null) {
      parts.push({ kind: "param", before, name, after });
    } else {
      if (index !== segments.length - 1 || isFolder(pattern) || before !== "" || after !== "") return null;
      parts.push({ kind: "rest", name });
    }
  }
  return parts;
}

function decode(text: string): string | null | undefined {
  try {
    return decodeURIComponent(text);
  } catch {
    return null;
  }
}

/** A path segment: `encodeURIComponent`, but `@` and `:` stay, as a path allows them. */
function encodeSegment(text: string): string {
  return encodeURIComponent(text).replace(/%40/g, "@").replace(/%3A/g, ":");
}

function encodeRest(text: string): string {
  return text.split("/").map(encodeSegment).join("/");
}

function schemaOf(parser: BeffParser<unknown> | null | undefined): JSONSchema7 | null | undefined {
  return parser == null ? null : parser.schema();
}

function isNumberSchema(schema: JSONSchema7 | boolean | null | undefined): boolean {
  if (schema == null || schema === true || schema === false) return false;
  if (schema.type === "number") return true;
  if (Array.isArray(schema.type) && schema.type.includes("number")) return true;
  if (schema.anyOf?.some((part) => isNumberSchema(part)) === true) return true;
  if (schema.oneOf?.some((part) => isNumberSchema(part)) === true) return true;
  return false;
}

function numberKeys(parser: BeffParser<unknown> | null | undefined): ReadonlySet<string> {
  const schema = schemaOf(parser);
  const properties = schema?.properties;
  if (properties == null) return new Set();
  return new Set(Object.entries(properties).flatMap(([name, part]) => (isNumberSchema(part) ? [name] : [])));
}

function asNumber(text: string): number | string {
  if (!DECIMAL.test(text)) return text;
  const value = Number(text);
  return Number.isFinite(value) ? value : text;
}

function convertNumbers(
  values: Record<string, string>,
  parser: BeffParser<unknown> | null | undefined,
): Record<string, string | number> {
  const keys = numberKeys(parser);
  const next: Record<string, string | number> = {};
  for (const [name, text] of Object.entries(values)) {
    next[name] = keys.has(name) ? asNumber(text) : text;
  }
  return next;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value != null && !Array.isArray(value);
}

function field(value: object, name: string): unknown {
  return name in value ? Reflect.get(value, name) : undefined;
}

function textOf(value: unknown): string | null | undefined {
  if (typeof value === "string") return value;
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  return null;
}

/** The values of a match of `pattern` on `pathname`, or null when the path is no match. */
function matchPath(pattern: string, pathname: string): Record<string, string> | null | undefined {
  const parts = partsOf(pattern);
  if (parts == null) return null;
  const path = pathname.startsWith("/") ? pathname.slice(1) : pathname;
  const values: Record<string, string> = {};
  // What is left of the path: null after its last segment, and an empty text after a `/` at its end.
  let left = path === "" ? null : path;
  for (const part of parts) {
    if (left == null) return null;
    if (part.kind === "rest") {
      const decoded = decode(left);
      if (decoded == null || decoded === "") return null;
      values[part.name] = decoded;
      return values;
    }
    const slash = left.indexOf("/");
    const segment = slash < 0 ? left : left.slice(0, slash);
    left = slash < 0 ? null : left.slice(slash + 1);
    if (part.kind === "text") {
      if (segment !== part.text) return null;
      continue;
    }
    const { before, name, after } = part;
    const decoded = decode(segment);
    if (decoded?.startsWith(before) !== true || !decoded.endsWith(after)) return null;
    if (decoded.length <= before.length + after.length) return null;
    values[name] = decoded.slice(before.length, decoded.length - after.length);
  }
  return left === (isFolder(pattern) ? "" : null) ? values : null;
}

function writePath(pattern: string, params: object | null | undefined): string {
  const parts = partsOf(pattern);
  if (parts == null) throw new Error(`the path ${pattern} is not valid`);
  const written = parts.map((part) => {
    if (part.kind === "text") return part.text;
    const value = params == null ? undefined : field(params, part.name);
    const text = textOf(value);
    if (text == null) throw new Error(`the link of ${pattern} has no parameter ${part.name}`);
    return part.kind === "rest" ? encodeRest(text) : `${part.before}${encodeSegment(text)}${part.after}`;
  });
  return `/${written.join("/")}${isFolder(pattern) ? "/" : ""}`;
}

function writeSearch(search: object | null | undefined): string {
  if (search == null) return "";
  const query = new URLSearchParams();
  for (const [name, value] of Object.entries(search)) {
    if (value == null) continue;
    const text = textOf(value);
    if (text == null) continue;
    query.set(name, text);
  }
  const text = query.toString();
  return text === "" ? "" : `?${text}`;
}

function paramsOf(link: object): object | null | undefined {
  if (!("params" in link) || link.params == null) return undefined;
  return typeof link.params === "object" ? link.params : undefined;
}

function searchOf(link: object): object | null | undefined {
  if (!("search" in link) || link.search == null) return undefined;
  return typeof link.search === "object" ? link.search : undefined;
}

/** The URL of `link` of the app `app`. */
export function href<D extends Decl>(app: App<D>, link: Link<D>): string {
  if (app.decl.pages[link.to] == null) throw new Error(`the app has no page ${link.to}`);
  const path = writePath(link.to, paramsOf(link));
  return `${path}${writeSearch(searchOf(link))}`;
}

/** The app of the declaration `decl`. A component that is not in `components` is a type error. */
export function defineApp<const D extends Decl>(decl: D & ValidDecl<D>): App<D> {
  const app: App<D> = {
    decl,
    href: (link) => href(app, link),
    linkAt: (url) => linkAt(app, url),
  };
  return app;
}

/** The parsed path parameters of `page` at `pathname`, or null when the path is no match. */
function readParams(pattern: string, page: PageDecl, pathname: string): Record<string, unknown> | null | undefined {
  const matched = matchPath(pattern, pathname);
  if (matched == null) return null;
  const converted = convertNumbers(matched, page.params);
  if (page.params == null) return converted;
  const parsed = page.params.safeParse(converted);
  if (!parsed.success || !isRecord(parsed.data)) return null;
  return parsed.data;
}

/** The query of the request as an object of texts, with numbers where the parser schema says so. */
function readSearch(url: URL, parser: BeffParser<unknown> | null | undefined): Record<string, unknown> {
  const values: Record<string, string> = {};
  url.searchParams.forEach((text, name) => {
    if (!(name in values)) values[name] = text;
  });
  return convertNumbers(values, parser);
}

/** The link of the page at `url` (a path, or a URL whose origin is ignored), or null when no page
 * of the app matches it or its parsers refuse its values. It is the inverse of `href`, for a URL
 * that a server gave as text. */
export function linkAt<D extends Decl>(app: App<D>, url: string): Link<D> | null | undefined {
  const parsed = new URL(url, "http://app.invalid");
  for (const [to, page] of Object.entries(app.decl.pages)) {
    const params = readParams(to, page, parsed.pathname);
    if (params == null) continue;
    const search = page.search == null ? null : page.search.safeParse(readSearch(parsed, page.search));
    if (search != null && !search.success) return null;
    const link: unknown = { to, params, ...(search == null ? {} : { search: search.data }) };
    // `to` is a page of the app, and its parsers gave `params` and `search`. TypeScript cannot
    // tie the path of a run-time match to its member of the union `Link<D>`.
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the parsers of this page checked its values
    return link as Link<D>;
  }
  return null;
}
