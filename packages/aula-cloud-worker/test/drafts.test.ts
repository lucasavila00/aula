// The names of the drafts (src/drafts.ts): the table is made on first use, the first push names a
// draft and a later push or rename keeps it, and a draft with no row falls back to its branch.

import { expect, test } from "vitest";

import { cleanDraftName, displayDraftName, draftName, draftNamesOf, nameDraft, renameDraft } from "../src/drafts.ts";
import { bindingsOf } from "./capabilities.ts";
import { memoryD1 } from "./d1.ts";

test("a draft with no row shows its branch, and the table is made on first use", async () => {
  const db = memoryD1(async () => {});
  const capabilities = bindingsOf({ DB: db });
  expect(await draftName(capabilities, "finance", "ana/intro")).toBeUndefined();
  expect(await displayDraftName(capabilities, "finance", "ana/intro")).toBe("ana/intro");
  expect(await draftNamesOf(capabilities, "finance")).toEqual(new Map());
});

test("the first push names a draft, a later push keeps its name, and a rename replaces it", async () => {
  const db = memoryD1(async () => {});
  const capabilities = bindingsOf({ DB: db });
  await nameDraft(capabilities, "finance", "ana/intro", "Add the intro");
  expect(await draftName(capabilities, "finance", "ana/intro")).toBe("Add the intro");
  // A later push never replaces the name that a person may have changed.
  await nameDraft(capabilities, "finance", "ana/intro", "Another subject");
  expect(await draftName(capabilities, "finance", "ana/intro")).toBe("Add the intro");
  // Rename saves the new name, as one line.
  await renameDraft(capabilities, "finance", "ana/intro", "  Intro\r\nwith the voice  ");
  expect(await draftName(capabilities, "finance", "ana/intro")).toBe("Intro with the voice");
  expect(await displayDraftName(capabilities, "finance", "ana/intro")).toBe("Intro with the voice");
  // A rename of a draft with no row names it too.
  await renameDraft(capabilities, "finance", "ana/other", "The other draft");
  expect(await draftNamesOf(capabilities, "finance")).toEqual(
    new Map([
      ["ana/intro", "Intro with the voice"],
      ["ana/other", "The other draft"],
    ]),
  );
  expect(await draftNamesOf(capabilities, "other")).toEqual(new Map());
});

test("cleanDraftName keeps one line", () => {
  expect(cleanDraftName(" Add the docs\npage ")).toBe("Add the docs page");
});
