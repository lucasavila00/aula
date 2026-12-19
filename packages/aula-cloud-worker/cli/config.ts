// The Wrangler config of an install: the base config of the release (wrangler.base.jsonc of
// @beff/aula-cloud) with the routes and the vars of the install's aula-cloud.jsonc. The edits keep
// the comments of the base config.

import { printErrors } from "@beff/client";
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
  const { app, media, issuer, clientId, language, limits, traces } = parsedSettings;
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
        BUILDS_PER_PERSON_PER_HOUR: limits.buildsPerPersonPerHour,
        BUILDS_AT_ONCE: limits.buildsAtOnce,
        TOKENS_PER_PERSON_PER_HOUR: limits.tokensPerPersonPerHour,
        TOOL_CALLS_PER_PERSON_PER_HOUR: limits.toolCallsPerPersonPerHour,
      },
    ],
    [
      "ratelimits",
      [
        {
          name: "TOKEN_LIMIT",
          namespace_id: "2132001",
          simple: { limit: limits.tokensPerPersonPerHour, period: 60 },
        },
        {
          name: "TOOL_CALL_LIMIT",
          namespace_id: "2132002",
          simple: { limit: limits.toolCallsPerPersonPerHour, period: 60 },
        },
      ],
    ],
  ];
  if (dev) {
    fields.push(["ai", undefined], ["services", [{ binding: "AI", service: "aula-cloud", entrypoint: "DevAI" }]]);
  }
  let text = base;
  for (const [field, value] of fields) {
    text = applyEdits(text, modify(text, [field], value, { formattingOptions: { insertSpaces: true, tabSize: 2 } }));
  }
  return text;
}
