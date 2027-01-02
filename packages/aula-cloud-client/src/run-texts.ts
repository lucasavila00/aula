// What a run makes and why it did not pass, in the language of the person. No I/O and no React.
import { fill } from "aula-ui/ui-catalog";

import type { FileOf, FileOptions, NotPassed, RunMakes } from "./generated/contract.ts";
import type { CloudStrings } from "./ui-catalog/index.ts";

/** The options of a file: `George, 1080p, 60 fps, no captions`. */
export const optionsText = ({ file }: CloudStrings, { voice, height, fps, captions }: FileOptions): string =>
  fill(file.captions[captions], { file: `${voice}, ${String(height)}p, ${String(fps)} fps` });

/** A file: `Bonds, v12, George, 1080p, 60 fps, no captions`. */
export const fileText = (strings: CloudStrings, { title, version, options }: FileOf): string =>
  `${title}, ${version}, ${optionsText(strings, options)}`;

/** What a person reads of the build or of the download of a run. */
export const makesText = (strings: CloudStrings, makes: RunMakes): string =>
  makes.kind === "build" ? makes.subject : fileText(strings, makes);

/** Why a run did not pass. The error of a run is in English. */
export const notPassedText = ({ activity }: CloudStrings, why: NotPassed): string =>
  why.kind === "stoppedBy" ? fill(activity.stoppedBy, { person: why.person }) : why.error;
