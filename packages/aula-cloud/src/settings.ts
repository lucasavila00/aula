// The settings of an install: the lines of the company's .env, or the same names in the
// environment (CI), which win. A setting has no default, except VISIBILITY (private): one with no
// value stops the command before it writes or deploys anything.

/** Each setting, and the value that its error asks for. */
const SETTINGS = {
  APP_URL: "the URL of the app, as https://videos.example.com",
  MEDIA_URL: "a second origin that serves the videos, as https://media.example.com",
  OIDC_ISSUER: "the OIDC issuer of the tokens, as https://keycloak.example.com/realms/videos",
  OIDC_CLIENT_ID: "the client of the app at the issuer, as aula-cloud",
  OIDC_CLIENT_SECRET: "the secret of that client",
  AULA_LANGUAGE: "the language of the repositories that the app builds: en, pt-BR or es",
  VISIBILITY: "public or private: public shows the published videos to anyone, private needs a sign-in",
  UPLOAD_SECRET: "a long random value",
  CLOUDFLARE_ACCOUNT_ID: "the ID of your Cloudflare account",
  CLOUDFLARE_API_TOKEN: "an API token of your Cloudflare account",
} as const;

export type Setting = keyof typeof SETTINGS;

/** The value of a setting when .env and the environment give none. */
const DEFAULTS: Partial<Record<Setting, string>> = { VISIBILITY: "private" };

/** The values a setting accepts, when it accepts only some. */
const CHOICES: Partial<Record<Setting, readonly string[]>> = { VISIBILITY: ["public", "private"] };

/** One line of `aula-cloud help` for each setting: its name and its value. */
export const settingLines = (): string[] =>
  Object.entries(SETTINGS).map(([name, value]) => `  ${name.padEnd(22)}${value}`);

/** The settings of `deploy` and `deploy --dry-run`: all. */
export const DEPLOY: readonly Setting[] = [
  "APP_URL",
  "MEDIA_URL",
  "OIDC_ISSUER",
  "OIDC_CLIENT_ID",
  "OIDC_CLIENT_SECRET",
  "AULA_LANGUAGE",
  "VISIBILITY",
  "UPLOAD_SECRET",
  "CLOUDFLARE_ACCOUNT_ID",
  "CLOUDFLARE_API_TOKEN",
];

/** The settings of `dev`: it has its own local URLs and issuer, and deploys nothing. */
export const DEV: readonly Setting[] = ["AULA_LANGUAGE", "VISIBILITY", "UPLOAD_SECRET"];

/** The value of each of `names`, from `env` (the environment) or else `dotenv` (the lines of
 * .env), or the error that names each setting with no value. */
export function readSettings<N extends Setting>(
  names: readonly N[],
  dotenv: Readonly<Record<string, string | null | undefined>>,
  env: Readonly<Record<string, string | null | undefined>>,
): { readonly value: (name: N) => string } | { readonly error: string } {
  const value = (name: N): string => {
    const chosen = env[name] ?? dotenv[name];
    return chosen == null || chosen === "" ? (DEFAULTS[name] ?? "") : chosen;
  };
  const missing = names
    .filter((name) => value(name) === "")
    .map((name) => `${name} is not set: add ${name}=<${SETTINGS[name]}> to .env`);
  if (missing.length > 0) return { error: missing.join("\n") };
  const wrong = names
    .filter((name) => {
      const choices = CHOICES[name];
      return choices != null && !choices.includes(value(name));
    })
    .map((name) => `${name} is ${value(name)}: use ${(CHOICES[name] ?? []).join(" or ")}`);
  if (wrong.length > 0) return { error: wrong.join("\n") };
  return { value };
}
