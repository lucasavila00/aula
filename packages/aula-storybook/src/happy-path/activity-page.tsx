// The page Activity of the happy path. The choice and the buttons to the next and the previous page show the other actions
// of the week, as the server does.
import { useState } from "react";

import type { ActivityView } from "../../../aula-cloud-client/src/generated/contract.ts";
import { Activity } from "../../../aula-cloud-client/src/pages.tsx";
import { PageStory, storyCapabilities } from "../cloud/inertia.tsx";
import { activityFrom } from "./activity.ts";

/** The page with the choice `view`, from the row `from`. */
export function ActivityPage({ view, from }: { readonly view: ActivityView; readonly from: number }) {
  const [shown, setShown] = useState({ view, from });
  const visit: typeof storyCapabilities.inertia.visit = (url) => {
    const query = new URLSearchParams(url.split("?")[1]);
    setShown({ view: query.get("view") === "all" ? "all" : "mine", from: Number(query.get("cursor") ?? 0) });
  };
  return (
    <PageStory
      key={`${shown.view} ${String(shown.from)}`}
      component={Activity}
      name="Activity"
      props={{ ...activityFrom(shown.view, shown.from), capabilities: storyCapabilities }}
      url={shown.view === "all" ? "/?view=all" : "/"}
      visit={visit}
    />
  );
}
