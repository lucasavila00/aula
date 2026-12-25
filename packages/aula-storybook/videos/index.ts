import { AulaLibrary } from "@beff/aula";

import { explainerVideos } from "./explainer-videos.ts";
import { teamOnboarding } from "./team-onboarding.ts";

// The videos of the aula-cloud happy path. `src/happy-path/data.ts` lists the same ids, titles and
// numbers of chapters. The stories play only `bank-funding-and-solvency`: of the others they show
// the title and the thumbnail.
export default AulaLibrary({
  id: "storybook",
  title: "Storybook",
  playlists: [...explainerVideos, teamOnboarding],
});
