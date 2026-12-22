// The declaration of the web app and the one of the server in Rust (crates/aula-cloud-server) are the
// same: both tests compare with crates/aula-cloud-server/src/pages/declaration.json. After a change of
// a page or an action, write the file again with `pnpm vitest run app.test.ts -u`, then change the Rust types.

import type { JSONSchema7 } from "@beff/client";
import { expect, test } from "vitest";

import { cloudApp } from "../src/index.ts";

/** Adds the name of each field of `schema`, with the fields that it is in: `builds.n`. */
function addFields(schema: JSONSchema7 | boolean | null | undefined, start: string, fields: Set<string>): void {
  if (schema == null || typeof schema === "boolean") return;
  for (const [name, part] of Object.entries(schema.properties ?? {})) {
    fields.add(`${start}${name}`);
    addFields(part, `${start}${name}.`, fields);
  }
  const parts = [schema.items, schema.additionalProperties, schema.anyOf, schema.oneOf, schema.allOf].flat();
  for (const part of parts) addFields(part, start, fields);
}

/** The names of the fields of a value, sorted. */
function fieldsOf(schema: JSONSchema7): readonly string[] {
  const fields = new Set<string>();
  addFields(schema, "", fields);
  return [...fields].toSorted();
}

test("the pages, the actions and the fields of their data are those that the server in Rust has", async () => {
  const { pages, components, actions } = cloudApp.decl;
  const declaration = {
    pages: Object.fromEntries(Object.entries(pages).map(([path, { component }]) => [path, component])),
    components: Object.fromEntries(
      Object.entries(components).map(([component, parser]) => [component, fieldsOf(parser.schema())]),
    ),
    actions: Object.fromEntries(Object.entries(actions).map(([path, parser]) => [path, fieldsOf(parser.schema())])),
  };
  await expect(`${JSON.stringify(declaration, null, 2)}\n`).toMatchFileSnapshot(
    "../../../crates/aula-cloud-server/src/pages/declaration.json",
  );
});
