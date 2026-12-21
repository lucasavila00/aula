// The parts of Node that the fake D1 (test/d1.ts) and the test of the migrations use. The tests run
// in Node; the Worker's types are workerd's, which have none of them.

declare module "node:sqlite" {
  interface StatementSync {
    get(...values: unknown[]): unknown;
    all(...values: unknown[]): unknown[];
    run(...values: unknown[]): { readonly changes: number | bigint };
  }
  export class DatabaseSync {
    constructor(path: string);
    exec(sql: string): void;
    prepare(sql: string): StatementSync;
  }
}

declare module "node:fs" {
  export function readdirSync(path: URL): string[];
  export function readFileSync(path: URL, encoding: "utf8"): string;
}

declare module "node:child_process" {
  export function execFileSync(
    command: string,
    args: readonly string[],
    options: { readonly cwd: URL; readonly encoding: "utf8" },
  ): string;
}
