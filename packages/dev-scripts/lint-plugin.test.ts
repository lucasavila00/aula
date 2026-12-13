// `aula/no-inline-import-type` (lint-plugin.ts): an inline import type member expression
// (`import("./y").T`) is reported, wherever it appears; a bare import type (`import("./y")`, no
// qualifier) is not this pattern. The rule is driven here with a plain fake context: the visitor
// for `TSImportType` nodes, and the messages it reports.
import { expect, test } from "vitest";

import plugin from "./lint-plugin.ts";

const MESSAGE =
  "use a module-level import type instead of an inline import type member expression: import the type at the top and name it there";

/** The messages `aula/no-inline-import-type` reports for one `TSImportType` node shape. */
function messagesFor(node: {
  type: "TSImportType";
  qualifier?: { type: string; name?: string; left?: { type: string }; right?: { type: string } } | null;
}): string[] {
  const messages: string[] = [];
  const visitors = plugin.rules["no-inline-import-type"].create({
    cwd: "/repo",
    filename: "/repo/probe.ts",
    options: [],
    report: (problem) => {
      messages.push(problem.message);
    },
  });
  visitors.TSImportType(node);
  return messages;
}

test("an inline import type with a qualifier is reported", () => {
  expect(messagesFor({ type: "TSImportType", qualifier: { type: "Identifier", name: "T" } })).toEqual([MESSAGE]);
});

test("an inline import type with a qualified name is reported", () => {
  expect(
    messagesFor({
      type: "TSImportType",
      qualifier: {
        type: "TSQualifiedName",
        left: { type: "Identifier" },
        right: { type: "Identifier" },
      },
    }),
  ).toEqual([MESSAGE]);
});

test("a bare import type, with a null qualifier, is not reported", () => {
  expect(messagesFor({ type: "TSImportType", qualifier: null })).toEqual([]);
});

test("an import type with no qualifier is not reported", () => {
  expect(messagesFor({ type: "TSImportType" })).toEqual([]);
});
