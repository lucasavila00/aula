// The ban of the React effect hooks (#1554) in oxlint.config.ts: a new `useEffect`,
// `useLayoutEffect` or `useInsertionEffect` fails the lint everywhere, as a named import, through
// `import * as React` and as `React.<hook>`. An override that sets `no-restricted-imports` or
// `no-restricted-properties` replaces the base setting, so the test lints a file in each place
// that has one: the core packages and the app, a task module, the video code (a kit, a fixture
// and a real video), and a package with the base rules only. The one exception is the file of
// the DOM hooks of the pages (dom-effects.ts): it imports an effect hook with no ban, and a file
// beside it still fails. The test runs the real oxlint with the real config, in a temporary copy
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
  "packages/aula-app/src/pages/effects.tsx",
  "packages/aula-core/src/effects.ts",
  "packages/aula-cli-src/src/effects-task.ts",
  "examples/example-kit/effects.ts",
  "fixtures/some-video/effects.ts",
  "projects/en/some-video/effects.ts",
  "packages/some-package/effects.ts",
];

/** The one file that may import an effect hook. */
const DOM_EFFECTS = "packages/aula-app/src/pages/dom-effects.ts";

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

// The real oxlint loads the JS plugins of the config: a few seconds.
test(
  "each React effect hook fails the lint in every package but dom-effects.ts, whatever override sets the restricted imports and properties",
  { timeout: 60_000 },
  async () => {
    await using folder = await fs.mkdtempDisposable(path.join(os.tmpdir(), "aula-react-effects-"));
    const root = folder.path;
    await fs.copyFile(path.join(ROOT, "oxlint.config.ts"), path.join(root, "oxlint.config.ts"));
    await fs.symlink(path.join(ROOT, "node_modules"), path.join(root, "node_modules"));
    await fs.mkdir(path.join(root, "packages"));
    await fs.symlink(path.join(ROOT, "packages/dev-scripts"), path.join(root, "packages/dev-scripts"));
    for (const file of FILES) {
      await fs.mkdir(path.dirname(path.join(root, file)), { recursive: true });
      await fs.writeFile(path.join(root, file), SOURCE);
    }
    await fs.writeFile(
      path.join(root, DOM_EFFECTS),
      'import { useLayoutEffect } from "react";\n\nexport const hook = useLayoutEffect;\n',
    );
    const result = spawnSync(
      path.join(ROOT, "node_modules/.bin/oxlint"),
      ["-c", "oxlint.config.ts", "-f", "json", ...FILES, DOM_EFFECTS],
      { cwd: root, encoding: "utf8" },
    );
    expect(result.status).toBe(1);
    const report: unknown = JSON.parse(result.stdout);
    const diagnostics = isReport(report) ? report.diagnostics : [];
    const banned = (file: string): string[] =>
      diagnostics
        .filter((d) => d.filename === file && (d.help ?? "").startsWith("No React effects (#1554)"))
        .map((d) => `${d.code}: ${d.message}`)
        .toSorted();
    const each = [
      "eslint(no-restricted-imports): 'useEffect' import from 'react' is restricted.",
      "eslint(no-restricted-imports): 'useInsertionEffect' import from 'react' is restricted.",
      "eslint(no-restricted-imports): 'useLayoutEffect' import from 'react' is restricted.",
      "eslint(no-restricted-imports): * import is invalid because 'useEffect, useLayoutEffect, useInsertionEffect' from 'react' is restricted.",
      "eslint(no-restricted-properties): 'React.useEffect' is restricted from being used.",
      "eslint(no-restricted-properties): 'React.useInsertionEffect' is restricted from being used.",
      "eslint(no-restricted-properties): 'React.useLayoutEffect' is restricted from being used.",
    ];
    expect(Object.fromEntries([...FILES, DOM_EFFECTS].map((file) => [file, banned(file)]))).toEqual({
      ...Object.fromEntries(FILES.map((file) => [file, each])),
      [DOM_EFFECTS]: [],
    });
    // The file is linted: its other rules still report (the export of an import).
    expect(diagnostics.some((d) => d.filename === DOM_EFFECTS)).toBe(true);
  },
);
