// The page Activity of the happy path. The buttons to the next and the previous page show the other actions of the
// week, as the server does.
import { useState } from "react";

import { Activity } from "../../../aula-cloud-client/src/pages.tsx";
import { PageStory, storyCapabilities } from "../cloud/inertia.tsx";
import { activityFrom } from "./activity.ts";

/** The page from the row `from`. */
export function ActivityPage({ from }: { readonly from: number }) {
  const [start, setStart] = useState(from);
  const post: typeof storyCapabilities.inertia.post = async (_action, _params, body) => {
    setStart(Number("cursor" in body ? body.cursor : 0));
  };
  return (
    <PageStory
      key={start}
      component={Activity}
      name="Activity"
      props={{ ...activityFrom(start), capabilities: storyCapabilities }}
      post={post}
    />
  );
}
