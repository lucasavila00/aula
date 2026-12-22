// The declaration of the web app and the one of the server in Rust (crates/aula-cloud-server) are the
// same: both tests compare with crates/aula-cloud-server/src/pages/declaration.json. After a change of
// a page, write the file again with `pnpm vitest run app.test.ts -u`, then change the Rust types.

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

test("the pages and the fields of their data are those that the server in Rust has", async () => {
  const { pages, components } = cloudApp.decl;
  const declaration = {
    pages: Object.fromEntries(Object.entries(pages).map(([path, { component }]) => [path, component])),
    components: Object.fromEntries(
      Object.entries(components).map(([component, parser]) => {
        const fields = new Set<string>();
        addFields(parser.schema(), "", fields);
        return [component, [...fields].toSorted()];
      }),
    ),
  };
  await expect(`${JSON.stringify(declaration, null, 2)}\n`).toMatchFileSnapshot(
    "../../../crates/aula-cloud-server/src/pages/declaration.json",
  );
});
