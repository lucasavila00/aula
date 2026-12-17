// The bans of the React effect hooks (#1554) and of React context in oxlint.config.ts: a new `useEffect`,
// `useLayoutEffect` or `useInsertionEffect` fails the lint everywhere, as a named import, through
// `import * as React` and as `React.<hook>`. An override that sets `no-restricted-imports` or
// `no-restricted-properties` replaces the base setting, so the test lints a file in each place
// that has one: the core packages and the app, a task module, the video code (a kit, a fixture
// and a real video), and a package with the base rules only. The one exception is the file of
// the DOM hooks of the pages (dom-effects.ts): it imports an effect hook with no ban, and a file
// beside it still fails. React context (`createContext`, `useContext`) fails in every file, also
// in dom-effects.ts. Manual memoization (`useCallback`, `useMemo`, `memo`) fails only in the page
// code, which the React Compiler compiles. The test runs the real oxlint with the real config, in a temporary copy
// of the layout (the config's globs are relative to its folder).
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

const SOURCE = `import { useEffect, useInsertionEffect, useLayoutEffect } from "react";
import * as React from "react";

export const hooks = [useEffect, useLayoutEffect, useInsertionEffect, React.useEffect, React.useLayoutEffect, React.useInsertionEffect];
`;

/** True when `value` is the JSON report of oxlint: its diagnostics. */
const isReport = (value: unknown): value is { diagnostics: LintDiagnostic[] } =>
  typeof value === "object" && value != null && "diagnostics" in value && Array.isArray(value.diagnostics);

interface LintDiagnostic {
  code: string;
  message: string;
  help?: string | null | undefined;
  filename: string;
}

/** Lints `source` in each file of `FILES`, and `domEffects` in `DOM_EFFECTS`, with the real oxlint
 * and the real config, in a temporary copy of the layout. Gives the diagnostics of each file whose
 * help starts with `help`, as `<code>: <message>`. */
async function banned(source: string, domEffects: string, help: string): Promise<Record<string, string[]>> {
  await using folder = await fs.mkdtempDisposable(path.join(os.tmpdir(), "aula-react-lint-"));
  const root = folder.path;
  await fs.copyFile(path.join(ROOT, "oxlint.config.ts"), path.join(root, "oxlint.config.ts"));
  await fs.symlink(path.join(ROOT, "node_modules"), path.join(root, "node_modules"));
  await fs.mkdir(path.join(root, "packages"));
  await fs.symlink(path.join(ROOT, "packages/dev-scripts"), path.join(root, "packages/dev-scripts"));
  for (const file of FILES) {
    await fs.mkdir(path.dirname(path.join(root, file)), { recursive: true });
    await fs.writeFile(path.join(root, file), source);
  }
  await fs.writeFile(path.join(root, DOM_EFFECTS), domEffects);
  const result = spawnSync(
    path.join(ROOT, "node_modules/.bin/oxlint"),
    ["-c", "oxlint.config.ts", "-f", "json", ...FILES, DOM_EFFECTS],
    { cwd: root, encoding: "utf8" },
  );
  expect(result.status).toBe(1);
  const report: unknown = JSON.parse(result.stdout);
  const diagnostics = isReport(report) ? report.diagnostics : [];
  // Each file is linted: its other rules still report (the export of an import).
  expect(diagnostics.some((d) => d.filename === DOM_EFFECTS)).toBe(true);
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

// The real oxlint loads the JS plugins of the config: a few seconds.
test(
  "each React effect hook fails the lint in every package but dom-effects.ts, whatever override sets the restricted imports and properties",
  { timeout: 60_000 },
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
    expect(
      await banned(
        SOURCE,
        'import { useLayoutEffect } from "react";\n\nexport const hook = useLayoutEffect;\n',
        "No React effects (#1554)",
      ),
    ).toEqual({
      ...Object.fromEntries(FILES.map((file) => [file, each])),
      [DOM_EFFECTS]: [],
    });
  },
);

/** Each of the four forms of React context. */
const CONTEXT_SOURCE = `import { createContext, useContext } from "react";
import * as React from "react";

export const hooks = [createContext, useContext, React.createContext, React.useContext];
`;

test(
  "each form of React context fails the lint in every package, dom-effects.ts too",
  { timeout: 60_000 },
  async () => {
    const each = [
      "eslint(no-restricted-imports): 'createContext' import from 'react' is restricted.",
      "eslint(no-restricted-imports): 'useContext' import from 'react' is restricted.",
      "eslint(no-restricted-imports): * import is invalid because 'createContext, useContext' from 'react' is restricted.",
      "eslint(no-restricted-properties): 'React.createContext' is restricted from being used.",
      "eslint(no-restricted-properties): 'React.useContext' is restricted from being used.",
    ];
    expect(await banned(CONTEXT_SOURCE, CONTEXT_SOURCE, "No React context")).toEqual(
      Object.fromEntries([...FILES, DOM_EFFECTS].map((file) => [file, each])),
    );
  },
);

/** Each form of manual memoization. */
const MEMO_SOURCE = `import { memo, useCallback, useMemo } from "react";
import * as React from "react";

export const hooks = [memo, useCallback, useMemo, React.memo, React.useCallback, React.useMemo];
`;

/** The files of the page code, which the React Compiler compiles (vite.ts). */
const COMPILED = new Set(["packages/aula-player/src/pages/effects.tsx", DOM_EFFECTS]);

test(
  "manual memoization fails the lint in the page code that the React Compiler compiles, and only there",
  { timeout: 60_000 },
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
    expect(await banned(MEMO_SOURCE, MEMO_SOURCE, "No manual memoization")).toEqual(
      Object.fromEntries([...FILES, DOM_EFFECTS].map((file) => [file, COMPILED.has(file) ? each : []])),
    );
  },
);
