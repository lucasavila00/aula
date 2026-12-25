// Writes the table of rules of the method into `reference/kits.md`, between `<!-- rules:start -->`
// and `<!-- rules:end -->`. `--check` exits with 1 when the file is stale; `check-static.ts` runs
// it with `--check`.
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { rules } from "../src/rules/index.ts";

const PACKAGE = fileURLToPath(new URL("..", import.meta.url));
const FILE = join(PACKAGE, "reference/kits.md");
const START = "<!-- rules:start -->";
const END = "<!-- rules:end -->";

/** The labels of the narration languages in the table. */
const LANGUAGES = [
  { key: "en", label: "en" },
  { key: "pt-BR", label: "pt-BR" },
  { key: "es", label: "es-419" },
] as const;

/** A value of an option in the table. */
const valueText = (value: unknown): string => (typeof value === "number" ? String(value) : JSON.stringify(value));

/** The options of a rule as `name = value`, separated by commas. */
function optionsText(options: Readonly<Record<string, unknown>>): string {
  const entries = Object.entries(options);
  if (entries.length === 0) return "—";
  return entries.map(([name, value]) => `\`${name} = ${valueText(value)}\``).join(", ");
}

/** The values of the languages where they differ from the default options of the rule. */
function languageText(rule: (typeof rules)[keyof typeof rules]): string {
  const defaults = optionsText(rule.options);
  const changed = LANGUAGES.flatMap(({ key, label }) => {
    const options = { ...rule.options, ...rule.languages?.[key] };
    return optionsText(options) === defaults ? [] : [`\`${label}\`: ${optionsText(options)}`];
  });
  return changed.length === 0 ? "—" : changed.join("; ");
}

/** The Markdown table of the rules of the method. */
function table(): string {
  const lines = [
    "| Rule | Default severity | Options | en / pt-BR / es-419 | What it finds |",
    "| --- | --- | --- | --- | --- |",
  ];
  for (const [id, rule] of Object.entries(rules)) {
    const severity = rule.severity ?? "warn";
    lines.push(
      `| \`${id}\` | \`${severity}\` | ${optionsText(rule.options)} | ${languageText(rule)} | ${rule.summary} |`,
    );
  }
  return lines.join("\n");
}

const text = readFileSync(FILE, "utf8");
const start = text.indexOf(START);
const end = text.indexOf(END);
if (start < 0 || end < 0 || end < start) {
  throw new Error(`${FILE}: missing the markers ${START} and ${END}`);
}
const updated = `${text.slice(0, start + START.length)}\n${table()}\n${text.slice(end)}`;

if (process.argv.includes("--check")) {
  if (updated !== text) {
    console.error(
      "reference/kits.md: the rule table is not current; run `node packages/aula-method/scripts/rule-table.ts`.",
    );
    process.exitCode = 1;
  }
} else {
  writeFileSync(FILE, updated);
}
