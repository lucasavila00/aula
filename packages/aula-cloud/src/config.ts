// The Wrangler config of an install: the base config of the release (wrangler.base.jsonc of
// @beff/aula-cloud) with the routes, the vars and the placement of the install's aula-cloud.jsonc. The edits keep
// the comments of the base config.

import { printErrors } from "@beff/client";
import { VOICE_TABLE, LIMIT_VARS, limitsOf } from "aula-cloud-core";
import { applyEdits, modify, type ParseError, parse, printParseErrorCode } from "jsonc-parser";

import { type InstallSettings, Parsers } from "./parsers.ts";

/** The file of the install's settings. */
export const SETTINGS_FILE = "aula-cloud.jsonc";

const FIX = `correct ${SETTINGS_FILE} (node_modules/@beff/aula-cloud/install-schema.json has each field), then run npx aula-cloud wrangler`;

/** The Wrangler config of the base config `base` and the text of aula-cloud.jsonc `settings`.
 * With `dev` (`--dev`, for `wrangler dev` on a machine with no Cloudflare account), the binding
 * `AI` is the entrypoint `DevAI` of the Worker in place of Cloudflare AI. A settings file that
 * does not parse, or a missing or wrong field, throws naming it. */
export function wranglerConfig(base: string, settings: string, dev: boolean): string {
  const errors: ParseError[] = [];
  const json: unknown = parse(settings, errors, { allowTrailingComma: true });
  const first = errors[0];
  if (first != null) {
    throw new Error(
      `${SETTINGS_FILE} is not JSONC: ${printParseErrorCode(first.error)} at offset ${String(first.offset)}: ${FIX}`,
    );
  }
  const parsed = Parsers.InstallSettings.safeParse(json, { disallowExtraProperties: true });
  if (!parsed.success) throw new Error(`${SETTINGS_FILE}: ${printErrors(parsed.errors)}: ${FIX}`);
  const parsedSettings: InstallSettings = parsed.data;
  const { app, media, issuer, clientId, language, limits, traces, placement } = parsedSettings;
  const selected = new Set<string>();
  const providers = parsedSettings.narration?.providers;
  if (providers != null) {
    const seen = new Set<string>();
    for (const provider of providers) {
      if (seen.has(provider.id)) throw new Error(`duplicate provider ${provider.id}: ${FIX}`);
      seen.add(provider.id);
      if (provider.voices.length === 0) throw new Error(`select at least one cloud voice for ${provider.id}: ${FIX}`);
      for (const id of provider.voices) {
        const voice = VOICE_TABLE.find((row) => row.id === id && row.provider === provider.id);
        if (voice == null) throw new Error(`unknown voice ${id} for ${provider.id}: ${FIX}`);
        if (!voice.languages.includes(language)) throw new Error(`${id} does not support ${language}: ${FIX}`);
        if (selected.has(id)) throw new Error(`duplicate voice ${id}: ${FIX}`);
        selected.add(id);
      }
    }
    if (selected.size === 0) throw new Error(`select at least one cloud provider and voice for ${language}: ${FIX}`);
  }
  const appUrl = new URL(app);
  const mediaUrl = new URL(media);
  if (appUrl.origin === mediaUrl.origin) throw new Error(`${SETTINGS_FILE}: app and media must be two origins: ${FIX}`);
  const fields: [string, unknown][] = [
    // The traces give the time of each binding call and subrequest of a request.
    ["observability", traces === true ? { enabled: true, traces: { enabled: true } } : { enabled: true }],
    [
      "routes",
      [
        { pattern: appUrl.host, custom_domain: true },
        { pattern: mediaUrl.host, custom_domain: true },
      ],
    ],
    [
      "vars",
      {
        APP_URL: appUrl.origin,
        MEDIA_URL: mediaUrl.origin,
        OIDC_ISSUER: issuer,
        OIDC_CLIENT_ID: clientId,
        AULA_LANGUAGE: language,
        ...(providers == null ? {} : { CLOUD_VOICES: [...selected].join(",") }),
        ...Object.fromEntries(Object.values(limitsOf((name) => [LIMIT_VARS[name], limits[name]]))),
      },
    ],
  ];
  if (placement != null) fields.push(["placement", { region: placement }]);
  if (dev) {
    fields.push(["ai", undefined], ["services", [{ binding: "AI", service: "aula-cloud", entrypoint: "DevAI" }]]);
  }
  let text = base;
  for (const [field, value] of fields) {
    text = applyEdits(text, modify(text, [field], value, { formattingOptions: { insertSpaces: true, tabSize: 2 } }));
  }
  return text;
}
