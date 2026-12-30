// The bans of the React effect hooks (#1554) and of React context in oxlint.config.ts: a new `useEffect`,
// `useLayoutEffect` or `useInsertionEffect` fails the lint everywhere, as a named import, through
// `import * as React` and as `React.<hook>`. An override that sets `no-restricted-imports` or
// `no-restricted-properties` replaces the base setting, so the test lints a file in each place
// that has one: the core packages and the app, a task module, the video code (a kit, a fixture
// and a real video), and a package with the base rules only. The one exception is the file of
// the DOM hooks of the pages (dom-effects.ts): it imports an effect hook with no ban, and a file
// beside it still fails. React context (`createContext`, `useContext`) fails in every file, also
// in dom-effects.ts. Manual memoization (`useCallback`, `useMemo`, `memo`) fails in every file of
// packages/, which the React Compiler compiles, and not in the video code. The test runs the real oxlint with the real config, in a temporary copy
// of the layout (the config's globs are relative to its folder), one time for all three sets of rules.
import { spawnSync } from "node:child_process";
import * as fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { expect, test } from "vitest";

const ROOT = fileURLToPath(new URL("../../..", import.meta.url));

/** The files that the test lints, each in a place with its own setting of the rules. */
const FILES = [
  "packages/aula-player/src/pages/effects.tsx",
  "packages/aula/src/effects.ts",
  "packages/aula-cli/src/effects-task.ts",
  "examples/example-kit/effects.ts",
  "fixtures/some-video/effects.ts",
  "projects/en/some-video/effects.ts",
  "packages/some-package/effects.ts",
];

/** The one file that may import an effect hook. */
const DOM_EFFECTS = "packages/aula-player/src/pages/dom-effects.ts";

/** Each of the five forms of a React API in `names`: named imports, uses through the namespace
 * `React` and, for the effect hooks in a normal file, the properties of `React`. The DOM hooks
 * file imports the effect hooks and uses none of them as a property. */
function source(names: readonly string[], domHooks: boolean): string {
  const props = names.filter((name) => !domHooks || !/^use(Effect|LayoutEffect|InsertionEffect)$/.test(name));
  return [
    `import { ${names.join(", ")} } from "react";`,
    'import * as React from "react";',
    "",
    `export const hooks = [${[...names, ...props.map((name) => `React.${name}`)].join(", ")}];`,
    "",
  ].join("\n");
}

/** One file of the layout and the source it is linted with. */
const API = [
  "useEffect",
  "useInsertionEffect",
  "useLayoutEffect",
  "createContext",
  "useContext",
  "memo",
  "useCallback",
  "useMemo",
];
const SOURCES = new Map([
  ...FILES.map((file) => [file, source(API, false)] as const),
  [DOM_EFFECTS, source(API, true)] as const,
]);

/** True when `value` is the JSON report of oxlint: its diagnostics. */
const isReport = (value: unknown): value is { diagnostics: LintDiagnostic[] } =>
  typeof value === "object" && value != null && "diagnostics" in value && Array.isArray(value.diagnostics);

interface LintDiagnostic {
  code: string;
  message: string;
  help?: string | null | undefined;
  filename: string;
}

/** Lints every file with the real oxlint and config once: the diagnostics of each file whose help
 * starts with `help`, as `<code>: <message>`. */
interface Lint {
  readonly diagnostics: LintDiagnostic[];
}

async function lint(): Promise<Lint> {
  await using folder = await fs.mkdtempDisposable(path.join(os.tmpdir(), "aula-react-lint-"));
  const root = folder.path;
  await fs.copyFile(path.join(ROOT, "oxlint.config.ts"), path.join(root, "oxlint.config.ts"));
  await fs.symlink(path.join(ROOT, "node_modules"), path.join(root, "node_modules"));
  await fs.mkdir(path.join(root, "packages"));
  await fs.symlink(path.join(ROOT, "packages/dev-scripts"), path.join(root, "packages/dev-scripts"));
  for (const [file, text] of SOURCES) {
    await fs.mkdir(path.dirname(path.join(root, file)), { recursive: true });
    await fs.writeFile(path.join(root, file), text);
  }
  const result = spawnSync(
    path.join(ROOT, "node_modules/.bin/oxlint"),
    ["-c", "oxlint.config.ts", "-f", "json", ...SOURCES.keys()],
    { cwd: root, encoding: "utf8" },
  );
  expect(result.status).toBe(1);
  const report: unknown = JSON.parse(result.stdout);
  const diagnostics = isReport(report) ? report.diagnostics : [];
  // Each file is linted: its other rules still report (the export of an import).
  expect(diagnostics.some((d) => d.filename === DOM_EFFECTS)).toBe(true);
  return { diagnostics };
}

/** The diagnostics of the lint run, one time. */
let ran: Promise<Lint> | undefined | null;
const linted = (): Promise<Lint> => (ran ??= lint());

/** The diagnostics of each file whose help starts with `help`, as `<code>: <message>`. */
function forHelp({ diagnostics }: Lint, help: string): Record<string, string[]> {
  return Object.fromEntries(
    [...FILES, DOM_EFFECTS].map((file) => [
      file,
      diagnostics
        .filter((d) => d.filename === file && (d.help ?? "").startsWith(help))
        .map((d) => `${d.code}: ${d.message}`)
        .toSorted(),
    ]),
  );
}

test(
  "each React effect hook fails the lint in every package but dom-effects.ts, whatever override sets the restricted imports and properties",
  { timeout: 10_000 },
  async () => {
    const each = [
      "eslint(no-restricted-imports): 'useEffect' import from 'react' is restricted.",
      "eslint(no-restricted-imports): 'useInsertionEffect' import from 'react' is restricted.",
      "eslint(no-restricted-imports): 'useLayoutEffect' import from 'react' is restricted.",
      "eslint(no-restricted-imports): * import is invalid because 'useEffect, useLayoutEffect, useInsertionEffect' from 'react' is restricted.",
      "eslint(no-restricted-properties): 'React.useEffect' is restricted from being used.",
      "eslint(no-restricted-properties): 'React.useInsertionEffect' is restricted from being used.",
      "eslint(no-restricted-properties): 'React.useLayoutEffect' is restricted from being used.",
    ];
    expect(forHelp(await linted(), "No React effects (#1554)")).toEqual({
      ...Object.fromEntries(FILES.map((file) => [file, each])),
      [DOM_EFFECTS]: [],
    });
  },
);

test(
  "each form of React context fails the lint in every package, dom-effects.ts too",
  { timeout: 10_000 },
  async () => {
    const each = [
      "eslint(no-restricted-imports): 'createContext' import from 'react' is restricted.",
      "eslint(no-restricted-imports): 'useContext' import from 'react' is restricted.",
      "eslint(no-restricted-imports): * import is invalid because 'createContext, useContext' from 'react' is restricted.",
      "eslint(no-restricted-properties): 'React.createContext' is restricted from being used.",
      "eslint(no-restricted-properties): 'React.useContext' is restricted from being used.",
    ];
    expect(forHelp(await linted(), "No React context")).toEqual(
      Object.fromEntries([...FILES, DOM_EFFECTS].map((file) => [file, each])),
    );
  },
);

/** The files that the React Compiler compiles (aula-ui/web-build): every file of packages/. */
const COMPILED = new Set([...FILES, DOM_EFFECTS].filter((file) => file.startsWith("packages/")));

test(
  "manual memoization fails the lint in every file of packages/, which the React Compiler compiles, and only there",
  { timeout: 10_000 },
  async () => {
    const each = [
      "eslint(no-restricted-imports): 'memo' import from 'react' is restricted.",
      "eslint(no-restricted-imports): 'useCallback' import from 'react' is restricted.",
      "eslint(no-restricted-imports): 'useMemo' import from 'react' is restricted.",
      "eslint(no-restricted-imports): * import is invalid because 'useCallback, useMemo, memo' from 'react' is restricted.",
      "eslint(no-restricted-properties): 'React.memo' is restricted from being used.",
      "eslint(no-restricted-properties): 'React.useCallback' is restricted from being used.",
      "eslint(no-restricted-properties): 'React.useMemo' is restricted from being used.",
    ];
    expect(forHelp(await linted(), "No manual memoization")).toEqual(
      Object.fromEntries([...FILES, DOM_EFFECTS].map((file) => [file, COMPILED.has(file) ? each : []])),
    );
  },
);
