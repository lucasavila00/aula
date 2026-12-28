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
  const post: typeof storyCapabilities.inertia.post = async (_action, _params, body) => {
    if ("view" in body && (body.view === "mine" || body.view === "all"))
      setShown({ view: body.view, from: Number(body.cursor ?? 0) });
  };
  return (
    <PageStory
      key={`${shown.view} ${String(shown.from)}`}
      component={Activity}
      name="Activity"
      props={{ ...activityFrom(shown.view, shown.from), capabilities: storyCapabilities }}
      post={post}
    />
  );
}
