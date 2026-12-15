import { expect, test } from "vitest";

import { diagnosticText, type ShownDiagnostic } from "../../src/build/protocol.ts";

test("diagnosticText is the text the build worker wrote on the diagnostic (`shown`)", () => {
  const diagnostic: ShownDiagnostic = {
    severity: "error",
    message: "bad",
    stack: [],
    related: [],
    text: "index.ts:1:1: bad",
  };
  expect(diagnosticText(diagnostic)).toBe("index.ts:1:1: bad");
});
