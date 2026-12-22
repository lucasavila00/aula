// The lint of the repository (`pnpm lint`): oxlint, with type-aware rules, the local rules of
// packages/dev-scripts/lint-plugin.ts and the rule sets of the React plugins.
//
// The React profile of the repository (ADR 35): every file of packages/ has the recommended rule
// sets of eslint-plugin-react (with its `jsx-runtime` set: the JSX needs no React in scope),
// eslint-plugin-react-hooks (`recommended-latest`: the rules of hooks and of the
// React Compiler) and eslint-plugin-jsx-a11y, loaded from the plugins as oxlint JS plugins, each
// rule an error. A TypeScript config can import them; oxlint reads a JSON config with no import.
// Vendored Kumo (`packages/aula-cloud-client/src/kumo/`) stays in `ignorePatterns`.

import jsxA11y from "eslint-plugin-jsx-a11y";
import react from "eslint-plugin-react";
import reactHooks from "eslint-plugin-react-hooks";
import { defineConfig } from "oxlint";

/** The JS plugins of the React rules, by their names here. */
const REACT_PLUGINS = [
  { name: "react-js", specifier: "eslint-plugin-react" },
  { name: "react-hooks-js", specifier: "eslint-plugin-react-hooks" },
  { name: "jsx-a11y-js", specifier: "eslint-plugin-jsx-a11y" },
];

/** A rule setting of an ESLint config: a level, or a level and its options. */
type Setting = number | string | readonly unknown[];

/** The rules `rules` of the plugin `from`, by the name `to` of its JS plugin here: a rule that is
 * on is an error, with its options. */
function errors(rules: Readonly<Record<string, Setting>> | undefined, from: string, to: string) {
  if (rules === undefined) throw new Error(`the plugin ${from} has no such rule set`);
  return Object.fromEntries(
    Object.entries(rules).map(([name, setting]) => {
      const [level, ...options] = Array.isArray(setting) ? setting : [setting];
      const on = level !== 0 && level !== "off";
      return [`${to}/${name.slice(from.length + 1)}`, on ? ["error", ...options] : "off"];
    }),
  );
}

/** JSON is parsed only by `parseJson` (`aula-engine/src/errors.ts`): a text from another program
 * is data in an `Either`. Tests, tooling and build scripts parse their own JSON in Node. */
const NO_JSON_PARSE = {
  object: "JSON",
  property: "parse",
  message: "Parse JSON with parseJson (aula-engine): it returns Either<SyntaxError, unknown>.",
};

/** No React effects (#1554): they run late, run twice and depend on the order of renders. The work
 * goes in an event handler, or in the shell after the state changes. The DOM work that React
 * cannot do with props (a native dialog, the scroll of a box) is two hooks in one file,
 * packages/aula-player/src/pages/dom-effects.ts, the one file whose override allows them. An override
 * that sets `no-restricted-imports` or `no-restricted-properties` replaces the base setting, so
 * each one carries these too. */
const NO_REACT_EFFECTS_MESSAGE =
  "No React effects (#1554): do the work in an event handler or in the shell after the state changes. A DOM hook goes in packages/aula-player/src/pages/dom-effects.ts. Do not give a ref callback a dependency list.";
const NO_REACT_EFFECTS = {
  name: "react",
  importNames: ["useEffect", "useLayoutEffect", "useInsertionEffect"],
  message: NO_REACT_EFFECTS_MESSAGE,
};
const NO_REACT_EFFECT_PROPERTIES = ["useEffect", "useLayoutEffect", "useInsertionEffect"].map((property) => ({
  object: "React",
  property,
  message: NO_REACT_EFFECTS_MESSAGE,
}));

/** No React context of aula: a component gets the DIY capabilities that it uses as a `capabilities`
 * prop, so its signature names them. `use` stays: it reads a promise. It goes beside each setting
 * of the React effects rule. */
const NO_REACT_CONTEXT_MESSAGE =
  "No React context: give the component a `capabilities` prop with the DIY capabilities that it uses.";
const NO_REACT_CONTEXT = {
  name: "react",
  importNames: ["createContext", "useContext"],
  message: NO_REACT_CONTEXT_MESSAGE,
};
const NO_REACT_CONTEXT_PROPERTIES = ["createContext", "useContext"].map((property) => ({
  object: "React",
  property,
  message: NO_REACT_CONTEXT_MESSAGE,
}));

/** Mocks are forbidden (AGENTS.md): the properties of `vi` that mock. */
const NO_MOCK_PROPERTIES = [
  "mock",
  "doMock",
  "doUnmock",
  "unmock",
  "hoisted",
  "spyOn",
  "stubGlobal",
  "stubEnv",
  "useFakeTimers",
  "importMock",
  "importActual",
  "fn",
  "mocked",
].map((property) => ({
  object: "vi",
  property,
  message: "Mocks are forbidden: pass a plain fake DIY capability (AGENTS.md).",
}));

/** No manual memoization in React code: the React Compiler compiles it (ADR 35) and memoizes it.
 * `useRef` stays: it holds DOM elements. */
const NO_MANUAL_MEMO_MESSAGE = "No manual memoization in React code: the React Compiler memoizes it (ADR 35).";
const NO_MANUAL_MEMO = {
  name: "react",
  importNames: ["useCallback", "useMemo", "memo"],
  message: NO_MANUAL_MEMO_MESSAGE,
};
const NO_MANUAL_MEMO_PROPERTIES = ["useCallback", "useMemo", "memo"].map((property) => ({
  object: "React",
  property,
  message: NO_MANUAL_MEMO_MESSAGE,
}));

/** The core never imports the framework: the restricted imports of the core packages and the app. */
const NO_AULA_METHOD_MESSAGE =
  "The core never imports the framework (@beff/aula-method): dependencies go project -> framework -> core.";
const NO_AULA_METHOD = { name: "@beff/aula-method", message: NO_AULA_METHOD_MESSAGE };
const NO_AULA_METHOD_PATTERNS = [
  { group: ["**/aula-method/**", "@beff/aula-method/*"], message: NO_AULA_METHOD_MESSAGE },
];

/** The one React profile of the repository (ADR 35): its rules and restrictions, for every file of
 * `packages/`, with no list: a new React file or package needs no change here. Its rules check
 * React code, so a file with no React passes them; only do not name a plain function `use…`, as the
 * hooks rules take it as a hook. The vendored Kumo block stays in `ignorePatterns`. */
const REACT = {
  files: ["packages/**/*.ts", "packages/**/*.tsx"],
  rules: {
    ...errors(react.configs.flat.recommended.rules, "react", "react-js"),
    ...errors(react.configs.flat["jsx-runtime"].rules, "react", "react-js"),
    ...errors(reactHooks.configs["recommended-latest"].rules, "react-hooks", "react-hooks-js"),
    ...errors(jsxA11y.flatConfigs.recommended.rules, "jsx-a11y", "jsx-a11y-js"),
    "no-restricted-imports": ["error", { paths: [NO_REACT_EFFECTS, NO_REACT_CONTEXT, NO_MANUAL_MEMO] }],
    "no-restricted-properties": [
      "error",
      ...NO_MOCK_PROPERTIES,
      ...NO_REACT_EFFECT_PROPERTIES,
      ...NO_REACT_CONTEXT_PROPERTIES,
      ...NO_MANUAL_MEMO_PROPERTIES,
      NO_JSON_PARSE,
    ],
  },
};

/** Video code: the top-level folders `examples/`, `fixtures/` and `projects/`. `packages/` is
 * aula's own code and has every rule. The rules for aula's implementation (DIY capabilities, no
 * mocks, the nullish and default-parameter rules, the re-export and catch rules, the style rules)
 * are off: a kit or a chapter is drawing code that a video runs, not executable source of aula,
 * and those rules only made agents contort it. It keeps the categories `correctness` and
 * `suspicious`, the promise rules, unused variables and `tsc`, which catch real bugs, and the
 * boundary test keeps its imports in line. */
const VIDEO_CODE = {
  files: ["examples/**", "fixtures/**", "projects/**"],
  rules: {
    "typescript/no-explicit-any": "off",
    "no-restricted-properties": ["error", ...NO_REACT_EFFECT_PROPERTIES, ...NO_REACT_CONTEXT_PROPERTIES, NO_JSON_PARSE],
    "no-restricted-globals": "off",
    "no-empty": "off",
    "no-underscore-dangle": "off",
    "no-shadow": "off",
    "import/first": "off",
    "import/no-anonymous-default-export": "off",
    "import/no-duplicates": "off",
    "aula/no-inline-import-type": "off",
    "aula/no-swallow": "off",
    "aula/no-default-parameters": "off",
    "aula/no-re-export": "off",
    "aula/no-useless-function-forwarder": "off",
    "aula/no-useless-type-alias": "off",
    "aula/no-strict-nullish-comparison": "off",
    "aula/no-incomplete-nullish-types": "off",
    "aula/no-nullish-coalesce-noop": "off",
    "aula/no-inline-iife": "off",
    "aula/no-catch": "off",
    // A chapter keeps its helpers next to the scene that uses them.
    "unicorn/consistent-function-scoping": "off",
  },
} as const;

export default defineConfig({
  plugins: ["typescript", "unicorn", "oxc", "import", "vitest"],
  jsPlugins: ["./packages/dev-scripts/lint-plugin.ts", ...REACT_PLUGINS],
  categories: {
    correctness: "error",
    suspicious: "error",
  },
  rules: {
    "typescript/no-explicit-any": "error",
    // Off (#1466): the nullish rules require `x?: T | null | undefined`, whose explicit
    // `undefined` on an optional parameter this rule calls a duplicate constituent.
    "typescript/no-duplicate-type-constituents": "off",
    "typescript/ban-ts-comment": [
      "error",
      {
        "ts-ignore": "allow-with-description",
        "ts-expect-error": "allow-with-description",
      },
    ],
    "no-restricted-properties": [
      "error",
      ...NO_MOCK_PROPERTIES,
      ...NO_REACT_EFFECT_PROPERTIES,
      ...NO_REACT_CONTEXT_PROPERTIES,
      NO_JSON_PARSE,
    ],
    "no-restricted-imports": ["error", { paths: [NO_REACT_EFFECTS, NO_REACT_CONTEXT] }],
    "no-global-assign": "error",
    "no-extend-native": "error",
    "no-restricted-globals": [
      "error",
      {
        name: "process",
        message:
          "Take it as a DIY capability (fs, clock, spawn, env...) from the entry point; only the entry files touch it.",
      },
      {
        name: "globalThis",
        message:
          "Take it as a DIY capability (fs, clock, spawn, env...) from the entry point; only the entry files touch it.",
      },
      {
        name: "Date",
        message:
          "Take it as a DIY capability (fs, clock, spawn, env...) from the entry point; only the entry files touch it.",
      },
      {
        name: "performance",
        message:
          "Take it as a DIY capability (fs, clock, spawn, env...) from the entry point; only the entry files touch it.",
      },
      {
        name: "fetch",
        message: "Take it as the http capability from the entry point; only the entry files touch it.",
      },
    ],
    "no-empty": "error",
    "typescript/no-floating-promises": "error",
    "typescript/no-misused-promises": "error",
    "no-underscore-dangle": [
      "error",
      {
        allow: [
          "_tag",
          // A using declaration can hold a resource until scope exit without reading it.
          "_aulaRun",
          "_busy",
          "_chapterSlot",
          "_clear",
          "_cleared",
          "_close",
          "_closeClientBrowser",
          "_closeOther",
          "_connected",
          "_held",
          "_inner",
          "_lazies",
          "_move",
          "_opened",
          "_outer",
          "_pass",
          "_repo",
          "_revoke",
          "_run",
          "_runStorage",
          "_stop",
          "_stopIssuer",
          "_stopped",
        ],
      },
    ],
    "no-unused-vars": [
      "error",
      {
        ignoreUsingDeclarations: true,
        varsIgnorePattern: "^_",
        argsIgnorePattern: "^_",
        caughtErrorsIgnorePattern: "^_",
        destructuredArrayIgnorePattern: "^_",
      },
    ],
    "no-shadow": "error",
    "import/first": "error",
    "aula/no-inline-import-type": "error",
    "import/no-anonymous-default-export": "error",
    "import/no-duplicates": "error",
    "aula/no-swallow": "error",
    "aula/no-default-parameters": "error",
    "aula/no-re-export": "error",
    "aula/no-useless-function-forwarder": "error",
    "aula/no-useless-type-alias": "error",
    "aula/no-strict-nullish-comparison": "error",
    "aula/no-incomplete-nullish-types": "error",
    "aula/no-nullish-coalesce-noop": "error",
    "aula/no-inline-iife": "error",
    "aula/no-catch": [
      "error",
      {
        files: [
          "packages/aula-project/src/bundle.ts",
          "packages/aula-player/src/webaudio.ts",
          "packages/aula-player/src/isolation/register.ts",
          "packages/aula-cli/src/program.ts",
          // The command of aula-cloud: its one top-level handler.
          "packages/aula-cloud/src/main.ts",
          "packages/aula-cli/src/commands.ts",
          "packages/aula-cli/src/pool-node.ts",
          "packages/aula-cli/src/problems.ts",
          "packages/aula-cli/src/renderer.ts",
          "packages/aula-cli/test/fixtures/pool-tasks/kinds.ts",
          "packages/aula-cli/test/manim-parity.ts#noPoints",
          "packages/aula-engine/src/user-code.ts",
          "packages/aula-engine/src/files.ts",
          "packages/aula-engine/src/errors.ts",
          "packages/aula-engine/src/engine-errors.ts",
          "packages/aula-engine/src/lazy.ts",
          "packages/aula-engine/src/run-storage.ts",
          "packages/aula-player/src/splash/markup.ts",
          "packages/aula-voice/src/node.ts",
          "packages/aula-project/src/node.ts",
          "packages/aula-project/src/pool.ts#serveTasks",
          "packages/aula-project/src/update.ts",
          "packages/aula-project/src/effects.ts",
          "packages/aula-player/src/narrator/download.ts",
          "packages/aula-player/src/narrator/serve.ts",
          "packages/aula-player/src/wake.ts",
          "packages/aula-player/src/fill-screen.ts",
          "packages/aula-player/src/view.ts#embed",
          "packages/aula-player/src/narrator/voice-request.ts#startVoiceRequest",
          "packages/web-tests/pool-harness/tasks.ts",
          "packages/web-tests/pool-harness/page.ts",
          // The Worker of aula-cloud: Cloudflare's and jose's errors that a caller handles, and an
          // error of the upload of a site, which errors the stream of its tar.
          "packages/aula-cloud-worker/src/auth.ts#validToken",
          "packages/aula-cloud-worker/src/env.ts#decodePath",
          "packages/aula-cloud-worker/src/oauth.ts#shown",
          "packages/aula-cloud-worker/src/repos.ts#repository",
          "packages/aula-cloud-worker/src/repos.ts#makeRepository",
          "packages/aula-cloud-worker/src/upload.ts#indexedStream",
          // A failed stop of a Container is no error, and a command timeout is the result of the command
          // rather than an unhandled error.
          "packages/aula-cloud-worker/src/container.ts#stopContainer",
          "packages/aula-cloud-worker/src/container.ts#runCommand",
          "packages/aula-cloud-worker/src/hosted.ts#putChecked",
          // A failed call of Cloudflare AI is the error of the narration of the build.
          "packages/aula-cloud-worker/src/narration.ts#speak",
          // A body of POST /preferences that is not JSON is a 400, not a crash of the Worker.
          "packages/aula-cloud-worker/src/preferences.ts#preferenceBody",
          "packages/aula-inertia/src/index.ts#decode",
        ],
      },
    ],
    "aula/no-own-error-check": [
      "error",
      {
        files: [
          "packages/aula-engine/src/diagnostics.ts",
          "packages/aula-engine/src/run.ts",
          "packages/aula-engine/src/load.ts",
          "packages/aula-player/src/services.ts",
          "packages/aula-project/src/pool.ts",
          "packages/aula-cli/src/commands.ts",
          "packages/aula-cli/src/problems.ts",
          "packages/aula-player/src/narrator/serve.ts",
          "packages/aula-cli/test/repository.test.ts",
          "packages/aula-project/test/repository.test.ts",
          "packages/aula-project/test/versions.test.ts",
        ],
      },
    ],
    "aula/keep-cause": "error",
  },
  // `examples/`, `fixtures/` and `projects/` are video code: the video profile (VIDEO_CODE, the
  // last override) lints them.
  // The Kumo block of aula-cloud's web app is Cloudflare's code, a `kumo add` copy with aula's patches.
  ignorePatterns: ["**/generated/**", "crates/**", "**/.claude/**", "packages/aula-cloud-client/src/kumo/**"],
  overrides: [
    // The one React profile (ADR 35), for all of packages/. It comes first: a later override that
    // sets `no-restricted-imports` or `no-restricted-properties` replaces its setting, and carries
    // the manual memoization restriction too.
    REACT,
    {
      // The one Beff parser type whose field is `unknown`: #1466 requires the explicit
      // `unknown | null | undefined`, which this rule calls redundant (parsers.ts only).
      files: ["packages/aula-project/src/parsers.ts"],
      rules: {
        "typescript/no-redundant-type-constituents": "off",
      },
    },
    {
      files: [
        "packages/aula-player/src/**/*.ts",
        "packages/aula-player/src/**/*.tsx",
        "packages/aula-player/test/**/*.ts",
        "packages/aula-player/test/**/*.tsx",
      ],
      rules: {
        "no-restricted-globals": [
          "error",
          {
            name: "process",
            message:
              "Take it as a DIY capability or from the Platform that the entry file passes to createApp; only the build package (aula-player) and the worker entry file of the pool touch the browser's globals.",
          },
          {
            name: "globalThis",
            message:
              "Take it as a DIY capability or from the Platform that the entry file passes to createApp; only the build package (aula-player) and the worker entry file of the pool touch the browser's globals.",
          },
          {
            name: "Date",
            message:
              "Take it as a DIY capability or from the Platform that the entry file passes to createApp; only the build package (aula-player) and the worker entry file of the pool touch the browser's globals.",
          },
          {
            name: "performance",
            message:
              "Take it as a DIY capability or from the Platform that the entry file passes to createApp; only the build package (aula-player) and the worker entry file of the pool touch the browser's globals.",
          },
          {
            name: "window",
            message:
              "Take it as a DIY capability or from the Platform that the entry file passes to createApp; only the build package (aula-player) and the worker entry file of the pool touch the browser's globals.",
          },
          {
            name: "document",
            message:
              "Take it as a DIY capability or from the Platform that the entry file passes to createApp; only the build package (aula-player) and the worker entry file of the pool touch the browser's globals.",
          },
          {
            name: "fetch",
            message:
              "Take it as a DIY capability or from the Platform that the entry file passes to createApp; only the build package (aula-player) and the worker entry file of the pool touch the browser's globals.",
          },
          {
            name: "requestAnimationFrame",
            message:
              "Take it as a DIY capability or from the Platform that the entry file passes to createApp; only the build package (aula-player) and the worker entry file of the pool touch the browser's globals.",
          },
          {
            name: "setTimeout",
            message:
              "Take it as a DIY capability or from the Platform that the entry file passes to createApp; only the build package (aula-player) and the worker entry file of the pool touch the browser's globals.",
          },
          {
            name: "setInterval",
            message:
              "Take it as a DIY capability or from the Platform that the entry file passes to createApp; only the build package (aula-player) and the worker entry file of the pool touch the browser's globals.",
          },
          {
            name: "AudioContext",
            message:
              "Take it as a DIY capability or from the Platform that the entry file passes to createApp; only the build package (aula-player) and the worker entry file of the pool touch the browser's globals.",
          },
          {
            name: "navigator",
            message:
              "Take it as a DIY capability or from the Platform that the entry file passes to createApp; only the build package (aula-player) and the worker entry file of the pool touch the browser's globals.",
          },
          {
            name: "location",
            message:
              "Take it as a DIY capability or from the Platform that the entry file passes to createApp; only the build package (aula-player) and the worker entry file of the pool touch the browser's globals.",
          },
          {
            name: "localStorage",
            message:
              "Take it as a DIY capability or from the Platform that the entry file passes to createApp; only the build package (aula-player) and the worker entry file of the pool touch the browser's globals.",
          },
          {
            name: "Worker",
            message:
              "Take it as a DIY capability or from the Platform that the entry file passes to createApp; only the build package (aula-player) and the worker entry file of the pool touch the browser's globals.",
          },
          {
            name: "indexedDB",
            message:
              "Take it as a DIY capability or from the Platform that the entry file passes to createApp; only the build package (aula-player) and the worker entry file of the pool touch the browser's globals.",
          },
          {
            name: "crypto",
            message:
              "Take it as a DIY capability or from the Platform that the entry file passes to createApp; only the build package (aula-player) and the worker entry file of the pool touch the browser's globals.",
          },
          {
            name: "self",
            message:
              "Take it as a DIY capability or from the Platform that the entry file passes to createApp; only the build package (aula-player) and the worker entry file of the pool touch the browser's globals.",
          },
        ],
      },
    },
    {
      files: ["packages/aula-player/test/**/*.dom.test.ts", "packages/aula-player/test/fixtures/page.ts"],
      rules: {
        "no-restricted-globals": [
          "error",
          {
            name: "process",
            message:
              "A DOM test (*.dom.test.ts, #1049) uses the document of its happy-dom environment (vitest.config.ts), and no other global.",
          },
          {
            name: "globalThis",
            message:
              "A DOM test (*.dom.test.ts, #1049) uses the document of its happy-dom environment (vitest.config.ts), and no other global.",
          },
          {
            name: "Date",
            message:
              "A DOM test (*.dom.test.ts, #1049) uses the document of its happy-dom environment (vitest.config.ts), and no other global.",
          },
          {
            name: "performance",
            message:
              "A DOM test (*.dom.test.ts, #1049) uses the document of its happy-dom environment (vitest.config.ts), and no other global.",
          },
          {
            name: "window",
            message:
              "A DOM test (*.dom.test.ts, #1049) uses the document of its happy-dom environment (vitest.config.ts), and no other global.",
          },
          {
            name: "fetch",
            message:
              "A DOM test (*.dom.test.ts, #1049) uses the document of its happy-dom environment (vitest.config.ts), and no other global.",
          },
          {
            name: "requestAnimationFrame",
            message:
              "A DOM test (*.dom.test.ts, #1049) uses the document of its happy-dom environment (vitest.config.ts), and no other global.",
          },
          {
            name: "setTimeout",
            message:
              "A DOM test (*.dom.test.ts, #1049) uses the document of its happy-dom environment (vitest.config.ts), and no other global.",
          },
          {
            name: "setInterval",
            message:
              "A DOM test (*.dom.test.ts, #1049) uses the document of its happy-dom environment (vitest.config.ts), and no other global.",
          },
          {
            name: "AudioContext",
            message:
              "A DOM test (*.dom.test.ts, #1049) uses the document of its happy-dom environment (vitest.config.ts), and no other global.",
          },
          {
            name: "navigator",
            message:
              "A DOM test (*.dom.test.ts, #1049) uses the document of its happy-dom environment (vitest.config.ts), and no other global.",
          },
          {
            name: "location",
            message:
              "A DOM test (*.dom.test.ts, #1049) uses the document of its happy-dom environment (vitest.config.ts), and no other global.",
          },
          {
            name: "localStorage",
            message:
              "A DOM test (*.dom.test.ts, #1049) uses the document of its happy-dom environment (vitest.config.ts), and no other global.",
          },
          {
            name: "Worker",
            message:
              "A DOM test (*.dom.test.ts, #1049) uses the document of its happy-dom environment (vitest.config.ts), and no other global.",
          },
          {
            name: "indexedDB",
            message:
              "A DOM test (*.dom.test.ts, #1049) uses the document of its happy-dom environment (vitest.config.ts), and no other global.",
          },
          {
            name: "crypto",
            message:
              "A DOM test (*.dom.test.ts, #1049) uses the document of its happy-dom environment (vitest.config.ts), and no other global.",
          },
          {
            name: "self",
            message:
              "A DOM test (*.dom.test.ts, #1049) uses the document of its happy-dom environment (vitest.config.ts), and no other global.",
          },
        ],
      },
    },
    {
      files: [
        "packages/aula-cli/src/cli.ts",
        // The `aula` command of the npm package, and that of the checkout.
        "packages/aula-cli/src/proxy.ts",
        "packages/aula-cli/scripts/aula.ts",
        "packages/aula-cli/test/proxy.test.ts",
        "packages/aula-cli/src/bare/run.ts",
        "packages/aula-cli/src/bare/globals.ts",
        "packages/aula-cli/scripts/build-bare.ts",
        "packages/aula-cli/test/program.ts",
        "packages/aula-cli/test/fixtures/bare/host.ts",
        "packages/aula-cli/test/bare.test.ts",
        "packages/aula-cli/test/bare-network.test.ts",
        "packages/aula-cli/test/bare-dev.test.ts",
        "packages/aula-cli/test/bare-export.test.ts",
        "packages/aula-cli/test/fixtures/bare/commands.ts",
        "packages/aula-cli/test/fixtures/bare/network.ts",
        "packages/aula-cli/test/fixtures/bare/dev.ts",
        "packages/aula-cli/test/fixtures/bare/export.ts",
        "packages/aula-cli/test/fixtures/bare/ways.ts",
        "packages/aula-project/test/compare-install.ts",
        "packages/aula-cli/src/pool-worker.ts",
        "packages/aula-cli/test/pool-node.test.ts",
        "packages/aula-cli/test/fixtures/test-pool.ts",
        "packages/aula-cli/test/fixtures/pool-tasks/*.ts",
        "packages/aula-cli/test/export.test.ts",
        "packages/aula-cli/test/export-host.test.ts",
        "packages/aula-cli/test/fixtures/large-morph/preview.ts",
        "packages/aula-cli/test/check-pool.test.ts",
        "packages/aula-cli/test/dev/dev.test.ts",
        "packages/tts-tests/test/release.test.ts",
        "packages/aula-cli/test/manim-parity.test.ts",
        "packages/aula-cli/test/golden-frames.test.ts",
        "packages/aula-cli/test/compile-cache.test.ts",
        "packages/aula-engine/scripts/engine-build.ts",
        "packages/aula-engine/scripts/components-cache.ts",
        "packages/aula-engine/scripts/rust-licenses.ts",
        "packages/aula-cloud-worker/scripts/build.ts",
        "packages/aula/scripts/*.ts",
        "packages/aula-method/scripts/*.ts",
        "packages/dev-scripts/*.ts",
        "packages/dev-scripts/build-host/*.ts",
        "packages/dev-scripts/test/*.ts",
        "packages/tts-tests/scripts/*.ts",
        "packages/web-tests/playwright.config.ts",
        "packages/web-tests/build-sites.ts",
        "packages/web-tests/tests/pool.spec.ts",
        "packages/web-tests/tests/isolation.spec.ts",
        "packages/web-tests/tests/cloud.spec.ts",
        "packages/web-tests/cloud-setup.ts",
        "packages/web-tests/cloud-dev.ts",
        "packages/web-tests/pool-harness/page.ts",
        "packages/aula-player/src/main.ts",
        "packages/aula-player/src/main-lite.ts",
        // The Worker of aula-cloud: the bag of its entries (the fetch handler and the classes that
        // workerd calls) is the only file that touches the globals.
        "packages/aula-cloud-worker/src/capabilities.ts",
        // The command of aula-cloud: its entry.
        "packages/aula-cloud/src/main.ts",
        // The script of the MCP card of aula-cloud: its entry.
        "packages/aula-cloud-client/src/card.ts",
        // The web app of aula-cloud: its entry.
        "packages/aula-cloud-client/src/main.tsx",
        "packages/aula-homepage/build.ts",
        "packages/aula-player/vite.ts",
        "packages/aula-player/src/pool/pool-worker-main.ts",
        "packages/aula-player/src/pool/pool-worker.ts",
        "packages/aula-player/src/isolation/isolation-worker.ts",
      ],
      rules: {
        "no-restricted-globals": "off",
      },
    },
    {
      files: [
        "packages/aula/**/*.ts",
        "packages/aula-engine/**/*.ts",
        "packages/aula-cli/**/*.ts",
        "packages/aula-voice/**/*.ts",
        "packages/aula-video/**/*.ts",
        "packages/aula-music/**/*.ts",
        "packages/aula-project/**/*.ts",
        "packages/aula-player/**/*.ts",
        "packages/aula-player/**/*.tsx",
        "packages/aula-ui/**/*.ts",
        "packages/aula-ui/**/*.tsx",
      ],
      rules: {
        "no-restricted-imports": [
          "error",
          {
            paths: [NO_REACT_EFFECTS, NO_REACT_CONTEXT, NO_MANUAL_MEMO, NO_AULA_METHOD],
            patterns: NO_AULA_METHOD_PATTERNS,
          },
        ],
      },
    },
    // Tests, tooling and build scripts parse their own JSON in Node; only aula's source uses
    // `parseJson`. `parseJson` itself, the splash's standalone browser script and the `aula` command
    // of the npm package are the exceptions: the two scripts cannot import the engine.
    {
      files: [
        "packages/*/test/**/*.ts",
        "packages/*/test/**/*.tsx",
        "packages/*/scripts/**/*.ts",
        "packages/dev-scripts/**/*.ts",
        "packages/web-tests/**/*.ts",
        "packages/aula-player/vite.ts",
        "packages/aula-engine/src/errors.ts",
        "packages/aula-cli/src/proxy.ts",
        "packages/aula-cloud-client/vite.config.ts",
        "packages/aula-player/src/splash/markup.ts",
      ],
      rules: {
        "no-restricted-properties": [
          "error",
          ...NO_MOCK_PROPERTIES,
          ...NO_REACT_EFFECT_PROPERTIES,
          ...NO_REACT_CONTEXT_PROPERTIES,
          ...NO_MANUAL_MEMO_PROPERTIES,
        ],
      },
    },
    // Each move inside the aula-cloud web app is an Inertia visit (#2246): no `<a>` (a `Link` of
    // @inertiajs/react), no `window.location` and no `window.fetch` (`router`). The top bar of
    // aula-ui takes `onNavigate` from the app. The entry main.tsx is the one exception: it loads
    // the page again when a chunk of an old build is gone.
    {
      files: ["packages/aula-cloud-client/src/*.tsx"],
      rules: {
        "react-js/forbid-elements": [
          "error",
          { forbid: [{ element: "a", message: "a move inside the web app is an Inertia visit: use Link (#2246)" }] },
        ],
        "no-restricted-properties": [
          "error",
          ...NO_MOCK_PROPERTIES,
          ...NO_REACT_EFFECT_PROPERTIES,
          ...NO_REACT_CONTEXT_PROPERTIES,
          ...NO_MANUAL_MEMO_PROPERTIES,
          NO_JSON_PARSE,
          ...["location", "fetch"].map((property) => ({
            object: "window",
            property,
            message: "A move inside the web app is an Inertia visit: use router of @inertiajs/react (#2246).",
          })),
        ],
      },
    },
    {
      files: ["packages/aula-cloud-client/src/main.tsx"],
      rules: {
        "no-restricted-properties": [
          "error",
          ...NO_MOCK_PROPERTIES,
          ...NO_REACT_EFFECT_PROPERTIES,
          ...NO_REACT_CONTEXT_PROPERTIES,
          ...NO_MANUAL_MEMO_PROPERTIES,
          NO_JSON_PARSE,
        ],
      },
    },
    // The one file with React effects (#1554): the DOM hooks of the pages. It keeps the other
    // restricted imports of the page code.
    {
      files: ["packages/aula-player/src/pages/dom-effects.ts"],
      rules: {
        "no-restricted-imports": [
          "error",
          { paths: [NO_REACT_CONTEXT, NO_MANUAL_MEMO, NO_AULA_METHOD], patterns: NO_AULA_METHOD_PATTERNS },
        ],
      },
    },
    {
      files: [
        "packages/aula-cli/src/*-task.ts",
        "packages/aula-voice/src/cue-task.ts",
        "packages/aula-player/src/build/build-task.ts",
        "packages/aula-player/src/render/render-task.ts",
      ],
      rules: {
        "no-restricted-imports": [
          "error",
          {
            paths: [
              NO_REACT_EFFECTS,
              NO_REACT_CONTEXT,
              NO_MANUAL_MEMO,
              {
                name: "node:child_process",
                message:
                  "A task never puts a task on the worker pool and waits for it (#938): a task module does not import the pool's Node transport or child_process.",
              },
              {
                name: "aula-project",
                message:
                  "A task never puts a task on the worker pool and waits for it (#938): a task module does not import the pool's Node transport or child_process.",
                allowTypeImports: true,
              },
            ],
            patterns: [
              {
                group: ["**/pool-node.ts", "**/pool-worker.ts", "**/pool.ts", "**/pool-browser.ts"],
                message:
                  "A task never puts a task on the worker pool and waits for it (#938): a task module does not import the pool's Node transport or child_process.",
              },
            ],
          },
        ],
      },
    },
    VIDEO_CODE,
  ],
  settings: {
    react: {
      version: "19.3",
    },
  },
});
