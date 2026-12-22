// The pages and the actions of the web app are those of the server in Rust: a type test, which `pnpm
// typecheck` runs. It compares `cloudApp` with src/generated/contract.ts, which `pnpm build:engine` writes
// from the types of crates/aula-cloud-contract. An error names each field that differs:
// "only the server: Build.build.n: string".

import type { BodyOf, ParamNames, ParamsOf, PropsOf, SearchOf } from "aula-inertia";
import { expectTypeOf, test } from "vitest";

import type { Actions, Components, Pages } from "../src/generated/contract.ts";
import type { CloudDecl } from "../src/index.ts";

type Name<T> = T extends string
  ? string extends T
    ? "string"
    : `"${T}"`
  : T extends number
    ? "number"
    : T extends boolean
      ? `${T}`
      : "null";

/** Whether `T` is a union of more than one type. */
type IsUnion<T, All = T> = T extends unknown ? ([All] extends [T] ? false : true) : never;

/** The state of an object that has one fixed state: `Check` has other fields in each state. */
type State<T> = T extends { readonly state: infer S extends string } ? (IsUnion<S> extends true ? "" : `(${S})`) : "";

/** Each fact of the JSON of `T`, as text: `Build.build.n: number`. `?` is a field that can be missing, `[]`
 * an item, and `*` each key of a record. `readonly` and `undefined` are not in the JSON.
 *
 * The facts are texts because TypeScript stops a comparison of deep generic types after some levels, and
 * then says that they are the same. */
type Facts<T, At extends string> = [T] extends [never]
  ? `${At}: never`
  : T extends undefined
    ? never
    : T extends readonly (infer Item)[]
      ? `${At}: array` | Facts<Item, `${At}[]`>
      : T extends object
        ? `${At}: object` | { [Key in keyof T & string]-?: FieldFacts<T, Key, At> }[keyof T & string]
        : `${At}: ${Name<T>}`;

type FieldFacts<T extends object, Key extends keyof T & string, At extends string> = Facts<
  T[Key],
  `${At}${State<T>}.${string extends Key ? "*" : Key}${object extends Pick<T, Key> ? "?" : ""}`
>;

/** The facts that only one side has, for each entry of a table of the server. */
type Differences<Server, Web> = {
  [Key in keyof Server & string]: Key extends keyof Web
    ? OneSide<Facts<Server[Key], Key>, Facts<Web[Key], Key>>
    : `only the server: ${Key}`;
}[keyof Server & string];

type OneSide<Server extends string, Web extends string> =
  | `only the server: ${Exclude<Server, Web>}`
  | `only the web app: ${Exclude<Web, Server>}`;

type WebPages = {
  [Path in keyof CloudDecl["pages"]]: {
    component: CloudDecl["pages"][Path]["component"];
    params: [ParamNames<Path>] extends [never] ? null : ParamsOf<CloudDecl["pages"][Path], Path>;
    search: [SearchOf<CloudDecl["pages"][Path]>] extends [never] ? null : SearchOf<CloudDecl["pages"][Path]>;
  };
};
type WebComponents = { [Component in keyof CloudDecl["components"]]: PropsOf<CloudDecl, Component> };
type WebActions = { [Path in keyof CloudDecl["actions"]]: BodyOf<CloudDecl, Path> };

test("the server has each page of the web app, with the same component, path parameters and query", () => {
  expectTypeOf<never>().toEqualTypeOf<Exclude<keyof WebPages, keyof Pages>>();
  expectTypeOf<never>().toEqualTypeOf<Differences<Pages, WebPages>>();
});

test("the props of each component of the server are those of the web app", () => {
  expectTypeOf<never>().toEqualTypeOf<Differences<Components, WebComponents>>();
});

test("the body of each action of the server is that of the web app", () => {
  expectTypeOf<never>().toEqualTypeOf<Differences<Actions, WebActions>>();
});
