// A plain fake D1 for the tests: Node's SQLite in memory, with the part of the D1 API that the
// Worker uses (`prepare`, `bind`, `first`, `all`, `run` and `batch`). The SQL runs as in D1, so the
// tests check the guards of the statements themselves. The tables come from the migration files of
// @beff/aula-cloud, as in an install.

import { readdirSync, readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";

/** The folder of the migration files. */
export const MIGRATIONS = new URL("../../aula-cloud/migrations/", import.meta.url);

/** The migration files of this checkout, in their order: the name and the SQL of each. */
export const migrations = (): [name: string, sql: string][] =>
  readdirSync(MIGRATIONS)
    .toSorted()
    .map((name) => [name, readFileSync(new URL(name, MIGRATIONS), "utf8")]);

/** A new D1 database with the tables. `before` runs before each statement: a test can stop there. */
export function memoryD1(before: () => Promise<void>): D1Database {
  const sqlite = new DatabaseSync(":memory:");
  for (const [, sql] of migrations()) sqlite.exec(sql);
  return d1Of(sqlite, before);
}

/** The D1 API on the database `sqlite`. `before` runs before each statement. */
export function d1Of(sqlite: DatabaseSync, before: () => Promise<void>): D1Database {
  const statement = (sql: string, values: readonly unknown[]) => {
    const args = (): unknown[] => values.map((value) => (value == null ? null : value));
    const one = {
      reads: sql.startsWith("SELECT"),
      bind: (...next: unknown[]) => statement(sql, next),
      first: async () => {
        await before();
        return sqlite.prepare(sql).get(...args());
      },
      all: async () => {
        await before();
        return { results: sqlite.prepare(sql).all(...args()), success: true, meta: {} };
      },
      run: async () => {
        await before();
        const { changes } = sqlite.prepare(sql).run(...args());
        return { results: [], success: true, meta: { changes: Number(changes) } };
      },
    };
    return one;
  };
  const fake = {
    prepare: (sql: string) => statement(sql, []),
    batch: async (statements: readonly ReturnType<typeof statement>[]) => {
      const results: unknown[] = [];
      for (const one of statements) results.push(await (one.reads ? one.all() : one.run()));
      return results;
    },
  };
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- a fake D1 with the methods the Worker uses
  return fake as unknown as D1Database;
}
