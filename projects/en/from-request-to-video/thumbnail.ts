import { AulaThumbnail } from "@beff/aula";

import { kit } from "example-kit";

import { NAMES } from "./names.ts";

const { chain } = kit.request;

export default AulaThumbnail(() => chain({ names: NAMES, made: 4, named: true }).group);
