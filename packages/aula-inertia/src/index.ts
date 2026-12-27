// The declaration of an Inertia app: each page, each action, and the parsers of their values.
// `href` writes a link from that declaration. This entry has no React.

import type { BeffParser, TypeOf } from "@beff/client";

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

/** The path parameters of `P` as texts: those of an action, and of a page that declares no parser for them. */
type DefaultParams<P extends string> = [ParamNames<P>] extends [never]
  ? object
  : { readonly [K in ParamNames<P>]: string };

/** The path parameters of each action of `D`. */
type ActionParams<D extends Decl> = {
  readonly [Path in keyof D["actions"] & string]: DefaultParams<Path>;
};

/** The path parameters of one action. */
export type ParamsOfAction<D extends Decl, Path extends keyof D["actions"] & string> = ActionParams<D>[Path];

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
export type PageLink<D extends Decl> = { [Path in keyof D["pages"] & string]: LinkOfPage<D, Path> }[keyof D["pages"] &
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

/** An app: its declaration, and `href` of a link. */
export interface App<D extends Decl = Decl> {
  readonly decl: D;
  href(link: PageLink<D>): string;
}

type Part =
  | { readonly kind: "text"; readonly text: string }
  | { readonly kind: "param"; readonly name: string }
  | { readonly kind: "rest"; readonly name: string };

/** The parts of a path pattern. A rest parameter is only at the end. */
function partsOf(pattern: string): readonly Part[] | null | undefined {
  const raw = pattern.slice(1);
  if (raw === "") return [];
  const segments = raw.split("/");
  const parts: Part[] = [];
  for (const [index, segment] of segments.entries()) {
    const [, dots, name] = /^\{(\.\.\.)?([^{}.]+)\}$/.exec(segment) ?? [];
    if (name == null) {
      if (segment.includes("{") || segment.includes("}")) return null;
      parts.push({ kind: "text", text: segment });
    } else if (dots == null) {
      parts.push({ kind: "param", name });
    } else {
      if (index !== segments.length - 1) return null;
      parts.push({ kind: "rest", name });
    }
  }
  return parts;
}

/** A path segment: `encodeURIComponent`, but `@` and `:` stay, as a path allows them. */
function encodeSegment(text: string): string {
  return encodeURIComponent(text).replace(/%40/g, "@").replace(/%3A/g, ":");
}

function encodeRest(text: string): string {
  return text.split("/").map(encodeSegment).join("/");
}

function field(value: object, name: string): unknown {
  return name in value ? Reflect.get(value, name) : undefined;
}

function textOf(value: unknown): string | null | undefined {
  if (typeof value === "string") return value;
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  return null;
}

function writePath(pattern: string, params: object | null | undefined): string {
  const parts = partsOf(pattern);
  if (parts == null) throw new Error(`the path ${pattern} is not valid`);
  const written = parts.map((part) => {
    if (part.kind === "text") return part.text;
    const value = params == null ? undefined : field(params, part.name);
    const text = textOf(value);
    if (text == null) throw new Error(`the link of ${pattern} has no parameter ${part.name}`);
    return part.kind === "rest" ? encodeRest(text) : encodeSegment(text);
  });
  return `/${written.join("/")}`;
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

/** The path of the action `action` of the app `app`. */
export function actionPath<D extends Decl, Path extends keyof D["actions"] & string>(
  app: App<D>,
  action: Path,
  params: ParamsOfAction<D, Path>,
): string {
  if (app.decl.actions[action] == null) throw new Error(`the app has no action ${action}`);
  return writePath(action, params);
}

/** The URL of `link` of the app `app`. */
export function href<D extends Decl>(app: App<D>, link: PageLink<D>): string {
  if (app.decl.pages[link.to] == null) throw new Error(`the app has no page ${link.to}`);
  const path = writePath(link.to, paramsOf(link));
  return `${path}${writeSearch(searchOf(link))}`;
}

/** The app of the declaration `decl`. A component that is not in `components` is a type error. */
export function defineApp<const D extends Decl>(decl: D & ValidDecl<D>): App<D> {
  const app: App<D> = {
    decl,
    href: (link) => href(app, link),
  };
  return app;
}
