// A new version of the web app loads in full in an open tab: old code cannot read the data of a new version.
// `keepVersion` checks each page that the server gives to the tab. `versionCheck` asks the server for a page, for example
// when a chunk of the web app is missing (missing-chunks.ts).

import type { http, VisitOptions } from "@inertiajs/core";

/** The part of Inertia's HTTP client that hears each answer: `onError` those with a status of 400 or more. */
type Answers = Pick<typeof http, "onResponse" | "onError">;

/** An answer of the server to Inertia. */
type Answer = Parameters<Parameters<Answers["onResponse"]>[0]>[0];

/** Shows only pages of `version`, the version of this tab: for a page of another one, `loadInFull` gets its URL and
 * whether the server refused what the tab sent, and the old code never reads it. Inertia gets each page of the server through this check: a visit, a reload in the
 * background, the answer of an action and an error page. So the page of Inertia, whose version it sends with each
 * visit, always has the version of this tab. `parse` reads the JSON of a page, and throws for a text that is no JSON. */
export function keepVersion(
  answers: Answers,
  version: string | null | undefined,
  parse: (json: string) => unknown,
  loadInFull: (url: string, refused: boolean) => void,
): void {
  const check = async ({ status, data, headers }: Answer): Promise<void> => {
    if (headers["x-inertia"] == null) return;
    const page = parse(data);
    if (Reflect.get(Object(page), "version") === version) return;
    const errors: unknown = Reflect.get(Object(Reflect.get(Object(page), "props")), "errors");
    loadInFull(String(Reflect.get(Object(page), "url")), status >= 400 || Object.keys(Object(errors)).length > 0);
    // The visit does not end: the page stays as it is until the new document comes.
    await new Promise<never>(() => {});
  };
  answers.onResponse(async (answer) => {
    await check(answer);
    return answer;
  });
  answers.onError(async (error) => {
    if ("response" in error) await check(error.response);
  });
}

/** Asks for a new version. The page loads in full when there is one, else `stays` runs. */
export type AskVersion = (stays: () => void) => void;

/** The question: an Inertia visit to the URL of the page, `url`. When the server has another version, the visit loads
 * the URL in full. Else the answer changes nothing
 * on the page: it is a partial reload with none of the props, because new props can load a part of the page
 * again, for example a frame with a new URL.
 * One question runs at a time. */
export function versionCheck(visit: (url: string, options: VisitOptions) => void, url: () => string): AskVersion {
  let waiting: (() => void)[] | null | undefined = null;
  return (stays) => {
    if (waiting != null) {
      waiting.push(stays);
      return;
    }
    const callers = [stays];
    waiting = callers;
    const end = (): void => {
      waiting = null;
      for (const caller of callers.splice(0)) caller();
    };
    const failed = (): false => {
      end();
      return false;
    };
    visit(url(), {
      // It does not stop a visit of the person.
      async: true,
      only: ["errors"],
      preserveState: true,
      preserveScroll: true,
      preserveUrl: true,
      onSuccess: end,
      onCancel: end,
      onHttpException: failed,
      onNetworkError: failed,
    });
  };
}
