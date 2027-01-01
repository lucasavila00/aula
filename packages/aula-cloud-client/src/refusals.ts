// The texts of why the server did not do what a person asked: the server gives a code with its values, and the catalogs have the
// text of each code. The refusals of a name and of an address are those of their fields (name-fields.tsx).
import { fill, plural } from "aula-ui/ui-catalog";

import type { DraftRefusal, Refusal } from "./generated/contract.ts";
import { dollars, shortTime } from "./page-texts.ts";
import type { CloudStrings } from "./ui-catalog/index.ts";

/** Why the server refused a request. */
export function textOfRefusal({ language, panel, refused, roles, rights }: CloudStrings, why: Refusal): string {
  switch (why.code) {
    case "noRight":
      return fill(why.role === "owner" ? refused.noRightOfOwner : refused.noRight, {
        role: roles[why.role],
        right: rights[why.right],
      });
    case "textTooLong":
      return fill(refused.textTooLong, { most: why.most.toLocaleString(language) });
    case "buildLimit":
      return fill(plural(refused.buildLimit, why.most, language), {
        most: why.most.toLocaleString(language),
        email: why.email,
        again: shortTime(why.again),
        setting: panel.settings[why.setting],
      });
    case "speechLimit":
      return fill(refused.speechLimit, {
        most: dollars(why.most),
        period: refused.periods[why.period],
        email: why.email,
        used: dollars(why.used),
        again: shortTime(why.again),
        setting: panel.settings[why.setting],
      });
    case "wrongRepository":
      return refused.wrongRepository[why.host];
    default:
      return fill(refused[why.code], why);
  }
}

/** Why nobody can publish a draft, or close it. */
export function textOfDraftRefusal({ language, draftRefused }: CloudStrings, why: DraftRefusal): string {
  if (why.code !== "openComments") return fill(draftRefused[why.code], why);
  return fill(plural(draftRefused.openComments, why.count, language), { count: why.count.toLocaleString(language) });
}
