// The texts of Kumo's `Artifacts` block (kumo/artifacts/) in the language of the person.
import { fill } from "aula-ui/ui-catalog";

import { ARTIFACTS_DEFAULT_LABELS, type ArtifactsLabels } from "./kumo/artifacts/artifacts-labels.tsx";
import type { CloudStrings } from "./ui-catalog/index.ts";

export const kumoLabels = ({ names, projectSettings: texts }: CloudStrings): ArtifactsLabels => ({
  ...ARTIFACTS_DEFAULT_LABELS,
  deleteTitle: (name) => fill(texts.archiveTitle, { name }),
  deleteDescription: texts.archiveAsks,
  deleteConfirmLabel: texts.projectName,
  deleteRepository: texts.archiveProject,
  deleteFailed: texts.archiveFailed,
  somethingWentWrong: texts.somethingWrong,
  copyToClipboard: (name) => fill(texts.copyName, { name }),
  cancel: names.cancel,
});
