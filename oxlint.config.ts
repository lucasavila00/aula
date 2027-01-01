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

/** JSON is parsed only by `parseJson` (`aula-contract/src/either.ts`): a text from another program
 * is data in an `Either`. Tests, tooling and build scripts parse their own JSON in Node. */
const NO_JSON_PARSE = {
  object: "JSON",
  property: "parse",
  message: "Parse JSON with parseJson (aula-contract/either): it returns Either<SyntaxError, unknown>.",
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
    // `Head` of @inertiajs/react knows a tag by its `head-key`.
    "react-js/no-unknown-property": ["error", { ignore: ["head-key"] }],
    ...errors(reactHooks.configs["recommended-latest"].rules, "react-hooks", "react-hooks-js"),
    ...errors(jsxA11y.flatConfigs.recommended.rules, "jsx-a11y", "jsx-a11y-js"),
    "aula/heading-has-level": "error",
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

/** In the web app of aula-cloud, only a button, a link or an item of a menu has `onClick` (ADR 37): a browser cannot open a
 * row or a box with a click listener in a new tab. The elements of the DOM are a list of those that have no action of their
 * own, because the rule has no list of the others. */
const NO_CLICK_MESSAGE =
  "Only a button, a link or a menu item has onClick. A row that opens a page is a LinkRow with a RowLink (packages/aula-cloud-client/src/link-row.tsx, ADR 37).";
const CLICKS = {
  files: ["packages/aula-cloud-client/src/**/*.tsx"],
  rules: {
    "react-js/forbid-component-props": [
      "error",
      {
        forbid: [
          {
            propName: "onClick",
            allowedForPatterns: ["*Button", "*Link", "*.Item", "*.Action"],
            message: NO_CLICK_MESSAGE,
          },
        ],
      },
    ],
    "react-js/forbid-dom-props": [
      "error",
      {
        forbid: [
          {
            propName: "onClick",
            disallowedFor: [
              ...["table", "thead", "tbody", "tfoot", "tr", "td", "th", "ol", "ul", "li", "dl", "dt", "dd"],
              ...[
                "div",
                "span",
                "p",
                "h1",
                "h2",
                "h3",
                "h4",
                "h5",
                "h6",
                "strong",
                "em",
                "code",
                "pre",
                "time",
                "mark",
              ],
              ...["main", "section", "article", "aside", "header", "footer", "nav", "figure", "img", "svg", "video"],
            ],
            message: NO_CLICK_MESSAGE,
          },
        ],
      },
    ],
  },
} as const;

/** The files of the web app of aula-cloud with each text in the catalogs of the languages (#2589). */
const TRANSLATED = {
  files: [
    "about-dialog",
    "activity",
    "agent-steps",
    "annotations",
    "archived-badge",
    "ask-dialog",
    "authorize",
    "changes",
    "closed-issues",
    "commits-table",
    "copy-text",
    "document-head",
    "done-by",
    "download-button",
    "draft-badge",
    "draft-comments",
    "draft-link",
    "error-page",
    "face",
    "facts-line",
    "feedback-item",
    "feedback-list",
    "feedback-place",
    "filled",
    "form-dialog",
    "git-parts",
    "home",
    "home-shell",
    "info-menu",
    "install-lists",
    "install-settings",
    "issues",
    "item-head",
    "link-row",
    "list-head",
    "listed",
    "local-time",
    "marked",
    "more-menu",
    "name-dialog",
    "name-fields",
    "name-form",
    "narration",
    "narration-chart",
    "new-comment-dialog",
    "new-issue-dialog",
    "org-settings",
    "orgs",
    "page-button",
    "page-controls",
    "page-link",
    "page-tabs",
    "page-tag",
    "part",
    "people",
    "person-settings",
    "project",
    "project-issues",
    "project-search",
    "project-settings",
    "prompt-dialog",
    "prompt-menu",
    "reason-dialog",
    "rename-dialog",
    "retry-button",
    "revisions",
    "save-select",
    "sentence-picker",
    "share",
    "shell",
    "state-banner",
    "top-bar",
    "videos",
    "visibility",
    "way-back",
    "word-count",
  ].map((name) => `packages/aula-cloud-client/src/${name}.tsx`),
  rules: { "aula/no-own-text": "error" },
} as const;

/** A move to a page of the web app of aula-cloud is a link (ADR 37). */
const PAGE_LINK_MESSAGE =
  "A move to a page is a link: a PageLink, an InertiaLink, a PageButton (packages/aula-cloud-client/src/page-button.tsx) or a RowLink (link-row.tsx), or the LinkButton of Kumo for an address that is no page of the app (ADR 37).";

/** The elements that no file of the web app of aula-cloud draws itself (ADR 37). */
const PAGE_LINK = { element: "a", message: PAGE_LINK_MESSAGE };
const LOCAL_TIME = {
  element: "time",
  message:
    "A time is in the time zone of the person: use LocalTime, LocalDay or LocalHour (packages/aula-cloud-client/src/local-time.tsx, ADR 37).",
};
const ASKS = {
  element: "LayerDialog.Alert",
  message: "A dialog that asks before an action is AskDialog (packages/aula-cloud-client/src/ask-dialog.tsx, ADR 37).",
};

/** Kumo's `Link` has a look and no click: only `PageLink` joins it to the click of a page. */
const KUMO_LINK = {
  name: "@cloudflare/kumo",
  importNames: ["Link"],
  message:
    "A link in a text to a page is a PageLink (packages/aula-cloud-client/src/page-link.tsx). A row that opens a page has a RowLink (link-row.tsx, ADR 37).",
};
/** The visits from code. */
const VISITS = {
  name: "aula-inertia/react",
  importNames: ["navigate", "visitLink"],
  message: PAGE_LINK_MESSAGE,
};

/** The properties that no file of the web app of aula-cloud uses: those of `REACT`, and the ways to open an address with no
 * link. */
const WEB_APP_PROPERTIES = [
  ...NO_MOCK_PROPERTIES,
  ...NO_REACT_EFFECT_PROPERTIES,
  ...NO_REACT_CONTEXT_PROPERTIES,
  ...NO_MANUAL_MEMO_PROPERTIES,
  NO_JSON_PARSE,
  { object: "window", property: "open", message: PAGE_LINK_MESSAGE },
  { object: "document", property: "createElement", message: PAGE_LINK_MESSAGE },
];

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
    // Off: each use of `_` and of a helper inside a function was right, and needed an exception (ADR 84).
    "no-underscore-dangle": "off",
    "unicorn/consistent-function-scoping": "off",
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
          "packages/aula-voice/src/sound-output.ts",
          "packages/aula-cli/src/proxy.ts#installed",
          "packages/dev-scripts/test/manim-parity.ts#noPoints",
          "packages/aula-engine/src/user-code.ts",
          "packages/aula-contract/src/either.ts",
          "packages/aula-engine/src/engine-errors.ts",
          "packages/aula-engine/src/lazy.ts",
          "packages/aula-engine/src/run-storage.ts",
          "packages/aula-player/src/splash/markup.ts",
          "packages/aula-player/src/wake.ts",
          "packages/aula-player/src/fill-screen.ts",
          "packages/aula-player/src/view.ts#embed",
        ],
      },
    ],
    "aula/no-own-error-check": [
      "error",
      {
        files: ["packages/aula-engine/src/diagnostics.ts"],
      },
    ],
    "aula/keep-cause": "error",
    // A package uses another one only by its name: no path leaves its folder (ADR 84).
    "aula/stay-in-package": "error",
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
    CLICKS,
    TRANSLATED,
    {
      files: [
        "packages/aula-player/src/**/*.ts",
        "packages/aula-player/src/**/*.tsx",
        "packages/aula-player/test/**/*.ts",
        "packages/aula-voice/src/**/*.ts",
      ],
      rules: {
        "no-restricted-globals": [
          "error",
          {
            name: "process",
            message:
              "Take it as a DIY capability or from the Platform that the entry file passes to createApp; only the build package (aula-player) and the entry files of the workers touch the browser's globals.",
          },
          {
            name: "globalThis",
            message:
              "Take it as a DIY capability or from the Platform that the entry file passes to createApp; only the build package (aula-player) and the entry files of the workers touch the browser's globals.",
          },
          {
            name: "Date",
            message:
              "Take it as a DIY capability or from the Platform that the entry file passes to createApp; only the build package (aula-player) and the entry files of the workers touch the browser's globals.",
          },
          {
            name: "performance",
            message:
              "Take it as a DIY capability or from the Platform that the entry file passes to createApp; only the build package (aula-player) and the entry files of the workers touch the browser's globals.",
          },
          {
            name: "window",
            message:
              "Take it as a DIY capability or from the Platform that the entry file passes to createApp; only the build package (aula-player) and the entry files of the workers touch the browser's globals.",
          },
          {
            name: "document",
            message:
              "Take it as a DIY capability or from the Platform that the entry file passes to createApp; only the build package (aula-player) and the entry files of the workers touch the browser's globals.",
          },
          {
            name: "fetch",
            message:
              "Take it as a DIY capability or from the Platform that the entry file passes to createApp; only the build package (aula-player) and the entry files of the workers touch the browser's globals.",
          },
          {
            name: "requestAnimationFrame",
            message:
              "Take it as a DIY capability or from the Platform that the entry file passes to createApp; only the build package (aula-player) and the entry files of the workers touch the browser's globals.",
          },
          {
            name: "setTimeout",
            message:
              "Take it as a DIY capability or from the Platform that the entry file passes to createApp; only the build package (aula-player) and the entry files of the workers touch the browser's globals.",
          },
          {
            name: "setInterval",
            message:
              "Take it as a DIY capability or from the Platform that the entry file passes to createApp; only the build package (aula-player) and the entry files of the workers touch the browser's globals.",
          },
          {
            name: "AudioContext",
            message:
              "Take it as a DIY capability or from the Platform that the entry file passes to createApp; only the build package (aula-player) and the entry files of the workers touch the browser's globals.",
          },
          {
            name: "navigator",
            message:
              "Take it as a DIY capability or from the Platform that the entry file passes to createApp; only the build package (aula-player) and the entry files of the workers touch the browser's globals.",
          },
          {
            name: "location",
            message:
              "Take it as a DIY capability or from the Platform that the entry file passes to createApp; only the build package (aula-player) and the entry files of the workers touch the browser's globals.",
          },
          {
            name: "localStorage",
            message:
              "Take it as a DIY capability or from the Platform that the entry file passes to createApp; only the build package (aula-player) and the entry files of the workers touch the browser's globals.",
          },
          {
            name: "Worker",
            message:
              "Take it as a DIY capability or from the Platform that the entry file passes to createApp; only the build package (aula-player) and the entry files of the workers touch the browser's globals.",
          },
          {
            name: "indexedDB",
            message:
              "Take it as a DIY capability or from the Platform that the entry file passes to createApp; only the build package (aula-player) and the entry files of the workers touch the browser's globals.",
          },
          {
            name: "crypto",
            message:
              "Take it as a DIY capability or from the Platform that the entry file passes to createApp; only the build package (aula-player) and the entry files of the workers touch the browser's globals.",
          },
          {
            name: "self",
            message:
              "Take it as a DIY capability or from the Platform that the entry file passes to createApp; only the build package (aula-player) and the entry files of the workers touch the browser's globals.",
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
        // The `aula` command of the npm package, and that of the checkout.
        "packages/aula-cli/src/proxy.ts",
        "packages/aula-cli/scripts/aula.ts",
        "packages/aula-cli/test/proxy.test.ts",
        "packages/aula-cli/scripts/build-aula.ts",
        "packages/aula-cli/scripts/program-file.ts",
        "packages/aula-cli/scripts/pack-published.ts",
        "packages/aula-cli/scripts/program-licenses.ts",
        "packages/aula-cli/scripts/typescript.ts",
        // It starts the program with the environment of the test.
        "packages/aula-cli/test/support/*.ts",
        "packages/aula-cli/test/program/*.ts",
        "packages/dev-scripts/test/manim-parity.test.ts",
        "packages/dev-scripts/test/golden-frames.test.ts",
        "packages/aula-engine/scripts/core-module-build.ts",
        "packages/aula-engine/scripts/engine-build.ts",
        "packages/aula-engine/scripts/rust-licenses.ts",
        // The entry of the tests: the hosted files of its bag come from the asset cache.
        "packages/aula-engine/test/page-engine.ts",
        "packages/aula-method/scripts/*.ts",
        "packages/dev-scripts/*.ts",
        "packages/dev-scripts/test/*.ts",
        "packages/aula-cli/scripts/onnx-output.ts",
        "packages/web-tests/playwright.config.ts",
        "packages/web-tests/build-sites.ts",
        "packages/web-tests/golden-update.ts",
        "packages/aula-storybook/cloud-fixtures.ts",
        "packages/web-tests/tests/cloud.spec.ts",
        "packages/web-tests/tests/cloud-sign-in.spec.ts",
        "packages/web-tests/tests/one-vm.spec.ts",
        "packages/web-tests/cloud-setup.ts",
        "packages/aula-player/src/main.ts",
        "packages/aula-player/src/main-lite.ts",
        "packages/aula-player/src/main-sounds.tsx",
        // The script of the MCP card of aula-cloud: its entry.
        "packages/aula-cloud-client/src/card.ts",
        // The web app of aula-cloud: its entry.
        "packages/aula-cloud-client/src/main.tsx",
        "packages/aula-homepage/build.ts",
        // The files that a page loads as `@beff/aula-voice`: its entries.
        "packages/aula-voice/src/index.ts",
        "packages/aula-voice/src/worker-file.ts",
        "packages/aula-player/src/workers/paint-worker.ts",
        "packages/aula-player/src/workers/worker-scope.ts",
      ],
      rules: {
        "no-restricted-globals": "off",
      },
    },
    {
      files: [
        "packages/aula/**/*.ts",
        "packages/aula-engine/**/*.ts",
        "packages/aula-contract/**/*.ts",
        "packages/aula-cli/**/*.ts",
        "packages/aula-project/**/*.ts",
        "packages/aula-player/**/*.ts",
        "packages/aula-player/**/*.tsx",
        "packages/aula-ui/**/*.ts",
        "packages/aula-ui/**/*.tsx",
        "packages/aula-voice/**/*.ts",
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
        "packages/aula-contract/src/either.ts",
        "packages/aula-cli/src/proxy.ts",
        "packages/aula-cloud-client/vite.config.ts",
        "packages/aula-storybook/build-player-site.ts",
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
    // The links of the aula-cloud web app (ADR 37). `CLICKS` above has the rule for `onClick`. The card of a chat
    // (card-view.ts) is no page of the web app: it has no React.
    {
      files: ["packages/aula-cloud-client/src/*.{ts,tsx}"],
      excludeFiles: ["packages/aula-cloud-client/src/card-view.ts"],
      rules: {
        "react-js/forbid-elements": ["error", { forbid: [PAGE_LINK, LOCAL_TIME, ASKS] }],
        "no-restricted-imports": [
          "error",
          {
            paths: [NO_REACT_EFFECTS, NO_REACT_CONTEXT, NO_MANUAL_MEMO, VISITS, KUMO_LINK],
          },
        ],
        "no-restricted-properties": [
          "error",
          ...WEB_APP_PROPERTIES,
          ...["location", "fetch"].map((property) => ({ object: "window", property, message: PAGE_LINK_MESSAGE })),
        ],
      },
    },
    // The one place that draws a time.
    {
      files: ["packages/aula-cloud-client/src/local-time.tsx"],
      rules: { "react-js/forbid-elements": ["error", { forbid: [PAGE_LINK, ASKS] }] },
    },
    // The one dialog that asks.
    {
      files: ["packages/aula-cloud-client/src/ask-dialog.tsx"],
      rules: { "react-js/forbid-elements": ["error", { forbid: [PAGE_LINK, LOCAL_TIME] }] },
    },
    // The visits from code: the look of a button for a link, the code browser, whose links are those of
    // Kumo, and the `onPlay` of a card that is a link.
    {
      files: ["page-button.tsx", "code.tsx", "listed.tsx", "project.tsx"].map(
        (file) => `packages/aula-cloud-client/src/${file}`,
      ),
      rules: {
        "no-restricted-imports": ["error", { paths: [NO_REACT_EFFECTS, NO_REACT_CONTEXT, NO_MANUAL_MEMO, KUMO_LINK] }],
      },
    },
    // The link in a text to a page, and that of About to another site.
    {
      files: ["page-link.tsx", "about-dialog.tsx"].map((file) => `packages/aula-cloud-client/src/${file}`),
      rules: {
        "no-restricted-imports": ["error", { paths: [NO_REACT_EFFECTS, NO_REACT_CONTEXT, NO_MANUAL_MEMO, VISITS] }],
      },
    },
    // The entry loads the page again when a chunk of an old build is gone.
    {
      files: ["packages/aula-cloud-client/src/main.tsx"],
      rules: { "no-restricted-properties": ["error", ...WEB_APP_PROPERTIES] },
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
    VIDEO_CODE,
  ],
  settings: {
    react: {
      version: "19.3",
    },
  },
});
