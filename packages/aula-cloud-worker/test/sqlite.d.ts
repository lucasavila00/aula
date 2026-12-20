// The part of Node's `node:sqlite` that the fake D1 of the tests uses (test/d1.ts). The tests run
// in Node; the Worker's types are workerd's, which have no `node:sqlite`.

declare module "node:sqlite" {
  interface StatementSync {
    get(...values: unknown[]): unknown;
    all(...values: unknown[]): unknown[];
    run(...values: unknown[]): { readonly changes: number | bigint };
  }
  export class DatabaseSync {
    constructor(path: string);
    prepare(sql: string): StatementSync;
  }
}
